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
