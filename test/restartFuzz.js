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

// Random changes of one program (or of two) through the restarts of a hub, or the changes of writer of a pair. After
// each round the program, the hub (read by another process) and what the changes give without any restart must be the
// same. Runs as a program of its own; restartFuzz.test.js starts it.
//
//   SPINALHUB_BIN=/path/to/spinalhub node test/restartFuzz.js '{"family":"places","hubs":1,"rounds":500,"seed":1}'
//
// Prints one line per bad round, then RESULT and a JSON object. torn: the wrong rounds where the hub that came back had a
// part of a request only (watchTorn asks it before the program sends it anything). SpinalHub writes a model as it is when
// a round comes to it, with changes made since the round began, and a large round in blocks of 500 models: killed there, a
// request is there without its receipt, or with it and without some of its models. The run goes on with new hubs.
// FUZZ_LOG=1: what the connection said, and what the hub had of each request, in a wrong round.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, spawnSync } = require('child_process');
const where = process.env.FUZZ_CONNECTOR || '..';
const { spinalCore, FileSystem, Model, Lst, Val } = require(where);
const { Hub, sleep, until, freePort } = require('./realHub');

/**
 * ops: what the program does; batch: the size of its requests; other: another program changes the same models (its own
 * items in the list both push in, a sum both add to, a value of the items of this one) and some of its own. Not the
 * attributes of one model by both, nor an insertion in a list the other changes: without any restart already, the
 * last one that writes them whole wins.
 *
 * One hub without receipts (FileSystem.receipts, 'pair') cannot tell what it lost of the models created in its last
 * second, nor of what two programs added to one value: the models put in lists there were made and saved before, and
 * the other program adds to a sum of its own. receipts: true, the same as for a pair; nodes: the children of a node (K), hubs with them only
 */
const FAMILIES = {
  places: { ops: 'push push3 insert insert remove move move child sub'.split(' ') },
  values: { ops: 'a s sum child attr rem swap'.split(' ') },
  mixed: { ops: 'a s sum push push3 insert remove move child sub attr rem swap spush sremove'.split(' ') },
  small: { ops: 'a s sum push push3 insert remove move child sub attr rem swap'.split(' '), batch: 300 },
  blocks: { ops: 'big push insert remove move child sub a sum bigInsert'.split(' '), batch: 20000, most: 900 },
  nodes: { ops: 'kid kid kid unkid push insert a'.split(' '), nodes: true },
  others: { ops: 'a s sum sum spush spush sremove insert move child attr rem push'.split(' '), other: true },
  crowd: { ops: 'big sum sum push spush sremove remove child a'.split(' '), batch: 20000, most: 900, other: true },
};

const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
const say = (text) => process.stdout.write(`${text}\n`);
const kept = [];
const quiet = () => {
  for (const how of ['log', 'warn', 'error']) {
    console[how] = (...args) => void kept.push(`${new Date().toISOString().slice(11, 23)} ${args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')}`);
  }
};
const atRest = (conn, more = () => true) => async (ms = 60000) => {
  let calm = 0;
  return until(() => {
    const busy = FileSystem.hasPendingChanges() || FileSystem._objects_to_send.size > 0 || FileSystem._sending_data ||
      conn._data_to_send.length > 0 || conn.getConnectionStatus().state !== 'connected' || !more();
    calm = busy ? 0 : calm + 1;
    return calm > 1;
  }, ms);
};
const load = (conn, where) => new Promise((resolve, reject) => spinalCore.load(conn, where, resolve, () => reject(new Error('not loaded'))));

/** one hub, with the calls of a HubPair used here */
class One {
  constructor(dir, args) {
    this.hub = new Hub(dir, 0, 0);
    this.args = args;
  }
  async start() {
    this.hub.port = await freePort();
    this.hub.binaryPort = await freePort();
    await this.hub.start({}, this.args);
  }
  addresses() {
    return [`http://168:${this.hub.password}@127.0.0.1:${this.hub.port}/`];
  }
  async inStep() {}
  async kill() {
    const { proc } = this.hub;
    this.hub.proc = null;
    const gone = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGKILL');
    await gone;
  }
  stop() {
    return this.hub.stop();
  }
}

/**
 * Gives the models of requests a hub has in part, asked in another session when it comes back, before the program sends
 * it anything: those of a request whose receipt it has that the program still uses (the hub frees the others) and that
 * are not there, or without the value they were created with
 * (the id and the text of an item, never 0 nor empty); and those there of an answered request whose receipt is not.
 * There whole without its receipt: the hub can do it (a new item written with a list), a receipt lost by the connector
 * looks the same. Excused only for a request answered in the 2 s before the last answer, with none after it that has its
 * receipt, or never answered when no value next to the last ids known holds its number; else torn.kept tells it
 */
