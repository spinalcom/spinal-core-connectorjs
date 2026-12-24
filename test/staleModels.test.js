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

// The models in memory follow the hub through every way a program gets back to it (2026-12-24, /etc/Status frozen
// after a second connect): the models are kept by server id for the whole program, so a model loaded through a
// connection is still in memory when that connection is closed and another one is opened. Checked for:
// - the automatic reconnection of one connection after a restart of the hub (an organ that runs for months): the
//   values changed while it was away, the changes pushed after, for a model loaded by its path, one loaded through a
//   pointer, one of a list of pointers, and /etc/Status (written by the hub itself);
// - a second connection opened by the program after closing the first, the hub still running;
// - the same after a restart of the hub (the sequence of the finding);
// - two connections open, the one that loaded the models closes;
// - a second connection that only opens a session and closes (nothing handed over), one that loads a model and closes
//   (that model followed again through the first one).
// Every connection goes through the same address (a proxy, to cut the first one from the hub): the models in memory
// are those of the hub at that address. Another program changes the models with raw requests. The Status pushes come at second 0 of each minute: each case
// waits for one (up to 70 s).
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem } = require('..');
const { ThrowawayHub, OtherProgram, PausableProxy, skip, sleep, until, freePorts } = require('./throwawayHub');

/** /etc/Status of a connection, through its directory and pointer as a program reads it (hubCounters does the same) */
async function statusOf(conn) {
  const etc = await conn.load('/etc');
  for (let i = 0; i < etc.length; i++) if (etc[i].name.get() === 'Status') return etc[i].load();
  throw new Error('no /etc/Status');
}

