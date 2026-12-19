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

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const path = require('path');
const { FileSystem, Model, Ptr, ModelProcessManager, Process } = require('..');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// a model created in this round signals no change to its parents: the tests change models of an earlier round
const tick = new Model({ t: 0 });
const nextRound = async () => {
  tick.t.set(tick.t.get() + 1);
  await sleep(5);
};
after(() => FileSystem._objects_to_send.clear());

describe('binds within a round', () => {
  it('a callback unbound by an earlier callback of the same round is not called', async () => {
    const a = new Model({ x: 1 });
    const b = new Model({ y: 1 });
    let calls = 0;
    let late;
    a.bind(() => b.unbind(late), false);
    late = b.bind(() => calls++, false);
    await nextRound();
    a.x.set(2);
    b.y.set(2);
    await nextRound();
    assert.equal(calls, 0);
    b.y.set(3);
    await nextRound();
    assert.equal(calls, 0);
  });

  it('a bind asking a first call, unbound before the round, is not called; a destroyed process neither', async () => {
    const m = new Model({ x: 1 });
    let calls = 0;
    const p = m.bind(() => calls++, true);
    m.unbind(p);
    await nextRound();
    assert.equal(calls, 0);
    let pcalls = 0;
    const q = new Process(m, false);
    q.onchange = () => pcalls++;
    await nextRound();
    m.x.set(5);
    q.destructor();
    await nextRound();
    assert.equal(pcalls, 0);
  });

  it('unbind(f) of a function bound twice unbinds both', async () => {
    const m = new Model({ x: 1 });
    let calls = 0;
    const f = () => calls++;
    m.bind(f, false);
    m.bind(f, false);
    m.unbind(f);
    assert.equal(m._processes.length, 0);
    await nextRound();
    m.x.set(2);
    await nextRound();
    assert.equal(calls, 0);
  });

  it('a callback that throws does not stop the others of the round; the error is still thrown (uncaught)', () => {
    // in a process of its own: the error is uncaught, as before
    const code = `
      const { Model, ModelProcessManager } = require(${JSON.stringify(path.join(__dirname, '..'))});
      const errors = [];
      process.on('uncaughtException', (e) => errors.push(e.message));
      const a = new Model({ x: 1 }), b = new Model({ y: 1 });
      let other = 0;
      a.bind(() => { throw new Error('bug of the app'); }, false);
      b.bind(() => other++, false);
      ModelProcessManager._counter += 2; // a round after their creation
      setTimeout(() => {
        a.x.set(2); b.y.set(2);
        setTimeout(() => { console.log(JSON.stringify({ other, errors })); process.exit(0); }, 30);
      }, 5);`;
    const out = JSON.parse(execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim().split('\n').pop());
    assert.deepEqual(out, { other: 1, errors: ['bug of the app'] });
  });
});

describe('pointers to a model new in the batch', () => {
  it('every pointer written with its temporary id gets the id of the hub', () => {
    const target = new Model({ label: 't' });
    const p1 = new Ptr(target);
    const p2 = new Ptr(target);
    const out = { cre: '', mod: '', later: [], taken: [], registered: [] };
    FileSystem._register(out, p1);
    FileSystem._register(out, p2);
    const tmp = target._server_id;
    assert.ok(tmp & 3);
    assert.equal(p1.data.value, tmp);
    assert.equal(p2.data.value, tmp);
    // what the answer of the hub runs
    for (const m of out.registered) FileSystem._tmp_id_to_real(m._server_id, 0x7f3b00000000 + 16 * out.registered.indexOf(m));
    assert.equal(p1.data.value, target._server_id);
    assert.equal(p2.data.value, target._server_id);
    assert.ok(!(target._server_id & 3));
    FileSystem._objects_to_send.clear();
  });
});

describe('a registered class that throws when built without arguments', () => {
  const fs = Object.create(FileSystem.prototype);
  const apply = (...lines) =>
    fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
  let lastId = 0x7f3c00000000;
  const newId = () => (lastId += 16);

  it('its models are loaded as plain models of the type; the rest of the answer is applied', () => {
    class R12NeedsArgs extends Model {
      constructor(graph) {
        super();
        this.add_attr('size_of', graph.size);
      }
    }
    ModelProcessManager.register_models(R12NeedsArgs, 'R12NeedsArgs');
    const errors = [];
    const error = console.error;
    console.error = (...a) => errors.push(a.join(' '));
    const [bad, str, after] = [newId(), newId(), newId()];
    try {
      apply(`_w(${bad},"R12NeedsArgs");`, `_w(${str},"Str");`, `FSo[${str}].set(dUriC('kept'));`,
        `FSo[${bad}].set_attr({"label":FSo[${str}],});`, `_w(${after},"Model");`);
    } finally {
      console.error = error;
    }
    const m = FileSystem._models.get(bad);
    assert.ok(m instanceof Model);
    assert.equal(ModelProcessManager.get_object_class(m), 'R12NeedsArgs');
    assert.equal(m.label.get(), 'kept');
    assert.ok(FileSystem._models.get(after) instanceof Model);
    assert.equal(errors.filter((e) => e.includes('error while applying')).length, 0);
    // the same instance when an answer sends it again
    apply(`_w(${bad},"R12NeedsArgs");`, `FSo[${str}].set(dUriC('again'));`);
    assert.equal(FileSystem._models.get(bad), m);
    assert.equal(m.label.get(), 'again');
  });
});

