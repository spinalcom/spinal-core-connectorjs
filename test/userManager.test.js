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

// SpinalUserManager against a real spinalhub: the account commands go in the body of a POST, never in the URL;
// through a proxy that only forwards the old GET routes (the browser/http server of the projects), the command
// falls back to them, or fails when SpinalUserManager.getFallback is false. new_account gives the admin's id and
// password (needed from SpinalHub 4.2.16).
//
//   SPINALHUB_BIN=/path/to/spinalhub node --test test/userManager.test.js

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { SpinalUserManager } = require('..');

const hubBinary = process.env.SPINALHUB_BIN;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
}

/** a proxy in front of the hub that records the URLs; `routes`: the only paths it forwards (else 404) */
function proxy(hubPort, routes) {
  const urls = [];
  const server = http.createServer((req, res) => {
    urls.push(`${req.method} ${req.url}`);
    if (routes && !routes.some((r) => req.url.startsWith(r))) {
      res.writeHead(404);
      return res.end(`Cannot ${req.method} ${req.url}`);
    }
    const up = http.request({ host: '127.0.0.1', port: hubPort, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    // the hub stopped under a long poll (end of the tests)
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, urls, port: server.address().port })));
}

/** the promise of a command, or its error when it fails (the commands report errors through a callback) */
function call(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn.call(SpinalUserManager, ...args, (r) => resolve(r), (e) => reject(e ?? new Error('failed')));
  });
}

/** the same, with the admin's credentials after the callbacks (new_account) */
function callAdmin(fn, admin, ...args) {
  return new Promise((resolve, reject) => {
    fn.call(SpinalUserManager, ...args, (r) => resolve(r), (e) => reject(e ?? new Error('failed')), admin);
  });
}

/** the version of the hub [major, minor, patch], from PowerBy */
function hubVersion(port) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/get_user_id?u=x&p=y' }, (res) => {
      res.resume();
      const m = /(\d+)\.(\d+)\.(\d+)/.exec(res.headers.powerby || '');
      resolve(m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]);
    }).on('error', reject);
  });
}

/** the hub refuses new_account without an admin (4.2.16, 4.5.1, 4.6.1 and later) */
function needsAdmin([major, minor, patch]) {
  if (major !== 4) return major > 4;
  return (minor === 2 && patch >= 16) || (minor === 5 && patch >= 1) || (minor === 6 && patch >= 1) || minor > 6;
}

/** the user id of an answer "<id> <home folder>" */
const idOf = (answer) => String(answer).split(' ')[0];

describe('SpinalUserManager', { skip: !hubBinary && 'SPINALHUB_BIN is not set' }, () => {
  let dir, hub, port, password, direct, oldProxy;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-users-'));
    fs.mkdirSync(path.join(dir, 'memory'));
    fs.mkdirSync(path.join(dir, 'html'));
    port = await freePort();
    password = Math.random().toString(36).slice(2, 14);
    hub = spawn(hubBinary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '-p', String(port),
      '-q', String(await freePort()), '-t', '2', '-x', password], { cwd: dir, stdio: 'ignore' });
    for (let i = 0; !(await canConnect(port)); i++) {
      if (i > 400) throw new Error('the hub did not start');
      await sleep(50);
    }
    direct = await proxy(port, null);
    // the browser/http server of the projects: the old GET routes only
    oldProxy = await proxy(port, ['/sceen', '/get_']);
  });
  after(async () => {
    hub?.kill('SIGKILL');
    direct?.server.close();
    oldProxy?.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('every account command goes in a POST body, never in the URL', async () => {
    const url = `http://127.0.0.1:${direct.port}`;
    assert.equal(idOf(await call(SpinalUserManager.get_admin_id, url, 'admin', password)), '168');
    const admin = { adminId: 168, adminPassword: password };
    if (needsAdmin(await hubVersion(port))) {
      await assert.rejects(call(SpinalUserManager.new_account, url, 'alice@test', 'pw-one&=?'));
      await assert.rejects(callAdmin(SpinalUserManager.new_account, { adminId: 168, adminPassword: 'wrong' }, url, 'alice@test', 'x'));
    }
    const id = idOf(await callAdmin(SpinalUserManager.new_account, admin, url, 'alice@test', 'pw-one&=?'));
    assert.ok(Number(id) > 0);
    assert.equal(idOf(await call(SpinalUserManager.get_user_id, url, 'alice@test', 'pw-one&=?')), id);
    // the hub expects the user name here (the GET route too), whatever the parameter's name
    // (4.0.13 changes it but answers 400, by GET too: the login with the new password is what counts)
    await call(SpinalUserManager.change_password, url, 'alice@test', 'pw-one&=?', 'pw-two').catch(() => undefined);
    assert.equal(idOf(await call(SpinalUserManager.get_user_id, url, 'alice@test', 'pw-two')), id);
    await assert.rejects(call(SpinalUserManager.get_user_id, url, 'alice@test', 'pw-one&=?'));
    await call(SpinalUserManager.change_password_by_admin, url, 'alice@test', 'pw-three', 168, password);
    assert.equal(idOf(await call(SpinalUserManager.get_user_id, url, 'alice@test', 'pw-three')), id);
    // reaches the hub: 4.2.x refuses every value (its check: rights < USER(1) || rights > ADMIN(0)), 4.5.0 and later
    // take 1 (user)
    const [major, minor] = await hubVersion(port);
    const rightsTaken = await call(SpinalUserManager.change_account_rights_by_admin, url, 'alice@test', 1, 168, password).then(
      () => true,
      () => false
    );
    assert.equal(rightsTaken, major > 4 || (major === 4 && minor >= 5));
    await call(SpinalUserManager.delete_account_by_admin, url, 'alice@test', 168, password);
    await assert.rejects(call(SpinalUserManager.get_user_id, url, 'alice@test', 'pw-three'));
    for (const u of direct.urls) {
      assert.match(u, /^POST \/api\/[a-z_]+$/);
      assert.doesNotMatch(u, /pw-|alice|\?/);
    }
  });

  it('through a proxy of the old GET routes: falls back, or fails without the fallback', async () => {
    const url = `http://127.0.0.1:${oldProxy.port}`;
    const warn = console.warn;
    const warnings = [];
    console.warn = (m) => warnings.push(m);
    try {
      assert.equal(idOf(await call(SpinalUserManager.get_admin_id, url, 'admin', password)), '168');
      assert.equal(warnings.length, 1);
      assert.match(oldProxy.urls.at(-1), /^GET \/get_admin_id\?u=admin&p=/);
      SpinalUserManager.getFallback = false;
      await assert.rejects(call(SpinalUserManager.get_admin_id, url, 'admin', password));
    } finally {
      SpinalUserManager.getFallback = true;
      console.warn = warn;
    }
  });

  it('new_account through a proxy of the old GET routes: the admin goes in a= / ap=', async () => {
    const url = `http://127.0.0.1:${oldProxy.port}`;
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      const id = idOf(await callAdmin(SpinalUserManager.new_account, { adminId: '168', adminPassword: password }, url, 'bob@test', 'pw-bob'));
      assert.ok(Number(id) > 0);
      assert.match(oldProxy.urls.at(-1), /^GET \/get_new_account\?e=bob%40test&p=pw-bob&cp=pw-bob&a=168&ap=/);
      assert.equal(idOf(await call(SpinalUserManager.get_user_id, url, 'bob@test', 'pw-bob')), id);
    } finally {
      console.warn = warn;
    }
  });
});
