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

// A real hub for the tests (SPINALHUB_BIN), started in a folder of its own, and what the tests wait with.

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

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

const second = () => Math.floor(Date.now() / 1000);
/**
 * The first id a hub gives is the second it starts in (x 2^21): killed and started again within one second, it gives the
 * ids it had given since the last start to other models (seen on 4.2.28, 4.7.1 and 4.8.0). No program can tell them apart.
 * Rare outside the tests, which start a hub again at once: a hub that stops in its first second. SAME_SECOND=1: not
 * waited for
 */
async function nextSecond(hub) {
  while (!process.env.SAME_SECOND && hub.startedIn !== undefined && second() <= hub.startedIn) await sleep(20);
}

class Hub {
  constructor(dir, port, binaryPort) {
    Object.assign(this, { dir, port, binaryPort, password: Math.random().toString(36).slice(2, 14), proc: null });
  }
  /** args: more options of the hub, after the usual ones (this.args when set: the TLS tests) */
  async start(env = {}, args = this.args || []) {
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    // its output kept: why it did not start is in the error (bug hunt 2026-12-19, round 8)
    await nextSecond(this);
    const log = fs.openSync(path.join(this.dir, 'hub.log'), 'a');
    // this.binary: another hub than SPINALHUB_BIN (SPINALHUB_TLS_BIN)
    this.proc = spawn(this.binary || hubBinary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db',
      '-p', String(this.port), '-q', String(this.binaryPort), '-t', '2', '-x', this.password,
      '-w', `${this.password}-root`, '-r', `${this.password}-user`, '-d', '*/2 * * * * *', ...args],
      { cwd: this.dir, stdio: ['ignore', log, log], env: { ...process.env, ...env } });
    fs.closeSync(log);
    const startedAt = Date.now();
    while (!(await canConnect(this.port))) {
      if (this.proc.exitCode !== null) {
        const text = fs.readFileSync(path.join(this.dir, 'hub.log'), 'utf8').slice(-600).trim().replace(/\s*\n\s*/g, ' | ');
        throw new Error(`the hub exited at start (${this.proc.exitCode}): ${text}`);
      }
      if (Date.now() - startedAt > 20000) throw new Error('the hub did not start');
      await sleep(50);
    }
    this.startedIn = second();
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

/** the version of the hub, from the name of its binary (spinalhub_full_4.2.18), null when the name has none */
const hubVersion = (() => {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(path.basename(hubBinary || ''));
  return found ? found.slice(1).map(Number) : null;
})();
/** skip for the tests of a feature of the hubs from version `from` on (a 4.2 hub has no resync hashes nor merge ops:
 * those tests failed instead of being skipped, bug hunt 2026-12-19 round 12 lead 5) */
const skipBefore = (from) => {
  if (skip || hubVersion === null) return skip;
  const want = from.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (hubVersion[i] !== want[i]) return hubVersion[i] < want[i] ? `needs a hub ${from} or later (${hubVersion.join('.')})` : false;
  }
  return false;
};

module.exports = { nextSecond, second, Hub, hubBinary, skip, skipBefore, sleep, until, freePort };
