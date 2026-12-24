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

// A throwaway spinalhub for the tests against a real hub, and another program
// writing to it with raw requests.

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const hubBinary = process.env.SPINALHUB_BIN;
const seedScript = path.join(__dirname, 'seedHub.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition, ms) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await sleep(50);
  }
  return true;
}

/** the last line a node script prints */
function runNode(script, args) {
  return new Promise((resolve, reject) =>
    execFile(process.execPath, [script, ...args.map(String)], { timeout: 60000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout.trim().split('\n').pop())
    )
  );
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

/** the last lines a hub wrote (its passwords are given on its command line, never printed by it) */
function tail(file, bytes = 600) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.slice(-bytes).trim().replace(/\s*\n\s*/g, ' | ');
  } catch (error) {
    return `no log (${error.code})`;
  }
}

/** distinct free ports, held together so that none is handed out twice */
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

/** a spinalhub on a free port and an empty database */
class ThrowawayHub {
  constructor(dir, port, binaryPort) {
    this.dir = dir;
    this.port = port;
    this.binaryPort = binaryPort;
    this.password = Math.random().toString(36).slice(2, 14);
    this.proc = null;
    this.disposed = false;
  }

  async start() {
    // a test that already failed may still be running : no hub after the cleanup
    if (this.disposed) throw new Error('the hub was disposed');
    fs.mkdirSync(path.join(this.dir, 'memory'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'html'), { recursive: true });
    const logPath = path.join(this.dir, 'hub.log');
    const log = fs.openSync(logPath, 'a');
    this.proc = spawn(
      hubBinary,
      ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db',
        '-p', String(this.port), '-q', String(this.binaryPort), '-t', '2', '-x', this.password,
        // hubs from 4.3.0 refuse a new database with a default password
        '-w', `${this.password}-root`, '-r', `${this.password}-user`,
        // a dump every 2s : the dump of a young database at shutdown loses data
        '-d', '*/2 * * * * *'],
      // its output kept: why it did not start is in the error (bug hunt 2026-12-19, round 8)
      { cwd: this.dir, stdio: ['ignore', log, log] }
    );
    fs.closeSync(log);
    const proc = this.proc;
    const startedAt = Date.now();
    while (!(await canConnect(this.port))) {
      if (proc.exitCode !== null || proc.signalCode !== null) {
        this.proc = null;
        throw new Error(`the hub exited at start (${proc.signalCode || proc.exitCode}): ${tail(logPath)}`);
      }
      if (Date.now() - startedAt > 20000) throw new Error('the hub did not start');
      await sleep(50);
    }
  }

  /** graceful stop, waits for the process to exit ; a hub that hangs is killed */
  async stop(signal = 'SIGTERM') {
    const proc = this.proc;
    if (!proc) return;
    this.proc = null;
    // a process that already exited emits no exit event anymore
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill(signal);
    const killer = setTimeout(() => proc.kill('SIGKILL'), 20000);
    await exited;
    clearTimeout(killer);
  }

  async dispose() {
    this.disposed = true;
    await this.stop('SIGKILL');
  }

  /**
   * A restarting hub drops some of the models created during its last
   * seconds, crashes (SIGFPE) when its database is almost empty, and can lose
   * the users of a young database : the tests start from models that already
   * went through a restart. Stores them, restarts the hub, and checks they all
   * came back, waiting longer before the restart if not. Resolves with their
   * server ids, the hub stopped.
   */
  async prepare(other) {
    let problem;
    for (const wait of [5000, 15000, 30000]) {
      fs.rmSync(this.dir, { recursive: true, force: true });
      try {
        await this.start();
        const ids = JSON.parse(await runNode(seedScript, [this.port, this.password]));
        await sleep(wait);
        await this.stop();
        await this.start();
        problem = await other.checkSeed(ids);
        if (!problem) {
          await this.stop();
          return ids;
        }
      } catch (error) {
        problem = String(error);
      }
      await this.stop('SIGKILL');
      console.log(`the test hub lost data through its first restart (${problem}), trying again`);
    }
    throw new Error(`the test hub does not keep its data through a restart: ${problem}`);
  }
}

