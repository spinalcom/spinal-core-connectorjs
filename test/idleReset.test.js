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

// A NAT, firewall or load balancer that resets a connection idle for less than the 30 s the hub holds a long poll: every
// long poll is reset. The changes of the program waited for an answer of the hub, which never came: they never left
// (bug hunt 2026-12-19, H04-1). The connector now asks the hub with an empty request when changes wait.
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
const { spinalCore, FileSystem, Model } = require('..');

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

/** resets a connection idle (no byte either way) for idle ms */
class IdleResetProxy {
  constructor(target, idle) {
    this.target = target;
    this.idle = idle;
    this.sockets = new Set();
    this.resets = 0;
    // failPosts: every POST connection is reset at its first byte (the long polls go on); posts counts them
    this.failPosts = false;
    this.posts = 0;
  }
  async start() {
    this.port = await freePort();
    this.server = net.createServer((client) => {
      const upstream = net.connect(this.target, '127.0.0.1');
      this.sockets.add(client);
      this.sockets.add(upstream);
      let timer;
      const end = () => {
        clearTimeout(timer);
        client.destroy();
        upstream.destroy();
        this.sockets.delete(client);
        this.sockets.delete(upstream);
      };
      const touch = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.resets++;
          if (client.resetAndDestroy) client.resetAndDestroy();
          end();
        }, this.idle);
      };
      client.on('error', end);
      upstream.on('error', end);
      client.on('close', end);
      upstream.on('close', end);
      let first = true;
      client.on('data', (d) => {
        if (first && this.failPosts && d.toString('latin1', 0, 4) === 'POST') {
          this.posts++;
          if (client.resetAndDestroy) client.resetAndDestroy();
          return end();
        }
        first = false;
        touch();
        upstream.write(d);
      });
      upstream.on('data', (d) => (touch(), client.write(d)));
      touch();
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
  close() {
    for (const socket of this.sockets) socket.destroy();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('a middlebox resets the connections idle for 1.5 s (every long poll)', { skip, timeout: 120000 }, () => {
  let dir;
  let hub;
  let password;
  let port;
  let proxy;
  let conn;
  let root;
  const realExit = process.exit;
  const exits = [];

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
  async function onHub(id) {
    const session = (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    const answer = await post(`s ${session} l 0 ${id} E `);
    const match = answer.match(new RegExp(`FSo\\[${id}\\]\\.set\\(([^;]*)\\);`));
    return match ? match[1] : undefined;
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
    proxy = new IdleResetProxy(port, 1500);
    await proxy.start();
    FileSystem.reconnect_max_delay = 1000;
    process.exit = (code) => {
      exits.push(code);
    };
    conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    root = new Model({ value: 0 });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/idle-reset', resolve, reject));
    await sleep(1000);
  }, { timeout: 60000 }); // a hook has no time limit of its own: idleReset once held a whole suite (round 15, 1 run in 6)

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await Promise.race([proxy.close(), sleep(5000)]);
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }, { timeout: 30000 });

  it('its changes still reach the hub (H04-1)', async () => {
    const id = root.value._server_id;
    for (let value = 1; value <= 6; value++) {
      root.value.set(value);
      await sleep(1500);
    }
    assert.ok(proxy.resets >= 2, `long polls reset: ${proxy.resets}`);
    let got;
    for (const start = Date.now(); Date.now() - start < 10000 && got !== '6'; await sleep(250)) got = await onHub(id);
    assert.equal(got, '6', 'the hub has the last value of the program');
  });

  it('waits longer and longer between its questions while the hub does not answer them (round-14 review)', async () => {
    // the long polls go on, every POST is reset: each local change asked the hub again at once, without a pause
    const id = root.value._server_id;
    proxy.failPosts = true;
    const start = Date.now();
    for (let value = 100; Date.now() - start < 4000; value++) {
      root.value.set(value);
      await sleep(5);
    }
    const asked = proxy.posts;
    proxy.failPosts = false;
    const last = root.value.get();
    let got;
    for (const t0 = Date.now(); Date.now() - t0 < 15000 && got !== String(last); await sleep(250)) got = await onHub(id);
    assert.equal(got, String(last), 'the hub has the last value once the POSTs pass again');
    assert.ok(asked <= 20, `${asked} POSTs in 4 s while they failed (a change every 5 ms)`);
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
