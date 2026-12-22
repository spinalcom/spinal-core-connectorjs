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


// The changes of the lists as such (SpinalHub 4.6.15 alpha, 'list-delta', docs/feature-list-delta.md of SpinalHub), in
// the connector: the version of a list, a change of the hub applied at an index, the changes made here written with
// the version they were made on. listDeltaHub.test.js runs programs against a real hub.

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Lst, Str } = require('..');
const { CommandWriter, binaryToText } = require('../dist/FileSystem/HubCommands');
const { applyBinary } = require('../dist/FileSystem/HubAnswer');
const { ChangeOrder } = require('../dist/FileSystem/ChangeOrder');
const { ModelArrays } = require('../dist/Models/ModelArrays');
const { requestText } = require('./requestText');

after(() => FileSystem._objects_to_send.clear());

let next = 9000;
function known(model) {
  model._server_id = (next += 4);
  if (typeof model.set_or_push === 'function') for (let i = 0; i < model.length; i++) known(model[i]);
  return model;
}
const str = (text) => known(new Str(text));
/** a list the hub has, written once (no change waits) */
function list(...texts) {
  const l = known(new Lst(texts.map((t) => new Str(t))));
  l._merge_ops = undefined;
  return l;
}
const texts = (l) => Array.from({ length: l.length }, (_, i) => l[i].get());
const fromHub = (fn) => {
  let result;
  FileSystem._apply_from_hub(() => (result = fn()));
  return result;
};
/** the list is at version of the session S1, as after a whole list of the hub */
const at = (l, version, epoch = 'S1') => fromHub(() => l._list_set(version, epoch, Array.from({ length: l.length }, (_, i) => l[i])));
const ids = (...models) => models.map((m) => m._server_id).join(',');

/** what the list writes in a batch for a hub that follows the versions (session S1), and the text of the batch again */
function written(l, { delta = true, epoch = 'S1', format = 'binary' } = {}) {
  const w = new CommandWriter(format, true, true, delta, delta ? epoch : undefined);
  const out = { cre: '', mod: '', w, later: [], registered: [] };
  l._get_fs_data(out);
  const type = format === 'binary' ? 'application/x-spinal-commands' : 'application/json';
  const body = w.body('S', '');
  const sent = requestText(typeof body === 'string' ? Buffer.from(body) : Buffer.from(body), type);
  return { sent: sent.replace(/^s S /, '').replace(/E $/, ''), again: w.toText(), w };
}

