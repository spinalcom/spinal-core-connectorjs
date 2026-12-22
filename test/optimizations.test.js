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


// The optimizations of 2026-12 (plan of the review of 2026-12-22, lot 2), without a hub. Runs the built dist.

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const C = require('..');
const { FileSystem, ModelTable, ModelProcessManager, Model, Lst, Val, Str } = C;
const HC = require('../dist/FileSystem/HubConnection');
const { CommandWriter } = require('../dist/FileSystem/HubCommands');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
after(() => FileSystem._objects_to_send.clear());

function register(inst) {
  let k = 0;
  while (FileSystem._insts[k] !== undefined) k++;
  FileSystem._insts[k] = inst;
  return k;
}

/** runs f with a connection that counts its requests instead of sending them */
async function counting(f) {
  const sent = [];
  const fs = Object.create(FileSystem.prototype);
  fs._data_to_send = '';
  fs._hub = { acceptsChanges: () => false, isDeferring: () => false, isClosed: () => false };
  fs._send_data_to_hub_instance = () => {
    if (fs._data_to_send.length > 0) sent.push({ at: Date.now(), data: fs._data_to_send });
    fs._data_to_send = '';
    return Promise.resolve();
  };
  const k = register(fs);
  try {
    await f(fs, sent);
  } finally {
    FileSystem._send_data_to_hub_debounced.cancel();
    delete FileSystem._insts[k];
  }
}

/** runs f with a connection that sends nothing: its hooks (the changes it tracks for the replay) are live */
async function withConnection(f, features = ['list-ops', 'add', 'request-ids']) {
  const fs = Object.create(FileSystem.prototype);
  Object.assign(fs, { _protocol: 'http:', _url: '127.0.0.1', _port: 1, _home_dir: '/', _session_num: 1234, _data_to_send: '', _num_inst: 0 });
  fs._hub_version = [4, 6, 6];
  fs._hub_features = features;
  fs._hub = new HC.HubConnection(fs, 'u', 'p');
  const saved = [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced];
  const quiet = Object.assign(() => undefined, { cancel() {}, flush() {} });
  FileSystem._have_model_changed_debounced = quiet;
  FileSystem._send_data_to_hub_debounced = quiet;
  const k = register(fs);
  const log = console.log;
  console.log = () => undefined;
  try {
    await f(fs, fs._hub);
  } finally {
    console.log = log;
    delete FileSystem._insts[k];
    [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced] = saved;
    FileSystem._objects_to_send.clear();
  }
}

// answers of the hub (text), without one
const hubApplier = Object.create(FileSystem.prototype);
const hubSends = (...lines) =>
  hubApplier.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
let lastHubId = 0x7f4e00000000;
const newHubId = () => (lastHubId += 4);
/** the statements of the hub for a list of these item ids */
const listLines = (list, ids) => [`var tmp = FSo[${list}];`, ...ids.map((id, i) => `tmp.set_or_push(${i},FSo[${id}]);`), `tmp.trim(${ids.length});`];
/** a list of n Val the hub knows: [the list, the ids of its items] */
function hubList(n) {
  const list = newHubId();
  const ids = Array.from({ length: n }, () => newHubId());
  hubSends(`_w(${list},"Lst");`, ...ids.map((id) => `_w(${id},"Val");`), ...ids.map((id, i) => `FSo[${id}].set(${i});`), ...listLines(list, ids));
  return [FileSystem._models.get(list), ids];
}

