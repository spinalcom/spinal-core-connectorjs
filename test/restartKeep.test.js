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
      assert.ok(during > 0);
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
