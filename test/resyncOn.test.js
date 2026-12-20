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

// The resync hashes on (FileSystem.resync_hashes = 'on') through restarts of a real hub: the hub does not send the
// branches it has the same, only follows them; what differs is loaded, later changes are pushed.
//
//   SPINALHUB_BIN=/path/to/spinalhub (4.4.0 with resync-hashes) npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem } = require('..');
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');

describe('resync hashes on', { skip: skipBefore('4.4.0'), timeout: 240000 }, () => {
  let dir, hub, conn, root, ids;
  let paused = false;
  const realExit = process.exit;

  async function restart(env, during) {
    const before = conn.getConnectionStatus().sessionsOpened;
    paused = true;
    await hub.stop();
    await hub.start(env);
    if (during) await during();
    paused = false;
    assert.ok(
      await until(() => {
        const s = conn.getConnectionStatus();
        return s.state === 'connected' && s.sessionsOpened === before + 1 && s.lastResync && s.lastResync.at > 0;
      }, 60000),
      'the connector resynced'
    );
    await sleep(500);
    return conn.getConnectionStatus().lastResync.check;
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-resync-on-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    ids = JSON.parse(
      await new Promise((resolve, reject) =>
        execFile(process.execPath, [path.join(__dirname, 'seedResync.js'), hub.port, hub.password], { timeout: 60000 },
          (error, out) => (error ? reject(error) : resolve(out.trim().split('\n').pop())))
      )
    );
    await sleep(5000);
    await hub.stop();
    await hub.start();
    FileSystem.reconnect_max_delay = 500;
    FileSystem.resync_hashes = 'on';
    FileSystem.resync_hash_branch = 8;
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    root = await spinalCore.load(conn, '/__users__/admin/resync');
    const connection = conn._hub;
    const request = connection.request.bind(connection);
    connection.request = async (...args) => {
      while (paused) await sleep(20);
      return request(...args);
    };
  });

  after(async () => {
    process.exit = realExit;
    FileSystem.resync_hashes = 'off';
    if (conn) conn.close();
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('after a clean restart the hub sends nothing it has the same, and pushes the later changes of those models', async () => {
    const check = await restart();
    assert.equal(check.mode, 'on');
    assert.equal(check.noVerdict, 0);
    assert.equal(check.wouldSkip, check.models - 1, JSON.stringify(check));
    // the typed array (opaque) is sent again: its values are there
    assert.deepEqual(Array.from(root.arr._data), [1.5, 2, 1e-300]);
    // the session follows the models it was not sent: a change by another program reaches the connector
    await hub.change(`C ${ids.name10} pushed%20after `);
    assert.ok(await until(() => root.nodes[10].name.get() === 'pushed after', 10000), root.nodes[10].name.get());
  });

  it('a model another program changed while the connector was away is loaded, the rest is not', async () => {
    const check = await restart({}, () => hub.change(`C ${ids.name5} changed%20meanwhile C ${ids.value7} 42 `));
    assert.ok(check.wouldSkip > 0 && check.wouldSkip < check.models - 1, JSON.stringify(check));
    assert.equal(root.nodes[5].name.get(), 'changed meanwhile');
    assert.equal(root.nodes[7].value.get(), 42);
    // and its later changes are pushed too
    await hub.change(`C ${ids.name5} again `);
    assert.ok(await until(() => root.nodes[5].name.get() === 'again', 10000), root.nodes[5].name.get());
  });

  it('one item changed in a wide list: only its chunk is loaded (SpinalHub 4.5.0, resync-chunks)', async () => {
    const check = await restart({}, () => hub.change(`C ${ids.name10} chunk%20changed `));
    assert.equal(root.nodes[10].name.get(), 'chunk changed');
    // the 300 nodes (6 models each, under the branch size) were one branch: one change sent the whole list
    if (conn._hub_has('resync-chunks')) assert.ok(check.wouldSkip > 0.9 * check.models, JSON.stringify(check));
  });

  it('a branch the hub hashes as the same is not sent (shown by a hash that misses a change)', async () => {
    // the hub hashes root.s as the empty text the connector has, though it holds 'unseen': skipped, not sent. The
    // change is sent to the sessions following it at the end of its round (500 ms): over before the connector is back,
    // else its new session would follow root.s in time to get it pushed
    await restart({ SPINAL_TEST_HASH_STR_AS: `${ids.s}:` }, () => hub.change(`C ${ids.s} unseen `).then(() => sleep(1500)));
    assert.equal(root.s.get(), '');
    // followed all the same: the next change is pushed
    await hub.change(`C ${ids.s} seen `);
    assert.ok(await until(() => root.s.get() === 'seen', 10000), root.s.get());
  });
});
