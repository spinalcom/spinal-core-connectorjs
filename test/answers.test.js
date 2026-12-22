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

// The answers of SpinalHub 4.4.0 (binary by default, JSON for debugging): the decoders without a hub (written from
// the spec of the hub, docs/feature-answer-protocol.md), then the same answers of a real hub in the three formats,
// applied to the models: the same graph as the JavaScript evaluated. Runs the built dist.
//
//   SPINALHUB_BIN=/path/to/spinalhub_full_4.4.0 node --test test/answers.test.js

const { describe, it, after, before } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { FileSystem, ModelProcessManager } = require('..');
const { applyBinary, applyJson, readAnswer, AnswerError, decimalValue } = require('../dist/FileSystem/HubAnswer');

after(() => FileSystem._objects_to_send.clear());

// ---------------------------------------------------------------- writing binary answers (as the hub does)

function writer() {
  const bytes = [1];
  const w = {
    bytes,
    uv(v) {
      let n = BigInt(v);
      do {
        let b = Number(n & 0x7fn);
        n >>= 7n;
        if (n) b |= 0x80;
        bytes.push(b);
      } while (n);
      return w;
    },
    sv(v) {
      const n = BigInt(v);
      return w.uv(n >= 0n ? n << 1n : ((-n) << 1n) - 1n);
    },
    u8(v) {
      bytes.push(v);
      return w;
    },
    str(s) {
      const b = typeof s === 'string' ? Buffer.from(s, 'utf8') : Buffer.from(s);
      w.uv(b.length);
      for (const x of b) bytes.push(x);
      return w;
    },
    op(code) {
      bytes.push(code);
      return w;
    },
    done: () => Uint8Array.from(bytes),
  };
  return w;
}

/** a target recording what an answer does, with models that record their calls */
function recorder() {
  const log = [];
  const models = new Map();
  const target = {
    create: (id, type) => {
      log.push(['create', id, type]);
      const m = { id, calls: [] };
      for (const f of ['set', 'set_attr', 'set_or_push', 'trim']) m[f] = (...args) => m.calls.push([f, ...args]);
      models.set(id, m);
    },
    model: (id) => models.get(id),
    callback: (cb, id, error) => log.push(['callback', cb, id, error]),
    tmpId: (tmp, id) => log.push(['tmp', tmp, id]),
    session: (inst, s) => log.push(['session', inst, s]),
    poll: (inst) => log.push(['poll', inst]),
  };
  return { log, models, target };
}

