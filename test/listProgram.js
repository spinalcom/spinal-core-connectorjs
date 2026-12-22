/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */


// A program of its own (its own FileSystem) for listDeltaHub.test.js: follows a list of a real hub and changes it as
// the test asks, one JSON command per line on its input, one JSON answer per line on its output.
//
//   [SPINAL_CONNECTOR=/path/to/another/connector] node listProgram.js <port> <password> [options as JSON]
//
// options: list_delta false (FileSystem.list_delta), send false (the changes made here go as before), merge_ops false,
// request_format (FileSystem.request_format)

const readline = require('readline');
const { spinalCore, FileSystem, Model, Lst, Str } = require(process.env.SPINAL_CONNECTOR || '..');

const [port, password, optionsText] = process.argv.slice(2);
const options = JSON.parse(optionsText || '{}');
if (options.list_delta === false) FileSystem.list_delta = false;
if (options.send === false) FileSystem._list_delta_send = false;
if (options.merge_ops === false) FileSystem.merge_ops = false;
if (options.request_format) FileSystem.request_format = options.request_format;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// what the hub sent for the lists: changes applied at an index, changes that could not be, whole lists with a version
const stats = { splices: 0, refused: 0, wholes: 0 };
// (the test of a change that never came) the next changes of the hub to lose: taken as applied, and not
let lose = 0;
if (typeof Lst.prototype._list_splice === 'function') {
  const splice = Lst.prototype._list_splice;
  Lst.prototype._list_splice = function (...args) {
    if (lose > 0) {
      lose--;
      return true;
    }
    const before = this._lv;
    const done = splice.apply(this, args);
    if (done === false) stats.refused++;
    else if (this._lv !== before) stats.splices++;
    return done;
  };
  const set = Lst.prototype._list_set;
  Lst.prototype._list_set = function (...args) {
    stats.wholes++;
    return set.apply(this, args);
  };
}
// the bytes of the answers of the hub, and the requests sent
const traffic = { posts: 0, sent: 0, received: 0 };

let conn;
let root;
const idle = async () => {
  await sleep(120);
  while (
    Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length ||
    FileSystem._objects_to_send.size || FileSystem._sending_data
  ) {
    await sleep(40);
  }
};

function change(list, [kind, a, b]) {
  const n = list.length;
  const at = (i, room = 0) => (n + room > 0 ? ((Number(i) % (n + room)) + (n + room)) % (n + room) : 0);
  switch (kind) {
    case 'push': return list.push(new Str(a));
    case 'unshift': return list.unshift(new Str(a));
    case 'insert': return list.insert(at(a, 1), [new Str(b)]);
    case 'insertMany': return list.insert(at(a, 1), Array.from({ length: b }, (_, i) => new Str(`m${i}`)));
    case 'splice': return n ? list.splice(at(a), b || 1) : undefined;
    case 'pop': return list.pop();
    case 'shift': return list.shift();
    case 'removeAt': return n ? list.remove_ref(list[at(a)]) : undefined;
    case 'replace': return n ? list.mod_attr(String(at(a)), new Str(b)) : undefined;
    case 'pushAgain': return n ? list.push(list[at(a)]) : undefined;
    case 'moveToEnd': {
      if (!n) return undefined;
      const item = list[at(a)];
      list.remove_ref(item);
      return list.push(item);
    }
    case 'clear': return list.clear();
    case 'set': return list.set(a);
    default: throw new Error(`unknown change ${kind}`);
  }
}

const commands = {
  async connect() {
    conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    if (conn._axiosInst && conn._axiosInst.interceptors) {
      conn._axiosInst.interceptors.request.use((config) => {
        if (config.method === 'post') {
          traffic.posts++;
          traffic.sent += config.data ? config.data.length || config.data.byteLength || 0 : 0;
        }
        return config;
      });
      conn._axiosInst.interceptors.response.use((response) => {
        const data = response.data;
        traffic.received += data ? data.byteLength || data.length || 0 : 0;
        return response;
      });
    }
    return {};
  },
  async create({ path, items }) {
    const model = new Model({ items: new Lst(items.map((text) => new Str(text))) });
    await new Promise((resolve, reject) => spinalCore.store(conn, model, path, () => resolve(), reject));
    await idle();
    root = model;
    return {};
  },
  async load({ path }) {
    root = await spinalCore.load(conn, path);
    await idle();
    return { features: conn._hub_features || [] };
  },
  /** the next count changes of a list the hub sends are lost on the way (as an answer the program never applied) */
  async lose({ count }) {
    lose = count;
    return {};
  },
  async do({ changes }) {
    for (const c of changes) change(root.items, c);
    return { length: root.items.length };
  },
  /** changes at random for ms, a few at a time */
  async random({ ms, seed, kinds, name, pause = 60 }) {
    let x = seed;
    const random = (n) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return x % n;
    };
    const end = Date.now() + ms;
    let made = 0;
    while (Date.now() < end) {
      for (let i = random(3); i >= 0; i--) {
        const kind = kinds[random(kinds.length)];
        const text = `${name}-${made}`;
        if (kind === 'push' || kind === 'unshift') change(root.items, [kind, text]);
        else change(root.items, [kind, random(1000), kind === 'splice' ? 1 + random(2) : kind === 'insertMany' ? 1 + random(3) : text]);
        made++;
      }
      await sleep(random(pause));
    }
    return { made };
  },
  /** (bench) notes, at each call of a bind of the list, the age of the item last pushed, or inserted in the middle:
   * its text is t:<ms> */
  async watch({ place }) {
    const items = root.items;
    const seen = new Set();
    commands.delaysNoted = [];
    items.bind(() => {
      const item = place === 'middle' ? items[Math.floor((items.length - 1) / 2)] : items[items.length - 1];
      if (!item || seen.has(item)) return;
      const text = String(item.get());
      if (!text.startsWith('t:')) return;
      seen.add(item);
      commands.delaysNoted.push(Date.now() - Number(text.slice(2)));
    }, false);
    return {};
  },
  /** (bench) one change stamped with the time: a push, or an insert in the middle */
  async stamped({ place }) {
    const items = root.items;
    const item = new Str(`t:${Date.now()}`);
    if (place === 'middle') items.insert(Math.floor(items.length / 2), [item]);
    else items.push(item);
    return {};
  },
  /** (bench) the CPU this process used so far (µs), what it received and sent, the delays noted since the last call */
  async usage() {
    await idle();
    const cpu = process.cpuUsage();
    const delays = commands.delaysNoted || [];
    commands.delaysNoted = [];
    return { cpu: cpu.user + cpu.system, traffic: { ...traffic }, delays, stats: { ...stats }, length: root.items.length };
  },
  async state() {
    await idle();
    const items = root.items;
    return {
      ids: Array.from({ length: items.length }, (_, i) => items[i]._server_id),
      texts: Array.from({ length: items.length }, (_, i) => items[i].get()),
      version: items._lv,
      stats: { ...stats, asked: conn._hub ? conn._hub.listsAskedAgain || 0 : 0 },
      traffic: { ...traffic },
    };
  },
};

const input = readline.createInterface({ input: process.stdin });
input.on('line', async (line) => {
  const { id, cmd, ...args } = JSON.parse(line);
  if (cmd === 'exit') process.exit(0);
  try {
    const result = await commands[cmd](args);
    process.stdout.write(`${JSON.stringify({ id, ...result })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ id, error: String((error && error.stack) || error) })}\n`);
  }
});
input.on('close', () => process.exit(0));
