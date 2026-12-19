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

// A POST on a connection that died without a reset (NAT state lost, Wi-Fi switch, a gateway restarted): nothing comes
// back, the connector waited send_timeout (10 min) and every later change waited behind it, although the long polls
// went on (bug hunt 2026-12-19, H01-5). With a hub that numbers the requests, a POST that moves no byte for
// FileSystem.stuck_request_timeout is sent again with its number on a new connection.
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

/** passes everything, except the next POST once armed: its request never reaches the hub ('request'), or its answer
 * never comes back ('answer'); the connection stays open, silent (no reset) */
class HoldingProxy {
  constructor(target) {
    this.target = target;
    this.sockets = new Set();
    this.armed = null;
    this.held = 0;
    this.refuse = false;
    this.refused = 0;
  }
  async start() {
    this.port = await freePort();
    this.server = net.createServer((client) => {
      if (this.refuse) {
        // the hub unreachable behind it: every new connection reset at its first bytes
        client.on('error', () => {});
        client.once('data', (d) => {
          if (d.toString('latin1', 0, 5) === 'POST ') this.refused++;
          client.destroy();
        });
        return;
      }
      const upstream = net.connect(this.target, '127.0.0.1');
      this.sockets.add(client);
      this.sockets.add(upstream);
      let mode = null;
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
      client.on('data', (d) => {
        if (this.refuse && mode !== 'request') {
          // a kept-alive connection reused meanwhile: reset as well
          if (d.toString('latin1', 0, 5) === 'POST ') this.refused++;
          end();
          return;
        }
        if (!mode && this.armed && d.toString('latin1', 0, 5) === 'POST ') {
          mode = this.armed;
          this.armed = null;
          this.held++;
        }
        if (mode === 'request') return;
        upstream.write(d);
      });
      upstream.on('data', (d) => {
        if (mode === 'answer') return;
        client.write(d);
      });
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
  close() {
    for (const socket of this.sockets) socket.destroy();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('a POST on a connection that died silently', { skip, timeout: 120000 }, () => {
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
  async function other(commands) {
    const session = (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    return post(`s ${session} ${commands}E `);
  }
  async function onHub(id) {
    const answer = await other(`l 0 ${id} `);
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
    proxy = new HoldingProxy(port);
    await proxy.start();
    FileSystem.reconnect_max_delay = 1000;
    FileSystem.stuck_request_timeout = 2000;
    process.exit = (code) => {
      exits.push(code);
    };
    conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${proxy.port}/`);
    root = new Model({ value: 0, list: new Lst() });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/stuck-request', resolve, reject));
    await sleep(1000);
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await proxy.close();
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the request never reached the hub: its change and the next ones get there (H01-5)', async (t) => {
    if (!conn._hub.hubNumbersRequests) return t.skip('the hub does not number the requests');
    const id = root.value._server_id;
    proxy.armed = 'request';
    root.value.set(1);
    assert.ok(await until(() => proxy.held === 1, 5000), 'the POST was held');
    await sleep(300);
    root.value.set(2);
    assert.ok(await until(async () => (await onHub(id)) === '2', 15000), `the hub has the last value (${await onHub(id)})`);
  });

  it('the answer never came back: the hub ran it once, the program gets the ids of its first run', async (t) => {
    if (!conn._hub.hubNumbersRequests) return t.skip('the hub does not number the requests');
    proxy.armed = 'answer';
    const item = new Model({ name: 'one' });
    root.list.push(item);
    assert.ok(await until(() => proxy.held === 2, 5000), 'the POST was held');
    assert.ok(await until(() => typeof item._server_id === 'number' && FileSystem._models.get(item._server_id) === item, 15000),
      'the item has its id from the hub');
    item.name.set('two');
    assert.ok(await until(async () => /two/.test(await onHub(item.name._server_id)), 15000), 'its change reaches the hub');
    const answer = await other(`l 0 ${root.list._server_id} `);
    const at = answer.indexOf(`var tmp = FSo[${root.list._server_id}];`);
    const trim = at < 0 ? null : /tmp\.trim\((\d+)\)/.exec(answer.slice(at));
    assert.ok(trim, 'the list on the hub');
    assert.equal(trim[1], '1', 'one item on the hub');
  });

  it('a POST held while the hub cannot be reached: one copy per stuck_request_timeout, not one per second', async (t) => {
    if (!conn._hub.hubNumbersRequests) return t.skip('the hub does not number the requests');
    const id = root.value._server_id;
    proxy.armed = 'request';
    root.value.set(3);
    assert.ok(await until(() => proxy.held === 3, 5000), 'the POST was held');
    proxy.refuse = true;
    const before = proxy.refused;
    // held at once; copies from 2 s on: 2, 4, 6 s (stuck_request_timeout 2 s), not every tick (0.5 s)
    await sleep(6500);
    const copies = proxy.refused - before;
    proxy.refuse = false;
    assert.ok(copies >= 1 && copies <= 4, `${copies} copies refused in 6.5 s`);
    assert.ok(await until(async () => (await onHub(id)) === '3', 15000), `the hub has the value (${await onHub(id)})`);
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
