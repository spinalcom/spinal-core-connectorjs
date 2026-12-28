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


// A reference of the hub to a model not in memory (bug hunt 2026-12-19, H03-1): the hub believed the session had the
// model (the answer with its creation was lost on the way). The item or attribute became an empty new Model, and
// the next write of the list sent it to the hub as a new model in place of the other program's item. A stand-in now
// keeps the id: the list written refers to the real model, the stand-in is never written. Without a hub.
//
//   npm test

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Model, Lst } = require('..');

const fs = Object.create(FileSystem.prototype);
const applyJs = (...lines) =>
  fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
after(() => FileSystem._objects_to_send.clear());
let lastId = 0x7f5b00000000;
const newId = () => (lastId += 16);

/** what the program's next batch writes (text) */
function written() {
  const out = FileSystem._get_chan_data(Infinity);
  return out.cre + out.mod;
}
const creations = (text, type) => (text.match(new RegExp(`N \\d+ ${type} `, 'g')) || []).length;

describe('a reference of the hub to a model not in memory', () => {
  for (const format of ['javascript', 'json']) {
    it(`a list item (${format} answer): the list written refers to it, no empty model is created`, () => {
      const list = newId();
      const known = newId();
      const unknown = newId();
      applyJs(`_w(${list},"Lst");`, `_w(${known},"Model");`);
      if (format === 'javascript') {
        applyJs(`var tmp = FSo[${list}];`, `tmp.set_or_push(0,FSo[${known}]);`, `tmp.set_or_push(1,FSo[${unknown}]);`,
          'tmp.trim(2);');
      } else {
        fs.send_data_eval({ format: 'json', data: { v: 1, m: [[list, null, 'L', [known, unknown]]] } });
      }
      const lst = FileSystem._models.get(list);
      assert.equal(lst.length, 2);
      assert.equal(lst[1]._server_id, unknown, 'the item keeps the id of the hub');
      FileSystem._objects_to_send.clear();
      lst.push(new Model({ n: 1 }));
      const text = written();
      assert.equal(creations(text, 'Model'), 1, `only the new item is created: ${text}`);
      assert.match(text, new RegExp(`C ${list} ${known},${unknown},\\d+ `), `the list refers to ${unknown}: ${text}`);
    });
  }

  it('an attribute: the object written refers to it; the stand-in itself is never written', () => {
    const obj = newId();
    const unknown = newId();
    applyJs(`_w(${obj},"Model");`, `FSo[${obj}].set_attr({`, `"child":FSo[${unknown}],`, '});');
    const model = FileSystem._models.get(obj);
    assert.equal(model.child._server_id, unknown);
    FileSystem._objects_to_send.clear();
    // the program writes into what it got: dropped, it would empty the real model
    model.child.add_attr({ x: 1 });
    model.add_attr({ other: 2 });
    const text = written();
    assert.equal(creations(text, 'Model'), 0, `no empty model created: ${text}`);
    assert.ok(!new RegExp(`C ${unknown} `).test(text), `the stand-in is not written: ${text}`);
    assert.ok(text.includes(String(unknown)), `the object refers to ${unknown}: ${text}`);
  });

  it('the model sent later replaces the stand-in in the table', () => {
    const list = newId();
    const unknown = newId();
    applyJs(`_w(${list},"Lst");`, `var tmp = FSo[${list}];`, `tmp.set_or_push(0,FSo[${unknown}]);`, 'tmp.trim(1);');
    applyJs(`_w(${unknown},"Model");`, `var tmp = FSo[${list}];`, `tmp.set_or_push(0,FSo[${unknown}]);`, 'tmp.trim(1);');
    const lst = FileSystem._models.get(list);
    assert.equal(lst[0], FileSystem._models.get(unknown));
    assert.ok(!FileSystem._stand_ins.has(unknown));
    assert.equal(FileSystem._objects[newId()], undefined, 'FSo[id] outside an answer: undefined as before');
  });

  for (const how of ['the hub creates it', 'its id comes: a model of this program, told first by another connection']) {
    it(`the model arrives (${how}): it takes the place of its stand-in in what holds it`, () => {
      const [list, obj, unknown] = [newId(), newId(), newId()];
      const ours = new Model({ n: 7 });
      const tmp = 3;
      if (how !== 'the hub creates it') {
        ours._server_id = tmp;
        FileSystem._tmp_objects[tmp] = ours;
      }
      applyJs(`_w(${list},"Lst");`, `_w(${obj},"Model");`, `var tmp = FSo[${list}];`, `tmp.set_or_push(0,FSo[${unknown}]);`, 'tmp.trim(1);',
        `FSo[${obj}].set_attr({`, `"child":FSo[${unknown}],`, '});');
      const lst = FileSystem._models.get(list);
      const model = FileSystem._models.get(obj);
      assert.ok(FileSystem._stand_ins.has(unknown));
      FileSystem._objects_to_send.clear();
      if (how === 'the hub creates it') applyJs(`_w(${unknown},"Model");`);
      else void FileSystem._tmp_id_to_real(tmp, unknown);
      const real = FileSystem._models.get(unknown);
      if (how !== 'the hub creates it') assert.equal(real, ours);
      assert.equal(lst[0], real);
      assert.equal(model.child, real);
      assert.ok(!FileSystem._stand_ins.has(unknown));
      assert.ok(!FileSystem._objects_to_send.has(lst.model_id) && !FileSystem._objects_to_send.has(model.model_id), 'nothing is sent for it');
    });
  }
});
