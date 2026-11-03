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
const { FileSystem, Model } = require('..');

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
      const sizes = table._shards.map((shard) => shard.size);
      assert.ok(Math.max(...sizes) < 200, `stride ${stride}: ${Math.max(...sizes)} ids in one Map, 100 expected`);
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
