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

// A program of its own (its own FileSystem) for the tests of a switch under load: it changes models all the time as
// programs do, and says at the end what the hub must have. One JSON command per line on its input, one JSON answer
// per line on its output.
//
//   node switchProgram.js <number> <options as JSON>
//
// options: hubs (the addresses, with the account), nodes (the graph entry point is loaded, a node gets children),
// connector (the folder of another connector), front (that one address is given)

const readline = require('readline');
const [number, optionsText] = process.argv.slice(2);
const me = Number(number);
const options = JSON.parse(optionsText);
const where = options.connector || '..';
const { spinalCore, FileSystem, Model, Lst, Val } = require(where);
const { GraphNode, graph } = options.nodes ? require('../graph') : {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const exits = [];
const realExit = process.exit;
process.exit = (code) => void exits.push(code);

// (one that sends every second at most, as a program does while it changes models all the time; the others more often)
FileSystem.change_max_delay = [1000, 100, 50][me % 3];
const conn = spinalCore.connect(options.hubs.length === 1 ? options.hubs[0] : options.hubs);
const requests = [];
let passwords = 0;
conn._axiosInst.interceptors.request.use((config) => {
  requests.push(Date.now());
  if (typeof config.data === 'string' && /^U /.test(config.data)) passwords++;
  return config;
});

// SWITCH_TRACE: what each answer gave, to say why a value is not the one of the hub
const trace = [];
if (process.env.SWITCH_TRACE) {
  const { readAside } = require(`${where}/dist/FileSystem/HubLedger`);
  const { readAnswer } = require(`${where}/dist/FileSystem/HubAnswer`);
  conn._axiosInst.interceptors.response.use((response) => {
    const entry = { at: new Date().toISOString().slice(11, 23), how: response.config.method, to: response.config.url.slice(-14), values: new Map(), lists: new Map(), ids: new Map() };
    try {
      Object.assign(entry, readAside(readAnswer(response.headers['content-type'], response.data)));
    } catch (error) {
      entry.error = String(error);
    }
    trace.push(entry);
    return response;
  });
}

let root;
let running = null;
let stop = false;
/** what this program did, by itself */
const did = { own: 0, adds: 0, items: new Set(), removed: 0, objs: new Map(), kids: new Set(), kidsRefused: [], turns: 0, regWent: [] };
const mineKept = [];

const load = (path) => new Promise((resolve, reject) => spinalCore.load(conn, path, resolve, () => reject(new Error('not loaded'))));

async function work(pause) {
  const startedAt = Date.now();
  let n = 0;
  let lastReg = root.reg.get();
  // two programs write reg in turns: each writes one more once it saw the value of the other
  root.reg.bind(() => {
    const v = root.reg.get();
    did.regWent.push([Date.now() - startedAt, v]);
  }, false);
  while (!stop) {
    n++;
    const id = me * 1e6 + n;
    root.own[me].set(n);
    did.own = n;
    if (options.adds !== false) {
      root.sum.add(1);
      did.adds++;
    }
    root.text[me].set(`${me}-${n}`);
    root.list.push(new Val(id));
    did.items.add(id);
    mineKept.push(root.list[root.list.length - 1]);
    if (n % 4 === 0) {
      // one of this program goes, whatever its place
      const gone = mineKept.splice(Math.floor(mineKept.length / 2), 1)[0];
      did.items.delete(gone.get());
      did.removed++;
      root.list.remove(gone);
    }
    if (n % 3 === 0) {
      const obj = new Model({ id, v: 0 });
      root.objs.push(obj);
      did.objs.set(id, 0);
      did.lastObj = obj;
    } else if (did.lastObj) {
      did.lastObj.v.set(n);
      did.objs.set(did.lastObj.id.get(), n);
    }
    if (options.nodes && n % 2 === 0) {
      const child = new GraphNode({ id: `k${id}`, name: `k${id}` });
      did.kids.add(id);
      root.node.addChildren('kids', [child]).catch((error) => did.kidsRefused.push([id, error.status, error.code]));
    }
    const reg = root.reg.get();
    if (me < 2 && reg % 2 === me && reg >= lastReg) {
      root.reg.set(reg + 1);
      lastReg = reg + 1;
      did.turns++;
    }
    await sleep(pause * (0.5 + Math.random()));
  }
}

const commands = {
  async seed({ programs }) {
    const attributes = { own: new Lst(), text: new Lst(), list: new Lst(), objs: new Lst(), sum: 0, reg: 0 };
    for (let i = 0; i < programs; i++) {
      attributes.own.push(new Val(0));
      attributes.text.push('');
    }
    const model = new Model(attributes);
    await new Promise((resolve, reject) => spinalCore.store(conn, model, '/load', resolve, () => reject(new Error('not stored'))));
    if (options.nodes) {
      await new Promise((resolve) => spinalCore.store(conn, new GraphNode({ id: 'top', name: 'top' }), '/node', resolve));
    }
    await commands.rest();
    return {};
  },
  async open() {
    root = await load('/load');
    if (options.nodes) Object.defineProperty(root, 'node', { value: await load('/node'), enumerable: false });
    return { native: graph ? graph.native(conn) : undefined };
  },
  async start({ pause = 30 }) {
    running = work(pause);
    return {};
  },
  async stop() {
    stop = true;
    await running;
    return commands.rest();
  },
  /** everything sent and answered, the connection open */
  async rest() {
    const from = Date.now();
    let calm = 0;
    while (calm < 5) {
      const internals = graph ? graph._internals : { queue: [], flying: [] };
      const busy = FileSystem.hasPendingChanges() || conn.getConnectionStatus().state !== 'connected' || conn._data_to_send.length > 0 ||
        internals.queue.length > 0 || internals.flying.length > 0;
      calm = busy ? 0 : calm + 1;
      if (Date.now() - from > 90000) throw new Error(`not at rest: ${JSON.stringify(conn.getConnectionStatus())}`);
      await sleep(100);
    }
    return {};
  },
  /** what this program made, and what it sees */
  async state() {
    return {
      did: {
        own: did.own, adds: did.adds, text: did.own ? `${me}-${did.own}` : '', items: [...did.items], objs: [...did.objs], kids: [...did.kids],
        removed: did.removed, kidsRefused: did.kidsRefused, turns: did.turns, regWent: did.regWent,
      },
      sees: {
        own: Array.from(root.own, (m) => m.get()), text: Array.from(root.text, (m) => m.get()), sum: root.sum.get(), reg: root.reg.get(),
        list: Array.from(root.list, (m) => m.get()), objs: Array.from(root.objs, (m) => [m.id.get(), m.v.get(), m.v._server_id]),
        kids: options.nodes ? { count: root.node.relation('kids') ? root.node.relation('kids').count : 0 } : undefined,
      },
      ids: { root: root._server_id, own: Array.from(root.own, (m) => m._server_id), sum: root.sum._server_id, reg: root.reg._server_id, list: root.list._server_id, objs: root.objs._server_id },
      status: conn.getConnectionStatus(), exits, passwords, requests: requests.length,
      // the most requests within any second
      peak: requests.reduce((most, at, i) => {
        let j = i;
        while (j < requests.length && requests[j] - at < 1000) j++;
        return Math.max(most, j - i);
      }, 0),
    };
  },
  /** the values answered so far (sent, and the hub answered) */
  async answered() {
    await commands.rest();
    return { own: did.own, items: [...did.items], adds: did.adds };
  },
  async trace({ sid: id }) {
    const lines = [];
    for (const e of trace) {
      const what = [];
      if (e.values.has(id)) what.push(`value ${JSON.stringify(e.values.get(id))}`);
      for (const [list, items] of e.lists) if (items.includes(id)) what.push(`in list ${list}`);
      for (const [tmp, given] of e.ids) if (given === id) what.push(`id for ${tmp}`);
      if (what.length || e.session || e.error) lines.push(`${e.at} ${e.how} ${e.to} ${e.session ? 'session ' : ''}${e.error || ''}${what.join(', ')}`);
    }
    return { lines };
  },
  async kids() {
    const all = [];
    for (let offset = 0; ; ) {
      const page = await root.node.loadChildren('kids', { offset, limit: 500 });
      for (const node of page.nodes) all.push(Number(String(node.info.id.get()).slice(1)));
      offset += page.nodes.length;
      if (page.nodes.length === 0 || offset >= page.total) return { kids: all };
    }
  },
};

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, cmd, ...args } = JSON.parse(line);
  if (cmd === 'exit') realExit(0);
  try {
    const result = await commands[cmd](args);
    process.stdout.write(`${JSON.stringify({ id, ...result })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ id, error: String((error && error.stack) || error) })}\n`);
  }
}).on('close', () => realExit(0));
