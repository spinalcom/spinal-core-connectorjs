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

// A program with two connections to one hub (two parts of it that call spinalCore.connect): the models are one table,
// each change is written once.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');

describe('two connections to one hub', { skip, timeout: 200000 }, () => {
  let dir, hub, first, second, root;
  const errors = [];
  const onRejection = (error) => errors.push(error);
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const conns = () => [first, second].filter((conn) => !conn._hub.isClosed());
  const idle = () => until(() => !FileSystem.hasPendingChanges() && !FileSystem._sending_data && conns().every((conn) => conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0), 30000);
  const quiet = async () => {
    assert.ok(await idle());
    await sleep(1000);
    assert.ok(await idle());
  };
  /** what the hub has: the ids of the items of the lists, the values */
  async function read(...models) {
    const answer = await hub.change(models.map((m, i) => `l ${i} ${m._server_id} `).join(''));
    const values = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return models.map((model) => {
      if (!(model instanceof Lst)) return values.get(model._server_id);
      const items = [...answer.matchAll(new RegExp(`(?:FSo\\[${model._server_id}\\]|tmp)\\.set_or_push\\((\\d+),FSo\\[(\\d+)\\]\\)`, 'g'))];
      return items.map((m) => Number(m[2]));
    });
  }

  beforeEach(async () => {
    errors.length = 0;
    process.on('unhandledRejection', onRejection);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-two-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    const url = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
    first = spinalCore.connect(url);
    root = new Model({ sum: 0, v: 0, list: new Lst([1, 2, 3]), pool: new Lst([10, 20, 30, 40, 50]) });
    await new Promise((resolve, reject) => spinalCore.store(first, root, '/two', resolve, reject));
    second = spinalCore.connect(url);
    const same = await new Promise((resolve, reject) => spinalCore.load(second, '/two', resolve, () => reject(new Error('no load'))));
    assert.equal(same, root);
    await quiet();
  });
  afterEach(async () => {
    process.off('unhandledRejection', onRejection);
    for (const conn of [first, second]) if (conn) conn.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a push, an add(), a new model: once each', async () => {
    const made = [];
    for (let i = 0; i < 5; i++) {
      root.sum.add(10);
      root.list.push(root.pool[i]);
      made.push(new Val(100 + i));
      root.list.push(made[i]);
      await sleep(i % 2 ? 0 : 200);
    }
    await quiet();
    const wanted = [1, 2, 3, 10, 100, 20, 101, 30, 102, 40, 103, 50, 104];
    assert.equal(root.sum.get(), 50);
    assert.deepEqual(root.list.get(), wanted);
    const [sum, items] = await read(root.sum, root.list);
    assert.equal(sum, 50, 'on the hub');
    // the models of the program, not others the hub made of them for the second connection
    assert.deepEqual(items, Array.from(root.list, (item) => item._server_id));
    // (they follow each other: what is set in one after is the item of the list)
    made[4].set(7);
    await quiet();
    assert.deepEqual(await read(made[4]), [7]);
    assert.deepEqual(errors, []);
  });

  it('a value set again and again: no older one comes back in the program', async () => {
    const back = [];
    let highest = 0;
    const set = Val.prototype._set;
    root.v._set = function (value) {
      const changed = set.call(this, value);
      if (this._data < highest) back.push([highest, this._data]);
      highest = Math.max(highest, this._data);
      return changed;
    };
    for (let i = 1; i <= 400; i++) {
      root.v.set(i);
      if (i % 3 === 0) flush();
      await sleep(i % 5 ? 1 : 12);
    }
    await quiet();
    delete root.v._set;
    // (a hub before 4.4.0 does not number its changes)
    if (first._hub_has('request-ids')) assert.deepEqual(back, []);
    assert.equal(root.v.get(), 400);
    assert.deepEqual(await read(root.v), [400]);
  });

  it('a load through one sees the changes made before it, though the other one writes them', async () => {
    first._axiosInst.interceptors.request.use(async (config) => {
      // (the changes are slow to leave)
      if (/post/i.test(config.method)) await sleep(300);
      return config;
    });
    const url = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
    for (let i = 0; i < 4; i++) {
      const made = new Model({ i });
      await new Promise((resolve, reject) => spinalCore.store(first, made, `/made-${i}`, resolve, reject));
      const other = spinalCore.connect(url);
      try {
        const found = await new Promise((resolve, reject) => spinalCore.load(other, `/made-${i}`, resolve, () => reject(new Error(`made-${i} is not there`))));
        assert.equal(found, made);
      } finally {
        other.close();
      }
      assert.ok(await idle());
    }
  });

  it('one closes, or the hub restarts: the changes go on, once each', async () => {
    first.close();
    root.sum.add(1);
    root.list.push(root.pool[0]);
    await quiet();
    first = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    await until(() => first.getConnectionStatus().state === 'connected', 10000);
    await quiet();
    // (the hub writes its database every 2 s)
    await sleep(4500);
    await hub.stop();
    root.sum.add(1);
    root.list.push(root.pool[1]);
    const opened = conns().map((conn) => conn.getConnectionStatus().sessionsOpened);
    await hub.start();
    assert.ok(await until(() => conns().every((conn, i) => conn.getConnectionStatus().sessionsOpened > opened[i]), 20000));
    root.sum.add(1);
    root.list.push(root.pool[2]);
    await quiet();
    const [sum, items] = await read(root.sum, root.list);
    assert.deepEqual([sum, root.sum.get()], [3, 3]);
    assert.deepEqual(root.list.get(), [1, 2, 3, 10, 20, 30]);
    assert.deepEqual(items, Array.from(root.list, (item) => item._server_id));
  });

  it('the one that writes closes, and the program goes on at once: its list in order, the additions of all counted', { skip: skipBefore('4.5.0') }, async () => {
    const url = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
    // a hub that is not on this machine: changes are made between what it wrote and what the program reads of it
    const slow = (conn) => {
      conn._axiosInst.interceptors.request.use((config) => sleep(30).then(() => config));
      conn._axiosInst.interceptors.response.use((response) => sleep(30).then(() => response));
      return conn;
    };
    conns().forEach(slow);
    // (long enough for the changes to go on while the models are loaded back)
    for (let i = 0; i < 3000; i++) root.list.push(new Val(100000 + i));
    await quiet();
    const wanted = root.list.get();
    let sum = 0;
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 120; i++) {
        const at = (i * 977 + round) % wanted.length;
        const value = 1000 * (round + 10) + i;
        if (i % 2 === 0) (root.list.push(new Val(value)), wanted.push(value));
        if (i % 3 === 0) (root.list.insert(at, [new Val(value + 500)]), wanted.splice(at, 0, value + 500));
        if (i % 5 === 0) (root.list.remove_ref(root.list[at]), wanted.splice(at, 1));
        if (i % 7 === 0) (root.list.splice(at >> 1, 2), wanted.splice(at >> 1, 2));
        if (i % 11 === 0) (root.list.pop(), wanted.pop());
        root.sum.add(1);
        sum++;
        // another program
        if (i % 8 === 0) (await hub.change(`I ${root.sum._server_id} 100 `), (sum += 100));
        if (i % 4 === 0) flush();
        await sleep(i % 10);
        if (i === 20) {
          const [closed] = conns();
          closed.close();
          const opened = slow(spinalCore.connect(url));
          if (closed === first) first = opened;
          else second = opened;
          spinalCore.load(opened, '/two', () => undefined, () => errors.push(new Error('no load')));
        }
        assert.deepEqual(root.list.get(), wanted, `round ${round}, change ${i}`);
      }
      await quiet();
      assert.deepEqual(root.list.get(), wanted, `round ${round}`);
      const [onHub, items] = await read(root.sum, root.list);
      assert.deepEqual(items, Array.from(root.list, (item) => item._server_id), `round ${round}`);
      assert.deepEqual([root.sum.get(), onHub], [sum, sum], `round ${round}`);
    }
    assert.deepEqual(errors, []);
  });

  it('a model shared through the second connection, the first one writing: it leaves', async () => {
    const model = new Model({ shared: 1 });
    const sent = [];
    second._axiosInst.interceptors.request.use((config) => (sent.push(String(config.data)), config));
    second.share_model(model, 'file', 1, 'admin');
    root.sum.add(1);
    await quiet();
    assert.ok(model._server_id > 0 && model._server_id % 4 === 0);
    assert.deepEqual(sent.filter((text) => /\bh \d/.test(text)).map((text) => Number(/\bh (\d+)/.exec(text)[1])), [model._server_id]);
    assert.deepEqual(errors, []);
  });
});
