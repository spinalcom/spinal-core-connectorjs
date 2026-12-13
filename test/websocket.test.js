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

// The channel over a WebSocket against a hub that offers it (SpinalHub 4.6 alpha, branch native-ws, --websocket on) :
//
//   SPINALHUB_WS_BIN=/path/to/spinalhub_full_4.6.2 npm test
//
// Node 22 and later (a global WebSocket). The wss test puts a TLS front requiring a client certificate before the
// hub (no hub has both native TLS and the WebSocket yet) ; its certificates are made with openssl at each run.

const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const tls = require('tls');
const { spinalCore, FileSystem, Model, Lst } = require('..');
const { Hub, sleep, until, freePort } = require('./realHub');
const { Pki, hasOpenssl } = require('./pki');

const wsHub = process.env.SPINALHUB_WS_BIN;
const skip = !wsHub || !fs.existsSync(wsHub)
  ? 'set SPINALHUB_WS_BIN to a spinalhub with the WebSocket channel (4.6 alpha, native-ws) to run these tests'
  : typeof globalThis.WebSocket !== 'function'
    ? 'no global WebSocket in this Node (22 and later)'
    : false;

/**
 * A TCP proxy before the hub : cut() closes the connections that asked for a WebSocket (the TCP connection drops, no
 * close frame), block() refuses the new upgrades
 */
class SocketCutter {
  constructor(target) {
    this.target = target;
    this.upgrades = new Set();
    this.blocked = false;
    this.upgradesSeen = 0;
  }

