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

// The models in memory and their arrays, without a hub : the answers of the hub are written by hand, in the form
// the hub writes them. Runs the built dist.
//
//   npm test                              (SPINAL_SLOW_TESTS=1 also fills the table past 2^23 models)

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Model, Lst, ModelArrays } = require('..');

// applies answers of the hub, without one
const fs = Object.create(FileSystem.prototype);
const apply = (...lines) =>
  fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
// without a hub, the changes of the models of the hub would be sent forever
after(() => FileSystem._objects_to_send.clear());
// ids like the ones of the hub : addresses, multiples of 16, above 2^32
let lastId = 0x7f3a00000000;
const newId = () => (lastId += 16);

/** an answer creating a Model with Str attributes : [lines, id of the model, ids of the attributes] */
function modelWith(names) {
  const id = newId();
  const ids = names.map(() => newId());
  const lines = [`_w(${id},"Model");`, ...ids.map((sid) => `_w(${sid},"Str");`)];
  ids.forEach((sid, i) => lines.push(`FSo[${sid}].set(dUriC('${names[i]}'));`));
  lines.push(`FSo[${id}].set_attr({`, ...names.map((name, i) => `"${name}":FSo[${ids[i]}],`), '});');
  return [lines, id, ids];
}

describe('the models of the hub in memory', () => {
  it('FileSystem._objects reads and writes like an object', () => {
    const o = FileSystem._objects;
    const a = new Model();
    const id = newId();
    o[id] = a;
    assert.equal(o[id], a);
    assert.equal(o[String(id)], a);
    assert.equal(FileSystem._models.get(id), a);
    assert.equal(FileSystem._models.get(String(id)), a);
    assert.ok(id in o);
    assert.ok(Object.prototype.hasOwnProperty.call(o, id));
    assert.ok(Object.keys(o).includes(String(id)));
    const seen = [];
    for (const key in o) seen.push(key);
    assert.ok(seen.includes(String(id)));
    assert.equal(o[id + 16], undefined);
    assert.ok(!(id + 16 in o));
    // not the canonical form of an id : a property of its own, as in an object
    o['1e3'] = a;
    assert.equal(o['1e3'], a);
    assert.equal(o[1000], undefined);
    delete o['1e3'];
    delete o[id];
    assert.ok(!(id in o));
    Object.defineProperty(o, id, { value: a, writable: true, enumerable: true, configurable: true });
    assert.equal(FileSystem._models.get(id), a);
    assert.equal(o.then, undefined); // awaiting it gives it back
    delete o[id];
  });

  it('forEachModel walks every model with its server id', () => {
    const [lines, id, ids] = modelWith(['name', 'type']);
    apply(...lines);
    const walked = new Map();
    FileSystem.forEachModel((model, sid) => walked.set(sid, model));
    for (const sid of [id, ...ids]) assert.equal(walked.get(sid), FileSystem._objects[sid]);
    assert.equal(walked.size, FileSystem._models.count());
  });

  it('spreads the ids of the hub over all its Maps, whatever their pattern', () => {
    for (const stride of [16, 256, 65536, 2 ** 32]) {
      const table = new (require('../dist/FileSystem/ModelTable').ModelTable)();
      for (let i = 0; i < 6400; i++) table.set(0x7f0000000000 + stride * i, null);
      // (a loop: with a stride of 2^32 each id has its group of 64 Maps, too many sizes for the arguments of Math.max)
      let most = 0;
      for (const group of table._groups.values()) for (const shard of group) most = Math.max(most, shard.size);
      assert.ok(most < 200, `stride ${stride}: ${most} ids in one Map, 100 expected`);
    }
  });

  it('holds more than 2^23 models', { skip: !process.env.SPINAL_SLOW_TESTS && 'set SPINAL_SLOW_TESTS=1' }, () => {
    const table = new (require('../dist/FileSystem/ModelTable').ModelTable)();
    const model = new Model();
    const started = Date.now();
    for (let i = 0; i < 9e6; i++) table.set(0x7f0000000000 + 16 * i, model);
    assert.equal(table.count(), 9e6);
    assert.equal(table.get(0x7f0000000000 + 16 * 8999999), model);
    let walked = 0;
    table.forEach(() => walked++);
    assert.equal(walked, 9e6);
    assert.ok(Date.now() - started < 60000, 'slow inserts');
  });

  it('the arrays of a model of the hub keep growing when it changes', () => {
    const [lines, id, ids] = modelWith(['name', 'type']);
    apply(...lines);
    const model = FileSystem._objects[id];
    const name = FileSystem._objects[ids[0]];
    assert.deepEqual(model._attribute_names, ['name', 'type']);
    assert.deepEqual(name._parents, [model]);
    model.add_attr('extra', 'x');
    assert.deepEqual(model._attribute_names, ['name', 'type', 'extra']);
    const other = new Model();
    other.add_attr('shared', name);
    assert.deepEqual(name._parents, [model, other]);
    other.rem_attr('shared');
    model.rem_attr('type');
    assert.deepEqual(name._parents, [model]);
    assert.deepEqual(model._attribute_names, ['name', 'extra']);
  });
});