function watchTorn(conn) {
  const torn = [];
  torn.kept = [];
  // what the first request without its receipt had added to the sum, at the cut: there or not, nothing tells it when it
  // created nothing and the list of the ledger was written before (the hub writes a value as it is when it comes to it)
  torn.added = [];
  const { readLedger } = conn._hub;
  // (an older connector: FUZZ_CONNECTOR)
  if (!readLedger) return torn;
  const { readAside } = require(`${where}/dist/FileSystem/HubLedger`);
  const ask = async (body) => readAside(await conn._hub.request('post', '', body, 20000, undefined, undefined, 20000, true));
  // what the program still uses, from what it loaded
  const used = () => {
    const all = new Set();
    const next = [torn.root];
    while (next.length > 0) {
      const model = next.pop();
      if (!model || all.has(model)) continue;
      all.add(model);
      for (const name of model._attribute_names || []) next.push(model[name]);
      for (let i = 0; i < model.length && typeof model !== 'string' && model[i] instanceof Model; i++) next.push(model[i]);
    }
    return all;
  };
  // the items of the request never answered that are in the lists of the hub, by their texts
  const unanswered = async (sent) => {
    const items = sent.created.filter((model) => model.id && model.t).map((model) => model.id.get());
    if (items.length === 0 || !torn.read) return;
    const { root } = await torn.read();
    const there = new Set([].concat(root.list, root.list2, root.shared).map((item) => item.id));
    const found = items.filter((id) => there.has(id));
    if (found.length === 0) return;
    const { receipts, created } = { receipts: conn._hub.ledger.receipts(), created: sent.created.length };
    let from = Math.max(0, ...receipts);
    FileSystem.forEachModel((model) => {
      if (model && model._server_id % 4 === 0) from = Math.max(from, model._server_id);
    });
    const { session } = await ask(conn._hub.opening(0));
    let receipt = false;
    for (let i = 1; i <= created + 2000 && !receipt; i += 2000) {
      const { values } = await ask(`s ${session} ${Array.from({ length: 2000 }, (_v, k) => `l ${k} ${from + 4 * (i + k)} `).join('')}E `);
      receipt = [...values.values()].includes(sent.number);
    }
    kept.push(`without its receipt: request ${sent.number} never answered, ${found.length} of its ${items.length} items in the lists${receipt ? ', ITS RECEIPT IS THERE' : ''}`);
    torn.push(...found);
    if (receipt) torn.kept.push(sent.number);
  };
  const look = async ({ fates, ids, parts }) => {
    const inUse = used();
    const first = [...fates].find(([sent, fate]) => fate === 'lost' && !sent.never);
    if (first && (!first[0].answered || conn._hub.droppedSessionAnsweredAt - first[0].at <= 2000)) {
      const added = first[0].wrote.filter(({ model, added }) => model === torn.root.sum && added !== undefined).reduce((total, one) => total + one.added, 0);
      if (added > 0) torn.added.push(added);
    }
    if (process.env.FUZZ_LOG && torn.read) {
      const { root } = await torn.read();
      kept.push(`receipts: the hub came back${parts ? `, ${parts.cut ? 'cut' : 'not cut'}, named without their receipt: ${[...parts.during].map((sent) => sent.number)}` : ''}, with sum ${root.sum}, the program has ${torn.root.sum.get()}; b ${root.b} (${torn.root.b.get()}); list ${root.list.length} (${torn.root.list.length}), list2 ${root.list2.length} (${torn.root.list2.length}), shared ${root.shared.length} (${torn.root.shared.length})`);
      for (const [sent, fate] of fates) {
        const added = sent.wrote.filter(({ model }) => model === torn.root.sum).map(({ model, ...what }) => JSON.stringify(what).slice(0, 80));
        kept.push(`receipt ${sent.number} ${fate}${sent.never ? ', never sent' : sent.answered ? '' : ', not answered'}, sent ${conn._hub.droppedSessionAnsweredAt - sent.at} ms before the last answer, ${sent.created.length} models${sent.fresh ? '' : ', receipt used again'}, marker ${sent.marker}${added.length ? `, sum ${added}` : ''}${sent.taken.includes(torn.root.b) ? ', b' : ''}`);
      }
    }
    for (const [sent, fate] of fates) if (fate === 'lost' && !sent.answered && !sent.never) await unanswered(sent);
    const made = new Map();
    const lost = new Set();
    for (const [sent, fate] of fates) {
      sent.created.forEach((model, i) => {
        const id = ids.has(sent) ? ids.get(sent)[i] : model._server_id;
        if (!(id > 0) || id % 4 !== 0) return;
        if (fate === 'made') made.set(id, model);
        else if (fate === 'lost' && sent.answered) lost.add(id);
      });
    }
    const all = [...made.keys(), ...lost];
    const present = new Set();
    const answered = new Set();
    const last = conn._hub.droppedSessionAnsweredAt;
    const session = all.length > 0 ? (await ask(conn._hub.opening(0))).session : undefined;
    for (let i = 0; i < all.length; i += 2000) {
      const some = all.slice(i, i + 2000);
      const { loads, values } = await ask(`s ${session} ${some.map((id, k) => `l ${k + 1} ${id} `).join('')}E `);
      const silent = some.filter((_id, k) => !loads.has(k + 1)).length;
      if (silent > 0) torn.kept.push(`the hub did not answer ${silent} loads of ${some.length}`);
      for (const [k, id] of some.entries()) {
        // (not answered: nothing is known of it)
        if (!loads.has(k + 1)) continue;
        answered.add(id);
        const there = loads.get(k + 1) > 0;
        const model = made.get(id);
        if (there) present.add(id);
        if (there !== (model !== undefined)) {
          if (there || inUse.has(model)) torn.push(id);
        } else if (there && values.has(id)) {
          const [item] = [].concat(model._parents || []);
          if (item && item.t && ((item.id === model && values.get(id) === 0) || (item.t === model && values.get(id) === ''))) torn.push(id);
        }
      }
    }
    kept.push(`receipts: ${inUse.size} models in use, ${torn.length} there in part`);
    for (const [sent, fate] of fates) {
      if (fate === 'made' && sent.created.length > 0) {
        const mine = sent.created.filter((model) => inUse.has(model) && made.get(model._server_id) === model);
        const absent = mine.filter((model) => answered.has(model._server_id) && !present.has(model._server_id)).length;
        if (absent > 0) kept.push(`with its receipt: request ${sent.number}, ${absent} of ${mine.length} models in use not there, sent ${last - sent.at} ms before the last answer`);
      }
      const ids = sent.created.map((model) => model._server_id).filter((id) => lost.has(id));
      if (fate !== 'lost' || ids.length === 0) continue;
      const there = ids.filter((id) => present.has(id)).length;
      const age = last - sent.at;
      if (there > 0) kept.push(`without its receipt: request ${sent.number}, ${there} of ${ids.length} models there, answered ${age} ms before the last answer`);
      const after = [...fates].some(([other, what]) => what === 'made' && other.number > sent.number);
      if (there > 0 && (after || !(age <= 2000))) torn.kept.push(`request ${sent.number} without its receipt${after ? ', a later one has its own' : ''}, ${age} ms`);
    }
  };
  conn._hub.readLedger = async function (...args) {
    const plan = await readLedger.apply(this, args);
    if (plan !== undefined) await look(plan).catch((error) => torn.kept.push(`not asked: ${error.message}`));
    return plan;
  };
  return torn;
}

