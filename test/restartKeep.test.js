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

// One hub that restarts (any version), and changes made at the worst moments: while the models are loaded back, just
// before a second restart, while the request that creates a model is on its way. Each is on the hub once at the end.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');

describe('changes around the restarts of a hub', { skip, timeout: 400000 }, () => {
  let dir, hub, conn, root;
  // the requests wait while closed; holdAnswers: an answer waits before the program reads it
  const gate = { closed: false, holdAnswers: false, waiting: [], held: 0 };
  const open = () => {
    gate.closed = gate.holdAnswers = false;
    gate.waiting.splice(0).forEach((resolve) => resolve());
  };
  const wait = (method) => new Promise((resolve) => gate.waiting.push(Object.assign(resolve, { method })));
  /** the answers of the requests sent, not the ones of the long polls */
  const release = () => {
    const polls = gate.waiting.filter((resolve) => resolve.method === 'get');
    const posts = gate.waiting.filter((resolve) => resolve.method !== 'get');
    gate.waiting = polls;
    posts.forEach((resolve) => resolve());
  };
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const state = () => conn.getConnectionStatus().state;
  const idle = () => until(() => !FileSystem.hasPendingChanges() && state() === 'connected' && conn._data_to_send.length === 0, 30000);
  // written: the hub writes its database every 2 s
  const saved = () => sleep(4500);
  async function kill() {
    const proc = hub.proc;
    const gone = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGKILL');
    await gone;
  }
  async function values(...models) {
    const answer = await hub.change(models.map((m, i) => `l ${i} ${m._server_id} `).join(''));
    const got = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return models.map((m) => got.get(m._server_id));
  }
  async function list(model) {
    const answer = await hub.change(`l 0 ${model._server_id} `);
    const items = new Map([...answer.matchAll(/set_or_push\((\d+),FSo\[(\d+)\]\)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const got = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return [...items.values()].map((id) => got.get(id));
  }

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-restart-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    conn._axiosInst.interceptors.request.use(async (config) => {
      while (gate.closed) await wait();
      if (gate.drop && config.method === 'post') throw (gate.dropped++, Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
      return config;
    });
    conn._axiosInst.interceptors.response.use(async (response) => {
      if (gate.holdAnswers && state() === 'resyncing') {
        gate.held++;
        // (once more for each release)
        const cut = await wait(response.config.method);
        if (cut === 'cut') throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      }
      if (gate.closeOnceLoaded && state() === 'resyncing' && response.config.method === 'post') {
        gate.closeOnceLoaded = false;
        gate.closed = true;
      }
      return response;
    });
    root = new Model({ v: 0, sum: 0, list: new Lst(), attrs: new Model({ first: 1 }) });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/restart', resolve, reject));
    root.list.push(new Val(1));
    assert.ok(await idle());
    await saved();
  });
  afterEach(async () => {
    open();
    if (conn) conn.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('pushed, added and set while the models are loaded back: once each', async () => {
    for (let round = 1; round <= 2; round++) {
      await hub.stop();
      gate.held = 0;
      gate.holdAnswers = true;
      await hub.start();
      assert.ok(await until(() => gate.held > 0, 20000), 'nothing was loaded back');
      root.list.push(new Val(10 * round));
      root.sum.add(1);
      root.v.set(round);
      flush();
      await sleep(200);
      open();
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      assert.deepEqual(await list(root.list), round === 1 ? [1, 10] : [1, 10, 20], `restart ${round}`);
      assert.deepEqual(root.list.get(), round === 1 ? [1, 10] : [1, 10, 20]);
      assert.deepEqual(await values(root.v, root.sum), [round, round]);
      await saved();
    }
  });

  it('a value changed while the models are loaded back, answered, and lost by a second restart: sent again', async (t) => {
    // the models are loaded back in several requests
    const { resync_batch_size: size } = FileSystem;
    t.after(() => (FileSystem.resync_batch_size = size));
    const more = [];
    for (let i = 0; i < 6; i++) more.push(new Promise((resolve, reject) => spinalCore.store(conn, new Model({ i }), `/more${i}`, resolve, reject)));
    await Promise.all(more);
    await saved();
    // (a round of the hub may run before it is killed: the value is there, once more then)
    for (let v = 7, before = v; before === v; v++) {
      assert.ok(v < 20, 'never lost');
      FileSystem.resync_batch_size = 1;
      await hub.stop();
      gate.held = 0;
      gate.holdAnswers = true;
      await hub.start();
      assert.ok(await until(() => gate.held > 0, 20000));
      // answered by the hub that is gone just after, while the models are still being loaded back
      root.v.set(v);
      flush();
      for (let i = 0; FileSystem.hasPendingChanges() || i === 0; i++) {
        assert.ok(i < 100);
        const { held } = gate;
        release();
        await until(() => gate.held > held || !FileSystem.hasPendingChanges(), 1000);
      }
      assert.equal(state(), 'resyncing');
      const during = conn._hub.localChanges.size;
      // (a connector that sends its changes again without comparing them keeps none)
      if (conn._hub.held) assert.ok(during > 0);
      gate.closed = true;
      await kill();
      gate.holdAnswers = false;
      gate.waiting.splice(0).forEach((resolve) => resolve('cut'));
      // (all in one request this time)
      FileSystem.resync_batch_size = size;
      await sleep(100);
      await hub.start();
      [before] = await values(root.v);
      open();
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      assert.deepEqual([await values(root.v), root.v.get()], [[v], v], `the hub had ${before} after its restart, ${during} changes noted`);
      await saved();
    }
  });

  it('an item lost by the hub, pushed again: the ones other programs push meanwhile stay', { skip: skipBefore('4.6.0') }, async () => {
    // (models the hub has: it lost their place in the list only)
    const pool = Array.from({ length: 10 }, (_v, i) => new Val(100 + 10 * i));
    root.add_attr('pool', new Lst(pool));
    assert.ok(await idle());
    await saved();
    for (let n = 0; ; n++) {
      assert.ok(n < 10, 'never lost');
      const v = 100 + 10 * n;
      root.list.push(root.pool[n]);
      flush();
      assert.ok(await idle());
      await kill();
      gate.closed = true;
      await hub.start();
      const lost = !(await list(root.list)).includes(v);
      // the program has the list as this hub has it, and has not sent anything yet
      gate.closeOnceLoaded = true;
      gate.closed = false;
      gate.waiting.splice(0).forEach((resolve) => resolve());
      assert.ok(await until(() => gate.closed, 10000));
      await hub.change(`N 1 Val C 1 ${v + 1} A ${root.list._server_id} 1 `);
      open();
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      const items = await list(root.list);
      assert.ok(items.includes(v), `${v} is missing: ${items}`);
      assert.ok(items.includes(v + 1), `${v + 1}, pushed by another program, is missing: ${items}`);
      assert.equal(new Set(items).size, items.length);
      assert.deepEqual(root.list.get().slice().sort((a, b) => a - b), items.slice().sort((a, b) => a - b));
      if (lost) return;
      await saved();
    }
  });

  it('an insertion lost by the hub, the list changed again while the models are loaded back: both', async () => {
    root.add_attr('pool', new Lst(Array.from({ length: 80 }, (_v, i) => 100 + i)));
    root.add_attr('places', new Lst([1, 2, 3]));
    assert.ok(await idle());
    await saved();
    let next = 0;
    let lost = 0;
    for (let round = 0; round < 6; round++) {
      const [one, two] = [root.pool[next++], root.pool[next++]];
      root.places.insert(1, [one]);
      flush();
      await sleep(8);
      assert.ok(await idle());
      await kill();
      const onChange = FileSystem.onConnectionStateChange;
      let changed = false;
      FileSystem.onConnectionStateChange = (status) => {
        if (status.state !== 'resyncing' || changed) return;
        changed = true;
        setTimeout(() => (root.places.push(two), flush()), round % 3);
      };
      const { sessionsOpened } = conn.getConnectionStatus();
      await hub.start();
      if (!(await list(root.places)).includes(one.get())) lost++;
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      FileSystem.onConnectionStateChange = onChange;
      const items = await list(root.places);
      assert.deepEqual(root.places.get(), items);
      assert.deepEqual([one.get(), two.get()].filter((v) => !items.includes(v)), [], `round ${round}, ${lost} lost by the hub: ${items}`);
      assert.equal(items.indexOf(one.get()), 1);
      await saved();
    }
    assert.ok(lost > 0, 'never lost');
  });

  it('an insertion lost by a hub that comes back with a part of the push before it: at its place', { skip: skipBefore('4.6.0') }, async () => {
    root.add_attr('places', new Lst([1, 2, 3, 4, 5, 6]));
    root.add_attr('pool', new Lst([100]));
    assert.ok(await idle());
    await saved();
    const [one] = root.pool;
    root.places.push(new Val(7));
    root.places.push(new Val(8));
    flush();
    assert.ok(await idle());
    await sleep(2500);
    for (let turn = 0; ; turn++) {
      root.places.insert(1, [one]);
      flush();
      await sleep(8);
      assert.ok(await idle());
      await kill();
      gate.closed = true;
      await hub.start();
      if (!(await list(root.places)).includes(100)) break;
      // (a round of the hub ran before the kill: it has the insertion)
      assert.ok(turn < 6, 'the insertion was never lost');
      open();
      assert.ok(await idle());
      root.places.remove(one);
      assert.ok(await idle());
      await sleep(2500);
    }
    assert.deepEqual(await list(root.places), [1, 2, 3, 4, 5, 6, 7, 8]);
    // the state a round leaves when it comes to the list in the middle of a request: the first push, not the second
    await hub.change(`X ${root.places._server_id} ${root.places[8]._server_id} `);
    assert.deepEqual(await list(root.places), [1, 2, 3, 4, 5, 6, 7]);
    const { sessionsOpened } = conn.getConnectionStatus();
    open();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    const wanted = [1, 100, 2, 3, 4, 5, 6, 7, 8];
    assert.deepEqual(root.places.get(), wanted, 'in the program');
    assert.deepEqual(await list(root.places), wanted, 'on the hub');
  });

  it('an item moved, lost by a hub that comes back with a part of the push before it; another inserted long before: in order', { skip: skipBefore('4.6.0') }, async () => {
    const before = FileSystem.replay_window;
    FileSystem.replay_window = 3000;
    try {
      root.add_attr('places', new Lst([1, 2, 3, 4]));
      root.add_attr('pool', new Lst([100]));
      assert.ok(await idle());
      // (in the window all along: its first changes are older than it, the hub has them for sure)
      root.places.push(new Val(5));
      root.places.insert(1, [root.pool[0]]);
      for (let i = 6; i < 11; i++) {
        await sleep(1000);
        root.places.push(new Val(i));
        flush();
        assert.ok(await idle());
      }
      root.places.push(new Val(11));
      root.places.push(new Val(12));
      flush();
      assert.ok(await idle());
      await sleep(2500);
      let wanted;
      for (let turn = 0; ; turn++) {
        const saved = root.places.get();
        const moved = root.places[4];
        root.places.splice(4, 1);
        root.places.insert(0, [moved]);
        flush();
        await sleep(8);
        assert.ok(await idle());
        wanted = root.places.get();
        await kill();
        gate.closed = true;
        await hub.start();
        const there = await list(root.places);
        if (there.join() === saved.join()) break;
        // (a round of the hub ran before the kill: it has the move)
        assert.ok(turn < 6, 'the move was never lost');
        open();
        assert.ok(await idle());
        await sleep(2500);
      }
      await hub.change(`X ${root.places._server_id} ${root.places[12]._server_id} `);
      const { sessionsOpened } = conn.getConnectionStatus();
      open();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      assert.deepEqual(root.places.get(), wanted, 'in the program');
      assert.deepEqual(await list(root.places), wanted, 'on the hub');
    } finally {
      FileSystem.replay_window = before;
    }
  });

  it('an insertion the hub has, and a push that waits, as an older state of the list comes: all there', { skip: skipBefore('4.6.15') }, async () => {
    root.add_attr('places', new Lst([1, 2, 3]));
    root.add_attr('pool', new Lst([100, 101, 102, 103]));
    assert.ok(await idle());
    await saved();
    const [first, sent, waits, after] = root.pool;
    await kill();
    root.places.push(first);
    const { sessionsOpened } = conn.getConnectionStatus();
    // the models loaded back come with a long poll: held. The answers to what is sent are not
    gate.holdAnswers = true;
    await hub.start();
    const has = async (item) => {
      for (let i = 0; i < 400; i++) {
        release();
        if (state() === 'resyncing' && !FileSystem.hasPendingChanges() && (await list(root.places)).includes(item.get())) return true;
        await sleep(10);
      }
      return false;
    };
    assert.ok(await has(first));
    root.places.insert(1, [sent]);
    flush();
    assert.ok(await has(sent));
    for (let i = 0; i < 10; i++) release(), await sleep(10);
    assert.equal(state(), 'resyncing');
    root.places.push(waits);
    open();
    for (let i = 0; i < 200 && root.places.get().includes(sent.get()) && FileSystem._objects_to_send.has(root.places.model_id); i++) await new Promise(setImmediate);
    root.places.insert(1, [after]);
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    const wanted = [1, 103, 101, 2, 3, 100, 102];
    assert.deepEqual(root.places.get(), wanted, 'in the program');
    assert.deepEqual(await list(root.places), wanted, 'on the hub');
  });

  /** the hub is away and back, another program changes something before this one is */
  async function changedMeanwhile(commands) {
    const { sessionsOpened } = conn.getConnectionStatus();
    gate.closed = true;
    await hub.stop();
    await hub.start();
    await hub.change(commands);
    open();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
  }

  it('an insertion lost and put back, an item another program takes out before the next restart: it stays out', { skip: skipBefore('4.6.0') }, async () => {
    // (what is put back moves the other items, and none of them is a change of this program)
    root.add_attr('places', new Lst([1, 2, 3, 4, 5, 6]));
    root.add_attr('pool', new Lst([100, 101, 102, 103, 104, 105]));
    assert.ok(await idle());
    await saved();
    let lost = false;
    for (let n = 0; !lost; n++) {
      assert.ok(n < 6, 'never lost');
      root.places.insert(0, [root.pool[n]]);
      flush();
      assert.ok(await idle());
      const { sessionsOpened } = conn.getConnectionStatus();
      gate.closed = true;
      await kill();
      await hub.start();
      lost = !(await list(root.places)).includes(100 + n);
      open();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      if (!lost) await saved();
    }
    await sleep(2500);
    const wanted = root.places.get().filter((v) => v !== 3);
    const third = Array.from(root.places).find((item) => item.get() === 3);
    await changedMeanwhile(`X ${root.places._server_id} ${third._server_id} `);
    assert.deepEqual(await list(root.places), wanted, 'on the hub');
    assert.deepEqual(root.places.get(), wanted, 'in the program');
  });

  it('a hub that restarts every few seconds: an item taken out long before, that another program puts back, stays', { skip: skipBefore('4.6.0') }, async () => {
    root.add_attr('places', new Lst([1, 2, 3]));
    root.add_attr('pool', new Lst([100, 101, 102, 103, 104, 105, 106, 107, 108, 109]));
    assert.ok(await idle());
    await saved();
    const second = root.places[1];
    root.add_attr('kept', new Lst([second]));
    root.places.remove_ref(second);
    flush();
    assert.ok(await idle());
    // (the list changes all along: it is compared after each restart)
    let next = 0;
    for (const end = Date.now() + FileSystem.replay_window + 8000; Date.now() < end; ) {
      root.places.push(root.pool[next++ % 10]);
      flush();
      assert.ok(await idle());
      await sleep(2500);
      await changedMeanwhile('');
    }
    root.places.push(root.pool[next++ % 10]);
    flush();
    assert.ok(await idle());
    await sleep(2500);
    await changedMeanwhile(`A ${root.places._server_id} ${second._server_id} `);
    assert.ok((await list(root.places)).includes(2), `on the hub: ${await list(root.places)}`);
    assert.ok(root.places.get().includes(2), `in the program: ${root.places.get()}`);
  });

  it('a list items go through while the hub is away: what is kept of its changes stays small', async () => {
    root.add_attr('events', new Lst(Array.from({ length: 20 }, (_v, i) => i)));
    assert.ok(await idle());
    await saved();
    await kill();
    for (let i = 20; i < 5020; i++) {
      root.events.push(new Val(i));
      root.events.shift();
      if (i % 500 === 0) await sleep(1);
    }
    const { own } = conn._hub.tracked.get(root.events);
    const notes = Array.isArray(own) ? own.length : own.size();
    assert.ok(notes <= 40, `${notes} notes for a list of 20 items`);
    const { sessionsOpened } = conn.getConnectionStatus();
    await hub.start();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    const wanted = Array.from({ length: 20 }, (_v, i) => 5000 + i);
    assert.deepEqual(root.events.get(), wanted);
    assert.deepEqual(await list(root.events), wanted);
  });

  it('pushed, taken out and added just before the hub is killed, and again while it is away: all there', async () => {
    root.add_attr('pool', new Lst(Array.from({ length: 80 }, (_v, i) => 100 + i)));
    root.add_attr('events', new Lst([1, 2, 3]));
    assert.ok(await idle());
    await saved();
    let next = 0;
    let lost = 0;
    let sum = 0;
    const wanted = [1, 2, 3];
    const change = () => {
      wanted.push(100 + next);
      root.events.push(root.pool[next++]);
      wanted.shift();
      root.events.remove_ref(root.events[0]);
      root.sum.add(5);
      sum += 5;
    };
    for (let round = 0; round < 6; round++) {
      change();
      flush();
      await sleep(5);
      assert.ok(await idle());
      await kill();
      // round 0: nothing while it is away; 1: while it is away; 2: and while the models are loaded back
      if (round % 3 > 0) change();
      const onChange = FileSystem.onConnectionStateChange;
      let changed = round % 3 < 2;
      FileSystem.onConnectionStateChange = (status) => {
        if (status.state !== 'resyncing' || changed) return;
        changed = true;
        setTimeout(() => (change(), flush()), round);
      };
      const { sessionsOpened } = conn.getConnectionStatus();
      gate.closed = true;
      await hub.start();
      if (!(await list(root.events)).includes(100 + next - (round % 3 > 0 ? 2 : 1))) lost++;
      open();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      FileSystem.onConnectionStateChange = onChange;
      assert.ok(changed);
      assert.deepEqual(await list(root.events), wanted, `round ${round}, on the hub`);
      assert.deepEqual(root.events.get(), wanted, `round ${round}, in the program`);
      assert.deepEqual([await values(root.sum), root.sum.get()], [[sum], sum], `round ${round}`);
      await saved();
    }
    assert.ok(lost > 2, `lost ${lost} times`);
  });

  it('pushed just before the hub is killed, and while it is away; another program pushes before this one is back: all there', { skip: skipBefore('4.5.0') }, async () => {
    root.add_attr('pool', new Lst(Array.from({ length: 20 }, (_v, i) => 100 + i)));
    root.add_attr('events', new Lst([1, 2, 3]));
    assert.ok(await idle());
    await saved();
    for (let n = 0; ; n += 2) {
      assert.ok(n < 20, 'never lost');
      root.events.push(root.pool[n]);
      flush();
      await sleep(5);
      assert.ok(await idle());
      const { sessionsOpened } = conn.getConnectionStatus();
      gate.closed = true;
      await kill();
      root.events.push(root.pool[n + 1]);
      await hub.start();
      const lost = !(await list(root.events)).includes(100 + n);
      await hub.change(`N 1 Val C 1 ${1000 + n} A ${root.events._server_id} 1 `);
      open();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      const items = await list(root.events);
      assert.deepEqual([100 + n, 101 + n, 1000 + n].filter((v) => !items.includes(v)), [], `the hub: ${items}`);
      assert.equal(new Set(items).size, items.length, `twice: ${items}`);
      assert.deepEqual(root.events.get(), items);
      if (lost) return;
      await saved();
    }
  });

  it('pushed while the models are loaded back, an older state of the list comes, another program pushed since: both', { skip: skipBefore('4.5.0') }, async () => {
    root.add_attr('places', new Lst([1, 2, 3]));
    root.add_attr('pool', new Lst([100, 101, 102]));
    assert.ok(await idle());
    await saved();
    const [first, sent, other] = root.pool;
    await kill();
    root.places.push(first);
    const { sessionsOpened } = conn.getConnectionStatus();
    // the models loaded back come with a long poll: held. The answers to what is sent are not
    gate.holdAnswers = true;
    await hub.start();
    const has = async (item) => {
      for (let i = 0; i < 400; i++) {
        release();
        if (state() === 'resyncing' && !FileSystem.hasPendingChanges() && (await list(root.places)).includes(item.get())) return true;
        await sleep(10);
      }
      return false;
    };
    assert.ok(await has(first));
    root.places.push(sent);
    flush();
    assert.ok(await has(sent));
    for (let i = 0; i < 10; i++) release(), await sleep(10);
    assert.equal(state(), 'resyncing');
    await hub.change(`A ${root.places._server_id} ${other._server_id} X ${root.places._server_id} ${root.places[0]._server_id} `);
    open();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    assert.deepEqual(await list(root.places), [2, 3, 100, 101, 102], 'on the hub');
    assert.deepEqual(root.places.get(), [2, 3, 100, 101, 102], 'in the program');
  });

  it('an older state of a list comes while a push waits: what this program pushed since stays in its list', { skip: skipBefore('4.5.0') }, async () => {
    root.add_attr('places', new Lst([1, 2, 3]));
    root.add_attr('pool', new Lst([100, 101, 102]));
    assert.ok(await idle());
    await saved();
    const [first, sent, waits] = root.pool;
    await kill();
    root.places.push(first);
    gate.holdAnswers = true;
    await hub.start();
    const has = async (item) => {
      for (let i = 0; i < 400; i++) {
        release();
        if (state() === 'resyncing' && !FileSystem.hasPendingChanges() && (await list(root.places)).includes(item.get())) return true;
        await sleep(10);
      }
      return false;
    };
    assert.ok(await has(first));
    root.places.push(sent);
    flush();
    assert.ok(await has(sent));
    for (let i = 0; i < 10; i++) release(), await sleep(10);
    assert.equal(state(), 'resyncing');
    // it waits as the state of before the push comes with the long poll
    root.places.push(waits);
    open();
    let missing = 0;
    for (let i = 0; i < 500 && !(state() === 'connected' && !FileSystem.hasPendingChanges()); i++) {
      if (!root.places.get().includes(101)) missing++;
      await new Promise(setImmediate);
    }
    assert.equal(missing, 0, 'taken out of the list of the program for a while');
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    assert.deepEqual(await list(root.places), [1, 2, 3, 100, 101, 102], 'on the hub');
    assert.deepEqual(root.places.get(), [1, 2, 3, 100, 101, 102], 'in the program');
  });

  it('an item put in the middle of a list others change too, lost by the hub: back, over none of what they push meanwhile', { skip: skipBefore('4.6.0') }, async () => {
    root.add_attr('places', new Lst([1, 2]));
    root.add_attr('pool', new Lst(Array.from({ length: 10 }, (_v, i) => 100 + 10 * i)));
    assert.ok(await idle());
    await saved();
    for (let n = 0; ; n++) {
      assert.ok(n < 10, 'never lost');
      const v = 100 + 10 * n;
      // another program changes the list just after this one
      root.places.push(new Val(3 + 10 * n));
      flush();
      assert.ok(await idle());
      await hub.change(`N 1 Val C 1 ${v + 1} A ${root.places._server_id} 1 `);
      assert.ok(await until(() => root.places.get().includes(v + 1), 10000));
      await sleep(2500);
      root.places.insert(1, [root.pool[n]]);
      flush();
      assert.ok(await idle());
      await kill();
      gate.closed = true;
      await hub.start();
      const lost = !(await list(root.places)).includes(v);
      // the program has the list as this hub has it, and has not sent anything yet
      gate.closeOnceLoaded = true;
      gate.closed = false;
      gate.waiting.splice(0).forEach((resolve) => resolve());
      assert.ok(await until(() => gate.closed, 10000));
      await hub.change(`N 1 Val C 1 ${v + 2} A ${root.places._server_id} 1 `);
      open();
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      const items = await list(root.places);
      assert.deepEqual([v, v + 1, v + 2].filter((x) => !items.includes(x)), [], `missing: ${items}`);
      assert.equal(new Set(items).size, items.length, `twice: ${items}`);
      assert.deepEqual(root.places.get(), items);
      if (lost) return;
      await saved();
    }
  });

  it('changes made while the hub is away wait for its state: told as pending until they are on it', async () => {
    root.add_attr('pool', new Lst([new Val(2), new Val(3)]));
    assert.ok(await idle());
    await saved();
    root.list.push(root.pool[0]);
    root.sum.add(5);
    root.attrs.first.set(5);
    flush();
    assert.ok(await idle());
    await kill();
    root.list.push(root.pool[1]);
    root.sum.add(6);
    gate.holdAnswers = true;
    await hub.start();
    assert.ok(await until(() => state() === 'resyncing', 20000));
    await sleep(300);
    const pending = FileSystem.hasPendingChanges();
    if (!(await list(root.list)).includes(3)) assert.equal(pending, true);
    open();
    assert.ok(await until(() => !FileSystem.hasPendingChanges(), 20000));
    assert.deepEqual(await list(root.list), [1, 2, 3]);
    assert.deepEqual(await values(root.attrs.first, root.sum), [5, 11]);
  });

  it('a push the hub did not answer, sent again to the restarted hub: over none of the changes of another program', { skip: skipBefore('4.5.0') }, async () => {
    root.add_attr('pool', new Lst([new Val(2), new Val(3)]));
    root.list.push(new Val(9));
    assert.ok(await idle());
    // (what was pushed in the last 10 s may have been lost by the hub: it would be pushed again)
    await sleep(12000);
    root.v.set(1);
    assert.ok(await idle());
    // the request leaves, and is lost on its way
    gate.drop = true;
    gate.dropped = 0;
    root.list.push(root.pool[0]);
    root.list.remove_ref(root.list[0]);
    flush();
    // (twice: it is in text the second time)
    assert.ok(await until(() => gate.dropped > 1, 10000));
    await kill();
    await sleep(300);
    const { sessionsOpened } = conn.getConnectionStatus();
    gate.closed = true;
    await hub.start();
    await hub.change(`N 1 Val C 1 1000 A ${root.list._server_id} 1 X ${root.list._server_id} ${root.list[0]._server_id} `);
    gate.drop = false;
    open();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    assert.deepEqual((await list(root.list)).sort(), [1000, 2]);
    assert.deepEqual(root.list.get().sort(), [1000, 2]);
  });

  for (const [what, change, wanted] of [
    ['emptied', (list) => list.clear(), [1000]],
    ['its last item taken out', (list) => list.pop(), [1, 2, 1000]],
    ['an item put first', (list, pool) => list.insert(0, [pool[0]]), [1, 2, 3, 7, 1000]],
    ['emptied and filled again', (list, pool) => (list.clear(), list.push(pool[0])), [7, 1000]],
  ]) {
    it(`a list ${what}, the hub killed before it answers: over none of the changes of another program`, async () => {
      root.add_attr('pool', new Lst([new Val(7)]));
      root.list.push(new Val(2));
      root.list.push(new Val(3));
      assert.ok(await idle());
      await sleep(12000);
      root.v.set(1);
      assert.ok(await idle());
      const ids = Array.from(root.list, (item) => item._server_id).join(',');
      gate.drop = true;
      gate.dropped = 0;
      change(root.list, root.pool);
      flush();
      assert.ok(await until(() => gate.dropped > 1, 10000));
      await kill();
      await sleep(300);
      const { sessionsOpened } = conn.getConnectionStatus();
      gate.closed = true;
      await hub.start();
      // (a hub before 4.5.0 takes a whole list only)
      await hub.change(`N 1 Val C 1 1000 ${conn._hub_has('list-ops') ? `A ${root.list._server_id} 1` : `C ${root.list._server_id} ${ids},1`} `);
      gate.drop = false;
      open();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      assert.deepEqual((await list(root.list)).sort((a, b) => a - b), wanted);
      assert.deepEqual(root.list.get().sort((a, b) => a - b), wanted);
    });
  }

  it('an attribute added, the hub killed before it answers: the one another program adds stays', async () => {
    await sleep(12000);
    root.v.set(1);
    assert.ok(await idle());
    gate.drop = true;
    gate.dropped = 0;
    root.attrs.add_attr('mine', 5);
    flush();
    assert.ok(await until(() => gate.dropped > 1, 10000));
    await kill();
    await sleep(300);
    const { sessionsOpened } = conn.getConnectionStatus();
    gate.closed = true;
    await hub.start();
    await hub.change(`N 1 Val C 1 7 C ${root.attrs._server_id} first:${root.attrs.first._server_id},other:1 `);
    gate.drop = false;
    open();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    assert.deepEqual(root.attrs.get(), { first: 1, other: 7, mine: 5 });
    const answer = await hub.change(`l 0 ${root.attrs._server_id} `);
    for (const name of ['first', 'other', 'mine']) assert.ok(answer.includes(name), `${name}: ${answer}`);
  });

  it('a new item the hub lost with its last seconds: the others pushed since are there', async () => {
    // (a model made in the last second before a kill is not made again; the hub ignores a whole push that names it)
    for (let round = 0; ; round++) {
      assert.ok(round < 5, 'never lost');
      root.list.push(new Val(100 + round));
      flush();
      await sleep(5);
      assert.ok(await idle());
      await kill();
      root.list.push(new Val(200 + round));
      await hub.start();
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      const items = await list(root.list);
      assert.ok(items.includes(200 + round), `the hub: ${items}`);
      assert.deepEqual(root.list.get(), items);
      if (!items.includes(100 + round)) return;
      await saved();
    }
  });

  it('attributes, one taken out and one replaced while no hub answers, the one replaced having been so just before: both', async () => {
    // (the hub gives the one taken out again: it comes after the others in the program. In another order the same
    // attributes were taken for the state of another program, whose value of k is newer)
    const names = ['z', 'y', 'x'];
    for (const name of [...names, 'k']) root.attrs.add_attr(name, new Val(0));
    assert.ok(await idle());
    await sleep(12000);
    for (let round = 1; round <= 3; round++) {
      root.attrs.mod_attr('k', new Val(10 * round));
      flush();
      assert.ok(await idle());
      await saved();
      const { sessionsOpened } = conn.getConnectionStatus();
      await kill();
      await sleep(300);
      root.attrs.mod_attr('k', new Val(10 * round + 1));
      root.attrs.rem_attr(names[round - 1]);
      await hub.start();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      const there = await hub.change(`l 0 ${root.attrs._server_id} `);
      const seen = { first: 1, ...Object.fromEntries(names.slice(round).map((name) => [name, 0])), k: 10 * round + 1 };
      assert.deepEqual(root.attrs.get(), seen, `round ${round}`);
      assert.ok(there.includes(String(root.attrs.k._server_id)), `round ${round}, the hub`);
      assert.ok(!new RegExp(`\\b${names[round - 1]}\\b`).test(there), `round ${round}, the hub: ${there.slice(0, 600)}`);
    }
  });

  it('a load the hub answered, its data lost with the long poll and the hub: asked again', { skip: skipBefore('4.4.0') }, async () => {
    const made = await hub.change('N 1 Val C 1 42 ');
    const id = Number(/(\d{5,})/.exec(made)[1]);
    await saved();
    const cut = conn._axiosInst.interceptors.response.use((response) => {
      if (response.config.method === 'get') throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      return response;
    });
    // (the long poll on its way left before)
    await hub.change(`C ${root.v._server_id} 5 `);
    assert.ok(await until(() => root.v.get() === 5));
    let state = 'waits';
    conn.load_ptr(id).then((model) => (state = model.get()), (error) => (state = String(error)));
    flush();
    await sleep(600);
    assert.equal(state, 'waits');
    assert.equal(conn._hub.unanswered, null);
    await kill();
    await hub.start();
    conn._axiosInst.interceptors.response.eject(cut);
    assert.ok(await until(() => state !== 'waits', 15000), 'never settled');
    assert.equal(state, 42);
  });

  it('a model that is no more, and an account that reads everything: the paths are not loaded again; few are kept', { skip: skipBefore('4.8.0') }, async () => {
    await Promise.all(Array.from({ length: 300 }, (_v, i) => conn.load(`/nowhere${i}`).catch(() => 0)));
    await conn.load('/');
    assert.ok(conn._loaded_paths().includes('/'));
    assert.ok(conn._loaded_paths().length <= 256, `${conn._loaded_paths().length} paths kept`);
    // (the tests before this one left models the hub has no more)
    const restart = async () => {
      const { sessionsOpened } = conn.getConnectionStatus();
      await hub.stop();
      await hub.start();
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      return conn.getConnectionStatus().lastResync.missing;
    };
    const missing = await restart();
    // in memory with an id the hub does not have
    const gone = new Val(1);
    gone._server_id = root._server_id + 4 * 2 ** 30;
    FileSystem._models.set(gone._server_id, gone);
    const asked = [];
    const { load } = conn;
    conn.load = function (where, ...more) {
      asked.push(where);
      return load.call(this, where, ...more);
    };
    const more = await restart();
    FileSystem._models.delete(gone._server_id);
    assert.equal(more, missing + 1);
    assert.deepEqual(asked, []);
  });

  it('a value changed while the request that creates it is on its way, then again, both lost: the last one', async () => {
    const made = new Model({ v: 0 });
    root.attrs.add_attr('made', made);
    flush();
    made.v.set(1);
    await sleep(0);
    gate.closed = true;
    await saved();
    open();
    assert.ok(await idle());
    made.v.set(2);
    flush();
    assert.ok(await idle());
    await kill();
    gate.closed = true;
    await hub.start();
    const [before] = await values(made.v);
    open();
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
    assert.deepEqual([await values(made.v), made.v.get()], [[2], 2], `the hub had ${before} after its restart`);
  });
});