describe('the models in memory follow the hub after a reconnection or a new connection', { skip, timeout: 600000 }, () => {
  let dir;
  let hub;
  let other;
  let proxy;
  const conns = [];
  const realExit = process.exit;
  const exits = [];
  // the models of the program, from the first connection: never loaded again unless said
  let root;
  let target;
  let node;
  let status;
  let race;

  /** the values the hub has, read by another program */
  const hubValues = async () => {
    const ids = [root.value, target.counter, node.value, status.elapsed_time, status.boot_timestamp].map((m) => m._server_id);
    const read = await other.read(ids);
    return ids.map((id) => Number(read.get(id)));
  };
  const local = () => [root.value.get(), target.counter.get(), node.value.get()];
  /** another program writes these three values (root by path, target by pointer, node from a list of pointers) */
  const change = (a, b, c) =>
    other.send(`C ${root.value._server_id} ${a} C ${target.counter._server_id} ${b} C ${node.value._server_id} ${c} `);
  const same = (want) => until(() => local().join() === want.join(), 8000);

  /** the next Status push of the hub (second 0 of a minute) reaches the program */
  async function statusPushed(what) {
    const from = status.elapsed_time.get();
    const ok = await until(() => status.elapsed_time.get() !== from, 70000);
    const [, , , elapsed] = await hubValues();
    assert.ok(ok, `${what}: /etc/Status not updated in 70 s (elapsed_time ${status.elapsed_time.get()} here, ${elapsed} on the hub)`);
  }

  /** the state of /etc/Status here is the hub's (boot_timestamp tells a restarted hub) */
  async function statusIsHubs(what) {
    let hubs;
    let ok = false;
    for (const started = Date.now(); !ok && Date.now() - started < 8000; await sleep(200)) {
      hubs = await hubValues();
      ok = status.boot_timestamp.get() === hubs[4];
    }
    assert.ok(ok, `${what}: boot_timestamp ${status.boot_timestamp.get()} here, ${hubs && hubs[4]} on the hub`);
  }

  async function restart() {
    await hub.stop();
    // boot_timestamp counts seconds
    await sleep(1100);
    await hub.start();
  }

  const connect = (port) => {
    const conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${port}/`);
    conns.push(conn);
    return conn;
  };
  const connected = (conn, sessions) =>
    until(() => {
      const s = conn.getConnectionStatus();
      return s.state === 'connected' && s.sessionsOpened === sessions;
    }, 30000);

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-stale-'));
    const [port, binaryPort] = await freePorts(2);
    hub = new ThrowawayHub(dir, port, binaryPort);
    other = new OtherProgram(hub);
    await hub.prepare(other);
    await hub.start();
    proxy = new PausableProxy(hub.port);
    await proxy.start();
    FileSystem.reconnect_max_delay = 1000;
    process.exit = (code) => {
      exits.push(code);
    };
  });

  after(async () => {
    process.exit = realExit;
    for (const conn of conns) conn.close();
    if (proxy) await proxy.close();
    if (hub) await hub.dispose();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('one connection through a restart of the hub (automatic reconnection): changes made while away and after', async () => {
    const conn = connect(proxy.port);
    root = await spinalCore.load(conn, '/__users__/admin/reconnection');
    target = await root.ptr.load();
    race = await spinalCore.load(conn, '/__users__/admin/race');
    node = await race.items[7].load();
    status = await statusOf(conn);
    assert.ok(status.boot_timestamp && status.elapsed_time, 'Status has boot_timestamp and elapsed_time');
    const bootBefore = status.boot_timestamp.get();

    // the program is cut from the hub, the hub restarts, another program changes the models meanwhile
    proxy.pause();
    await restart();
    await change(101, 102, 103);
    proxy.resume();
    assert.ok(await connected(conn, 2), 'a new session');
    assert.ok(await same([101, 102, 103]), `the changes made while away: ${local()}`);
    await statusIsHubs('after the reconnection');
    assert.notEqual(status.boot_timestamp.get(), bootBefore);

    await change(201, 202, 203);
    assert.ok(await same([201, 202, 203]), `the changes pushed after the reconnection: ${local()}`);
    await statusPushed('after the reconnection');
    // a load through the pointer gives the same instance
    assert.equal(await root.ptr.load(), target);
  });

  it('a second connection after the first was closed, the hub still running', async () => {
    conns[0].close();
    await change(301, 302, 303);
    const conn = connect(proxy.port);
    // loaded again: the same instances (root by its path, target through its pointer); node is not loaded again
    assert.equal(await spinalCore.load(conn, '/__users__/admin/reconnection'), root);
    assert.equal(await root.ptr.load(), target);
    assert.equal(await statusOf(conn), status);
    assert.ok(await same([301, 302, 303]), `the changes made while no connection was open (path, pointer, held): ${local()}`);
    await change(401, 402, 403);
    assert.ok(await same([401, 402, 403]), `the changes pushed to the second connection: ${local()}`);
    await statusPushed('second connection');
  });

  it('a second connection after the first was closed and the hub restarted (Status frozen, 2026-12-24)', async () => {
    conns[1].close();
    await restart();
    await change(501, 502, 503);
    const conn = connect(proxy.port);
    assert.equal(await spinalCore.load(conn, '/__users__/admin/reconnection'), root);
    assert.equal(await root.ptr.load(), target);
    assert.equal(await statusOf(conn), status);
    assert.ok(await same([501, 502, 503]), `the changes made while no connection was open (path, pointer, held): ${local()}`);
    await statusIsHubs('after the restart, new connection');
    await change(601, 602, 603);
    assert.ok(await same([601, 602, 603]), `the changes pushed to the new connection: ${local()}`);
    await statusPushed('after the restart, new connection');
  });

  it('two connections to the hub, the one that loaded the models closes: the other one follows them', async () => {
    const conn = connect(proxy.port);
    assert.ok(await connected(conn, 1));
    // the models in memory are followed by the open connection: nothing loaded back
    await sleep(500);
    assert.equal(conn.getConnectionStatus().lastResync, null);
    conns[2].close();
    assert.ok(await until(() => conn.getConnectionStatus().lastResync !== null, 10000), 'loaded back once the other closed');
    assert.equal(conn.getConnectionStatus().state, 'connected');
    await change(701, 702, 703);
    assert.ok(await same([701, 702, 703]), `the changes pushed to the connection left: ${local()}`);
  });

  it('a second connection that only opens a session and closes: the first one stays connected, nothing loaded back', async () => {
    const first = conns[3];
    const before = first.getConnectionStatus().lastResync;
    const states = [];
    const saved = FileSystem.onConnectionStateChange;
    FileSystem.onConnectionStateChange = (s, fs) => {
      if (fs === first) states.push(s.state);
    };
    try {
      const conn = connect(proxy.port);
      assert.ok(await connected(conn, 1));
      conn.close();
      await sleep(1500);
    } finally {
      FileSystem.onConnectionStateChange = saved;
    }
    assert.deepEqual(states, [], 'no change of state of the first connection');
    assert.equal(first.getConnectionStatus().state, 'connected');
    assert.equal(first.getConnectionStatus().lastResync, before);
    await change(801, 802, 803);
    assert.ok(await same([801, 802, 803]), `still followed: ${local()}`);
  });

  it('a second connection that loaded a model by its path and closes: that model is followed again through the first one', async () => {
    const first = conns[3];
    // a model no connection of this program asked for yet: a node of the list behind its pointer
    const id = race.items[9].data.value;
    assert.equal(FileSystem._models.get(id), undefined);
    const before = first.getConnectionStatus().lastResync;
    const conn = connect(proxy.port);
    assert.ok(await connected(conn, 1));
    // its directory by path, the model by id, both sent by this connection
    await conn.load('/__users__/admin');
    const node9 = await conn.load_ptr(id);
    conn.close();
    assert.ok(await until(() => first.getConnectionStatus().lastResync !== before && first.getConnectionStatus().state === 'connected', 10000), 'loaded back through the first one');
    await other.send(`C ${node9.value._server_id} 909 `);
    assert.ok(await until(() => node9.value.get() === 909, 8000), `the model the closed connection loaded: ${node9.value.get()}`);
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
