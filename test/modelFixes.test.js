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

// Model sync edge cases without a hub: binds and unbinds within a round, pointers to a model created in the same
// batch, a registered class that can't be built without arguments (bug hunt 2026-12-19, round 12). Runs the built
// dist.
// Models without a hub: the errors found by the review of 2026-12-22 (lists cut past their end, lists of pointers,
// a model held twice by the same parent, states, copies, binds of a list of models). Runs the built dist.

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const C = require('..');
const { FileSystem, Model, Lst, Val, Str, Ptr, Directory, ModelProcessManager, spinalCore } = C;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// a model created in this round signals no change to its parents: the tests change models of an earlier round
const tick = new Model({ t: 0 });
const nextRound = async () => {
  tick.t.set(tick.t.get() + 1);
  await sleep(5);
};
after(() => FileSystem._objects_to_send.clear());

/** runs f with console.error caught: the texts logged */
function logged(f) {
  const errors = [];
  const error = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    f();
  } finally {
    console.error = error;
  }
  return errors;
}

describe('Lst.splice', () => {
  const list = () => new Lst([1, 2, 3, 4, 5]);

  it('a count past the end removes up to the end (the length went negative, the list was emptied)', () => {
    const l = list();
    const [d, e] = [l[3], l[4]];
    l.splice(3, 10);
    assert.equal(l.length, 3);
    assert.deepEqual(l.get(), [1, 2, 3]);
    assert.equal(l[3], undefined);
    assert.equal(d._parents.length, 0);
    assert.equal(e._parents.length, 0);
    l.push(6);
    assert.deepEqual(l.get(), [1, 2, 3, 6]);
    const all = list();
    all.splice(0, Infinity);
    assert.equal(all.length, 0);
  });

  it('a negative index counts from the end, as for an array', () => {
    const l = list();
    l.splice(-1);
    assert.deepEqual(l.get(), [1, 2, 3, 4]);
    l.splice(-2, 5);
    assert.deepEqual(l.get(), [1, 2]);
    l.splice(-10, 1);
    assert.deepEqual(l.get(), [2]);
  });

  it('nothing is removed for an index past the end, no index, a count of 0 or less', () => {
    const l = list();
    for (const args of [[5, 1], [9, 2], [undefined], [NaN, 1], [1, 0], [1, -3], [1, NaN], []]) {
      l.splice(...args);
      assert.equal(l.length, 5, JSON.stringify(args));
      assert.deepEqual(l.get(), [1, 2, 3, 4, 5], JSON.stringify(args));
    }
    l.splice(1);
    assert.deepEqual(l.get(), [1, 3, 4, 5]);
    l.splice(1, 2);
    assert.deepEqual(l.get(), [1, 5]);
    l.splice('0', '1');
    assert.deepEqual(l.get(), [5]);
  });
});

