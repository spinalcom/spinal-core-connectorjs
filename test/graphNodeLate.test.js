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

// A request that makes nodes of a graph runs on the hub and its answer is lost, then the hub says request_late or no longer
// knows the session. Made a second time, the hub refused the nodes: the promise was rejected, and the program went on with
// nodes that are not the ones of the graph. Its next changes answered "made" and nobody saw them. Runs the built dist.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { spinalCore, FileSystem, Model } = require('..');
const { GraphNode } = require('../graph');
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');
const { faultProxy } = require('./faultProxy');

const LATE = { status: 500, headers: { 'x-spinal-error': 'request_late', 'content-type': 'text/plain' }, body: "An error occurred: 'internal error'\n" };
const node = (id) => new GraphNode({ id, name: id });

describe('the nodes a request made are the ones of the program, its answer lost', { skip: skip || skipBefore('4.7.0'), timeout: 300000 }, () => {
  let dir, hub, proxy, conn, top, other;
  let made = 0;
  const rest = () => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 30000);

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-node-late-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    proxy = await faultProxy(hub);
  });
  after(async () => {
    if (proxy) await proxy.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => (proxy.rule = () => undefined));
  afterEach(() => conn && conn.close());

  async function open(given) {
    const url = `http://168:${hub.password}@127.0.0.1:${proxy.port}/`;
    if (!given) conn = spinalCore.connect(url);
    else conn = spinalCore.connectWithSessionId(url, (await hub.post(`U 168 ${hub.password} S 0 E `)).match(/_session_num = '([^']+)'/)[1]);
    [top, other] = [node(`top${++made}`), node(`other${made}`)];
    for (const [one, name] of [[top, 'top'], [other, 'other']]) await new Promise((resolve, reject) => spinalCore.store(conn, one, `/${name}${made}`, resolve, reject));
    assert.ok(await rest());
    await sleep(600);
  }

  for (const how of ['late', 'late, no credentials', 'session lost']) {
    for (const what of ['a new node', 'new nodes in a new one, in a context', 'a node that exists']) {
      it(`${how}, ${what}: made once, and the next changes of it are seen`, async () => {
        await open(how === 'late, no credentials');
        let number, old;
        proxy.rule = (one) => {
          if (old !== undefined && one.text.includes(old)) return { status: 401 };
          if (one.method !== 'POST' || !one.number || (number !== undefined && one.number !== number)) return undefined;
          if (number !== undefined) return how === 'session lost' ? undefined : LATE;
          number = one.number;
          if (how === 'session lost') setTimeout(() => (old = String(conn._session_num)));
          return 'cut';
        };
        const child = what === 'a node that exists' ? other : node(`child${made}`);
        const all = [top.addChildren('has', [child])];
        if (what.startsWith('new nodes')) all.push(child.addChildren('has', [node(`k${made}`)]), child.addContexts([other]));
        await Promise.all(all);
        assert.ok(await rest());
        proxy.rule = () => undefined;
        await child.addChildren('has', [node(`next${made}`)]);
        child.info.name.set('renamed');
        assert.ok(await rest());
        await sleep(600);
        // what the hub has: the node of the graph is the one of the program
        const id = child._server_id;
        assert.equal(id % 4, 0);
        const answer = await hub.change(`l 1 ${child.info.name._server_id} `);
        assert.match(answer, /renamed/);
        const kids = await top.loadChildren('has');
        assert.deepEqual(kids.nodes.map((one) => one._server_id), [id]);
        conn.close();

        const script = `const { spinalCore } = require('.'); require('./graph');
          const c = spinalCore.connect(process.env.HUB);
          spinalCore.load(c, '/top${made}', async (top) => {
            const [child, ...more] = (await top.loadChildren('has')).nodes;
            process.stdout.write('@@' + JSON.stringify({ more: more.length, name: child.info.name.get(), kids: (await child.loadChildren('has')).nodes.map((one) => one.info.id.get()) }));
            process.exit(0);
          });`;
        const { stdout } = spawnSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, HUB: `http://168:${hub.password}@127.0.0.1:${hub.port}/` }, encoding: 'utf8', timeout: 20000 });

        assert.deepEqual(JSON.parse(stdout.split('@@')[1]), { more: 0, name: 'renamed', kids: what.startsWith('new nodes') ? [`k${made}`, `next${made}`] : [`next${made}`] });
      });
    }
  }

  // another program has a node with the same static id, in another relation: taken for the one of here, its name was written over
  for (const how of ['credentials', 'no credentials']) {
    for (const ran of [true, false]) {
      it(`request_late, ${ran ? 'it had run' : 'it had not run'}, ${how}: the node of another program with the same static id stays its own`, async () => {
        await open(how === 'no credentials');
        const program = (code) => {
          const script = `const { spinalCore } = require('.'); const { GraphNode } = require('./graph');
            spinalCore.load(spinalCore.connect(process.env.HUB), '/other${made}', async (other) => { ${code} });`;
          const { stdout } = spawnSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, HUB: `http://168:${hub.password}@127.0.0.1:${hub.port}/` }, encoding: 'utf8', timeout: 20000 });
          return JSON.parse(stdout.split('@@')[1]);
        };
        const theirs = program(`const n = new GraphNode({ id: 'twin${made}', name: 'theirs' }); await other.addChildren('has', [n]);
          setTimeout(() => { process.stdout.write('@@' + n._server_id); process.exit(0); }, 700);`);
        let number;
        proxy.rule = (one) => {
          if (one.method !== 'POST' || !one.number || (number !== undefined && one.number !== number)) return undefined;
          const first = number === undefined;
          number = one.number;
          return first && ran ? 'cut' : LATE;
        };
        const mine = new GraphNode({ id: `twin${made}`, name: 'mine' });
        await top.addChildren('has', [mine]);
        assert.ok(await rest());
        proxy.rule = () => undefined;
        mine.info.name.set('renamed');
        await mine.addChildren('has', [node(`next${made}`)]);
        assert.ok(await rest());
        await sleep(600);
        assert.notEqual(mine._server_id, theirs);
        assert.match(await hub.change(`l 1 ${mine.info.name._server_id} `), /renamed/);
        assert.deepEqual((await top.loadChildren('has')).nodes.map((one) => one._server_id), [mine._server_id]);
        const seen = program(`const [n, ...more] = (await other.loadChildren('has')).nodes;
          process.stdout.write('@@' + JSON.stringify([n._server_id, n.info.name.get(), more.length, (await n.loadChildren('has')).total])); process.exit(0);`);
        assert.deepEqual(seen, [theirs, 'theirs', 0, 0]);
      });
    }
  }
});
