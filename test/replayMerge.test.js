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

// After a restart of the hub, the changes a program made shortly before it :
// sent again where the hub lost them, without undoing what another program
// changed since. The program reaches the hub through a proxy, cut while the
// hub restarts and the other program writes.
//
//   SPINALHUB_BIN=/path/to/nerve-center/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model } = require('..');
// the format of the requests to a 4.4.0 hub (binary by default): SPINAL_REQUEST_FORMAT=json|text
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
const { ThrowawayHub, OtherProgram, PausableProxy, skip, sleep, until, freePorts } = require('./throwawayHub');

describe('changes made shortly before a restart of the hub', { skip, timeout: 300000 }, () => {
  let dir;
  let hub;
  let other;
  let proxy;
  let conn;
  let root;
  let sessions = 1;
  const realExit = process.exit;
  const exits = [];

  async function flushed() {
    await until(
      () => conn._data_to_send.length === 0 && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data,
      10000
    );
    await sleep(300);
  }

  /**
   * Cuts the program from the hub, restarts the hub, runs meanwhile, then lets
   * the program reconnect. lose : kills the hub right away, it loses the last
   * changes ; otherwise stops it once they were dumped.
   */
  async function restart({ lose = false, away, meanwhile } = {}) {
    if (!lose) await sleep(3500);
    proxy.pause();
    if (away) {
      await until(() => conn.getConnectionStatus().state === 'disconnected', 5000);
      await away();
      await sleep(300);
    }
    await hub.stop(lose ? 'SIGKILL' : 'SIGTERM');
    await hub.start();
    if (meanwhile) await meanwhile();
    proxy.resume();
    sessions++;
    assert.ok(
      await until(() => {
        const status = conn.getConnectionStatus();
        return status.state === 'connected' && status.sessionsOpened === sessions;
      }, 30000),
      'reconnected'
    );
    await flushed();
    await sleep(500);
    await flushed();
  }

  /** a new Val on the hub, written by the other program : its server id */
  async function otherCreates(value) {
    const answer = await other.send(`N 1 Val C 1 ${value} `);
    return Number(answer.match(/_tmp_id_to_real\(1,\s*(\d+)\)/)[1]);
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-test-'));
    const [port, binaryPort] = await freePorts(2);
    hub = new ThrowawayHub(dir, port, binaryPort);
    other = new OtherProgram(hub);
    await hub.prepare(other);
    await hub.start();
    proxy = new PausableProxy(port);
    await proxy.start();
    FileSystem.reconnect_max_delay = 500;
    process.exit = (code) => {
      exits.push(code);
    };
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${proxy.port}/`);
    root = await spinalCore.load(conn, '/__users__/admin/reconnection');
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await proxy.close();
    if (hub) await hub.dispose();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps a value another program changed after its change', async () => {
    root.value.set(200);
    await flushed();
    const sid = root.value._server_id;
    await restart({ meanwhile: () => other.send(`C ${sid} 201 `) });
    assert.equal((await other.read([sid])).get(sid), '201', 'the hub keeps the newer value');
    assert.equal(root.value.get(), 201);
  });

  it('sends again a value the hub lost', async (t) => {
    const sid = root.value._server_id;
    let lost = false;
    for (let attempt = 0; attempt < 3 && !lost; attempt++) {
      const value = 300 + attempt;
      // dumped before the change
      await sleep(3500);
      root.value.set(value);
      await flushed();
      await restart({
        lose: true,
        meanwhile: async () => {
          lost = (await other.read([sid])).get(sid) !== String(value);
        },
      });
      assert.equal((await other.read([sid])).get(sid), String(value));
      assert.equal(root.value.get(), value);
    }
    // the premise is a hub that loses an acknowledged change on a kill -9 (written at its next dump); a hub that writes
    // it at once (bug hunt 2026-12-19, H02-1) loses nothing: the value was checked after each restart, nothing to send
    if (!lost) t.skip('the hub kept the change in every attempt: nothing was lost to send again');
  });

  it('keeps the items another program added to a list, with its own', async () => {
    const list = root.items;
    const before = list.length;
    const mine = new Model({ n: 'mine' });
    let theirs;
    await restart({
      away: () => list.push(mine),
      meanwhile: async () => {
        theirs = await otherCreates(4242);
        const items = await other.items(list._server_id);
        await other.send(`C ${list._server_id} ${[...items, theirs].join(',')} `);
      },
    });
    const onHub = await other.items(list._server_id);
    assert.equal(onHub.length, before + 2, `the hub has ${onHub.length} items, ${before} + 2 expected`);
    assert.ok(onHub.includes(mine._server_id), 'with the item of the program');
    assert.ok(onHub.includes(theirs), 'with the item of the other program');
    assert.equal(list.length, before + 2);
    const inMemory = Array.from({ length: list.length }, (_, i) => list[i]);
    assert.ok(inMemory.includes(mine) && inMemory.some((item) => item._server_id === theirs), 'the program has both');
  });

  it('removes from a list only the item it removed', async () => {
    const list = root.items;
    const removed = list[0];
    const before = list.length;
    let theirs;
    await restart({
      away: () => list.splice(0, 1),
      meanwhile: async () => {
        theirs = await otherCreates(4343);
        const items = await other.items(list._server_id);
        await other.send(`C ${list._server_id} ${[...items, theirs].join(',')} `);
      },
    });
    const onHub = await other.items(list._server_id);
    assert.equal(onHub.length, before, `the hub has ${onHub.length} items, ${before} expected`);
    assert.ok(!onHub.includes(removed._server_id), 'without the item removed');
    assert.ok(onHub.includes(theirs), 'with the item of the other program');
    assert.equal(list.length, before);
  });

  it('keeps the attributes another program added, with its own', async () => {
    let theirs;
    await restart({
      away: () => root.add_attr('mine', 7),
      meanwhile: async () => {
        theirs = await otherCreates(8);
        const attributes = await other.attributes(root._server_id);
        attributes.set('theirs', theirs);
        await other.send(`C ${root._server_id} ${[...attributes].map(([name, sid]) => `${name}:${sid}`).join(',')} `);
      },
    });
    const onHub = await other.attributes(root._server_id);
    assert.deepEqual([...onHub.keys()].sort(), ['items', 'mine', 'name', 'ptr', 'theirs', 'value']);
    assert.equal(onHub.get('theirs'), theirs);
    assert.equal(root.theirs && root.theirs._server_id, theirs);
    assert.equal(root.mine.get(), 7);
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
