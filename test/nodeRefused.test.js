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

// A proxy refuses (403) the requests that change the children of a graph node: for some seconds, nothing is lost; for ever
// while other changes pass, the change is given up after 10 tries, 30 s apart, said once, and what else the program changes
// is saved; for ever and nothing else passes, it waits. Runs the built dist, a hub 4.7.0 or later.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model } = require('..');
const { GraphNode } = require('../graph');
const { Hub, skipBefore, sleep, until, freePort } = require('./realHub');
const { faultProxy } = require('./faultProxy');

describe('a proxy refuses a change of a graph node', { skip: skipBefore('4.7.0'), timeout: 180000 }, () => {
  let dir, hub, proxy, conn, root, side;
  const store = (model, name) => new Promise((resolve, reject) => spinalCore.store(conn, model, name, resolve, reject));
  const saved = async () => /\.set\(([^;]*)\);/.exec(await hub.change(`l 0 ${side.v._server_id} `))?.[1];
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-nodes-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    proxy = await faultProxy(hub);
    conn = proxy.name(spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${proxy.port}/`), 'a');
    root = new GraphNode({ id: 'root', name: 'root' });
    await store(root, '/graph');
    await store((side = new Model({ v: 0 })), '/side');
    assert.ok(await until(() => !FileSystem.hasPendingChanges(), 10000));
  });
  after(async () => {
    if (conn) conn.close();
    if (proxy) await proxy.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('for 5 s: nothing is lost', async () => {
    const until5 = Date.now() + 5000;
    proxy.rule = ({ method, text }) => (method === 'POST' && text.includes('hasFIRST') && Date.now() < until5 ? { status: 403 } : undefined);
    await root.addChildren('hasFIRST', [new GraphNode({ id: 'one', name: 'one' })]);
    side.v.set(1);
    assert.ok(await until(() => !FileSystem.hasPendingChanges(), 10000));
    assert.equal(await saved(), '1');
  });

  for (const others of [true, false]) {
    it(`for ever, ${others ? 'the others pass: given up after 10 tries, said once, the other changes are saved' : 'nothing else is changed: it waits, and is made once it passes'}`, async () => {
      const from = proxy.posts.length;
      const relation = others ? 'hasPOISON' : 'hasPOISONtoo';
      const lost = [];
      const { error } = console;
      const { now } = Date;
      let ahead = 0;
      let code;
      console.error = (...text) => (/LOST/.test(text[0]) ? lost.push(text[0]) : 0, error(...text));
      try {
        Date.now = () => now() + ahead;
        proxy.rule = ({ method, text }) => (method === 'POST' && text.includes(relation) ? { status: 403 } : undefined);
        const told = root.addChildren(relation, [new GraphNode({ id: relation, name: 'two' })]).then(() => 'made', (reason) => reason.code).then((how) => (code = how));
        let v = 10;
        // (every 30 s: the clock goes on by itself)
        for (let i = 0; i < 20 && code === undefined; i++) {
          if (others) side.v.set(++v);
          await sleep(300);
          await until(() => !conn._hub.sending, 1000);
          ahead += 31000;
          FileSystem._send_data_to_hub_debounced.flush();
          await sleep(150);
        }
        const tries = proxy.posts.slice(from).filter(({ text }) => text.includes(relation)).length;
        if (!others) {
          assert.equal(code, undefined);
          assert.deepEqual(lost, []);
          proxy.rule = () => undefined;
          ahead += 31000;
          FileSystem._send_data_to_hub_debounced.flush();
          assert.equal(await Promise.race([told, sleep(20000).then(() => 'still waits')]), 'made');
          assert.equal((await root.loadChildren(relation)).total, 1);
          return;
        }
        assert.equal(code, 'dropped');
        assert.ok(tries >= 10 && tries <= 14, `${tries} tries`);
        assert.ok(await until(() => !FileSystem.hasPendingChanges(), 10000));
        assert.equal(await saved(), String(v));
        assert.equal(lost.length, 1, lost.join('\n'));
        // (and the next change of that node goes)
        await root.addChildren('hasFIRST', [new GraphNode({ id: 'three', name: 'three' })]);
      } finally {
        Date.now = now;
        console.error = error;
      }
    });
  }
});
