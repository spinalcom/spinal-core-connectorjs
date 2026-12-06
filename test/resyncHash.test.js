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

// The resync hashes (SpinalHub docs/feature-resync-hashes.md): the hash is the hub's, the walk sees what it holds.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Model, Lst, Val, Str, Ptr, TypedArray_Float64 } = require('..');
const { murmur3_x86_128, hashHex, BranchWalk, ownHash } = require('../dist/FileSystem/ResyncHash');

let next = 1000;
/** gives server ids, as a model the hub knows */
function known(model) {
  model._server_id = (next += 4);
  for (const name of model._attribute_names || []) known(model[name]);
  if (typeof model.set_or_push === 'function') for (let i = 0; i < model.length; i++) known(model[i]);
  return model;
}

describe('resync hashes', () => {
  it('is MurmurHash3_x86_128 (the SMHasher verification value)', () => {
    const key = new Uint8Array(256);
    const all = new Uint8Array(256 * 16);
    for (let i = 0; i < 256; i++) {
      key[i] = i;
      const h = murmur3_x86_128(key, i, undefined, 256 - i);
      new DataView(all.buffer).setUint32(16 * i, h[0], true);
      new DataView(all.buffer).setUint32(16 * i + 4, h[1], true);
      new DataView(all.buffer).setUint32(16 * i + 8, h[2], true);
      new DataView(all.buffer).setUint32(16 * i + 12, h[3], true);
    }
    assert.equal(murmur3_x86_128(all, all.length)[0] >>> 0, 0xb3ece62a);
    assert.equal(hashHex(murmur3_x86_128(new Uint8Array(0), 0)), '0'.repeat(32));
  });

  it('changes with what a model holds, not with what another one holds', () => {
    const a = known(new Model({ name: 'x', n: 1, items: new Lst([new Val(1), new Str('é')]) }));
    const walk = () => {
      const w = new BranchWalk(2);
      const i = w.walk(a);
      return { all: hashHex(w.hashOf(i)), own: hashHex(w.ownOf(i)) };
    };
    const before = walk();
    assert.deepEqual(walk(), before);
    a.items[1].set('e');
    const after = walk();
    assert.notEqual(after.all, before.all);
    assert.equal(after.own, before.own); // the root itself holds the same ids
    a.n.set(-0);
    const zero = walk();
    a.n.set(0);
    assert.deepEqual(walk(), zero); // -0 is 0
  });

  it('walks each model once, not through pointers; a typed array is opaque', () => {
    const target = known(new Model({ big: new Lst([new Val(1), new Val(2)]) }));
    const shared = known(new Val(5));
    const root = known(new Model({ p: new Ptr(target), a: shared, b: new Model({ again: shared }), t: new TypedArray_Float64([2], [1, 2]) }));
    root.b.again = shared;
    const w = new BranchWalk(100);
    w.walk(root);
    assert.ok(!w.models.includes(target));
    assert.equal(w.models.filter((m) => m === shared).length, 1);
    assert.equal(w.opaque[w.models.indexOf(root.t)], true);
    assert.equal(ownHash(root.t), undefined);
    // the root is always a branch, small models are not
    assert.deepEqual(w.branches.map((b) => w.models[b.index]), [root]);
  });
});