describe('the version of a list', () => {
  it('a whole list of the hub gives it; a change made on it is applied, at its index', () => {
    const l = list('a', 'b', 'c');
    assert.equal(l._lv, undefined);
    at(l, 4);
    assert.equal(l._lv, 4);
    const [x, y] = [str('x'), str('y')];
    let calls = 0;
    l.bind(() => calls++, false);
    assert.equal(fromHub(() => l._list_splice(5, 'S1', 1, 1, [x, y], 4)), true);
    assert.deepEqual(texts(l), ['a', 'x', 'y', 'c']);
    assert.equal(l._lv, 5);
    assert.equal(l.has_been_modified(), true);
    // an append, a remove at the end, at the start
    assert.equal(fromHub(() => l._list_splice(6, 'S1', 4, 0, [str('z')], 5)), true);
    assert.equal(fromHub(() => l._list_splice(7, 'S1', 4, 1, [], 4)), true);
    assert.equal(fromHub(() => l._list_splice(8, 'S1', 0, 2, [], 2)), true);
    assert.deepEqual(texts(l), ['y', 'c']);
    assert.equal(l._lv, 8);
    assert.equal(l._merge_ops, undefined, 'a change of the hub is not one to send');
  });

  it('a change the list has already is skipped; one made on another version is not applied', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    assert.equal(fromHub(() => l._list_splice(4, 'S1', 0, 1, [], 2)), true, 'the change that made the version it is at');
    assert.equal(fromHub(() => l._list_splice(2, 'S1', 0, 1, [], 2)), true);
    assert.deepEqual(texts(l), ['a', 'b', 'c']);
    assert.equal(l._lv, 4);
    // a change was missed
    assert.equal(fromHub(() => l._list_splice(6, 'S1', 0, 1, [], 2)), false);
    assert.deepEqual(texts(l), ['a', 'b', 'c']);
    assert.equal(l._lv, undefined);
    // nothing is applied until the whole list comes
    assert.equal(fromHub(() => l._list_splice(7, 'S1', 0, 1, [], 2)), false);
    at(l, 7);
    assert.equal(fromHub(() => l._list_splice(8, 'S1', 0, 1, [], 2)), true);
    assert.deepEqual(texts(l), ['b', 'c']);
  });

  it('the version of another session, or of a hub started again, says nothing', () => {
    const l = list('a', 'b');
    at(l, 4, 'S1');
    assert.equal(fromHub(() => l._list_splice(5, 'S2', 0, 1, [], 1)), false);
    assert.equal(fromHub(() => l._list_splice(1, 'S2', 0, 1, [], 1)), false, 'not taken for a change it has');
    assert.equal(fromHub(() => l._list_splice(5, undefined, 0, 1, [], 1)), false);
    assert.deepEqual(texts(l), ['a', 'b']);
    // without a session no version is kept
    fromHub(() => l._list_set(9, undefined, [l[0], l[1]]));
    assert.equal(l._lv, undefined);
  });

  it('a change that does not fit the list is not applied', () => {
    const l = list('a', 'b', 'c');
    at(l, 1);
    assert.equal(fromHub(() => l._list_splice(2, 'S1', 4, 0, [str('x')], 4)), false, 'past the end');
    at(l, 1);
    assert.equal(fromHub(() => l._list_splice(2, 'S1', 2, 2, [], 1)), false, 'more items than it holds');
    at(l, 1);
    assert.equal(fromHub(() => l._list_splice(2, 'S1', 0, 1, [], 5)), false, 'another length');
    at(l, 1);
    assert.equal(fromHub(() => l._list_splice(2, 'S1', 0, 0, [undefined], 4)), false, 'an item it does not have');
    assert.deepEqual(texts(l), ['a', 'b', 'c']);
  });

  it('a change made here, or a whole list without a version, leaves the list at no version', () => {
    for (const change of [
      (l) => l.push(new Str('x')),
      (l) => l.pop(),
      (l) => l.unshift(new Str('x')),
      (l) => l.shift(),
      (l) => l.splice(1, 1),
      (l) => l.insert(1, [new Str('x')]),
      (l) => l.remove(l[1]),
      (l) => l.remove_ref(l[1]),
      (l) => l.mod_attr('1', new Str('x')),
      (l) => l.clear(),
      (l) => l.set(['a', 'b']),
      (l) => l.concat([new Str('x')]),
      (l) => l.toggle_ref(l[0]),
      (l) => fromHub(() => (l.set_or_push(1, str('x')), l.trim(3))),
      (l) => fromHub(() => l.trim(3)),
    ]) {
      const l = list('a', 'b', 'c');
      at(l, 4);
      change(l);
      assert.equal(l._lv, undefined, String(change));
      assert.equal(fromHub(() => l._list_splice(5, 'S1', 0, 0, [str('y')], l.length + 1)), false, String(change));
    }
    // a change that changes nothing keeps it
    const l = list('a', 'b', 'c');
    at(l, 4);
    l.splice(5, 1);
    l.trim(10);
    l.remove(new Str('zzz'));
    assert.equal(l._lv, 4);
  });

  it('an older whole list (an answer that comes late) does not replace a later one', () => {
    const l = list('a', 'b', 'c');
    at(l, 6);
    fromHub(() => l._list_set(5, 'S1', [l[0]]));
    assert.deepEqual(texts(l), ['a', 'b', 'c']);
    assert.equal(l._lv, 6);
    fromHub(() => l._list_set(6, 'S1', [l[0], undefined]));
    assert.deepEqual(texts(l), ['a', 'b'], 'the same version again is applied (an item left as it is: no id)');
    fromHub(() => l._list_set(2, 'S2', [l[1]]));
    assert.deepEqual(texts(l), ['b'], 'another session: applied');
    assert.equal(l._lv, 2);
  });
});

