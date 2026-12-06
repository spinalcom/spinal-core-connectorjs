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

// The resync hashes in check mode (FileSystem.resync_hashes = 'check') through restarts of a real hub: the models are
// loaded back in full, the hub says which branches it has the same, the connector checks them.
//
//   SPINALHUB_BIN=/path/to/spinalhub (4.4.0 with resync-hashes) npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem } = require('..');
// the format of the requests (binary by default): SPINAL_REQUEST_FORMAT=json|text
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;

const hubBinary = process.env.SPINALHUB_BIN;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (condition, ms) => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await sleep(50);
  }
  return true;
};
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

class Hub {
  constructor(dir, port, binaryPort) {
    Object.assign(this, { dir, port, binaryPort, password: Math.random().toString(36).slice(2, 14), proc: null });
  }
  async start(env = {}) {
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    this.proc = spawn(hubBinary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db',
      '-p', String(this.port), '-q', String(this.binaryPort), '-t', '2', '-x', this.password,
      '-w', `${this.password}-root`, '-r', `${this.password}-user`, '-d', '*/2 * * * * *'],
      { cwd: this.dir, stdio: 'ignore', env: { ...process.env, ...env } });
    const startedAt = Date.now();
    while (!(await canConnect(this.port))) {
      if (this.proc.exitCode !== null) throw new Error('the hub exited at start');
      if (Date.now() - startedAt > 20000) throw new Error('the hub did not start');
      await sleep(50);
    }
  }
  async stop() {
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    const killer = setTimeout(() => proc.kill('SIGKILL'), 20000);
    await exited;
    clearTimeout(killer);
  }
  post(body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: this.port, method: 'POST', path: '/sceen/_', agent: false }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  /** another program changes models */
  async change(commands) {
    const session = (await this.post(`U 168 ${this.password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    return this.post(`s ${session} ${commands}E `);
  }
}

const skip = hubBinary && fs.existsSync(hubBinary) ? false : 'set SPINALHUB_BIN to a spinalhub binary to run these tests';

describe('resync hashes, check mode', { skip, timeout: 240000 }, () => {
  let dir, hub, conn, root, ids;
  let paused = false;
  const realExit = process.exit;

  /** restarts the hub; meanwhile (the connector held back) runs during */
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-resync-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    ids = JSON.parse(
      await new Promise((resolve, reject) =>
        execFile(process.execPath, [path.join(__dirname, 'seedResync.js'), hub.port, hub.password], { timeout: 60000 },
          (error, out) => (error ? reject(error) : resolve(out.trim().split('\n').pop())))
      )
    );
    // a young database loses its last seconds at shutdown
    await sleep(5000);
    await hub.stop();
    await hub.start();
    FileSystem.reconnect_max_delay = 500;
    FileSystem.resync_hashes = 'check';
    FileSystem.resync_hash_branch = 8;
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    root = await spinalCore.load(conn, '/__users__/admin/resync');
    // the connector waits while the test changes the hub behind its back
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

  it('after a clean restart, the hub has every branch the same and nothing differs', async () => {
    assert.equal(root.nodes.length, 300);
    const check = await restart();
    assert.ok(check, 'a check ran');
    assert.equal(check.noVerdict, 0);
    assert.equal(check.misses, 0, JSON.stringify(check.examples));
    // everything but the typed array (always sent)
    assert.ok(check.models > 900, `${check.models} models`);
    assert.equal(check.wouldSkip, check.models - 1, JSON.stringify(check));
  });

  it('a model another program changed while the connector was away is in a branch that differs', async () => {
    const check = await restart({}, () => hub.change(`C ${ids.name5} changed%20meanwhile C ${ids.value7} 42 `));
    assert.equal(check.misses, 0, JSON.stringify(check.examples));
    assert.ok(check.wouldSkip < check.models - 1, JSON.stringify(check));
    // the full load brought the changes
    assert.equal(root.nodes[5].name.get(), 'changed meanwhile');
    assert.equal(root.nodes[7].value.get(), 42);
  });

  it('reports a miss when the hub hashes without seeing a change', async () => {
    // the hub hashes root.s as the empty text the connector has, though it holds 'unseen'
    const check = await restart({ SPINAL_TEST_HASH_STR_AS: `${ids.s}:` }, () => hub.change(`C ${ids.s} unseen `));
    assert.equal(root.s.get(), 'unseen');
    assert.ok(check.misses >= 1, JSON.stringify(check));
    assert.ok(check.examples.some((e) => e.id === ids.s), JSON.stringify(check.examples));
  });
});