describe('what the program asks the hub leaves after the current task', () => {
  // long delays, so that the tests do not depend on the speed of the machine (the default 20 ms passed while a
  // loaded machine ran the other test files)
  async function withSendDelay(ms, f) {
    const saved = [FileSystem.send_delay, FileSystem.send_max_delay];
    FileSystem.send_delay = ms;
    FileSystem.send_max_delay = 0;
    try {
      await f();
    } finally {
      [FileSystem.send_delay, FileSystem.send_max_delay] = saved;
    }
  }
  const afterTask = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  const until = async (condition, ms) => {
    const end = Date.now() + ms;
    while (!condition() && Date.now() < end) await sleep(5);
    return condition();
  };

  it('a load leaves without waiting send_delay (20 ms per load, for a program loading one model after the other)', async () => {
    await counting(async (fs, sent) => {
      await withSendDelay(2000, async () => {
        const id = 0x7f4b00000010;
        void fs.load_ptr(id).catch(() => undefined);
        assert.equal(sent.length, 0, 'not inside the call');
        await afterTask();
        assert.equal(sent.length, 1, 'left after the task, without waiting send_delay');
        assert.match(sent[0].data, new RegExp(`^l \\d+ ${id} $`));
      });
    });
  });

  it('the loads asked in the same task, awaits included, leave in one request', async () => {
    await counting(async (fs, sent) => {
      for (let i = 0; i < 50; i++) {
        void fs.load_ptr(0x7f4b00001000 + 16 * i).catch(() => undefined);
        await Promise.resolve();
      }
      void fs.load('/a').catch(() => undefined);
      void fs.load_ptrs([0x7f4b00002000, 0x7f4b00002010]);
      await sleep(40);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].data.split(' l ').length + sent[0].data.split(' L ').length, 54);
    });
  });

  it('a command that asks nothing (send) still waits send_delay, and send_asks_now false gives the loads the same wait', async () => {
    await counting(async (fs, sent) => {
      await withSendDelay(300, async () => {
        const started = Date.now();
        fs.send('E ');
        await afterTask();
        assert.equal(sent.length, 0, 'not after the task');
        assert.equal(await until(() => sent.length === 1, 5000), true);
        assert.ok(sent[0].at - started >= 295, `left after ${sent[0].at - started} ms`);
        FileSystem.send_asks_now = false;
        try {
          const again = Date.now();
          void fs.load_ptr(0x7f4b00003000).catch(() => undefined);
          await afterTask();
          assert.equal(sent.length, 1, 'not after the task');
          assert.equal(await until(() => sent.length === 2, 5000), true);
          assert.ok(sent[1].at - again >= 295, `left after ${sent[1].at - again} ms`);
        } finally {
          FileSystem.send_asks_now = true;
        }
      });
    });
  });
});

