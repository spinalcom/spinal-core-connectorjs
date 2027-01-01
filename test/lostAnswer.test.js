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

// The link to the hub is lost before the hub stops: what it ran last, this program never knew it. Once it is back, the program
// compares its lists and its models with the ones of the hub, where what it had created is under ids it never got.
// Each case has its own list (or model), all of them changed in the same requests, around one restart.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
const { Hub, skip, skipBefore, sleep, until, freePort } = require('./realHub');

// not right yet: with these hubs (list-delta) an item whose request ran without its answer is there twice
const twice = !skip && !skipBefore('4.6.15');

// the ids of a hub before 4.2.19 (addresses) do not tell what it made since it restarted
const addresses = !skip && !!skipBefore('4.2.19');

const node = (id) => new Model({ id, name: `n${id}`, kids: new Lst() });
const plain = (id, name = `n${id}`, kids = []) => ({ id, name, kids });
// another program: in the hub that stops (late), in the one that starts, before this program is back (early)
const late = (value) => ({ late: value });
const early = (value) => ({ early: value });

// what the case starts with, a change the hub runs or not, one made while nothing is answered, another program, what is wanted
const RAN = {
  'an item pushed': [() => [node(1), node(2)], (l) => l.push(node(9)), null, {}, [plain(1), plain(2), plain(9)]],
  'an item put first': [() => [node(1), node(2)], (l) => l.insert(0, [node(9)]), null, {}, [plain(9), plain(1), plain(2)]],
  'an item pushed, then taken out': [() => [node(1), node(2)], (l) => l.push(node(9)), (l) => l.pop(), {}, [plain(1), plain(2)]],
  'an item pushed, then changed': [() => [node(1)], (l) => l.push(node(9)), (l) => l[1].name.set('new'), {}, [plain(1), plain(9, 'new')]],
  'an item pushed, then one in it': [() => [node(1)], (l) => l.push(node(9)), (l) => l[1].kids.push(new Val(77)), {}, [plain(1), plain(9, 'n9', [77])]],
  'an item pushed, another one by another program once back': [() => [1, 2], (l) => l.push(new Val(9)), null, early(50), [1, 2, 9, 50]],
  'an item pushed, an equal one by another program just after': [() => [1, 2], (l) => l.push(new Val(0)), null, late(0), [0, 0, 1, 2]],
  'an item pushed, an equal one by another program once back': [() => [1, 2], (l) => l.push(new Val(0)), null, early(0), [0, 0, 1, 2]],
  'an attribute added': [{ z: 1 }, (m) => m.add_attr('k', 5), null, {}, { z: 1, k: 5 }],
  'an attribute added, then set': [{ z: 1 }, (m) => m.add_attr('k', 5), (m) => m.k.set(6), {}, { z: 1, k: 6 }],
  'an attribute added, then taken out': [{ z: 1 }, (m) => m.add_attr('k', 5), (m) => m.rem_attr('k'), {}, { z: 1 }],
  'an attribute taken out, then added': [{ z: 1, k: 4 }, (m) => m.rem_attr('k'), (m) => m.add_attr('k', 5), {}, { z: 1, k: 5 }],
  'an attribute added, replaced by another program once back': [{ z: 1 }, (m) => m.add_attr('k', 5), null, early(7), { z: 1, k: 7 }],
};
const LOST = {
  'an item pushed': [() => [node(1), node(2)], (l) => l.push(node(9)), null, {}, [plain(1), plain(2), plain(9)]],
  'an item pushed, an equal one by another program once back': [() => [1, 2], (l) => l.push(new Val(0)), null, early(0), [0, 0, 1, 2]],
  'an item pushed, an equal text by another program once back': [() => ['a'], (l) => l.push('b'), null, early('b'), ['a', 'b', 'b']],
  'an attribute added, then set': [{ z: 1 }, (m) => m.add_attr('k', 5), (m) => m.k.set(6), {}, { z: 1, k: 6 }],
  'an attribute added, the same one by another program once back': [{ z: 1 }, (m) => m.add_attr('k', 5), null, early(7), { z: 1, k: 7 }],
};

