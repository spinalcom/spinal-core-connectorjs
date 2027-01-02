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

// The files of the Path models, sent to and read from a real hub, through a proxy that cuts, stalls, slows down
// or refuses the requests. Runs the built dist.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test
//
// With a hub before 4.3.0 the session goes in the URL and an interrupted download starts again from the start,
// the tests check that instead.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Path, PathTransferError, pathFileUrl } = require('..');
// the format of the requests to a 4.4.0 hub (binary by default): SPINAL_REQUEST_FORMAT=json|text
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;

const hubBinary = process.env.SPINALHUB_BIN;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition, ms) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await sleep(25);
  }
  return true;
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function freePorts(count) {
  const servers = await Promise.all(
    Array.from({ length: count }, () => new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server));
    }))
  );
  const ports = servers.map((server) => server.address().port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
}

class Hub {
  constructor(dir, port, binaryPort, options = []) {
    Object.assign(this, { dir, port, binaryPort, options, proc: null });
    this.password = Math.random().toString(36).slice(2, 14);
  }

  async start() {
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    this.proc = spawn(
      hubBinary,
      ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '-p', String(this.port),
        '-q', String(this.binaryPort), '-t', '2', '-x', this.password, '-w', `${this.password}-root`,
        '-r', `${this.password}-user`, '-d', '*/2 * * * * *', ...this.options],
      { cwd: this.dir, stdio: ['ignore', fs.openSync(path.join(this.dir, 'hub.log'), 'a'), fs.openSync(path.join(this.dir, 'hub.log'), 'a')] }
    );
    const started = Date.now();
    while (!(await canConnect(this.port))) {
      if (this.proc.exitCode !== null) {
        const log = fs.readFileSync(path.join(this.dir, 'hub.log'), 'utf8').slice(-600).trim().replace(/\s*\n\s*/g, ' | ');
        throw new Error(`the hub exited at start (${this.proc.exitCode}): ${log}`);
      }
      if (Date.now() - started > 20000) throw new Error('the hub did not start');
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

  /** a raw request straight to the hub, on a new socket */
  request(method, url, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: this.port, method, path: url, agent: false, headers },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        }
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  /** the value the hub has for a Val */
  async value(id) {
    const open = await this.request('POST', '/sceen/_', `U 168 ${this.password} S 0 E `);
    const session = open.body.toString().match(/_session_num = '([^']+)'/)[1];
    const answer = (await this.request('POST', '/sceen/_', `s ${session} l 0 ${id} E `)).body.toString();
    const match = answer.match(new RegExp(`FSo\\[${id}\\]\\.set\\(([^)]*)\\)`));
    return match ? Number(match[1]) : undefined;
  }
}

/**
 * Between the connector and the hub. Logs the requests (line, session header, range), and plays the rules the
 * tests arm, each once : cut the answer or the request after some bytes, stall the answer, answer a 401 itself.
 */
class Proxy {
  constructor(port, hubPort) {
    Object.assign(this, { port, hubPort, requests: [], rules: [], sockets: new Set(), throttle: 0 });
  }