describe('the table of the models, by id', () => {
  // ids as the hubs give them: counted by 4 from 2^47, addresses (multiples of 16), small ones, and ids that are no
  // multiple of 4 (none comes from a hub: they must still be kept apart)
  const ids = [];
  for (let k = 0; k < 2000; k++) ids.push(2 ** 47 + 4 * k);
  for (let k = 0; k < 2000; k++) ids.push(0x7f4a12340000 + 16 * k * 977);
  // around the end of a group of ids (2^32), and of the former ones (2^34)
  for (const edge of [2 ** 32, 2 ** 34, 2 ** 47 + 2 ** 32, 2 ** 47 + 2 ** 34, 3 * 2 ** 34]) {
    for (let d = -64; d <= 64; d += 4) ids.push(edge + d);
  }
  ids.push(4, 8, 12, 16, 2 ** 31, 2 ** 31 + 4, 2 ** 53 - 4, 2 ** 53 - 8, 2 ** 52);
  ids.push(2 ** 47 + 1, 2 ** 47 + 2, 2 ** 47 + 3, 2 ** 47 + 5, 17, 2 ** 32 + 6);

  it('keeps each id apart, whatever its step: set, get, has, delete, forEach, as an object', () => {
    const table = new ModelTable();
    const models = new Map();
    for (const id of ids) {
      if (models.has(id)) continue;
      const model = { id };
      models.set(id, model);
      table.set(id, model);
    }
    assert.equal(table.count(), models.size);
    for (const [id, model] of models) {
      assert.equal(table.get(id), model, String(id));
      assert.equal(table.get(String(id)), model);
      assert.equal(table.has(id), true);
    }
    for (const id of [2 ** 47 - 4, 2 ** 47 + 8000, 20, 2 ** 47 + 6, 0x7f4a12340000 + 8]) {
      assert.equal(table.get(id), undefined, String(id));
      assert.equal(table.has(id), false);
    }
    const seen = new Map();
    table.forEach((model, id) => seen.set(id, model));
    assert.equal(seen.size, models.size);
    for (const [id, model] of models) assert.equal(seen.get(id), model, String(id));
    const object = table.asObject();
    assert.equal(object[2 ** 47 + 4], models.get(2 ** 47 + 4));
    assert.equal(Object.keys(object).length, models.size);
    // every other one removed: the others stay
    let k = 0;
    for (const id of models.keys()) if (k++ % 2 === 0) assert.equal(table.delete(id), true);
    k = 0;
    for (const [id, model] of models) assert.equal(table.get(id), k++ % 2 === 0 ? undefined : model, String(id));
    assert.equal(table.count(), Math.floor(models.size / 2));
  });

  it('an id counted by 4 costs no more memory than an address (41 bytes per model against 29: its key was a fraction)', () => {
    const script = `
      const { ModelTable } = require(${JSON.stringify(require.resolve('..'))});
      const heap = () => { global.gc(); global.gc(); return process.memoryUsage().heapUsed; };
      const filler = {};
      const out = [];
      for (const step of [4, 16]) {
        const table = new ModelTable();
        const before = heap();
        for (let k = 0; k < 400000; k++) table.set(2 ** 47 + step * k, filler);
        out.push((heap() - before) / table.count());
        if (table.get(2 ** 47 + step * 1234) !== filler) throw new Error('lost');
      }
      console.log(JSON.stringify(out));`;
    const [by4, by16] = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', script], { encoding: 'utf8' }));
    assert.ok(by4 < by16 * 1.1, `${by4.toFixed(1)} bytes per id counted by 4, ${by16.toFixed(1)} per address`);
  });
});