describe('pointers', () => {
  it('indexOf, contains and remove of a list of pointers take the pointer asked (they took the first)', () => {
    const [a, b, c] = [new Model({ n: 1 }), new Model({ n: 2 }), new Model({ n: 3 })];
    const [pa, pb, pc] = [new Ptr(a), new Ptr(b), new Ptr(c)];
    const l = new Lst([pa, pb, pc]);
    assert.equal(l.indexOf(pc), 2);
    assert.equal(l.indexOf(pb), 1);
    assert.equal(l.contains(new Ptr(new Model())), false);
    l.remove(pc);
    assert.equal(l.length, 2);
    assert.equal(l[0], pa);
    assert.equal(l[1], pb);
  });

  it('two pointers are equal when they have the same target', () => {
    const a = new Model({ n: 1 });
    const b = new Model({ n: 1 });
    assert.equal(new Ptr(a).equals(new Ptr(a)), true);
    assert.equal(new Ptr(a).equals(new Ptr(b)), false);
    assert.equal(new Ptr(1600).equals(new Ptr(1600)), true);
    assert.equal(new Ptr(1600).equals(new Ptr(1616)), false);
    assert.equal(new Ptr(1600).equals(1600), true);
    assert.equal(new Ptr(1600).equals(new Model()), false);
    assert.equal(new Ptr().equals(new Ptr()), true);
    assert.equal(new Ptr(a).equals(new Ptr()), false);
    // a pointer that only knows the id of its target, and one that has the model
    const onHub = new Model({ n: 1 });
    onHub._server_id = 3200;
    assert.equal(new Ptr(onHub).equals(new Ptr(3200)), true);
    assert.equal(new Ptr(3200).equals(new Ptr(onHub)), true);
    assert.equal(new Ptr(a).equals(new Ptr(3200)), false);
  });

  it('a copy points to the same target (it pointed to nothing)', () => {
    const a = new Model({ n: 1 });
    const copy = new Ptr(a).deep_copy();
    assert.ok(copy instanceof Ptr);
    assert.equal(copy.data.model, a);
    assert.equal(new Ptr(1600).deep_copy().data.value, 1600);
    const holder = new Model({ p: new Ptr(a), q: new Ptr(1600) });
    const held = holder.deep_copy();
    assert.equal(held.p.data.model, a);
    assert.notEqual(held.p, holder.p);
    assert.equal(holder.equals(held), true);
  });

  it('set from a model the hub does not have to another one is a change', () => {
    const [a, b] = [new Model({ n: 1 }), new Model({ n: 2 })];
    const p = new Ptr(a);
    assert.equal(p.set(b), true);
    assert.equal(p.data.model, b);
    assert.equal(p.set(b), false);
    const onHub = new Model();
    onHub._server_id = 4800;
    assert.equal(p.set(onHub), true);
    assert.equal(p.set(4800), false);
    assert.equal(p.set(4816), true);
  });

  it('its state is the id of its target (it was "[object Object]")', () => {
    const p = new Ptr(1600);
    assert.equal(p.get_state(), `${p.model_id}\n${p.model_id} Ptr 1600`);
    // a state taken, then put back
    const holder = new Model({ p: new Ptr(1616), v: 1 });
    const state = holder.get_state();
    holder.p.set(3200);
    holder.v.set(2);
    holder.set_state(state);
    assert.equal(holder.p.data.value, 1616);
    assert.equal(holder.v.get(), 1);
    // a pointer to a model the hub does not have yet keeps its target
    const local = new Model({ n: 1 });
    const q = new Ptr(local);
    q.set_state(q.get_state());
    assert.equal(q.data.model, local);
  });
});

if (C.TimeSeries) {
  describe('time series', () => {
    it('two series are not equal: a list of series finds the one asked', () => {
      const [a, b] = [new C.TimeSeries(), new C.TimeSeries()];
      assert.equal(a.equals(b), false);
      assert.equal(a.equals(a), true);
      const l = new Lst([a, b]);
      assert.equal(l.indexOf(b), 1);
    });
  });
}

describe('states of a list', () => {
  it('get_state gives every item, also one whose value is the id of a model of the state', () => {
    const l = new Lst();
    l.push(new Val(l.model_id));
    l.push(new Val(7));
    const state = l.get_state();
    assert.equal(state.split('\n').length, 4, state);
    // the state put back after a change
    l[0].set(1);
    l[1].set(2);
    l.set_state(state);
    assert.deepEqual(l.get(), [l.model_id, 7]);
  });

});

describe('an item of a list replaced by its index', () => {
  it('leaves no attribute name on the list', () => {
    const l = new Lst([1, 2, 3]);
    const old = l[1];
    const item = new Val(20);
    l.set_or_push(1, item);
    assert.equal(l[1], item);
    assert.deepEqual(l.get(), [1, 20, 3]);
    assert.equal(l._attribute_names.length, 0);
    assert.equal(old._parents.length, 0);
    assert.deepEqual(item._parents, [l]);
    l.mod_attr('0', new Val(10));
    l.set_or_push(3, 4);
    assert.deepEqual(l.get(), [10, 20, 3, 4]);
    assert.equal(l._attribute_names.length, 0);
    // a list the hub sends again shifted by one: every item replaced
    const big = new Lst();
    const items = [];
    for (let i = 0; i < 2000; i++) items.push(new Val(i));
    for (let i = 0; i < 1999; i++) big.push(items[i]);
    for (let i = 0; i < 1999; i++) big.set_or_push(i, items[i + 1]);
    assert.equal(big._attribute_names.length, 0);
    assert.equal(big[0], items[1]);
    assert.equal(items[0]._parents.length, 0);
    assert.deepEqual(items[5]._parents, [big]);
    // a name that is no index of the list is an attribute, as before
    l.mod_attr('label', 'x');
    assert.deepEqual(l._attribute_names, ['label']);
  });
});

