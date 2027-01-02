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

// A gateway in front of the hub answers 403 for a while (a wrong country filter, a maintenance rule): to everything, or to all
// that changes something while the long polls and the sign-in pass. A connection that stays open loses nothing, and sends its
// changes once the gateway is right again. A change is given up only when the hub takes other ones meanwhile and it is
// refused alone. Runs the built dist.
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
const graph = fs.existsSync(path.join(__dirname, '..', 'graph.js')) && !skipBefore('4.7.0') ? require('../graph') : undefined;

describe('a gateway refuses for a while (403)', { skip: skip || skipBefore('4.2.14'), timeout: 300000 }, () => {
  let dir, hub, proxy, conn, root, side, name, node, lost, cut, saved;
  let made = 0;
  let ahead = 0;
  const { now } = Date;
  const url = () => `http://168:${hub.password}@127.0.0.1:${proxy.port}/`;
  // (asked for first: the one a refused change waits for is on a timer of 30 s, that the clock here does not move)
  const flush = () => {
    FileSystem._have_model_changed_debounced.flush();
    FileSystem._send_data_to_hub_debounced();
    FileSystem._send_data_to_hub_debounced.flush();
  };
  const store = (model, at) => new Promise((resolve, reject) => spinalCore.store(conn, model, at, resolve, reject));
  const rest = (ms = 20000) => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, ms);
  const carries = ({ method, number }) => method === 'POST' && number !== undefined && String(conn._hub.sending?.request?.number) === number;
  const refuseAll = () => ({ status: 403 });
  const refuseChanges = (one) => (carries(one) ? { status: 403 } : undefined);
  const logins = (from) => proxy.posts.slice(from).filter(({ text }) => /^U /.test(text)).length;
  /** the values the hub has of these models */
  async function read(models) {
    const answer = await hub.change(models.map((model, i) => `l ${i} ${model._server_id} `).join(''));
    const values = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return models.map((model) => values.get(model._server_id));
  }
  async function items() {
    const answer = await hub.change(`l 0 ${root.list._server_id} `);
    const start = answer.indexOf(`var tmp = FSo[${root.list._server_id}];`);
    return [...answer.slice(start, answer.indexOf('tmp.trim(', start)).matchAll(/set_or_push\(\d+,FSo\[(\d+)\]\)/g)].length;
  }
  /** the minutes go by, 31 s at a time: not while a request is on its way, it would have had no answer for 31 s */
  async function minutes(count, each = () => undefined) {
    for (let i = 0; i < count * 2; i++) {
      await until(() => !conn._hub.sending, 1000);
      ahead += 31000;
      each(i);
      flush();
      await sleep(60);
    }
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-gateway-'));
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
    saved = [FileSystem.login_retry_delay, FileSystem.login_retry_max_delay, FileSystem.reconnect_max_delay, console.error];
    [FileSystem.login_retry_delay, FileSystem.login_retry_max_delay, FileSystem.reconnect_max_delay] = [500, 500, 500];
    lost = [];
    cut = 0;
    const { error } = console;
    console.error = (...text) => {
      if (/LOST/.test(String(text[0]))) lost.push(String(text[0]));
      // (the long poll had no answer for so long, says the clock that jumped: what waits is compared with the hub once after)
      if (/cannot reach the hub/.test(String(text[0]))) cut++;
      error(...text);
    };
    Date.now = () => now() + ahead;
    name = `/gateway-${++made}`;
    conn = proxy.name(spinalCore.connect(url()), 'a');
    root = new Model({ sum: 0, one: 0, text: 'x', values: new Lst(Array.from({ length: 60 }, () => 0)), list: new Lst([1]) });
    side = new Model({ v: 0 });
    await store(root, name);
    await store(side, `${name}-side`);
    if (graph !== undefined) await store((node = new graph.GraphNode({ id: 'root', name: 'root' })), `${name}-graph`);
    assert.ok(await rest());
  });
  afterEach(async () => {
    proxy.rule = () => undefined;
    conn.close();
    [FileSystem.login_retry_delay, FileSystem.login_retry_max_delay, FileSystem.reconnect_max_delay, console.error] = saved;
    Date.now = now;
    await sleep(100);
  });

  const change = {
    'one change': { does: () => root.one.set(1), has: async () => assert.deepEqual(await read([root.one]), [1]) },
    'an add()': { does: () => root.sum.add(3), has: async () => assert.deepEqual([await read([root.sum]), root.sum.get()], [[3], 3]) },
    'many changes': {
      does: () => {
        for (let i = 0; i < 60; i++) root.values[i].set(i + 100);
        root.sum.add(1);
        root.list.push(2);
        root.list.push(new Model({ of: 'an item' }));
      },
      has: async () => {
        const all = Array.from({ length: 60 }, (_, i) => root.values[i]);
        assert.deepEqual(await read(all), all.map((_, i) => i + 100));
        assert.deepEqual([await read([root.sum]), await items(), root.list.length], [[1], 3, 3]);
      },
    },
  };
  if (graph !== undefined) {
    let told;
    change['changes of graph nodes'] = {
      does: () => {
        const child = new graph.GraphNode({ id: 'child', name: 'child' });
        told = Promise.all([node.addChildren('has', [child]), child.addChildren('has', [new graph.GraphNode({ id: 'deep', name: 'deep' })]), node.addChildren('has', [new graph.GraphNode({ id: 'other', name: 'other' })])]);
        told.catch(() => undefined);
      },
      has: async () => {
        assert.equal((await told).length, 3);
        assert.equal((await node.loadChildren('has')).total, 2);
      },
    };
  }

  for (const [what, { does, has }] of Object.entries(change)) {
    it(`to everything for 30 min, ${what}: nothing is lost, sent once it is right again`, async () => {
      proxy.rule = refuseAll;
      does();
      let more = 0;
      await minutes(30, (i) => i % 10 === 0 && side.v.set(++more));
      assert.ok(FileSystem.hasPendingChanges());
      proxy.rule = () => undefined;
      assert.ok(await rest(), 'sent');
      await has();
      assert.deepEqual(await read([side.v]), [more]);
      assert.deepEqual(lost, []);
    });

    it(`to what changes something, for 30 min, ${what}: nothing is lost, no session opened, few requests`, async () => {
      await sleep(200);
      const from = proxy.posts.length;
      proxy.rule = refuseChanges;
      does();
      let more = 0;
      await minutes(30, () => side.v.set(++more));
      const tries = proxy.posts.slice(from);
      assert.ok(FileSystem.hasPendingChanges());
      assert.ok(logins(from) <= cut, `${logins(from)} sessions, the long poll was cut ${cut} times`);
      // (two for a try: the change, the question whether the hub knows the session)
      assert.ok(tries.length <= 250, `${tries.length} requests in 30 min`);
      proxy.rule = () => undefined;
      ahead += 31000;
      flush();
      // (a try on its way just then was refused still: the next one is 30 s later, on a clock that does not jump)
      assert.ok(await rest(45000), 'sent');
      await has();
      assert.deepEqual(await read([side.v]), [more]);
      assert.deepEqual(lost, []);
      assert.equal(conn.getConnectionStatus().sessionsOpened, 1);
    });
  }

  it('to what changes something, two connections open to the hub, one or the other sends: nothing is lost', async () => {
    const other = proxy.name(spinalCore.connect(url()), 'b');
    try {
      await new Promise((resolve, reject) => spinalCore.load(other, name, resolve, reject));
      assert.ok(await rest());
      const by = new Set();
      proxy.rule = ({ method, number, who }) => {
        const hub = who === 'b' ? other._hub : conn._hub;
        if (method !== 'POST' || number === undefined || String(hub.sending?.request?.number) !== number) return undefined;
        by.add(who);
        return { status: 403 };
      };
      root.one.set(1);
      for (let i = 0; i < 30; i++) {
        // the one that sent is slower to come back: the other one sends
        for (const hub of [conn._hub, other._hub]) hub.retryAt = 0;
        (i % 2 ? conn : other)._hub.retryAt = Date.now() + 600000;
        await minutes(1);
      }
      for (const hub of [conn._hub, other._hub]) hub.retryAt = 0;
      assert.equal(by.size, 2, 'both were refused');
      assert.deepEqual(lost, []);
      proxy.rule = () => undefined;
      ahead += 31000;
      flush();
      // (a try on its way just then was refused still: the next one is 30 s later, on a clock that does not jump)
      assert.ok(await rest(45000), 'sent');
      assert.deepEqual(await read([root.one]), [1]);
    } finally {
      other.close();
    }
  });

  for (const first of ['set', 'add']) {
    it(`to a value changed by ${first}(), the program adds to it meanwhile, then a new session: both are there`, async () => {
      root.sum[first](40);
      side.v.set(1);
      proxy.rule = (one) => (carries(one) ? { status: 403 } : undefined);
      flush();
      await minutes(1);
      root.sum.add(2);
      side.v.set(2);
      // the hub no longer knows the session: what waits is compared with what it has
      const old = String(conn._session_num);
      proxy.rule = (one) => (one.text.includes(old) || one.url?.includes(old) ? { status: 401 } : undefined);
      await minutes(1);
      assert.ok(await until(() => String(conn._session_num) !== old, 20000), 'a new session');
      await minutes(1);
      assert.ok(await rest());
      assert.deepEqual([await read([root.sum, side.v]), root.sum.get(), lost], [[42, 2], 42, []]);
    });
  }

  it('to everything, again and again, one change passes between two: it is not given up', async () => {
    proxy.rule = (one) => (one.text.includes('POISON') ? { status: 403 } : undefined);
    for (let i = 1; i < 8; i++) {
      root.text.set('POISON');
      side.v.set(i);
      flush();
      await sleep(80);
      proxy.rule = refuseAll;
      await minutes(3);
      proxy.rule = (one) => (one.text.includes('POISON') ? { status: 403 } : undefined);
      assert.ok(await until(() => conn.getConnectionStatus().state === 'connected', 10000));
      await sleep(100);
    }
    assert.deepEqual(lost, []);
    proxy.rule = () => undefined;
    ahead += 31000;
    flush();
    assert.ok(await rest());
    assert.match(await hub.change(`l 0 ${root.text._server_id} `), /POISON/);
  });

  for (const all of [false, true]) {
    it(`to ${all ? 'what changes something' : 'one value'}, a value set again meanwhile, then to every POST: the last one is sent, not replaced by the old one of the hub`, async () => {
      proxy.rule = all ? refuseChanges : (one) => (one.text.includes('mine') ? { status: 403 } : undefined);
      let v = 0;
      // (all: what is changed from then on waits, and did not leave once)
      if (all) await minutes(2, () => side.v.set(++v));
      root.text.set('mine1');
      // (others pass: what was changed longer ago than replay_window is forgotten, not what waits still)
      await minutes(1.5, () => side.v.set(++v));
      root.text.set('mine2');
      await minutes(0.5);
      // its next try is refused, and the question whether the hub knows the session: a new one is opened once it passes
      proxy.rule = ({ method }) => (method === 'POST' ? { status: 403 } : undefined);
      await minutes(3);
      proxy.rule = () => undefined;
      ahead += 31000;
      flush();
      assert.ok(await rest());
      await sleep(300);
      assert.equal(root.text.get(), 'mine2');
      assert.match(await hub.change(`l 0 ${root.text._server_id} `), /mine2/);
      assert.deepEqual(lost, []);
    });
  }

  it('to one change, the program changes nothing else: it waits, one try every 30 s, no session opened, and is sent after an hour', async () => {
    await sleep(200);
    const from = proxy.posts.length;
    proxy.rule = refuseChanges;
    root.text.set('POISON');
    await minutes(60);
    assert.deepEqual(lost, []);
    assert.ok(logins(from) <= cut, `${logins(from)} sessions, the long poll was cut ${cut} times`);
    assert.ok(proxy.posts.length - from <= 260, `${proxy.posts.length - from} requests in an hour`);
    proxy.rule = () => undefined;
    ahead += 31000;
    flush();
    assert.ok(await rest());
    assert.match(await hub.change(`l 0 ${root.text._server_id} `), /POISON/);
  });

  it('to what changes something, for 10 s of a clock that does not jump: no session opened, a few requests, then all is sent', async () => {
    await sleep(200);
    const from = proxy.posts.length;
    proxy.rule = refuseChanges;
    for (let i = 1; i <= 50; i++) {
      root.values[i].set(i);
      side.v.set(i);
      await sleep(200);
    }
    assert.equal(cut, 0);
    assert.equal(logins(from), 0);
    assert.ok(proxy.posts.length - from <= 40, `${proxy.posts.length - from} requests in 10 s`);
    proxy.rule = () => undefined;
    ahead += 31000;
    flush();
    assert.ok(await rest());
    assert.deepEqual(await read([side.v, root.values[1], root.values[50]]), [50, 1, 50]);
    assert.deepEqual(lost, []);
  });

  it('a change of a value waits for the next try, the program adds to it meanwhile: all of it is there', async () => {
    proxy.rule = refuseChanges;
    for (let i = 0; i < 12; i++) {
      root.sum.add(1);
      flush();
      await sleep(40);
    }
    await minutes(2, () => root.sum.add(1));
    proxy.rule = () => undefined;
    ahead += 31000;
    flush();
    assert.ok(await rest());
    assert.deepEqual([await read([root.sum]), root.sum.get()], [[16], 16]);
  });

  it('a request that changes nothing is refused (403), the hub knows the session: no new session, answered once it passes', async () => {
    await sleep(200);
    const from = proxy.posts.length;
    proxy.rule = ({ text }) => (text.includes('gateway-none') ? { status: 403 } : undefined);
    const told = new Promise((resolve) => spinalCore.load(conn, '/gateway-none', () => resolve('loaded'), () => resolve('not there')));
    await sleep(3000);
    assert.equal(logins(from), 0);
    assert.ok(proxy.posts.length - from <= 20, `${proxy.posts.length - from} requests in 3 s`);
    proxy.rule = () => undefined;
    assert.equal(await told, 'not there');
  });
});