/** another program : raw requests, each on a new socket */
class OtherProgram {
  constructor(hub) {
    this.hub = hub;
  }

  post(body) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: this.hub.port, method: 'POST', path: '/sceen/_', agent: false },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve(data));
        }
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  async send(commands) {
    const answer = await this.post(`U 168 ${this.hub.password} S 0 E `);
    const session = answer.match(/_session_num = '([^']+)'/)[1];
    return this.post(`s ${session} ${commands}E `);
  }

  /** what the hub lost among the models the tests start from, '' when nothing */
  async checkSeed(ids) {
    const all = [ids.root, ids.target, ids.race, ...ids.nodes];
    const answer = await this.send(all.map((id, i) => `l ${i} ${id} `).join(''));
    const attributes = (id) => {
      const match = answer.match(new RegExp(`FSo\\[${id}\\]\\.set_attr\\(\\{([^}]*)\\}\\);`));
      return match ? [...match[1].matchAll(/"(\w+)":/g)].map((m) => m[1]).join() : '';
    };
    const problems = [];
    const missing = (answer.match(/_c\.push\(\[\d+,0,true\]\)/g) || []).length;
    if (missing) problems.push(`${missing} models missing`);
    if (attributes(ids.root) !== 'name,value,items,ptr') problems.push('the root lost attributes');
    if (attributes(ids.target) !== 'label,counter') problems.push('the target lost attributes');
    const empty = ids.nodes.filter((id) => attributes(id) !== 'value').length;
    if (empty) problems.push(`${empty} nodes lost their value`);
    return problems.join(', ');
  }

  /** the server ids of the items the hub has in a list */
  async items(list) {
    const answer = await this.send(`l 0 ${list} `);
    const start = answer.indexOf(`var tmp = FSo[${list}];`);
    if (start < 0) return [];
    const end = answer.indexOf('tmp.trim(', start);
    const part = answer.slice(start, end < 0 ? undefined : end);
    return [...part.matchAll(/tmp\.set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
  }

  /** the attributes the hub has for a model : name -> server id */
  async attributes(id) {
    const answer = await this.send(`l 0 ${id} `);
    const match = answer.match(new RegExp(`FSo\\[${id}\\]\\.set_attr\\(\\{([^}]*)\\}\\);`));
    const attributes = new Map();
    if (match) for (const [, name, sid] of match[1].matchAll(/"(\w+)":FSo\[(\d+)\]/g)) attributes.set(name, Number(sid));
    return attributes;
  }

  /** the values the hub has for these Val / Str */
  async read(ids) {
    const answer = await this.send(ids.map((id, i) => `l ${i} ${id} `).join(''));
    const values = new Map();
    for (const [, id, value] of answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)) {
      values.set(Number(id), value.replace(/^dUriC\('(.*)'\)$/, '$1'));
    }
    return values;
  }
}

const skip = hubBinary && fs.existsSync(hubBinary) ? false : 'set SPINALHUB_BIN to a spinalhub binary to run these tests';

/**
 * A TCP proxy in front of the hub, to cut a program from it : paused, it
 * closes the connections and refuses the new ones
 */
class PausableProxy {
  constructor(target) {
    this.target = target;
    this.paused = false;
    this.sockets = new Set();
  }

  async start() {
    [this.port] = await freePorts(1);
    this.server = net.createServer((client) => {
      if (this.paused) return client.destroy();
      const upstream = net.connect(this.target, '127.0.0.1');
      const end = () => {
        client.destroy();
        upstream.destroy();
        this.sockets.delete(client);
        this.sockets.delete(upstream);
      };
      for (const socket of [client, upstream]) {
        this.sockets.add(socket);
        socket.on('error', end);
        socket.on('close', end);
      }
      client.pipe(upstream);
      upstream.pipe(client);
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  pause() {
    this.paused = true;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }

  resume() {
    this.paused = false;
  }

  close() {
    this.pause();
    return new Promise((resolve) => this.server.close(resolve));
  }
}

module.exports = { PausableProxy,  ThrowawayHub, OtherProgram, hubBinary, skip, sleep, until, freePorts };
