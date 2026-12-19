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

// Append to a list and add to a value (SpinalHub 4.5.0, docs/feature-merge-ops.md) with several programs at once, each
// in its own process (mergeWriter.js), against a real hub:
//
//   SPINALHUB_BIN=/path/to/spinalhub (4.5.0) npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
const { Hub, skip, skipBefore, sleep, freePort } = require('./realHub');

const realExit = process.exit;
describe('merge ops, with a real hub', { skip: skipBefore('4.5.0'), timeout: 240000 }, () => {
  let dir, hub;
  const run = (args) =>
    new Promise((resolve, reject) =>
      execFile(process.execPath, [path.join(__dirname, 'mergeWriter.js'), hub.port, hub.password, ...args], { timeout: 90000 },
        (error, out) => (error ? reject(error) : resolve(JSON.parse(out.trim().split('\n').pop()))))
    );
  let conn; // one connection: two in a process would both take the batches of the models
  const seed = async (name) => {
    if (!conn) conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    const root = new Model({ items: new Lst(), counter: new Val(0) });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, `/__users__/admin/${name}`, () => resolve(), reject));
    while (Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length || FileSystem._objects_to_send.size || FileSystem._sending_data) {
      await sleep(50);
    }
    await sleep(300);
    return { conn, root };
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-merge-ops-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    process.exit = () => undefined; // a connection closed for good does not end the tests
  });

  after(async () => {
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('six programs pushing to the same list at the same moment keep the six items, each ends with them', async () => {
    const { root } = await seed('appends');
    const start = Date.now() + 3000;
    const results = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => run(['/__users__/admin/appends', String(start), 'push', `item${i}`])));
    for (const r of results) assert.equal(r.items, 6, JSON.stringify(results));
    await sleep(1000);
    assert.deepEqual(root.items.get().slice().sort(), ['item0', 'item1', 'item2', 'item3', 'item4', 'item5']);
    // the same race with whole lists (merge_ops off) keeps fewer: shown, not checked
    const old = await seed('appends-whole');
    const start2 = Date.now() + 3000;
    await Promise.all([0, 1, 2, 3, 4, 5].map((i) => run(['/__users__/admin/appends-whole', String(start2), 'push', `item${i}`, '0', 'whole'])));
    await sleep(1000);
    console.log(`# whole lists at once kept ${old.root.items.length} of 6`);

  });

  it('several programs adding 1 at once lose nothing', async () => {
    const { root } = await seed('counter');
    const start = Date.now() + 3000;
    const results = await Promise.all([0, 1, 2, 3, 4].map(() => run(['/__users__/admin/counter', String(start), 'add', '1', '40'])));
    await sleep(1000);
    assert.equal(root.counter.get(), 200, JSON.stringify(results));
    for (const r of results) assert.equal(r.counter, 200, JSON.stringify(results));
  });
});
