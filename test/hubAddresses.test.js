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

// The addresses a program may use for the hubs of a pair (FileSystem/HubList.ts): which are taken, which never get a
// request, how often they are asked, what is sent to them. Hubs of this process answer as SpinalHub 4.8.0 does (the
// headers of docs/feature-replication.md); no real hub needed.

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem } = require('..');
const { HubList, notWriter } = require('../dist/FileSystem/HubList');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (condition, ms = 8000) => {
  for (const start = Date.now(); Date.now() - start < ms; await sleep(20)) if (condition()) return true;
  return false;
};

/** a hub: role writer / follower, term, writer (the address a follower names), hubs (the ones a writer announces) */
class FakeHub {
  constructor(options = {}) {
    Object.assign(this, { role: 'follower', term: 1, hubs: undefined, writer: undefined, requests: [], sessions: new Set(), exchange: true, polls: [], features: 'session-resume, request-ids' }, options);
  }
  async start(port = 0) {
    const listener = (req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => this.answer(req, res, body));
    };
    this.server = this.tls ? https.createServer(this.tls, listener) : http.createServer(listener);
    await new Promise((resolve) => this.server.listen(port, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    this.url = `http${this.tls ? 's' : ''}://127.0.0.1:${this.port}`;
    return this;
  }
  answer(req, res, body) {
    this.requests.push({ at: Date.now(), method: req.method, url: req.url, body, headers: req.headers });
    if (this.instead && this.instead(req, res, body)) return;
    if (this.role !== 'writer') {
      res.writeHead(503, { PowerBy: 'SpinalHub v4.8.0 (rights)', 'X-Spinal-Role': 'follower', 'X-Spinal-Term': this.term, 'Retry-After': '1', ...(this.writer ? { 'X-Spinal-Writer': this.writer } : {}), ...(this.hubs ? { 'X-Spinal-Hubs': this.hubs } : {}) });
      return res.end();
    }
    // (a hub without a pair: term 0)
    const headers = { ...(this.term ? { 'X-Spinal-Term': this.term } : {}), PowerBy: `SpinalHub v4.8.0 (${this.features})`, 'Content-Type': 'text/javascript', ...(this.hubs ? { 'X-Spinal-Hubs': this.hubs } : {}) };
    // the term a program saw is above the one of this hub: it does not write for it
    if (Number(req.headers['x-spinal-term'] || 0) > this.term && this.term) {
      res.writeHead(503, { 'X-Spinal-Role': 'fenced', 'X-Spinal-Error': 'not_writer', 'X-Spinal-Term': this.term, 'Retry-After': '1' });
      return res.end();
    }
    const session = req.headers['x-spinal-session'] || (/^s (\S+) /.exec(body) || [])[1];
    const opened = /^(?:U (\S+) (\S+) |s (\S+) )S (\d+) /.exec(body);
    if (opened) {
      if (opened[3] ? !this.exchange : opened[2] === 'wrong') {
        res.writeHead(401, headers);
        return res.end('401 Unauthorized');
      }
      const id = `s${this.port}-${this.sessions.size}`;
      this.sessions.add(id);
      res.writeHead(200, headers);
      return res.end(`FileSystem._insts[${opened[4]}]._session_num = '${id}';`);
    }
    if (!session) {
      res.writeHead(404, headers);
      return res.end();
    }
    if (!this.sessions.has(session)) {
      res.writeHead(401, headers);
      return res.end('401 Unauthorized');
    }
    if (req.method === 'GET') return void this.polls.push(res);
    res.writeHead(200, headers);
    return res.end('');
  }
  async stop() {
    if (!this.server) return;
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    this.server = undefined;
  }
  /** the requests that held a session or the credentials */
  secrets() {
    return this.requests.filter((r) => r.body || r.headers['x-spinal-session'] || r.headers.authorization);
  }
}

describe('the hubs of a pair a program may use', { timeout: 120000 }, () => {
  const hubs = [];
  const saved = { ...process.env };
  const settings = ['hub_look_timeout', 'hub_watch_interval', 'reconnect_max_delay', 'login_retry_delay', 'hub_apart_delay'].map((name) => [name, FileSystem[name]]);
  const exit = FileSystem.onConnectionError;
  let conn;
  const hub = async (options, port) => {
    const made = await new FakeHub(options).start(port);
    hubs.push(made);
    return made;
  };
  const connected = () => until(() => conn.getConnectionStatus().state === 'connected');
  afterEach(async () => {
    if (conn) conn.close();
    conn = undefined;
    await Promise.all(hubs.splice(0).map((h) => h.stop()));
    process.env.SPINAL_HUBS = saved.SPINAL_HUBS || '';
    for (const [name, value] of settings) FileSystem[name] = value;
    FileSystem.onConnectionError = exit;
  });
  const url = (h, account = '168:secret@') => `http://${account}127.0.0.1:${h.port}/`;

  it('several addresses: the one that writes gets the credentials, the others a question without them', async () => {
    const a = await hub();
    const b = await hub({ role: 'writer', term: 3 });
    const c = await hub();
    conn = spinalCore.connect([url(a), b.url, c.url], 'token-of-the-front');
    assert.ok(await connected());
    assert.equal(conn.getConnectionStatus().hub, b.url);
    assert.equal(conn.getConnectionStatus().term, 3);
    assert.deepEqual([a.secrets().length, c.secrets().length], [0, 0]);
    assert.ok(a.requests.length > 0 && a.requests.every((r) => r.method === 'GET'));
    assert.match(b.requests.find((r) => r.body).body, /^U 168 secret S /);
  });

  it('one address of a hub without a pair: the same requests as before, nothing else asked', async () => {
    const a = await hub({ role: 'writer', term: 1 });
    a.instead = (req, res, body) => {
      const end = res.writeHead;
      res.writeHead = (status, headers) => (delete headers['X-Spinal-Term'], end.call(res, status, headers));
      return false;
    };
    conn = spinalCore.connect(url(a));
    assert.ok(await connected());
    assert.match(a.requests[0].body, /^U 168 secret S /);
    assert.ok(a.requests.every((r) => r.headers['x-spinal-term'] === undefined));
    const { hubs: list, term, switches } = conn.getConnectionStatus();
    assert.deepEqual([list, term, switches], [[a.url], 0, 0]);
  });

  it('one address: the hubs its writer announces are used once it does not write anymore; the session is exchanged', async () => {
    const a = await hub({ role: 'writer' });
    const b = await hub();
    a.hubs = b.hubs = `${a.url}, ${b.url}`;
    conn = spinalCore.connect(url(a));
    assert.ok(await connected());
    assert.deepEqual(conn.getConnectionStatus().hubs, [a.url, b.url]);
    const first = conn._session_num;
    Object.assign(b, { role: 'writer', term: 2 });
    a.role = 'follower';
    a.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => conn.getConnectionStatus().switches === 1));
    assert.ok(await connected());
    assert.equal(b.requests.filter((r) => /^U /.test(r.body)).length, 0, 'the password was sent');
    assert.ok(b.requests.some((r) => r.body === `s ${first} S ${conn._num_inst} E `));
    assert.ok(b.requests.filter((r) => /^s /.test(r.body)).every((r) => r.headers['x-spinal-term'] === '2'));
  });

