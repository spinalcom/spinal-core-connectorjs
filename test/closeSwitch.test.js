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

// A program with two connections to a pair of hubs (SpinalHub 4.8.0): the one that writes closes with its last request on
// its way, then the hub that writes is killed. The other connection goes on with the hub that takes over: what that one
// has of the last requests of the closed connection is not made again, what it lacks is (HubLedger.adopt).
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
const { HubPair, skip } = require('./hubPair');
const { sleep, until } = require('./realHub');

describe('a connection closes, then the hub that writes changes', { skip, timeout: 600000 }, () => {
  let dir, pair, first, second, root;
  let nth = 0;
  const wanted = { sum: 0, items: [] };
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const idle = () => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data &&
    [first, second].every((conn) => conn._hub.isClosed() || (conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0)), 60000);
  const load = (conn) => new Promise((resolve, reject) => spinalCore.load(conn, '/closes', resolve, () => reject(new Error('no load'))));
  const change = () => {
    root.sum.add(1);
    root.list.push(new Val(++nth));
    wanted.sum++;
    wanted.items.push(nth);
  };
  /** nothing comes until the connection gives the request up */
  const stopped = (config) => new Promise((_resolve, reject) => {
    const end = () => reject(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
    if (config.signal.aborted) end();
    else config.signal.addEventListener('abort', end);
  });
  async function check() {
    assert.ok(await idle(), JSON.stringify(second.getConnectionStatus()));
    await sleep(500);
    assert.ok(await idle());
    const ids = await pair.items(root.list._server_id);
    const values = await pair.read([root.sum._server_id, ...ids]);
    assert.deepEqual(ids.map((id) => Number(values.get(id))), wanted.items, 'the list on the hub');
    assert.deepEqual(ids, Array.from(root.list, (item) => item._server_id));
    assert.deepEqual([Number(values.get(root.sum._server_id)), root.sum.get()], [wanted.sum, wanted.sum]);
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-closes-'));
    pair = new HubPair(path.join(dir, 'pair'), 3);
    await pair.start();
    first = spinalCore.connect(pair.addresses());
    root = new Model({ sum: 0, list: new Lst() });
    await new Promise((resolve, reject) => spinalCore.store(first, root, '/closes', resolve, reject));
    second = first;
  });
  beforeEach(async () => {
    // the one left is the one that writes, a new one goes on after it
    for (const hub of pair.hubs) if (!hub.running()) hub.start();
    await pair.inStep();
    first = second;
    second = spinalCore.connect(pair.addresses());
    assert.equal(await load(second), root);
    assert.ok(await idle());
    change();
    assert.ok(await idle());
    await sleep(2500);
  });
  afterEach(() => first.close());
  after(async () => {
    for (const conn of [first, second]) if (conn) conn.close();
    if (pair) await pair.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  for (const [what, ran, kill] of [
    ['its request never left', false, 1500],
    ['its request was run and given to the others, never answered', true, 1500],
    ['its request was run, the hub killed at once', true, 0],
  ]) {
    it(what, async () => {
      let sent = 0;
      if (ran) {
        first._axiosInst.interceptors.response.use((answer) => {
          if (!/post/i.test(answer.config.method)) return answer;
          sent++;
          return stopped(answer.config);
        });
      } else {
        first._axiosInst.interceptors.request.use((config) => {
          if (!/post/i.test(config.method)) return config;
          sent++;
          return stopped(config);
        });
      }
      change();
      flush();
      assert.ok(await until(() => sent > 0, 5000));
      first.close();
      // (made after it closed)
      change();
      await sleep(kill);
      const { switches } = second.getConnectionStatus();
      const writer = await pair.writer();
      await writer.kill();
      assert.ok(await until(() => second.getConnectionStatus().switches > switches, 40000), 'the program did not move');
      await check();
    });
  }
});