describe('a model held twice by the same parent', () => {
  it('keeps its parent while one of the two is left, and its destructor waits for the last', async () => {
    const child = new Val(1);
    let destroyed = 0;
    child.destructor = () => destroyed++;
    const parent = new Model();
    parent.add_attr('a', child);
    parent.add_attr('b', child);
    let calls = 0;
    parent.bind(() => calls++, false);
    await nextRound();
    parent.rem_attr('a');
    assert.deepEqual(child._parents, [parent]);
    assert.equal(destroyed, 0);
    await nextRound();
    calls = 0;
    child.set(2);
    await nextRound();
    assert.equal(calls, 1);
    parent.rem_attr('b');
    assert.equal(child._parents.length, 0);
    assert.equal(destroyed, 1);
  });

  it('in a list: pop, splice and a replaced item', () => {
    const item = new Val(1);
    let destroyed = 0;
    item.destructor = () => destroyed++;
    const l = new Lst();
    l.push(item);
    l.push(new Val(2));
    l.push(item);
    l.push(item);
    assert.equal(l.pop(), item);
    assert.deepEqual(item._parents, [l]);
    l.splice(0, 1);
    assert.deepEqual(item._parents, [l]);
    assert.equal(destroyed, 0);
    assert.equal(l[1], item);
    l.set_or_push(1, new Val(3));
    assert.equal(item._parents.length, 0);
    assert.equal(destroyed, 1);
    // as an attribute and as an item of the same list
    const both = new Lst();
    both.push(item);
    both.add_attr('first', item);
    both.pop();
    assert.deepEqual(item._parents, [both]);
    both.rem_attr('first');
    assert.equal(item._parents.length, 0);
  });
});

describe('add_attr of a name the model has', () => {
  it('the new model takes the place, the name stays once and the old model is let go (the error is still logged)', () => {
    const m = new Model({ a: 1, b: 2 });
    const old = m.a;
    const errors = logged(() => m.add_attr('a', 5));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /attribute a already exists/);
    assert.equal(m.a.get(), 5);
    assert.deepEqual(m._attribute_names, ['a', 'b']);
    assert.deepEqual(m.get(), { a: 5, b: 2 });
    assert.equal(old._parents.length, 0);
    assert.deepEqual(m.a._parents, [m]);
    // the same model again: nothing changes
    const same = m.a;
    logged(() => m.add_attr('a', same));
    assert.deepEqual(m._attribute_names, ['a', 'b']);
    assert.deepEqual(same._parents, [m]);
    // through the object form
    logged(() => m.add_attr({ b: 7, c: 8 }));
    assert.deepEqual(m._attribute_names, ['a', 'b', 'c']);
    assert.deepEqual(m.get(), { a: 5, b: 7, c: 8 });
  });

  it('a name that is a method of the model is still taken as an attribute, as before', () => {
    const m = new Model();
    const errors = logged(() => m.add_attr('size', 3));
    assert.equal(errors.length, 1);
    assert.equal(m.size.get(), 3);
    assert.deepEqual(m._attribute_names, ['size']);
    assert.deepEqual(m.get(), { size: 3 });
  });
});

describe('has_been_directly_modified', () => {
  it('is true for a model changed after one of its children in the same round', async () => {
    const m = new Model({ x: 1 });
    const seen = [];
    m.bind(() => seen.push(m.has_been_directly_modified()), false);
    await nextRound();
    m.x.set(2);
    m.add_attr('y', 3);
    await nextRound();
    m.x.set(4);
    await nextRound();
    m.add_attr('z', 3);
    m.x.set(5);
    await nextRound();
    assert.deepEqual(seen, [true, false, true]);
  });
});

describe('copies', () => {
  it('the copy of a typed array has its own values (it shared the buffer)', () => {
    for (const Type of [C.TypedArray_Float64, C.TypedArray_Int32]) {
      const a = new Type(3);
      a.set_val(0, 5);
      const copy = a.deep_copy();
      assert.ok(copy instanceof Type);
      assert.equal(copy.get(0), 5);
      copy.set_val(0, 9);
      assert.equal(a.get(0), 5);
      assert.equal(copy.get(0), 9);
    }
  });

  it('the copy of a list of another class is of that class (a Directory was copied as a Lst)', () => {
    assert.ok(new Directory().deep_copy() instanceof Directory);
    class FixesNamedList extends Lst {}
    ModelProcessManager.register_models(FixesNamedList, 'FixesNamedList');
    const l = new FixesNamedList([1, 2, 3]);
    const copy = l.deep_copy();
    assert.ok(copy instanceof FixesNamedList);
    assert.deepEqual(copy.get(), [1, 2, 3]);
    assert.notEqual(copy[0], l[0]);
    // a list of fixed size
    class FixesTriple extends Lst {
      static_length() {
        return 3;
      }
    }
    ModelProcessManager.register_models(FixesTriple, 'FixesTriple');
    const t = new FixesTriple();
    const n = t.length;
    t[0].set(4);
    t[n - 1].set(6);
    const tc = t.deep_copy();
    assert.ok(tc instanceof FixesTriple);
    assert.deepEqual(tc.get(), t.get());
    assert.notEqual(tc[0], t[0]);
    // a class that can't be built without arguments: a plain list, as before
    class FixesNeedsArgs extends Lst {
      constructor(owner) {
        super();
        this.owner = owner.name;
      }
    }
    const na = new FixesNeedsArgs({ name: 'o' });
    na.push(1);
    const nac = na.deep_copy();
    assert.ok(nac instanceof Lst);
    assert.deepEqual(nac.get(), [1]);
    // a plain list
    const plain = new Lst([new Model({ a: 1 })]).deep_copy();
    assert.equal(plain.constructor, Lst);
    assert.deepEqual(plain.get(), [{ a: 1 }]);
  });
});