describe('binary answers', () => {
  it('applies each operation as the JavaScript does', () => {
    const w = writer();
    w.op(13).uv(0).str('Sess1');
    w.op(12).uv(5).uv(0x7f3a00000010);
    w.op(1).uv(16).uv(1).uv(0).str('Model');
    w.op(1).uv(32).uv(1).uv(1).str('Val');
    w.op(1).uv(48).uv(3); // the 2nd name of the table
    w.op(1).uv(64).uv(0).str('Lst');
    w.op(2).uv(32).sv(-12).sv(-3);
    w.op(2).uv(48).sv(7).sv(0);
    w.op(3).uv(48);
    w.op(4).uv(32).str('é\u0000"\'');
    w.op(5).uv(32).u8(1);
    w.op(6).uv(32).uv(0x7f3a00000010);
    w.op(7).uv(16).uv(2).str('a').uv(32).str('b').uv(48);
    w.op(9).uv(64).uv(3).uv(32).uv(0).uv(48);
    w.op(10).uv(32).str('1,2,0.5,1');
    w.op(11).uv(3).uv(16).u8(0);
    w.op(11).uv(4).uv(0).u8(1);
    w.op(14).uv(2);
    const { log, models, target } = recorder();
    assert.equal(applyBinary(w.done(), target), 0);
    assert.deepEqual(log, [
      ['session', 0, 'Sess1'],
      ['tmp', 5, 0x7f3a00000010],
      ['create', 16, 'Model'],
      ['create', 32, 'Val'],
      ['create', 48, 'Val'],
      ['create', 64, 'Lst'],
      ['callback', 3, 16, false],
      ['callback', 4, 0, true],
      ['poll', 2],
    ]);
    assert.deepEqual(models.get(32).calls, [
      ['set', -12e-3],
      ['set', 'é\u0000"\''],
      ['set', 1],
      ['set', 0x7f3a00000010],
      ['set', '1,2,0.5,1'],
    ]);
    assert.deepEqual(models.get(48).calls, [['set', 7], ['set', NaN]]);
    assert.deepEqual(models.get(16).calls, [['set_attr', { a: models.get(32), b: models.get(48) }]]);
    assert.deepEqual(models.get(64).calls, [['set_or_push', 0, models.get(32)], ['set_or_push', 2, models.get(48)], ['trim', 3]]);
  });

  it('reads every 64-bit integer as the JavaScript literal is read (one rounding)', () => {
    const values = [0n, 1n, -1n, 2n ** 53n - 1n, 2n ** 53n + 1n, -(2n ** 53n) - 3n, 2n ** 63n - 1n, -(2n ** 63n),
      123456789012345678n, -987654321098765432n];
    let x = 0x9e3779b97f4a7c15n;
    for (let i = 0; i < 2000; i++) {
      x = (x * 6364136223846793005n + 1442695040888963407n) & (2n ** 64n - 1n);
      values.push(BigInt.asIntN(64, x >> BigInt(i % 64)));
    }
    for (const v of values) {
      const w = writer();
      w.op(1).uv(16).uv(0).str('Val');
      w.op(2).uv(16).sv(v).sv(0);
      w.op(6).uv(16).uv(BigInt.asUintN(64, v));
      const { models, target } = recorder();
      applyBinary(w.done(), target);
      const [[, man], [, ptr]] = models.get(16).calls;
      assert.equal(man, Number(String(v)), `sv ${v}`);
      assert.equal(ptr, Number(String(BigInt.asUintN(64, v))), `uv ${v}`);
    }
  });

  it('reads man and exp as the literal <man>e<exp> (the JavaScript of the hub), rounded once', () => {
    const mans = [1n, -1n, 7n, 8569n, 123456789n, -98765n, 2n ** 53n - 1n, 2n ** 53n + 1n, 30000000000000004n,
      1234567890123456789n, -(2n ** 63n), 2n ** 63n - 1n];
    let x = 0x2545f4914f6cdd1dn;
    for (let i = 0; i < 300; i++) {
      x = (x * 6364136223846793005n + 1442695040888963407n) & (2n ** 64n - 1n);
      mans.push(BigInt.asIntN(64, x >> BigInt(i % 60)));
    }
    for (let exp = -345; exp <= 330; exp += 1) {
      for (const man of exp % 7 === 0 ? mans : mans.slice(0, 12)) {
        const w = writer();
        w.op(1).uv(16).uv(0).str('Val');
        w.op(2).uv(16).sv(man).sv(exp);
        const { models, target } = recorder();
        applyBinary(w.done(), target);
        const want = Number(`${man}e${exp}`);
        assert.ok(Object.is(models.get(16).calls[0][1], want), `${man}e${exp}`);
        const json = { v: 1, m: [[16, 'Val', 'V', man >= -(2n ** 53n) && man <= 2n ** 53n ? Number(man) : String(man), exp]] };
        const j = recorder();
        applyJson(json, j.target);
        assert.ok(Object.is(j.models.get(16).calls[0][1], want), `json ${man}e${exp}`);
      }
    }
    // 4.3.0 computed man*(10**exp): 856.9 came back as 856.9000000000001
    assert.equal(decimalValue(8569, -1), 856.9);
    assert.equal(decimalValue(1, 1000), Infinity);
    assert.equal(decimalValue(-1, 1000), -Infinity);
    assert.equal(decimalValue(5, -324), 5e-324);
  });

  it('refuses a malformed answer after applying what comes before', () => {
    const good = writer().op(1).uv(16).uv(0).str('Val').op(2).uv(16).sv(5).sv(0).done();
    const cases = {
      'unknown operation': [...good, 99],
      'cut integer': [...good, 2, 0x90],
      'string past the end': [...good, 4, 16, 50, 65],
      'name never given': [...good, 1, 32, 7],
      'name index past the table': [...good, 1, 32, 1, 9, 1, 65],
      'integer over 64 bits': [...good, 14, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x02],
      'unknown version': [2, 14, 0],
    };
    for (const [what, bytes] of Object.entries(cases)) {
      const { models, target } = recorder();
      assert.throws(() => applyBinary(Uint8Array.from(bytes), target), AnswerError, what);
      if (what !== 'unknown version') assert.deepEqual(models.get(16).calls, [['set', 5]], what);
    }
  });

  it('never throws anything but AnswerError on random bytes, never loops', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 20000; i++) {
      const bytes = [1];
      for (let n = Math.floor(rnd() * 60); n > 0; n--) bytes.push(rnd() < 0.7 ? Math.floor(rnd() * 16) : Math.floor(rnd() * 256));
      const { target } = recorder();
      try {
        applyBinary(Uint8Array.from(bytes), target);
      } catch (error) {
        if (!(error instanceof AnswerError)) throw error;
      }
    }
  });

  it('skips and counts the operations on a model not in memory (the JavaScript stopped there)', () => {
    const w = writer().op(2).uv(999).sv(1).sv(0).op(1).uv(16).uv(0).str('Val').op(2).uv(16).sv(2).sv(0);
    const { models, target } = recorder();
    assert.equal(applyBinary(w.done(), target), 1);
    assert.deepEqual(models.get(16).calls, [['set', 2]]);
  });

  it('applies the operations after one the program fails to apply, then throws its error (bug hunt round 13)', () => {
    // a Val whose set throws (a subclass, a model of another kind), then a list item, a temporary id, a callback
    const w = writer().op(1).uv(16).uv(0).str('Val').op(1).uv(32).uv(0).str('Val');
    w.op(2).uv(16).sv(1).sv(0); // throws
    w.op(7).uv(16).uv(1).str('a').uv(32); // set_attr on a model without it: throws
    w.op(2).uv(32).sv(2).sv(0);
    w.op(12).uv(5).uv(48);
    w.op(11).uv(3).uv(32).u8(0);
    const { log, models, target } = recorder();
    const create = target.create;
    target.create = (id, type) => {
      create(id, type);
      if (id === 16) {
        models.get(16).set = () => { throw new Error('set refused'); };
        delete models.get(16).set_attr;
      }
    };
    assert.throws(() => applyBinary(w.done(), target), /set refused/);
    assert.deepEqual(models.get(32).calls, [['set', 2]]);
    assert.deepEqual(log.slice(2), [['tmp', 5, 48], ['callback', 3, 32, false]]);
  });

  it('gives each attribute its name: the same names again, names with the same hash, long ones, more names than it keeps', () => {
    // "Aa" and "BB" have the same hash (as "AaAa", "AaBB", "BBAa", "BBBB"); a name is decoded once per answer
    const long = 'n'.repeat(64);
    const longer = 'm'.repeat(65);
    const sets = [['name', 'Aa', 'BB'], ['BB', 'name', 'Aa'], ['é', 'è', 'e\u0301', ''], ['AaAa', 'AaBB', 'BBAa', 'BBBB'],
      [long, longer, long.slice(1) + 'x'], ['name', 'Aa', 'BB', 'é', long]];
    // 5,000 names of their own, then the first ones again
    const many = [];
    for (let i = 0; i < 5000; i++) many.push(`k${i}`);
    sets.push(many, ['k0', 'k4999', 'k4095', 'k4096', 'name', 'BB', 'Aa'], many.slice().reverse());
    const w = writer();
    sets.forEach((names, k) => {
      // the type: written in place, then as the entry 0 of the name table, then by this entry
      w.op(1).uv(16 * (k + 1));
      if (k === 0) w.uv(0).str('Model');
      else if (k === 1) w.uv(1).uv(0).str('Model');
      else w.uv(2);
    });
    sets.forEach((names, k) => {
      w.op(k % 2 ? 8 : 7).uv(16 * (k + 1)).uv(names.length);
      names.forEach((name, i) => w.str(name).uv(16 * ((i % sets.length) + 1)));
    });
    const { models, target } = recorder();
    assert.equal(applyBinary(w.done(), target), 0);
    sets.forEach((names, k) => {
      const calls = models.get(16 * (k + 1)).calls;
      assert.equal(calls.length, 1);
      assert.equal(calls[0][0], 'set_attr');
      // the names in their order, each with its model
      assert.deepEqual(Object.keys(calls[0][1]), names);
      names.forEach((name, i) => assert.equal(calls[0][1][name], models.get(16 * ((i % sets.length) + 1)), name));
    });
  });

  it('refuses attributes cut in a name, after applying what comes before', () => {
    const w = writer().op(1).uv(16).uv(0).str('Model').op(7).uv(16).uv(1).str('a').uv(16);
    const whole = w.done();
    const cut = Uint8Array.from([...whole, 7, 16, 2, 1, 0x61, 16, 9, 0x62, 0x62]); // a name of 9 bytes, 2 given
    const { models, target } = recorder();
    assert.throws(() => applyBinary(cut, target), AnswerError);
    assert.equal(models.get(16).calls.length, 1);
  });

  it('reads the format from the Content-Type', () => {
    const bin = Uint8Array.from([1, 14, 0]);
    assert.deepEqual(readAnswer('application/x-spinal-answer', bin.buffer), { format: 'binary', data: bin });
    assert.deepEqual(readAnswer('application/json; charset=utf-8', Buffer.from('{"v":1,"p":0}')), { format: 'json', data: { v: 1, p: 0 } });
    assert.equal(readAnswer('application/javascript', Buffer.from('FSo[1].set(1);')), 'FSo[1].set(1);');
    assert.equal(readAnswer('application/text', 'x'), 'x');
    assert.equal(readAnswer(undefined, new ArrayBuffer(0)), null);
    assert.equal(readAnswer('application/json', Buffer.from('{broken')).data.malformed.length > 0, true);
  });
});