describe('the models an answer of the hub creates', () => {
  // applies answers of the hub, without one
  const applier = Object.create(FileSystem.prototype);
  const apply = (...lines) =>
    applier.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
  let lastId = 0x7f4c00000000;
  const newId = () => (lastId += 4);
  const nextRound = async () => {
    await sleep(5);
    while (ModelProcessManager._timeout != null) await sleep(2);
  };
  /** an answer creating a Model with n Val attributes (a0, a1...) set to their index + 1: [lines, id, ids] */
  function modelWith(n) {
    const id = newId();
    const ids = [];
    const lines = [`_w(${id},"Model");`];
    for (let i = 0; i < n; i++) {
      ids.push(newId());
      lines.push(`_w(${ids[i]},"Val");`, `FSo[${ids[i]}].set(${i + 1});`);
    }
    lines.push(`FSo[${id}].set_attr({`, ...ids.map((sid, i) => `"a${i}":FSo[${sid}],`), '});');
    return [lines, id, ids];
  }

  it('are not listed one by one for the round of the processes (an entry of a Map per model of the answer)', async () => {
    await nextRound();
    const [lines, id] = modelWith(500);
    apply(...lines);
    assert.ok(ModelProcessManager._modlist.size <= 1, `${ModelProcessManager._modlist.size} models listed`);
    const model = FileSystem._models.get(id);
    assert.equal(model.a499.get(), 500);
    assert.equal(model.has_been_modified(), true);
    assert.equal(model.a7.has_been_modified(), true);
    await nextRound();
    assert.equal(ModelProcessManager._modlist.size, 0);
    assert.equal(ModelProcessManager._modlist_unbound.length, 0);
    // a round later (another model changes), they are no longer modified
    const other = new Model({ v: 0 });
    await nextRound();
    other.v.set(1);
    await nextRound();
    assert.equal(model.has_been_modified(), false);
    assert.equal(model.a7.has_been_modified(), false);
  });

  it('a process bound to one of them right after the answer is called in its round, as before', async () => {
    await nextRound();
    const [lines, id] = modelWith(3);
    apply(...lines);
    const model = FileSystem._models.get(id);
    const calls = [];
    // false: not called for the bind itself; the model and its values changed in this round (the answer)
    model.bind(() => calls.push('model'), false);
    model.a1.bind(() => calls.push('a1'), false);
    await nextRound();
    assert.deepEqual(calls.sort(), ['a1', 'model']);
    await nextRound();
    assert.equal(calls.length, 2);
  });

  it('the processes bound before the answer are called for what it changes and for what it adds', async () => {
    await nextRound();
    const [lines, id, ids] = modelWith(2);
    apply(...lines);
    const model = FileSystem._models.get(id);
    await nextRound();
    await nextRound();
    const calls = [];
    model.bind(() => calls.push(`model ${model.has_been_directly_modified()} ${model._attribute_names.join(',')}`), false);
    model.a0.bind(() => calls.push(`a0 ${model.a0.get()}`), false);
    model.a1.bind(() => calls.push('a1'), false);
    // a value changed, and a new model added to an existing one, in two answers of the same round
    apply(`FSo[${ids[0]}].set(41);`);
    const added = newId();
    apply(`_w(${added},"Val");`, `FSo[${added}].set(7);`, `FSo[${id}].set_attr({"a0":FSo[${ids[0]}],"a1":FSo[${ids[1]}],"more":FSo[${added}],});`);
    // the same value again, and the added one changed twice: one call per process and round
    apply(`FSo[${ids[0]}].set(42);`, `FSo[${added}].set(8);`, `FSo[${added}].set(9);`);
    await nextRound();
    assert.deepEqual(calls.sort(), ['a0 42', 'model true a0,a1,more']);
    assert.equal(model.more.get(), 9);
    calls.length = 0;
    // the added value changes in a later round: the process of its parent is called (not a direct change)
    apply(`FSo[${added}].set(10);`);
    await nextRound();
    assert.deepEqual(calls, ['model false a0,a1,more']);
  });

  it('a local change of a model the answer of this round created is sent, and calls its processes', async () => {
    await nextRound();
    const [lines, id] = modelWith(1);
    apply(...lines);
    const model = FileSystem._models.get(id);
    let calls = 0;
    model.a0.bind(() => calls++, false);
    FileSystem._objects_to_send.clear();
    model.a0.set(77);
    assert.equal(FileSystem._objects_to_send.has(model.a0.model_id), true);
    FileSystem._objects_to_send.clear();
    await nextRound();
    assert.equal(calls, 1);
  });
});

describe('a model asked by its pointer again before the hub answered', () => {
  const commands = (sent) => sent.map((r) => r.data).join('').match(/l \d+ \d+ /g) || [];
  const flushed = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

  it('is asked once, every caller gets the answer (a command per call before)', async () => {
    await counting(async (fs, sent) => {
      const id = 0x7f4d00000010;
      const got = [];
      const first = fs.load_ptr(id);
      fs.load_ptr(id, (model, error) => got.push(['callback', model, error]));
      const many = fs.load_ptrs([id, 0, id]);
      await flushed();
      const second = fs.load_ptr(id); // in another task, still not answered
      await flushed();
      assert.deepEqual(commands(sent).length, 1, sent.map((r) => r.data).join(''));
      const nb = Number(/l (\d+) /.exec(sent[0].data)[1]);
      // the hub answers
      const model = new Model({ v: 1 });
      FileSystem._callbacks[nb](model, false);
      assert.equal(await first, model);
      assert.equal(await second, model);
      assert.deepEqual(await many, [model, undefined, model]);
      assert.deepEqual(got, [['callback', model, false]]);
      // not in memory (this test has no hub): asked again, with a new command
      void fs.load_ptr(id).catch(() => undefined);
      await flushed();
      assert.equal(commands(sent).length, 2);
      FileSystem._callbacks[Number(/l (\d+) /.exec(sent[1].data)[1])](undefined, true);
    });
  });

  it('a load the hub refuses fails for every caller, and a callback that throws does not keep the others waiting', async () => {
    await counting(async (fs, sent) => {
      const id = 0x7f4d00000020;
      const got = [];
      const first = fs.load_ptr(id);
      fs.load_ptr(id, () => {
        throw new Error('a callback of the program that throws');
      });
      fs.load_ptr(id, (model, error) => got.push([model, error]));
      const many = fs.load_ptrs([id]);
      await flushed();
      assert.equal(commands(sent).length, 1);
      const error = console.error;
      const logged = [];
      console.error = (...args) => logged.push(args);
      try {
        FileSystem._callbacks[Number(/l (\d+) /.exec(sent[0].data)[1])](undefined, true);
      } finally {
        console.error = error;
      }
      await assert.rejects(first, /Error Load ptr/);
      assert.deepEqual(await many, [undefined]);
      assert.deepEqual(got, [[undefined, true]]);
      assert.equal(logged.length, 1);
    });
  });
});

