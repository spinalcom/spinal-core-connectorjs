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

// A connection closes, gives up or is refused while a proxy refuses, loses or keeps its last request: the other
// connections of the program to the hub go on (HubConnection.leave, its rules). Runs the built dist.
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

/** the others wait 2 s at most for what became of a request, and load back what a closed connection loaded */
const AT_MOST = 3000;

describe('a connection leaves, the network fails', { skip, timeout: 600000 }, () => {
  let dir, hub, proxy, root, name, opened, saved;
  let made = 0;
  const errors = [];
  const lost = [];
  const onRejection = (error) => errors.push(error);
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const url = (password = hub.password) => `http://168:${password}@127.0.0.1:${proxy.port}/`;
  const connect = (who, password) => {
    const conn = proxy.name(spinalCore.connect(url(password)), who);
    opened.push(conn);
    return conn;
  };
  /** the ms a load takes, Infinity when it is not answered */
  async function load(conn, wait = 20000) {
    const at = Date.now();
    const got = await Promise.race([
      new Promise((resolve) => spinalCore.load(conn, name, resolve, () => resolve(null))),
      sleep(wait).then(() => undefined),
    ]);
    return got === root ? Date.now() - at : Infinity;
  }
  const rest = () => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 60000);
  /** what the hub has, read by another program: { sum, v, w, list } */
  async function read() {
    const { sum, v, w, list } = root;
    const answer = await hub.change([sum, v, w, list].map((model, i) => `l ${i} ${model._server_id} `).join(''));
    const values = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const start = answer.indexOf(`var tmp = FSo[${list._server_id}];`);
    const items = [...answer.slice(start, answer.indexOf('tmp.trim(', start)).matchAll(/set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
    const inner = await hub.change(items.map((id, i) => `l ${i} ${id} `).join(''));
    const of = new Map([...inner.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return { sum: values.get(sum._server_id), v: values.get(v._server_id), w: values.get(w._server_id), list: items.map((id) => of.get(id)) };
  }
  /** the program is at rest, and has what the hub has */
  async function same() {
    assert.ok(await rest(), 'every change is sent or given up');
    await sleep(300);
    assert.ok(await rest());
    const has = await read();
    assert.deepEqual({ sum: root.sum.get(), v: root.v.get(), w: root.w.get(), list: root.list.get() }, has, 'the program has what the hub has');
    assert.deepEqual(errors, []);
    return has;
  }

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-faults-'));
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
    name = `/faults-${++made}`;
    errors.length = lost.length = 0;
    opened = [];
    proxy.rule = () => undefined;
    proxy.powerBy = undefined;
    saved = { told: FileSystem.onConnectionError, error: console.error, retry: FileSystem.login_retry_delay };
    const said = console.error;
    console.error = (...text) => (/LOST/.test(text[0]) ? lost.push(text[0]) : 0, said(...text));
    process.on('unhandledRejection', onRejection);
    const first = connect('a');
    root = new Model({ sum: 0, v: 0, w: 0, big: 'x', list: new Lst([1, 2, 3]) });
    await new Promise((resolve, reject) => spinalCore.store(first, root, name, resolve, reject));
    assert.ok(await rest());
  });
  afterEach(() => {
    process.off('unhandledRejection', onRejection);
    FileSystem.onConnectionError = saved.told;
    FileSystem.login_retry_delay = saved.retry;
    console.error = saved.error;
    for (const conn of opened) conn.close();
  });

  const faults = {
    'a proxy refuses it as too large (413)': { status: 413 },
    'a proxy forbids it (403)': { status: 403 },
    'a proxy answers an error page for it (502)': { status: 502 },
    'its connection hangs': 'hang',
    'the network loses it each time': 'reset',
  };
  for (const [what, fault] of Object.entries(faults)) {
    for (const there of [false, true]) {
      it(`${what}: ${there ? 'the other connection' : 'the next connection'} goes on, what cannot be sent is said once`, async () => {
        const [a] = opened;
        let b = there ? connect('b') : undefined;
        if (there) assert.ok((await load(b)) < Infinity);
        assert.ok(await rest());
        proxy.rule = ({ method, text }) => (method === 'POST' && text.includes('POISON') ? fault : undefined);
        root.sum.add(1);
        root.big.set(`POISON${'y'.repeat(2000)}`);
        flush();
        await sleep(400);
        // (closed while it opens a new session, what waits is sent by the other one, as its own: kept, not given up)
        await until(() => a.getConnectionStatus().state !== 'reconnecting', 5000);
        a.close();
        if (!there) b = connect('b');
        const took = await load(b);
        assert.ok(took < AT_MOST, `a load took ${took} ms`);
        const at = Date.now();
        root.v.set(5);
        flush();
        while ((await read()).v !== 5 && Date.now() - at < 20000) await sleep(50);
        assert.ok(Date.now() - at < AT_MOST, `a change made after was saved in ${Date.now() - at} ms`);
        const { sum } = await same();
        // (refused, the request is made again in parts: what was beside is saved)
        if (fault.status === 413 || fault.status === 403) assert.equal(sum, 1);
        assert.equal(root.big.get(), 'x', 'the program has the state of the hub back');
        assert.equal(lost.length, 1, lost.join('\n'));
      });
    }
  }

  // (the marks of what was refused were lost when the models were loaded back while a request was on its way: with little
  // processor it was the case of the two tests above, the change was tried for ever)
  for (const there of [false, true]) {
    it(`a proxy forbids it (403), closed at any moment of the tries: given up, said once, ${there ? 'another connection there' : 'the next connection made then'}`, async () => {
      opened[0].close();
      const wrong = [];
      for (const after of [60, 80, 100, 120, 160, 180, 200, 220, 230, 240, 260, 300]) {
        proxy.rule = () => undefined;
        lost.length = 0;
        name = `/faults-${made}-${after}`;
        const a = connect('a');
        root = new Model({ sum: 0, v: 0, w: 0, big: 'x', list: new Lst([1, 2, 3]) });
        await new Promise((resolve, reject) => spinalCore.store(a, root, name, resolve, reject));
        let b = there ? connect('b') : undefined;
        if (there) await load(b);
        assert.ok(await rest());
        const from = proxy.posts.length;
        proxy.rule = ({ method, text }) => (method === 'POST' ? { wait: 30, then: text.includes('POISON') ? { status: 403 } : undefined } : undefined);
        root.sum.add(1);
        root.big.set(`POISON${'y'.repeat(2000)}`);
        flush();
        await sleep(after);
        a.close();
        if (!there) b = connect('b');
        await load(b);
        root.v.set(5);
        const ended = (await until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0, 8000)) && (await sleep(500), !FileSystem.hasPendingChanges());
        const tries = proxy.posts.slice(from).filter(({ text }) => text.includes('POISON')).length;
        if (!ended || lost.length !== 1 || root.big.get() !== 'x' || tries > 6) {
          wrong.push(`closed after ${after} ms: ${ended ? 'ended' : 'never ends'}, ${tries} tries, ${lost.length} LOST, ${root.big.get().slice(0, 6)}`);
          // (what waits is taken from now on)
          proxy.rule = () => undefined;
          root.big.set('x');
        }
        const { sum, v } = await same();
        assert.deepEqual([sum, v], [1, 5]);
        b.close();
      }
      assert.deepEqual(wrong, []);
    });
  }

  for (const [what, tries] of [['for ever: given up after 10 tries, said once', Infinity], ['for 2 min: sent then', 4]]) {
    it(`it stays open, a proxy forbids one of its changes (403) ${what}`, async () => {
      const { now } = Date;
      let ahead = 0;
      let refused = 0;
      const said = [];
      const before = console.error;
      console.error = (...text) => (said.push(String(text[0])), before(...text));
      try {
        Date.now = () => now() + ahead;
        proxy.rule = ({ method, text }) => (method === 'POST' && text.includes('POISON') ? (refused++, { status: 403 }) : undefined);
        root.sum.add(1);
        root.big.set(`POISON${'y'.repeat(2000)}`);
        flush();
        assert.ok(await until(() => said.some((text) => /tried again every/.test(text)), 10000), 'it is kept');
        assert.equal((await read()).sum, 1, 'what was beside it is saved');
        const first = refused;
        // (every 30 s: the clock goes on by itself)
        for (let i = 1; i < 20 && FileSystem.hasPendingChanges(); i++) {
          if (i >= tries) proxy.rule = () => undefined;
          await sleep(500);
          const count = refused;
          ahead += 31000;
          root.v.set(i);
          flush();
          await until(() => refused > count || !FileSystem.hasPendingChanges(), 3000);
          await sleep(300);
        }
        if (tries !== Infinity) {
          await sleep(300);
          assert.ok(await rest());
          assert.equal(root.big.get().length, 2006);
          assert.ok((await hub.change(`l 0 ${root.big._server_id} `)).includes('POISON'), 'the hub has it');
          assert.deepEqual(lost, []);
          return;
        }
        const { sum } = await same();
        assert.equal(sum, 1);
        assert.equal(root.big.get(), 'x', 'the program has the state of the hub back');
        // (a try counts when the hub took another change since the one before: the next one may leave before root.v does)
        assert.ok([9, 10].includes(refused - first), `${refused - first} tries after the first one alone, nine count`);
        assert.equal(lost.length, 1, lost.join('\n'));
        assert.equal(said.filter((text) => /tried again every/.test(text)).length, 1);
        // (changed again: sent as any other)
        root.big.set('z');
        assert.ok(await rest());
        assert.match(await hub.change(`l 0 ${root.big._server_id} `), /dUriC\('z'\)|'z'/);
      } finally {
        Date.now = now;
        console.error = before;
      }
    });
  }

  for (const does of ['cut', 'half', 'hang', 'reset']) {
    it(`its last request is lost once (${does}): made once, within 2 s`, async () => {
      const [a] = opened;
      const b = connect('b');
      await load(b);
      assert.ok(await rest());
      let n = 0;
      proxy.rule = ({ method, who }) => (method === 'POST' && who === 'a' && n++ === 0 ? does : undefined);
      root.sum.add(1);
      root.list.push(7);
      flush();
      await sleep(50);
      a.close();
      root.v.set(5);
      const at = Date.now();
      while ((await read()).v !== 5 && Date.now() - at < 20000) await sleep(50);
      assert.ok(Date.now() - at < AT_MOST, `${Date.now() - at} ms`);
      const { sum, list } = await same();
      assert.deepEqual([sum, list], [1, [1, 2, 3, 7]]);
      assert.deepEqual(lost, []);
    });
  }

  it('its last request made a new item, ran, its answer is lost, the question about it refused for 3 s: made once', async () => {
    const [a] = opened;
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    let cut = 0;
    proxy.rule = ({ method, who, text }) => {
      if (method !== 'POST') return undefined;
      if (who === 'a' && cut === 0) return (cut = Date.now()), 'cut';
      return text.includes('l 2147483647 0 E') && Date.now() - cut < 3000 ? { status: 502 } : undefined;
    };
    root.sum.add(1);
    root.list.push(7);
    flush();
    while (cut === 0) await sleep(5);
    a.close();
    const { sum, list } = await same();
    assert.deepEqual([sum, list, lost], [1, [1, 2, 3, 7], []]);
  });

  for (const [what, closes] of [
    ['it closed', true],
    ['it stays open, past 4 min', false],
  ]) {
    it(`the hub runs its last request for 13 s and says it, ${what}: made once`, async () => {
      const [a] = opened;
      const b = connect('b');
      await load(b);
      assert.ok(await rest());
      const { now } = Date;
      const stuck = FileSystem.stuck_request_timeout;
      let first;
      let runs = true;
      proxy.rule = ({ method, number }) => {
        if (method !== 'POST' || !number || !runs) return undefined;
        if (first !== undefined) return number === first ? { status: 503, headers: { 'x-spinal-error': 'request_running' } } : undefined;
        first = number;
        setTimeout(() => (runs = false), 13100);
        return { wait: 13000 };
      };
      try {
        FileSystem.stuck_request_timeout = 400;
        root.sum.add(1);
        root.list.push(7);
        flush();
        while (first === undefined) await sleep(5);
        if (closes) a.close();
        else Date.now = () => now() + 250000;
        await sleep(500);
        root.v.set(5);
        flush();
        while (runs) await sleep(50);
        const { sum, v, list } = await same();
        assert.deepEqual([sum, v, list, lost], [1, 5, [1, 2, 3, 7], []]);
      } finally {
        Date.now = now;
        FileSystem.stuck_request_timeout = stuck;
      }
    });
  }

  it('the hub runs its request for 8 s and says it, past 4 min, nothing answers it anymore: the other connection asks too, made once', async () => {
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    const { now } = Date;
    const stuck = FileSystem.stuck_request_timeout;
    let first;
    let runs = true;
    proxy.rule = ({ method, number, who }) => {
      if (method !== 'POST' || !runs) return undefined;
      if (first !== undefined) return who === 'a' ? 'hang' : number === first ? { status: 503, headers: { 'x-spinal-error': 'request_running' } } : undefined;
      if (!number) return undefined;
      first = number;
      setTimeout(() => (runs = false), 8100);
      return { wait: 8000 };
    };
    try {
      FileSystem.stuck_request_timeout = 400;
      root.sum.add(1);
      root.list.push(7);
      flush();
      while (first === undefined) await sleep(5);
      Date.now = () => now() + 250000;
      await sleep(500);
      root.v.set(5);
      flush();
      // (it has something to ask: it waits for the first one, then goes on in its place)
      void load(b);
      while (runs) await sleep(50);
      const { sum, v, list } = await same();
      assert.deepEqual([sum, v, list, lost], [1, 5, [1, 2, 3, 7], []]);
    } finally {
      Date.now = now;
      FileSystem.stuck_request_timeout = stuck;
    }
  });

  for (const [what, other] of [
    ['another change is made then', true],
    ['the first one answers after', false],
  ]) {
    it(`a request on its way as the hub restarts, the other connection opens its session first, ${what}: nothing is lost`, async () => {
      const b = connect('b');
      await load(b);
      assert.ok(await rest());
      // (its request waits on its way until the hub stops, from then on it does not reach it at all)
      let stops = false;
      let passes = false;
      const window = FileSystem.replay_window;
      try {
        FileSystem.replay_window = 300;
        const waits = { wait: 50, get then() { return stops ? 'reset' : waits; } };
        proxy.rule = ({ method, who }) => {
          if (who !== 'a' || passes) return undefined;
          return stops ? { status: 502 } : method === 'POST' ? waits : undefined;
        };
        root.sum.add(1);
        root.v.set(5);
        root.list.push(7);
        flush();
        await sleep(1000);
        // (the hub answers b, as at the end of a long poll: these changes are older than what it looks at again after
        // the restart)
        assert.equal(await b._hub.sessionKnown(b._session_num), true);
        stops = true;
        await hub.stop();
        await hub.start();
        const opened = () => b.getConnectionStatus().sessionsOpened === 2 && b.getConnectionStatus().state === 'connected';
        assert.ok(await until(opened, 20000));
        assert.deepEqual([root.sum.get(), root.v.get(), root.list.get()], [1, 5, [1, 2, 3, 7]], 'the program keeps its changes');
        if (other) root.w.set(3);
        flush();
        await sleep(1000);
        passes = true;
        const { sum, v, w, list } = await same();
        assert.deepEqual([sum, v, w, list, lost], [1, 5, other ? 3 : 0, [1, 2, 3, 7], []]);
      } finally {
        stops = true;
        FileSystem.replay_window = window;
      }
    });
  }

  for (const both of [false, true]) it(`receipts, a hub killed while it runs a request, ${both ? 'two connections' : 'one connection'}: an add() it had saved is not made again`, { skip: skipBefore('4.8.0') }, async () => {
    const receipts = FileSystem.receipts;
    const hold = path.join(dir, 'hold');
    FileSystem.receipts = 'always';
    try {
      await hub.stop();
      // (its test hook: a request that made a model waits before its next change while the file is there)
      await hub.start({ SPINAL_TEST_REQUEST_HOLD: hold });
      const [first] = opened;
      const own = connect('own');
      await load(own);
      first.close();
      if (both) await load(connect('b'));
      root.w.set(1);
      assert.ok(await rest());
      await sleep(3000);
      fs.writeFileSync(hold, '1');
      root.sum.add(1);
      root.v.set(5);
      root.list.push(7);
      flush();
      await sleep(2500);
      const { proc } = hub;
      const gone = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill('SIGKILL');
      await gone;
      fs.unlinkSync(hold);
      await sleep(1200);
      await hub.start();
      assert.ok(await until(() => opened.slice(1).every((conn) => conn.getConnectionStatus().sessionsOpened >= 2 && conn.getConnectionStatus().state === 'connected'), 20000));
      const { sum, v, w, list } = await same();
      assert.deepEqual([sum, v, w, list, lost], [1, 5, 1, [1, 2, 3, 7], []]);
    } finally {
      fs.rmSync(hold, { force: true });
      FileSystem.receipts = receipts;
    }
  });

  for (const closes of [false, true]) it(`receipts, a hub killed just after its answer, the connection that sent the changes ${closes ? 'closes without a new session' : 'opens its session last'}: they are made again, once`, { skip: skipBefore('4.7.1') }, async () => {
    const receipts = FileSystem.receipts;
    FileSystem.receipts = 'always';
    let passes = false;
    try {
      // (new sessions, that keep them)
      const [first] = opened;
      const own = connect('own');
      await load(own);
      first.close();
      for (const who of ['b', 'c']) await load(connect(who));
      root.w.set(1);
      assert.ok(await rest());
      await sleep(3000);   // (written by the hub)
      root.sum.add(1);
      root.v.set(5);
      root.list.push(7);
      assert.ok(await rest());
      proxy.rule = ({ who }) => (who === 'own' && !passes ? { status: 502 } : undefined);
      const { proc } = hub;
      const gone = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill('SIGKILL');
      await gone;
      await sleep(1200);
      await hub.start();
      assert.ok(await until(() => opened.slice(2).every((conn) => conn.getConnectionStatus().sessionsOpened >= 2 && conn.getConnectionStatus().state === 'connected'), 20000));
      await sleep(1000);
      if (closes) own.close();
      passes = true;
      // (what was answered is read, or compared, with the new session)
      assert.ok(await until(() => (closes ? opened.slice(2).some((conn) => conn.getConnectionStatus().sessionsOpened >= 3) : own.getConnectionStatus().sessionsOpened >= 2), 20000));
      assert.ok(await until(() => opened.slice(closes ? 2 : 1).every((conn) => conn.getConnectionStatus().state === 'connected'), 20000));
      const { sum, v, w, list } = await same();
      assert.deepEqual([sum, v, w, list, lost], [1, 5, 1, [1, 2, 3, 7], []]);
    } finally {
      FileSystem.receipts = receipts;
    }
  });

  const open = { 'a page of a proxy (502)': { status: 502 }, 'refused as too large (413)': { status: 413 }, 'a 400 of a proxy': { status: 400 }, 'reset each time': 'reset' };
  for (const [what, fault] of Object.entries(open)) {
    it(`it stays open, and nothing it sends passes (${what}): the other one goes on in its place`, async () => {
      const [a] = opened;
      const b = connect('b');
      await load(b);
      assert.ok(await rest());
      proxy.rule = ({ method, who }) => (method === 'POST' && who === 'a' ? fault : undefined);
      root.sum.add(1);
      root.list.push(7);
      flush();
      await sleep(40);
      root.v.set(5);
      flush();
      const at = Date.now();
      while ((await read()).v !== 5 && Date.now() - at < 20000) await sleep(50);
      assert.ok(Date.now() - at < AT_MOST, `a change was saved in ${Date.now() - at} ms`);
      // (and the next one at once)
      root.w.set(6);
      flush();
      const next = Date.now();
      while ((await read()).w !== 6 && Date.now() - next < 20000) await sleep(20);
      assert.ok(Date.now() - next < 1000, `the next one in ${Date.now() - next} ms`);
      const { sum, v, w, list } = await same();
      assert.deepEqual([sum, v, w, list], [1, 5, 6, [1, 2, 3, 7]]);
      assert.deepEqual(lost, []);
      // it writes again once its requests pass
      proxy.rule = () => undefined;
      assert.ok(await until(() => a._hub.healthy(), 60000), 'it is back');
      root.v.set(8);
      assert.equal((await same()).v, 8);
    });
  }

  it('it stays open, one of its changes is never taken: the others are, that one waits and is not lost', async () => {
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    proxy.rule = ({ method, text }) => (method === 'POST' && text.includes('POISON') ? { status: 413 } : undefined);
    root.sum.add(1);
    root.big.set(`POISON${'y'.repeat(2000)}`);
    flush();
    await sleep(40);
    root.v.set(5);
    flush();
    assert.ok(await until(async () => (await read()).v === 5, AT_MOST), 'the change made after is saved');
    assert.ok(await until(async () => (await read()).sum === 1, 5000), 'what was beside it is saved');
    assert.equal(FileSystem.hasPendingChanges(), true);
    assert.equal(root.big.get().length, 2006);
    assert.deepEqual(lost, []);
    proxy.rule = () => undefined;
    await same();
    const answer = await hub.change(`l 0 ${root.big._server_id} `);
    assert.ok(answer.includes('POISON'), 'sent once the proxy takes it');
  });

  it('it stays open, its request asked something too: the program is answered', async () => {
    const [a] = opened;
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    const until2 = Date.now() + 2500;
    proxy.rule = ({ method, who }) => (method === 'POST' && who === 'a' && Date.now() < until2 ? { status: 502 } : undefined);
    root.sum.add(1);
    let answered = 0;
    const cb = FileSystem._nb_callbacks++;
    FileSystem._callbacks[cb] = () => answered++;
    a.send(`l ${cb} ${root.v._server_id} `);
    flush();
    assert.ok(await until(async () => (await read()).sum === 1, AT_MOST), 'the change is saved');
    assert.ok(await until(() => answered > 0, 40000), 'the load is answered');
    assert.equal((await same()).sum, 1);
    assert.equal(answered, 1);
  });

  it('a proxy that gives a session and refuses what is sent with it (403) for 5 s: a few new sessions, and nothing is lost', async () => {
    const [a] = opened;
    await hub.stop();
    root.sum.add(1);
    root.list.push(7);
    flush();
    let refuses = true;
    proxy.rule = ({ method, text }) => (refuses && method === 'POST' && !/^U /.test(text) && text.length > 60 ? { status: 403 } : undefined);
    const from = proxy.posts.length;
    await hub.start();
    await sleep(5000);
    const sessions = proxy.posts.slice(from).filter(({ text }) => /^U /.test(text)).length;
    refuses = false;
    assert.ok(await until(() => a.getConnectionStatus().state === 'connected', 20000));
    const { sum, list } = await same();
    assert.deepEqual([sum, list], [1, [1, 2, 3, 7]]);
    assert.ok(sessions < 20, `${sessions} sessions in 5 s`);
  });

  it('it stays open, the answer of its request is lost: it asks about it itself first, not another connection', async () => {
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    let n = 0;
    const asked = [];
    proxy.rule = ({ who, method, text }) => {
      if (method !== 'POST') return undefined;
      if (text.includes('l 2147483647 0 E')) asked.push(who);
      else if (who === 'a') return n++ < 3 ? 'cut' : undefined;
      return undefined;
    };
    root.sum.add(1);
    root.list.push(7);
    flush();
    assert.ok(await until(() => n > 0, 3000));
    root.v.set(5);
    flush();
    const { sum, v, list } = await same();
    assert.deepEqual([sum, v, list], [1, 5, [1, 2, 3, 7]]);
    // (the other one asked first: with a hub that answers in text, 14 runs of 16 with random faults lost a change)
    if (asked.length > 0) assert.equal(asked[0], 'a');
  });

  it('it stays open, its own way answers again after a request was lost: it knows it at once', async () => {
    const [a] = opened;
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    let lost = 0;
    let then;
    // (what a sends is lost, but the question about its changes)
    proxy.rule = ({ who, method, text }) => {
      if (method !== 'POST') return undefined;
      const question = text.includes('l 2147483647 0 E');
      if (who === 'a' && question) return ((proxy.rule = () => void (then = then || a.getConnectionStatus().state)), undefined);
      return question || who === 'a' ? (lost++, 'reset') : undefined;
    };
    root.sum.add(1);
    flush();
    assert.ok(await until(() => lost > 0, 3000));
    root.v.set(5);
    flush();
    assert.ok(await until(() => then !== undefined, 4000));
    assert.equal(then, 'connected', 'before the next answer of its long poll, up to 30 s later');
    const { sum, v } = await same();
    assert.deepEqual([sum, v], [1, 5]);
  });

  it('with receipts, a push the hub lost waits for the state of the list: not said to be saved before', async () => {
    const before = FileSystem.receipts;
    FileSystem.receipts = 'always';
    try {
      root.w.set(1);
      const b = connect('b');
      await load(b);
      assert.ok(await rest());
      // (the state of the hub comes late to b, by its long poll)
      proxy.rule = ({ method, who }) => (who === 'b' && method === 'GET' ? { wait: 1500 } : method === 'POST' && who === 'a' ? { status: 413 } : undefined);
      root.sum.add(1);
      root.list.push(7);
      flush();
      await sleep(40);
      root.v.set(5);
      flush();
      while (FileSystem.hasPendingChanges()) await sleep(2);
      const { sum, v, list } = await read();
      assert.deepEqual([sum, v, list], [1, 5, [1, 2, 3, 7]], 'what was said to be saved is on the hub');
      proxy.rule = () => undefined;
      await same();
    } finally {
      FileSystem.receipts = before;
    }
  });

  it('nothing it sends is answered, the question neither: 2 s, then the others go on', async () => {
    const [a] = opened;
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    proxy.rule = ({ method, who }) => (method === 'POST' && who === 'a' ? 'hang' : undefined);
    root.sum.add(1);
    root.list.push(7);
    flush();
    await sleep(50);
    a.close();
    const took = await load(b);
    assert.ok(took < AT_MOST, `a load took ${took} ms`);
    const { sum, list } = await same();
    assert.deepEqual([sum, list], [1, [1, 2, 3, 7]]);
  });

  it('the first connection of the program is refused for ever: one the hub answers goes on', async () => {
    const [a] = opened;
    FileSystem.login_retry_delay = 500;
    const b = connect('b', 'not-it');
    assert.ok(await until(() => b.getConnectionStatus().state === 'refused', 10000));
    const c = connect('c');
    await load(c);
    assert.ok(await rest());
    proxy.rule = ({ method, who }) => (method === 'POST' && who === 'a' ? { status: 401, body: '401 Unauthorized' } : undefined);
    root.sum.add(1);
    flush();
    await sleep(30);
    a.close();
    assert.ok((await load(c)) < AT_MOST);
    root.v.set(5);
    const { sum, v } = await same();
    assert.deepEqual([sum, v], [1, 5]);
    assert.equal(b.getConnectionStatus().state, 'refused');
  });

  it('a connection refused as it opens its session again gives what it holds to another one', async () => {
    const b = connect('b');
    await load(b);
    assert.ok(await rest());
    // (its changes are lost, then its session and its account are refused)
    let refused = false;
    opened[0].close();
    assert.ok(await rest());
    const c = connect('c');
    await load(c);
    assert.ok(await rest());
    proxy.rule = ({ who, method, number }) =>
      who !== 'b' ? undefined : refused ? { status: 401, body: '401 Unauthorized' } : method === 'POST' && number ? ((refused = true), 'reset') : undefined;
    root.sum.add(1);
    root.list.push(7);
    flush();
    assert.ok(await until(() => b.getConnectionStatus().state === 'refused', 40000));
    root.list.push(8);
    root.v.set(5);
    assert.ok((await load(c)) < AT_MOST);
    const { sum, v, list } = await same();
    assert.deepEqual([sum, v, list], [1, 5, [1, 2, 3, 7, 8]]);
  });

  for (const given of [true, false]) {
    it(`the state of the hub cannot be read (${given ? 'sessions given by the program' : 'the password changed'}): what another program wrote since stays`, async () => {
      const open = async (who) => {
        if (!given) return connect(who);
        const [, sid] = (await hub.post(`U 168 ${hub.password} S 0 E `)).match(/_session_num = '([^']+)'/);
        opened.push(proxy.name(spinalCore.connectWithSessionId(url(), sid), who));
        return opened[opened.length - 1];
      };
      if (given) opened[0].close();
      const a = given ? await open('a') : opened[0];
      await load(a);
      const b = await open('b');
      await load(b);
      assert.ok(await rest());
      proxy.rule = ({ who, method, text }) =>
        method !== 'POST' ? undefined : /^U /.test(text) ? { status: 401, body: '401 Unauthorized' } : who === 'a' && !text.includes('l 2147483647 0 E') ? 'reset' : undefined;
      root.v.set(1);
      root.w.set(1);
      root.sum.add(1);
      flush();
      await sleep(300);
      await hub.change(`C ${root.v._server_id} 99 `);
      await sleep(500);
      a.close();
      const { sum, v, w } = await same();
      assert.deepEqual([sum, v], [1, 99]);
      assert.ok(w === 1 || lost.length === 1, `w ${w}, ${lost.length} LOST`);
    });
  }

  for (const does of ['reset', 'cut']) {
    it(`a hub that does not number the requests, the last one ${does === 'cut' ? 'ran, its answer lost' : 'is lost'}: nothing is lost, nothing twice`, async () => {
      proxy.powerBy = 'SpinalHub v4.0.13';
      opened[0].close();
      let a = connect('c0');
      await load(a);
      for (let round = 1; round <= 6; round++) {
        const b = connect(`c${round}`);
        await load(b);
        assert.ok(await rest());
        proxy.rule = ({ who, method, size }) => (method === 'POST' && who === `c${round - 1}` && size > 40 ? does : undefined);
        root.sum.add(1);
        root.v.set(round);
        root.list.push(10 + round);
        flush();
        await sleep(250);
        a.close();
        proxy.rule = () => undefined;
        const { sum, v, list } = await same();
        assert.deepEqual([sum, v, list], [round, round, [1, 2, 3, ...Array.from({ length: round }, (_, i) => 11 + i)]]);
        a = b;
      }
      assert.deepEqual(lost, []);
    });
  }

  it('closed long ago, its request never came: what another program wrote since stays', async () => {
    const [a] = opened;
    proxy.rule = ({ method }) => (method === 'POST' ? 'reset' : undefined);
    root.v.set(1);
    root.w.set(1);
    flush();
    await sleep(200);
    a.close();
    await hub.change(`C ${root.v._server_id} 99 `);
    await sleep(500);
    proxy.rule = () => undefined;
    await load(connect('b'));
    const { v, w } = await same();
    assert.deepEqual([v, w], [99, 1], 'the newer value stays, the other one is made again');
  });

  it('it gives up while it loads its models back: the changes made after leave through the next one', async () => {
    const sid = (await hub.post(`U 168 ${hub.password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    const s = proxy.name(spinalCore.connectWithSessionId(url(), sid), 's');
    opened.push(s);
    await load(s);
    assert.ok(await rest());
    const codes = [];
    let b;
    FileSystem.onConnectionError = (code) => {
      codes.push(code);
      if (b === undefined) b = connect('b');
    };
    proxy.rule = ({ who }) => (who === 's' ? { wait: 200, then: { status: 401, body: '401 Unauthorized' } } : undefined);
    opened[0].close();
    assert.ok(await until(() => b !== undefined, 40000));
    assert.ok((await load(b)) < Infinity);
    await sleep(500);
    root.list.remove_ref(root.list[0]);
    root.list.insert(0, [9]);
    root.list.push(10);
    root.v.set(5);
    const { v, list } = await same();
    assert.deepEqual([v, list], [5, [9, 2, 3, 10]]);
    assert.deepEqual(codes, [3]);
  });
});
