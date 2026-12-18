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

// The program reaches a real hub through a proxy that misbehaves while the hub keeps the session (bug hunt
// 2026-12-19): it answers its own 502 to the long polls (H01-3), or drops the long poll the hub holds (H01-4).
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
async function until(condition, ms) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await sleep(50);
  }
  return true;
}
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

/** a proxy deciding per connection: the long polls (GET) answered 502 while badGateway is set */
class Proxy {
  constructor(target) {
    this.target = target;
    this.sockets = new Set();
    this.badGateway = false;
    this.badAnswers = 0;
  }
  async start() {
    this.port = await freePort();
    this.server = net.createServer((client) => {
      this.sockets.add(client);
      let upstream = null;
      let head = Buffer.alloc(0);
      const end = () => {
        client.destroy();
        if (upstream) upstream.destroy();
        this.sockets.delete(client);
        if (upstream) this.sockets.delete(upstream);
      };
      client.on('error', end);
      client.on('close', end);
      client.on('data', (chunk) => {
        if (upstream) return upstream.write(chunk);
        head = Buffer.concat([head, chunk]);
        if (head.indexOf('\r\n\r\n') < 0) return;
        if (this.badGateway && head.toString('latin1').startsWith('GET')) {
          this.badAnswers++;
          const body = '<h1>Proxy Error</h1>';
          client.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`);
          return;
        }
        upstream = net.connect(this.target, '127.0.0.1');
        this.sockets.add(upstream);
        upstream.on('error', end);
        upstream.on('close', end);
        upstream.pipe(client);
        upstream.write(head);
      });
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
  /** the connections drop (a link that goes down an instant, a proxy restarted) */
  cut() {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }
  close() {
    this.cut();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('a proxy between the program and the hub misbehaves, the hub keeps the session', { skip, timeout: 180000 }, () => {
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
  /** another program, straight to the hub */
  async function other(commands) {
    const session = (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    return post(`s ${session} ${commands}E `);
  }
  async function onHub(id) {
    const answer = await other(`l 0 ${id} `);
    const match = answer.match(new RegExp(`FSo\\[${id}\\]\\.set\\(([^;]*)\\);`));
    return match ? match[1] : undefined;
  }
  async function flushed() {
    await until(() => conn._data_to_send.length === 0 && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 10000);
    await sleep(300);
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
    proxy = new Proxy(port);
    await proxy.start();
    FileSystem.reconnect_max_delay = 1000;
    process.exit = (code) => {
      exits.push(code);
    };
    conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    root = new Model({ value: 1 });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/proxy-errors', resolve, reject));
    await flushed();
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await proxy.close();
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps its session when a proxy answers 502 to its long polls, without undoing a newer change (H01-3)', async () => {
    root.value.set(1200);
    await flushed();
    const id = root.value._server_id;
    const opened = conn.getConnectionStatus().sessionsOpened;
    proxy.badGateway = true;
    proxy.cut();
    await sleep(500);
    await other(`C ${id} 1201 `);
    assert.ok(await until(() => proxy.badAnswers >= 3, 30000), `502 answers: ${proxy.badAnswers}`);
    await sleep(2000);
    proxy.badGateway = false;
    // (the state says connected at the next answer of the hub: the long poll can wait 30 s)
    await sleep(3000);
    await flushed();
    assert.equal(conn.getConnectionStatus().sessionsOpened, opened, 'no new session: the hub kept it');
    assert.equal(await onHub(id), '1201', 'the newer change of the other program is kept');
  });

  it('gets a change the hub wrote into its long poll just as the connection dropped (H01-4)', async (t) => {
    const id = root.value._server_id;
    await other(`C ${id} 1300 `);
    assert.ok(await until(() => root.value.get() === 1300, 20000), 'a change through the long poll');
    if (!conn._hub.hubNumbersPolls) return t.skip('the hub does not number its long poll answers (before the fix)');
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = 1301 + attempt;
      await sleep(500);
      proxy.cut();
      // the hub still holds the long poll: written into the dropped connection
      await other(`C ${id} ${value} `);
      assert.ok(await until(() => root.value.get() === value, 20000), `got ${value} (has ${root.value.get()})`);
    }
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
