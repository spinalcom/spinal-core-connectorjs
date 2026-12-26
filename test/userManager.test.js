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
const { SpinalUserManager, FileSystem, spinalCore } = require('..');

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

/** a proxy in front of the hub that records the URLs (and the account requests: authorization, body); `routes`: the
 * only paths it forwards (else 404) */
function proxy(hubPort, routes) {
  const urls = [];
  const accounts = [];
  const server = http.createServer((req, res) => {
    urls.push(`${req.method} ${req.url}`);
    if (!req.url.startsWith('/sceen')) {
      const record = { method: req.method, url: req.url, authorization: req.headers.authorization, body: '' };
      accounts.push(record);
      req.on('data', (chunk) => (record.body += chunk));
    }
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
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, urls, accounts, port: server.address().port })));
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

/** a session of the user opened on the hub (POST U id password S n): its id */
function openSession(port, userId, password) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/sceen/_' }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        const m = /_session_num = '([^']+)'/.exec(data);
        m ? resolve(m[1]) : reject(new Error(`no session: ${data.slice(0, 200)}`));
      });
    });
    req.on('error', reject);
    req.end(`U ${userId} ${password} S 0 E `);
  });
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

// SpinalHub 4.5.2 / 4.6.2 (admin-session in PowerBy): the admin commands go with the session of the open connection
// (Authorization: Bearer), not with the admin's password
describe('SpinalUserManager with the admin session', { skip: !hubBinary && 'SPINALHUB_BIN is not set' }, () => {
  let dir, hub, port, password, direct, adminFs, userFs, readsSession;
  const realExit = process.exit;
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
    process.exit = () => undefined;
    adminFs = spinalCore.connect(`http://168:${password}@127.0.0.1:${direct.port}/`);
    const opened = (c) => typeof c._session_num === 'string' && c._hub_version !== null;
    for (let i = 0; !opened(adminFs); i++) {
      if (i > 200) throw new Error('no session');
      await sleep(50);
    }
    readsSession = adminFs._hub_has('admin-session');
  });
  after(async () => {
    adminFs?.close();
    userFs?.close();
    process.exit = realExit;
    hub?.kill('SIGKILL');
    direct?.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** the account requests sent by fn */
  async function sent(fn) {
    const from = direct.accounts.length;
    const result = await fn();
    return { result, requests: direct.accounts.slice(from) };
  }

  it('new_account and the *_by_admin commands use the admin connection\'s session', async (t) => {
    if (!readsSession) return t.skip('the hub does not name admin-session');
    const url = `http://127.0.0.1:${direct.port}`;
    // without admin credentials: the open connection of the admin to this hub
    let { result, requests } = await sent(() => call(SpinalUserManager.new_account, url, 'carol@test', 'pw-carol'));
    assert.ok(Number(idOf(result)) > 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].authorization, `Bearer ${adminFs._session_num}`);
    assert.doesNotMatch(requests[0].body, /adminId|adminPassword/);
    // with them: the session all the same (its user is that admin), the password is not sent
    ({ result, requests } = await sent(() =>
      callAdmin(SpinalUserManager.new_account, { adminId: 168, adminPassword: password }, url, 'dave@test', 'pw-dave')));
    assert.ok(Number(idOf(result)) > 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].authorization, `Bearer ${adminFs._session_num}`);
    assert.doesNotMatch(requests[0].body, new RegExp(password));
    ({ requests } = await sent(() => call(SpinalUserManager.change_password_by_admin, url, 'dave@test', 'pw-dave2', 168, password)));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].authorization, `Bearer ${adminFs._session_num}`);
    assert.doesNotMatch(requests[0].body, new RegExp(password));
    assert.equal(idOf(await call(SpinalUserManager.get_user_id, url, 'dave@test', 'pw-dave2')).length > 0, true);
    ({ requests } = await sent(() => call(SpinalUserManager.change_account_rights_by_admin, url, 'dave@test', 1, 168, password)));
    assert.equal(requests[0].authorization, `Bearer ${adminFs._session_num}`);
    ({ requests } = await sent(() => call(SpinalUserManager.delete_account_by_admin, url, 'dave@test', 168, password)));
    assert.equal(requests[0].authorization, `Bearer ${adminFs._session_num}`);
    await assert.rejects(call(SpinalUserManager.get_user_id, url, 'dave@test', 'pw-dave2'));
    // never the session in a URL
    for (const r of direct.accounts) assert.doesNotMatch(r.url, new RegExp(String(adminFs._session_num)));
  });

  it('another user\'s connection, a session the hub refuses, fs: false: the admin\'s credentials', async (t) => {
    if (!readsSession) return t.skip('the hub does not name admin-session');
    const url = `http://127.0.0.1:${direct.port}`;
    const admin = { adminId: 168, adminPassword: password };
    // a user's connection (its user is known and is not the admin): the credentials at once
    const userId = idOf(await call(SpinalUserManager.get_user_id, url, 'carol@test', 'pw-carol'));
    // (two accounts in one program, with a hub that knows rights)
    FileSystem.several_accounts = 'allow';
    t.after(() => (FileSystem.several_accounts = 'refuse'));
    userFs = new FileSystem({ protocol: 'http:', url: '127.0.0.1', port: direct.port, userid: userId, password: 'pw-carol' });
    for (let i = 0; typeof userFs._session_num !== 'string'; i++) {
      if (i > 200) throw new Error('no session');
      await sleep(50);
    }
    let { requests } = await sent(() => callAdmin(SpinalUserManager.new_account, { ...admin, fs: userFs }, url, 'erin@test', 'pw'));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].authorization, undefined);
    assert.match(requests[0].body, /"adminId":"168"/);
    // a connection whose user is not known (opened from a session id, like a page given the session of its login):
    // the session is tried, the hub refuses a user's session (401), the credentials follow
    const carolSession = await openSession(port, userId, 'pw-carol');
    const bySession = new FileSystem({ protocol: 'http:', url: '127.0.0.1', port: direct.port, sessionId: carolSession });
    try {
      // the version of the hub comes with the answer of a request (the long poll answers after 30 s)
      bySession.load('/', () => undefined);
      for (let i = 0; !bySession._hub_has('admin-session'); i++) {
        if (i > 200) throw new Error('no hub version');
        await sleep(50);
      }
      ({ requests } = await sent(() => callAdmin(SpinalUserManager.new_account, { ...admin, fs: bySession }, url, 'fred@test', 'pw')));
      assert.equal(requests.length, 2);
      assert.equal(requests[0].authorization, `Bearer ${carolSession}`);
      assert.doesNotMatch(requests[0].body, /adminId/);
      assert.equal(requests[1].authorization, undefined);
      assert.match(requests[1].body, /"adminId":"168"/);
      assert.ok(Number(idOf(await call(SpinalUserManager.get_user_id, url, 'fred@test', 'pw'))) > 0);
      // the same without credentials: refused
      await assert.rejects(callAdmin(SpinalUserManager.new_account, { fs: bySession }, url, 'gail@test', 'pw'));
    } finally {
      bySession.close();
    }
    // fs: false: never the session
    ({ requests } = await sent(() => callAdmin(SpinalUserManager.new_account, { ...admin, fs: false }, url, 'hank@test', 'pw')));
    assert.equal(requests[0].authorization, undefined);
    assert.match(requests[0].body, /"adminId":"168"/);
    // a connection to another hub (another port): not used
    assert.equal(SpinalUserManager._admin_session(`http://127.0.0.1:${port}`, admin), null);
    assert.equal(SpinalUserManager._admin_session(url, admin), String(adminFs._session_num));
  });

  it('a hub without admin-session gets the credentials', async () => {
    const url = `http://127.0.0.1:${direct.port}`;
    const features = adminFs._hub_features;
    adminFs._hub_features = features.filter((f) => f !== 'admin-session');
    try {
      const { requests } = await sent(() =>
        callAdmin(SpinalUserManager.new_account, { adminId: 168, adminPassword: password }, url, 'ivan@test', 'pw'));
      assert.equal(requests.length, 1);
      assert.equal(requests[0].authorization, undefined);
      assert.match(requests[0].body, /"adminId":"168"/);
    } finally {
      adminFs._hub_features = features;
    }
  });
});