describe('JSON answers', () => {
  it('applies the entries after one the program fails to apply, then throws its error (bug hunt round 13)', () => {
    const { log, models, target } = recorder();
    const create = target.create;
    target.create = (id, type) => {
      create(id, type);
      if (id === 16) models.get(16).set = () => { throw new Error('set refused'); };
    };
    assert.throws(
      () => applyJson({ v: 1, t: [[5, 48]], m: [[16, 'Val', 'V', 1, 0], [32, 'Val', 'V', 2, 0]], c: [[3, 32, 0]], p: 0 }, target),
      /set refused/
    );
    assert.deepEqual(models.get(32).calls, [['set', 2]]);
    assert.deepEqual(log.filter((e) => e[0] === 'callback' || e[0] === 'poll'), [['callback', 3, 32, false], ['poll', 0]]);
  });

  it('applies the session, the temporary ids, the creations, the values, the callbacks, the poll in that order', () => {
    const { log, models, target } = recorder();
    applyJson(
      {
        v: 1, s: [0, 'S'], t: [[5, 16]],
        m: [[32, 'Val', 'V', 5, -1], [16, 'Model', 'A', { x: 32 }], [48, null, 'N'], [64, 'Lst'], [80, 'Str', 'C', 'é'],
          [96, 'TypedArray_Int32', 'Y', '1,1,4']],
        c: [[1, 16, 0]], p: 0,
      },
      target
    );
    assert.deepEqual(log, [
      ['session', 0, 'S'], ['tmp', 5, 16], ['create', 32, 'Val'], ['create', 16, 'Model'], ['create', 64, 'Lst'],
      ['create', 80, 'Str'], ['create', 96, 'TypedArray_Int32'], ['callback', 1, 16, false], ['poll', 0],
    ]);
    assert.deepEqual(models.get(32).calls, [['set', 5 * 10 ** -1]]);
    assert.deepEqual(models.get(16).calls, [['set_attr', { x: models.get(32) }]]);
    assert.deepEqual(models.get(80).calls, [['set', 'é']]);
    assert.throws(() => applyJson({ v: 2 }, target), AnswerError);
    assert.throws(() => applyJson({ v: 1, m: [[1, 'Val', 'Q', 1]] }, recorder().target), AnswerError);
  });
});

