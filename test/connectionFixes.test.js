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

// The connection without a hub: the errors found by the review of 2026-12-22 (changes written again and again within
// the replay window, changes never sent while they keep coming, error answers read as bytes, callbacks kept for ever,
// the exit code of a program that gives up). Runs the built dist.

const { describe, it, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const C = require('..');
const { FileSystem, Model, Val } = C;
const HC = require('../dist/FileSystem/HubConnection');
const { debounced } = require('../dist/Utils/debounced');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
after(() => FileSystem._objects_to_send.clear());

// applies answers of the hub, without one
const applier = Object.create(FileSystem.prototype);
const apply = (...lines) =>
  applier.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
// ids like the ones of the hub: multiples of 16 above 2^32
let lastId = 0x7f4a00000000;
const newId = () => (lastId += 16);

/** n Val the hub knows */
function hubVals(n) {
  const ids = [];
  const lines = [];
  for (let i = 0; i < n; i++) {
    ids.push(newId());
    lines.push(`_w(${ids[i]},"Val");`);
  }
  apply(...lines);
  return ids.map((id) => FileSystem._models.get(id));
}

/** registers inst as a connection of the program (a small number, as the real ones: for...in is slow on a sparse object) */
function register(inst) {
  let k = 0;
  while (FileSystem._insts[k] !== undefined) k++;
  FileSystem._insts[k] = inst;
  return k;
}

/** runs f with a connection that sends nothing: its hooks (the changes it tracks for the replay) are live */
async function withConnection(f) {
  const fs = Object.create(FileSystem.prototype);
  Object.assign(fs, { _protocol: 'http:', _url: '127.0.0.1', _port: 1, _home_dir: '/', _session_num: 1234, _data_to_send: '', _num_inst: 0 });
  fs._hub_version = [4, 2, 18];
  fs._hub_features = [];
  fs._hub = new HC.HubConnection(fs, 'u', 'p');
  const saved = [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced];
  const quiet = Object.assign(() => undefined, { cancel() {}, flush() {} });
  FileSystem._have_model_changed_debounced = quiet;
  FileSystem._send_data_to_hub_debounced = quiet;
  const k = register(fs);
  try {
    await f(fs);
  } finally {
    delete FileSystem._insts[k];
    [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced] = saved;
    FileSystem._objects_to_send.clear();
  }
}

describe('the changes kept for the replay', () => {
  it('writing the same values again within the window costs the same at each cycle (it grew: 85 µs per set() at 100,000)', () =>
    withConnection(async (fs) => {
      const n = 60000;
      const vals = hubVals(n);
      const cycle = (c) => {
        fs._hub.answeredAt = Date.now(); // the hub answered the previous batch
        const started = process.hrtime.bigint();
        for (let i = 0; i < n; i++) vals[i].set(c * 1000 + i + 0.5);
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        FileSystem._objects_to_send.clear(); // the batch leaves
        return ms;
      };
      // the first cycle also keeps the state each value had: the next ones take a third of it (they took 6 to 10 times
      // longer, and more at each cycle)
      const first = cycle(1);
      const later = [cycle(2), cycle(3), cycle(4), cycle(5)];
      assert.ok(Math.max(...later) < 3 * first, `first cycle ${first.toFixed(0)} ms, the next ones ${later.map((ms) => ms.toFixed(0)).join(', ')} ms`);
      assert.equal(fs._hub.recentChanges.size, n);
    }));

  it('a change older than the window is forgotten once the hub answered, one made since is kept', () =>
    withConnection(async (fs) => {
      const hub = fs._hub;
      const [a, b, c] = hubVals(3);
      mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
      try {
        hub.answeredAt = Date.now();
        a.set(1);
        b.set(1);
        assert.equal(hub.recentChanges.size, 2);
        assert.equal(hub.tracked.size, 2);
        // the hub does not answer: nothing is forgotten, however long
        mock.timers.tick(60000);
        c.set(1);
        assert.equal(hub.recentChanges.size, 3);
        // it answers: the changes older than the window go at the next change
        hub.answeredAt = Date.now();
        mock.timers.tick(FileSystem.replay_window + 2000);
        hub.answeredAt = Date.now();
        b.set(2);
        assert.deepEqual([...hub.recentChanges.keys()], [b]);
        assert.deepEqual([...hub.tracked.keys()], [b]);
        assert.equal(hub.recentChanges.get(b), Date.now());
      } finally {
        mock.timers.reset();
      }
    }));
});

describe('a model changed shortly before a restart of the hub, then again once the hub is back', () => {
  it('keeps its last value when the state of the hub comes after the answer of its batch (it went back to the one before)', () =>
    withConnection(async (fs) => {
      const hub = fs._hub;
      const [v] = hubVals(1);
      const answer = (value) =>
        fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n_w(${v._server_id},"Val");\nFSo[${v._server_id}].set(${value});\n`);
      const written = () => {
        hub.onWritten(v);
        FileSystem._objects_to_send.delete(v.model_id);
      };
      const log = console.log;
      console.log = () => undefined;
      try {
        answer(10);
        hub.answeredAt = Date.now();
        // a change, written and answered, shortly before the hub restarts
        v.set(11);
        written();
        // a new session: the model waits for the state of the hub, to send its change again if the hub lost it
        hub.droppedSessionAnsweredAt = hub.answeredAt;
        hub.holdRecentChanges();
        assert.equal(hub.isHolding(), true);
        hub.resyncing = true;
        // changed again, written with the batch of the loads, which the hub answers
        v.set(12);
        written();
        hub.applyResponse(null, hub.tick);
        // the state of the hub comes after (through the long poll): the value it was just sent
        answer(12);
        assert.equal(hub.isHolding(), false);
        assert.equal(v.get(), 12, 'the last value');
        assert.equal(FileSystem._objects_to_send.has(v.model_id), false, 'nothing to send again');
        // the same, the hub having lost everything: the last value is sent again, not the one before
        v.set(13);
        written();
        hub.holdRecentChanges();
        v.set(14);
        written();
        hub.applyResponse(null, hub.tick);
        answer(10);
        assert.equal(v.get(), 14, 'the last value, the hub lost it');
        assert.equal(FileSystem._objects_to_send.has(v.model_id), true, 'sent again');
      } finally {
        console.log = log;
      }
    }));
});

describe('a change made while the models are loaded back, answered before the long poll brings their state', () => {
  // the state of a load the hub wrote before the change reached it, through a long poll that left before the change:
  // the change was answered (its protection was dropped) before the push was applied, the push put the old value
  // back in the program while the hub kept the new one (flaky-ts6.md, resync-fix.md)
  const quietly = async (f) => {
    const log = console.log;
    console.log = () => undefined;
    try {
      await f();
    } finally {
      console.log = log;
    }
  };
  /** a long poll of hub whose answer the test gives: resolve(text) */
  function stubPoll(hub) {
    let resolve;
    const answer = new Promise((r) => (resolve = r));
    hub.request = (method) => (method === 'get' ? answer : Promise.reject(new Error('no hub')));
    hub.fs._waiting_shares = [];
    return (lines) => resolve(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
  }

  it('keeps the change: the push carries the state of before it', () =>
    withConnection((fs) =>
      quietly(async () => {
        const hub = fs._hub;
        const [v, w] = hubVals(2);
        apply(`FSo[${v._server_id}].set(10);`, `FSo[${w._server_id}].set(20);`);
        // a new session loads the models back: the long poll leaves, the hub writes the state of the loads into it
        hub.resyncing = true;
        hub.ackedTick = 0;
        const answer = stubPoll(hub);
        const polled = hub.pollChannel();
        await sleep(0);
        // changed meanwhile, the batch carrying the change leaves and the hub answers it
        v.set(11);
        FileSystem._objects_to_send.delete(v.model_id);
        hub.applyResponse(null, hub.tick);
        // then the long poll brings what the hub wrote before: the loaded state, from before the change
        answer([`FSo[${v._server_id}].set(10);`, `FSo[${w._server_id}].set(21);`]);
        const { data, afterEval } = await polled;
        fs.make_channel_eval(data, afterEval());
        assert.equal(v.get(), 11, 'the change made here, which the hub has');
        // a model not changed here takes the state of the hub
        assert.equal(w.get(), 21);
      })
    ));

  it('a value put back here by the hub is not sent again over the last one written here, which the hub has', () =>
    withConnection((fs) =>
      quietly(async () => {
        const hub = fs._hub;
        const [v, w] = hubVals(2);
        const answer = (...lines) => fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
        const written = (m) => {
          hub.onWritten(m);
          FileSystem._objects_to_send.delete(m.model_id);
        };
        answer(`FSo[${v._server_id}].set(10);`, `FSo[${w._server_id}].set(20);`);
        hub.answeredAt = Date.now();
        // written here, then an older state of the hub put back over it (the hub kept the last one)
        v.set(11);
        written(v);
        v.set(12);
        written(v);
        answer(`FSo[${v._server_id}].set(11);`);
        // the hub restarts: the model waits for its state
        hub.droppedSessionAnsweredAt = hub.answeredAt;
        // w: written, the hub lost it (it has the state of before): sent again, as before
        w.set(21);
        written(w);
        hub.holdRecentChanges();
        hub.resyncing = true;
        // (the state of a model the hub sends: _w then its value)
        answer(`_w(${v._server_id},"Val");`, `FSo[${v._server_id}].set(12);`, `_w(${w._server_id},"Val");`, `FSo[${w._server_id}].set(20);`);
        assert.equal(hub.isHolding(), false);
        assert.equal(v.get(), 12, 'the state of the hub, the last one written here');
        assert.equal(FileSystem._objects_to_send.has(v.model_id), false, 'the older state is not sent again');
        assert.equal(w.get(), 21, 'a change the hub lost');
        assert.equal(FileSystem._objects_to_send.has(w.model_id), true, 'sent again');
      })
    ));

  it('a numbered push newer than the change (another program) wins, an older one or a load does not', () =>
    withConnection((fs) =>
      quietly(async () => {
        const hub = fs._hub;
        const ids = [newId(), newId(), newId()];
        apply(...ids.map((id) => `_w(${id},"Str");`), ...ids.map((id) => `FSo[${id}].set("a");`));
        const [newer, older, load] = ids.map((id) => FileSystem._models.get(id));
        fs._hub_version = [4, 7, 1];
        hub.resyncing = true;
        hub.ackedTick = 0;
        let resolve;
        const polledAnswer = new Promise((r) => (resolve = r));
        hub.request = (method) => (method === 'get' ? polledAnswer : Promise.reject(new Error('no hub')));
        fs._waiting_shares = [];
        const polled = hub.pollChannel();
        await sleep(0);
        for (const m of [newer, older, load]) {
          m.set('mine');
          FileSystem._objects_to_send.delete(m.model_id);
        }
        // the hub answers the batch: it numbers the changes 100
        hub.applyResponse(null, hub.tick);
        for (const id of ids) hub.order.changeAnswered(id, 100);
        // a change of another program numbered after it, a push written before it, the state of a load (no number)
        const bytes = [1];
        const uv = (v) => {
          let n = BigInt(v);
          do {
            let b = Number(n & 0x7fn);
            n >>= 7n;
            if (n) b |= 0x80;
            bytes.push(b);
          } while (n);
        };
        const text = (id, t) => {
          bytes.push(4);
          uv(id);
          uv(Buffer.byteLength(t));
          bytes.push(...Buffer.from(t));
        };
        const seq = (id, n) => {
          bytes.push(15);
          uv(id);
          uv(n);
        };
        seq(ids[0], 105);
        text(ids[0], 'theirs');
        seq(ids[1], 99);
        text(ids[1], 'old');
        text(ids[2], 'old');
        resolve({ format: 'binary', data: Uint8Array.from(bytes) });
        const { data, afterEval } = await polled;
        fs.make_channel_eval(data, afterEval());
        assert.deepEqual([newer.get(), older.get(), load.get()], ['theirs', 'mine', 'mine']);
        assert.equal(FileSystem._objects_to_send.has(newer.model_id), false, 'the newer change of the hub is not overwritten');
      })
    ));

  it('a long poll that left after the answer brings the state of the hub, the change in it', () =>
    withConnection((fs) =>
      quietly(async () => {
        const hub = fs._hub;
        const [v] = hubVals(1);
        apply(`FSo[${v._server_id}].set(10);`);
        hub.resyncing = true;
        hub.ackedTick = 0;
        v.set(11);
        FileSystem._objects_to_send.delete(v.model_id);
        hub.applyResponse(null, hub.tick);
        // another program changed the model after this change reached the hub: the hub's value wins
        const answer = stubPoll(hub);
        const polled = hub.pollChannel();
        await sleep(0);
        answer([`FSo[${v._server_id}].set(12);`]);
        const { data, afterEval } = await polled;
        fs.make_channel_eval(data, afterEval());
        assert.equal(v.get(), 12);
        assert.equal(FileSystem._objects_to_send.has(v.model_id), false, 'nothing sent back');
      })
    ));
});

describe('the delays before the changes are sent', () => {
  // the mocked clock jumps to the end of a tick before it runs the timers due: small steps
  const advance = (ms) => {
    for (let t = 0; t < ms; t += 10) mock.timers.tick(Math.min(10, ms - t));
  };
  it('debounced: runs once the calls stop, and at the latest maxWait after the first; from a timer only', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5000 });
    try {
      const runs = [];
      let [wait, maxWait] = [250, 1000];
      const d = debounced(() => runs.push(Date.now() - 5000), () => wait, () => maxWait);
      for (let t = 0; t < 3000; t += 100) {
        d();
        advance(100);
      }
      assert.deepEqual(runs, [1000, 2000, 3000]);
      advance(1000);
      assert.equal(runs.length, 3);
      // no limit: only once the calls stopped
      maxWait = 0;
      runs.length = 0;
      for (let t = 0; t < 3000; t += 100) {
        d();
        advance(100);
      }
      assert.equal(runs.length, 0);
      advance(250);
      assert.deepEqual(runs, [4000 + 2900 + 250]);
      // one call: after wait; never inside the call
      runs.length = 0;
      maxWait = 1000;
      d();
      assert.equal(runs.length, 0);
      advance(249);
      assert.equal(runs.length, 0);
      advance(1);
      assert.equal(runs.length, 1);
      // a task longer than maxWait: nothing runs inside the calls
      runs.length = 0;
      d();
      mock.timers.setTime(Date.now() + 5000);
      d();
      d();
      assert.equal(runs.length, 0);
      mock.timers.tick(1);
      assert.equal(runs.length, 1);
      // cancel and flush
      d();
      d.cancel();
      advance(2000);
      assert.equal(runs.length, 1);
      assert.equal(d.flush(), undefined);
      d();
      d.flush();
      assert.equal(runs.length, 2);
      advance(2000);
      assert.equal(runs.length, 2);
      // the delays are read at each call
      wait = 10;
      d();
      advance(10);
      assert.equal(runs.length, 3);
    } finally {
      mock.timers.reset();
    }
  });

  it('changes every 100 ms for 3 s are sent about every second (nothing left before they stopped)', () => {
    const [v] = hubVals(1);
    const sendChan = FileSystem._send_chan;
    const sent = [];
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    FileSystem._send_chan = () => sent.push(Date.now());
    try {
      assert.equal(FileSystem.change_delay, 250);
      assert.equal(FileSystem.change_max_delay, 1000);
      for (let t = 0; t < 3000; t += 100) {
        v.set(t + 1);
        advance(100);
      }
      assert.deepEqual(sent, [1000, 2000, 3000]);
      // the options of the program: no limit, as before
      FileSystem.change_max_delay = 0;
      sent.length = 0;
      for (let t = 0; t < 3000; t += 100) {
        v.set(-t - 1);
        advance(100);
      }
      assert.deepEqual(sent, []);
      advance(150);
      assert.deepEqual(sent, [6150]);
      // a shorter wait
      FileSystem.change_delay = 4;
      sent.length = 0;
      v.set(0.5);
      advance(4);
      assert.equal(sent.length, 1);
    } finally {
      FileSystem.change_delay = 250;
      FileSystem.change_max_delay = 1000;
      FileSystem._send_chan = sendChan;
      FileSystem._have_model_changed_debounced.cancel();
      mock.timers.reset();
      FileSystem._objects_to_send.clear();
    }
  });

  it('commands every 10 ms leave about every 100 ms (the request waited for a pause of 20 ms)', async () => {
    // an instance that counts the requests
    let requests = 0;
    const inst = {
      _hub: { acceptsChanges: () => false, isDeferring: () => true, isClosed: () => false },
      _send_data_to_hub_instance: () => {
        requests++;
        return Promise.resolve();
      },
    };
    const fs = Object.create(FileSystem.prototype);
    fs._data_to_send = '';
    const k = register(inst);
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    try {
      assert.equal(FileSystem.send_delay, 20);
      assert.equal(FileSystem.send_max_delay, 100);
      for (let t = 0; t < 500; t += 10) {
        fs.send('E ');
        advance(10);
        await Promise.resolve();
      }
      assert.equal(requests, 5);
    } finally {
      FileSystem._send_data_to_hub_debounced.cancel();
      mock.timers.reset();
      delete FileSystem._insts[k];
    }
  });
});

if (HC.classify) {
  describe('an error answer of the hub read as bytes', () => {
    const bytes = (text) => new TextEncoder().encode(text);
    const arrayBuffer = (text) => {
      const b = bytes(text);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    };
    const error = (status, data) => ({ response: { status, data } });
    const internal = "An error occurred: 'internal error'";

    it('is recognised from an ArrayBuffer (a browser), a Buffer (Node), a view or a text', () => {
      for (const body of [arrayBuffer, (t) => Buffer.from(t), bytes, (t) => t]) {
        assert.equal(HC.classify(error(500, body(internal))), 'hub_error');
        assert.equal(HC.classify(error(500, body('<html>Proxy Error</html>'))), 'http');
        assert.equal(HC.classify(error(500, body('500 wrapping 401 Unauthorized'))), 'rejected');
        assert.equal(HC.describe(error(400, body('unknown command Z'))), 'HTTP 400 unknown command Z');
        assert.equal(HC.describe(error(400, body('<html>Bad Request</html>'))), 'HTTP 400');
      }
      assert.equal(HC.classify(error(401, arrayBuffer(''))), 'rejected');
      assert.equal(HC.classify(error(400, undefined)), 'malformed');
      assert.equal(HC.classify(error(413, null)), 'too_large');
      assert.equal(HC.classify({}), 'unreachable');
      assert.equal(HC.describe(error(502, arrayBuffer('x'))), 'HTTP 502');
      assert.equal(HC.errorText(arrayBuffer('é ✓')), 'é ✓');
      assert.equal(HC.errorText(undefined), '');
    });
  });
}

describe('loads', () => {
  const conn = () => {
    const fs = Object.create(FileSystem.prototype);
    fs.sent = [];
    fs.send = (cmd) => fs.sent.push(cmd);
    return fs;
  };
  const withoutChannel = async (f) => {
    const sendChan = FileSystem._send_chan;
    FileSystem._send_chan = () => {};
    try {
      await f();
    } finally {
      FileSystem._send_chan = sendChan;
    }
  };

  it('the callback of a load is forgotten once called (one was kept per load, for ever)', () =>
    withoutChannel(async () => {
      const fs = conn();
      const before = Object.keys(FileSystem._callbacks).length;
      const ids = [];
      const got = [];
      for (let i = 0; i < 50; i++) {
        ids.push(newId());
        fs.load_ptr(ids[i], (m, err) => got.push([m, err]));
      }
      const promised = fs.load_ptr(newId());
      const missing = fs.load_ptr(newId(), (m, err) => got.push(['missing', m, err]));
      const byPath = fs.load('/a/b', (m, err) => got.push(['path', m]));
      assert.equal(fs.sent.length, 53);
      assert.equal(Object.keys(FileSystem._callbacks).length, before + 53);
      const cb = (cmd) => Number(/^[lL] (\d+) /.exec(cmd)[1]);
      const idOf = (cmd) => Number(/^l \d+ (\d+) /.exec(cmd)[1]);
      const lines = [];
      for (const cmd of fs.sent.slice(0, 51)) lines.push(`_w(${idOf(cmd)},"Val");`, `_c.push([${cb(cmd)},${idOf(cmd)},false]);`);
      lines.push(`_c.push([${cb(fs.sent[51])},0,true]);`);
      lines.push(`_c.push([${cb(fs.sent[52])},${idOf(fs.sent[0])},false]);`);
      apply(...lines);
      assert.equal(got.length, 52);
      assert.equal(got[0][0], FileSystem._models.get(ids[0]));
      assert.equal((await promised)._server_id, idOf(fs.sent[50]));
      assert.equal(Object.keys(FileSystem._callbacks).length, before);
      // an answer sent again calls nothing
      apply(`_c.push([${cb(fs.sent[0])},${idOf(fs.sent[0])},false]);`);
      assert.equal(got.length, 52);
    }));

  it('load_ptr with a callback, of a model in memory or of 0, works where there is no setImmediate (a browser)', async () => {
    const fs = conn();
    const [known] = hubVals(1);
    const immediate = globalThis.setImmediate;
    const got = [];
    delete globalThis.setImmediate;
    try {
      assert.equal(typeof setImmediate, 'undefined');
      fs.load_ptr(known._server_id, (m) => got.push(m));
      fs.load_ptr(0, (m) => got.push(m));
      assert.equal(got.length, 0, 'called later, as before');
    } finally {
      globalThis.setImmediate = immediate;
    }
    await sleep(20);
    assert.deepEqual(got, [known, undefined]);
    // and with it, as before
    fs.load_ptr(known._server_id, (m) => got.push(m));
    await sleep(20);
    assert.equal(got.length, 3);
    assert.equal(fs.sent.length, 0);
  });
});

describe('a Node program that gives up on the hub', () => {
  it('ends with exit code 1 (it was 0: a container restarting on failure left it stopped)', () => {
    const code = `
      const { FileSystem } = require(${JSON.stringify(path.join(__dirname, '..'))});
      FileSystem.onConnectionError(4);
      setTimeout(() => {}, 5000);
    `;
    const run = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 30000 });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /Disconnected from the server/);
  });
});

if (C.TimeSeries) {
  describe('values added to a time series that could not be queued', () => {
    it('are tried again, and add() resolves once they are queued (it resolved with the values left behind)', async () => {
      assert.equal(FileSystem.get_inst(), undefined, 'no connection in this test file');
      const ts = new C.TimeSeries();
      let resolved = false;
      const errors = [];
      const error = console.error;
      console.error = (...a) => errors.push(a.join(' '));
      try {
        const added = ts.add([{ date: 1000, value: 5 }]).then(() => (resolved = true));
        await sleep(200);
        assert.equal(resolved, false);
        assert.equal(errors.length, 1);
        assert.match(errors[0], /not sent, tried again in 1 s/);
        // the connection is there, the series is on the hub
        const fs = Object.create(FileSystem.prototype);
        fs.sent = [];
        fs.send = (cmd) => fs.sent.push(cmd);
        fs._hub_features = ['timeseries'];
        const k = register(fs);
        ts._server_id = newId();
        try {
          ts.add([{ date: 2000, value: 6 }]);
          await added;
          assert.equal(resolved, true);
          assert.deepEqual(fs.sent, [`V ${ts._server_id} 1000:5,2000:6 `]);
        } finally {
          delete FileSystem._insts[k];
        }
      } finally {
        console.error = error;
      }
    });
  });
}

if (C.TimeSeries) {
  describe('a time series read without a connection to a hub', () => {
    it('is refused to its caller, for every read and every kind, with values waiting or not: no unhandled rejection', async () => {
      assert.equal(FileSystem.get_inst(), undefined, 'no connection in this test file');
      const unhandled = [];
      const onUnhandled = (error) => unhandled.push(String(error && error.message));
      process.on('unhandledRejection', onUnhandled);
      const error = console.error;
      console.error = () => undefined;
      const series = [];
      try {
        for (const kind of ['number', 'text', 'boolean']) {
          for (const waiting of [false, true]) {
            const ts = new C.TimeSeries(-1, kind);
            series.push(ts);
            // (not awaited: it resolves once the values are queued for a hub)
            if (waiting) void ts.insert(kind === 'text' ? 'a' : 1, 5);
            const reads = {
              range: () => ts.range(0, 10),
              durations: () => ts.durations(0, 10),
              figures: () => ts.figures(0, 10, ['count']),
              days: () => ts.days(0, 10),
              rangeGen: async () => {
                for await (const value of ts.rangeGen(0, 10)) void value;
              },
            };
            for (const name of Object.keys(reads)) {
              await assert.rejects(reads[name](), /no connection to a hub/, `${name} of a ${kind} series`);
            }
            assert.equal(ts._pending.length, waiting ? 2 : 0, 'the values waiting are kept');
          }
        }
        // the rejections not handled are told after a turn of the loop
        await sleep(50);
        assert.deepEqual(unhandled, []);
      } finally {
        process.removeListener('unhandledRejection', onUnhandled);
        console.error = error;
        // the retries of the values that could not be queued
        for (const ts of series) {
          if (ts._flushTimer !== null) clearTimeout(ts._flushTimer);
          ts._flushTimer = null;
        }
      }
    });
  });
}