describe('a big list', () => {
  it('sent again by the hub with its items moved is applied in one pass (the list was searched for each item: 1.9 s for 40,000)', () => {
    const shifted = (n) => {
      const [list, ids] = hubList(n);
      const first = list[0];
      const second = list[1];
      const started = process.hrtime.bigint();
      hubSends(...listLines(list._server_id, ids.slice(1)));
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.equal(list.length, n - 1);
      assert.equal(list[0], second);
      assert.equal(list[n - 2]._server_id, ids[n - 1]);
      assert.equal(first._parents.length, 0, 'the item removed lost the list');
      assert.deepEqual(second._parents, [list]);
      assert.deepEqual(list[n - 2]._parents, [list]);
      assert.notEqual(list._holds_twice, true, 'no item is held twice once the list is in place');
      assert.equal(list._attribute_names.length, 0);
      return ms;
    };
    shifted(2000);
    const small = Math.min(shifted(4000), shifted(4000));
    const big = Math.min(shifted(32000), shifted(32000));
    // 8 times the items: 8 times the time; it was 64 times
    assert.ok(big < 30 * Math.max(small, 0.5), `4,000 items ${small.toFixed(1)} ms, 32,000 items ${big.toFixed(1)} ms`);
  });

  it('the count of the items held twice: each is let go with its last place, by pop, splice, a replaced item, unshift', () => {
    const [a, b, c] = [new Val(1), new Val(2), new Val(3)];
    const destroyed = [];
    for (const item of [a, b, c]) item.destructor = () => destroyed.push(item);
    const l = new Lst();
    l.push(a);
    l.push(b);
    assert.notEqual(l._holds_twice, true);
    l.push(a); // [a, b, a]
    assert.equal(l._holds_twice, true);
    l.unshift(b); // [b, a, b, a]
    l.push(c); // [b, a, b, a, c]: c counted once
    l.splice(1, 1); // [b, b, a, c]
    assert.deepEqual(a._parents, [l]);
    l.mod_attr('2', b); // [b, b, b, c]: a lost its last place
    assert.equal(a._parents.length, 0);
    assert.deepEqual(destroyed, [a]);
    l.pop(); // [b, b, b]
    assert.deepEqual(destroyed, [a, c]);
    l.splice(0, 2); // [b]
    assert.deepEqual(b._parents, [l]);
    assert.equal(l._holds_twice, false, 'no item is held twice any more');
    assert.equal(l.length, 1);
    l.pop();
    assert.deepEqual(destroyed, [a, c, b]);
    assert.equal(b._parents.length, 0);
    // again from an empty list, with clear
    l.push(a);
    l.push(a);
    l.clear();
    assert.equal(a._parents.length, 0);
    assert.equal(l._holds_twice, false);
  });

  it('an item that is also an attribute of the list keeps the list until both are gone', () => {
    const a = new Val(1);
    let destroyed = 0;
    a.destructor = () => destroyed++;
    const l = new Lst([new Val(0)]);
    l.add_attr('first', a);
    l.push(a);
    l.push(a); // twice as an item, once as an attribute
    l.pop();
    l.pop();
    assert.deepEqual(a._parents, [l], 'still an attribute');
    l.push(a);
    l.rem_attr('first');
    assert.deepEqual(a._parents, [l], 'still an item');
    assert.equal(destroyed, 0);
    l.pop();
    assert.equal(a._parents.length, 0);
    assert.equal(destroyed, 1);
  });

  it('a push writes an append; the text of the whole list is made only for a batch sent again', () => {
    const [list, ids] = hubList(50);
    list._merge_ops = undefined;
    const added = new Val(7);
    list.push(added);
    list.remove(list[3]);
    const w = new CommandWriter('binary', true, true);
    const out = { cre: '', mod: '', w, later: [], taken: [], registered: [], deferred: [], depth: 0 };
    list._get_fs_data(out);
    assert.equal(w.fallbacks.filter((f) => typeof f === 'string' && f.length > 0).length, 0, 'no text of the list yet');
    const again = w.toText();
    const expected = ids.filter((id, i) => i !== 3).concat([added._server_id]);
    assert.ok(again.endsWith(`C ${list._server_id} ${expected.join(',')} `), again.slice(-80));
    assert.equal(again.split(`C ${list._server_id} `).length, 2, 'the whole list once');
    for (const model of out.registered) delete model._server_id;
    FileSystem._tmp_objects = {};
  });

  it('changed shortly before a restart of the hub: sent again when the hub lost it, kept when the hub has it, merged with what another program did', () =>
    withConnection(async (fs, hub) => {
      const [list, ids] = hubList(6);
      const items = ids.map((id) => FileSystem._models.get(id));
      const written = () => {
        hub.onWritten(list);
        FileSystem._objects_to_send.delete(list.model_id);
      };
      const restart = () => {
        hub.droppedSessionAnsweredAt = hub.answeredAt = Date.now();
        hub.holdRecentChanges();
      };
      // the state of the list, sent by the hub to this connection
      const hubSendsList = (itemIds) =>
        fs.send_data_eval(
          `var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n_w(${list._server_id},"Lst");\n${listLines(list._server_id, itemIds).join('\n')}\n`
        );
      // a new item the hub knows already (as after the answer of its batch)
      const more = () => {
        const id = newHubId();
        hubSends(`_w(${id},"Val");`);
        return FileSystem._models.get(id);
      };
      hub.answeredAt = Date.now();
      // 1. the hub lost the push: it sends the list as it was before
      const x = more();
      list.push(x);
      written();
      restart();
      assert.equal(hub.isHolding(), true);
      hubSendsList(ids);
      assert.deepEqual([...Array(list.length).keys()].map((i) => list[i]), [...items, x], 'the push is put back');
      assert.equal(FileSystem._objects_to_send.has(list.model_id), true, 'and sent again');
      written();
      // 2. the hub has it: nothing to send
      const withX = [...ids, x._server_id];
      list.remove(items[5]);
      written();
      restart();
      const mine = withX.filter((id) => id !== ids[5]);
      hubSendsList(mine);
      assert.equal(list.length, 6);
      assert.equal(FileSystem._objects_to_send.has(list.model_id), false);
      // 3. the same items in another order are another state: another program moved them, its order is kept, with
      // the item this program added meanwhile
      const y = more();
      list.push(y);
      written();
      restart();
      const moved = [mine[1], mine[0], ...mine.slice(2)];
      hubSendsList(moved);
      assert.deepEqual([...Array(list.length).keys()].map((i) => list[i]._server_id), [...moved, y._server_id]);
      assert.equal(FileSystem._objects_to_send.has(list.model_id), true);
    }));
});

