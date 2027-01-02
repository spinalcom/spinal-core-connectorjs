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

// Several programs add() to the same numbers, and the hub stops: nothing of what one of them added may be lost, nor be there
// twice. Each case has its own number, all of them changed in the same requests, around one restart. The other programs are
// commands sent to the hub (I), then real programs (addProgram.js).
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst } = require('..');
const { OwnAdds } = require('../dist/FileSystem/OwnAdds');
const { Hub, skipBefore, sleep, until, freePort } = require('./realHub');

// (a hub before 4.5.0 does not add: each program writes its whole value)
const skip = skipBefore('4.5.0');

/*
 * what another program does before (told to this one), then this one: answered, in the request that gets no answer, while
 * nothing is answered. Another program again: in the hub that stops (late), in the one that starts, before this one is back
 * (early). What is wanted, from 100. killed: the hub lost what was answered and late
 */
const add = (n) => (v) => v.add(n);
const set = (n) => (v) => v.set(n);
const CASES = {
  'nobody else': { request: add(5), wanted: 105 },
  'nobody else, more while it is away': { request: add(5), away: add(2), wanted: 107 },
  'nobody else, up then down': { answered: add(5), request: add(-5), away: add(1), wanted: 101 },
  'another one before': { before: 10, request: add(5), away: add(2), wanted: 117 },
  'another one just after': { before: 10, request: add(5), late: 20, wanted: 135 },
  'another one once the hub is back': { before: 10, request: add(5), early: 20, wanted: 135 },
  'another one, for the first time, once the hub is back': { request: add(5), early: 20, wanted: 125 },
  'another one, for the first time, as much': { request: add(5), early: 5, wanted: 110 },
  'others all the time': { before: 10, answered: add(3), request: add(5), away: add(2), late: 20, early: 30, wanted: 170 },
  'others that take out some': { before: -10, answered: add(3), request: add(5), late: -20, early: 30, wanted: 108 },
  'with decimals': { before: 0.1, request: add(0.2), away: add(0.3), early: 0.7, wanted: 101.3 },
  'then set': { before: 10, request: add(5), away: set(7), late: 20, wanted: 7 },
  'then set, then more': { before: 10, request: add(5), away: (v) => (v.set(7), v.add(1)), wanted: 8 },
  'set before': { answered: set(7), request: add(5), wanted: 12 },
};
// (the hub lost its last second: of the other programs too, it is for them to add it again)
const KILLED = {
  'nobody else': { answered: add(5), wanted: 105 },
  'nobody else, and more without an answer': { answered: add(5), request: add(3), away: add(2), wanted: 110 },
  'another one before': { before: 10, answered: add(5), request: add(3), wanted: 118 },
  'set': { answered: set(7), wanted: 7 },
  'set, then more': { answered: set(7), request: add(3), wanted: 10 },
  'then set': { before: 10, answered: add(5), request: set(7), wanted: 7 },
};

const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());
const valueOn = async (hub, id) => {
  const found = new RegExp(`FSo\\[${id}\\]\\.set\\(([^)]*)\\)`).exec(await hub.change(`l 0 ${id} `));
  return found === null ? undefined : Number(found[1]);
};