describe('items put in and taken out at an index', () => {
  it('gives the list Array.splice gives, with the parents of the items kept right (an item held twice too)', () => {
    let seed = 12345;
    const random = (n) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const pool = Array.from({ length: 12 }, (_, i) => str(`i${i}`));
    for (let round = 0; round < 40; round++) {
      const l = known(new Lst());
      const ref = [];
      for (let step = 0; step < 60; step++) {
        const index = random(ref.length + 1);
        const removed = random(Math.min(4, ref.length - index) + 1);
        const items = Array.from({ length: random(4) }, () => pool[random(pool.length)]);
        if (random(5) === 0) fromHub(() => l._splice_in(index, removed, items));
        else l._splice_in(index, removed, items);
        ref.splice(index, removed, ...items);
        assert.equal(l.length, ref.length);
        for (let i = 0; i < ref.length; i++) assert.equal(l[i], ref[i], `round ${round} step ${step} item ${i}`);
        assert.equal(Object.keys(l).filter((k) => /^\d+$/.test(k)).length, ref.length, 'no index left past the end');
        for (const item of pool) {
          assert.equal(ModelArrays.hasParent(item, l), ref.includes(item), `round ${round} step ${step} parent of ${item.get()}`);
        }
      }
      // the same through the methods of the programs
      for (const item of ref.slice()) l.remove_ref(item);
      assert.equal(l.length, 0);
      for (const item of pool) assert.equal(ModelArrays.hasParent(item, l), false);
    }
  });

  it('insert puts the items where it did (the items after are not taken out and pushed back anymore)', () => {
    const cases = [0, 1, 2, 3, 7, -1, 1.5, '1', NaN, undefined];
    for (const index of cases) {
      const l = list('a', 'b', 'c');
      const before = [l[0], l[1], l[2]];
      const [x, y] = [new Str('x'), new Str('y')];
      l.insert(index, [x, y]);
      const place = Math.trunc(Number(index));
      const want = !(place < 3) ? 3 : place < 0 ? 0 : place;
      const ref = ['a', 'b', 'c'];
      ref.splice(want, 0, 'x', 'y');
      assert.deepEqual(texts(l), ref, `insert at ${index}`);
      for (const item of before) assert.ok(l.indexOf_ref(item) >= 0, 'the same models');
      assert.equal(l.has_been_modified(), true);
    }
    const typed = list('a');
    typed.insert(0, ['x']);
    assert.ok(typed[0] instanceof Str, 'a value becomes a model, as push does');
    assert.deepEqual(texts(typed), ['x', 'a']);
    const empty = list('a');
    empty.insert(0, []);
    assert.equal(empty._merge_ops, undefined);
  });

  it('a class with its own push or pop has them called', () => {
    class Counted extends Lst {
      push(value, force) {
        this.pushes = (this.pushes || 0) + 1;
        return super.push(value, force);
      }
    }
    const l = known(new Counted([new Str('a'), new Str('b')]));
    l.pushes = 0;
    l.insert(1, [new Str('x')]);
    assert.deepEqual(texts(l), ['a', 'x', 'b']);
    assert.equal(l.pushes, 1);
    at(l, 3);
    assert.equal(fromHub(() => l._list_splice(4, 'S1', 0, 1, [], 2)), true);
    assert.deepEqual(texts(l), ['x', 'b']);
  });
});