/** another process that reads what the hub has, or that changes the same models */
async function second() {
  quiet();
  const [, , mode, text] = process.argv;
  const { hubs, nodes, seed, pooled } = JSON.parse(text);
  if (hubs.length === 1 && !pooled) FileSystem.receipts = 'always';
  const conn = spinalCore.connect(hubs.length === 1 ? hubs[0] : hubs);
  FileSystem.onConnectionError = (code) => (process.stderr.write(`second program: gave up ${code}\n`), process.exit(3));
  const torn = watchTorn(conn);
  const root = await load(conn, '/fuzz');
  torn.root = root;
  if (mode === 'other' && process.env.FUZZ_LOG) {
    torn.read = () => new Promise((resolve) => fork(__filename, ['read', text], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }).once('message', resolve));
  }
  if (mode === 'read') {
    let kids;
    if (nodes) {
      const { graph } = require('../graph');
      const node = await load(conn, '/node');
      kids = (await graph.children(node, 'kids', { limit: 100000 })).nodes.map((kid) => kid.info.name.get()).sort();
    }
    await sleep(100);
    return process.send({ root: root.get(), kids }, () => process.exit(0));
  }
  let state = seed;
  const rnd = (n) => ((state = (state * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  const idle = atRest(conn);
  let n = 0;
  const did = { b: 0, sum: 0, items: [], attrs: {}, notes: {} };
  let mine = [];
  let old = [];
  const ready = [];
  const readyVals = [];
  const fill = async () => {
    if (!pooled || ready.length > 100) return;
    const more = new Model({ items: new Lst(), vals: new Lst() });
    for (let i = 0; i < 400; i++) more.items.push(new Model({ id: -++n, v: 0 })), more.vals.push(new Val(++n));
    ready.push(...Array.from(more.items));
    readyVals.push(...Array.from(more.vals));
    await new Promise((resolve, reject) => spinalCore.store(conn, more, `/more${n}`, resolve, reject));
    await idle();
    await sleep(4500);
  };
  const steps = [
    () => root.b.set((did.b = ++n)),
    // (as much as the program adds: the sum is one it had by chance)
    () => {
      const v = 1 + rnd(5);
      root[pooled ? 'sum2' : 'sum'].add(v);
      did.sum += v;
    },
    () => {
      const item = pooled ? ready.pop() : new Model({ id: -++n, v: 0 });
      if (item === undefined) return;
      root.shared.push(item);
      mine.push(item);
      did.items.push(item.id.get());
    },
    () => {
      if (mine.length === 0) return;
      const [gone] = mine.splice(rnd(mine.length), 1);
      did.items.splice(did.items.indexOf(gone.id.get()), 1);
      root.shared.remove_ref(gone);
    },
    () => {
      const name = `o${rnd(4)}`;
      const model = pooled ? readyVals.pop() : new Val(++n);
      if (model === undefined) return;
      if (did.attrs[name] === undefined) root.theirs.add_attr(name, model);
      else root.theirs.mod_attr(name, model);
      did.attrs[name] = model.get();
    },
    // a model of the other program, there since before the round
    () => {
      if (old.length === 0) return;
      const item = old[rnd(old.length)];
      item.note.set(++n);
      did.notes[item.id.get()] = n;
    },
  ];
  let running = null;
  let stop = false;
  process.on('message', async ({ cmd }) => {
    if (cmd === 'start') {
      stop = false;
      old = Array.from(root.list).concat(Array.from(root.list2)).filter((item) => item && item.note);
      running = (async () => {
        while (!stop) {
          steps[rnd(steps.length)]();
          await sleep(rnd(120));
        }
      })();
      process.send({});
    } else if (cmd === 'stop') {
      stop = true;
      await running;
      const ok = await idle();
      await fill();
      process.send({ ok });
    } else if (cmd === 'did') process.send({ did, log: kept.splice(0), added: torn.added.splice(0), torn: torn.splice(0), whole: torn.kept.splice(0), sees: { b: root.b.get(), sum: root.sum.get(), shared: root.shared.get().map((o) => o.id).sort(), theirs: root.theirs.get() } });
    else process.exit(0);
  });
  await idle();
  await fill();
  process.send({ ready: true });
}

async function main(given) {
  quiet();
  const family = { ...FAMILIES[given.family], ...given };
  const { hubs, rounds, seed, most = 40 } = family;
  const single = hubs === 1;
  let state = seed;
  const rnd = (n) => ((state = (state * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  // the models put in the lists and the attributes exist before the round
  const pooled = single && !family.receipts;
  if (family.receipts) FileSystem.receipts = 'always';
  FileSystem.onConnectionError = (code) => {
    say(`CRASH gave up ${code}`);
    process.exit(1);
  };
  const batch = FileSystem.max_batch_size;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-fuzz-'));
  const args = [...(family.native === false ? [] : ['--graph-native']), ...(single ? ['-g', '*/2 * * * * *'] : [])];
  const pair = single ? new One(path.join(dir, 'hub'), args) : new (require('./hubPair').HubPair)(path.join(dir, 'pair'), hubs, args);
  // the garbage collector runs every 2 s (every hour by default): what the connection keeps on the hub is there all along
  if (!single) pair.collects = '*/2 * * * * *';
  await pair.start();

  // the requests wait while closed; loseAnswers: the hub runs them, the program gets no answer
  const gate = { closed: false, loseAnswers: false, lost: 0, waiting: [] };
  const open = () => {
    gate.closed = gate.loseAnswers = false;
    gate.waiting.splice(0).forEach((resolve) => resolve());
  };
  const pass = async (config) => {
    while (gate.closed) await new Promise((resolve) => gate.waiting.push(resolve));
    return config;
  };
  const conn = spinalCore.connect(single ? pair.addresses()[0] : pair.addresses());
  conn._axiosInst.interceptors.request.use(pass);
  conn._axiosInst.interceptors.response.use((response) => {
    if (!gate.loseAnswers || response.config.method !== 'post') return response;
    gate.lost++;
    gate.closed = true;
    return Promise.reject(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
  });
  const make = conn._make_axios;
  if (make) {
    conn._make_axios = function (headers) {
      const instance = make.call(this, headers);
      instance.interceptors.request.use(pass);
      return instance;
    };
  }
  const root = new Model({ a: 0, b: 0, s: 'x', sum: 0, list: new Lst(), list2: new Lst(), shared: new Lst(), attrs: new Model({ first: 1 }), theirs: new Model({ first: 1 }), sum2: 0, pool: new Lst(), vals: new Lst() });
  const store = (model, name) => new Promise((resolve, reject) => spinalCore.store(conn, model, name, resolve, reject));
  await store(root, '/fuzz');
  let graph;
  let top;
  if (family.nodes) {
    const entry = require('../graph');
    graph = entry.graph;
    top = new entry.GraphNode({ id: 'top', name: 'top' });
    await store(top, '/node');
  }
  const idle = atRest(conn, () => !graph || (graph._internals.queue.length === 0 && graph._internals.flying.length === 0));
  await idle();
  await sleep(2500);

  const torn = watchTorn(conn);

  const spawnSecond = (mode) => {
    const child = fork(__filename, [mode, JSON.stringify({ hubs: pair.addresses(), nodes: !!family.nodes, seed: seed + 1, pooled })], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    child.ask = (cmd) =>
      new Promise((resolve, reject) => {
        const gone = (code) => reject(new Error(`the ${mode} program ended (${code})`));
        child.once('exit', gone);
        child.once('message', (answer) => (child.off('exit', gone), resolve(answer)));
        if (cmd) child.send({ cmd });
      });
    return child;
  };
  const read = () => spawnSecond('read').ask();
  torn.read = read;
  torn.root = root;
  const other = family.other ? spawnSecond('other') : undefined;
  if (other) await other.ask();

  // what the changes give, by themselves
  const fresh = () => ({ a: 0, s: 'x', sum: 0, list: [], list2: [], shared: [], attrs: { first: 1 }, theirs: { first: 1 }, sum2: 0, kids: [] });
  let want = fresh();
  let n = 0;
  // the rounds where the hub came back with a part of a request, and that end right
  let mended = 0;
  let log = [];
  let nextItem = 0;
  let nextVal = 0;
  const newItem = (id) => new Model({ id, v: 0, sub: new Lst(), t: `t${id}`, note: 0 });
  const item = () => {
    const model = pooled ? root.pool[nextItem++] : newItem(++n);
    const id = model.id.get();
    log.push(`+${id}`);
    return [model, { id, v: 0, sub: [], t: `t${id}`, note: 0 }];
  };
  const value = () => (pooled ? root.vals[nextVal++] : new Val(++n));
  /** more models made before they are used */
  const fill = async () => {
    const most = family.ops.includes('big') ? 4000 : 500;
    if (!pooled || (root.pool.length - nextItem > most / 2 && root.vals.length - nextVal > 200)) return;
    root.pool.clear();
    root.vals.clear();
    nextItem = nextVal = 0;
    for (let i = 0; i < most; i++) root.pool.push(newItem(++n));
    for (let i = 0; i < 400; i++) root.vals.push(new Val(++n));
    await idle();
    await sleep(4500);
  };
  const some = (count) => Array.from({ length: count }, item);
  const kids = new Map();
  const refused = [];
  const ops = {
    a: () => root.a.set((want.a = ++n)),
    s: () => root.s.set((want.s = `s ${++n}`)),
    sum() {
      const v = 1 + rnd(5);
      root.sum.add(v);
      want.sum += v;
    },
    push() {
      const [model, state] = item();
      root.list.push(model);
      want.list.push(state);
    },
    push3: () => some(3).forEach(([model, state]) => (root.list.push(model), want.list.push(state))),
    big() {
      if (pooled && root.pool.length - nextItem < 900) return;
      some(300).forEach(([model, state]) => (root.list.push(model), want.list.push(state)));
    },
    bigInsert() {
      if (pooled && root.pool.length - nextItem < 900) return;
      const at = rnd(want.list.length + 1);
      const all = some(300);
      root.list.insert(at, all.map(([model]) => model));
      want.list.splice(at, 0, ...all.map(([, state]) => state));
    },
    insert() {
      const [model, state] = item();
      const at = rnd(want.list.length + 1);
      root.list.insert(at, [model]);
      want.list.splice(at, 0, state);
    },
    remove() {
      if (want.list.length === 0) return;
      const at = rnd(want.list.length);
      log.push(`-${want.list[at].id}`);
      root.list.remove_ref(root.list[at]);
      want.list.splice(at, 1);
    },
    // from a list to the other, or to another place of the same one
    move() {
      if (want.list.length === 0) return;
      const at = rnd(want.list.length);
      const model = root.list[at];
      const [state] = want.list.splice(at, 1);
      log.push(`>${state.id}`);
      if (rnd(2)) {
        root.list2.push(model);
        root.list.remove_ref(model);
        want.list2.push(state);
      } else {
        const to = rnd(want.list.length + 1);
        root.list.remove_ref(model);
        root.list.insert(to, [model]);
        want.list.splice(to, 0, state);
      }
    },
    child() {
      if (want.list.length === 0) return;
      const at = rnd(want.list.length);
      root.list[at].v.set((want.list[at].v = ++n));
      log.push(`v${want.list[at].id}=${n}`);
    },
    sub() {
      if (want.list.length === 0) return;
      const at = rnd(want.list.length);
      const model = value();
      root.list[at].sub.push(model);
      want.list[at].sub.push(model.get());
      log.push(`s${want.list[at].id}+${model.get()}`);
    },
    spush() {
      const [model, state] = item();
      root.shared.push(model);
      want.shared.push(state);
    },
    sremove() {
      if (want.shared.length === 0) return;
      const [state] = want.shared.splice(rnd(want.shared.length), 1);
      log.push(`-${state.id}`);
      root.shared.remove_ref(root.shared.detect((model) => model.id.get() === state.id));
    },
    attr() {
      const name = `k${rnd(6)}`;
      const model = value();
      if (want.attrs[name] === undefined) root.attrs.add_attr(name, model);
      else root.attrs.mod_attr(name, model);
      want.attrs[name] = model.get();
      log.push(`${name}=${model.get()}`);
    },
    rem() {
      const names = Object.keys(want.attrs).filter((name) => /^k/.test(name));
      if (names.length === 0) return;
      const name = names[rnd(names.length)];
      root.attrs.rem_attr(name);
      delete want.attrs[name];
    },
    // the same attributes, in another order
    swap() {
      const names = Object.keys(want.attrs).filter((name) => /^k/.test(name));
      if (names.length === 0) return;
      const name = names[rnd(names.length)];
      const model = root.attrs[name];
      root.attrs.rem_attr(name);
      root.attrs.add_attr(name, model);
    },
    kid() {
      const name = `k${++n}`;
      const { GraphNode } = require('../graph');
      const kid = new GraphNode({ id: name, name });
      kids.set(name, kid);
      want.kids.push(name);
      log.push(`+${name}`);
      top.addChildren('kids', [kid]).catch((error) => refused.push(`${name}: ${error.status || error}`));
    },
    unkid() {
      if (want.kids.length === 0) return;
      const [name] = want.kids.splice(rnd(want.kids.length), 1);
      log.push(`-${name}`);
      const kid = kids.get(name);
      kids.delete(name);
      top.removeChildren('kids', [kid]).catch((error) => refused.push(`-${name}: ${error.status || error}`));
    },
  };
  const step = () => {
    const name = family.ops[rnd(family.ops.length)];
    log.push(name);
    ops[name]();
  };
  /** what a reader sees, the parts whose order is not told sorted, what the other program did aside */
  const seen = (state, children) => {
    const out = { ...state, shared: state.shared.slice().sort((x, y) => x.id - y.id) };
    delete out.b;
    delete out.pool;
    delete out.vals;
    if (children !== undefined) out.kids = children.slice().sort();
    else delete out.kids;
    return out;
  };
  const difference = (wanted, got) =>
    Object.keys(wanted).filter((k) => canon(wanted[k]) !== canon(got[k])).map((k) => {
      if (!['list', 'list2', 'shared'].includes(k)) return `${k}: want ${canon(wanted[k]).slice(0, 300)} got ${(canon(got[k]) || '').slice(0, 300)}`;
      const w = wanted[k].map((o) => o.id);
      const g = got[k].map((o) => o.id);
      const by = new Map(got[k].map((o) => [o.id, o]));
      const changed = wanted[k].filter((o) => by.has(o.id) && canon(by.get(o.id)) !== canon(o)).slice(0, 5).map((o) => `${canon(o)} got ${canon(by.get(o.id))}`);
      const missing = w.filter((id) => !by.has(id));
      const extra = g.filter((id) => !w.includes(id));
      const twice = g.filter((id, i) => g.indexOf(id) !== i);
      return `${k}: ${w.length} wanted ${g.length} there; missing ${missing.slice(0, 12)}; extra ${extra.slice(0, 12)}; twice ${twice.slice(0, 8)}` +
        (missing.length + extra.length + twice.length === 0 && canon(w) !== canon(g) ? `; other order ${w} / ${g}` : '') + (changed.length ? `; content ${changed}` : '');
    }).join('\n     ');

  const ways = (single ? ['cut', 'cut', 'late', 'neither', 'twice'] : ['cut', 'lost', 'neither', 'twice', 'switch']).filter((how) => !family.ways || family.ways.includes(how));
  // (without any restart: what the changes give is what this file says they give)
  if (family.ways && family.ways.includes('none')) ways.push('none');
  let bad = 0;
  let most_sent = 0;
  const startedAt = Date.now();
  for (let r = 0; r < rounds; r++) {
    await pair.inStep();
    if (!(await idle())) {
      say(`CRASH not at rest before round ${r}: ${JSON.stringify(conn.getConnectionStatus())}`);
      break;
    }
    kept.length = 0;
    FileSystem.max_batch_size = batch;
    if (want.list.length + want.list2.length + want.shared.length > most) {
      root.list.clear();
      root.list2.clear();
      for (const state of want.shared.splice(0)) root.shared.remove_ref(root.shared.detect((model) => model.id.get() === state.id));
      want.list = [];
      want.list2 = [];
      if (rnd(2)) await idle();
    }
    await fill();
    if (family.batch) FileSystem.max_batch_size = family.batch;
    log = [];
    torn.length = torn.kept.length = torn.added.length = 0;
    if (other) await other.ask('start');
    const how = ways[rnd(ways.length)];
    for (let i = 5 + rnd(25); i > 0; i--) {
      step();
      if (rnd(2)) step();
      if (rnd(2)) {
        flush();
        await sleep(rnd(3) ? rnd(30) : rnd(600));
      }
    }
    if (how === 'neither') {
      // the last request is made, or not, and never answered
      const { lost } = gate;
      gate.loseAnswers = true;
      step();
      ops.a();
      flush();
      await until(() => gate.lost > lost, 5000);
    }
    if (how === 'late') await sleep(rnd(700));
    const { sessionsOpened } = conn.getConnectionStatus();
    const dense = family.dense || rnd(4) === 0;
    const changing = async (steps, pause) => {
      for (; steps > 0; steps--) {
        step();
        await sleep(rnd(pause));
      }
    };
    /** the hub is killed (or gives its place), the program changes things meanwhile */
    const stop = async (way) => {
      const from = single ? pair : await pair.writer();
      log.push(way === 'switch' ? 'SWITCH' : 'KILL');
      const meanwhile = changing(rnd(8), 200);
      let next;
      if (way === 'switch') {
        await pair.inStep().then(() => pair.switch()).catch((error) => kept.push(`no switch: ${error.message}`));
      } else await from.kill();
      if (single) await sleep(rnd(1200)), await pair.hub.start({}, args);
      else next = await pair.writer(way === 'switch' ? undefined : from);
      log.push('BACK');
      open();
      await meanwhile;
      return { from, next };
    };
    const back = async (opened) => {
      for (let i = 0; i < 400 && !dense && conn.getConnectionStatus().sessionsOpened <= opened; i++) {
        if (rnd(4) === 0) step();
        await sleep(20);
      }
      // one change every few ms, from the moment the hub answers to the end of the loads
      for (let end = Date.now() + 8000, left = 60; dense && Date.now() < end && left > 0; await sleep(rnd(3))) {
        const { sessionsOpened: now, state } = conn.getConnectionStatus();
        if (now > opened) left--;
        if (rnd(3) === 0 && (now > opened || state !== 'disconnected' || rnd(60) === 0)) step();
        if (now > opened && rnd(4) === 0) flush();
      }
      await changing(rnd(6), 20);
    };
    const before = how === 'none' ? {} : await stop(how);
    if (how !== 'none') await back(sessionsOpened);
    if (how === 'twice') {
      await sleep(rnd(300));
      const again = conn.getConnectionStatus().sessionsOpened;
      if (!single) {
        before.from.start();
        await pair.inStep();
      }
      const second = await stop('cut');
      await back(again);
      if (!single) second.from.start();
    }
    let ok = await idle();
    let did;
    let otherSaid = [];
    if (other) {
      ok = (await other.ask('stop')).ok && ok;
      const told = await other.ask('did');
      did = told.did;
      torn.push(...told.torn);
      torn.added.push(...told.added);
      if (process.env.FUZZ_LOG) otherSaid = told.log;
      torn.kept.push(...told.whole);
    }
    await sleep(700);
    ok = (await idle()) && ok;
    if (!single && !['twice', 'switch', 'none'].includes(how)) before.from.start();
    if (conn._hub.ledger) most_sent = Math.max(most_sent, conn._hub.ledger.sent.length);
    const there = await read();
    const wanted = seen(want, family.nodes ? want.kids : undefined);
    if (did) {
      wanted[pooled ? 'sum2' : 'sum'] += did.sum;
      wanted.theirs = { first: 1, ...did.attrs };
      for (const list of ['list', 'list2']) wanted[list] = wanted[list].map((o) => (did.notes[o.id] === undefined ? o : { ...o, note: did.notes[o.id] }));
      wanted.shared = wanted.shared.concat(did.items.map((id) => ({ id, v: 0 }))).sort((x, y) => x.id - y.id);
    }
    const hub = seen(there.root, family.nodes ? there.kids : undefined);
    // (the program sees the last push of the other a little after)
    const mine = () => seen(root.get(), family.nodes ? there.kids : undefined);
    await until(() => canon(mine()) === canon(hub), 3000);
    const here = mine();
    const right = ok && refused.length === 0 && canon(wanted) === canon(hub) && canon(wanted) === canon(here) && (!did || there.root.b === did.b);
    if (right) {
      if (torn.length > 0) mended++;
      continue;
    }
    const over = there.root.sum - wanted.sum;
    const atTheCut = ok && refused.length === 0 && canon({ ...wanted, sum: 0 }) === canon({ ...hub, sum: 0 }) && canon(here) === canon(hub) && (!did || there.root.b === did.b) && torn.added.includes(over);
    if (atTheCut && torn.length === 0) torn.push(`${over} added twice, by the request at the cut`), (torn.kept.length = 0);
    if (ok && torn.length > 0 && torn.kept.length === 0) {
      say(`TORN by the hub: ${given.family} seed ${seed} round ${r} ${how}: ${torn.length} models of requests there in part (without their receipt, or the receipt without them) before the program sent it anything (${torn.slice(0, 5)})`);
      if (process.env.FUZZ_LOG) say(`   program: ${difference(wanted, here)}\n   hub: ${difference(wanted, hub)}`);
      if (process.env.FUZZ_LOG) say(`   | ${kept.filter((line) => /receipt|of the last/.test(line)).join('\n   | ')}`);
      if (otherSaid.length > 0) say(`   the other program:\n   o| ${otherSaid.filter((line) => /receipt|of the last/.test(line)).join('\n   o| ')}`);
      conn.close();
      if (other) other.kill();
      await pair.stop();
      fs.rmSync(dir, { recursive: true, force: true });
      const next = r + 1 < rounds ? spawnSync(process.execPath, [__filename, JSON.stringify({ ...given, rounds: rounds - r - 1, seed: seed + 1 })], { encoding: 'utf8', maxBuffer: 1e8 }).stdout : '';
      const result = JSON.parse((/^RESULT (.*)$/m.exec(next) || [])[1] || '{"rounds":0,"bad":0,"torn":0,"most_sent":0}');
      say(next.replace(/^RESULT .*\n/m, '').trimEnd());
      say(`RESULT ${JSON.stringify({ family: given.family, hubs, receipts: given.receipts, seed, rounds: r + 1 + result.rounds, bad: bad + result.bad, torn: 1 + result.torn, mended: mended + (result.mended || 0), most_sent: Math.max(most_sent, result.most_sent), seconds: Math.round((Date.now() - startedAt) / 1000) })}`);
      process.exit(0);
    }
    bad++;
    say(`BAD ${given.family} seed ${seed} round ${r} ${how}${ok ? '' : ', not at rest'}${refused.length ? `, refused ${refused}` : ''} ${JSON.stringify(conn.getConnectionStatus().lastSwitch || {})}\n   ops ${log.join(' ').slice(-2500)}\n   program: ${difference(wanted, here)}\n   hub: ${difference(wanted, hub)}${did && there.root.b !== did.b ? `\n   b of the other: want ${did.b} got ${there.root.b}` : ''}`);
    if (torn.kept.length > 0) say(`   not excused: ${torn.kept.join(', ')}`);
    if (process.env.FUZZ_LOG) say(`   | ${kept.join('\n   | ')}`);
    if (otherSaid.length > 0) say(`   the other program:\n   o| ${otherSaid.join('\n   o| ')}`);
    refused.length = 0;
    // the next rounds start from what is there; not the same for both, or two programs: the end
    if (did || canon(here) !== canon(hub)) {
      say(`RESULT ${JSON.stringify({ family: given.family, hubs, receipts: given.receipts, seed, rounds: r + 1, bad, torn: 0, mended, most_sent, seconds: Math.round((Date.now() - startedAt) / 1000) })}`);
      conn.close();
      if (other) other.kill();
      await pair.stop();
      fs.rmSync(dir, { recursive: true, force: true });
      process.exit(0);
    }
    const { kids: children = [], ...state } = hub;
    want = { ...fresh(), ...JSON.parse(JSON.stringify(state)), kids: children };
  }
  say(`RESULT ${JSON.stringify({ family: given.family, hubs, receipts: given.receipts, seed, rounds, bad, torn: 0, mended, most_sent, seconds: Math.round((Date.now() - startedAt) / 1000) })}`);
  open();
  conn.close();
  if (other) other.kill();
  await pair.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}

const run = process.send && process.argv.length > 3 ? second : () => main({ hubs: 1, rounds: 10, seed: 1, ...JSON.parse(process.argv[2] || '{}') });
if (require.main === module) {
  run().catch((error) => {
    process.stdout.write(`CRASH ${error && error.stack}\n${kept.slice(-20).join('\n')}\n`);
    process.exit(1);
  });
}
module.exports = { FAMILIES };
