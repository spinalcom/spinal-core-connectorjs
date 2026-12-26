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

// A program given the hubs of a pair finds the one that writes and keeps its work through a switch (SpinalHub 4.8.0,
// docs/feature-replication.md): a planned switch, a step-down, a kill -9 of the writer. The program is this process;
// what the hubs have is read by another one, with raw requests.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val, Str } = require('..');
const { HubPair, skip } = require('./hubPair');
const { sleep, until } = require('./realHub');

/** connects, and keeps what the requests of the connection carried: [address, body as text, headers] */
function connect(addresses, ...more) {
  const conn = spinalCore.connect(addresses, ...more);
  conn.requests = [];
  conn._axiosInst.interceptors.request.use((config) => {
    const data = typeof config.data === 'string' ? config.data : config.data ? Buffer.from(config.data).toString('latin1') : '';
    conn.requests.push({ at: Date.now(), url: config.url, method: config.method, data });
    return config;
  });
  return conn;
}
const store = (conn, model, name) =>
  new Promise((resolve, reject) => spinalCore.store(conn, model, name, resolve, () => reject(new Error('not stored'))));
/** the numbers of a list that are missing or twice, in place of the whole lists */
function sameNumbers(list, want, what) {
  const count = new Map();
  for (const n of list) count.set(n, (count.get(n) || 0) + 1);
  const missing = want.filter((n) => !count.has(n));
  const twice = [...count].filter(([, c]) => c > 1).map(([n]) => n);
  assert.deepEqual({ missing, twice, length: list.length }, { missing: [], twice: [], length: want.length }, what);
  assert.ok(list.every((n, i) => n === want[i]), `${what}: another order: ${list.join(' ')}`);
}
const saved = (model) => until(() => model._server_id > 0 && model._server_id % 4 === 0, 20000);
const idle = (conn) => until(() => !FileSystem.hasPendingChanges() && conn.getConnectionStatus().state === 'connected', 60000);