describe('typed arrays sent by the hub', () => {
  const fs = Object.create(FileSystem.prototype);
  const apply = (...lines) =>
    fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
  let lastId = 0x7f3d00000000;
  const newId = () => (lastId += 16);

  it('are built with their values (as the hub writes them), and the models after them in the answer too', () => {
    const { TypedArray_Float64, TypedArray_Int32 } = require('..');
    const [f, i, after] = [newId(), newId(), newId()];
    const errors = [];
    const error = console.error;
    console.error = (...a) => errors.push(a.join(' '));
    try {
      apply(`_w(${f},"TypedArray_Float64");`, `FSo[${f}].set('1,4,NaN,-Infinity,1e+21,0.30000000000000004');`,
        `_w(${i},"TypedArray_Int32");`, `FSo[${i}].set('2,2,2,1,-2,3,2147483647');`, `_w(${after},"Model");`);
    } finally {
      console.error = error;
    }
    assert.deepEqual(errors, []);
    const fa = FileSystem._models.get(f);
    assert.ok(fa instanceof TypedArray_Float64 && fa.get() instanceof Float64Array);
    assert.deepEqual(Array.from(fa.get()), [NaN, -Infinity, 1e21, 0.30000000000000004]);
    const ia = FileSystem._models.get(i);
    assert.ok(ia instanceof TypedArray_Int32 && ia.get() instanceof Int32Array);
    assert.deepEqual(ia.size(), [2, 2]);
    assert.deepEqual(Array.from(ia.get()), [1, -2, 3, 2147483647]);
    assert.ok(FileSystem._models.get(after) instanceof Model);
    // and written back as they came
    assert.equal(fa._get_state(), '1,4,NaN,-Infinity,1e+21,0.30000000000000004');
    const fresh = new TypedArray_Float64([2, 3]);
    assert.equal(fresh.get().length, 6);
  });
});

describe('a model of a type this program does not know', () => {
  const fs = Object.create(FileSystem.prototype);
  const apply = (...lines) =>
    fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
  let lastId = 0x7f3e00000000;
  const newId = () => (lastId += 16);

  it('keeps its type name, and its instance when the type is registered later and the hub sends it again', () => {
    const [id, str] = [newId(), newId()];
    apply(`_w(${id},"R12Later");`, `_w(${str},"Str");`, `FSo[${str}].set(dUriC('v'));`,
      `FSo[${id}].set_attr({"label":FSo[${str}],});`);
    const m = FileSystem._models.get(id);
    assert.equal(ModelProcessManager.get_object_class(m), 'R12Later');
    const copy = m.deep_copy();
    assert.equal(ModelProcessManager.get_object_class(copy), 'R12Later');
    assert.equal(copy.label.get(), 'v');
    class R12Later extends Model {}
    ModelProcessManager.register_models(R12Later, 'R12Later');
    // a new session after a restart of the hub: the hub sends every model again
    apply(`_w(${id},"R12Later");`, `_w(${str},"Str");`, `FSo[${str}].set(dUriC('w'));`,
      `FSo[${id}].set_attr({"label":FSo[${str}],});`);
    assert.equal(FileSystem._models.get(id), m);
    assert.equal(m.label.get(), 'w');
  });
});