  start() {
    this.server = net.createServer((client) => this.connection(client));
    return new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  stop() {
    this.sockets.forEach((s) => s.destroy());
    return new Promise((resolve) => this.server.close(resolve));
  }

  /** a rule played once on the first request matching re : { re, kind, after } */
  arm(rule) {
    const armed = { ...rule, fired: false };
    this.rules.push(armed);
    return armed;
  }

  connection(client) {
    const hub = net.connect(this.hubPort, '127.0.0.1');
    this.sockets.add(client);
    this.sockets.add(hub);
    let active = null; // the rule this connection plays
    let counted = 0;
    const kill = () => {
      client.destroy();
      hub.destroy();
    };
    client.on('close', () => hub.destroy());
    hub.on('close', () => client.destroy());
    client.on('error', () => undefined);
    hub.on('error', () => undefined);

    client.on('data', (chunk) => {
      const text = chunk.toString('latin1');
      const start = /^(GET|PUT|POST|HEAD|OPTIONS) (\S+) HTTP\/1\.1\r\n/m.exec(text);
      if (start) {
        const head = text.slice(start.index, text.indexOf('\r\n\r\n', start.index));
        const header = (name) => {
          const m = new RegExp(`^${name}: *(.*)$`, 'mi').exec(head);
          return m ? m[1] : undefined;
        };
        this.requests.push({
          method: start[1], url: start[2], session: header('x-spinal-session'), range: header('range'),
          ifRange: header('if-range'),
        });
        const rule = this.rules.find((r) => !r.fired && r.re.test(`${start[1]} ${start[2]}`));
        if (rule) {
          rule.fired = true;
          active = rule;
          counted = 0;
          if (rule.kind === 'answer_500') {
            // the whole request read here, never given to the hub, answered 500 (a hub whose write failed: it keeps
            // the file it had)
            const length = Number(header('content-length') || 0);
            let got = Buffer.byteLength(text, 'latin1') - (text.indexOf('\r\n\r\n', start.index) + 4);
            hub.destroy();
            const done = () => client.end('HTTP/1.1 500 Internal Server Error\r\nContent-Length: 3\r\nConnection: close\r\n\r\n500');
            if (got >= length) return done();
            client.removeAllListeners('data');
            client.on('data', (more) => {
              got += more.length;
              if (got >= length) done();
            });
            return;
          }
          if (rule.kind === 'reject') {
            client.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 16\r\nConnection: close\r\n\r\n401 Unauthorized');
            hub.destroy();
            return;
          }
          if (rule.kind === 'cut_request' || rule.kind === 'stall_request') {
            // counted from the start of the request
            chunk = chunk.subarray(Buffer.byteLength(text.slice(0, start.index), 'latin1'));
          }
        }
      }
      if (active && active.kind === 'stall_request') {
        counted += chunk.length;
        if (counted >= active.after) {
          // the connector can write no more : its socket fills up, the connection stays open
          client.pause();
          active = null;
          return;
        }
      }
      if (active && active.kind === 'cut_request') {
        counted += chunk.length;
        if (counted >= active.after) {
          hub.write(chunk.subarray(0, chunk.length - (counted - active.after)));
          setTimeout(kill, 50);
          active = null;
          return;
        }
      }
      if (this.throttle > 0 && start === null) {
        client.pause();
        setTimeout(() => client.resume(), Math.ceil(chunk.length / this.throttle));
      }
      hub.write(chunk);
    });

    hub.on('data', (chunk) => {
      if (active && (active.kind === 'cut_answer' || active.kind === 'stall_answer')) {
        if (active.stalled) return;
        counted += chunk.length;
        if (counted >= active.after) {
          client.write(chunk.subarray(0, chunk.length - (counted - active.after)));
          if (active.kind === 'cut_answer') {
            kill();
            active = null;
          } else {
            // nothing more reaches the connector, the connection stays open
            active.stalled = true;
          }
          return;
        }
      }
      client.write(chunk);
    });
  }
}

const skip = hubBinary && fs.existsSync(hubBinary) ? false : 'set SPINALHUB_BIN to a spinalhub binary to run these tests';

describe('files of the Path models', { skip, timeout: 240000 }, () => {
  let dir, hub, proxy, conn;
  let newHub = false;
  const realExit = process.exit;

  const store = (model, name) =>
    new Promise((resolve, reject) => spinalCore.store(conn, model, `/__users__/admin/${name}`, resolve, reject));

  const bytes = (n) => crypto.randomBytes(n);

  /** a Path stored on the hub, its file sent */
  async function stored(data, name) {
    const p = new Path(data);
    await store(p, name);
    // the connector lets the file go once the hub answered its upload : a hub before 4.3.0 also sets remaining to 0
    // after an upload cut in the middle
    assert.ok(await until(() => p.file === undefined && p.remaining.get() === 0 && typeof p.remaining._server_id === 'number' && !(p.remaining._server_id & 3), 30000),
      `the upload of ${name} did not finish: ${JSON.stringify({ error: p.upload_error, file: p.file !== undefined, remaining: p.remaining.get(), remainingId: p.remaining._server_id, pathId: p._server_id, state: conn.getConnectionStatus().state })}`);
    return p;
  }

  /** what the hub has, once the 0 is there: the program has it first, the hub the last progress until it is sent */
  async function remainingOnHub(p) {
    let left;
    for (const end = Date.now() + 5000; (left = await hub.value(p.remaining._server_id)) !== 0 && Date.now() < end; ) await sleep(50);
    return left;
  }

  /**
   * After a new session: waits for what the hub still has to send it. A hub before 4.4.0 gives the new session,
   * within its period of 500 ms, what the session before wrote last; it has no order of changes, so that state
   * replaces a change the program made meanwhile (here: the directory the next test adds a file to, 1 run in 20).
   * The push is seen by the channel of the session being asked again (measured: 40 to 450 ms after the session
   * opened, 800 ms once); none comes when the period ended before the session opened: 2 s are waited at most.
   */
  async function hubPushedToNewSession() {
    const session = String(conn._session_num);
    const polls = () =>
      proxy.requests.filter((r) => r.method === 'GET' && !/[?&]u=/.test(r.url) && (r.session === session || r.url.includes(`s=${session}`))).length;
    return until(() => polls() >= 2, 2000);
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-files-'));
    const [port, binaryPort, proxyPort] = await freePorts(3);
    hub = new Hub(dir, port, binaryPort);
    await hub.start();
    proxy = new Proxy(proxyPort, port);
    await proxy.start();
    FileSystem.reconnect_max_delay = 500;
    FileSystem.transfer_stall_timeout = 1500;
    FileSystem.upload_progress_interval = 100;
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${proxyPort}/`);
    assert.ok(await until(() => conn._hub_version !== null, 10000), 'no hub version');
    newHub = conn._hub_version[0] > 4 || (conn._hub_version[0] === 4 && conn._hub_version[1] >= 3);
  });

  after(async () => {
    process.exit = realExit;
    if (conn) conn.close();
    if (proxy) await proxy.stop();
    if (hub) await hub.stop();
    // KEEP_HUB_DIR=1 keeps the directory of the hub (its log in hub.log)
    if (dir && !process.env.KEEP_HUB_DIR) fs.rmSync(dir, { recursive: true, force: true });
    else if (dir) console.log(`hub directory kept: ${dir}`);
  });

  it('announces the size of the file in remaining and to_upload, Buffer and Blob alike', () => {
    assert.equal(new Path(bytes(1234)).remaining.get(), 1234);
    assert.equal(new Path(bytes(1234)).to_upload.get(), 1234);
    if (typeof Blob !== 'undefined') {
      const blob = new Blob([bytes(777)]);
      assert.equal(new Path(blob).remaining.get(), 777);
    }
    assert.equal(new Path().remaining.get(), 0);
  });

  it('sends the file, the hub sets remaining to 0 for everyone', async () => {
    const data = bytes(300000);
    const p = await stored(data, 'plain.bin');
    assert.equal(await remainingOnHub(p), 0);
    const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) }); // a session: 4.5.0 needs one
    assert.equal(raw.status, 200);
    assert.ok(raw.body.equals(data));
    assert.equal(p.file, undefined, 'the file is let go once sent');
    assert.equal(p.upload_error, undefined);
  });

  it('gives the session in the X-Spinal-Session header, in the URL only for the hubs before 4.3.0 (never for a file there)', async () => {
    const p = await stored(bytes(1000), 'header.bin');
    await p.download();
    const put = proxy.requests.filter((r) => r.method === 'PUT').pop();
    const get = proxy.requests.filter((r) => r.method === 'GET' && /u=/.test(r.url)).pop();
    const poll = proxy.requests.filter((r) => r.method === 'GET' && !/u=/.test(r.url)).pop();
    for (const r of [put, get, poll]) {
      assert.equal(r.session, String(conn._session_num), `${r.method} ${r.url}`);
      // a hub before 4.3.0 takes a GET with s= for a long poll : never for a file
      assert.equal(/[?&]s=/.test(r.url), !newHub && r !== get, `${r.method} ${r.url}`);
    }
  });

  it('downloads the file as a Buffer, with its progress', async () => {
    const data = bytes(2000000);
    const p = await stored(data, 'download.bin');
    const seen = [];
    const got = await p.download({ onProgress: (loaded, total) => seen.push([loaded, total]) });
    assert.ok(Buffer.isBuffer(got));
    assert.ok(got.equals(data));
    assert.ok(seen.length > 1);
    assert.deepEqual(seen[seen.length - 1], [data.length, data.length]);
  });

  it('resumes a download cut in the middle (4.3.0: the rest only, older: from the start)', async () => {
    const data = bytes(3000000);
    const p = await stored(data, 'cut.bin');
    const before = proxy.requests.length;
    proxy.arm({ re: new RegExp(`^GET \\S*u=${p._server_id}`), kind: 'cut_answer', after: 1200000 });
    const got = await p.download();
    assert.ok(got.equals(data));
    const gets = proxy.requests.slice(before).filter((r) => r.method === 'GET' && r.url.includes(`u=${p._server_id}`));
    assert.equal(gets.length, 2, JSON.stringify(gets));
    if (newHub) {
      assert.match(gets[1].range, /^bytes=\d+-$/);
      assert.ok(gets[1].ifRange, 'resumed with If-Range');
      assert.ok(Number(gets[1].range.slice(6, -1)) > 0);
    }
  });

  it('starts a stalled download again', async () => {
    const data = bytes(2000000);
    const p = await stored(data, 'stall.bin');
    proxy.arm({ re: new RegExp(`^GET \\S*u=${p._server_id}`), kind: 'stall_answer', after: 500000 });
    const started = Date.now();
    const got = await p.download();
    assert.ok(got.equals(data));
    assert.ok(Date.now() - started >= FileSystem.transfer_stall_timeout, 'waited for the stall timeout');
  });

  it('opens a new session when the hub refuses the one of a download', async () => {
    const data = bytes(50000);
    const p = await stored(data, 'reject.bin');
    const opened = conn.getConnectionStatus().sessionsOpened;
    const old = conn._session_num;
    proxy.arm({ re: new RegExp(`^GET \\S*u=${p._server_id}`), kind: 'reject' });
    const got = await p.download();
    assert.ok(got.equals(data));
    assert.equal(conn.getConnectionStatus().sessionsOpened, opened + 1);
    assert.notEqual(conn._session_num, old);
    // the next test starts from a connection the hub is done with
    await hubPushedToNewSession();
  });

  it('says the upload is not finished when the hub has no file yet', async () => {
    const data = bytes(4096);
    const p = await stored(data, 'gone.bin');
    const files = filesWith(dir, data);
    assert.equal(files.length, 1, files.join(', '));
    fs.rmSync(files[0]);
    await assert.rejects(p.download({ retries: 1 }), (e) => e instanceof PathTransferError && e.status === 404);
  });

  it('sends the file again when the upload is cut, the hub keeps no partial file', async () => {
    const data = bytes(3000000);
    proxy.arm({ re: /^PUT /, kind: 'cut_request', after: 1000000 });
    const before = proxy.requests.length;
    const p = await stored(data, 'upload-cut.bin');
    const puts = proxy.requests.slice(before).filter((r) => r.method === 'PUT');
    assert.equal(puts.length, 2, JSON.stringify(puts));
    const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) }); // a session: 4.5.0 needs one
    assert.ok(raw.body.equals(data));
    assert.equal(await remainingOnHub(p), 0);
  });

  it('sends the file again when the upload stalls', async () => {
    // more than the buffers of the sockets hold : the connector sees nothing leave
    const data = bytes(24000000);
    proxy.arm({ re: /^PUT /, kind: 'stall_request', after: 1000000 });
    const before = proxy.requests.length;
    const p = await stored(data, 'upload-stall.bin');
    assert.equal(proxy.requests.slice(before).filter((r) => r.method === 'PUT').length, 2);
    const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) }); // a session: 4.5.0 needs one
    assert.ok(raw.body.equals(data));
  });

  it('keeps remaining at 0 when the hub got the whole file but its answer was lost', async () => {
    // the answer of the first PUT lost (the hub has the file, remaining 0), the next attempt cut, then no more tries
    const data = bytes(2000000);
    const retries = FileSystem.transfer_retries;
    FileSystem.transfer_retries = 1;
    const rules = [proxy.arm({ re: /^PUT /, kind: 'cut_answer', after: 0 }), proxy.arm({ re: /^PUT /, kind: 'cut_request', after: 1000 })];
    try {
      const p = new Path(data);
      await store(p, 'answer-lost.bin');
      assert.ok(await until(() => p.file === undefined || p.upload_error !== undefined, 30000), 'the upload neither ended nor gave up');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) });
      assert.ok(raw.body.equals(data), 'the hub has not the file');
      assert.equal(await hub.value(p.remaining._server_id), 0, `the hub has the whole file, its remaining says otherwise (upload_error: ${p.upload_error})`);
    } finally {
      FileSystem.transfer_retries = retries;
      rules.forEach((r) => { r.fired = true; });
    }
  });

  it('sends the file again when the hub answered an error, though its older file has the same size (round 14)', async () => {
    const first = bytes(100000);
    const p = await stored(first, 'same-size.bin');
    const second = bytes(100000);
    const rule = proxy.arm({ re: /^PUT /, kind: 'answer_500' });
    try {
      p.file = second;
      if (p.remaining) p.remaining.set(second.length);
      await p.upload();
      assert.ok(rule.fired, 'the 500 was answered');
      const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) });
      assert.ok(raw.body.equals(second), 'the hub still has the older file: the upload was taken as done');
    } finally {
      rule.fired = true;
    }
  });

  it('counts down remaining while the file goes, the hub sees it', async () => {
    // more than the buffers of the sockets on the way hold, else the whole file leaves at once
    const data = bytes(24000000);
    proxy.throttle = 4000; // bytes per ms : 6 s
    let watching;
    let peek;
    try {
      const p = new Path(data);
      const values = new Set();
      watching = setInterval(() => values.add(p.remaining.get()), 20);
      let hubSaw;
      peek = setInterval(async () => {
        const id = p.remaining._server_id;
        if (hubSaw === undefined && typeof id === 'number' && !(id & 3)) {
          const v = await hub.value(id).catch(() => undefined);
          if (v > 0 && v < data.length) hubSaw = v;
        }
      }, 150);
      await store(p, 'progress.bin');
      assert.ok(await until(() => p.remaining.get() === 0 && p.file === undefined, 30000));
      const between = [...values].filter((v) => v > 0 && v < data.length);
      assert.ok(between.length >= 2, `remaining went ${[...values].join(', ')}`);
      assert.ok(hubSaw !== undefined, 'the hub had a value between the size and 0');
    } finally {
      // (left, they kept the process of a test that failed alive)
      clearInterval(watching);
      clearInterval(peek);
      proxy.throttle = 0;
    }
  });

  it('gives the URL of a file with the session for 4.3.0 hubs only, and a request with the header', async () => {
    const data = bytes(5000);
    const p = await stored(data, 'url.bin');
    const url = p.fileUrl();
    const req = p.fileRequest();
    assert.equal(url, pathFileUrl(p._server_id));
    assert.match(req.url, new RegExp(`\\?u=${p._server_id}$`));
    if (newHub) {
      assert.match(url, new RegExp(`\\?u=${p._server_id}&s=${encodeURIComponent(String(conn._session_num))}$`));
      assert.deepEqual(req.headers, { 'X-Spinal-Session': String(conn._session_num) });
    } else {
      // a hub before 4.3.0 would take a GET with s= for a long poll
      assert.doesNotMatch(url, /[?&]s=/);
      assert.deepEqual(req.headers, {});
    }
    const target = (u) => u.replace(/^https?:\/\/[^/]+/, '');
    const byUrl = await hub.request('GET', target(url));
    assert.equal(byUrl.status, 200);
    assert.ok(byUrl.body.equals(data));
    const byHeader = await hub.request('GET', target(req.url), undefined, req.headers);
    assert.equal(byHeader.status, 200);
    assert.ok(byHeader.body.equals(data));
  });

  it('downloads after a restart of the hub, with a new session (--files-need-session)', async () => {
    if (!newHub) return;
    const data = bytes(400000);
    const p = await stored(data, 'restart.bin');
    // the dump of the database every 2s
    await sleep(5000);
    await hub.stop();
    hub.options = ['--files-need-session'];
    await hub.start();
    const raw = await hub.request('GET', `/sceen/_?u=${p._server_id}`, undefined, { 'X-Spinal-Session': String(conn._session_num) }); // a session: 4.5.0 needs one
    assert.equal(raw.status, 401, 'files need a session');
    const opened = conn.getConnectionStatus().sessionsOpened;
    const got = await p.download();
    assert.ok(got.equals(data));
    assert.ok(conn.getConnectionStatus().sessionsOpened > opened);
    // the URL and the request carry the new session
    const target = (u) => u.replace(/^https?:\/\/[^/]+/, '');
    assert.equal((await hub.request('GET', target(p.fileUrl()))).status, 200, 'URL with s=');
    const req = p.fileRequest();
    assert.equal((await hub.request('GET', target(req.url), undefined, req.headers)).status, 200, 'X-Spinal-Session');
  });
});

/** the files under dir holding exactly data */
function filesWith(dir, data) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  return walk(dir).filter((f) => {
    try {
      return fs.statSync(f).size === data.length && fs.readFileSync(f).equals(data);
    } catch (error) {
      // (the hub renames dump.db.tmp meanwhile)
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  });
}
