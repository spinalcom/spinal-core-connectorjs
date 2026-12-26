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

// Two or three hubs of a pair (SpinalHub 4.8.0, --replica-quorum) for the tests, each in a folder of its own on
// 127.0.0.1: one writes, the others follow it and answer 503. And a front: one address that leads to the writer.

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { hubBinary, skip: noHub, sleep, freePort } = require('./realHub.js');

const KEY = 'connector-pair-test-key-0123456789';
const LEASE = Number(process.env.PAIR_LEASE_MS || 1500);
const VOTE = Number(process.env.PAIR_VOTE_MS || 2500);

/** an HTTP request: { status, headers, body }, rejects when there is no answer */
function ask(port, method, url, { headers = {}, body, timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, agent: false, headers, timeout }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

class PairHub {
  constructor(pair, name, port, replicaPort) {
    Object.assign(this, { pair, name, port, replicaPort, proc: null });
    this.dir = path.join(pair.dir, name);
    this.url = `http://127.0.0.1:${port}`;
  }
  /** with bootstrap: the first writer, at the first start of the pair only */
  start(bootstrap = false) {
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    const log = fs.openSync(path.join(this.dir, 'hub.log'), 'a');
    const { pair } = this;
    const peers = pair.hubs.map((hub) => `${hub.name}=127.0.0.1:${hub.replicaPort}@${hub.url}`).join(',');
    const args = ['--listen', '127.0.0.1', '-b', 'html', '-p', String(this.port), '-t', '2', '-g', pair.collects || '0 0 0 1 1 *',
      '-d', '0 0 0 1 1 *', '-x', pair.password, '-w', `${pair.password}-root`, '-r', `${pair.password}-user`,
      '--replica-id', this.name, '--replica-pair', 'test', '--replica-machine', `machine-${this.name}`,
      '--replica-listen', `127.0.0.1:${this.replicaPort}`, '--replica-key-file', path.join(pair.dir, 'key'),
      '--replica-quorum', pair.hubs.length > 2 ? 'majority' : 'none', '--replica-peers', peers,
      '--replica-lease-ms', String(LEASE), '--replica-vote-ms', String(VOTE), ...pair.args];
    if (bootstrap) args.push('--replica-bootstrap');
    this.proc = spawn(hubBinary, args, { cwd: this.dir, stdio: ['ignore', log, log], env: { ...process.env, ...pair.env } });
    fs.closeSync(log);
  }
  running() {
    return this.proc !== null && this.proc.exitCode === null && this.proc.signalCode === null;
  }
  async stop(signal = 'SIGTERM') {
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill(signal);
    const killer = setTimeout(() => proc.kill('SIGKILL'), 20000);
    await exited;
    clearTimeout(killer);
  }
  kill() {
    return this.stop('SIGKILL');
  }
  /** a route of the replication port, with the key */
  replication(method, route) {
    return ask(this.replicaPort, method, route, { headers: { 'X-Spinal-Replica-Key': KEY }, timeout: 15000 });
  }
  async status() {
    try {
      const { status, body } = await this.replication('GET', '/replication/status');
      return status === 200 ? JSON.parse(body) : undefined;
    } catch (error) {
      return undefined;
    }
  }
  /** the role this hub has for a program: 'writer', or the one of its 503 (follower, starting, fenced); undefined: none */
  async role() {
    try {
      const { status, headers } = await ask(this.port, 'GET', '/pair-test-role', { timeout: 2000 });
      if (status === 503) return headers['x-spinal-role'] || 'unknown';
      return headers['x-spinal-term'] ? 'writer' : 'unknown';
    } catch (error) {
      return undefined;
    }
  }
  log() {
    return fs.readFileSync(path.join(this.dir, 'hub.log'), 'utf8');
  }
}

class HubPair {
  /** count: 2 (a switch asked by hand only: no quorum) or 3 (they vote). args: more options for each hub */
  constructor(dir, count, args = []) {
    Object.assign(this, { dir, count, args, env: {}, hubs: [], password: Math.random().toString(36).slice(2, 14) });
  }
  async start() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, 'key'), `${KEY}\n`, { mode: 0o600 });
    // (a port given back may be given again)
    const ports = new Set();
    while (ports.size < 2 * this.count) ports.add(await freePort());
    const free = [...ports];
    for (let i = 0; i < this.count; i++) this.hubs.push(new PairHub(this, 'abc'[i], free[2 * i], free[2 * i + 1]));
    this.hubs.forEach((hub, i) => hub.start(i === 0));
    await this.writer();
    await this.inStep();
  }
  /** the address given to spinalCore.connect */
  address(hub) {
    return `http://168:${this.password}@127.0.0.1:${hub.port}/`;
  }
  addresses() {
    return this.hubs.map((hub) => this.address(hub));
  }
  /** waits for the hub that writes (not `other`) */
  async writer(other, ms = 40000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      for (const hub of this.hubs) {
        if (hub !== other && hub.running() && (await hub.role()) === 'writer') return hub;
      }
      await sleep(30);
    }
    throw new Error(`no writer within ${ms / 1000} s: ${await this.state()}`);
  }
  async state() {
    const parts = [];
    for (const hub of this.hubs) {
      const s = await hub.status();
      parts.push(`${hub.name} ${hub.running() ? 'runs' : 'stopped'} ${(s && s.election && s.election.role) || '?'} ${(s && s.follower && JSON.stringify([s.follower.state, s.follower.last_error])) || ''}`);
    }
    return parts.join('; ');
  }
  /** every running hub but the writer follows it, nothing late */
  async inStep(ms = 60000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const writer = await this.writer();
      let ok = true;
      for (const hub of this.hubs) {
        if (hub === writer || !hub.running()) continue;
        const s = await hub.status();
        ok = ok && !!s && !!s.follower && s.follower.in_step === true && s.follower.behind_blocks < 5;
      }
      if (ok) return writer;
      await sleep(50);
    }
    throw new Error(`the hubs are not in step: ${await this.state()}`);
  }
  /** a planned switch, asked to the writer: resolves with the new writer once it writes */
  async switch(to) {
    const from = await this.inStep();
    const next = to || this.hubs.find((hub) => hub !== from && hub.running());
    const { status, body } = await from.replication('POST', `/replication/switch?to=${next.name}`);
    if (status !== 200) throw new Error(`the switch to ${next.name} was refused: ${status} ${body}`);
    return this.writer(from);
  }
  /** the writer steps down (no hub chosen): the others elect one */
  async stepDown() {
    const from = await this.inStep();
    const { status, body } = await from.replication('POST', '/replication/step-down');
    if (status !== 200) throw new Error(`the step-down was refused: ${status} ${body}`);
    return this.writer(from);
  }
  /** kill -9 of the writer: resolves with the one elected in its place */
  async killWriter() {
    const from = await this.inStep();
    await from.kill();
    return { from, to: await this.writer(from) };
  }
  async stop() {
    await Promise.all(this.hubs.map((hub) => hub.kill()));
  }
  /** another program: raw commands in a session of its own, on the hub that writes */
  async post(commands, options = {}) {
    const writer = options.hub || (await this.writer());
    const opened = await ask(writer.port, 'POST', '/sceen/_', { body: `U 168 ${this.password} S 0 E ` });
    const found = /_session_num = '([^']+)'/.exec(opened.body);
    if (!found) throw new Error(`no session: ${opened.status}`);
    const answer = await ask(writer.port, 'POST', '/sceen/_', { body: `s ${found[1]} ${commands}E `, timeout: 20000 });
    if (answer.status !== 200) throw new Error(`HTTP ${answer.status}`);
    return answer.body;
  }
  /** the values the hub has for these Val / Str */
  async read(ids) {
    const answer = await this.post(ids.map((id, i) => `l ${i} ${id} `).join(''));
    const values = new Map();
    for (const [, id, value] of answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)) {
      values.set(Number(id), value.replace(/^dUriC\('(.*)'\)$/, '$1'));
    }
    return values;
  }
  /** the attributes the hub has for these models: name -> server id */
  async attributes(ids) {
    const answer = await this.post(ids.map((id, i) => `l ${i} ${id} `).join(''));
    const models = new Map();
    for (const [, id, text] of answer.matchAll(/FSo\[(\d+)\]\.set_attr\(\{([^}]*)\}\)/g)) {
      const attributes = {};
      for (const [, name, sid] of text.matchAll(/"?([\w-]+)"?:FSo\[(\d+)\]/g)) attributes[name] = Number(sid);
      models.set(Number(id), attributes);
    }
    return models;
  }
  /** the server ids of the items the hub has in a list */
  async items(list) {
    const answer = await this.post(`l 0 ${list} `);
    const start = answer.indexOf(`var tmp = FSo[${list}];`);
    if (start < 0) return [];
    const end = answer.indexOf('tmp.trim(', start);
    const part = answer.slice(start, end < 0 ? undefined : end);
    return [...part.matchAll(/tmp\.set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
  }
}

/**
 * One address in front of the pair, as a proxy that asks the hubs which one writes: a request goes to the writer it
 * knows; while there is none, 503. Counts the requests, can refuse or cut them.
 */
class Front {
  constructor(pair) {
    Object.assign(this, { pair, port: 0, writer: undefined, requests: 0, seen: [] });
  }
  async start() {
    this.server = http.createServer((req, res) => {
      this.requests++;
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const hub = this.writer;
        if (!hub) {
          res.writeHead(503, { 'Retry-After': '1', 'Content-Type': 'text/html' });
          return res.end('<html>no writer</html>');
        }
        const out = http.request(
          { host: '127.0.0.1', port: hub.port, method: req.method, path: req.url, agent: false, headers: req.headers },
          (answer) => {
            res.writeHead(answer.statusCode, answer.headers);
            answer.pipe(res);
          }
        );
        out.on('error', () => (res.headersSent ? res.destroy() : (res.writeHead(502), res.end('<html>502</html>'))));
        res.on('close', () => out.destroy());
        out.end(Buffer.concat(chunks));
      });
    });
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    const look = async () => {
      let writer;
      for (const hub of this.pair.hubs) if (hub.running() && (await hub.role()) === 'writer') writer = hub;
      this.writer = writer;
      if (!this.stopped) this.timer = setTimeout(look, 200);
    };
    await look();
  }
  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.server) {
      this.server.closeAllConnections();
      await new Promise((resolve) => this.server.close(resolve));
    }
  }
}

/** the tests of a pair need a hub that elects its writer (the election: SpinalHub 4.8.0 alpha) */
const version = (/(\d+)\.(\d+)\.(\d+)/.exec(path.basename(hubBinary || '')) || []).slice(1).map(Number);
const skip = noHub || (version.length === 3 && (version[0] < 4 || (version[0] === 4 && version[1] < 8)) ? `needs a hub 4.8.0 or later (${version.join('.')})` : false);

module.exports = { HubPair, Front, ask, skip, KEY, LEASE, VOTE };