// ---------------------------------------------------------------- a real hub

const hubBinary = process.env.SPINALHUB_BIN;
const skip = hubBinary && fs.existsSync(hubBinary) ? false : 'set SPINALHUB_BIN to a spinalhub 4.4.0 binary to run these tests';

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function request(port, method, url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode, type: res.headers['content-type'], powerBy: res.headers.powerby, body: Buffer.concat(chunks) })
      );
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** a random graph of every model type, as POST commands with temporary ids */
function graph(seed, size) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const cmds = [];
  const kinds = new Map();
  let next = 1;
  const tmp = (kind, type = kind) => {
    const t = next;
    next += 4;
    cmds.push(`N ${t} ${type} `);
    kinds.set(t, kind);
    return t;
  };
  const text = () => {
    let out = '';
    for (let n = Math.floor(rnd() * 14); n > 0; n--) out += String.fromCodePoint(pick([32 + Math.floor(rnd() * 95), 0xe9, 0x4e2d, 0x1f600, 10]));
    return out;
  };
  const leaf = () => {
    const kind = pick(['Val', 'Val', 'Str', 'Str', 'Bool', 'TypedArray_Float64', 'TypedArray_Int32', 'Ptr']);
    const t = tmp(kind);
    let data;
    if (kind === 'Val') {
      data = pick([String(Math.floor(rnd() * 2e6) - 1e6), (rnd() * 2e4 - 1e4).toFixed(Math.floor(rnd() * 6)),
        `${1 + Math.floor(rnd() * 998)}e${Math.floor(rnd() * 60) - 30}`, 'NaN', '-0.5']);
    } else if (kind === 'Str') data = encodeURIComponent(text());
    else if (kind === 'Bool') data = pick(['true', 'false']);
    else if (kind === 'TypedArray_Float64') data = `1,3,${rnd() * 1e6},${-rnd()},${rnd() * 1e-9}`;
    else if (kind === 'TypedArray_Int32') data = `2,2,2,${[1, 2, 3, 4].map(() => Math.floor(rnd() * 2000) - 1000).join(',')}`;
    else data = String(pick([...kinds.keys()]));
    cmds.push(`C ${t} ${data} `);
    return t;
  };
  const model = (depth, budget) => {
    if (depth > 0 && (budget <= 1 || rnd() < 0.3)) return leaf();
    if (rnd() < 0.4) {
      const t = tmp('Lst');
      const items = [];
      for (let n = Math.floor(rnd() * Math.min(12, budget + 1)); n > 0; n--) items.push(model(depth + 1, Math.floor(budget / 4)));
      cmds.push(`C ${t} ${items.join(',')} `);
      return t;
    }
    const t = tmp('Model', pick(['Model', 'SpinalNode', 'SpinalContext', 'Choice']));
    const keys = new Set();
    const attrs = [];
    for (let n = 1 + Math.floor(rnd() * Math.min(7, Math.max(budget, 2))); n > 0; n--) {
      const key = pick(['name', 'id', 'type', 'children', 'info', 'é_x', 'a-b', '$k', 'v1']);
      if (keys.has(key)) continue;
      keys.add(key);
      attrs.push(`${key}:${model(depth + 1, Math.floor(budget / 3))}`);
    }
    cmds.push(`C ${t} ${attrs.join(',')} `);
    return t;
  };
  const root = model(0, size);
  return { cmds, root, kinds };
}

