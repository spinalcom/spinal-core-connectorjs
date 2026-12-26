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

// A refused login is tried again later and later, not at once; a busy hub (503 Retry-After) is waited for. A fake
// hub answers the requests opening a session. Runs the built dist.

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { spinalCore, FileSystem } = require('..');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** a hub answering every POST opening a session with answer(n), n counted from 0; the times of those POSTs */
function fakeHub(answer) {
  const times = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (req.method === 'POST' && /^U \S+ \S+ S /.test(body)) {
        times.push(Date.now());
        answer(times.length - 1, res);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, times })));
}

function gaps(times) {
  return times.slice(1).map((t, i) => t - times[i]);
}

describe('retries of a session the hub refuses', { timeout: 30000 }, () => {
  const saved = {
    login_retry_delay: FileSystem.login_retry_delay,
    login_retry_max_delay: FileSystem.login_retry_max_delay,
    reconnect_max_delay: FileSystem.reconnect_max_delay,
  };
  let conn;
  let hub;

  afterEach(async () => {
    if (conn) conn.close();
    conn = null;
    Object.assign(FileSystem, saved);
    if (hub) await new Promise((resolve) => hub.server.close(resolve));
  });

  it('waits longer and longer after refused credentials, not at once', async () => {
    FileSystem.login_retry_delay = 600;
    FileSystem.login_retry_max_delay = 2400;
    FileSystem.reconnect_max_delay = 100;
    hub = await fakeHub((n, res) => {
      res.writeHead(401, { 'X-Spinal-Error': 'credentials_refused' });
      res.end('401 Unauthorized');
    });
    conn = spinalCore.connect(`http://168:wrong@127.0.0.1:${hub.server.address().port}/`);
    await sleep(8000);
    const g = gaps(hub.times);
    // 600, 1200, 2400, 2400... (each ±20%), whatever the short reconnect_max_delay
    assert.ok(hub.times.length >= 4 && hub.times.length <= 6, `${hub.times.length} attempts in 8 s: ${g}`);
    // (600 + 20%, then the wait that groups the requests, on a machine that may be busy)
    assert.ok(g[0] >= 480 && g[0] <= 1150, `first wait ${g[0]} ms`);
    assert.ok(g[1] >= 960 && g[1] <= 1550, `second wait ${g[1]} ms`);
    assert.ok(g[2] >= 1920, `third wait ${g[2]} ms`);
    assert.ok(Math.max(...g) <= 2400 * 1.2 + 150, `a wait over the max: ${g}`);
  });

  it('says refused (not disconnected) while the hub refuses the credentials, connected once it takes them', async () => {
    FileSystem.login_retry_delay = 300;
    FileSystem.login_retry_max_delay = 600;
    FileSystem.reconnect_max_delay = 100;
    const states = [];
    const before = FileSystem.onConnectionStateChange;
    FileSystem.onConnectionStateChange = (status) => states.push(status.state);
    try {
      hub = await fakeHub((n, res) => {
        if (n < 2) {
          res.writeHead(401, { 'X-Spinal-Error': 'credentials_refused' });
          res.end('401 Unauthorized');
          return;
        }
        res.writeHead(200);
        res.end(`FileSystem._insts[${conn._num_inst}]._session_num = 'abc';`);
      });
      conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.server.address().port}/`);
      await sleep(400);
      assert.equal(conn.getConnectionStatus().state, 'refused');
      assert.match(conn.getConnectionStatus().lastError.message, /refused the credentials/);
      await sleep(2500);
      // up to the session (this fake hub then answers nothing else: what follows is not the matter here)
      const login = states.slice(0, states.indexOf('connected') + 1);
      assert.deepEqual(login, ['refused', 'connected'], `states: ${states}`);
    } finally {
      FileSystem.onConnectionStateChange = before;
    }
  });

  it('a hub that dropped the session and then refuses the password: refused while it does, then back', async () => {
    FileSystem.login_retry_delay = 300;
    FileSystem.login_retry_max_delay = 600;
    FileSystem.reconnect_max_delay = 100;
    const states = [];
    const before = FileSystem.onConnectionStateChange;
    FileSystem.onConnectionStateChange = (status) => states.push(status.state);
    let logins = 0;
    let dropped = false;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        if (req.method === 'POST' && /^U \S+ \S+ S /.test(body)) {
          const n = logins++;
          // the first session; then (the hub restarted with another password) refused twice; then taken
          if (n === 1 || n === 2) {
            res.writeHead(401, { 'X-Spinal-Error': 'credentials_refused' });
            res.end('401 Unauthorized');
            return;
          }
          res.writeHead(200);
          res.end(`FileSystem._insts[${conn._num_inst}]._session_num = 's${n}';FileSystem._insts[${conn._num_inst}].make_channel();`);
          return;
        }
        if (req.method === 'GET' && /s=s0/.test(req.url) && !dropped) {
          dropped = true;
          res.writeHead(401, { 'X-Spinal-Error': 'session_unknown' });
          res.end('401 Unauthorized');
          return;
        }
        // nothing to say: an empty answer a little later
        setTimeout(() => {
          res.writeHead(200);
          res.end('');
        }, 300);
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    hub = { server, times: [] };
    try {
      conn = spinalCore.connect(`http://168:pw@127.0.0.1:${server.address().port}/`);
      await sleep(4000);
      assert.ok(logins >= 4, `${logins} logins`);
      const changes = states.filter((x, i) => x !== states[i - 1]);
      const from = changes.indexOf('reconnecting');
      assert.ok(from >= 0, `states: ${changes}`);
      assert.deepEqual(changes.slice(from, from + 2), ['reconnecting', 'refused'], `states: ${changes}`);
      assert.equal(changes.slice(from).includes('disconnected'), false, `states: ${changes}`);
      assert.equal(conn.getConnectionStatus().state, 'connected', `states: ${changes}`);
    } finally {
      FileSystem.onConnectionStateChange = before;
    }
  });

  it('waits what a busy hub asks (503 Retry-After)', async () => {
    FileSystem.reconnect_max_delay = 100;
    hub = await fakeHub((n, res) => {
      res.writeHead(503, { 'Retry-After': '2' });
      res.end('busy');
    });
    conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.server.address().port}/`);
    await sleep(3000);
    const g = gaps(hub.times);
    assert.ok(hub.times.length >= 2, `${hub.times.length} attempts in 3 s`);
    assert.ok(g[0] >= 1600, `retried after ${g[0]} ms, Retry-After asked 2 s`);
  });
});
