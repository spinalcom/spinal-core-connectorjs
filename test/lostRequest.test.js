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


// One connection that stays open; the network loses a request of it, another program changes the same models meanwhile:
// the request is sent again as it was, not as whole lists and values. Runs the built dist.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst } = require('..');
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');
const { faultProxy } = require('./faultProxy');

describe('a request lost by the network', { skip: skip || skipBefore('4.5.0'), timeout: 120000 }, () => {
  let dir, hub, proxy, conn, root;
  let nth = 0;
  const rest = () => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 30000);
  /** what the hub has: { sum, list }, read by another program */
  async function read() {
    const { sum, list } = root;
    const answer = await hub.change(`l 0 ${sum._server_id} l 1 ${list._server_id} `);
    const start = answer.indexOf(`var tmp = FSo[${list._server_id}];`);
    const ids = [...answer.slice(start, answer.indexOf('tmp.trim(', start)).matchAll(/set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
    const items = await hub.change(ids.map((id, i) => `l ${i} ${id} `).join(''));
    const values = new Map([...(answer + items).matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return { sum: values.get(sum._server_id), list: ids.map((id) => values.get(id)) };
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-lost-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    proxy = await faultProxy(hub);
  });
  after(async () => {
    if (proxy) await proxy.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    proxy.rule = () => undefined;
    conn = proxy.name(spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${proxy.port}/`), 'a');
    root = new Model({ sum: 0, list: new Lst([1, 2]) });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, `/lost-${++nth}`, resolve, reject));
    assert.ok(await rest());
    // (the first change of a list made in this session, before)
    root.list.push(3);
    assert.ok(await rest());
  });
  afterEach(() => conn.close());

  for (const [what, does, numbered] of [
    ['the hub did not get it', 'reset', true],
    ['the hub ran it', 'cut', true],
    ['the hub did not get it, and does not number the requests', 'reset', false],
    ['the hub ran it, and does not number the requests', 'cut', false],
  ]) {
    it(`${what}: what another program pushed and took out meanwhile stays`, async () => {
      if (!numbered) {
        const has = conn._hub_has;
        conn._hub_has = function (feature) {
          return feature !== 'request-ids' && has.call(this, feature);
        };
      }
      const [first] = root.list;
      let lost = 0;
      let other;
      proxy.rule = ({ method, text }) => {
        if (method !== 'POST' || !/[^\s]/.test(text) || lost > 1) return undefined;
        // (its changes, then the first time they are sent again)
        lost++;
        if (lost === 1) return does;
        other = hub.change(`N 1 Val C 1 50 A ${root.list._server_id} 1 X ${root.list._server_id} ${first._server_id} `);
        return 'reset';
      };
      if (numbered) root.list.push(4);
      else root.list.remove_ref(root.list[1]);
      root.sum.add(1);
      assert.ok(await until(() => lost > 1, 10000));
      await other;
      assert.ok(await rest());
      await sleep(500);
      assert.ok(await rest());
      const has = await read();
      assert.deepEqual(has.list.slice().sort((a, b) => a - b), numbered ? [2, 3, 4, 50] : [3, 50]);
      assert.equal(has.sum, 1);
      assert.deepEqual(root.list.get(), has.list, 'the program has the list of the hub');
    });
  }
});