/** the models in memory as plain data: type and value, sub models by id */
function snapshot() {
  const out = {};
  FileSystem._models.forEach((m, id) => {
    const type = ModelProcessManager.get_object_class(m);
    let value;
    if (typeof m.set_or_push === 'function') {
      value = [];
      for (let i = 0; i < m.length; i++) value.push(m[i] ? m[i]._server_id : null);
    } else if (m.data && 'value' in m.data) value = m.data.value;
    else if ('_data' in m) {
      const v = m.get();
      value = ArrayBuffer.isView(v) ? Array.from(v) : Number.isNaN(v) ? 'NaN' : v;
      if (m._size) value = [m._size.slice(), value];
    } else {
      value = {};
      for (const name of m._attribute_names) value[name] = m[name] ? m[name]._server_id : null;
    }
    out[id] = [type, value];
  });
  return out;
}

function forgetAll() {
  const ids = [];
  FileSystem._models.forEach((m, id) => ids.push(id));
  for (const id of ids) FileSystem._models.delete(id);
}

describe('answers of a hub in the three formats', { skip }, () => {
  let proc;
  let port;
  // the formats come with 4.4.0: an older hub answers JavaScript to every request
  let older = false;
  const pass = 'answers-test-admin';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answers-test-'));
  const user = `U 168 ${pass} `;
  const headersOf = (format) => (format === 'javascript' ? {} : { 'X-Spinal-Answer': format, 'X-Spinal-Connector': 'spinal-core-connectorjs/2.7.0' });
  const post = async (body, format = 'javascript') => {
    const res = await request(port, 'POST', '/sceen/_', body, headersOf(format));
    assert.equal(res.status, 200, res.body.toString());
    return res;
  };
  const session = async () => /_session_num = '(\w+)'/.exec((await post(`${user}S 0 E `)).body.toString())[1];
  const applyAnswer = (res) => Object.create(FileSystem.prototype).send_data_eval(readAnswer(res.type, res.body));

  before(async () => {
    // the JavaScript ends with FileSystem._insts[0].make_channel()
    if (!FileSystem._insts[0]) FileSystem._insts[0] = Object.create(FileSystem.prototype);
    port = await freePort();
    proc = spawn(hubBinary, ['-p', String(port), '-q', String(await freePort()), '-t', '2', '-x', pass, '-w', `${pass}-w`, '-r', `${pass}-r`,
      '-g', '0 0 0 1 1 *', '-d', '0 0 0 1 1 *'], { cwd: dir, stdio: 'ignore' });
    for (let i = 0; i < 200; i++) {
      try {
        await request(port, 'GET', '/', '');
        const v = /(\d+)\.(\d+)\.(\d+)/.exec((await request(port, 'POST', '/sceen/_', 'E ')).powerBy || '');
        older = !v || Number(v[1]) < 4 || (Number(v[1]) === 4 && Number(v[2]) < 4);
        return;
      } catch (error) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error('the hub did not start');
  });
  after(() => {
    if (proc) proc.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  for (const [seed, size] of [[1, 300], [2, 800], [3, 60], [4, 1500], [5, 2]]) {
    it(`gives the same models in binary, JSON and JavaScript (graph ${seed}, size ${size})`, async (t) => {
      if (older) return t.skip('hub before 4.4.0');
      const g = graph(seed, size);
      const owner = await session();
      const built = (await post(`s ${owner} ${g.cmds.join('')}E `)).body.toString();
      const root = new RegExp(`_tmp_id_to_real\\(${g.root},(\\d+)\\)`).exec(built)[1];
      const results = {};
      const types = {};
      for (const format of ['javascript', 'binary', 'json']) {
        const sid = await session();
        const res = await post(`s ${sid} l 7 ${root} E `, format);
        types[format] = res.type;
        forgetAll();
        applyAnswer(res);
        results[format] = snapshot();
        // the long poll after changes, applied on top
      }
      assert.equal(types.binary, 'application/x-spinal-answer');
      assert.equal(types.json, 'application/json');
      assert.equal(Object.keys(results.javascript).length, g.kinds.size);
      assert.deepEqual(results.binary, results.javascript);
      assert.deepEqual(results.json, results.javascript);
      forgetAll();
    });
  }

  it('gives back each value written as JavaScript writes it, in each format', async (t) => {
    if (older) return t.skip('hub before 4.4.0');
    // 4.3.0 stored 1e20 as 7766279631452241920 and Infinity as 0, and its man*(10**exp) gave 856.9000000000001
    const values = [1e20, 12345678901234567890, -98765432109876543210, 999999999999999999999, Infinity, -Infinity,
      856.9, 0.1, 0.1 + 0.2, 5e-324, Number.MAX_VALUE, 1e21, -1.5e-7, 2 ** 53 + 2, 123456.789, NaN, 0.07, 1 / 3];
    for (let i = 0; i < 200; i++) values.push((Math.random() - 0.5) * 10 ** Math.floor(Math.random() * 40 - 20));
    const owner = await session();
    const cmds = values.map((v, i) => `N ${1 + 4 * (i + 1)} Val C ${1 + 4 * (i + 1)} ${String(v)} `).join('');
    const built = (await post(`s ${owner} ${cmds}E `)).body.toString();
    const real = new Map([...built.matchAll(/_tmp_id_to_real\((\d+),(\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const loads = values.map((v, i) => `l ${i} ${real.get(1 + 4 * (i + 1))} `).join('');
    for (const format of ['javascript', 'binary', 'json']) {
      const sid = await session();
      forgetAll();
      applyAnswer(await post(`s ${sid} ${loads}E `, format));
      values.forEach((v, i) => {
        const m = FileSystem._models.get(real.get(1 + 4 * (i + 1)));
        assert.ok(m && Object.is(m.get(), v), `${format}: ${v} came back as ${m && m.get()}`);
      });
    }
    forgetAll();
  });

  it('applies the long poll in each format: the same models after the same changes', async (t) => {
    if (older) return t.skip('hub before 4.4.0');
    const g = graph(9, 600);
    const owner = await session();
    const built = (await post(`s ${owner} ${g.cmds.join('')}E `)).body.toString();
    const real = new Map([...built.matchAll(/_tmp_id_to_real\((\d+),(\d+)\)/g)].map((m) => [Number(m[1]), m[2]]));
    const root = real.get(g.root);
    const sessions = {};
    const loads = {};
    for (const format of ['javascript', 'binary', 'json']) {
      sessions[format] = await session();
      loads[format] = await post(`s ${sessions[format]} l 7 ${root} E `, format);
    }
    // changes of values and of lists by the owner
    let changes = '';
    let k = 0;
    for (const [t, kind] of g.kinds) {
      if (k++ % 3) continue;
      if (kind === 'Val') changes += `C ${real.get(t)} ${k}.25e-${k % 7} `;
      if (kind === 'Str') changes += `C ${real.get(t)} ${encodeURIComponent(`changed ${k} é`)} `;
      if (kind === 'Lst') changes += `N 9 Str C 9 new${k} C ${real.get(t)} 9 `;
    }
    await post(`s ${owner} ${changes}E `);
    const results = {};
    for (const format of ['javascript', 'binary', 'json']) {
      const poll = await request(port, 'GET', `/sceen/_?s=${sessions[format]}`, '', headersOf(format));
      assert.equal(poll.status, 200);
      forgetAll();
      applyAnswer(loads[format]);
      applyAnswer(poll);
      results[format] = snapshot();
    }
    assert.ok(Object.keys(results.javascript).length > g.kinds.size, 'the poll brought new models');
    assert.deepEqual(results.binary, results.javascript);
    assert.deepEqual(results.json, results.javascript);
    forgetAll();
  });
});

// ---------------------------------------------------------------- loads through the long poll (X-Spinal-Loads)

describe('loads through the long poll, in chunks', { skip }, () => {
  let proc;
  let port;
  let older = false;
  const pass = 'channel-test-admin';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-test-'));
  const user = `U 168 ${pass} `;
  const binary = { 'X-Spinal-Answer': 'binary', 'X-Spinal-Connector': 'spinal-core-connectorjs/2.7.0' };
  const post = async (body, headers = binary) => {
    const res = await request(port, 'POST', '/sceen/_', body, headers);
    assert.equal(res.status, 200, res.body.toString());
    return res;
  };
  const session = async () => /_session_num = '(\w+)'/.exec((await post(`${user}S 0 E `, {})).body.toString())[1];
  const poll = (sid) => request(port, 'GET', '/sceen/_', undefined, { ...binary, 'X-Spinal-Session': sid });
  const ops = (res) => {
    const r = recorder();
    applyBinary(new Uint8Array(res.body), r.target);
    return r.log;
  };
  const apply = (res) => Object.create(FileSystem.prototype).send_data_eval(readAnswer(res.type, res.body));
  /** the long polls until the callback cb came: the answers, in order */
  const pollUntil = async (sid, cb) => {
    const answers = [];
    for (let i = 0; i < 500; i++) {
      const res = await poll(sid);
      answers.push(res);
      if (ops(res).some((o) => o[0] === 'callback' && o[1] === cb)) return answers;
    }
    throw new Error(`no callback ${cb} in 500 polls`);
  };

  before(async () => {
    if (!FileSystem._insts[0]) FileSystem._insts[0] = Object.create(FileSystem.prototype);
    port = await freePort();
    proc = spawn(hubBinary, ['-p', String(port), '-q', String(await freePort()), '-t', '2', '-x', pass, '--channel-chunk', '1',
      '-g', '0 0 0 1 1 *', '-d', '0 0 0 1 1 *'], { cwd: dir, stdio: 'ignore' });
    for (let i = 0; i < 200; i++) {
      try {
        await request(port, 'GET', '/', '');
        const v = /(\d+)\.(\d+)\.(\d+)/.exec((await request(port, 'POST', '/sceen/_', 'E ')).powerBy || '');
        older = !v || Number(v[1]) < 4 || (Number(v[1]) === 4 && Number(v[2]) < 4);
        return;
      } catch (error) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error('the hub did not start');
  });
  after(() => {
    if (proc) proc.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  for (const [seed, size] of [[11, 1500], [12, 300], [13, 2]]) {
    it(`gives the models of a load in the POST answer and in chunks alike (graph ${seed}, size ${size})`, async (t) => {
      if (older) return t.skip('hub before 4.4.0');
      const g = graph(seed, size);
      const owner = await session();
      const built = (await post(`s ${owner} ${g.cmds.join('')}E `, {})).body.toString();
      const root = Number(new RegExp(`_tmp_id_to_real\\(${g.root},(\\d+)\\)`).exec(built)[1]);

      const inPost = await session();
      forgetAll();
      apply(await post(`s ${inPost} l 7 ${root} E `));
      const expected = snapshot();

      const inChannel = await session();
      const answer = await post(`s ${inChannel} l 9 ${root} E `, { ...binary, 'X-Spinal-Loads': 'channel' });
      // answered at once: no model, no callback
      assert.deepEqual(ops(answer).filter((o) => o[0] !== 'poll' && o[0] !== 'session'), []);
      forgetAll();
      const answers = await pollUntil(inChannel, 9);
      for (const res of answers) apply(res);
      assert.deepEqual(snapshot(), expected);
      if (size > 1000) assert.ok(answers.length > 3, `${answers.length} long polls for ${size} models with 1 KB chunks`);
      // the callback comes after the last model of the load
      const last = ops(answers[answers.length - 1]);
      assert.deepEqual(last.filter((o) => o[0] === 'callback'), [['callback', 9, root, false]]);
      forgetAll();
    });
  }

  it('keeps the order of loads: a sub model loaded after its tree gets its callback after the whole tree', async (t) => {
    if (older) return t.skip('hub before 4.4.0');
    const g = graph(21, 1200);
    const owner = await session();
    const built = (await post(`s ${owner} ${g.cmds.join('')}E `, {})).body.toString();
    const ids = new Map([...built.matchAll(/_tmp_id_to_real\((\d+),(\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const root = ids.get(g.root);
    const sub = [...ids.values()].find((id) => id !== root);
    const sid = await session();
    const answer = await post(`s ${sid} l 3 ${root} l 4 ${sub} l 5 999999999 E `, { ...binary, 'X-Spinal-Loads': 'channel' });
    // a model that does not exist: its error at once, in the POST answer
    assert.deepEqual(ops(answer).filter((o) => o[0] === 'callback'), [['callback', 5, 0, true]]);
    const seen = [];
    let polls = 0;
    while (seen.length < 2 && polls++ < 500) for (const o of ops(await poll(sid))) if (o[0] === 'callback') seen.push(o.slice(1));
    // the sub model was announced by the load of the tree: its callback after the whole tree
    assert.deepEqual(seen, [[3, root, false], [4, sub, false]]);
    assert.ok(polls > 2, `${polls} polls`);
  });

  it('a new connector without X-Spinal-Loads still gets its loads in the POST answer', async (t) => {
    if (older) return t.skip('hub before 4.4.0');
    const g = graph(31, 50);
    const owner = await session();
    const built = (await post(`s ${owner} ${g.cmds.join('')}E `, {})).body.toString();
    const root = Number(new RegExp(`_tmp_id_to_real\\(${g.root},(\\d+)\\)`).exec(built)[1]);
    const sid = await session();
    const log = ops(await post(`s ${sid} l 2 ${root} E `));
    assert.ok(log.some((o) => o[0] === 'create'));
    assert.deepEqual(log.filter((o) => o[0] === 'callback'), [['callback', 2, root, false]]);
  });
});