describe('the changes made here, for a hub that follows the versions', () => {
  it('go with the version they were made on, the next ones on the change before; the answer gives the version', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    const [d, e, f, b] = [str('d'), str('e'), str('f'), l[1]];
    l.push(d);
    l.unshift(e);
    l.insert(2, [f]);
    l.remove(b);
    const { sent, again, w } = written(l);
    const id = l._server_id;
    assert.equal(sent, `D ${id} 4,a,${ids(d)} D ${id} 0,S,0,0,${ids(e)} D ${id} 0,S,2,0,${ids(f)} D ${id} 0,X,${ids(b)} `);
    assert.equal(again, '', 'sent again another way, the batch does not carry them');
    assert.deepEqual(w.changedLists, [l]);
    assert.equal(l._merge_ops, undefined);
    assert.equal(l._lv, Lst.SENT_AT);
    // the hub made them on the version given: the list is the one of the hub
    assert.equal(l._list_ack(8, 'S1'), false);
    assert.equal(l._lv, 8);
    assert.equal(fromHub(() => l._list_splice(9, 'S1', 0, 1, [], 4)), true);
    assert.deepEqual(texts(l), ['a', 'f', 'c', 'd']);
  });

  it('pushes and removes alone go as before on any version; the list is at a version only when the hub says so', () => {
    const l = list('a', 'b');
    const [c, a] = [str('c'), l[0]];
    l.push(c);
    l.remove(a);
    const id = l._server_id;
    // no version known: on none (the hub merges them and sends its list)
    assert.equal(written(l).sent, `D ${id} 0,A,${ids(c)} D ${id} 0,X,${ids(a)} `);
    assert.equal(l._lv, Lst.SENT);
    assert.equal(l._list_ack(undefined, 'S1'), false, 'nothing to write again: the hub made them');
    assert.equal(l._lv, undefined);
    at(l, 12);
    const d = str('d');
    l.push(d);
    assert.equal(written(l).sent, `D ${id} 12,a,${ids(d)} `);
    assert.equal(l._list_ack(13, 'S1'), false);
    assert.equal(l._lv, 13);
  });

  it('changes at an index made on no known version write the whole list, whose version the answer gives', () => {
    const l = list('a', 'b', 'c');
    l.splice(0, 1);
    const { sent, w } = written(l);
    assert.equal(sent, `C ${l._server_id} ${ids(l[0], l[1])} `);
    assert.deepEqual(w.wholeLists, [l]);
    assert.equal(l._lv, Lst.SENT);
    l._list_ack(3, 'S1');
    assert.equal(l._lv, 3);
    // the version of another session is none
    l.pop();
    assert.match(written(l, { epoch: 'S2' }).sent, /^C /);
    // a change of the hub applied while a change made here waits: its version is not the one of the list anymore
    at(l, 5, 'S2');
    l.unshift(str('x'));
    at(l, 6, 'S2');
    assert.match(written(l, { epoch: 'S2' }).sent, /^C /);
  });

  it('a change at an index the hub refused has the list written again, whole', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    l.pop();
    assert.match(written(l).sent, /^D \d+ 4,s,2,1 $/);
    assert.equal(l._list_ack(undefined, 'S1'), true);
    assert.equal(l._lv, undefined);
    assert.equal(written(l).sent, `C ${l._server_id} ${ids(l[0], l[1])} `);
    // an answer that never names the list counts as a refusal
    at(l, 9);
    l.pop();
    written(l);
    assert.equal(l._list_ack(undefined, 'S1'), true);
    written(l);
    // the answer of another session is not for this list
    at(l, 9);
    l.pop();
    written(l);
    assert.equal(l._list_ack(10, 'S2'), false);
    assert.equal(l._lv, Lst.SENT_AT);
  });

  it('changes made while the request is on its way are made on the version its answer gives', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    l.pop();
    written(l);
    const x = str('x');
    l.unshift(x);
    assert.equal(l._lv, undefined);
    assert.equal(l._list_ack(5, 'S1'), false);
    assert.equal(l._lv, undefined, 'changed since: not the list of the hub');
    assert.equal(written(l).sent, `D ${l._server_id} 5,s,0,0,${ids(x)} `);
    // refused: the changes made since go with the whole list
    l._list_ack(6, 'S1');
    l.pop();
    written(l);
    l.unshift(str('y'));
    assert.equal(l._list_ack(undefined, 'S1'), true);
    assert.equal(written(l).sent, `C ${l._server_id} ${ids(l[0], l[1], l[2])} `);
  });

  it('items taken out one after the other are one change; too many changes at an index write the whole list', () => {
    const l = list('a', 'b', 'c', 'd', 'e', 'f');
    at(l, 1);
    l.pop();
    l.pop();
    l.pop();
    assert.equal(written(l).sent, `D ${l._server_id} 1,s,3,3 `);
    l._list_ack(2, 'S1');
    l.shift();
    l.shift();
    assert.equal(written(l).sent, `D ${l._server_id} 2,s,0,2 `);
    l._list_ack(3, 'S1');
    for (let i = 0; i < Lst._max_changes + 1; i++) l.unshift(str(`n${i}`));
    assert.equal(l._merge_ops, null);
    assert.match(written(l).sent, /^C /);
    const big = known(new Lst(Array.from({ length: 200 }, (_, i) => new Str(`i${i}`))));
    big._merge_ops = undefined;
    at(big, 1);
    big.clear();
    assert.equal(written(big).sent, `C ${big._server_id}  `);
  });

  it('an item replaced is a change at its index', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    const x = str('x');
    l.mod_attr('1', x);
    assert.equal(written(l).sent, `D ${l._server_id} 4,s,1,1,${ids(x)} `);
  });

  it('a list that held an item twice sends a push and a remove of that item as they were made', () => {
    const l = list('a', 'b');
    at(l, 4);
    const a = l[0];
    l.push(a); // a b a
    l.remove(a); // b a: its first occurrence
    assert.equal(written(l).sent, `D ${l._server_id} 4,a,${ids(a)} D ${l._server_id} 0,X,${ids(a)} `);
    // a list that never did: an item pushed then removed is not sent at all
    const m = list('a', 'b');
    at(m, 4);
    const x = str('x');
    m.push(x);
    m.remove(x);
    assert.equal(written(m).sent, '');
    assert.equal(m._lv, undefined);
  });

  it('new items are created in the batch, by the changes that name them only', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    l.insert(1, [new Str('new')]);
    const w = new CommandWriter('binary', true, true, true, 'S1');
    const out = { cre: '', mod: '', w, later: [], registered: [] };
    l._get_fs_data(out);
    assert.equal(out.registered.length, 1);
    const sent = requestText(Buffer.from(w.body('S', '')), 'application/x-spinal-commands');
    assert.match(sent, /^s S N \d+ Str C \d+ new D \d+ 4,s,1,0,\d+ E $/);
    for (const model of out.registered) delete FileSystem._tmp_objects[model._server_id];
  });

  it('a hub that does not follow the versions gets what it got: A and X, or the whole list', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    const d = str('d');
    l.push(d);
    const pushed = written(l, { delta: false });
    assert.equal(pushed.sent, `A ${l._server_id} ${ids(d)} `);
    assert.equal(pushed.again, `C ${l._server_id} ${ids(l[0], l[1], l[2], l[3])} `);
    assert.equal(l._lv, undefined);
    l.insert(1, [str('x')]);
    assert.match(written(l, { delta: false }).sent, /^C /);
    l.pop();
    assert.match(written(l, { delta: false }).sent, /^C /);
    assert.equal(l._lv, undefined);
  });

  it('a hub with list-ops only: a push of an item held already, then its remove, go as they were made', () => {
    const l = list('a', 'b', 'a');
    const a = l[0];
    l.push(a); // a b a a
    l.remove(a); // b a a
    const { sent } = written(l, { delta: false });
    assert.equal(sent, `A ${l._server_id} ${ids(a)} X ${l._server_id} ${ids(a)} `);
    // an item the list did not hold: pushed then removed, nothing changed
    const m = list('a', 'b');
    const x = str('x');
    m.push(x);
    m.remove(x);
    assert.equal(written(m, { delta: false }).sent, '');
  });

  it('JSON commands carry them too; the text of the commands gives them back', () => {
    const l = list('a', 'b', 'c');
    at(l, 4);
    const d = str('d');
    l.push(d);
    l.splice(0, 1);
    const { sent, again } = written(l, { format: 'json' });
    assert.equal(sent, `D ${l._server_id} 4,a,${ids(d)} D ${l._server_id} 0,S,0,1 `);
    assert.equal(again, '');
    const w = new CommandWriter('binary', true, true, true, 'S1');
    w.listChange(40, 'A', 7, 0, 0, [5, 9]);
    w.listChange(40, 'S', undefined, 2, 1, [13]);
    w.listChange(44, 'X', undefined, 0, 0, [48]);
    assert.equal(binaryToText(w.mod.view()), 'D 40 7,a,5,9 D 40 0,S,2,1,13 D 44 0,X,48 ');
  });
});

