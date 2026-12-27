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

// An account whose rights are limited (SpinalHub 4.8.0, the reads enforced): what a program sees of a refusal, two
// accounts in one program, and the change of writer of a pair. This process is the limited program; what the admin
// does is done by processes of their own (the models of the connections of a process are one table).
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Ptr, HubRefusedError } = require('..');
const { HubPair, ask, skip } = require('./hubPair');
const { sleep, until } = require('./realHub');

const within = (promise, ms, what) => {
  let timer;
  return Promise.race([promise, new Promise((_resolve, reject) => (timer = setTimeout(() => reject(new Error(`no answer: ${what}`)), ms)))]).finally(() => clearTimeout(timer));
};

describe('an account with limited rights', { skip, timeout: 300000 }, () => {
  let dir, pair, token, conn;
  const realExit = process.exit;
  const exits = [];

  /** code: the body of an async function (core, conn, Model, Ptr), run by the admin in a process of its own */
  async function admin(code) {
    const writer = await pair.writer();
    const script = `const { spinalCore: core, Model, Ptr, Val } = require(${JSON.stringify(path.join(__dirname, '..'))});
      console.log = console.warn = () => {};
      const conn = core.connect(process.env.ADMIN_URL);
      const store = (m, p) => new Promise((ok, no) => core.store(conn, m, p, ok, () => no(new Error('not stored'))));
      const load = (p) => new Promise((ok, no) => core.load(conn, p, ok, () => no(new Error('not loaded ' + p))));
      (async () => { ${code} })().then((out) => setTimeout(() => { process.stdout.write(JSON.stringify(out === undefined ? null : out)); process.exit(0); }, 700),
        (e) => { process.stderr.write(String(e && e.stack)); process.exit(1); });`;
    return new Promise((resolve, reject) =>
      execFile(process.execPath, ['-e', script], { env: { ...process.env, ADMIN_URL: pair.address(writer) }, timeout: 30000 }, (error, out, err) =>
        error ? reject(new Error(`admin: ${err || error.message.split('\n')[0]}`)) : resolve(JSON.parse(out)))
    );
  }
  async function route(name, body) {
    const { port } = await pair.writer();
    const answer = await ask(port, 'POST', `/api/rights/${name}`, {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, adminId: '168', adminPassword: pair.password }),
    });
    assert.equal(answer.status, 200, `${name}: ${answer.status}`);
    return JSON.parse(answer.body);
  }
  const limited = (hub) => `http://${token.id}:${token.secret}@127.0.0.1:${hub.port}/`;
  const connected = () => until(() => conn.getConnectionStatus().state === 'connected', 15000);

  before(async () => {
    process.exit = (code) => void exits.push(code);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-rights-'));
    pair = new HubPair(path.join(dir, 'pair'), 3, ['--graph-native']);
    await pair.start();
    await admin(`
      await store(new Model({ value: 1, deep: new Ptr(new Model({ inside: 7 })) }), '/shared/a/mine');
      await store(new Model({ value: 2 }), '/shared/b/theirs');`);
    await route('mode', { mode: 'enforce_reads' });
    token = await route('token/create', { name: 'limited' });
    await route('grant', { token: token.id, scope: 'folder', target: '/shared/a', level: 'write' });
  });
  after(async () => {
    if (pair) await pair.stop();
    process.exit = realExit;
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(exits, []);
  });
  afterEach(() => {
    if (conn) conn.close();
    conn = undefined;
  });

  it('a folder refused: a clear error, at once, and not the one of a folder that is not there', async () => {
    conn = spinalCore.connect(limited(await pair.writer()));
    await assert.rejects(within(conn.load('/shared/b'), 5000, 'load'), (error) => error instanceof HubRefusedError && error.code === 'refused' && /\/shared\/b/.test(error.message));
    await assert.rejects(within(conn.load('/shared/a/nowhere'), 5000, 'load'), (error) => !(error instanceof HubRefusedError));
    // with a callback: 'refused' in place of true
    const errors = await within(new Promise((resolve) => conn.load('/shared/b', (_model, error) => resolve(error))), 5000, 'callback');
    assert.equal(errors, 'refused');
    // spinalCore.load: the error callback gets it, the promise is rejected with it
    const refused = await within(new Promise((resolve) => spinalCore.load(conn, '/shared/b/theirs', () => resolve(), resolve)), 5000, 'spinalCore.load');
    assert.ok(refused instanceof HubRefusedError, String(refused));
    await assert.rejects(within(spinalCore.load(conn, '/shared/b/theirs'), 5000, 'its promise'), HubRefusedError);
    const missing = await within(new Promise((resolve) => spinalCore.load(conn, '/shared/a/nowhere', () => resolve('loaded'), resolve)), 5000, 'spinalCore.load');
    assert.equal(missing, undefined);
  });

  it('load_or_make_dir and what uses it make nothing in the place of a folder refused', async () => {
    conn = spinalCore.connect(limited(await pair.writer()));
    await assert.rejects(within(conn.load_or_make_dir('/shared/b'), 5000, 'promise'), HubRefusedError);
    const got = await within(new Promise((resolve) => conn.load_or_make_dir('/shared/b', (dir_, error) => resolve([dir_, error]))), 5000, 'callback');
    assert.ok(!got[0], 'a folder was given');
    assert.ok(got[1]);
    await within(new Promise((resolve) => spinalCore.store(conn, new Model({ x: 1 }), '/shared/b/new', () => resolve('stored'), (error) => resolve(error))), 5000, 'store').then((r) => assert.ok(r instanceof HubRefusedError, String(r)));
    // where it may, it makes them as before
    await within(conn.load_or_make_dir('/shared/a/made/here'), 5000, 'where it may');
    await sleep(800);
    assert.equal((await conn.load('/shared')).length, 1);
    const names = await admin(`const names = async (p) => Array.from(await conn.load(p), (f) => f.name.get()).sort(); return [await names('/shared'), await names('/shared/b'), await names('/shared/a')];`);
    assert.deepEqual(names, [['a', 'b'], ['theirs'], ['made', 'mine']]);
  });

  it('two accounts in one program: the second connection is refused when the hub enforces rights, unless the program allows it', async (t) => {
    const writer = await pair.writer();
    conn = spinalCore.connect(limited(writer));
    assert.ok(await connected());
    if (!conn._hub_has('rights-enforced')) {
      // (4.8.0 names what it knows, not what it does: both work)
      const other = spinalCore.connect(pair.address(writer));
      assert.ok((await within(other.load('/shared/b'), 8000, 'the second')).length >= 1);
      other.close();
      return t.diagnostic('the hub does not name rights-enforced');
    }
    const second = spinalCore.connect(pair.address(writer));
    await assert.rejects(within(second.load('/shared/b'), 8000, 'the second'), HubRefusedError);
    assert.ok(await until(() => second.getConnectionStatus().state === 'closed', 3000), second.getConnectionStatus().state);
    assert.match(String(second.getConnectionStatus().lastError.message), /another account/);
    // the first goes on
    assert.equal((await conn.load('/shared')).length, 1);
    // the same account twice: as ever
    const same = spinalCore.connect(limited(writer));
    assert.equal((await within(same.load('/shared/a'), 5000, 'same')).length > 0, true);
    same.close();
    FileSystem.several_accounts = 'allow';
    try {
      const allowed = spinalCore.connect(pair.address(writer));
      assert.ok((await within(allowed.load('/shared/b'), 5000, 'allowed')).length >= 1);
      allowed.close();
    } finally {
      FileSystem.several_accounts = 'refuse';
    }
  });

  it('the hub starts to enforce while a program has two accounts: said once, both go on, a third connection is refused', async (t) => {
    const writer = await pair.writer();
    const said = [];
    const { warn } = console;
    const open = [];
    try {
      // (with off or observe the hub does not name it)
      await route('mode', { mode: 'observe' });
      conn = spinalCore.connect(limited(writer));
      assert.ok(await connected());
      const second = spinalCore.connect(pair.address(writer));
      open.push(second);
      assert.ok((await within(second.load('/shared/b'), 8000, 'the second')).length >= 1);
      assert.equal(conn._hub_has('rights-enforced'), false);
      console.warn = (...what) => void said.push(what.join(' '));
      await route('mode', { mode: 'enforce_reads' });
      // (a session of a limited account is closed: opened again)
      await until(() => conn._hub_has('rights-enforced'), 8000);
      if (!conn._hub_has('rights-enforced')) return t.diagnostic('the hub does not name rights-enforced');
      await second.load('/shared/a');
      assert.ok(await connected());
      await conn.load('/shared/a');
      assert.equal(said.filter((line) => /two accounts/.test(line)).length, 1, said.join('\n'));
      assert.deepEqual([conn, second].map((one) => one.getConnectionStatus().state), ['connected', 'connected']);
      const third = spinalCore.connect(pair.address(writer));
      open.push(third);
      await assert.rejects(within(third.load('/shared/b'), 8000, 'the third'), HubRefusedError);
    } finally {
      console.warn = warn;
      open.forEach((one) => one.close());
      await route('mode', { mode: 'enforce_reads' });
    }
  });

  it('through the kill of the writer: the models are followed again, a change is kept, the rest stays refused', async () => {
    await pair.inStep();
    conn = spinalCore.connect(pair.hubs.map(limited));
    const mine = await new Promise((resolve, reject) => spinalCore.load(conn, '/shared/a/mine', resolve, reject));
    const deep = await new Promise((resolve, reject) => mine.deep.load((m, error) => (error ? reject(new Error('deep')) : resolve(m))));
    assert.equal(deep.inside.get(), 7);
    mine.value.set(21);
    assert.ok(await until(() => !FileSystem.hasPendingChanges(), 5000));
    await sleep(2500);
    const before = conn.getConnectionStatus();
    const { from } = await pair.killWriter();
    assert.ok(await until(() => conn.getConnectionStatus().switches > before.switches, 15000));
    assert.ok(await connected());
    // both followed: by its path, and by the pointer
    await admin(`const m = await load('/shared/a/mine'); m.value.set(22); const d = await new Promise((ok) => m.deep.load(ok)); d.inside.set(8);`);
    assert.ok(await until(() => mine.value.get() === 22, 5000), `value ${mine.value.get()}`);
    assert.ok(await until(() => deep.inside.get() === 8, 5000), `inside ${deep.inside.get()}`);
    mine.value.set(23);
    deep.inside.set(9);
    assert.ok(await until(() => !FileSystem.hasPendingChanges(), 5000));
    await sleep(500);
    assert.deepEqual(await admin(`const m = await load('/shared/a/mine'); const d = await new Promise((ok) => m.deep.load(ok)); return [m.value.get(), d.inside.get()];`), [23, 9]);
    await assert.rejects(within(conn.load('/shared/b'), 5000, 'load'), HubRefusedError);
    from.start();
  });

  it('many models made by a limited account, the writer killed: there once (it is not given them by the new session)', async () => {
    await pair.inStep();
    conn = spinalCore.connect(pair.hubs.map(limited));
    const mine = await new Promise((resolve, reject) => spinalCore.load(conn, '/shared/a/mine', resolve, reject));
    if (mine.many) mine.rem_attr('many');
    mine.add_attr('many', new Lst());
    const still = () => until(() => !FileSystem.hasPendingChanges() && !FileSystem._sending_data, 10000);
    assert.ok(await still());
    for (let i = 0; i < 200; i++) mine.many.push(new Model({ id: i, t: `t${i}` }));
    assert.ok(await still());
    // still in the ledger, and old enough to be on every hub
    await sleep(3200);
    mine.value.set(30);
    assert.ok(await still());
    const before = conn.getConnectionStatus();
    const { from } = await pair.killWriter();
    assert.ok(await until(() => conn.getConnectionStatus().switches > before.switches, 15000));
    assert.ok(await connected());
    assert.ok(await still());
    await sleep(500);
    assert.equal(conn.getConnectionStatus().lastSwitch.created, 0, 'models created again');
    const wanted = Array.from({ length: 200 }, (_v, i) => i);
    assert.deepEqual(mine.many.get().map((item) => item.id), wanted);
    assert.deepEqual(await admin(`const m = await load('/shared/a/mine'); return m.many.get().map((item) => item.id);`), wanted);
    from.start();
  });
});
