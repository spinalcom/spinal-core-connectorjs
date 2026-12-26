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

// A pair behind a front, one address that leads to the hub that writes: what a page has, and the programs with an
// older connector. A change of writer is for them a restart of the hub.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test
// FRONT_CONNECTOR: the folder of an older connector to run in place of this one

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const older = process.env.FRONT_CONNECTOR;
const { spinalCore, FileSystem, Model, Lst, Val } = require(older || '..');
const { HubPair, Front, skip } = require('./hubPair');
const { sleep, until } = require('./realHub');

describe(`a pair behind a front${older ? `, connector ${require(path.join(older, 'package.json')).version}` : ''}`, { skip, timeout: 240000 }, () => {
  let dir, pair, front, conn, root;
  const realExit = process.exit;
  const exits = [];
  const pushed = new Map();
  let n = 0;
  const idle = () => until(() => !FileSystem._objects_to_send.size && !FileSystem._sending_data && conn._data_to_send.length === 0 && conn.getConnectionStatus().state === 'connected', 60000);

  before(async () => {
    process.exit = (code) => void exits.push(code);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-front-'));
    pair = new HubPair(path.join(dir, 'pair'), 3);
    await pair.start();
    front = new Front(pair);
    await front.start();
    conn = spinalCore.connect(`http://168:${pair.password}@127.0.0.1:${front.port}/`);
    // as in a page: the requests go to its address only
    if (!older) conn._hub.hubs.follows = false;
    root = new Model({ v: 0, other: 0, list: new Lst() });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/front', resolve, reject));
    assert.ok(await idle());
  });
  after(async () => {
    if (conn) conn.close();
    if (front) await front.stop();
    if (pair) await pair.stop();
    process.exit = realExit;
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(exits, [], 'the program was stopped');
  });

  /** changes all along; gives when the hub that wrote was lost */
  async function through(change) {
    const before = conn.getConnectionStatus().sessionsOpened;
    let done = false;
    const work = (async () => {
      while (!done) {
        root.v.set(++n);
        root.list.push(new Val(n));
        pushed.set(n, Date.now());
        await sleep(60);
      }
    })();
    await sleep(1500);
    const at = await change();
    await sleep(3000);
    done = true;
    await work;
    const from = Date.now();
    assert.ok(await idle(), JSON.stringify(conn.getConnectionStatus()));
    await sleep(1500);
    assert.ok(await idle());
    assert.ok(conn.getConnectionStatus().sessionsOpened > before, 'no new session');
    assert.equal(Number((await pair.read([root.v._server_id])).get(root.v._server_id)), n, 'the last value');
    // it follows its models again
    const value = n + 5000;
    await pair.post(`C ${root.other._server_id} ${value} `);
    assert.ok(await until(() => root.other.get() === value, 8000), 'the changes of the other programs do not come');
    const ids = await pair.items(root.list._server_id);
    const values = [...(await pair.read(ids)).values()].map(Number);
    const has = new Set(values);
    const missing = [...pushed.keys()].filter((i) => !has.has(i));
    const twice = ids.length - new Set(ids).size;
    console.log(`# ${n} pushed, ${missing.length} missing, ${twice} twice, idle after ${from - at} ms, ${front.requests} requests`);
    return { missing, twice, at };
  }

  it('a planned switch: nothing is lost', async () => {
    const { missing, twice } = await through(async () => {
      const at = Date.now();
      await pair.switch();
      return at;
    });
    assert.deepEqual(missing, []);
    if (!older) assert.equal(twice, 0);
  });

  it('the hub that writes killed', async () => {
    let at;
    const { missing, twice } = await through(async () => {
      const from = await pair.inStep();
      at = Date.now();
      await from.kill();
      await pair.writer(from);
      return at;
    });
    if (!older) return assert.deepEqual([missing, twice], [[], 0]);
    // an older connector: as when a hub is killed, the models created in the last second may be missing
    assert.deepEqual(missing.filter((i) => pushed.get(i) < at - 2000 || pushed.get(i) > at + 1000), []);
  });
});