for (const [title, cases, ran] of [
  ['the hub ran the request, its answer was lost', RAN, true],
  ['the hub did not run the request', LOST, false],
]) {
  describe(`${title}, then it restarts`, { skip, timeout: 120000 }, () => {
    let dir, hub, conn, root, cut, there;
    const names = Object.keys(cases);
    const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
    const idle = () => until(() => !FileSystem.hasPendingChanges() && conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0, 30000);
    const answerOn = async (model) => hub.change(`l 0 ${model._server_id} `);
    /** another program pushes a value in a list, or writes the attribute k of a model */
    const other = async (model, value) => {
      const made = `N 1 ${typeof value === 'string' ? 'Str' : 'Val'} C 1 ${value} `;
      if (!(model instanceof Lst)) return hub.change(`${made}C ${model._server_id} z:${model.z._server_id},k:1 `);
      // (a hub before 4.5.0 takes a whole list only)
      if (conn._hub_has('list-ops')) return hub.change(`${made}A ${model._server_id} 1 `);
      const ids = [...(await answerOn(model)).matchAll(/set_or_push\((\d+),FSo\[(\d+)\]\)/g)].map((m) => m[2]);
      return hub.change(`${made}C ${model._server_id} ${ids.concat(1).join(',')} `);
    };

    before(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-lost-'));
      hub = new Hub(dir, await freePort(), await freePort());
      await hub.start();
      conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
      const lost = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      conn._axiosInst.interceptors.request.use((config) => (cut && !ran ? Promise.reject(lost()) : config));
      conn._axiosInst.interceptors.response.use((response) => (cut ? Promise.reject(lost()) : response));
      root = new Model({ v: 0 });
      names.forEach((name, i) => root.add_attr(`c${i}`, typeof cases[name][0] === 'function' ? new Lst(cases[name][0]()) : new Model(cases[name][0])));
      await new Promise((resolve, reject) => spinalCore.store(conn, root, '/lost', resolve, reject));
      assert.ok(await idle());
      await sleep(3000);
      cut = true;
      names.forEach((name, i) => cases[name][1](root[`c${i}`]));
      flush();
      await sleep(2500);
      names.forEach((name, i) => cases[name][2]?.(root[`c${i}`]));
      await sleep(200);
      for (const [i, name] of names.entries()) if (cases[name][3].late !== undefined) await other(root[`c${i}`], cases[name][3].late);
      await hub.stop();
      const { sessionsOpened } = conn.getConnectionStatus();
      await hub.start();
      for (const [i, name] of names.entries()) if (cases[name][3].early !== undefined) await other(root[`c${i}`], cases[name][3].early);
      cut = false;
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      // read by a program of its own
      const url = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
      const read = spawnSync(process.execPath, ['-e', `const { spinalCore } = require(${JSON.stringify(path.join(__dirname, '..'))});
        console.log = console.warn = () => undefined;
        spinalCore.load(spinalCore.connect(${JSON.stringify(url)}), '/lost', (m) => setTimeout(() => process.stdout.write(JSON.stringify(m.get()), () => process.exit(0)), 300));`],
        { encoding: 'utf8', timeout: 20000 });
      there = JSON.parse(read.stdout);
    });
    after(async () => {
      if (conn) conn.close();
      if (hub) await hub.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    names.forEach((name, i) => {
      const [, , , by, wanted] = cases[name];
      // (the place of an item beside the ones of another program is not looked at)
      const sorted = (got) => (Array.isArray(got) && Object.keys(by).length > 0 ? got.slice().sort() : got);
      it(name, { todo: ran && twice && name.startsWith('an item') ? 'the item is there twice' : !ran && addresses && name.includes('equal') ? 'one of the two is left' : false }, () => {
        assert.deepEqual(sorted(there[`c${i}`]), sorted(wanted), 'the hub');
        assert.deepEqual(sorted(root[`c${i}`].get()), sorted(wanted), 'the program');
      });
    });
  });
}