describe('writing a batch', () => {
  let commandWriter;
  try {
    commandWriter = require('../dist/FileSystem/HubCommands').CommandWriter; // 2.7: binary commands
  } catch (error) {
    commandWriter = undefined; // 2.5: text only
  }
  const formats = commandWriter ? ['text', 'binary'] : ['text'];
  let lastId = 0x7f3f00000000;
  const known = () => {
    const m = new Model();
    m._server_id = lastId += 16;
    return m;
  };
  /** the batch of the changed models, as the connection writes it: [out, its text] */
  const batch = (format) => {
    const writer = format === 'binary' ? new commandWriter('binary', true, true) : undefined;
    const out = FileSystem._get_chan_data(Infinity, writer);
    return [out, writer ? writer.toText() : out.cre + out.mod];
  };
  const quiet = (fn) => {
    const errors = [];
    const error = console.error;
    console.error = (...a) => errors.push(a.map(String).join(' '));
    try {
      return [fn(), errors];
    } finally {
      console.error = error;
    }
  };

  for (const format of formats) {
    it(`a chain of 5,000 new models is written whole (${format})`, () => {
      FileSystem._objects_to_send.clear();
      const root = known();
      const head = new Model({ i: 0 });
      let cur = head;
      for (let i = 1; i < 5000; i++) {
        const next = new Model({ i });
        cur.add_attr('next', next);
        cur = next;
      }
      root.add_attr('head', head);
      const [[out, text], errors] = quiet(() => batch(format));
      assert.deepEqual(errors, []);
      // the 5,000 models and their 5,000 values
      assert.equal(out.registered.length, 10000);
      assert.equal((text.match(/N \d+ Model /g) || []).length, 5000);
      assert.equal((text.match(/:\d+,next:\d+ /g) || []).length, 4999);
      assert.ok(cur._server_id & 3);
      for (const m of out.registered) delete FileSystem._tmp_objects[m._server_id];
    });

    it(`a model whose write fails half-way: what it wrote is taken back, the others are written (${format})`, () => {
      FileSystem._objects_to_send.clear();
      class R12HalfWritten extends Model {
        _get_fs_data(out) {
          FileSystem.set_server_id_if_necessary(out, this);
          // a part of a command, then an error (a stack overflow, a bug of a model class)
          if (out.w) out.w.mod.u8(12);
          else out.mod += `C ${this._server_id} `;
          throw new Error('half-written');
        }
      }
      const parent = known();
      const child = new Model({ label: 'new' });
      parent.add_attr('child', child);
      parent.add_attr('bad', new R12HalfWritten());
      const other = known();
      other.add_attr('ok', new Model({ v: 5 }));
      const [[out, text], errors] = quiet(() => batch(format));
      assert.equal(errors.length, 1);
      assert.ok(errors[0].includes('cannot be sent'));
      // nothing of the parent; its new models without a temporary id; the other model whole
      assert.ok(!text.includes(`C ${parent._server_id} `), text);
      assert.equal(child._server_id, undefined);
      assert.equal(parent.bad._server_id, undefined);
      assert.ok(text.includes(`C ${other._server_id} ok:`), text);
      assert.ok(!/C \d+ $/.test(text) && !/C \d+ C /.test(text), text);
      for (const m of out.registered) delete FileSystem._tmp_objects[m._server_id];
    });
  }
});

describe('a directory item without name', () => {
  it('is skipped when a file is looked up by name (it made every store and load of its directory throw)', () => {
    const { Directory, File } = require('..');
    const { spinalCore } = require('../dist/Spinalcore');
    const dir = new Directory();
    // a File whose name and pointer the hub lost: only its _info is left
    const broken = new File('lost', new Model());
    for (const attr of ['name', '_created_at', '_ptr']) broken.rem_attr(attr);
    assert.equal(broken.name, undefined);
    dir.push(broken);
    dir.add_file('kept', new Model({ v: 1 }));
    assert.equal(dir.has('kept'), true);
    assert.equal(dir.has('other'), false);
    assert.equal(dir.find('kept').name.get(), 'kept');
    assert.equal(dir.detect((x) => spinalCore._named(x, 'kept')).name.get(), 'kept');
    assert.equal(dir.detect((x) => spinalCore._named(x, 'other')), undefined);
  });
});

describe('a deep graph', () => {
  it('a change at the end of a chain of 100,000 models reaches the root, binds called, no stack overflow (round 13)', async () => {
    const root = new Model();
    let leaf = root;
    for (let i = 0; i < 100000; i++) {
      const next = new Model();
      leaf.add_attr('c', next);
      leaf = next;
    }
    leaf.add_attr('v', 0);
    await nextRound();
    let calls = 0;
    root.bind(() => calls++, false);
    await nextRound();
    leaf.v.set(1); // threw RangeError (Maximum call stack size exceeded) from _signal_change
    assert.equal(ModelProcessManager._modlist.has(root.model_id), true);
    await nextRound();
    assert.equal(calls, 1);
  });

  it('signals the parents in the order of the recursive walk, each once', async () => {
    // a diamond: a -> b, c ; b, c -> d ; a change of d: d, b, a, c in that order
    const d = new Model({ v: 0 });
    const b = new Model({ d });
    const c = new Model({ d });
    const a = new Model({ b, c });
    await nextRound();
    await nextRound();
    ModelProcessManager._modlist.clear();
    d.v.set(1);
    const order = [...ModelProcessManager._modlist.values()];
    assert.deepEqual(order.map((m) => (m === d.v ? 'v' : m === d ? 'd' : m === b ? 'b' : m === c ? 'c' : m === a ? 'a' : '?')),
      ['v', 'd', 'b', 'a', 'c']);
    await nextRound();
  });
});
