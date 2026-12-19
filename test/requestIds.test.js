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

// A batch whose answer is lost on the way (the hub ran it, the connection dropped before the answer came back) is
// sent again: with a hub that numbers the requests (feature request-ids) the copy carries the number of the first
// one and the hub answers it with the first answer, running nothing (bug hunt 2026-12-19, H01-2): a change another
// program made in between stays, the hub's value wins (user's rule of 2026-12-08).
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

/** a proxy that can lose the answer of the next POST carrying data: the hub runs it, the client never gets it */
class Proxy {
  constructor(target) {
    this.target = target;
    this.sockets = new Set();
    // called once the hub answered the POST whose answer is lost, before the connection drops
    this.onLostAnswer = null;
    this.lost = 0;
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
      // the answer of the request being sent on this connection is lost (requests follow one another on a connection)
      let losing = null;
      const watch = (chunk) => {
        const text = chunk.toString('latin1', 0, Math.min(chunk.length, 2048));
        const headerEnd = text.indexOf('\r\n\r\n');
        const length = Number((/content-length: *(\d+)/i.exec(text.slice(0, headerEnd)) || [])[1] || 0);
        if (this.onLostAnswer && text.startsWith('POST') && length > 0) {
          losing = this.onLostAnswer;
          this.onLostAnswer = null;
        }
      };
      client.on('data', (chunk) => {
        if (upstream) {
          if (/^(POST|GET|PUT) /.test(chunk.toString('latin1', 0, 5))) watch(chunk);
          return upstream.write(chunk);
        }
        head = Buffer.concat([head, chunk]);
        if (head.indexOf('\r\n\r\n') < 0) return;
        watch(head);
        upstream = net.connect(this.target, '127.0.0.1');
        this.sockets.add(upstream);
        upstream.on('error', end);
        upstream.on('close', end);
        upstream.on('data', async (data) => {
          if (!losing) return client.write(data);
          const hook = losing;
          losing = null;
          upstream.pause();
          this.lost++;
          await hook();
          end();
        });
        upstream.write(head);
      });
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
  /** the answer of the next POST carrying data is lost */
  loseNextAnswer(hook) {
    this.onLostAnswer = hook;
  }
  close() {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

describe('a batch sent again after its answer was lost', { skip, timeout: 180000 }, () => {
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
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/request-ids', resolve, reject));
    await flushed();
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await proxy.close();
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not undo a change another program made before the copy came (H01-2)', async (t) => {
    if (!conn._hub.hubNumbersRequests) return t.skip('the hub does not number the requests (before the fix)');
    const id = root.value._server_id;
    proxy.loseNextAnswer(() => other(`C ${id} 1401 `));
    root.value.set(1400);
    const lost = proxy.lost;
    assert.ok(await until(() => proxy.lost > lost, 10000), 'the answer was lost');
    await flushed();
    assert.equal(await onHub(id), '1401', 'the change of the other program stays on the hub');
    assert.ok(await until(() => root.value.get() === 1401, 20000), `the program gets it (has ${root.value.get()})`);
  });

  it('a new item in the batch is created once, with the id of the first run', async (t) => {
    if (!conn._hub.hubNumbersRequests) return t.skip('the hub does not number the requests (before the fix)');
    const list = new Lst();
    root.add_attr({ list });
    await flushed();
    const lost = proxy.lost;
    proxy.loseNextAnswer(() => Promise.resolve());
    const item = new Model({ name: 'one' });
    list.push(item);
    assert.ok(await until(() => proxy.lost > lost, 10000), `the answer was lost (${proxy.lost}, hook ${!!proxy.onLostAnswer})`);
    await flushed();
    assert.ok(item._server_id, 'the item has its id');
    const answer = await other(`l 0 ${list._server_id} `);
    // a list is answered "var tmp = FSo[list]; tmp.set_or_push(i, ...)...; tmp.trim(n);"
    const at = answer.indexOf(`var tmp = FSo[${list._server_id}];`);
    const trim = at < 0 ? null : /tmp\.trim\((\d+)\)/.exec(answer.slice(at));
    assert.ok(trim, `the list on the hub: ${answer.slice(-300)}`);
    assert.equal(trim[1], '1', 'one item on the hub');
    assert.equal(list.length, 1, 'one item in the program');
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