describe('the arrays the models share', () => {
  it('models with the same attribute names share one frozen array', () => {
    const [a, idA] = modelWith(['name', 'type']);
    const [b, idB] = modelWith(['name', 'type']);
    apply(...a, ...b);
    const ma = FileSystem._objects[idA];
    const mb = FileSystem._objects[idB];
    assert.deepEqual(ma._attribute_names, ['name', 'type']);
    assert.equal(ma._attribute_names, mb._attribute_names);
    assert.ok(Object.isFrozen(ma._attribute_names));
    // made by a program, the same names give the same array
    const local = new Model({ name: 'n', type: 't' });
    assert.equal(local._attribute_names, ma._attribute_names);
    assert.equal(new Model()._attribute_names, ModelArrays.NO_NAMES);
  });

  it('a model that changes gets another array, the others keep theirs', () => {
    const [a, idA] = modelWith(['name', 'type']);
    const [b, idB] = modelWith(['name', 'type']);
    apply(...a, ...b);
    const ma = FileSystem._objects[idA];
    const mb = FileSystem._objects[idB];
    ma.add_attr('extra', 'x');
    assert.deepEqual(ma._attribute_names, ['name', 'type', 'extra']);
    assert.deepEqual(mb._attribute_names, ['name', 'type']);
    assert.equal(ma.extra.get(), 'x');
    mb.rem_attr('name');
    assert.deepEqual(mb._attribute_names, ['type']);
    assert.deepEqual(ma._attribute_names, ['name', 'type', 'extra']);
    assert.equal(mb.name, undefined);
    ma.rem_attr('type');
    assert.deepEqual(ma._attribute_names, ['name', 'extra']);
    assert.equal(ma._attribute_names, new Model({ name: 1, extra: 2 })._attribute_names);
    // set_attr, as the hub does for a model that changed
    ma.set_attr({ name: ma.name, other: ma.extra });
    assert.deepEqual(ma._attribute_names, ['name', 'other']);
  });

  it('a model with many attributes keeps an array of its own, changed in place', () => {
    const model = new Model();
    const count = ModelArrays.max_shared_names + 8;
    for (let i = 0; i < count; i++) model.add_attr(`key${i}`, i);
    const names = model._attribute_names;
    assert.equal(names.length, count);
    assert.ok(!Object.isFrozen(names));
    model.add_attr('one_more', 1);
    assert.equal(model._attribute_names, names);
    model.rem_attr('key3');
    assert.equal(model._attribute_names, names);
    assert.equal(names.length, count);
    assert.ok(!names.includes('key3'));
  });

  it('past max_layouts, new names are no longer shared', () => {
    const max = ModelArrays.max_layouts;
    ModelArrays.max_layouts = 0;
    try {
      const a = new Model({ never_seen_before: 1 });
      const b = new Model({ never_seen_before: 1 });
      assert.notEqual(a._attribute_names, b._attribute_names);
      assert.deepEqual(a._attribute_names, ['never_seen_before']);
      a.add_attr('second', 2);
      assert.deepEqual(a._attribute_names, ['never_seen_before', 'second']);
      assert.deepEqual(b._attribute_names, ['never_seen_before']);
    } finally {
      ModelArrays.max_layouts = max;
    }
  });

  it('the brothers hold their parent itself, a second parent gives an array of its own', () => {
    const [lines, id, ids] = modelWith(['name', 'type', 'id']);
    const list = newId();
    const items = [newId(), newId(), newId()];
    apply(
      ...lines,
      `_w(${list},"Lst");`,
      ...items.map((sid) => `_w(${sid},"Str");`),
      ...items.map((sid, i) => `FSo[${sid}].set(dUriC('item${i}'));`),
      `var tmp = FSo[${list}];`,
      ...items.map((sid, i) => `tmp.set_or_push(${i},FSo[${sid}]);`),
      `tmp.trim(${items.length});`
    );
    const model = FileSystem._objects[id];
    const [name, type, sid] = ids.map((x) => FileSystem._objects[x]);
    assert.deepEqual(name._parents, [model]);
    for (const m of [name, type, sid]) assert.equal(m._par, model); // no array for one parent
    assert.ok(Object.isFrozen(name._parents));
    const lst = FileSystem._objects[list];
    const [i0, i1, i2] = items.map((x) => FileSystem._objects[x]);
    assert.deepEqual(i0._parents, [lst]);
    assert.equal(i0._par, lst);
    assert.equal(i2._par, lst);

    const other = new Model();
    other.add_attr('shared', i0);
    assert.deepEqual(i0._parents, [lst, other]);
    assert.ok(Array.isArray(i0._par)); // two parents: an array of its own
    assert.deepEqual(i1._parents, [lst]);
    other.rem_attr('shared');
    assert.deepEqual(i0._parents, [lst]);
    lst.splice(1, 1);
    assert.deepEqual(i1._parents, []);
    assert.deepEqual(i2._parents, [lst]);
    assert.equal(lst.length, 2);
    // a program adding items to the list
    lst.push('pushed');
    lst.unshift('first');
    assert.deepEqual(lst[0]._parents, [lst]);
    assert.deepEqual(lst[lst.length - 1]._parents, [lst]);
    assert.deepEqual(lst.get(), ['first', 'item0', 'item2', 'pushed']);
  });

  it('binds models that had no process', () => {
    const [a, idA] = modelWith(['name']);
    const [b, idB] = modelWith(['name']);
    apply(...a, ...b);
    const ma = FileSystem._objects[idA];
    const mb = FileSystem._objects[idB];
    assert.equal(ma._processes, ModelArrays.NO_PROCESSES);
    let calls = 0;
    const process = ma.bind(() => calls++, false);
    assert.equal(ma._processes.length, 1);
    assert.equal(mb._processes, ModelArrays.NO_PROCESSES);
    assert.equal(ModelArrays.NO_PROCESSES.length, 0);
    ma.unbind(process);
    assert.equal(ma._processes.length, 0);
    assert.equal(calls, 0);
  });

  it('no code outside the connector can change a shared array', () => {
    const model = new Model({ name: 'n' });
    assert.throws(() => model._attribute_names.push('x'), TypeError);
    assert.throws(() => ModelArrays.NO_PROCESSES.push(null), TypeError);
    assert.deepEqual(new Model({ name: 'n' })._attribute_names, ['name']);
  });
});

