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
// Prints one line per bad round, then RESULT and a JSON object. torn: the rounds where the hub that came back has a
// part of a request only (SpinalHub 4.8.0 writes the changes of a round in blocks of 500 models: killed between two
// blocks, a request is there with its receipt and without some of its values, see torn below). FUZZ_LOG=1: what the connection said in a bad round.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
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

/** another process that reads what the hub has, or that changes the same models */
async function second() {
  quiet();
  const [, , mode, text] = process.argv;
  const { hubs, nodes, seed, pooled } = JSON.parse(text);
  if (hubs.length === 1 && !pooled) FileSystem.receipts = 'always';
  const conn = spinalCore.connect(hubs.length === 1 ? hubs[0] : hubs);
  FileSystem.onConnectionError = (code) => (process.stderr.write(`second program: gave up ${code}\n`), process.exit(3));
  const root = await load(conn, '/fuzz');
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
    () => (root[pooled ? 'sum2' : 'sum'].add(100), (did.sum += 100)),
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
    } else if (cmd === 'did') process.send({ did, sees: { b: root.b.get(), sum: root.sum.get(), shared: root.shared.get().map((o) => o.id).sort(), theirs: root.theirs.get() } });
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
  const args = family.native === false ? [] : ['--graph-native'];
  const pair = single ? new One(path.join(dir, 'hub'), args) : new (require('./hubPair').HubPair)(path.join(dir, 'pair'), hubs, args);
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

  // the models of the requests the hub that took over says it has: they are not sent again
  let madeModels = new Set();
  const { recover } = conn._hub;
  if (recover) {
    conn._hub.recover = function (plan) {
      for (const [sent, fate] of plan.fates) if (fate === 'made') for (const model of sent.created) madeModels.add(model);
      return recover.call(this, plan);
    };
  }
  /**
   * all that differs is values the hub does not have (0, no text), of models created by requests whose receipt it has:
   * their creation and their value were in one request. Nothing the program could know or do
   */
  const isTorn = (wanted, here, hub) => {
    if (canon(wanted) !== canon(here)) return false;
    const { list, list2, ...rest } = wanted;
    if (Object.keys(rest).some((k) => canon(rest[k]) !== canon(hub[k]))) return false;
    return ['list', 'list2'].every((name) => wanted[name].length === hub[name].length && wanted[name].every((item, i) => {
      const there = hub[name][i];
      return Object.keys(item).every((k) => canon(item[k]) === canon(there[k]) || ((there[k] === 0 || there[k] === '') && madeModels.has(root[name][i][k])));
    }));
  };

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
  const other = family.other ? spawnSecond('other') : undefined;
  if (other) await other.ask();

  // what the changes give, by themselves
  const fresh = () => ({ a: 0, s: 'x', sum: 0, list: [], list2: [], shared: [], attrs: { first: 1 }, theirs: { first: 1 }, sum2: 0, kids: [] });
  let want = fresh();
  let n = 0;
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
  let torn = 0;
  let clear = false;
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
    if (clear || want.list.length + want.list2.length + want.shared.length > most) {
      clear = false;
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
    madeModels = new Set();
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
      for (let i = 0; i < 400 && conn.getConnectionStatus().sessionsOpened <= opened; i++) {
        if (rnd(4) === 0) step();
        await sleep(20);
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
    if (other) {
      ok = (await other.ask('stop')).ok && ok;
      did = (await other.ask('did')).did;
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
    if (right) continue;
    if (ok && refused.length === 0 && !did && isTorn(wanted, here, hub)) {
      torn++;
      clear = true;
      if (process.env.FUZZ_LOG) say(`TORN by the hub ${given.family} seed ${seed} round ${r} ${how}\n   hub: ${difference(wanted, hub)}`);
      continue;
    }
    bad++;
    say(`BAD ${given.family} seed ${seed} round ${r} ${how}${ok ? '' : ', not at rest'}${refused.length ? `, refused ${refused}` : ''} ${JSON.stringify(conn.getConnectionStatus().lastSwitch || {})}\n   ops ${log.join(' ').slice(-2500)}\n   program: ${difference(wanted, here)}\n   hub: ${difference(wanted, hub)}${did && there.root.b !== did.b ? `\n   b of the other: want ${did.b} got ${there.root.b}` : ''}`);
    if (process.env.FUZZ_LOG) say(`   | ${kept.join('\n   | ')}`);
    refused.length = 0;
    // the next rounds start from what is there; not the same for both, or two programs: the end
    if (did || canon(here) !== canon(hub)) {
      say(`RESULT ${JSON.stringify({ family: given.family, hubs, receipts: given.receipts, seed, rounds: r + 1, bad, torn, most_sent, seconds: Math.round((Date.now() - startedAt) / 1000) })}`);
      conn.close();
      if (other) other.kill();
      await pair.stop();
      fs.rmSync(dir, { recursive: true, force: true });
      process.exit(0);
    }
    const { kids: children = [], ...state } = hub;
    want = { ...fresh(), ...JSON.parse(JSON.stringify(state)), kids: children };
  }
  say(`RESULT ${JSON.stringify({ family: given.family, hubs, receipts: given.receipts, seed, rounds, bad, torn, most_sent, seconds: Math.round((Date.now() - startedAt) / 1000) })}`);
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