describe('the answers of a hub that follows the versions', () => {
  const uv = (bytes, v) => {
    let n = BigInt(v);
    do {
      let b = Number(n & 0x7fn);
      n >>= 7n;
      if (n) b |= 0x80;
      bytes.push(b);
    } while (n);
  };
  const answer = (...ops) => {
    const bytes = [1];
    for (const [code, ...fields] of ops) {
      bytes.push(code);
      for (const field of fields) {
        if (Array.isArray(field)) {
          uv(bytes, field.length);
          for (const x of field) uv(bytes, x);
        } else uv(bytes, field);
      }
    }
    return Uint8Array.from(bytes);
  };
  const setup = (...lists) => {
    const models = new Map();
    const add = (m) => (models.set(m._server_id, m), m);
    for (const l of lists) {
      add(l);
      for (let i = 0; i < l.length; i++) add(l[i]);
    }
    const log = [];
    const target = {
      create() {},
      model: (id) => models.get(id),
      callback() {},
      tmpId() {},
      session() {},
      poll() {},
      listEpoch: () => 'S1',
      listStale: (id) => log.push(['stale', id]),
      listWhole: (id) => log.push(['whole', id]),
      listAck: (id, version) => log.push(['ack', id, version]),
    };
    return { models, add, log, target, apply: (data) => fromHub(() => applyBinary(data, target)) };
  };

  it('a list with its version, then its changes; a change that cannot be applied has the list asked again', () => {
    const l = list('a', 'b', 'c');
    const { add, log, apply } = setup(l);
    const [a, b, c] = [l[0], l[1], l[2]];
    const x = add(str('x'));
    const id = l._server_id;
    apply(answer([23, id, 7, [ids(a), 0, ids(c)].map(Number)]));
    assert.equal(l._lv, 7);
    assert.deepEqual(log, [['whole', id]]);
    apply(answer([24, id, 8, 1, 1, [x._server_id], 3], [24, id, 9, 3, 0, [b._server_id], 4]));
    assert.deepEqual(texts(l), ['a', 'x', 'c', 'b']);
    assert.equal(l._lv, 9);
    apply(answer([24, id, 11, 0, 1, [], 3]));
    assert.deepEqual(texts(l), ['a', 'x', 'c', 'b']);
    assert.deepEqual(log, [['whole', id], ['stale', id]]);
    // the whole list as before the versions (9) leaves the list at none
    apply(answer([23, id, 11, [a._server_id]]));
    assert.equal(l._lv, 11);
    apply(answer([9, id, [a._server_id]]));
    assert.equal(l._lv, undefined);
    assert.deepEqual(log.slice(2), [['whole', id], ['whole', id]]);
    // an item the program does not have: asked again
    at(l, 3);
    apply(answer([24, id, 4, 0, 0, [999999], 2]));
    assert.deepEqual(log[log.length - 1], ['stale', id]);
    assert.deepEqual(texts(l), ['a']);
  });

  it('the answer to the changes of a list: the version, or none', () => {
    const l = list('a');
    const { log, apply } = setup(l);
    apply(answer([25, l._server_id, 8], [25, 77, 0], [25, 78, 1]));
    assert.deepEqual(log, [['ack', l._server_id, 7], ['ack', 77, undefined], ['ack', 78, 0]]);
  });

  it('a truncated or senseless operation is refused', () => {
    const l = list('a');
    const { apply, target } = setup(l);
    assert.throws(() => applyBinary(answer([24, l._server_id, 4, 0, 0]).slice(0, -1), target));
    assert.throws(() => applyBinary(Uint8Array.from([1, 23, 5, 1, 0x80, 0x80, 0x80, 0x80, 0x10]), target));
    void apply;
  });

  it('a target without them (older code) reads the answer', () => {
    const calls = [];
    const m = { set_or_push: (...args) => calls.push(['set_or_push', ...args]), trim: (n) => calls.push(['trim', n]) };
    const target = { create() {}, model: (id) => (id === 64 ? m : { id }), callback() {}, tmpId() {}, session() {}, poll() {} };
    applyBinary(answer([23, 64, 3, [32, 0, 48]], [24, 64, 4, 0, 1, [], 2], [25, 64, 5]), target);
    assert.deepEqual(calls, [['set_or_push', 0, { id: 32 }], ['set_or_push', 2, { id: 48 }], ['trim', 3]]);
  });
});

