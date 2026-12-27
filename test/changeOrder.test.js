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


// The order of the changes (SpinalHub 4.4.0, docs/feature-answer-protocol.md of SpinalHub, "Order of the changes"):
// a push older than a local change not answered yet is kept aside, applied once the change is answered only if the hub
// wrote it after the change.

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Str } = require('..');
const { applyBinary, applyJson } = require('../dist/FileSystem/HubAnswer');
const { ChangeOrder } = require('../dist/FileSystem/ChangeOrder');

function uv(bytes, v) {
  let n = BigInt(v);
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n) b |= 0x80;
    bytes.push(b);
  } while (n);
}
function str(bytes, s) {
  const b = Buffer.from(s, 'utf8');
  uv(bytes, b.length);
  bytes.push(...b);
}
/** a binary answer: [['seq', id, n] | ['str', id, text], ...] */
function binary(ops) {
  const bytes = [1];
  for (const [op, id, x] of ops) {
    bytes.push(op === 'seq' ? 15 : 4);
    uv(bytes, id);
    if (op === 'seq') uv(bytes, x);
    else str(bytes, x);
  }
  return { format: 'binary', data: Uint8Array.from(bytes) };
}

describe('reading the order', () => {
  it('binary: operation 15 gives the order, the values go through values()', () => {
    const calls = [];
    const subject = { set: (v) => calls.push(['subject', v]) };
    const target = {
      create() {},
      model: () => assert.fail('model() for the subject of a value'),
      callback() {},
      tmpId() {},
      session() {},
      poll() {},
      seq: (id, n) => calls.push(['seq', id, n]),
      values: (id) => (calls.push(['values', id]), subject),
    };
    assert.equal(applyBinary(binary([['seq', 32, 1765000000000001], ['str', 32, 'x']]).data, target), 0);
    assert.deepEqual(calls, [['seq', 32, 1765000000000001], ['values', 32], ['subject', 'x']]);
  });

  it('JSON: q comes before the values', () => {
    const calls = [];
    const target = {
      create() {},
      model: () => undefined,
      callback() {},
      tmpId() {},
      session() {},
      poll() {},
      seq: (id, n) => calls.push(['seq', id, n]),
      values: (id) => ({ set: (v) => calls.push(['set', id, v]) }),
    };
    applyJson({ v: 1, q: [[32, 7]], m: [[32, null, 'C', 'x']] }, target);
    assert.deepEqual(calls, [['seq', 32, 7], ['set', 32, 'x']]);
    assert.throws(() => applyJson({ v: 1, q: [[32]] }, target), /q/);
  });

  it('a target without seq / values (older code) reads the answer as before', () => {
    const got = [];
    const target = { create() {}, model: () => ({ set: (v) => got.push(v) }), callback() {}, tmpId() {}, session() {}, poll() {} };
    applyBinary(binary([['seq', 32, 5], ['str', 32, 'x']]).data, target);
    assert.deepEqual(got, ['x']);
  });
});

