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

// A hub killed while it writes many models: it writes them in blocks of 500, the new ones first (the receipts of the
// requests with them), the changed ones after. It comes back with receipts of requests it has in part. The program has
// everything in memory: nothing is lost nor made twice. The hub is killed by its own switch for the tests.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { spinalCore, FileSystem, Model, Lst, Val } = require('..');
const { Hub, skipBefore, sleep, until, freePort } = require('./realHub');

describe('a hub killed between two blocks of a round', { skip: skipBefore('4.8.0'), timeout: 300000 }, () => {
  const { receipts } = FileSystem;
  let dir, hub, conn, root;
  const gate = { lose: false, closed: false };
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const idle = (ms = 30000) => until(() => !FileSystem.hasPendingChanges() && !FileSystem._sending_data && conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0, ms);
  const count = (from, n) => Array.from({ length: n }, (_v, i) => from + i);

  beforeEach(async () => {
    FileSystem.receipts = 'always';
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-cut-'));
    hub = new Hub(dir, await freePort(), await freePort());
    // (a round of less than a million models is one block since 2026-12-28: blocks of about 501 models as before)
    await hub.start({ SPINAL_TEST_DUMP_ROUND_HOLD: path.join(dir, 'hold'), SPINAL_TEST_ROUND_BLOCK_BYTES: '16000' });
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    Object.assign(gate, { lose: false, closed: false });
    conn._axiosInst.interceptors.request.use(async (config) => {
      while (gate.closed) await sleep(20);
      return config;
    });
    // the answer lost: nothing more leaves until the hub is dead, the same request again would be answered
    conn._axiosInst.interceptors.response.use((response) => {
      if (!gate.lose || response.config.method !== 'post') return response;
      gate.closed = true;
      return Promise.reject(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
    });
    root = new Model({ v: 1, sum: 1, list: new Lst(), attrs: new Model({ first: 1 }), small: new Lst() });
    for (let i = 0; i < 8; i++) root.small.push(new Val(5));
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/cut', resolve, reject));
    count(0, 5).forEach((id) => root.list.push(new Model({ id, t: `t${id}` })));
    assert.ok(await idle());
    await sleep(4500);
  });
  afterEach(async () => {
    FileSystem.receipts = receipts;
    if (conn) conn.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const said = () => fs.readFileSync(path.join(dir, 'hub.log'), 'utf8');
  const seen = ({ v, sum, attrs, list }) => ({ v, sum, attrs, list: list.map((item) => item.id) });
  /** the hub, killed, starts again; the program and the hub have what is wanted */
  async function comesBack(wanted) {
    const { sessionsOpened } = conn.getConnectionStatus();
    await hub.start();
    assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
    assert.ok(await idle());
    await sleep(500);
    assert.ok(await idle());
    assert.deepEqual(seen(root.get()), wanted, 'in the program');
    assert.ok(root.list.get().every(({ id, t }) => t === `t${id}`), 'the texts, in the program');
    // what the hub has, whole: read by a program that has nothing in memory
    const code = `const { spinalCore } = require(${JSON.stringify(path.join(__dirname, '..'))});
      const conn = spinalCore.connect(${JSON.stringify(`http://168:${hub.password}@127.0.0.1:${hub.port}/`)});
      spinalCore.load(conn, '/cut', (root) => { process.stdout.write('\\nREAD ' + JSON.stringify(root.get()) + '\\n', () => process.exit(0)); }, () => process.exit(3));`;
    const read = JSON.parse(/^READ (.*)$/m.exec(spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', maxBuffer: 1e8 }).stdout)[1]);
    assert.deepEqual(seen(read), wanted, 'on the hub');
    assert.ok(read.list.every(({ id, t }) => t === `t${id}`), 'the texts, on the hub');
    return read;
  }

  /** another program, that adds to the sum what it is told on its input */
  async function otherProgram() {
    const code = `const { spinalCore, FileSystem } = require(${JSON.stringify(path.join(__dirname, '..'))});
      FileSystem.receipts = 'always';
      const conn = spinalCore.connect(${JSON.stringify(`http://168:${hub.password}@127.0.0.1:${hub.port}/`)});
      spinalCore.load(conn, '/cut', (root) => {
        const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
        const rest = async () => { do await new Promise((resolve) => setTimeout(resolve, 5)); while (FileSystem.hasPendingChanges() || FileSystem._sending_data); };
        process.stdin.on('data', async (n) => {
          if (String(n) === 'zero') return root.zero.set(7), flush();
          if (String(n) !== 'small') return root.sum.add(Number(n)), flush();
          for (const value of root.small) value.set(6), flush(), await rest();
          console.log('SMALL');
        });
        console.log('LOADED');
      }, () => process.exit(3));`;
    const other = spawn(process.execPath, ['-e', code], { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    other.stdout.on('data', (data) => (out += data));
    if (!(await until(() => out.includes('LOADED'), 10000))) {
      other.kill('SIGKILL');
      assert.fail('the other program did not load');
    }
    other.said = () => out;
    return other;
  }

  for (const [answered, item] of [[true, true], [false, true], [true, false], [false, false]]) it(`a request made while the hub writes the one before${item ? '' : ', only an add()'}, ${answered ? 'answered' : 'its answer lost'}: there without its receipt, once`, async () => {
    const file = path.join(dir, 'hold');
    fs.writeFileSync(file, String(root.list._server_id));
    root.sum.add(7);
    root.list.push(new Model({ id: 5, t: 't5' }));
    flush();
    assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
    assert.ok(await idle());
    gate.lose = !answered;
    root.sum.add(20);
    if (item) root.list.push(new Model({ id: 6, t: 't6' }));
    flush();
    // (the hub held that way does not always answer before it is let go: never answered then, with the same end)
    await (answered ? idle(3000) : until(() => gate.closed, 3000));
    fs.writeFileSync(`${file}.kill`, '0');
    fs.unlinkSync(file);
    assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
    gate.lose = gate.closed = false;
    await comesBack({ v: 1, sum: 28, attrs: { first: 1 }, list: count(0, item ? 7 : 6) });
  });

  it('a large request made while the hub writes the one before, a part of its models there: what it added too, once', async () => {
    const file = path.join(dir, 'hold');
    fs.writeFileSync(file, String(root.list._server_id));
    root.sum.add(7);
    root.list.push(new Model({ id: 5, t: 't5' }));
    flush();
    assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
    assert.ok(await idle());
    // the items are written with their list, now held; what goes under the root waits for the next round
    root.sum.add(20);
    for (const id of count(6, 200)) root.list.push(new Model({ id, t: `t${id}` }));
    root.add_attr('more', new Model(Object.fromEntries(count(0, 30).map((i) => [`m${i}`, i + 1]))));
    flush();
    await idle(3000);
    fs.writeFileSync(`${file}.kill`, '0');
    fs.unlinkSync(file);
    assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
    const read = await comesBack({ v: 1, sum: 28, attrs: { first: 1 }, list: count(0, 206) });
    assert.deepEqual(Object.values(read.more), count(1, 30));
  });

  it('several requests made while the hub writes the one before: all there without their receipt, once', async () => {
    const file = path.join(dir, 'hold');
    fs.writeFileSync(file, String(root.list._server_id));
    root.sum.add(7);
    root.list.push(new Model({ id: 5, t: 't5' }));
    flush();
    assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
    assert.ok(await idle());
    for (const id of [6, 7, 8]) {
      root.sum.add(id);
      root.list.push(new Model({ id, t: `t${id}` }));
      flush();
      await idle(1000);
    }
    fs.writeFileSync(`${file}.kill`, '0');
    fs.unlinkSync(file);
    assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
    await comesBack({ v: 1, sum: 29, attrs: { first: 1 }, list: count(0, 9) });
  });

  // the new models of the request: three for an item, its marker and its receipt; a block ends after 501 models
  for (const [items, blocks, what] of [
    [800, 1, 'most of its new models are not there'],
    [800, 4, 'some of its new models are not there'],
    [667, 4, 'all its new models are there with its receipt, the lists and the values it changed are not'],
  ]) {
    it(`${what}: all there, once`, async () => {
      const file = path.join(dir, 'hold');
      fs.writeFileSync(file, String(root.list._server_id));
      root.v.set(2);
      root.sum.add(7);
      root.attrs.add_attr('added', 5);
      for (const id of count(5, items)) root.list.push(new Model({ id, t: `t${id}` }));
      flush();
      assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
      assert.ok(await idle());
      fs.writeFileSync(`${file}.kill`, String(blocks));
      fs.unlinkSync(file);
      assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
      assert.match(said(), new RegExp(`test: killed after ${blocks} block`));
      await comesBack({ v: 2, sum: 8, attrs: { first: 1, added: 5 }, list: count(0, 5 + items) });
    });
  }

  it('another program adds to the same value, which ends by chance on one of here: what was lost is added, by the receipts', async () => {
    const other = await otherProgram();
    try {
      // enough models for the hub to write them in several blocks
      for (const id of count(5, 200)) root.list.push(new Model({ id, t: `t${id}` }));
      root.sum.add(1);
      flush();
      assert.ok(await idle());
      other.stdin.write('1');
      assert.ok(await until(() => root.sum.get() === 3, 5000), `the sum: ${root.sum.get()}`);
      // a request that never gets to the hub, and as much by the other program
      gate.closed = true;
      root.sum.add(3);
      flush();
      other.stdin.write('3');
      await sleep(2500);
      const ended = new Promise((resolve) => hub.proc.once('exit', resolve));
      hub.proc.kill('SIGKILL');
      await ended;
      gate.closed = false;
      await comesBack({ v: 1, sum: 9, attrs: { first: 1 }, list: count(0, 205) });
    } finally {
      other.kill('SIGKILL');
    }
  });

  it('another program adds to the same value, the receipt is there and what was added is not: added again', async () => {
    const other = await otherProgram();
    const file = path.join(dir, 'hold');
    try {
      root.sum.add(1);
      flush();
      assert.ok(await idle());
      other.stdin.write('1');
      assert.ok(await until(() => root.sum.get() === 3, 5000), `the sum: ${root.sum.get()}`);
      await sleep(2500);
      // several requests in one round (the one that has v): their receipts are anywhere in its blocks
      fs.writeFileSync(file, String(root.v._server_id));
      for (let i = 0; i < 8; i++) {
        root.sum.add(1);
        for (const id of count(5 + i * 100, 100)) root.list.push(new Model({ id, t: `t${id}` }));
        if (i === 7) root.v.set(2);
        flush();
        assert.ok(await until(() => !FileSystem.hasPendingChanges() && !FileSystem._sending_data, 5000));
      }
      assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
      assert.ok(await idle());
      fs.writeFileSync(`${file}.kill`, '3');
      fs.unlinkSync(file);
      assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
      await comesBack({ v: 2, sum: 11, attrs: { first: 1 }, list: count(0, 805) });
    } finally {
      other.kill('SIGKILL');
    }
  });

  it('a program that changes little beside one that writes much: its receipts are there and its values are not', async () => {
    const other = await otherProgram();
    const file = path.join(dir, 'hold');
    try {
      fs.writeFileSync(file, String(root.v._server_id));
      for (const id of count(5, 800)) root.list.push(new Model({ id, t: `t${id}` }));
      flush();
      other.stdin.write('small');
      assert.ok(await until(() => other.said().includes('SMALL'), 5000), 'the other program is not done');
      root.v.set(2);
      flush();
      assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
      assert.ok(await idle());
      fs.writeFileSync(`${file}.kill`, '3');
      fs.unlinkSync(file);
      assert.ok(await until(() => hub.proc.signalCode !== null, 15000), 'the hub was not killed');
      const read = await comesBack({ v: 2, sum: 1, attrs: { first: 1 }, list: count(0, 805) });
      assert.deepEqual(read.small, [6, 6, 6, 6, 6, 6, 6, 6]);
    } finally {
      other.kill('SIGKILL');
    }
  });

  it('a value another program changed, lost with the hub: not written by the one that created it with 0', async () => {
    const other = await otherProgram();
    const file = path.join(dir, 'hold');
    try {
      // enough models for the program to compare them, saved
      for (const id of count(5, 200)) root.list.push(new Model({ id, t: `t${id}` }));
      root.add_attr('zero', 0);
      flush();
      assert.ok(await idle());
      await sleep(2000);
      fs.writeFileSync(file, String(root.zero._server_id));
      other.stdin.write('zero');
      assert.ok(await until(() => root.zero.get() === 7, 5000), `zero: ${root.zero.get()}`);
      assert.ok(await until(() => said().includes('test: dump round held'), 15000), 'no round was held');
      other.kill('SIGKILL');
      const ended = new Promise((resolve) => hub.proc.once('exit', resolve));
      hub.proc.kill('SIGKILL');
      await ended;
      fs.unlinkSync(file);
      const read = await comesBack({ v: 1, sum: 1, attrs: { first: 1 }, list: count(0, 205) });
      assert.equal(read.zero, 0);
      assert.equal(root.zero.get(), 0);
    } finally {
      other.kill('SIGKILL');
    }
  });
});