describe('changes of the hub kept aside while a change made here waits', () => {
  const setup = () => {
    const queue = new Set();
    const order = new ChangeOrder((m) => queue.has(m));
    return { queue, order };
  };

  it('a whole list then its changes are applied in order once the request is answered before them', () => {
    const { order } = setup();
    const l = list('a', 'b', 'c');
    const id = l._server_id;
    const x = str('x');
    order.sending([l]);
    // the whole list (order 10), then two changes (11, 12), while the request is on its way
    order.pushed(id, 10, l);
    const first = order.values(id, l);
    assert.notEqual(first, l);
    first._list_set(4, 'S1', [l[0], l[1]]);
    order.endPush();
    order.pushed(id, 11, l);
    order.values(id, l)._list_splice(5, 'S1', 0, 0, [x], 3);
    order.endPush();
    order.pushed(id, 12, l);
    order.values(id, l)._list_splice(6, 'S1', 2, 1, [], 2);
    order.endPush();
    assert.deepEqual(texts(l), ['a', 'b', 'c'], 'nothing applied yet');
    // answered at 9: all were written after
    order.changeAnswered(id, 9);
    const results = [];
    order.requestAnswered([l], (model, calls) => fromHub(() => calls.forEach(([method, args]) => results.push(model[method](...args)))));
    assert.deepEqual(texts(l), ['x', 'a']);
    assert.equal(l._lv, 6);
    assert.deepEqual(results, [undefined, true, true]);
  });

  it('only the changes written after the change made here are applied, on the version its answer gave', () => {
    const { order } = setup();
    const l = list('a', 'b', 'c');
    const id = l._server_id;
    at(l, 4);
    l.pop();
    written(l);
    order.sending([l]);
    order.pushed(id, 10, l);
    order.values(id, l)._list_set(4, 'S1', [l[0], l[1], l[0]]);
    order.endPush();
    order.pushed(id, 12, l);
    order.values(id, l)._list_splice(6, 'S1', 0, 1, [], 1);
    order.endPush();
    // the change made here was made at 11, it gave the version 5
    order.changeAnswered(id, 11);
    l._list_ack(5, 'S1');
    const results = [];
    order.requestAnswered([l], (model, calls) => fromHub(() => calls.forEach(([method, args]) => results.push(model[method](...args)))));
    assert.deepEqual(results, [true]);
    assert.deepEqual(texts(l), ['b']);
    assert.equal(l._lv, 6);
  });

  it('a change kept aside that does not fit the list by then says so (the list is asked again)', () => {
    const { order } = setup();
    const l = list('a', 'b', 'c');
    const id = l._server_id;
    order.sending([l]);
    order.pushed(id, 12, l);
    order.values(id, l)._list_splice(6, 'S1', 0, 1, [], 2);
    order.endPush();
    order.changeAnswered(id, 11);
    const results = [];
    order.requestAnswered([l], (model, calls) => fromHub(() => calls.forEach(([method, args]) => results.push(model[method](...args)))));
    assert.deepEqual(results, [false]);
    assert.deepEqual(texts(l), ['a', 'b', 'c']);
  });
});