describe('ChangeOrder', () => {
  const model = (id) => ({ _server_id: id, model_id: id + 1000 });
  const target = { set() {} };
  /** a ChangeOrder with the queue of FileSystem._objects_to_send in a Set */
  const setup = () => {
    const queue = new Set();
    const order = new ChangeOrder((m) => queue.has(m));
    const answered = (taken) => {
      const applied = [];
      order.requestAnswered(taken, (m, calls) => applied.push([m._server_id, calls]));
      return applied;
    };
    return { queue, order, answered };
  };

  it('applies a push at once when the model has no change waiting', () => {
    const { order } = setup();
    order.pushed(1, 5, model(1));
    assert.equal(order.values(1, target), target);
  });

  it('keeps aside a push older than a change in flight, drops it once the change is answered after it', () => {
    const { order, answered } = setup();
    const m = model(1);
    order.sending([m]);
    order.pushed(1, 5, m);
    const kept = order.values(1, target);
    assert.notEqual(kept, target);
    kept.set('old');
    order.endPush();
    order.changeAnswered(1, 7);
    assert.deepEqual(answered([m]), []);
    // the model takes the next values again
    order.pushed(1, 9, m);
    assert.equal(order.values(1, target), target);
  });

  it('applies the value kept aside when the hub wrote it after the change (it came before the answer)', () => {
    const { order, answered } = setup();
    const m = model(1);
    order.sending([m]);
    order.pushed(1, 9, m);
    order.values(1, target).set('newer');
    order.endPush();
    order.changeAnswered(1, 7);
    assert.deepEqual(answered([m]), [[1, [['set', ['newer']]]]]);
  });

  it('keeps the newest value of several pushes', () => {
    const { order, answered } = setup();
    const m = model(1);
    order.sending([m]);
    order.pushed(1, 9, m);
    order.values(1, target).set('a');
    order.endPush();
    order.pushed(1, 11, m);
    order.values(1, target).set('b');
    order.endPush();
    order.pushed(1, 10, m);
    assert.notEqual(order.values(1, target), target);
    order.values(1, target).set('dropped');
    order.endPush();
    order.changeAnswered(1, 8);
    assert.deepEqual(answered([m]), [[1, [['set', ['b']]]]]);
  });

  it('drops a push older than the last answered change (it arrived after the answer)', () => {
    const { order, answered } = setup();
    const m = model(1);
    order.sending([m]);
    order.changeAnswered(1, 7);
    answered([m]);
    order.pushed(1, 6, m);
    assert.notEqual(order.values(1, target), target);
    order.endPush();
    order.pushed(1, 8, m);
    assert.equal(order.values(1, target), target);
  });

  it('a model changed again (queued) keeps holding after the answer, until the next one', () => {
    const { queue, order, answered } = setup();
    const a = model(1);
    const b = model(2);
    order.sending([a, b]);
    queue.add(a); // changed again while the request was in flight
    order.pushed(1, 9, a);
    order.values(1, target).set('x');
    order.pushed(2, 9, b);
    order.values(2, target).set('y');
    order.endPush();
    order.changeAnswered(1, 7);
    order.changeAnswered(2, 7);
    assert.deepEqual(answered([a, b]), [[2, [['set', ['y']]]]]);
    queue.delete(a);
    order.sending([a]);
    order.changeAnswered(1, 8);
    assert.deepEqual(answered([a]), [[1, [['set', ['x']]]]]);
  });

  it('a change not sent yet holds too', () => {
    const { queue, order } = setup();
    const m = model(1);
    queue.add(m);
    order.pushed(1, 9, m);
    assert.notEqual(order.values(1, target), target);
  });

  it('a value changed all along is remembered, however many models are changed meanwhile', () => {
    const { keep } = ChangeOrder;
    ChangeOrder.keep = 100;
    try {
      const order = new ChangeOrder(() => false);
      const value = { _server_id: 4 };
      let n = 0;
      let id = 4;
      const others = (count) => {
        for (let i = 0; i < count; i++) order.changeAnswered((id += 4), ++n);
      };
      order.changeAnswered(4, ++n);
      for (let round = 0; round < 5; round++) {
        others(90);
        const older = n;
        order.changeAnswered(4, ++n);
        others(50);
        // a push the hub wrote before that change
        order.pushed(4, older, value);
        assert.notEqual(order.values(4, value), value, `round ${round}: an older value was applied`);
        order.endPush();
      }
    } finally {
      ChangeOrder.keep = keep;
    }
  });

  it('a value changed is remembered, however many models the requests after it make', () => {
    const { keep } = ChangeOrder;
    ChangeOrder.keep = 100;
    try {
      const order = new ChangeOrder(() => false);
      const value = { _server_id: 4 };
      order.sending([value]);
      order.changeAnswered(4, 2, value);
      order.requestAnswered([value], () => {});
      for (let i = 0; i < 20; i++) {
        const list = { _server_id: 8 };
        order.sending([list]);
        for (let k = 0; k < 90; k++) order.changeAnswered(1000 + 4 * (90 * i + k), 10 + 90 * i + k, { _server_id: 1000 });
        order.requestAnswered([list], () => {});
      }
      // a push the hub wrote before that change, late
      order.pushed(4, 1, value);
      assert.notEqual(order.values(4, value), value, 'an older value was applied');
    } finally {
      ChangeOrder.keep = keep;
    }
  });

  it('a request never answered stops holding after ChangeOrder.wait', () => {
    const { order } = setup();
    const m = model(1);
    const wait = ChangeOrder.wait;
    try {
      ChangeOrder.wait = -1;
      order.sending([m]);
      order.pushed(1, 9, m);
      assert.equal(order.values(1, target), target);
    } finally {
      ChangeOrder.wait = wait;
    }
  });

  it('a new session forgets the numbers and the request in flight', () => {
    const { queue, order } = setup();
    const a = model(1);
    const b = model(2);
    queue.add(a);
    order.sending([b]);
    order.changeAnswered(3, 10);
    order.reset();
    order.pushed(1, 1, a);
    assert.notEqual(order.values(1, target), target); // still queued: leaves with the new session
    order.pushed(2, 1, b);
    assert.equal(order.values(2, target), target);
    order.pushed(3, 1, model(3));
    assert.equal(order.values(3, target), target);
  });
});

describe('FileSystem with the order', () => {
  afterEach(() => {
    FileSystem._objects_to_send.clear();
  });

  it('a push written before a local change does not put the old value back; a newer one does, once answered', () => {
    const order = new ChangeOrder((m) => FileSystem._objects_to_send.has(m.model_id));
    const fs = Object.create(FileSystem.prototype);
    fs._hub = { order };
    const s = new Str('start');
    const sid = 990001;
    s._server_id = sid;
    FileSystem._models.set(sid, s);
    const apply = (m, calls) => FileSystem._apply_from_hub(() => calls.forEach(([f, a]) => m[f](...a)));
    try {
      // the program changes it, the request leaves with it
      s.set('mine');
      assert.ok(FileSystem._objects_to_send.has(s.model_id));
      FileSystem._objects_to_send.clear();
      order.sending([s]);
      // a push the hub wrote before the change arrives: kept aside
      fs.make_channel_eval(binary([['seq', sid, 5], ['str', sid, 'old']]));
      assert.equal(s.get(), 'mine');
      // the answer: the change came after it
      fs.send_data_eval(binary([['seq', sid, 7]]));
      order.requestAnswered([s], apply);
      assert.equal(s.get(), 'mine');

      // again, but the push brings a value written after the change (another user changed it since)
      s.set('mine2');
      FileSystem._objects_to_send.clear();
      order.sending([s]);
      fs.make_channel_eval(binary([['seq', sid, 12], ['str', sid, 'theirs']]));
      assert.equal(s.get(), 'mine2');
      fs.send_data_eval(binary([['seq', sid, 10]]));
      order.requestAnswered([s], apply);
      assert.equal(s.get(), 'theirs');
      // applied as a value of the hub: not sent back
      assert.equal(FileSystem._objects_to_send.size, 0);

      // a push without numbers (older hub) is applied at once, as before
      s.set('mine3');
      fs.make_channel_eval(binary([['str', sid, 'plain']]));
      assert.equal(s.get(), 'plain');
    } finally {
      FileSystem._models.delete(sid);
    }
  });
});
