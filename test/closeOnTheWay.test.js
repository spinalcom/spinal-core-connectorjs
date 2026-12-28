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

// A connection closes, or gives up, with a request with changes on its way: another connection of the program to the same
// hub makes them go on, once each (HubConnection.leave). Runs the built dist.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val, Path, downloadPath } = require('..');
const { Hub, skip, sleep, until, freePort } = require('./realHub');

const isPost = (config) => /post/i.test(config.method);

describe('a connection closes with a request on its way', { skip, timeout: 300000 }, () => {
  let dir, hub, url, first, second, root, wanted, opened, giveUpHandler;
  let name;
  let made = 0;
  const errors = [];
  const onRejection = (error) => errors.push(error);
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
  const conns = () => opened.filter((conn) => !conn._hub.isClosed());
  const connect = () => {
    const conn = spinalCore.connect(url);
    opened.push(conn);
    return conn;
  };
  const load = (conn) => new Promise((resolve, reject) => spinalCore.load(conn, name, resolve, () => reject(new Error('no load'))));
  const idle = () => until(() => !FileSystem.hasPendingChanges() && FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data &&
    conns().every((conn) => conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0), 30000);
  const quiet = async () => {
    assert.ok(await idle(), 'every change is sent');
    await sleep(700);
    assert.ok(await idle());
  };
  /** what the hub has: the ids of the items of the lists, the values */
  async function read(...models) {
    const answer = await hub.change(models.map((m, i) => `l ${i} ${m._server_id} `).join(''));
    const values = new Map([...answer.matchAll(/FSo\[(\d+)\]\.set\(([^;]*)\);/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return models.map((model) => {
      if (!(model instanceof Lst)) return values.get(model._server_id);
      // "var tmp = FSo[list]; tmp.set_or_push(i, FSo[item])...; tmp.trim(n);"
      const start = answer.indexOf(`var tmp = FSo[${model._server_id}];`);
      assert.ok(start >= 0, 'the hub gives the list');
      const text = answer.slice(start, answer.indexOf('tmp.trim(', start));
      return [...text.matchAll(/set_or_push\(\d+,FSo\[(\d+)\]\)/g)].map((m) => Number(m[1]));
    });
  }
  /** an add(), a push, a new model that holds another one, a value, an item taken out */
  function change() {
    const n = wanted.made.length;
    root.sum.add(10);
    wanted.sum += 10;
    root.v.set(100 + n);
    wanted.v = 100 + n;
    const made = new Model({ n: new Val(n), inside: new Lst([n]) });
    root.list.push(root.pool[n]);
    root.list.push(made);
    root.list.remove_ref(root.pool[20 + n]);
    wanted.list = wanted.list.filter((item) => item !== root.pool[20 + n]).concat(root.pool[n], made);
    root.made.push(made);
    wanted.made.push(made);
    return made;
  }
  /** the program and the hub have what the changes give, once each and in order; the program follows the hub */
  async function check() {
    await quiet();
    const items = Array.from(root.list);
    assert.ok(items.length === wanted.list.length && items.every((item, i) => item === wanted.list[i]), 'the list here');
    assert.equal(root.sum.get(), wanted.sum);
    const [sum, v, list, made] = await read(root.sum, root.v, root.list, root.made);
    assert.deepEqual([sum, v], [wanted.sum, wanted.v], 'the values on the hub');
    assert.deepEqual(list, wanted.list.map((item) => item._server_id), 'the list on the hub');
    assert.deepEqual(made, wanted.made.map((item) => item._server_id), 'the new models on the hub');
    // what another program changes comes, in the new models too
    const last = wanted.made[wanted.made.length - 1];
    await hub.change(`C ${root.v._server_id} -7 C ${last.n._server_id} -8 `);
    assert.ok(await until(() => root.v.get() === -7 && last.n.get() === -8, 5000), 'a change of another program comes');
    const [n] = await read(wanted.made[0].n);
    assert.equal(n, wanted.made.length === 1 ? -8 : 0, 'the content of a new model');
    assert.deepEqual(errors, []);
  }
  /** the POST requests of a connection wait before they leave (out), or their answers do (back), until open() */
  function hold(conn, side) {
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    const held = { open, posts: 0, ended: false };
    const wait = async (value, config) => {
      if (!isPost(config) || held.ended) return value;
      held.posts++;
      await gate;
      return value;
    };
    if (side === 'out') conn._axiosInst.interceptors.request.use((config) => wait(config, config));
    else conn._axiosInst.interceptors.response.use((answer) => wait(answer, answer.config));
    held.open = () => ((held.ended = true), open());
    return held;
  }
  /** the answers of a connection to its next `times` POST are lost: the hub ran them, the network failed */
  function cutAnswers(conn, times) {
    const cut = { times: 0 };
    conn._axiosInst.interceptors.response.use((answer) => {
      if (!isPost(answer.config) || cut.times >= times) return answer;
      cut.times++;
      throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET', config: answer.config });
    });
    return cut;
  }
  /** the commands the hub was sent by this program, with their content (text or binary) */
  function count(conn) {
    const sent = { posts: 0 };
    conn._axiosInst.interceptors.request.use((config) => (isPost(config) && sent.posts++, config));
    return sent;
  }

  // (one hub for all: a program that used several loads nothing back)
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-closing-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    url = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
  });
  after(async () => {
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    name = `/closing-${++made}`;
    errors.length = 0;
    opened = [];
    giveUpHandler = FileSystem.onConnectionError;
    process.on('unhandledRejection', onRejection);
    first = connect();
    root = new Model({ sum: 0, v: 0, list: new Lst(), made: new Lst(), pool: new Lst(Array.from({ length: 40 }, (_, i) => 1000 + i)) });
    for (let i = 20; i < 30; i++) root.list.push(root.pool[i]);
    await new Promise((resolve, reject) => spinalCore.store(first, root, name, resolve, reject));
    wanted = { sum: 0, v: 0, list: Array.from(root.list), made: [] };
    second = connect();
    assert.equal(await load(second), root);
    await quiet();
  });
  afterEach(async () => {
    process.off('unhandledRejection', onRejection);
    FileSystem.onConnectionError = giveUpHandler;
    for (const conn of opened) conn.close();
  });

  it('the hub did not get it yet: its changes, and those another program made meanwhile', async () => {
    const out = hold(first, 'out');
    change();
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    first.close();
    // (made after it closed)
    change();
    assert.equal(FileSystem.hasPendingChanges(), true);
    await sleep(300);
    if (second._hub_has('add')) {
      // (a hub before 4.5 has a value written whole: the last one stays)
      await hub.change(`C ${root.sum._server_id} 5 `);
      wanted.sum += 5;
    }
    out.open();
    await check();
  });

  it('the hub ran it, its answer is lost: nothing is made twice', async () => {
    let lose;
    const lost = new Promise((_resolve, reject) => (lose = () => reject(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))));
    let answers = 0;
    first._axiosInst.interceptors.response.use((answer) => (isPost(answer.config) && ++answers === 1 ? lost : answer));
    change();
    flush();
    assert.ok(await until(() => answers === 1, 5000));
    // (the answer is on its way when it closes, then the network fails)
    first.close();
    lose();
    change();
    await check();
    assert.equal(answers, 2, 'the same request again, answered');
  });

  it('the hub ran it, its answers are lost for a while: nothing is made twice', async () => {
    const cut = cutAnswers(first, 3);
    change();
    flush();
    first.close();
    change();
    await check();
    // (one of the questions goes by the way of the other connection)
    assert.ok(cut.times >= 2, String(cut.times));
  });

  it('it closes, and another one opens at once', async () => {
    second.close();
    await quiet();
    change();
    flush();
    first.close();
    first = connect();
    assert.equal(await load(first), root);
    change();
    await check();
  });

  it('it closes with no other connection, one opens a moment later', async () => {
    second.close();
    await quiet();
    for (const side of ['out', 'back']) {
      const held = hold(first, side);
      change();
      flush();
      assert.ok(await until(() => held.posts === 1, 5000));
      first.close();
      held.open();
      assert.equal(FileSystem.hasPendingChanges(), false, 'no connection is open');
      await sleep(400);
      // (changed while no connection was open)
      change();
      await sleep(400);
      first = connect();
      assert.equal(await load(first), root);
      await quiet();
      assert.equal(root.made.length, wanted.made.length);
    }
    await check();
  });

  it('both close: nothing more is sent, no error; a connection made later sends it', async () => {
    const out = hold(first, 'out');
    change();
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    const posts = [count(first), count(second)];
    first.close();
    second.close();
    out.open();
    await sleep(2500);
    assert.deepEqual(posts.map((sent) => sent.posts), [0, 0]);
    assert.equal(FileSystem.hasPendingChanges(), false);
    assert.deepEqual(errors, []);
    first = connect();
    await check();
  });

  it('the last one closes with nothing on its way: no send is planned', async () => {
    change();
    await quiet();
    second.close();
    FileSystem._send_data_to_hub_debounced.cancel();
    first.close();
    let sends = 0;
    const real = FileSystem._changes_takers;
    FileSystem._changes_takers = () => (sends++, real.call(FileSystem));
    try {
      FileSystem._send_data_to_hub_debounced.flush();
    } finally {
      FileSystem._changes_takers = real;
    }
    assert.equal(sends, 0);
  });

  it('both close: the program ends by itself', async () => {
    const code = `
      const { spinalCore, FileSystem } = require(${JSON.stringify(path.join(__dirname, '..'))});
      const url = process.argv[1];
      const first = spinalCore.connect(url), second = spinalCore.connect(url);
      // (as a hub that does not number the requests)
      if (process.argv[4]) for (const conn of [first, second]) {
        const has = conn._hub_has;
        conn._hub_has = function (feature) { return feature !== 'request-ids' && has.call(this, feature); };
      }
      const load = (conn) => new Promise((resolve, reject) => spinalCore.load(conn, process.argv[3], resolve, reject));
      (async () => {
        const root = await load(first);
        await load(second);
        first._axiosInst.interceptors.request.use((config) => new Promise((resolve) => setTimeout(resolve, 200, config)));
        root.sum.add(1);
        FileSystem._have_model_changed_debounced.flush();
        FileSystem._send_data_to_hub_debounced.flush();
        first.close();
        setTimeout(() => (second.close(), console.log('closed')), Number(process.argv[2]));
      })();`;
    for (const [wait, old] of [[0, ''], [700, ''], [50, 'old']]) {
      const child = spawn(process.execPath, ['-e', code, url, String(wait), name, old], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (data) => (out += data));
      child.stderr.on('data', (data) => (err += data));
      const ended = new Promise((resolve) => child.once('exit', resolve));
      assert.ok(await until(() => /closed/.test(out), 15000), out + err);
      const closedAt = Date.now();
      const killer = setTimeout(() => child.kill('SIGKILL'), 15000);
      assert.equal(await ended, 0, out + err);
      clearTimeout(killer);
      assert.ok(Date.now() - closedAt < 5000, `it ended ${Date.now() - closedAt} ms after`);
      assert.equal(err, '');
      // (closed at once, the request may not have left: with one more second, the other connection had it sent)
      const [sum] = await read(root.sum);
      if (wait > 500) assert.ok(sum >= 1, `sum ${sum}`);
    }
  });

  it('the hub is away meanwhile, then starts again', async () => {
    change();
    await quiet();
    // (the hub writes its database every 2 s)
    await sleep(4500);
    await hub.stop();
    change();
    flush();
    await sleep(700);
    first.close();
    change();
    await sleep(500);
    await hub.start();
    await check();
  });

  it('the hub stops with the request, the connection closes, the hub starts again', async () => {
    change();
    await quiet();
    await sleep(4500);
    const out = hold(first, 'out');
    change();
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    first.close();
    await hub.stop();
    out.open();
    await sleep(300);
    await hub.start();
    await check();
  });

  it('it gives up with the request on its way', async () => {
    const codes = [];
    FileSystem.onConnectionError = (code) => codes.push(code);
    const out = hold(first, 'out');
    change();
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    first._hub.giveUp(2);
    change();
    await sleep(200);
    out.open();
    await check();
    assert.deepEqual(codes, [2]);
  });

  it('the file of a new model goes too', async () => {
    const out = hold(first, 'out');
    const content = Buffer.from('what the file has');
    const file = new Path(content);
    const made = change();
    made.add_attr({ file });
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    first.close();
    out.open();
    await check();
    assert.ok(await until(() => file._server_id > 0 && file.remaining.get() === 0, 10000), 'the file is sent');
    assert.equal(Buffer.from(await downloadPath(file, {}, second)).toString(), content.toString());
  });

  it('the hub does not know its session anymore: the changes go through the other one, compared', async () => {
    // (what this hub answers to a session it does not know)
    const refusal = await first._axiosInst.post(`http://127.0.0.1:${hub.port}/sceen/_`, 's 424242 E ', { responseType: 'text' }).then(() => null, (error) => error);
    assert.ok(refusal !== null && refusal.response !== undefined);
    let refused = 0;
    first._axiosInst.interceptors.request.use(async (config) => {
      if (!isPost(config)) return config;
      await sleep(300);
      refused++;
      throw refusal;
    });
    change();
    flush();
    await sleep(100);
    first.close();
    change();
    // another program pushes meanwhile
    await sleep(100);
    const [before] = await read(root.list);
    await hub.change(`N 1 Val C 1 77 C ${root.list._server_id} ${before.join(',')},1 `);
    await quiet();
    assert.ok(refused > 0);
    // (its item is there too; before the ones of here, or after: a hub before 4.5 is sent whole lists)
    const theirs = Array.from(root.list).filter((item) => wanted.list.indexOf(item) < 0);
    assert.deepEqual(theirs.map((item) => item.get()), [77]);
    wanted.list.splice(root.list.indexOf(theirs[0]), 0, theirs[0]);
    await check();
  });

  it('a hub that does not number the requests: the answer is waited for', async () => {
    for (const conn of [first, second]) {
      const has = conn._hub_has;
      conn._hub_has = function (feature) {
        return feature !== 'request-ids' && has.call(this, feature);
      };
    }
    const out = hold(first, 'out');
    change();
    flush();
    assert.ok(await until(() => out.posts === 1, 5000));
    first.close();
    change();
    await sleep(200);
    out.open();
    await check();
  });

  it('the answer of a hub that does not number the requests is lost: compared with what the hub has', async () => {
    for (const conn of [first, second]) {
      const has = conn._hub_has;
      conn._hub_has = function (feature) {
        return feature !== 'request-ids' && has.call(this, feature);
      };
    }
    // (it cannot be told that the hub made a new model: none here)
    const cut = cutAnswers(first, 1);
    for (const n of [0, 1]) {
      root.sum.add(10);
      wanted.sum += 10;
      root.v.set(100 + n);
      wanted.v = 100 + n;
      root.list.push(root.pool[n]);
      root.list.remove_ref(root.pool[20 + n]);
      wanted.list = wanted.list.filter((item) => item !== root.pool[20 + n]).concat(root.pool[n]);
      flush();
      if (n === 0) first.close();
    }
    await quiet();
    assert.equal(cut.times, 1);
    wanted.made.push(new Model({ n: new Val(0) }));
    root.made.push(wanted.made[0]);
    await check();
  });

  it('it closes while its changes wait for the state of the hub', async () => {
    change();
    assert.ok(await idle());
    // its session is refused, it opens a new one: what it loads back does not come yet
    const told = FileSystem.onConnectionStateChange;
    let out;
    FileSystem.onConnectionStateChange = (status, conn) => {
      if (conn === first && status.state === 'resyncing' && out === undefined) out = hold(first, 'out');
    };
    try {
      first._session_num = '424242424242';
      void load(first);
      assert.ok(await until(() => out !== undefined && out.posts > 0, 45000));
    } finally {
      FileSystem.onConnectionStateChange = told;
    }
    assert.ok(first._hub.isHolding());
    change();
    await sleep(200);
    if (first._hub_has('add')) {
      const [sum] = await read(root.sum);
      await hub.change(`C ${root.sum._server_id} ${sum + 1000} `);
      wanted.sum += 1000;
    }
    first.close();
    out.open();
    change();
    await check();
  });

  it('a page closes: the browser asks while the changes of a closed connection are not saved', async () => {
    const before = FileSystem.confirm_close;
    FileSystem.confirm_close = true;
    try {
      const out = hold(first, 'out');
      change();
      flush();
      assert.ok(await until(() => out.posts === 1, 5000));
      first.close();
      let asked = 0;
      const event = { preventDefault: () => asked++ };
      assert.equal(FileSystem._on_before_unload(event), true);
      assert.equal(asked, 1);
      out.open();
      await quiet();
      assert.equal(FileSystem._on_before_unload(event), false);
    } finally {
      FileSystem.confirm_close = before;
    }
    await check();
  });
});