describe('the states kept of a model changed in the replay window', () => {
  /** a model of this type the hub knows, with this value: [the model, hubSends(value): the hub sends this value to the connection] */
  function hubValue(fs, type, text) {
    const id = newHubId();
    const send = (valueText) =>
      fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n_w(${id},"${type}");\nFSo[${id}].set(${valueText});\n`);
    send(text);
    return [FileSystem._models.get(id), send];
  }
  const written = (hub, model) => {
    hub.onWritten(model);
    FileSystem._objects_to_send.delete(model.model_id);
  };
  const restart = (hub) => {
    hub.droppedSessionAnsweredAt = hub.answeredAt = Date.now();
    hub.holdRecentChanges();
  };
  const cases = [
    ['Val', '10', 11, 12, '77', 77],
    ['Val', '0', -0.5, NaN, '-3', -3],
    ['Bool', 'false', true, false, 'true', true],
    ['Str', "dUriC('a')", 'b', 'c', "dUriC('other')", 'other'],
    ['Str', "dUriC('')", 'x'.repeat(200), 'y'.repeat(200), "dUriC('z')", 'z'],
  ];
  const texts = { 11: '11', 12: '12', '-0.5': '-0.5', NaN: 'NaN', true: 'true', false: 'false' };
  const asHub = (value) => (typeof value === 'string' ? `dUriC('${value}')` : texts[String(value)]);
  const same = (a, b) => (typeof a === 'number' ? Object.is(a, b) : a === b);

  for (const [type, first, second, third, otherText, other] of cases) {
    it(`a ${type} (${first}): sent again when the hub lost its change, left when the hub has it or another program changed it`, () =>
      withConnection(async (fs, hub) => {
        const [v, hubSends] = hubValue(fs, type, first);
        const before = v.get();
        hub.answeredAt = Date.now();
        v.set(second);
        assert.equal(hub.tracked.get(v).known, undefined, 'no list of states until it is written with another state');
        written(hub, v);
        // 1. the hub lost the change: it sends the value from before
        restart(hub);
        assert.equal(hub.isHolding(), true);
        hubSends(first);
        assert.ok(same(v.get(), second), `the change is put back (${v.get()})`);
        assert.equal(FileSystem._objects_to_send.has(v.model_id), true, 'and sent again');
        written(hub, v);
        // 2. changed again; the hub lost that one only: it sends the value written before
        v.set(third);
        written(hub, v);
        restart(hub);
        hubSends(asHub(second));
        assert.ok(same(v.get(), third), `the last change is put back (${v.get()})`);
        assert.equal(FileSystem._objects_to_send.has(v.model_id), true);
        written(hub, v);
        // 3. the hub has it
        restart(hub);
        hubSends(asHub(third));
        assert.ok(same(v.get(), third));
        assert.equal(FileSystem._objects_to_send.has(v.model_id), false, 'nothing to send');
        // 4. another program changed it: its value is kept
        v.set(second);
        written(hub, v);
        restart(hub);
        hubSends(otherText);
        assert.ok(same(v.get(), other), `the value of the other program (${v.get()})`);
        assert.equal(FileSystem._objects_to_send.has(v.model_id), false);
        // 5. that value is the state the next changes start from: lost again, the change is put back
        v.set(third);
        written(hub, v);
        restart(hub);
        hubSends(otherText);
        assert.ok(same(v.get(), third));
        assert.equal(FileSystem._objects_to_send.has(v.model_id), true);
        assert.ok(same(before, before));
      }));
  }

  it('a value written at each cycle keeps its last 64 states, in numbers (7.9 KB per value: a Set of 64 texts)', () =>
    withConnection(async (fs, hub) => {
      const [v, hubSends] = hubValue(fs, 'Val', '1000');
      hub.answeredAt = Date.now();
      for (let c = 1; c <= 100; c++) {
        v.set(c + 0.5);
        written(hub, v);
      }
      const known = hub.tracked.get(v).known;
      assert.equal(known.length, 64);
      assert.equal(known.every((state) => typeof state === 'number'), true);
      assert.equal(known.includes(1000), true, 'the state before the first change stays');
      assert.equal(known[known.length - 1], 100.5);
      assert.equal(known.includes(38.5), true);
      assert.equal(known.includes(37.5), false, 'the oldest ones went');
      // a state written again moves to the end, none is added
      v.set(50.5);
      written(hub, v);
      assert.equal(known.length, 64);
      assert.equal(known[63], 50.5);
      assert.equal(known.indexOf(50.5), 63);
      // the hub lost the last changes and has one of the 64: sent again; an older one is a change of another program
      v.set(101.5);
      written(hub, v);
      restart(hub);
      hubSends('60.5');
      assert.equal(v.get(), 101.5);
      assert.equal(FileSystem._objects_to_send.has(v.model_id), true);
      written(hub, v);
      restart(hub);
      hubSends('5.5');
      assert.equal(v.get(), 5.5);
    }));

  it('a text written at each cycle keeps its last 64 states as numbers too (kept as texts: a comparison of texts per state, at each write)', () =>
    withConnection(async (fs, hub) => {
      const [v, hubSends] = hubValue(fs, 'Str', "dUriC('start')");
      hub.answeredAt = Date.now();
      for (let c = 1; c <= 100; c++) {
        v.set(`text ${c}`);
        written(hub, v);
      }
      const known = hub.tracked.get(v).known;
      assert.equal(known.length, 64);
      assert.equal(known.every((state) => Number.isSafeInteger(state)), true);
      assert.equal(new Set(known).size, 64, 'a state per text');
      // the hub lost the last change and has one of the 64: sent again; an older text is a change of another program
      v.set('last');
      written(hub, v);
      restart(hub);
      hubSends("dUriC('text 90')");
      assert.equal(v.get(), 'last');
      assert.equal(FileSystem._objects_to_send.has(v.model_id), true);
      written(hub, v);
      restart(hub);
      hubSends("dUriC('text 5')");
      assert.equal(v.get(), 'text 5');
      // texts that differ by their case, a space, their length, an accent: each its own state
      const texts = ['', ' ', 'a', 'A', 'a ', 'ab', 'ba', 'é', 'e', '0', 'false', 'undefined'];
      const [w] = hubValue(fs, 'Str', "dUriC('first')");
      for (const text of texts) {
        w.set(text);
        written(hub, w);
      }
      assert.equal(new Set(hub.tracked.get(w).known).size, texts.length + 1);
    }));

  it('the first change of a typed array does not copy it', () =>
    withConnection(async (fs, hub) => {
      const id = newHubId();
      fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n_w(${id},"TypedArray_Float64");\nFSo[${id}].set('1,4,1,2,3,4');\n`);
      const array = FileSystem._models.get(id);
      assert.deepEqual([...array.get()], [1, 2, 3, 4]);
      hub.answeredAt = Date.now();
      array.set_val(0, 9);
      const tracked = hub.tracked.get(array);
      assert.equal(typeof tracked.baseFingerprint, 'string');
      assert.equal(tracked.base.value, undefined, 'its values before the change are known by their hash');
      written(hub, array);
      restart(hub);
      // the hub lost the change
      fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n_w(${id},"TypedArray_Float64");\nFSo[${id}].set('1,4,1,2,3,4');\n`);
      assert.deepEqual([...array.get()], [9, 2, 3, 4]);
      assert.equal(FileSystem._objects_to_send.has(array.model_id), true);
    }));
});

describe('Model.get()', () => {
  it('gives the values of the attributes in their order, as own properties (assigned directly: 4 to 7 times faster)', () => {
    const { Model } = C;
    const m = new Model({ name: 'room', area: 12.5, open: true, info: { id: 'a', tags: ['x', 'y'] } });
    const got = m.get();
    assert.deepEqual(Object.keys(got), ['name', 'area', 'open', 'info']);
    assert.deepEqual(got, { name: 'room', area: 12.5, open: true, info: { id: 'a', tags: ['x', 'y'] } });
    assert.deepEqual(Object.getOwnPropertyDescriptor(got, 'area'), { value: 12.5, writable: true, enumerable: true, configurable: true });
    assert.equal(Object.getPrototypeOf(got), Object.prototype);
    assert.deepEqual(new Model().get(), {});
    m.rem_attr('area');
    assert.deepEqual(Object.keys(m.get()), ['name', 'open', 'info']);
  });
});
