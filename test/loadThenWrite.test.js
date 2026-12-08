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

// A load answered through the long poll (SpinalHub 4.4.0 and after, load_channel), then a write: the change made
// after the load leaves at once, as after the answer of a request, not 250 ms later.
//
//   SPINALHUB_BIN=/path/to/spinalhub (4.4.0 or after) npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem } = require('..');
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
const { Hub, skip, sleep, until, freePort } = require('./realHub');

const COUNT = 6;
const realExit = process.exit;
const runNode = (script, args) =>
  new Promise((resolve, reject) =>
    execFile(process.execPath, [script, ...args.map(String)], { timeout: 60000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout.trim().split('\n').pop())
    )
  );
const sent = () =>
  FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data &&
  FileSystem._insts && Object.values(FileSystem._insts).every((inst) => inst._data_to_send.length === 0);

describe('load through the long poll, then write', { skip, timeout: 120000 }, () => {
  let dir, hub, conn;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-loadwrite-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    assert.equal(await runNode(path.join(__dirname, 'seedLoads.js'), [hub.port, hub.password, COUNT]), 'stored');
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
  });

  after(async () => {
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sends the change made after the load at once', async (t) => {
    const plan = FileSystem._plan_send_after_push;
    let planned = 0;
    FileSystem._plan_send_after_push = () => (planned++, plan());
    const delays = [];
    try {
      for (let i = 0; i < COUNT; i++) {
        const model = await spinalCore.load(conn, `/__users__/admin/lw${i}`);
        assert.equal(model.name.get(), `lw${i}`);
        // the hubs before 4.4.0 answer the loads in the POST answer, which sends the changes at once already
        if (!conn._hub_loads_in_channel()) return t.skip('hub before 4.4.0');
        const start = Date.now();
        model.value.set(100 + i);
        // written in a request: no longer waiting
        while (!sent() && Date.now() - start < 5000) await sleep(2);
        delays.push(Date.now() - start);
      }
    } finally {
      FileSystem._plan_send_after_push = plan;
    }
    delays.sort((a, b) => a - b);
    assert.ok(planned >= COUNT, `the load answers came through the long poll (${planned})`);
    assert.ok(delays[COUNT >> 1] < 150, `median delay ${delays[COUNT >> 1]} ms (${delays.join(', ')})`);

    // the hub has them
    const values = await runNode(path.join(__dirname, 'readLoads.js'), [hub.port, hub.password, COUNT]);
    assert.deepEqual(JSON.parse(values), Array.from({ length: COUNT }, (_, i) => 100 + i));
  });
});
