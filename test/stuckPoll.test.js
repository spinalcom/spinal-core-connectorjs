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

// A long poll, or the request opening a session, on a connection that died without a reset (NAT state lost, Wi-Fi
// switch, a gateway restarted): nothing comes back. The long poll waited poll_timeout (2 min, no push meanwhile), the
// opening request send_timeout (10 min, the program not connected at all) (bug hunt 2026-12-19, round 7). A long poll
// that moves no byte for FileSystem.poll_idle_timeout (hub numbering its long polls: it answers within 30 s and sends
// again what the client did not confirm), and an opening request with nothing but the opening and loads that moves no
// byte for FileSystem.stuck_request_timeout, are given up and sent again.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst } = require('..');

const hubBinary = process.env.SPINALHUB_BIN;
const skip = hubBinary && fs.existsSync(hubBinary) ? false : 'set SPINALHUB_BIN to a spinalhub binary to run these tests';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const canConnect = (port) =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

async function until(condition, ms) {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > ms) return false;
    await sleep(100);
  }
  return true;
}

/** passes everything, except the next request of a kind once armed ('GET ' or 'POST '): its answer never comes back,
 * the connection stays open, silent (no reset) */
class FreezingProxy {
  constructor(target) {
    this.target = target;
    this.sockets = new Set();
    this.armed = null;
    this.held = 0;
    // every POST answered that many ms late (no byte meanwhile: a hub slow to answer), counted in slowSeen
    this.slowPost = 0;
    this.slowSeen = 0;
    this.onSlow = null;
  }
  async start() {
    this.port = await freePort();
    this.server = net.createServer((client) => {
      const upstream = net.connect(this.target, '127.0.0.1');
      this.sockets.add(client);
      this.sockets.add(upstream);
      let frozen = false;
      let seen = false;
      const end = () => {
        client.destroy();
        upstream.destroy();
        this.sockets.delete(client);
        this.sockets.delete(upstream);
      };
      client.on('error', end);
      upstream.on('error', end);
      client.on('close', end);
      upstream.on('close', end);
      let slowUntil = 0;
      client.on('data', (d) => {
        if (!seen && this.armed && d.toString('latin1', 0, this.armed.length) === this.armed) {
          frozen = true;
          this.armed = null;
          this.held++;
        }
        if (!seen && this.slowPost && d.toString('latin1', 0, 5) === 'POST ') {
          slowUntil = Date.now() + this.slowPost;
          this.slowSeen++;
          if (this.onSlow) this.onSlow(d.toString('latin1'));
        }
        seen = true;
        if (frozen) return;
        upstream.write(d);
      });
      upstream.on('data', (d) => {
        if (frozen) return;
        const wait = slowUntil - Date.now();
        if (wait > 0) setTimeout(() => client.destroyed || client.write(d), wait);
        else client.write(d);
      });
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
  close() {
    for (const socket of this.sockets) socket.destroy();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('a long poll or an opening request on a connection that died silently', { skip, timeout: 120000 }, () => {
  let dir;
  let hub;
  let password;
  let port;
  let proxy;
  const conns = [];
  const realExit = process.exit;
  const exits = [];
  const saved = {};

  function post(body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/sceen/_', agent: false }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  async function other(commands) {
    const session = (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    return post(`s ${session} ${commands}E `);
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-test-'));
    fs.mkdirSync(path.join(dir, 'memory'));
    fs.mkdirSync(path.join(dir, 'html'));
    port = await freePort();
    password = Math.random().toString(36).slice(2, 14);
    hub = spawn(hubBinary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '-p', String(port),
      '-q', String(await freePort()), '-t', '2', '-x', password, '-w', `${password}-root`, '-r', `${password}-user`],
    { cwd: dir, stdio: 'ignore' });
    assert.ok(await (async () => {
      for (let i = 0; i < 400; i++) {
        if (await canConnect(port)) return true;
        await sleep(50);
      }
      return false;
    })(), 'the hub started');
    proxy = new FreezingProxy(port);
    await proxy.start();
    for (const key of ['reconnect_max_delay', 'stuck_request_timeout', 'poll_idle_timeout', 'send_timeout']) saved[key] = FileSystem[key];
    FileSystem.reconnect_max_delay = 1000;
    FileSystem.stuck_request_timeout = 2000;
    FileSystem.poll_idle_timeout = 3000;
    FileSystem.send_timeout = 60000;
    process.exit = (code) => {
      exits.push(code);
    };
  });

  after(async () => {
    process.exit = realExit;
    for (const key of Object.keys(saved)) FileSystem[key] = saved[key];
    for (const conn of conns) conn.close();
    if (proxy) await proxy.close();
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  // the value the hub holds after the first test (2, or 1 when it was skipped)
  let stored = 0;

  it('a long poll whose answer never comes: the next change of another program arrives within poll_idle_timeout', async (t) => {
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    conns.push(conn);
    const root = new Model({ value: 0 });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/stuck-poll', resolve, reject));
    await sleep(1000);
    // a first push: the hub numbers its long polls (else poll_idle_timeout does not apply)
    await other(`C ${root.value._server_id} 1 `);
    assert.ok(await until(() => root.value.get() === 1, 10000), 'the first push came');
    stored = 1;
    if (!conn._hub.hubNumbersPolls) return t.skip('the hub does not number its long polls');
    await sleep(300);
    proxy.armed = 'GET ';
    assert.ok(await until(() => proxy.held === 1, 35000), 'a long poll was frozen');
    await sleep(300);
    await other(`C ${root.value._server_id} 2 `);
    stored = 2;
    assert.ok(await until(() => root.value.get() === 2, 15000), `the change came (value ${root.value.get()})`);
  });

  it('the request opening the session never gets an answer: the program connects within stuck_request_timeout', async () => {
    proxy.armed = 'POST ';
    const held = proxy.held;
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    conns.push(conn);
    let root;
    spinalCore.load(conn, '/__users__/admin/stuck-poll').then((r) => (root = r), () => {});
    assert.ok(await until(() => proxy.held === held + 1, 5000), 'the opening request was frozen');
    assert.ok(await until(() => root !== undefined, 20000), 'the program loaded its model');
    assert.equal(root.value.get(), stored);
  });

  it('the opening answered late (its loads take long on the hub): given up once at most, the program connects', async () => {
    const before = proxy.slowSeen;
    const openings = [];
    proxy.onSlow = (text) => / S \d+ /.test(text) && openings.push(text);
    proxy.slowPost = 5000;
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    conns.push(conn);
    let root;
    spinalCore.load(conn, '/__users__/admin/stuck-poll').then((r) => (root = r), () => {});
    const loaded = await until(() => root !== undefined, 25000);
    proxy.slowPost = 0;
    proxy.onSlow = null;
    assert.ok(loaded, `the program loaded its model (${openings.length} openings sent)`);
    assert.ok(openings.length <= 2, `${openings.length} openings sent (stuck_request_timeout 2 s, answer after 5 s)`);
    assert.ok(proxy.slowSeen > before);
  });

  it('from another origin: no upload listener on the POSTs (it needs a CORS preflight the hubs before 4.2.14 refuse)', async () => {
    const saved = FileSystem._connector_in_url;
    FileSystem._connector_in_url = () => true;
    try {
      const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
      conns.push(conn);
      const configs = [];
      const post = conn._axiosInst.post.bind(conn._axiosInst);
      conn._axiosInst.post = (url, body, config) => (configs.push(config || {}), post(url, body, config));
      let root;
      spinalCore.load(conn, '/__users__/admin/stuck-poll').then((r) => (root = r), () => {});
      assert.ok(await until(() => root !== undefined, 15000), 'the program loaded its model');
      // (the changes leave by one of the connections to the hub, another one here: this one asks something else)
      root.value.set(root.value.get() + 10);
      spinalCore.load(conn, '/__users__/admin').then(() => {}, () => {});
      await sleep(1500);
      assert.ok(configs.length >= 2, `${configs.length} POSTs`);
      assert.deepEqual(configs.filter((c) => typeof c.onUploadProgress === 'function').length, 0);
    } finally {
      FileSystem._connector_in_url = saved;
    }
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