for (const count of [3, 2]) {
  describe(`a program given ${count} hubs`, { skip, timeout: 600000 }, () => {
    let dir;
    let pair;
    let conn;
    let root;
    const realExit = process.exit;
    const exits = [];

    before(async () => {
      process.exit = (code) => void exits.push(code);
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-switch-'));
      pair = new HubPair(path.join(dir, 'pair'), count);
      await pair.start();
      const writer = await pair.writer();
      // a follower first
      const others = pair.hubs.filter((hub) => hub !== writer);
      conn = connect([...others.map((hub) => pair.address(hub)), `http://127.0.0.1:${writer.port}`]);
      root = new Model({ value: 0, sum: 0, text: 'a', list: new Lst() });
      root.sum._merge_adds = true;
      await store(conn, root, '/switch-root');
      assert.ok(await saved(root), 'the root is not on the hub');
      assert.ok(await idle(conn));
    });
    after(async () => {
      if (conn) conn.close();
      if (pair) await pair.stop();
      process.exit = realExit;
      if (dir && !process.env.KEEP_DIR) fs.rmSync(dir, { recursive: true, force: true });
      else console.log(`# kept ${dir}`);
      assert.deepEqual(exits, [], 'the connection gave up');
    });

    /** the values of the root on the hub that writes, and the items of its list (their values) */
    async function onHub() {
      const ids = [root.value, root.sum, root.text].map((m) => m._server_id);
      const values = await pair.read(ids);
      const items = await pair.items(root.list._server_id);
      const read = await pair.read(items);
      return { value: Number(values.get(ids[0])), sum: Number(values.get(ids[1])), text: values.get(ids[2]), list: items.map((id) => Number(read.get(id))) };
    }
    const here = () => ({ value: root.value.get(), sum: root.sum.get(), text: root.text.get(), list: Array.from(root.list, (m) => m.get()) });
    async function same(what) {
      assert.ok(await idle(conn), `${what}: ${JSON.stringify(conn.getConnectionStatus())}`);
      await sleep(300);
      let hubs;
      for (const start = Date.now(); Date.now() - start < 8000; await sleep(200)) {
        hubs = await onHub();
        if (JSON.stringify(hubs) === JSON.stringify(here())) return hubs;
      }
      const mine = here();
    sameNumbers(hubs.list, mine.list, `${what}: the list of the hub against the one of the program`);
    assert.deepEqual(mine, hubs, `${what}: the program and the hub differ`);
      return hubs;
    }

    it('finds the hub that writes, and tells which', async () => {
      const writer = await pair.writer();
      const status = conn.getConnectionStatus();
      assert.equal(status.hub, writer.url);
      assert.equal(status.hubs.length, count);
      assert.ok(status.term > 0);
      assert.equal(status.switches, 0);
      // the credentials went to the hub that writes only
      const withPassword = conn.requests.filter((r) => /^U /.test(r.data));
      assert.deepEqual(withPassword.map((r) => new URL(r.url).port), [String(writer.port)]);
    });

    it('goes on through a planned switch, its session kept, nothing lost nor made twice', async () => {
      const from = conn.requests.length;
      const before = conn.getConnectionStatus();
      const listBefore = root.list.length;
      let stop = false;
      let n = 0;
      const work = (async () => {
        while (!stop) {
          n++;
          root.value.set(n);
          root.sum.add(1);
          root.list.push(new Val(n));
          await sleep(20);
        }
      })();
      await sleep(1000);
      const writer = await pair.switch();
      assert.ok(await until(() => conn.getConnectionStatus().switches > before.switches, 20000), 'no switch seen');
      await sleep(1500);
      stop = true;
      await work;
      const hubs = await same('after the switch');
      assert.equal(hubs.value, n);
      assert.equal(hubs.sum, n);
      sameNumbers(hubs.list.slice(listBefore), Array.from({ length: n }, (_, i) => i + 1), 'the list');
      assert.equal(conn.getConnectionStatus().hub, writer.url);
      assert.equal(conn.requests.slice(from).filter((r) => /^U /.test(r.data)).length, 0, 'the password was sent again');
      assert.equal(conn.getConnectionStatus().sessionsOpened, before.sessionsOpened + 1);
    });

    if (count === 3) {
      it('goes on through a step-down of the writer', async () => {
        const n = root.value.get();
        const { switches } = conn.getConnectionStatus();
        root.value.set(n + 1);
        await pair.stepDown();
        root.value.set(n + 2);
        root.list.push(new Val(-1));
        // (the hub that stepped down may be elected again)
        await until(() => conn.getConnectionStatus().switches > switches, 10000);
        const hubs = await same('after the step-down');
        assert.equal(hubs.value, n + 2);
      });

      it('makes again what the hub killed had answered and lost: values, sums, items, models', async () => {
        root.list.clear();
        await idle(conn);
        await sleep(1500);
        const sum = root.sum.get();
        let n = 0;
        let created = 0;
        let lost = 0;
        for (let turn = 0; turn < 4; turn++) {
          const add = async (count) => {
            for (let i = 0; i < count; i++) {
              n++;
              root.value.set(1000 + n);
              root.sum.add(1);
              root.text.set(`t${n}`);
              root.list.push(new Val(n));
              await sleep(40);
            }
          };
          await add(30 + turn * 3);
          await idle(conn);
          // answered, and most of the last second is not in the database of the others
          const { from } = await pair.killWriter();
          await add(20);
          const hubs = await same(`turn ${turn}`);
          assert.equal(hubs.sum, sum + n, `turn ${turn}: a sum added twice or lost`);
          sameNumbers(hubs.list, Array.from({ length: n }, (_, i) => i + 1), `turn ${turn}: the list`);
          assert.equal(hubs.text, `t${n}`);
          const { lastSwitch } = conn.getConnectionStatus();
          assert.equal(lastSwitch.unknown, 0, JSON.stringify(lastSwitch));
          created += lastSwitch.created;
          lost += lastSwitch.lost;
          from.start();
          await pair.inStep();
        }
        console.log(`# ${lost} requests lost by the hubs killed, ${created} models created again`);
      });
    }
  });
}
