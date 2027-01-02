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

// The hub answers 500 with X-Spinal-Error: request_late to a numbered request when it ran a later one of the session: it
// does not run it, and what it had to say of it is gone. A program that still waits for that request opens a new session
// and reads everything again: what ran is not made twice, what did not run is made. Runs the built dist.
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

// (the answer of the hub, on any hub: the late copy itself is for the tests of the hub)
const LATE = { status: 500, headers: { 'x-spinal-error': 'request_late', 'content-type': 'text/plain' }, body: "An error occurred: 'internal error'\n" };

describe('the hub says that a request came too late', { skip: skip || skipBefore('4.2.14'), timeout: 300000 }, () => {
  let dir, hub, proxy, root, name, opened;
  let made = 0;
  const url = () => `http://168:${hub.password}@127.0.0.1:${proxy.port}/`;
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const connect = (who) => {
    const conn = proxy.name(spinalCore.connect(url()), who);
    opened.push(conn);
    return conn;
  };
  const connectGiven = async (who) => {
    const sid = (await hub.post(`U 168 ${hub.password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    const conn = proxy.name(spinalCore.connectWithSessionId(url(), sid), who);
    opened.push(conn);
    return conn;
  };
  const load = (conn) => new Promise((resolve, reject) => spinalCore.load(conn, name, resolve, () => reject(new Error('not loaded'))));
  const rest = (ms = 30000) => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, ms);
  /** what another program reads, and what this one has, both at rest */
  async function same() {
    assert.ok(await rest(), 'every change is sent');
    await sleep(800);
    assert.ok(await rest());
    const models = [root.sum, root.v, root.w, root.list];
    const answer = await hub.change(models.map((model, i) => `l ${i} ${model._server_id} `).join(''));
    const values = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const start = answer.indexOf(`var tmp = FSo[${root.list._server_id}];`);
    const items = [...answer.slice(start, answer.indexOf('tmp.trim(', start)).matchAll(/set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
    const inner = await hub.change(items.map((id, i) => `l ${i} ${id} `).join(''));
    const of = new Map([...inner.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const has = { sum: values.get(root.sum._server_id), v: values.get(root.v._server_id), w: values.get(root.w._server_id), list: items.map((id) => of.get(id)) };
    assert.deepEqual({ sum: root.sum.get(), v: root.v.get(), w: root.w.get(), list: root.list.get() }, has, 'the program has what the hub has');
    return has;
  }
  /** the first request with changes of a: it runs and its answer is lost, or it does not come; then it is late */
  const late = (ran, then) => {
    let number;
    const seen = { late: 0 };
    proxy.rule = ({ method, who, number: n }) => {
      if (method !== 'POST' || who !== 'a' || !n || (number !== undefined && n !== number)) return undefined;
      if (number === undefined) {
        number = n;
        if (ran) return 'cut';
        then?.();
        seen.late++;
        return LATE;
      }
      if (seen.late === 0) then?.();
      seen.late++;
      return LATE;
    };
    return seen;
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-late-'));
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
    name = `/late-${++made}`;
    opened = [];
    proxy.rule = () => undefined;
    const first = connect('a');
    root = new Model({ sum: 0, v: 0, w: 0, list: new Lst([1, 2, 3]) });
    await new Promise((resolve, reject) => spinalCore.store(first, root, name, resolve, reject));
    assert.ok(await rest());
  });
  afterEach(() => {
    for (const conn of opened) conn.close();
  });

  for (const ran of [true, false]) {
    const title = ran ? 'it ran, its answer was lost' : 'it never ran';
    it(`${title}: a new session, its changes are there once`, async () => {
      const [a] = opened;
      const seen = late(ran);
      root.sum.add(5);
      root.v.set(7);
      root.list.push(4);
      root.list.insert(0, [9]);
      flush();
      assert.ok(await until(() => seen.late > 0, 10000));
      const { sum, v, list } = await same();
      assert.deepEqual([sum, v, list], [5, 7, [9, 1, 2, 3, 4]]);
      assert.equal(seen.late, 1, 'not sent again with that number');
      assert.equal(a.getConnectionStatus().sessionsOpened, 2);
      // (it follows the models: a change of another program comes)
      await hub.change(`C ${root.w._server_id} 12 `);
      assert.ok(await until(() => root.w.get() === 12, 5000));
      root.list.push(5);
      assert.deepEqual((await same()).list, [9, 1, 2, 3, 4, 5]);
    });

    it(`${title}, another program changed the same value and another one since: nothing of it is lost`, async () => {
      const seen = late(ran, () => void hub.change(`C ${root.v._server_id} 99 C ${root.w._server_id} 12 `));
      root.v.set(7);
      root.list.push(4);
      flush();
      assert.ok(await until(() => seen.late > 0, 10000));
      const { v, w, list } = await same();
      assert.equal(w, 12);
      if (ran) assert.equal(v, 99, 'the newer value stays');
      assert.deepEqual(list, [1, 2, 3, 4]);
    });

    it(`${title}, a load: answered once`, async () => {
      const [a] = opened;
      const seen = late(ran);
      let answers = 0;
      let errors = 0;
      spinalCore.load(a, name, () => answers++, () => errors++);
      assert.ok(await until(() => seen.late > 0, 10000));
      assert.ok(await until(() => answers + errors > 0, 10000));
      await sleep(300);
      assert.deepEqual([answers, errors], [1, 0]);
    });

    it(`${title}, another connection of the program there: its changes are there once`, async () => {
      await load(connect('b'));
      assert.ok(await rest());
      const seen = late(ran);
      root.sum.add(5);
      root.list.push(4);
      flush();
      assert.ok(await until(() => seen.late > 0, 10000));
      const { sum, list } = await same();
      assert.deepEqual([sum, list], [5, [1, 2, 3, 4]]);
    });

    it(`${title}, no credentials (a session given): the session is kept, its changes are there once`, async () => {
      opened.pop().close();
      const a = await connectGiven('a');
      await load(a);
      assert.ok(await rest());
      const told = FileSystem.onConnectionError;
      const codes = [];
      FileSystem.onConnectionError = (code) => codes.push(code);
      try {
        const seen = late(ran);
        root.sum.add(5);
        root.list.push(4);
        flush();
        assert.ok(await until(() => seen.late > 0, 10000));
        const { sum, list } = await same();
        assert.deepEqual([sum, list, codes], [5, [1, 2, 3, 4], []]);
      } finally {
        FileSystem.onConnectionError = told;
      }
    });
  }

  it('said of every request with one of its changes: a few sessions, then that change is dropped and the others go', async () => {
    const [a] = opened;
    let refused = 0;
    proxy.rule = ({ method, text }) => (method === 'POST' && text.includes('POISON') ? (refused++, LATE) : undefined);
    root.add_attr({ text: `POISON${'y'.repeat(50)}` });
    flush();
    await until(() => refused > 0, 5000);
    await sleep(6000);
    const count = refused;
    await sleep(3000);
    assert.equal(refused, count, 'no more tries');
    assert.ok(refused <= 8, `${refused} tries`);
    assert.ok(a.getConnectionStatus().sessionsOpened <= 5, `${a.getConnectionStatus().sessionsOpened} sessions`);
    proxy.rule = () => undefined;
    root.v.set(3);
    assert.equal((await same()).v, 3);
  });

  it('it ran, after a restart of the hub: the items pushed while it was stopped are there once', async () => {
    await sleep(600);
    await hub.stop();
    root.list.push(4);
    root.list.push(5);
    await sleep(300);
    await hub.start();
    let number;
    let refused = 0;
    proxy.rule = ({ method, text, number: n }) => {
      if (method !== 'POST' || !n || (number === undefined ? !text.includes('Val') : n !== number)) return undefined;
      if (number === undefined) return (number = n), 'cut';
      refused++;
      return LATE;
    };
    assert.ok(await until(() => refused > 0, 20000));
    assert.deepEqual((await same()).list, [1, 2, 3, 4, 5]);
  });

  it('it ran, and the next request is late too before the hub sent its lists: an item pushed is there once', async () => {
    await sleep(600);
    let release;
    let step = 0;
    let number;
    const sent = new Promise((resolve) => (release = resolve));
    proxy.rule = ({ method, number: n }) => {
      if (method === 'GET') return { held: () => (step === 1 ? sent : undefined) };
      if (!n || n === number) return n && step !== 1 ? LATE : undefined;
      if (number === undefined) return (number = n), 'cut';
      // the same changes, in the new session: they run. Then one more, which does not
      if (step === 0) {
        step = 1;
        setTimeout(() => (root.v.set(8), flush()), 30);
        return undefined;
      }
      if (step > 1) return undefined;
      step = 2;
      number = n;
      setTimeout(release, 50);
      return LATE;
    };
    root.v.set(7);
    root.sum.add(5);
    root.list.push(4);
    flush();
    assert.ok(await until(() => step === 2, 15000));
    const { sum, v, list } = await same();
    assert.deepEqual([sum, v, list], [5, 8, [1, 2, 3, 4]]);
  });

  for (const ran of [true, false]) {
    it(`${ran ? 'it ran' : 'it never ran'}, no credentials, and another program changes the same models at once: both are there`, async () => {
      opened.pop().close();
      const a = await connectGiven('a');
      await load(a);
      assert.ok(await rest());
      await sleep(800);
      const item = (root.list.push(4), root.list[3]);
      let other;
      const program = async () => {
        await sleep(40);
        const has = await hub.change(`l 1 ${root.list._server_id} l 2 ${root.sum._server_id} `);
        const ids = [...has.matchAll(/set_or_push\(\d+,FSo\[(\d+)\]/g)].map((m) => m[1]);
        const sum = Number(new RegExp(`FSo\\[${root.sum._server_id}\\]\\.set\\(([^)]*)`).exec(has)[1]);
        await hub.change(`N 1 Val C 1 77 C ${root.list._server_id} ${ids.join(',')},1 C ${root.sum._server_id} ${sum + 100} `);
      };
      const seen = late(ran, () => (other ??= program()));
      root.sum.add(5);
      flush();
      assert.ok(await until(() => seen.late > 0, 10000));
      await other;
      const { sum, list } = await same();
      assert.equal(sum, 105);
      assert.deepEqual(list.slice().sort((x, y) => x - y), [1, 2, 3, 4, 77]);
      assert.ok(Array.from({ length: 5 }, (_none, i) => root.list[i]).includes(item), 'the item the program pushed is the one in the list');
    });
  }

  it('after a change that is dropped, the next one said late once is not', async () => {
    const said = [];
    const { error } = console;
    console.error = (...args) => (said.push(String(args[0])), error(...args));
    try {
      let refused = 0;
      let next = false;
      proxy.rule = ({ method, text, number }) => {
        if (method !== 'POST' || !number) return undefined;
        if (!next) return text.includes('POISON') ? LATE : undefined;
        if (refused > 0) return undefined;
        refused++;
        return LATE;
      };
      root.add_attr({ text: `POISON${'y'.repeat(50)}` });
      flush();
      assert.ok(await until(() => said.some((line) => line.includes('dropped')), 15000));
      // (sent once more after the comparison with the hub, dropped at once)
      await rest();
      await sleep(500);
      next = true;
      root.v.set(9);
      flush();
      assert.ok(await until(() => refused > 0, 20000));
      assert.equal((await same()).v, 9);
    } finally {
      console.error = error;
    }
  });
});
