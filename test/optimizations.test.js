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
const C = require('..');
const { FileSystem, Model, Lst, Val } = C;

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
  it('a program that replaced the debounce of the requests by its own function keeps its delay', async () => {
    await counting(async (fs, sent) => {
      const own = FileSystem._send_data_to_hub_debounced;
      let calls = 0;
      FileSystem._send_data_to_hub_debounced = () => void calls++;
      try {
        void fs.load_ptr(0x7f4b00004000).catch(() => undefined);
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(calls, 2, 'planned by _send_chan and by send, nothing thrown after the task');
        assert.equal(sent.length, 0);
      } finally {
        FileSystem._send_data_to_hub_debounced = own;
        fs._data_to_send = '';
      }
    });
  });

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
      void fs.load_right(0x7f4b00002000).catch(() => undefined);
      await sleep(40);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].data.split(' l ').length + sent[0].data.split(' L ').length + sent[0].data.split(' r ').length, 54);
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

describe('a model asked by its pointer again before the hub answered', () => {
  const commands = (sent) => sent.map((r) => r.data).join('').match(/l \d+ \d+ /g) || [];
  const flushed = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
  const answered = (sent, i) => Number(/l (\d+) /.exec(sent[i].data)[1]);

  it('is asked once, every caller gets the answer (a command per call before)', async () => {
    await counting(async (fs, sent) => {
      const id = 0x7f4d00000010;
      const got = [];
      const first = fs.load_ptr(id);
      fs.load_ptr(id, (model, error) => got.push(['callback', model, error]));
      const third = fs.load_ptr(id);
      await flushed();
      const second = fs.load_ptr(id); // in another task, still not answered
      await flushed();
      await sleep(40);
      assert.deepEqual(commands(sent).length, 1, sent.map((r) => r.data).join(''));
      const nb = answered(sent, 0);
      // the hub answers
      const model = new Model({ v: 1 });
      FileSystem._callbacks[nb](model, false);
      assert.equal(await first, model);
      assert.equal(await second, model);
      assert.equal(await third, model);
      assert.deepEqual(got, [['callback', model, false]]);
      // not in memory (this test has no hub): asked again, with a new command
      void fs.load_ptr(id).catch(() => undefined);
      await flushed();
      await sleep(40);
      assert.equal(commands(sent).length, 2);
      FileSystem._callbacks[answered(sent, 1)](undefined, true);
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
      const last = fs.load_ptr(id);
      await flushed();
      await sleep(40);
      assert.equal(commands(sent).length, 1);
      const error = console.error;
      const logged = [];
      console.error = (...args) => logged.push(args);
      try {
        FileSystem._callbacks[answered(sent, 0)](undefined, true);
      } finally {
        console.error = error;
      }
      await assert.rejects(first, /Error Load ptr/);
      await assert.rejects(last, /Error Load ptr/);
      assert.deepEqual(got, [[undefined, true]]);
      assert.equal(logged.length, 1);
    });
  });

  it('two models asked together, and the same model asked through two connections, keep a command each', async () => {
    await counting(async (fs, sent) => {
      await counting(async (other, sentByOther) => {
        const a = 0x7f4d00000030;
        const b = 0x7f4d00000040;
        void fs.load_ptr(a).catch(() => undefined);
        void fs.load_ptr(b).catch(() => undefined);
        void other.load_ptr(a).catch(() => undefined);
        await flushed();
        await sleep(40);
        assert.equal(commands(sent).length, 2);
        assert.equal(commands(sentByOther).length, 1);
        for (const data of commands(sent).concat(commands(sentByOther))) {
          FileSystem._callbacks[Number(/l (\d+) /.exec(data)[1])](undefined, true);
        }
      });
    });
  });
});

describe('a big list', () => {
  it('sent again by the hub with its items moved is applied in one pass (the list was searched for each item: 1.2 s for 40,000)', () => {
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