describe('bind of a list of models', () => {
  it('binds every model, with one process (only the first was bound)', async () => {
    const [a, b, c] = [new Model({ v: 1 }), new Model({ v: 1 }), new Model({ v: 1 })];
    let calls = 0;
    const process = globalThis.bind([a, b, c], () => calls++);
    await nextRound();
    assert.equal(calls, 1, 'once at construction');
    b.v.set(2);
    await nextRound();
    assert.equal(calls, 2);
    a.v.set(2);
    c.v.set(2);
    await nextRound();
    assert.equal(calls, 3, 'once per round');
    assert.deepEqual(process._models, [a, b, c]);
    process.destructor();
    c.v.set(3);
    await nextRound();
    assert.equal(calls, 3);
    // one model, without a first call
    let single = 0;
    const p = globalThis.bind(a, () => single++, false);
    assert.ok(p);
    await nextRound();
    assert.equal(single, 0);
    a.v.set(5);
    await nextRound();
    assert.equal(single, 1);
  });
});

describe('spinalCore.version', () => {
  it('is the version of the package (it said 2.5.22)', () => {
    const version = require(path.join(__dirname, '..', 'package.json')).version;
    assert.equal(spinalCore.version, version);
    assert.equal(ModelProcessManager.spinal.version, version);
    assert.equal(FileSystem.CONNECTOR, `spinal-core-connectorjs/${version}`);
  });
});

describe('equals() given something that is not a model', () => {
  const others = [undefined, null, 5, 'x', true, {}, { a: 1 }, [], [1, 2]];

  it('a model with attributes, a file, a path: not equal (it threw)', () => {
    const models = [new Model({ a: 1 }), new Model(), new C.File('f', 0), new C.Path()];
    for (const model of models) {
      for (const other of others) assert.equal(model.equals(other), false, `${model.constructor.name} / ${JSON.stringify(other)}`);
    }
    // models are compared as before
    assert.equal(new Model({ a: 1 }).equals(new Model({ a: 1 })), true);
    assert.equal(new Model({ a: 1 }).equals(new Model({ a: 2 })), false);
    assert.equal(new Model({ a: 1 }).equals(new Model({ b: 1 })), false);
    assert.equal(new Model({ a: 1 }).equals(new Model({ a: 1, b: 1 })), false);
    // a model of another copy of the library (no instanceof): by its attributes
    const foreign = { _attribute_names: ['a'], a: new Val(1) };
    assert.equal(new Model({ a: 1 }).equals(foreign), true);
  });

  it('a list: not equal to undefined or null (it threw), equal to an array of its values as before', () => {
    for (const list of [new Lst(), new Lst([1, 2]), new C.Vec(), new Directory()]) {
      assert.equal(list.equals(undefined), false);
      assert.equal(list.equals(null), false);
    }
    assert.equal(new Lst([1, 2]).equals([1, 2]), true);
    assert.equal(new Lst([1, 2]).equals([1, 3]), false);
    assert.equal(new Lst([1, 2]).equals(new Lst([1, 2])), true);
  });

  it('a list of models asked for a value: not found (indexOf, contains and remove threw)', () => {
    const [a, b] = [new Model({ a: 1 }), new Model({ a: 2 })];
    const list = new Lst([a, b]);
    for (const other of others) {
      assert.equal(list.indexOf(other), -1);
      assert.equal(list.contains(other), false);
      list.remove(other);
    }
    assert.equal(list.length, 2);
    assert.equal(list.indexOf(b), 1);
    assert.equal(list.equals('ab'), false);
  });
});
