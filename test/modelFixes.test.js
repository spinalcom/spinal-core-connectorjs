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