  it('the exchange refused: the credentials, once', async () => {
    const a = await hub({ role: 'writer' });
    const b = await hub({ exchange: false });
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    Object.assign(b, { role: 'writer', term: 2 });
    a.role = 'follower';
    a.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => conn.getConnectionStatus().switches === 1));
    assert.ok(await connected());
    assert.deepEqual(b.requests.filter((r) => r.body).slice(0, 2).map((r) => r.body[0]), ['s', 'U']);
  });

  it('a session given by the program (no credentials): exchanged; refused, the connection ends', async () => {
    const codes = [];
    FileSystem.onConnectionError = (code) => codes.push(code);
    const a = await hub({ role: 'writer' });
    const b = await hub();
    a.sessions.add('given');
    // (the first address follows)
    conn = spinalCore.connectWithSessionId([b.url, a.url], 'given');
    assert.ok(await until(() => a.polls.length > 0));
    assert.equal(conn.getConnectionStatus().sessionsOpened, 1);
    assert.equal(conn.getConnectionStatus().hub, a.url);
    Object.assign(b, { role: 'writer', term: 2 });
    a.role = 'follower';
    a.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => b.polls.length > 0));
    assert.deepEqual(codes, []);
    Object.assign(a, { role: 'writer', term: 3, exchange: false });
    b.role = 'follower';
    b.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => codes.length > 0));
    assert.deepEqual(codes, [3]);
    assert.ok(!a.requests.some((r) => /^U /.test(r.body)));
  });

  it('a session given, its pair does not say that it exchanges sessions: tried once, then the program is told', async () => {
    const codes = [];
    FileSystem.onConnectionError = (code) => codes.push(code);
    const a = await hub({ role: 'writer', features: 'request-ids' });
    const b = await hub({ features: 'request-ids', exchange: false });
    a.sessions.add('given');
    conn = spinalCore.connectWithSessionId([a.url, b.url], 'given');
    conn.load('/x').catch(() => 0);
    assert.ok(await until(() => a.polls.length > 0 && conn._hub_version !== null));
    Object.assign(b, { role: 'writer', term: 2 });
    a.role = 'follower';
    a.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => codes.length > 0));
    await sleep(500);
    assert.deepEqual(codes, [3]);
    assert.deepEqual(b.requests.filter((r) => r.body).map((r) => r.body[0]), ['s']);
  });

  it('a pair taken apart, the hub in use started again alone: the program goes on with it, after a while', async () => {
    FileSystem.hub_apart_delay = 2000;
    const a = await hub({ role: 'writer' });
    const b = await hub();
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    const { port } = a;
    await a.stop();
    await b.stop();
    const stoppedAt = Date.now();
    const alone = await hub({ role: 'writer', term: 0 }, port);
    assert.ok(await until(() => alone.polls.length > 0, 12000), 'it never comes back');
    assert.ok(Date.now() - stoppedAt >= 2000, 'at once');
    assert.equal(conn.getConnectionStatus().term, 0);
  });

  it('a hub that answers alone while another says it is of the pair: not taken', async () => {
    FileSystem.hub_apart_delay = 500;
    const a = await hub({ role: 'writer', term: 3 });
    const b = await hub({ term: 3 });
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    const { port } = a;
    await a.stop();
    const alone = await hub({ role: 'writer', term: 0 }, port);
    await sleep(4000);
    assert.equal(alone.secrets().length, 0);
  });

  it('a pair made again from the start (a lower term): taken once every hub says so; a former writer that wakes up is not', async () => {
    FileSystem.hub_apart_delay = 500;
    const a = await hub({ role: 'writer', term: 7 });
    const b = await hub({ term: 7 });
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    // a former writer: it answers for its old term, the other one is not reached, then says it knows a newer one
    const { port } = b;
    await b.stop();
    a.term = 6;
    const before = a.sessions.size;
    a.polls.forEach((res) => res.destroy());
    await sleep(4000);
    const other = await hub({ term: 8 }, port);
    await sleep(3000);
    assert.equal(a.sessions.size, before, 'the former writer was taken');
    // every hub answers for a lower term: another pair
    other.term = 2;
    a.term = 2;
    a.sessions.clear();
    assert.ok(await until(() => a.sessions.size > 0, 12000), 'the new pair is not taken');
    assert.equal(conn.getConnectionStatus().term, 2);
  });

  it('two accounts: refused on a hub that enforces rights only, and it is the connection made last', async (t) => {
    const a = await hub({ role: 'writer', term: 0, features: 'rights, request-ids' });
    const open = [];
    t.after(() => open.forEach((c) => c.close()));
    const two = () => {
      open.splice(0).forEach((c) => c.close());
      open.push(spinalCore.connect(url(a, '168:secret@')), spinalCore.connect(url(a, '200:other@')));
      return open;
    };
    const states = () => open.map((c) => c.getConnectionStatus().state);
    // it knows rights, and refuses nothing: both work
    two();
    assert.ok(await until(() => states().every((s) => s === 'connected')), states().join());
    await sleep(300);
    assert.deepEqual(states(), ['connected', 'connected']);
    // it starts to enforce them while the program runs: said once, both go on
    const said = [];
    const { warn } = console;
    console.warn = (...args) => said.push(args.join(' '));
    t.after(() => (console.warn = warn));
    a.features = 'rights, rights-enforced, request-ids';
    for (let i = 0; i < 3; i++) for (const c of open) c.load(`/x${i}`).catch(() => 0), await sleep(100);
    console.warn = warn;
    assert.equal(said.filter((line) => /enforces rights now/.test(line)).length, 1, said.join('\n'));
    assert.deepEqual(states(), ['connected', 'connected']);
    // from the start: the first one stays, whichever is answered first
    for (const late of ['168', '200']) {
      a.instead = (req, res, body) => {
        if (!body.startsWith(`U ${late} `) || req.waited) return false;
        req.waited = true;
        a.requests.pop();
        setTimeout(() => a.answer(req, res, body), 400);
        return true;
      };
      two();
      assert.ok(await until(() => states()[1] === 'closed'), `${late} answered last: ${states()}`);
      await sleep(600);
      assert.deepEqual(states(), ['connected', 'closed'], `${late} answered last`);
      assert.match(open[1].getConnectionStatus().lastError.message, /another account/);
    }
  });

  it('what a hub that follows names (503) is not what the one that writes knows', async () => {
    const a = await hub({ role: 'writer', term: 1, features: 'rights, rights-enforced, request-ids' });
    conn = spinalCore.connect(url(a, '168:secret@'));
    assert.ok(await until(() => conn._hub_has('rights-enforced')));
    a.role = 'follower';
    const { length } = a.requests;
    conn.load('/x').catch(() => 0);
    a.polls.splice(0).forEach((res) => res.destroy());
    assert.ok(await until(() => a.requests.length > length + 1, 5000));
    await sleep(200);
    assert.ok(conn._hub_has('rights-enforced') && conn._hub_has('request-ids'));
  });

  it('close() while the hubs are being asked: the questions end with it', async () => {
    FileSystem.hub_look_timeout = 30000;
    const a = await hub();
    const b = await hub();
    let gone = 0;
    for (const h of [a, b]) h.instead = (_req, res) => (res.on('close', () => gone++), true);
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await until(() => a.requests.length > 0 && b.requests.length > 0));
    conn.close();
    assert.ok(await until(() => gone === 2, 1000), `${gone} of 2 questions ended`);
  });

  it('an address only a follower names gets nothing', async () => {
    const stranger = await hub({ role: 'writer', term: 9 });
    const a = await hub({ writer: stranger.url, hubs: stranger.url });
    const b = await hub({ role: 'writer', term: 2 });
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    b.role = 'follower';
    b.writer = b.hubs = stranger.url;
    b.polls.forEach((res) => res.destroy());
    await sleep(2500);
    assert.equal(stranger.requests.length, 0);
    assert.deepEqual(conn.getConnectionStatus().hubs, [a.url, b.url]);
  });

  it('a redirection of a hub of the list is not followed', async () => {
    const stranger = await hub({ role: 'writer', term: 9 });
    const a = await hub();
    const b = await hub({ role: 'writer', term: 2 });
    b.instead = (req, res, body) => {
      if (!body && !req.headers['x-spinal-session']) return false;
      res.writeHead(307, { Location: `${stranger.url}${req.url}` });
      res.end();
      return true;
    };
    conn = spinalCore.connect([url(a), b.url]);
    await sleep(2000);
    assert.ok(b.secrets().length > 0);
    assert.equal(stranger.requests.length, 0);
    // the reads of a time series, the files: they hold the session too
    b.instead = undefined;
    assert.ok(await connected());
    b.instead = (req, res) => {
      if (!/^\/ts\/|[?&][pu]=/.test(req.url)) return false;
      res.writeHead(307, { Location: `${stranger.url}${req.url}` });
      res.end();
      return true;
    };
    const { headers } = conn._session_transport(conn._session_num, 'x=1', 'put');
    for (const path_ of ['/ts/4', '/sceen/_?u=4']) await conn._axiosInst.get(`${b.url}${path_}`, { headers }).catch(() => 0);
    await conn._axiosInst.put(`${b.url}/sceen/_?p=4`, 'x', { headers }).catch(() => 0);
    assert.equal(b.requests.filter((r) => /^\/ts\/|[?&][pu]=/.test(r.url)).length, 3);
    assert.equal(stranger.requests.length, 0);
  });

  it('a hub that writes for an older term is left out, whatever it says', async () => {
    const old = await hub({ role: 'writer', term: 4 });
    const now = await hub({ role: 'writer', term: 5 });
    conn = spinalCore.connect([url(old), now.url]);
    assert.ok(await connected());
    assert.equal(conn.getConnectionStatus().hub, now.url);
    now.role = 'follower';
    now.polls.forEach((res) => res.destroy());
    await sleep(1500);
    assert.equal(old.secrets().length, 0);
  });

  it('SPINAL_HUBS completes the address it holds, and only that one', async () => {
    const a = await hub();
    const b = await hub({ role: 'writer', term: 2 });
    process.env.SPINAL_HUBS = `${b.url}, http://LOCALHOST:1 http://127.0.0.1:${a.port}`;
    conn = spinalCore.connect(url(a));
    assert.ok(await connected());
    assert.equal(conn.getConnectionStatus().hub, b.url);
    conn.close();
    const other = await hub({ role: 'writer', term: 1 });
    const before = b.requests.length;
    conn = spinalCore.connect(url(other));
    assert.ok(await connected());
    assert.deepEqual(conn.getConnectionStatus().hubs, [other.url]);
    await sleep(300);
    assert.ok(b.requests.length <= before + 1);
    conn.close();
    // given by the program: the variable is not read
    conn = spinalCore.connect([url(other), a.url]);
    assert.ok(await connected());
    assert.deepEqual(conn.getConnectionStatus().hubs, [other.url, a.url]);
  });

  it('no hub writes: asked less and less often, with some randomness, and found when one does', async () => {
    const a = await hub();
    const b = await hub();
    conn = spinalCore.connect([url(a), b.url]);
    await sleep(9000);
    for (const h of [a, b]) {
      assert.equal(h.secrets().length, 0);
      // 0, 250, 750, 1750, 3750, 5750, 7750 ms, each wait from 0.7 to 1.3 times that
      assert.ok(h.requests.length >= 5 && h.requests.length <= 11, `${h.requests.length} questions in 9 s`);
    }
    const waits = a.requests.slice(1).map((r, i) => r.at - a.requests[i].at);
    assert.ok(waits[waits.length - 1] > 1200, `the last waits: ${waits}`);
    Object.assign(b, { role: 'writer', term: 2 });
    const from = Date.now();
    assert.ok(await connected());
    assert.ok(Date.now() - from < 3000, `found after ${Date.now() - from} ms`);
  });

  it('the hub in use refuses every request of the session but says it writes: no storm', async () => {
    const a = await hub({ role: 'writer', term: 2 });
    const b = await hub();
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    a.instead = (req, res, body) => {
      if (!body && !req.headers['x-spinal-session']) return false;
      res.writeHead(502);
      res.end();
      return true;
    };
    a.polls.forEach((res) => res.destroy());
    const from = a.requests.length;
    for (let i = 0; i < 60; i++) {
      conn.load(`/x${i}`).catch(() => undefined);
      await sleep(100);
    }
    const count = a.requests.length - from;
    assert.ok(count <= 30, `${count} requests in 6 s`);
    delete a.instead;
    assert.ok(await until(() => conn.getConnectionStatus().state === 'connected', 15000));
  });

  it('a hub that answers nothing anymore and closes nothing: another one is found', async () => {
    FileSystem.hub_watch_interval = 300;
    FileSystem.hub_look_timeout = 300;
    const a = await hub({ role: 'writer' });
    const b = await hub();
    conn = spinalCore.connect([url(a), b.url]);
    assert.ok(await connected());
    // (its machine is gone: the connections stay open)
    a.instead = () => true;
    Object.assign(b, { role: 'writer', term: 2 });
    const from = Date.now();
    assert.ok(await until(() => conn.getConnectionStatus().switches === 1, 15000), 'still waiting for it');
    assert.ok(Date.now() - from < 5000, `${Date.now() - from} ms`);
    assert.ok(await connected());
  });

  it('in https: each hub is checked against the authority configured, one that fails it gets nothing', { skip: spawnSync('openssl', ['version']).status !== 0 && 'no openssl command' }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-ca-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const ssl = (...args) => {
      const { status, stderr } = spawnSync('openssl', args, { cwd: dir });
      assert.equal(status, 0, String(stderr));
    };
    fs.writeFileSync(path.join(dir, 'ext'), 'subjectAltName=IP:127.0.0.1');
    const certificate = (ca) => {
      ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${ca}`, '-keyout', `${ca}.key`, '-out', `${ca}.crt`);
      ssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=hub', '-keyout', `${ca}-hub.key`, '-out', `${ca}-hub.csr`);
      ssl('x509', '-req', '-in', `${ca}-hub.csr`, '-CA', `${ca}.crt`, '-CAkey', `${ca}.key`, '-CAcreateserial', '-days', '2', '-extfile', 'ext', '-out', `${ca}-hub.crt`);
      return { key: fs.readFileSync(path.join(dir, `${ca}-hub.key`)), cert: fs.readFileSync(path.join(dir, `${ca}-hub.crt`)) };
    };
    const ours = certificate('ours');
    const a = await hub({ role: 'writer', tls: ours });
    const stranger = await hub({ tls: certificate('other') });
    const c = await hub({ tls: ours });
    const before = FileSystem.tls;
    FileSystem.tls = { ca: path.join(dir, 'ours.crt') };
    t.after(() => (FileSystem.tls = before));
    conn = spinalCore.connect([`https://168:secret@127.0.0.1:${a.port}/`, stranger.url, c.url]);
    assert.ok(await connected(), JSON.stringify(conn.getConnectionStatus()));
    // it says that it writes, with the certificate of another authority
    Object.assign(stranger, { role: 'writer', term: 9 });
    Object.assign(c, { role: 'writer', term: 2 });
    a.role = 'follower';
    a.polls.forEach((res) => res.destroy());
    assert.ok(await until(() => conn.getConnectionStatus().switches === 1));
    assert.ok(await connected());
    assert.equal(conn.getConnectionStatus().hub, c.url);
    assert.equal(stranger.requests.length, 0);
  });

  it('what was to go in https to a hub of the pair does not leave in http (the commands of the accounts)', () => {
    const list = new HubList({ protocol: 'http:', url: '10.0.0.1', port: '7777' }, [], true);
    list.learn({ headers: { 'x-spinal-term': '2', 'x-spinal-hubs': 'http://10.0.0.1:7777, https://hub-a.site.test, http://hub-b.site.test' } }, true);
    FileSystem._insts[987] = { _hub_list: list };
    try {
      assert.deepEqual(FileSystem._address_now({ protocol: 'https:', url: 'hub-a.site.test', port: '' }), { protocol: 'https:', url: 'hub-a.site.test', port: '' });
      assert.equal(FileSystem._address_now({ protocol: 'http:', url: 'hub-b.site.test', port: '' }).url, '10.0.0.1');
    } finally {
      delete FileSystem._insts[987];
    }
  });

  it('addresses: read whatever their case and default port; https takes no http one from a hub', () => {
    const list = new HubList({ protocol: 'https:', url: 'hub-a.test', port: '' }, ['https://HUB-B.test:443/', 'http://user:pw@hub-c.test:8000/x', 'not an address:::'], true);
    assert.deepEqual(list.all().map((a) => `${a.protocol} ${a.url} ${a.port}`), ['https: hub-a.test ', 'https: hub-b.test ', 'http: hub-c.test 8000']);
    const answer = (headers) => ({ headers });
    list.learn(answer({ 'x-spinal-term': '4', 'x-spinal-hubs': 'https://hub-a.test, http://hub-d.test:7, https://hub-e.test:8' }), true);
    assert.equal(list.term, 4);
    assert.ok(list.has({ protocol: 'https:', url: 'hub-e.test', port: '8' }));
    assert.ok(!list.has({ protocol: 'http:', url: 'hub-d.test', port: '7' }));
    // one of a follower: not taken
    list.learn(answer({ 'x-spinal-term': '5', 'x-spinal-hubs': 'https://hub-f.test' }), false);
    assert.ok(!list.has({ protocol: 'https:', url: 'hub-f.test', port: '' }));
    // a page asks its own origin only
    const page = new HubList({ protocol: 'http:', url: 'front.test', port: '' }, ['http://hub-b.test'], false);
    page.learn(answer({ 'x-spinal-term': '4', 'x-spinal-hubs': 'http://hub-b.test' }), true);
    assert.equal(page.all().length, 1);
  });

  it('what a 503 says of the request', () => {
    const error = (status, headers) => ({ response: { status, headers } });
    assert.equal(notWriter(error(503, { 'x-spinal-role': 'follower' })), 'before');
    assert.equal(notWriter(error(503, { 'x-spinal-error': 'not_writer', 'x-spinal-role': 'fenced' })), 'before');
    assert.equal(notWriter(error(503, { 'x-spinal-error': 'not_writer_after', 'x-spinal-role': 'fenced' })), 'after');
    assert.equal(notWriter(error(503, { 'x-spinal-error': 'request_running' })), undefined);
    assert.equal(notWriter(error(503, {})), undefined);
    assert.equal(notWriter(new Error('no answer')), undefined);
  });
});