for (const [title, cases, mode] of [
  ['the hub ran the last request, its answer was lost, then it stops', CASES, 'ran'],
  ['the link is lost before the last request, then the hub stops', CASES, 'lost'],
  ['the hub stops, the last request is refused', CASES, 'stopped'],
  ['the hub is killed, it lost what it had answered last', KILLED, 'killed'],
]) {
  describe(`add() by several programs: ${title}`, { skip, timeout: 120000 }, () => {
    let dir, hub, conn, root, cut;
    const all = Object.entries(cases);
    const got = [];
    const others = (when) => {
      const commands = all.map(([, c], i) => (c[when] ? `I ${root[`c${i}`]._server_id} ${c[when]} ` : '')).join('');
      return commands && hub.change(commands);
    };
    const here = (when) => all.forEach(([, c], i) => c[when]?.(root[`c${i}`]));
    const idle = () => until(() => !FileSystem.hasPendingChanges() && conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0, 30000);

    before(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-add-'));
      hub = new Hub(dir, await freePort(), await freePort());
      await hub.start();
      conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
      const lost = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      conn._axiosInst.interceptors.request.use((config) => (cut && mode !== 'ran' ? Promise.reject(lost()) : config));
      conn._axiosInst.interceptors.response.use((response) => (cut && mode === 'ran' ? Promise.reject(lost()) : response));
      root = new Model({ told: 0 });
      all.forEach((_, i) => root.add_attr(`c${i}`, 100));
      await new Promise((resolve, reject) => spinalCore.store(conn, root, '/add', resolve, reject));
      assert.ok(await idle());
      await sleep(1500);
      // (they are followed: a number this program adds to, the changes of the others told to it)
      root.told.set(1);
      for (const n of [1, -1]) {
        all.forEach((_, i) => root[`c${i}`].add(n));
        flush();
        assert.ok(await idle());
      }
      await others('before');
      await sleep(800);
      assert.ok(await idle());
      // what a hub killed has is what it had some time ago
      const memory = path.join(dir, 'memory');
      if (mode === 'killed') {
        await sleep(3000);
        fs.cpSync(memory, `${memory}-before`, { recursive: true });
      }
      here('answered');
      flush();
      await sleep(300);
      assert.ok(await idle());
      if (mode !== 'stopped') cut = true;
      // (told is a value of its own: the hub has it when it ran that request)
      root.told.set(2);
      const stopped = mode === 'stopped' ? hub.stop() : undefined;
      if (stopped) await stopped;
      here('request');
      flush();
      await sleep(400);
      here('away');
      await sleep(200);
      if (!stopped) {
        await others('late');
        await hub.stop();
      }
      if (mode === 'killed') {
        fs.rmSync(memory, { recursive: true });
        fs.renameSync(`${memory}-before`, memory);
      }
      const { sessionsOpened } = conn.getConnectionStatus();
      await hub.start();
      if (stopped) await others('late');
      await others('early');
      cut = false;
      assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
      assert.ok(await idle());
      await sleep(1000);
      assert.ok(await idle());
      for (const [i] of all.entries()) got.push([await valueOn(hub, root[`c${i}`]._server_id), root[`c${i}`].get()]);
    });
    after(async () => {
      if (conn) conn.close();
      if (hub) await hub.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    all.forEach(([name, { wanted }], i) => {
      it(name, () => {
        assert.ok(Math.abs(got[i][0] - wanted) < 1e-9, `the hub has ${got[i][0]}, not ${wanted}`);
        assert.ok(Math.abs(got[i][1] - wanted) < 1e-9, `the program has ${got[i][1]}, not ${wanted}`);
      });
    });
  });
}

describe('add(): what was noted of a value, and a hub that is killed', () => {
  // the hub had 5 then 12, and comes back with 5: 7 are lost
  const twelve = () => {
    const adds = new OwnAdds(0);
    adds.leave(5, 1, 1000);
    adds.answered(1, 5, 1010);
    adds.leave(7, 2, 1100);
    adds.answered(2, 12, 1110);
    return adds;
  };
  const missing = (adds, value) => {
    const { missing, doubts } = adds.lacks(value, 0, true, () => false);
    return [missing, doubts.length];
  };
  it('the value of here is put back over it', () => {
    const adds = twelve();
    adds.moved(5, true);
    adds.putBack(12);
    assert.deepEqual(missing(adds, 5), [7, 0]);
  });
  it('the hub gives the newer one again', () => {
    const adds = twelve();
    adds.moved(5, true);
    adds.moved(12, true);
    assert.deepEqual(missing(adds, 5), [7, 0]);
  });
  it('the next answer is the newer one and what was added', () => {
    const adds = twelve();
    adds.moved(5, true);
    adds.leave(2, 3, 1200);
    adds.answered(3, 14, 1210);
    assert.deepEqual(missing(adds, 5), [9, 0]);
    assert.ok(adds.alone());
  });
  it('killed again before it gave its value: what the first one lost counts, however long ago', () => {
    const adds = twelve();
    adds.held(1110 - 3000);
    adds.held(9000 - 3000);
    const { missing } = adds.lacks(5, 9000 - 3000, true, () => false);
    assert.equal(missing, 7);
  });
  it('a small addition beside a large one', () => {
    const adds = new OwnAdds(1e9);
    adds.leave(1, 1, 1000);
    adds.answered(1, 1e9 + 1, 1010);
    adds.leave(1e-4, 2, 1100);
    assert.deepEqual(missing(adds, 1e9 + 1), [1e-4, 0]);
    assert.deepEqual(missing(adds, 1e9 + 1 + 1e-4), [0, 0]);
  });
  it('another program did make it smaller: the next answer tells', () => {
    const adds = twelve();
    adds.moved(5, true);
    adds.leave(2, 3, 1200);
    adds.answered(3, 7, 1210);
    assert.ok(!adds.alone());
  });
});

// Others add to the same number, before and once the hub is back: that number does not tell whether the hub ran the request
// without an answer. What else that request changed does, or not: then it did not run
describe('add(): what tells that the hub ran the request without an answer', { skip, timeout: 120000 }, () => {
  const KINDS = {
    'a value set': { made: () => 0, change: (v, n) => v.set(n), ran: true },
    'an item pushed': { made: () => new Lst([0]), change: (list, n) => list.push(new Model({ n })), ran: true },
    'an item taken out': { made: () => new Lst([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), change: (list) => list.pop(), ran: true },
    'an attribute': { made: () => new Model({ a: 0 }), change: (model, n) => model.add_attr(`b${n}`, n), ran: true },
    'a flag put up, then down: the hub has the same value, it ran or not': { made: () => 0, before: (v) => v.set(1 - v.get()), change: (v) => (v.set(1 - v.get()), v.set(1 - v.get())), ran: false },
  };
  let dir, hub, conn, root, cut;
  const idle = () => until(() => !FileSystem.hasPendingChanges() && conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0, 30000);
  const names = Object.keys(KINDS);
  let n = 0;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-told-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    const lost = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    conn._axiosInst.interceptors.request.use((config) => (cut === 'lost' ? Promise.reject(lost()) : config));
    conn._axiosInst.interceptors.response.use((response) => (cut === 'ran' ? Promise.reject(lost()) : response));
    root = new Model({ sum: 0 });
    names.forEach((name, i) => root.add_attr(`k${i}`, KINDS[name].made()));
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/told', resolve, reject));
    assert.ok(await idle());
    await sleep(1500);
  });
  after(async () => {
    if (conn) conn.close();
    if (hub) await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  names.forEach((name, i) => {
    for (const mode of KINDS[name].ran ? ['ran', 'lost'] : ['lost']) {
      it(`${name}: ${mode === 'ran' ? 'it ran' : 'it never came'}`, async () => {
        const { change, before: first = change } = KINDS[name];
        const one = root[`k${i}`];
        for (let k = 0; k < 2; k++) {
          root.sum.add(1);
          first(one, ++n);
          flush();
          assert.ok(await idle());
          const told = root.sum.get() + 10;
          await hub.change(`I ${root.sum._server_id} 10 `);
          assert.ok(await until(() => root.sum.get() === told, 10000));
        }
        const wanted = root.sum.get() + 25;
        cut = mode;
        root.sum.add(5);
        change(one, ++n);
        flush();
        await sleep(300);
        const { sessionsOpened } = conn.getConnectionStatus();
        await hub.stop();
        await hub.start();
        await hub.change(`I ${root.sum._server_id} 20 `);
        cut = undefined;
        assert.ok(await until(() => conn.getConnectionStatus().sessionsOpened > sessionsOpened, 20000));
        assert.ok(await idle());
        await sleep(500);
        assert.ok(await idle());
        assert.deepEqual([await valueOn(hub, root.sum._server_id), root.sum.get()], [wanted, wanted]);
      });
    }
  });
});

describe('add() in a program with two connections to the hub, that restarts', { skip, timeout: 240000 }, () => {
  let dir, hub, root;
  let conns = [];
  let cut;
  const names = ['a', 'b', 'c'];
  const connect = () => {
    const conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    const lost = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const refused = () => Object.assign(new Error('bad gateway'), { response: { status: 502, headers: {}, data: '' } });
    const fails = (when) => cut !== undefined && cut.when === when && (cut.only === undefined || cut.only === conn);
    conn._axiosInst.interceptors.request.use((config) => (fails('before') && config.method === 'post' ? Promise.reject(refused()) : config));
    conn._axiosInst.interceptors.response.use((response) => (fails('after') ? Promise.reject(lost()) : response));
    conns.push(conn);
    return conn;
  };
  const load = (conn) => new Promise((resolve, reject) => spinalCore.load(conn, '/two', resolve, reject));
  const idle = () => until(() => !FileSystem.hasPendingChanges() && conns.every((conn) => conn.getConnectionStatus().state === 'connected' && conn._data_to_send.length === 0), 30000);
  let made = 0;
  const more = () => {
    made++;
    for (const name of names) root[name].add(1);
    root.told.set(made);
    flush();
  };
  const right = async (what) => {
    await sleep(300);
    assert.ok(await idle());
    await sleep(700);
    assert.ok(await idle());
    for (const name of names) assert.deepEqual([await valueOn(hub, root[name]._server_id), root[name].get()], [made, made], `${name}, ${what}`);
    // (nothing they noted waits for an answer that never comes: made again at the next restart)
    for (const conn of conns) for (const [, { adds }] of conn._hub.tracked) assert.ok(adds === undefined || !adds.waits(), what);
  };
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-add2-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    root = new Model({ a: 0, b: 0, c: 0, told: 0 });
    await new Promise((resolve, reject) => spinalCore.store(connect(), root, '/two', resolve, reject));
    await load(connect());
    assert.ok(await idle());
    await sleep(1500);
  });
  after(async () => {
    for (const conn of conns) conn.close();
    await hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  for (const when of ['before', 'after']) {
    for (const only of [undefined, 0, 1]) {
      it(`what it added is there once: ${only === undefined ? 'both' : only === 0 ? 'the first' : 'the second'} without an answer, the hub ${when === 'before' ? 'did not get it' : 'ran it'}`, async () => {
        for (let round = 0; round < 3; round++) {
          for (let i = 0; i < 3; i++) {
            more();
            await sleep(60);
          }
          cut = { when, only: only === undefined ? undefined : conns[only] };
          more();
          await sleep(round * 150);
          more();
          await sleep(100);
          await hub.stop();
          more();
          await hub.start();
          more();
          // (the one the hub answers compares with it before the other one does)
          await sleep(round * 400);
          cut = undefined;
          more();
          await right(`round ${round}`);
        }
      });
    }
  }
  it('one closes with a request without an answer, another one is opened', async () => {
    for (let round = 0; round < 4; round++) {
      cut = { when: round % 2 ? 'after' : 'before' };
      more();
      await sleep(150);
      for (const conn of conns) conn.close();
      conns = [];
      cut = undefined;
      const conn = connect();
      more();
      await load(conn);
      await right(`round ${round}`);
    }
  });
});

describe('programs that add all the time, and a hub that restarts', { skip, timeout: 180000 }, () => {
  for (const [count, kill, away] of [[1, false, 0], [3, false, 0], [3, false, 4000], [1, true, 0], [3, true, 0]]) {
    it(`${count} program${count > 1 ? 's' : ''}, ${kill ? 'killed' : 'stopped'}${away ? `, back after ${away / 1000} s` : ''}`, async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-adds-'));
      const hub = new Hub(dir, await freePort(), await freePort());
      const programs = [];
      try {
        await hub.start();
        for (let i = 0; i < count; i++) {
          const child = spawn(process.execPath, [path.join(__dirname, 'addProgram.js'), String(hub.port), String(i)], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HUB_PASSWORD: hub.password } });
          const lines = [];
          require('readline').createInterface({ input: child.stdout }).on('line', (line) => lines.push(JSON.parse(line)));
          const ask = async (command) => {
            const had = lines.length;
            child.stdin.write(`${command}\n`);
            assert.ok(await until(() => lines.length > had, 60000), `program ${i}: ${command}`);
            return lines[had];
          };
          programs.push({ child, ask });
          await ask('open');
        }
        let lost = 0;
        for (let round = 0; round < 2; round++) {
          for (const { ask } of programs) await ask('start');
          await sleep(1500);
          const at = Date.now();
          if (kill) {
            const gone = new Promise((resolve) => hub.proc.once('exit', resolve));
            hub.proc.kill('SIGKILL');
            await gone;
            hub.proc = null;
          } else await hub.stop();
          await sleep(away);
          await hub.start();
          await sleep(2000);
          const ends = [];
          for (const { ask } of programs) ends.push(await ask('stop'));
          await sleep(700);
          const made = ends.reduce((sum, { adds }) => sum + adds.length, 0);
          const last = ends.reduce((sum, { adds }) => sum + adds.filter((time) => time <= at && time > at - 1200).length, 0);
          const there = await valueOn(hub, ends[0].id);
          assert.ok(there <= made - lost, `${there - made + lost} added twice, of ${made}`);
          // (what the hub had answered in its last half second, when several programs add: it may write later on a busy machine)
          assert.ok(made - lost - there <= (kill && count > 1 ? last : 0), `${made - lost - there} lost, of ${made} (${last} in the last 1.2 s)`);
          lost = made - there;
        }
      } finally {
        for (const { child } of programs) child.kill();
        await hub.stop();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});
