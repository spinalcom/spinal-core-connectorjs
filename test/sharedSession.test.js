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

// Two programs on one session (connectWithSessionId with a session another program uses, a page reloaded that keeps
// its session): both numbered their requests from 1 (request-ids), so the hub answered the second program's request
// n with the stored answer of the first program's request n and ran nothing: its changes never reached the hub (bug
// hunt 2026-12-19, round 5). The numbers of a connection now start at a random base.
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

describe('two programs numbering their requests on one session', { skip, timeout: 120000 }, () => {
  let dir;
  let hub;
  let password;
  let port;
  let conn;
  let session;
  const realExit = process.exit;
  const exits = [];

  function post(body, number) {
    return new Promise((resolve, reject) => {
      // numbered: answered in the format the connector asks (the hub keeps an answer per format)
      const headers =
        number === undefined ? {} : { 'X-Spinal-Request': String(number), ...(FileSystem.answer_format ? { 'X-Spinal-Answer': FileSystem.answer_format } : {}) };
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/sceen/_', agent: false, headers }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  async function newSession() {
    return (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
  }
  async function onHub(id) {
    const answer = await post(`s ${await newSession()} l 0 ${id} E `);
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
    FileSystem.reconnect_max_delay = 1000;
    process.exit = (code) => {
      exits.push(code);
    };
    session = await newSession();
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (hub) hub.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the changes of the second program run', async () => {
    // the first program (or the page before a reload) sent its numbered requests 1 to 4 on the session (the hub keeps
    // the answers of the last 4)
    for (let n = 1; n <= 4; n++) await post(`s ${session} E `, n);
    conn = spinalCore.connectWithSessionId(`http://127.0.0.1:${port}/`, session);
    const root = new Model({ value: 0 });
    const stored = await Promise.race([
      new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/shared-session', () => resolve(true), reject)),
      sleep(15000).then(() => false),
    ]);
    assert.ok(stored, 'the model was stored (its creation ran on the hub)');
    for (let value = 1; value <= 3; value++) {
      root.value.set(value);
      await sleep(300);
    }
    const id = root.value._server_id;
    assert.ok(typeof id === 'number' && id > 0 && !(id & 3), `the value has an id of the hub (${id})`);
    let got;
    for (const start = Date.now(); Date.now() - start < 10000 && got !== '3'; await sleep(250)) got = await onHub(id);
    assert.equal(got, '3', 'the hub has the last value of the second program');
  });

  it('never gave up', () => {
    assert.deepEqual(exits, []);
  });
});