  async start() {
    this.port = await freePort();
    this.server = net.createServer((client) => {
      const upstream = net.connect(this.target, '127.0.0.1');
      const pair = [client, upstream];
      const end = () => {
        for (const socket of pair) socket.destroy();
        this.upgrades.delete(pair);
      };
      for (const socket of pair) {
        socket.on('error', end);
        socket.on('close', end);
      }
      client.once('data', (first) => {
        if (/upgrade:\s*websocket/i.test(first.toString('latin1'))) {
          this.upgradesSeen++;
          if (this.blocked) return end();
          this.upgrades.add(pair);
        }
        upstream.write(first);
        client.pipe(upstream);
      });
      upstream.pipe(client);
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  cut() {
    for (const pair of this.upgrades) for (const socket of pair) socket.destroy();
    this.upgrades.clear();
  }

  close() {
    this.cut();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

/** HTTPS before the hub, requiring a client certificate : records the client certificate of each upgrade */
class TlsFront {
  constructor(target, pki) {
    this.target = target;
    this.pki = pki;
    this.upgradeCerts = [];
    this.sockets = new Set();
  }

  async start() {
    this.port = await freePort();
    this.server = tls.createServer(
      {
        cert: fs.readFileSync(this.pki.server.cert),
        key: fs.readFileSync(this.pki.server.key),
        ca: fs.readFileSync(this.pki.ca),
        requestCert: true,
        rejectUnauthorized: true,
      },
      (client) => {
        const upstream = net.connect(this.target, '127.0.0.1');
        this.sockets.add(client);
        this.sockets.add(upstream);
        const end = () => {
          client.destroy();
          upstream.destroy();
          this.sockets.delete(client);
          this.sockets.delete(upstream);
        };
        for (const socket of [client, upstream]) {
          socket.on('error', end);
          socket.on('close', end);
        }
        client.once('data', (first) => {
          if (/upgrade:\s*websocket/i.test(first.toString('latin1'))) {
            const peer = client.getPeerCertificate();
            this.upgradeCerts.push(peer && peer.subject ? peer.subject.CN : null);
          }
          upstream.write(first);
          client.pipe(upstream);
        });
        upstream.pipe(client);
      }
    );
    this.server.on('tlsClientError', () => undefined);
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  close() {
    for (const socket of this.sockets) socket.destroy();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('the channel over a WebSocket', { skip, timeout: 300000 }, () => {
  let dir, hub, plainHub;
  const conns = [];
  const realExit = process.exit;
  const connect = (port, settings, protocol = 'http', password = hub.password) => {
    const conn = spinalCore.connect(`${protocol}://168:${password}@127.0.0.1:${port}/`, undefined, settings);
    conns.push(conn);
    return conn;
  };
  const store = (conn, model, name) =>
    new Promise((resolve, reject) => spinalCore.store(conn, model, `/__users__/admin/${name}`, resolve, reject));
  const onSocket = (conn, ms = 10000) => until(() => conn.getConnectionStatus().channel === 'websocket', ms);
  const flushed = () => until(() => FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 20000);
  /** the values the hub has for these Val / Str (another program) */
  async function hubValues(target, ids) {
    const answer = await target.change(ids.map((id, i) => `l ${i} ${id} `).join(''));
    const values = new Map();
    for (const [, id, value] of answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)) {
      values.set(Number(id), value.replace(/^dUriC\('(.*)'\)$/, '$1'));
    }
    return values;
  }
  /** counts the POSTs and long polls of a connection */
  function countRequests(conn) {
    const counts = { post: 0, get: 0 };
    const inst = conn._axiosInst;
    const post = inst.post.bind(inst);
    const get = inst.get.bind(inst);
    inst.post = (...args) => (counts.post++, post(...args));
    inst.get = (...args) => (counts.get++, get(...args));
    return counts;
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-ws-'));
    hub = new Hub(path.join(dir, 'ws'), await freePort(), await freePort());
    hub.binary = wsHub;
    // 1 MB per message : a larger request closes the socket (1009)
    hub.args = ['--websocket', 'on', '--websocket-message-mb', '1'];
    await hub.start();
    plainHub = new Hub(path.join(dir, 'plain'), await freePort(), await freePort());
    plainHub.binary = wsHub;
    await plainHub.start();
    FileSystem.reconnect_max_delay = 500;
    process.exit = () => undefined;
  });

  // a test that failed leaves no connection running in the next ones
  afterEach(() => {
    for (const conn of conns.splice(0)) conn.close();
  });

  after(async () => {
    process.exit = realExit;
    for (const conn of conns) conn.close();
    if (hub) await hub.stop();
    if (plainHub) await plainHub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('used when the hub announces it : the pushes, the changes and the loads go through it', async () => {
    const conn = connect(hub.port);
    const m = new Model({ value: 0, text: 'start', list: new Lst() });
    await store(conn, m, 'ws-basic');
    assert.ok(conn._hub_has('websocket'));
    assert.ok(await onSocket(conn), JSON.stringify(conn.getConnectionStatus()));
    const counts = countRequests(conn);
    for (let i = 1; i <= 30; i++) {
      m.value.set(i);
      m.list.push(i);
      await sleep(10);
    }
    assert.ok(await flushed());
    await sleep(300);
    const values = await hubValues(hub, [m.value._server_id]);
    assert.equal(values.get(m.value._server_id), '30');
    // a push of another program
    await hub.change(`C ${m.text._server_id} pushed `);
    assert.ok(await until(() => m.text.get() === 'pushed', 5000), m.text.get());
    // a load, answered through the socket
    const again = await spinalCore.load(conn, '/__users__/admin/ws-basic');
    assert.equal(again, m);
    assert.equal(m.list.length, 30);
    assert.deepEqual(counts, { post: 0, get: 0 }, 'no POST and no long poll once the socket is open');
    const status = conn.getConnectionStatus();
    assert.equal(status.websockets.opened, 1);
    assert.equal(status.websockets.closed, 0);
    conn.close();
  });

  it('not used when the hub has it off, nor with websocket: false or SPINAL_WEBSOCKET=0', async () => {
    // one connection at a time : the changes of a program go to every connection open
    for (const [target, settings, name] of [[plainHub, undefined, 'ws-off'], [hub, { websocket: false }, 'ws-option-off']]) {
      const conn = connect(target.port, settings, 'http', target.password);
      const model = new Model({ v: 1 });
      await store(conn, model, name);
      assert.equal(conn._hub_has('websocket'), target === hub);
      await sleep(2000);
      const status = conn.getConnectionStatus();
      assert.equal(status.channel, 'long poll');
      assert.equal(status.websockets.opened, 0);
      await target.change(`C ${model.v._server_id} 5 `);
      assert.ok(await until(() => model.v.get() === 5, 10000));
      conn.close();
    }
    const env = execFileSync(process.execPath, ['-e', "process.stdout.write(String(require('.').FileSystem.websocket))"], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, SPINAL_WEBSOCKET: '0' },
    }).toString();
    assert.equal(env, 'false');
  });

  it('a request over the limit of the hub closes the socket (1009) : sent again by POST, the socket comes back', async () => {
    const conn = connect(hub.port);
    const m = new Model({ big: '', small: 0 });
    await store(conn, m, 'ws-big');
    assert.ok(await onSocket(conn));
    const counts = countRequests(conn);
    const big = 'x'.repeat(1500000);
    m.small.set(1);
    m.big.set(big);
    assert.ok(await flushed());
    await sleep(300);
    const values = await hubValues(hub, [m.small._server_id, m.big._server_id]);
    assert.equal(values.get(m.small._server_id), '1');
    assert.equal((values.get(m.big._server_id) || '').length, big.length, 'the big value reached the hub');
    assert.ok(counts.post >= 1, 'sent again by POST');
    assert.ok(conn.getConnectionStatus().websockets.closed >= 1);
    // the socket comes back ; a big request now goes by POST, the socket stays
    assert.ok(await onSocket(conn, 15000), JSON.stringify(conn.getConnectionStatus()));
    const closed = conn.getConnectionStatus().websockets.closed;
    m.big.set('y'.repeat(1500000));
    assert.ok(await flushed());
    await sleep(500);
    assert.equal(conn.getConnectionStatus().websockets.closed, closed);
    assert.equal(conn.getConnectionStatus().channel, 'websocket');
    conn.close();
  });

  it('the socket cut : the long poll at once, nothing lost, a resync, and the socket again', async () => {
    const cutter = new SocketCutter(hub.port);
    await cutter.start();
    try {
      const conn = connect(cutter.port);
      const vals = Array.from({ length: 20 }, (_, i) => i);
      const m = new Model({ mine: 0, theirs: new Lst(vals) });
      await store(conn, m, 'ws-cut');
      assert.ok(await onSocket(conn));
      const resyncs = conn.getConnectionStatus().lastResync;
      // the socket drops (no close frame) and can't come back for a while
      cutter.blocked = true;
      cutter.cut();
      for (let i = 0; i < 20; i++) await hub.change(`C ${m.theirs[i]._server_id} ${100 + i} `);
      for (let i = 1; i <= 10; i++) {
        m.mine.set(i);
        await sleep(20);
      }
      // the long poll brings the changes while the socket is away
      assert.ok(await until(() => m.theirs[19].get() === 119, 5000), 'pushed by the long poll');
      assert.notEqual(conn.getConnectionStatus().channel, 'websocket');
      await sleep(2500);
      cutter.blocked = false;
      assert.ok(await onSocket(conn, 20000), JSON.stringify(conn.getConnectionStatus()));
      const status = conn.getConnectionStatus();
      assert.ok(status.lastResync && status.lastResync !== resyncs && status.lastResync.after === 'websocket', JSON.stringify(status.lastResync));
      assert.equal(status.sessionsOpened, 1);
      assert.ok(await flushed());
      await sleep(300);
      assert.equal((await hubValues(hub, [m.mine._server_id])).get(m.mine._server_id), '10');
      for (let i = 0; i < 20; i++) assert.equal(m.theirs[i].get(), 100 + i);
      // after it : the pushes come through the new socket
      await hub.change(`C ${m.theirs[0]._server_id} 7 `);
      assert.ok(await until(() => m.theirs[0].get() === 7, 5000));
      conn.close();
    } finally {
      await cutter.close();
    }
  });

  it('cut while another program writes : the resync brings what a lost push carried (what differs)', async () => {
    const cutter = new SocketCutter(hub.port);
    await cutter.start();
    try {
      const conn = connect(cutter.port);
      const m = new Model({ items: new Lst(Array.from({ length: 200 }, (_, i) => i)) });
      await store(conn, m, 'ws-cut-writing');
      assert.ok(await onSocket(conn));
      const ids = Array.from({ length: 200 }, (_, i) => m.items[i]._server_id);
      // another program writes in bursts ; the socket is cut in the middle of them, several times
      let round = 0;
      const writer = (async () => {
        for (round = 1; round <= 30; round++) {
          await hub.change(ids.map((id, i) => `C ${id} ${round * 1000 + i} `).join(''));
          await sleep(50);
        }
      })();
      for (let k = 0; k < 4; k++) {
        await sleep(300);
        cutter.cut();
      }
      await writer;
      assert.ok(await until(() => m.items.get().every((v, i) => v === 30000 + i), 30000),
        `wrong values: ${m.items.get().filter((v, i) => v !== 30000 + i).length}`);
      assert.ok(await onSocket(conn, 30000));
      const status = conn.getConnectionStatus();
      assert.ok(status.websockets.closed >= 1);
      assert.equal(status.lastResync.after, 'websocket');
      // the hub has resync hashes : what it had the same was not sent again
      if (conn._hub_has_resync_hashes()) assert.equal(status.lastResync.check.mode, 'on');
      conn.close();
    } finally {
      await cutter.close();
    }
  });

  it('a large number of changes both ways', async () => {
    const conn = connect(hub.port);
    const n = 300;
    const m = new Model({ mine: new Lst(new Array(n).fill(0)), theirs: new Lst(new Array(n).fill(0)) });
    await store(conn, m, 'ws-many');
    assert.ok(await onSocket(conn));
    const closed = conn.getConnectionStatus().websockets.closed;
    const theirs = Array.from({ length: n }, (_, i) => m.theirs[i]._server_id);
    const counts = countRequests(conn);
    const writer = (async () => {
      for (let round = 1; round <= 20; round++) {
        await hub.change(theirs.map((id, i) => `C ${id} ${round * 10000 + i} `).join(''));
      }
    })();
    for (let round = 1; round <= 20; round++) {
      for (let i = 0; i < n; i++) m.mine[i].set(round * 10000 + i);
      await sleep(25);
    }
    await writer;
    assert.ok(await flushed());
    await sleep(500);
    const mine = await hubValues(hub, Array.from({ length: n }, (_, i) => m.mine[i]._server_id));
    for (let i = 0; i < n; i++) assert.equal(mine.get(m.mine[i]._server_id), String(200000 + i));
    assert.ok(await until(() => m.theirs.get().every((v, i) => v === 200000 + i), 15000));
    assert.equal(conn.getConnectionStatus().websockets.closed, closed);
    assert.deepEqual(counts, { post: 0, get: 0 });
    conn.close();
  });

  it('another socket takes the session over (4409) : the long poll, not fought for', async () => {
    const conn = connect(hub.port);
    const m = new Model({ v: 0 });
    await store(conn, m, 'ws-replaced');
    assert.ok(await onSocket(conn));
    const thief = new WebSocket(`ws://127.0.0.1:${hub.port}/sceen/_`);
    thief.binaryType = 'arraybuffer';
    await new Promise((resolve, reject) => {
      thief.onopen = () => thief.send(`s ${conn._session_num}`);
      thief.onmessage = (event) => new Uint8Array(event.data)[0] === 3 && resolve();
      thief.onerror = reject;
    });
    assert.ok(await until(() => conn.getConnectionStatus().channel === 'long poll', 5000));
    // the session goes back to the long poll once the other socket closes
    await new Promise((resolve) => {
      thief.onclose = resolve;
      thief.close();
    });
    await hub.change(`C ${m.v._server_id} 9 `);
    assert.ok(await until(() => m.v.get() === 9, 40000), String(m.v.get()));
    await sleep(2500);
    assert.equal(conn.getConnectionStatus().channel, 'long poll', 'not opened again for this session');
    conn.close();
  });

  it('wss with a client certificate (a TLS front requiring one before the hub)', { skip: hasOpenssl ? false : 'no openssl' }, async () => {
    const pki = new Pki(fs.mkdtempSync(path.join(dir, 'pki-')));
    const organ = pki.issue('organ-ws');
    const front = new TlsFront(hub.port, pki);
    await front.start();
    try {
      const conn = connect(front.port, { tls: { ...organ, ca: pki.ca } }, 'https');
      const m = new Model({ v: 0, s: '' });
      await store(conn, m, 'wss');
      assert.ok(await onSocket(conn), JSON.stringify(conn.getConnectionStatus()));
      assert.match(conn._hub.socket.url, /^wss:\/\/127\.0\.0\.1:/);
      assert.deepEqual(front.upgradeCerts, ['organ-ws']);
      const counts = countRequests(conn);
      m.v.set(12);
      assert.ok(await flushed());
      await sleep(300);
      assert.equal((await hubValues(hub, [m.v._server_id])).get(m.v._server_id), '12');
      await hub.change(`C ${m.s._server_id} over%20wss `);
      assert.ok(await until(() => m.s.get() === 'over wss', 5000));
      assert.deepEqual(counts, { post: 0, get: 0 });
      conn.close();
    } finally {
      await front.close();
    }
  });
});
