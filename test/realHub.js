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
// more options for every hub of the tests, SPINALHUB_ARGS='--websocket on' : the suite through the WebSocket channel
const extraArgs = () => (process.env.SPINALHUB_ARGS || '').split(/\s+/).filter(Boolean);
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
  /** env : more environment for the hub, args : more options (--websocket on...) */
  async start(env = {}, args = this.args || []) {
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    // this.binary : another hub than SPINALHUB_BIN (TLS, WebSocket branches)
    this.proc = spawn(this.binary || hubBinary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db',
      '-p', String(this.port), '-q', String(this.binaryPort), '-t', '2', '-x', this.password,
      '-w', `${this.password}-root`, '-r', `${this.password}-user`, '-d', '*/2 * * * * *', ...(this.binary ? [] : extraArgs()), ...args],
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

module.exports = { Hub, hubBinary, skip, sleep, until, freePort };