describe('typed arrays', () => {
  it('are created, set from the state of the hub, resized (they threw: base_type gave the model class)', () => {
    const { TypedArray_Int32, TypedArray_Float64 } = require('..');
    const a = new TypedArray_Int32([2, 3]);
    assert.ok(a.get() instanceof Int32Array);
    assert.equal(a.get().length, 6);
    a._set_state('2,2,2,1,2,3,4');
    assert.deepEqual(Array.from(a.get()), [1, 2, 3, 4]);
    assert.equal(a._get_state(), '2,2,2,1,2,3,4');
    a.resize([3]);
    assert.deepEqual(Array.from(a.get()), [1, 2, 3]);
    const f = new TypedArray_Float64(2);
    f.set([0.5, -1e-9, 3]);
    assert.ok(f.get() instanceof Float64Array);
    assert.deepEqual(Array.from(f.get()), [0.5, -1e-9, 3]);
    assert.equal(typeof f.toString(), 'string');
  });
});

describe('requests in binary and JSON (HubCommands)', () => {
  const { Lst: L, Model: M, Val, Str, Bool, Ptr, TypedArray_Float64, TypedArray_Int32 } = require('..');
  const { CommandWriter } = require('../dist/FileSystem/HubCommands');
  // a random tree of every model, the same for a seed
  function tree(seed) {
    let s = seed;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const leaves = [];
    const leaf = () => {
      const k = pick(['val', 'val', 'str', 'str', 'bool', 'f64', 'i32', 'ptr']);
      let m;
      if (k === 'val') m = new Val(pick([0, -0.5, 856.9, 0.1 + 0.2, 1e21, 1e20, 5e-324, NaN, Infinity, -Infinity, 12345678901234567890, Math.floor(rnd() * 1e6) - 5e5, rnd() * 1e4]));
      else if (k === 'str') m = new Str(pick(['', 'a b', 'é,:%+', '\ud83d\ude00', 'half \ud83d', '[,]"\\{', String(rnd())]));
      else if (k === 'bool') m = new Bool(rnd() < 0.5);
      else if (k === 'f64') { m = new TypedArray_Float64(); m.resize([3]); for (let i = 0; i < 3; i++) m.set_val(i, rnd() * 1e6); }
      else if (k === 'i32') { m = new TypedArray_Int32(); m.resize([2, 2]); for (let i = 0; i < 4; i++) m.set_val(i, Math.floor(rnd() * 2000) - 1000); }
      else m = new Ptr(leaves.length ? pick(leaves) : undefined);
      leaves.push(m);
      return m;
    };
    const node = (depth) => {
      if (depth > 3 || rnd() < 0.25) return leaf();
      if (rnd() < 0.4) {
        const l = new L();
        for (let n = Math.floor(rnd() * 6); n > 0; n--) l.push(node(depth + 1));
        return l;
      }
      const m = new M();
      for (let n = 1 + Math.floor(rnd() * 5); n > 0; n--) {
        const key = pick(['name', 'value', 'children', 'é_x', 'a-b', '$k']);
        if (!m.has_attribute || !m[key]) m.add_attr(key, node(depth + 1));
      }
      return m;
    };
    return node(0);
  }
  const write = (root, writer) => {
    // the same temporary ids for each write
    FileSystem._cur_tmp_server_id = 1000;
    const out = { cre: '', mod: '', later: [], taken: [], registered: [], w: writer };
    FileSystem.set_server_id_if_necessary(out, root);
    return writer ? writer.toText() : out.cre + out.mod;
  };

  it('writes what the text writes (turned back into text), for random trees of every model', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const text = write(tree(seed));
      assert.ok(text.length > 0);
      assert.equal(write(tree(seed), new CommandWriter('binary')), text, `binary, tree ${seed}`);
      assert.equal(write(tree(seed), new CommandWriter('json')), text, `json, tree ${seed}`);
    }
  });

  it('gives the program commands in its body, or nothing when one is not well formed', () => {
    const w = new CommandWriter('binary');
    w.val(17, 1.5);
    const body = w.body('S1', 'l 3 123456789012 L 4 /a%20b R 0 SpinalNode ');
    assert.ok(body instanceof Uint8Array);
    assert.equal(body[0], 1);
    assert.equal(w.body('S1', 'l 3 12abc '), undefined);
    const json = JSON.parse(new CommandWriter('json').body('S1', 'C 9 1,2,3 E '));
    assert.deepEqual(json, [1, ['s', 'S1'], ['C', 9, 'X', '1,2,3'], ['E']]);
  });
});
