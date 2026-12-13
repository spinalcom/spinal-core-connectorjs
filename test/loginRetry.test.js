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
    assert.ok(g[0] >= 480 && g[0] <= 800, `first wait ${g[0]} ms`);
    assert.ok(g[1] >= 960 && g[1] <= 1550, `second wait ${g[1]} ms`);
    assert.ok(g[2] >= 1920, `third wait ${g[2]} ms`);
    assert.ok(Math.max(...g) <= 2400 * 1.2 + 150, `a wait over the max: ${g}`);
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
