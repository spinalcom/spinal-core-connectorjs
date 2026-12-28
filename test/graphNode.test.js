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

// The node of a graph as one model of the hub (SpinalHub 4.7.0 alpha, 'graph-node', docs/feature-graph-node.md of
// SpinalHub), in the connector, without a hub: the commands K, M and J in their three forms, the operations 26 to 30
// byte by byte, the class GraphNode (the node of the hub, the changes made here, the answers), and what the
// connection asks a hub that names graph-node or not (a fake hub). graphNodeHub.test.js runs programs against a real
// hub.

const { describe, it, after, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const http = require('http');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Str, ModelProcessManager } = require('..');
const { GraphNode, GraphError, graph } = require('../graph');
const { CommandWriter, binaryToText, nodeCommandText, parseNodeCommand } = require('../dist/FileSystem/HubCommands');
const { applyBinary, applyJson } = require('../dist/FileSystem/HubAnswer');
const { BranchWalk, ownHash, hashHex, murmur3_x86_128 } = require('../dist/FileSystem/ResyncHash');
const { requestText } = require('./requestText');

const internals = graph._internals;
const hooks = internals.hooks;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(condition, ms = 5000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await sleep(10);
  }
  return true;
}

after(() => {
  FileSystem._objects_to_send.clear();
  internals.setFs(undefined);
});

// ---- the bytes of an answer of the hub ----------------------------------------------------------------------------

class Bytes {
  constructor() {
    this.b = [];
  }
  u8(v) {
    this.b.push(v);
    return this;
  }
  uv(v) {
    while (v >= 128) {
      this.b.push((v % 128) | 128);
      v = Math.floor(v / 128);
    }
    this.b.push(v);
    return this;
  }
  str(s) {
    const d = Buffer.from(s, 'utf8');
    this.uv(d.length);
    for (const x of d) this.b.push(x);
    return this;
  }
  ids(list) {
    this.uv(list.length);
    for (const id of list) this.uv(id);
    return this;
  }
}
const answer = (...ops) => {
  const out = new Bytes().u8(1);
  for (const op of ops) op(out);
  return Uint8Array.from(out.b);
};
/** operation 1: a model created, with its type in full */
const create = (id, type) => (o) => o.u8(1).uv(id).uv(0).str(type);
/** operation 7: the attributes of a model */
const attrs = (id, map) => (o) => {
  o.u8(7).uv(id).uv(Object.keys(map).length);
  for (const k of Object.keys(map)) o.str(k).uv(map[k]);
};
const text = (id, value) => (o) => o.u8(4).uv(id).str(value);
const tmpId = (tmp, id) => (o) => o.u8(12).uv(tmp).uv(id);
const callback = (cb, id, error = 0) => (o) => o.u8(11).uv(cb).uv(id).u8(error);
/**
 * operation 26: the whole node. parents: [[relation, [ids]]], relations: [[name, [contexts], children or count,
 * static ids or undefined]]
 */
const whole = (id, version, { info = 0, element = 0, contexts = [], parents = [], relations = [] } = {}) => (o) => {
  o.u8(26).uv(id).uv(version).uv(info).uv(element).ids(contexts);
  o.uv(parents.length);
  for (const [relation, ids] of parents) o.str(relation).ids(ids);
  o.uv(relations.length);
  for (const [name, ctx, kids, statics] of relations) {
    o.str(name).ids(ctx);
    if (typeof kids === 'number') o.uv(kids).u8(0);
    else {
      o.uv(kids.length).u8(statics ? 3 : 1);
      for (const kid of kids) o.uv(kid);
      if (statics) for (const s of statics) o.str(s);
    }
  }
};
/** operation 27: the changes of one command; a change: [kind, ...fields] as the page lists them */
const nodeOp = (id, version, ...changes) => (o) => {
  o.u8(27).uv(id).uv(version).uv(changes.length);
  for (const [kind, ...f] of changes) {
    o.u8(kind);
    if (kind === 1) {
      const [relation, count, flags, kids, statics] = f;
      o.str(relation).uv(count).u8(flags).ids(kids);
      if (flags & 2) for (const s of statics) o.str(s);
    } else if (kind === 2) o.str(f[0]).uv(f[1]).ids(f[2]);
    else if (kind === 3 || kind === 4) o.str(f[0]);
    else if (kind === 5 || kind === 6 || kind === 9 || kind === 10) o.str(f[0]).uv(f[1]);
    else if (kind === 7 || kind === 8 || kind === 11 || kind === 12) o.uv(f[0]);
  }
};
const nodeChildren = (cb, status, node, total, offset, kids, statics) => (o) => {
  o.u8(28).uv(cb).u8(status).uv(node).uv(total).uv(offset).u8(statics ? 1 : 0).ids(kids);
  if (statics) for (const s of statics) o.str(s);
};
const nodeIds = (cb, status, groups) => (o) => {
  o.u8(29).uv(cb).u8(status).uv(groups.length);
  for (const g of groups) o.ids(g);
};
/** operation 30: the answer to a K; nodes: [[node, step]] */
const nodeAck = (id, status, done, nodes = []) => (o) => {
  o.u8(30).uv(id).u8(status).uv(done).uv(nodes.length);
  for (const [node, step] of nodes) o.uv(node).uv(step);
};

// ---- a connection that is not one: what the graph entry point needs of it -------------------------------------------

/** stands for the FileSystem of a session `session` to a hub that names graph-node */
function fakeFs(session = 'S1') {
  const fs = {
    session,
    asked: [], // the nodes asked again (Z)
    sent: [], // the text commands sent (M, J)
    whole: [],
    nodes: true,
    _hub_version: [4, 7, 0],
    _node_epoch: () => (fs.nodes ? fs.session : undefined),
    _hub_graph_nodes: () => fs.nodes,
    _hub_has: (feature) => feature === 'graph-node' || feature === 'graph-native',
    _hub: {
      listStale: (id) => fs.asked.push(id),
      listWhole: (id) => fs.whole.push(id),
    },
    send: (command) => fs.sent.push(command),
    load_ptrs: (ids) => Promise.resolve(ids.map((id) => FileSystem._models.get(id))),
  };
  return fs;
}

let nextId = 100000;
const newId = () => (nextId += 4);

/**
 * applies an answer of the hub as the connection does: the models, the nodes, then the acks. post: the answer to a
 * request (otherwise what came through the long poll)
 */
function fromHub(fs, data, post = false) {
  const acks = [];
  const wholes = [];
  const target = {
    create: (id, type) => {
      const known = FileSystem._models.get(id);
      if (known !== undefined && ModelProcessManager.get_object_class(known) === type) return;
      const model = FileSystem._create_model_by_name(type);
      model._server_id = id;
      FileSystem._models.set(id, model);
    },
    model: (id) => FileSystem._models.get(id),
    callback: (cb, id, error) => {
      const fn = FileSystem._callbacks[cb];
      delete FileSystem._callbacks[cb];
      if (fn) fn(FileSystem._models.get(id), error);
    },
    tmpId: (tmp, id) => void FileSystem._tmp_id_to_real(tmp, id),
    session() {},
    poll() {},
    node: (...args) => hooks.node(fs, ...args, !post) !== false && wholes.push(args[0]),
    nodeOp: (...args) => hooks.nodeOp(fs, ...args),
    nodeChildren: (...args) => hooks.nodeChildren(fs, ...args),
    nodeIds: (...args) => hooks.nodeIds(fs, ...args),
    nodeAck: (...args) => acks.push(args),
  };
  FileSystem._apply_from_hub(() => applyBinary(data, target));
  if (acks.length) hooks.acks(fs, acks, wholes.length ? wholes : undefined);
}

/** a node the hub sent whole to the session of fs: in memory, at that version */
function hubNode(fs, version = 0, parts = {}, type = 'GraphNode') {
  const id = newId();
  fromHub(fs, answer(create(id, type), whole(id, version, parts)));
  return FileSystem._models.get(id);
}

/** a model the hub has (an info, an element) */
function hubModel(value = {}) {
  const m = new Model(value);
  const give = (model) => {
    model._server_id = newId();
    FileSystem._models.set(model._server_id, model);
    for (const name of model._attribute_names || []) give(model[name]);
  };
  give(m);
  return m;
}

/**
 * Writes what waits (the queue of the changes of nodes, then the models given) as the next request would, for a hub
 * that takes the commands K in the session of fs. sent: the commands as text; again: the batch as it is sent again;
 * out: the batch
 */
function batch(fs, { format = 'binary', models = [], budget } = {}) {
  const w = format === 'text' ? undefined : new CommandWriter(format, true, true, false, undefined);
  const out = { cre: '', mod: '', w, later: [], taken: [], registered: [], deferred: [], depth: 0, budget };
  if (fs && fs.nodes) out.graph = { epoch: fs.session };
  const write = (model) => {
    model._get_fs_data(out);
    while (out.deferred.length > 0) out.deferred.pop()._get_fs_data(out);
  };
  FileSystem._objects_to_send.delete(internals.sentinel.model_id);
  write(internals.sentinel);
  for (const model of models) write(model);
  let sent;
  if (w) {
    const body = w.body('S', '');
    const type = format === 'binary' ? 'application/x-spinal-commands' : 'application/json';
    sent = requestText(Buffer.from(body), type).replace(/^s S /, '').replace(/E $/, '');
  } else sent = out.cre + out.mod;
  return { sent, again: w ? w.toText() : out.cre + out.mod, out, later: out.later };
}

/** the hub gave their ids to the new models of a batch: [[model, id]] in the order created */
function created(fs, out, ...ops) {
  const ids = out.registered.map((model) => [model._server_id, newId()]);
  fromHub(fs, answer(...ids.map(([tmp, id]) => tmpId(tmp, id)), ...ops.map((op) => (typeof op === 'function' ? op : op))));
  return ids.map(([, id]) => id);
}

const answered = (fs, out) => hooks.answered(fs, out.nodeOps || []);
const rejects = async (promise, check) => {
  let error;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof GraphError, `rejected with a GraphError: ${error}`);
  if (check) check(error);
  return error;
};
const idsOf = (list) => list.map((x) => (typeof x === 'number' ? x : x._server_id));

// ---------------------------------------------------------------------------------------------------------------------

describe('the commands K, M and J', () => {
  const every = [
    [{ kind: 'i', id: 104 }, 'i,104', [1, 104]],
    [{ kind: 'e', id: 0 }, 'e,0', [2, 0]],
    [{ kind: 'a', relation: 'has room', id: 0, ids: [108, 3] }, 'a,has%20room,0,108,3', [3, 8, ...Buffer.from('has room'), 0, 2, 108, 3]],
    [{ kind: 'a', relation: 'r', id: 200, ids: [] }, 'a,r,200', [3, 1, 114, 200, 1, 0]],
    [{ kind: 'x', relation: 'é,x', ids: [108] }, 'x,%C3%A9%2Cx,108', [4, 4, 0xc3, 0xa9, 0x2c, 0x78, 1, 108]],
    [{ kind: 'r', relation: 'r' }, 'r,r', [5, 1, 114]],
    [{ kind: 'm', relation: 'r', id: 112 }, 'm,r,112', [6, 1, 114, 112]],
    [{ kind: 'c', ids: [112, 116] }, 'c,112,116', [7, 2, 112, 116]],
    [{ kind: 'd', ids: [112] }, 'd,112', [8, 1, 112]],
    [{ kind: 'C', relation: 'r', ids: [112] }, 'C,r,112', [9, 1, 114, 1, 112]],
    [{ kind: 'D', relation: 'r', ids: [112, 116] }, 'D,r,112,116', [10, 1, 114, 2, 112, 116]],
    [{ kind: 'g' }, 'g', [11]],
  ];

  it('K in binary (31, the eleven kinds), in JSON and in the text; a batch sent again carries it as it is', () => {
    for (const [change, textForm, bytes] of every) {
      assert.equal(nodeCommandText(change), textForm);
      assert.deepEqual(parseNodeCommand(textForm), { ...change, ...(change.ids ? { ids: change.ids } : {}) });
      const w = new CommandWriter('binary');
      w.nodeChange(100, change);
      const body = Array.from(w.body('S', ''));
      // 1, s "S", then the command, then E
      assert.deepEqual(body, [1, 1, 1, 83, 31, 100, ...bytes, 4], textForm);
      assert.equal(w.toText(), `K 100 ${textForm} `);
      assert.equal(binaryToText(Uint8Array.from([31, 100, ...bytes])), `K 100 ${textForm} `);
      const j = new CommandWriter('json');
      j.nodeChange(100, change);
      assert.deepEqual(JSON.parse(j.body('S', '')), [1, ['s', 'S'], ['K', 100, textForm], ['E']]);
      assert.equal(j.toText(), `K 100 ${textForm} `);
    }
  });

  it('a large id and a temporary id are written as they are', () => {
    const w = new CommandWriter('binary');
    w.nodeChange(4294967296 * 8 + 4, { kind: 'a', relation: 'r', id: 0, ids: [5, 9007199254740988] });
    assert.equal(w.toText(), 'K 34359738372 a,r,0,5,9007199254740988 ');
  });

  it('the commands of the program in the text go in binary and JSON: K 31, M 32, J 33, Z 30', () => {
    const commands = 'K 100 a,has%20room,0,108 M 7 100 has%20room,20,10,3 M 8 100 ,0,0,0 J 9 1 a%2Cb,%C3%A9 Z 100 ';
    const w = new CommandWriter('binary');
    const body = Array.from(w.body('S', commands));
    const s = (t) => [Buffer.from(t).length, ...Buffer.from(t)];
    assert.deepEqual(body, [
      1, 1, 1, 83,
      31, 100, 3, ...s('has room'), 0, 1, 108,
      32, 7, 100, ...s('has room'), 20, 10, 3,
      32, 8, 100, 0, 0, 0, 0,
      33, 9, 1, 2, ...s('a,b'), ...s('é'),
      30, 100,
      4,
    ]);
    assert.equal(requestText(Buffer.from(w.body('S', commands)), 'application/x-spinal-commands'), `s S ${commands}E `);
    const j = new CommandWriter('json');
    assert.deepEqual(JSON.parse(j.body('S', commands)), [
      1, ['s', 'S'],
      ['K', 100, 'a,has%20room,0,108'],
      ['M', 7, 100, 'has%20room,20,10,3'],
      ['M', 8, 100, ',0,0,0'],
      ['J', 9, 1, 'a%2Cb,%C3%A9'],
      ['Z', 100],
      ['E'],
    ]);
  });

  it('a command that is not well formed sends the request in text (the hub refuses it)', () => {
    for (const bad of ['K 100 q,1 ', 'K 100 a,r ', 'K 100 a,r,0,x ', 'K 100 g,1 ', 'M 1 100 r,0,0 ', 'M 1 100 r,a,0,0 ', 'K x g ']) {
      assert.equal(new CommandWriter('binary').body('S', bad), undefined, bad);
    }
  });
});

describe('the operations 26 to 30 of an answer', () => {
  const collect = () => {
    const calls = [];
    const target = { create() {}, model: (id) => ({ id }), callback() {}, tmpId() {}, session() {}, poll() {} };
    for (const name of ['node', 'nodeOp', 'nodeChildren', 'nodeIds', 'nodeAck']) target[name] = (...args) => calls.push([name, ...args]);
    return { calls, target };
  };

  it('26: the whole node, its parents by runs, its relations listed or not', () => {
    const { calls, target } = collect();
    const data = answer(
      whole(1000, 7, {
        info: 1004,
        element: 1008,
        contexts: [2000, 2004],
        parents: [['hasRoom', [3000, 3004]], ['é', [3008]], ['hasRoom', [3012]]],
        relations: [['kids', [2000], [4000, 4004], ['a', '']], ['big', [], 100000], ['plain', [], [4008]]],
      })
    );
    // the bytes, as the page gives them
    const s = (t) => [Buffer.from(t).length, ...Buffer.from(t)];
    const uv = (v) => new Bytes().uv(v).b;
    assert.deepEqual(Array.from(data), [
      1, 26, ...uv(1000), 7, ...uv(1004), ...uv(1008),
      2, ...uv(2000), ...uv(2004),
      3, ...s('hasRoom'), 2, ...uv(3000), ...uv(3004), ...s('é'), 1, ...uv(3008), ...s('hasRoom'), 1, ...uv(3012),
      3,
      ...s('kids'), 1, ...uv(2000), 2, 3, ...uv(4000), ...uv(4004), 1, 97, 0,
      ...s('big'), 0, ...uv(100000), 0,
      ...s('plain'), 0, 1, 1, ...uv(4008),
    ]);
    applyBinary(data, target);
    assert.deepEqual(calls, [
      [
        'node', 1000, 7, 1004, 1008, [2000, 2004],
        [{ relation: 'hasRoom', id: 3000 }, { relation: 'hasRoom', id: 3004 }, { relation: 'é', id: 3008 }, { relation: 'hasRoom', id: 3012 }],
        [
          { name: 'kids', contexts: [2000], count: 2, children: [4000, 4004], staticIds: ['a', ''] },
          { name: 'big', contexts: [], count: 100000 },
          { name: 'plain', contexts: [], count: 1, children: [4008] },
        ],
      ],
    ]);
  });

  it('27: the changes of one command, the fourteen kinds', () => {
    const { calls, target } = collect();
    applyBinary(
      answer(
        nodeOp(
          1000, 8,
          [1, 'r', 3, 3, [4000, 4004], ['a', 'b']], [1, 'r', 300, 0, [4008]], [2, 'r', 1, [4000]], [3, 'r'], [4, 'r'],
          [5, 'p', 3000], [6, 'p', 3000], [7, 2000], [8, 2000], [9, 'r', 2000], [10, 'r', 2000], [11, 0], [12, 1004], [13], [14]
        )
      ),
      target
    );
    assert.deepEqual(calls, [
      [
        'nodeOp', 1000, 8,
        [
          { kind: 1, relation: 'r', count: 3, flags: 3, ids: [4000, 4004], staticIds: ['a', 'b'] },
          { kind: 1, relation: 'r', count: 300, flags: 0, ids: [4008] },
          { kind: 2, relation: 'r', count: 1, ids: [4000] },
          { kind: 3, relation: 'r' },
          { kind: 4, relation: 'r' },
          { kind: 5, relation: 'p', id: 3000 },
          { kind: 6, relation: 'p', id: 3000 },
          { kind: 7, id: 2000 },
          { kind: 8, id: 2000 },
          { kind: 9, relation: 'r', id: 2000 },
          { kind: 10, relation: 'r', id: 2000 },
          { kind: 11, id: 0 },
          { kind: 12, id: 1004 },
          { kind: 13 },
          { kind: 14 },
        ],
      ],
    ]);
  });

  it('28, 29, 30: a page of children, the nodes of static ids, the answer to a K', () => {
    const { calls, target } = collect();
    applyBinary(
      answer(
        nodeChildren(5, 0, 1000, 100000, 60000, [4000, 4004], ['a', '']),
        nodeChildren(6, 2, 1000, 0, 0, []),
        nodeIds(7, 0, [[4000], [], [4004, 4008]]),
        nodeAck(1000, 0, 2, [[1000, 9], [4000, 0]]),
        nodeAck(1000, 1, 0)
      ),
      target
    );
    assert.deepEqual(calls, [
      ['nodeChildren', 5, 0, 1000, 100000, 60000, [4000, 4004], ['a', '']],
      ['nodeChildren', 6, 2, 1000, 0, 0, [], null],
      ['nodeIds', 7, 0, [[4000], [], [4004, 4008]]],
      ['nodeAck', 1000, 0, 2, [1000, 9, 4000, 0]],
      ['nodeAck', 1000, 1, 0, []],
    ]);
  });

  it('a program without the graph entry point reads them over: the operations after them are applied', () => {
    const got = [];
    const target = { create() {}, model: (id) => ({ id }), callback: (...args) => got.push(args), tmpId() {}, session() {}, poll() {} };
    applyBinary(
      answer(
        whole(1000, 7, { info: 1004, parents: [['p', [3000]]], relations: [['kids', [], [4000], ['a']], ['big', [], 9]] }),
        nodeOp(1000, 8, [1, 'r', 3, 3, [4000], ['a']], [13]),
        nodeChildren(5, 0, 1000, 1, 0, [4000], ['a']),
        nodeIds(7, 0, [[4000]]),
        nodeAck(1000, 0, 2, [[1000, 9]]),
        callback(3, 1000)
      ),
      target
    );
    assert.deepEqual(got, [[3, 1000, false]]);
  });

  it('a truncated or senseless operation is refused', () => {
    const { target } = collect();
    const full = answer(whole(1000, 7, { relations: [['kids', [], [4000, 4004], ['a', 'b']]] }));
    for (let cut = 3; cut < full.length; cut++) assert.throws(() => applyBinary(full.slice(0, cut), target), `cut at ${cut}`);
    const op = answer(nodeOp(1000, 8, [1, 'r', 3, 3, [4000], ['a']]));
    for (let cut = 3; cut < op.length; cut++) assert.throws(() => applyBinary(op.slice(0, cut), target), `cut at ${cut}`);
    // a kind the connector does not know, a count over what the answer holds
    assert.throws(() => applyBinary(Uint8Array.from([1, 27, 100, 1, 1, 15]), target));
    assert.throws(() => applyBinary(Uint8Array.from([1, 26, 100, 1, 0, 0, 0x80, 0x80, 0x80, 0x10]), target));
    assert.throws(() => applyBinary(Uint8Array.from([1, 30, 100, 0, 0, 0x80, 0x80, 0x10]), target));
  });

  it('a JSON answer has none of them', () => {
    const { calls, target } = collect();
    applyJson({ v: 1 }, target);
    assert.deepEqual(calls, []);
  });
});

describe('a node of the hub', () => {
  it('the whole node: info, element, contexts, parents, relations; the binds of the node run', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const info = hubModel({ id: 'node-1', name: 'room' });
    const id = newId();
    fromHub(fs, answer(create(id, 'GraphNode')));
    const node = FileSystem._models.get(id);
    assert.ok(node instanceof GraphNode);
    assert.equal(node.nodeVersion(), undefined, 'not confirmed before the hub sends it');
    let calls = 0;
    node.bind(() => calls++, false);
    fromHub(
      fs,
      answer(
        whole(id, 3, {
          info: info._server_id,
          element: 5000,
          contexts: [2000],
          parents: [['hasRoom', [3000]], ['hasZone', [3004]]],
          relations: [['hasEquipment', [2000], [4000, 4004], ['e1', '']], ['hasPoint', [], 70000]],
        })
      )
    );
    assert.equal(node.nodeVersion(), 3);
    assert.equal(node.info, info);
    assert.deepEqual(node._attribute_names, ['info']);
    assert.equal(node.elementId(), 5000);
    assert.equal(node.hasElement(), true);
    assert.deepEqual(node.contextIds(), [2000]);
    assert.deepEqual(node.parentLinks(), [{ relation: 'hasRoom', id: 3000 }, { relation: 'hasZone', id: 3004 }]);
    assert.deepEqual(node.relationNames(), ['hasEquipment', 'hasPoint']);
    assert.deepEqual(node.relation('hasEquipment'), {
      name: 'hasEquipment', count: 2, contexts: [2000], listed: true, children: [4000, 4004], staticIds: ['e1', ''],
    });
    assert.deepEqual(node.relation('hasPoint'), { name: 'hasPoint', count: 70000, contexts: [], listed: false });
    assert.equal(node.relation('none'), undefined);
    assert.equal(node.hasChild('hasEquipment', 4004), true);
    assert.equal(node.hasChild('hasEquipment', 4008), false);
    assert.equal(node.hasChild('hasPoint', 4008), undefined, 'not listed: only the hub knows');
    assert.deepEqual(fs.whole, [id]);
    await sleep(20);
    assert.equal(calls, 1);
    // the whole node again replaces what it had
    fromHub(fs, answer(whole(id, 9, { info: info._server_id, relations: [['hasEquipment', [], [4004], ['']]] })));
    assert.equal(node.nodeVersion(), 9);
    assert.equal(node.elementId(), 0);
    assert.deepEqual(node.parentLinks(), []);
    assert.deepEqual(node.relation('hasEquipment').children, [4004]);
    assert.deepEqual(node.relationNames(), ['hasEquipment']);
    await sleep(20);
    assert.equal(calls, 2);
  });

  it('each change of an operation 27, on the version it was made on', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 3, { relations: [['r', [], [4000], ['a']]] });
    const id = node._server_id;
    const info = hubModel({ id: 'other' });
    const steps = [
      [[1, 'r', 3, 3, [4004, 4008], ['b', 'c']], () => assert.deepEqual(node.relation('r'), { name: 'r', count: 3, contexts: [], listed: true, children: [4000, 4004, 4008], staticIds: ['a', 'b', 'c'] })],
      [[1, 'new', 1, 1, [4012]], () => assert.deepEqual(node.relation('new'), { name: 'new', count: 1, contexts: [], listed: true, children: [4012], staticIds: [''] })],
      [[2, 'r', 1, [4000, 4008]], () => assert.deepEqual(node.relation('r').children, [4004])],
      [[4, 'made'], () => assert.deepEqual(node.relationNames(), ['r', 'new', 'made'])],
      [[9, 'made', 2000], () => assert.deepEqual(node.relation('made').contexts, [2000])],
      [[10, 'made', 2000], () => assert.deepEqual(node.relation('made').contexts, [])],
      [[3, 'new'], () => assert.deepEqual(node.relationNames(), ['r', 'made'])],
      [[5, 'p', 3000], () => assert.deepEqual(node.parentLinks(), [{ relation: 'p', id: 3000 }])],
      [[5, 'q', 3000], () => assert.equal(node.parentLinks().length, 2)],
      [[6, 'p', 3000], () => assert.deepEqual(node.parentLinks(), [{ relation: 'q', id: 3000 }])],
      [[7, 2000], () => assert.deepEqual(node.contextIds(), [2000])],
      [[7, 2004], () => assert.deepEqual(node.contextIds(), [2000, 2004])],
      [[8, 2000], () => assert.deepEqual(node.contextIds(), [2004])],
      [[11, 5000], () => assert.equal(node.elementId(), 5000)],
      [[11, 0], () => assert.equal(node.hasElement(), false)],
      [[12, info._server_id], () => assert.equal(node.info, info)],
      [[13], () => assert.deepEqual(node.parentLinks(), [])],
      [[14], () => assert.deepEqual(node.relationNames(), [])],
    ];
    let version = 3;
    for (const [change, check] of steps) {
      fromHub(fs, answer(nodeOp(id, ++version, change)));
      assert.equal(node.nodeVersion(), version, `after kind ${change[0]}`);
      check();
    }
    assert.deepEqual(fs.asked, []);
    // several changes of one command
    fromHub(fs, answer(nodeOp(id, ++version, [4, 'x'], [1, 'x', 2, 1, [4000, 4004]], [7, 2000])));
    assert.deepEqual(node.relation('x').children, [4000, 4004]);
    assert.deepEqual(node.contextIds(), [2004, 2000]);
  });

  it('a change the node has is skipped; one made on another version is not applied and the node is asked (Z)', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const id = node._server_id;
    fromHub(fs, answer(nodeOp(id, 5, [1, 'r', 2, 1, [4004]]), nodeOp(id, 2, [14])));
    assert.deepEqual(node.relation('r').children, [4000]);
    assert.equal(node.nodeVersion(), 5);
    assert.deepEqual(fs.asked, []);
    // a change was missed
    fromHub(fs, answer(nodeOp(id, 7, [1, 'r', 3, 1, [4008]])));
    assert.deepEqual(node.relation('r').children, [4000]);
    assert.equal(node.nodeVersion(), undefined);
    assert.deepEqual(fs.asked, [id]);
    // nothing is applied until the whole node comes
    fromHub(fs, answer(nodeOp(id, 8, [1, 'r', 4, 1, [4012]])));
    assert.deepEqual(node.relation('r').children, [4000]);
    fromHub(fs, answer(whole(id, 8, { relations: [['r', [], [4000, 4004, 4008, 4012], ['a', '', '', '']]] })));
    assert.equal(node.nodeVersion(), 8);
    fromHub(fs, answer(nodeOp(id, 9, [2, 'r', 3, [4000]])));
    assert.deepEqual(node.relation('r').children, [4004, 4008, 4012]);
    assert.equal(node.nodeVersion(), 9);
  });

  it('a change that does not fit the node (a count that differs, an unknown relation) has it asked', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const id = node._server_id;
    fromHub(fs, answer(nodeOp(id, 6, [1, 'r', 5, 1, [4004]])));
    assert.equal(node.nodeVersion(), undefined);
    assert.deepEqual(fs.asked, [id]);
    const other = hubNode(fs, 0);
    fromHub(fs, answer(nodeOp(other._server_id, 1, [9, 'none', 2000])));
    assert.deepEqual(fs.asked, [id, other._server_id]);
  });

  it('a relation that is not listed keeps its count only; one that passes the limit forgets its children', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 0, { relations: [['big', [], 300], ['r', [], [4000, 4004], ['a', 'b']]] });
    const id = node._server_id;
    // the hub tells each change: the child, the count
    fromHub(fs, answer(nodeOp(id, 1, [1, 'big', 301, 0, [4100]])));
    assert.deepEqual(node.relation('big'), { name: 'big', count: 301, contexts: [], listed: false });
    fromHub(fs, answer(nodeOp(id, 2, [2, 'big', 299, [4100, 4104]])));
    assert.equal(node.relation('big').count, 299);
    // bit 0 clear: the relation is not listed after it
    fromHub(fs, answer(nodeOp(id, 3, [1, 'r', 257, 0, [4008]])));
    assert.deepEqual(node.relation('r'), { name: 'r', count: 257, contexts: [], listed: false });
    assert.equal(node.hasChild('r', 4000), undefined);
    assert.equal(node.nodeVersion(), 3);
    assert.deepEqual(fs.asked, []);
    // listed again by a whole node only: an operation saying listed on a relation without its children cannot be applied
    fromHub(fs, answer(nodeOp(id, 4, [1, 'r', 258, 1, [4012]])));
    assert.deepEqual(fs.asked, [id]);
    fromHub(fs, answer(whole(id, 9, { relations: [['r', [], [4000, 4004], ['a', 'b']]] })));
    assert.deepEqual(node.relation('r').children, [4000, 4004]);
  });

  it('the versions of another session say nothing: every node is unconfirmed until it comes whole', () => {
    const fs = fakeFs('S1');
    internals.setFs(fs);
    const node = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const id = node._server_id;
    assert.equal(node.nodeVersion(), 5);
    // the hub restarted: a new session
    fs.session = 'S2';
    assert.equal(node.nodeVersion(), undefined);
    assert.deepEqual(node.relation('r').children, [4000], 'what the program has stays');
    fromHub(fs, answer(nodeOp(id, 6, [1, 'r', 2, 1, [4004]])));
    assert.deepEqual(node.relation('r').children, [4000], 'not taken for the change after the version it had');
    assert.deepEqual(fs.asked, [id]);
    fromHub(fs, answer(whole(id, 0, { relations: [['r', [], [4000, 4004], ['a', '']]] })));
    assert.equal(node.nodeVersion(), 0);
    fromHub(fs, answer(nodeOp(id, 1, [2, 'r', 1, [4000]])));
    assert.deepEqual(node.relation('r').children, [4004]);
  });

  it('a type the program has no class for becomes a class of nodes; a class of the program that is no node of the hub is left', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const id = newId();
    const info = hubModel({ id: 'x' });
    fromHub(fs, answer(create(id, 'SpinalNodeOfTheHub')));
    const before = FileSystem._models.get(id);
    assert.ok(!(before instanceof GraphNode));
    fromHub(fs, answer(whole(id, 1, { info: info._server_id, relations: [['r', [], [4000], ['a']]] })));
    const node = FileSystem._models.get(id);
    assert.equal(node, before, 'the same model');
    assert.ok(node instanceof GraphNode);
    assert.equal(ModelProcessManager.get_object_class(node), 'SpinalNodeOfTheHub');
    assert.deepEqual(node.relation('r').children, [4000]);
    assert.equal(node.info, info);
    // the next one of that type is created as a node
    const next = hubNode(fs, 0, {}, 'SpinalNodeOfTheHub');
    assert.ok(next instanceof GraphNode);
    assert.equal(next.constructor, node.constructor);
    // created here, it goes as its type, a GraphNode for the hub
    const made = new node.constructor({ id: 'new' });
    const b = batch(fs, { models: [made] });
    assert.match(b.sent, /^N \d+ GraphNode N \d+ Model N \d+ Str T \d+ SpinalNodeOfTheHub /);
    // a class the program registered that is not a node
    class OldNode extends Model {}
    ModelProcessManager.register_models(OldNode, 'OldNodeClass');
    const warn = console.warn;
    const warned = [];
    console.warn = (...args) => warned.push(args.join(' '));
    try {
      const old = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] }, 'OldNodeClass');
      hubNode(fs, 0, {}, 'OldNodeClass');
      assert.ok(old instanceof OldNode && !(old instanceof GraphNode));
    } finally {
      console.warn = warn;
    }
    assert.equal(warned.length, 1, 'said once');
    assert.match(warned[0], /OldNodeClass.*not a HubNode/);
  });
});

/** what the tests left waiting (changes not written, commands not answered) is given up */
function drain() {
  const fs = fakeFs();
  internals.setFs(fs);
  batch(fs);
  while (internals.flying.length > 0) hooks.dropped([internals.flying.first()]);
  internals.resetWatch();
}

describe('a change made here', () => {
  afterEach(() => {
    internals.setNodeWait(3000);
    drain();
  });

  it('is applied at once on every node the program holds, written as a K, confirmed by the answer', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 2, { relations: [['r', [], [], []]] });
    const child = hubNode(fs, 0, { info: hubModel({ id: 'kid' })._server_id });
    const context = hubNode(fs, 0);
    const [p, c, x] = [parent._server_id, child._server_id, context._server_id];
    const calls = [];
    parent.bind(() => calls.push('parent'), false);
    child.bind(() => calls.push('child'), false);
    const added = parent.addChildren('r', [child], context);
    // at once
    assert.deepEqual(parent.relation('r'), { name: 'r', count: 1, contexts: [x], listed: true, children: [c], staticIds: ['kid'] });
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(child.contextIds(), [x]);
    assert.equal(parent.nodeVersion(), 2, 'the version the hub confirmed');
    assert.ok(FileSystem._objects_to_send.has(internals.sentinel.model_id), 'a request is planned');
    const b = batch(fs);
    assert.equal(b.sent, `K ${p} a,r,${x},${c} `);
    assert.equal(b.again, b.sent, 'sent again as it is');
    // the hub made it: both nodes in step
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 4], [c, 2]])));
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), 3);
    assert.equal(child.nodeVersion(), 1);
    assert.deepEqual(parent.relation('r').children, [c]);
    assert.deepEqual(fs.asked, []);
    await sleep(20);
    assert.deepEqual(calls.sort(), ['child', 'parent']);
    // the next change of the hub applies on it
    fromHub(fs, answer(nodeOp(p, 4, [1, 'r', 2, 1, [4000]])));
    assert.deepEqual(parent.relation('r').children, [c, 4000]);
  });

  it('every change: the text of its K and what it does here', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const written = [];
    for (const format of ['binary', 'json', 'text']) {
      const n = hubNode(fs, 0);
      const [a, b2, ctx, ctx2] = [hubNode(fs, 0), hubNode(fs, 0), hubNode(fs, 0), hubNode(fs, 0)];
      const element = hubModel({ v: 1 });
      const id = n._server_id;
      const [ia, ib, ic, id2] = [a._server_id, b2._server_id, ctx._server_id, ctx2._server_id];
      const cases = [
        [() => n.setElement(element), `e,${element._server_id}`, () => assert.equal(n.elementId(), element._server_id)],
        [() => n.setElement(null), 'e,0', () => assert.equal(n.hasElement(), false)],
        [() => n.makeRelation('has room', ctx), `m,has%20room,${ic}`, () => assert.deepEqual(n.relation('has room'), { name: 'has room', count: 0, contexts: [ic], listed: true, children: [], staticIds: [] })],
        [() => n.addChildren('has room', [a, ib]), `a,has%20room,0,${ia},${ib}`, () => (assert.deepEqual(n.relation('has room').children, [ia, ib]), assert.deepEqual(b2.parentLinks(), [{ relation: 'has room', id }]))],
        [() => n.removeChildren('has room', [a]), `x,has%20room,${ia}`, () => (assert.deepEqual(n.relation('has room').children, [ib]), assert.deepEqual(a.parentLinks(), []))],
        [() => n.addContexts([ctx, ctx2]), `c,${ic},${id2}`, () => assert.deepEqual(n.contextIds(), [ic, id2])],
        [() => n.removeContexts([ctx]), `d,${ic}`, () => assert.deepEqual(n.contextIds(), [id2])],
        [() => n.addRelationContexts('has room', [ctx2]), `C,has%20room,${id2}`, () => assert.deepEqual(n.relation('has room').contexts, [ic, id2])],
        [() => n.removeRelationContexts('has room', [ctx, ctx2]), `D,has%20room,${ic},${id2}`, () => assert.deepEqual(n.relation('has room').contexts, [])],
        [() => n.removeRelation('has room'), 'r,has%20room', () => (assert.deepEqual(n.relationNames(), []), assert.deepEqual(b2.parentLinks(), []))],
        [() => graph.op(n, { kind: 'i', model: element }), `i,${element._server_id}`, () => assert.equal(n.info, element)],
      ];
      for (const [make, textForm, check] of cases) {
        make();
        check();
        const b = batch(fs, { format });
        assert.equal(b.sent, `K ${id} ${textForm} `, format);
        assert.equal(b.again, b.sent);
        written.push(...b.out.nodeOps);
      }
    }
    // out of the graph: its parents lose it, its children lose it as a parent, its relations go
    const top = hubNode(fs, 0);
    const mid = hubNode(fs, 0);
    const leaf = hubNode(fs, 0);
    const ctx = hubNode(fs, 0);
    const ic = ctx._server_id;
    top.addChildren('r', [mid]);
    mid.addChildren('s', [leaf]);
    mid.addContexts([ctx]);
    batch(fs);
    const gone = mid.removeFromGraph();
    assert.deepEqual(top.relation('r').children, []);
    assert.deepEqual(leaf.parentLinks(), []);
    assert.deepEqual(mid.parentLinks(), []);
    assert.deepEqual(mid.relationNames(), []);
    assert.deepEqual(mid.contextIds(), [ic], 'its contexts stay');
    assert.equal(batch(fs).sent, `K ${mid._server_id} g `);
    void gone;
    void written;
  });

  it('the changes are written in the order made, whatever the node', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const [a, b, c] = [hubNode(fs, 0), hubNode(fs, 0), hubNode(fs, 0)];
    a.addChildren('r', [c]);
    c.removeFromGraph();
    b.addChildren('r', [c]);
    a.makeRelation('s');
    assert.equal(
      batch(fs).sent,
      `K ${a._server_id} a,r,0,${c._server_id} K ${c._server_id} g K ${b._server_id} a,r,0,${c._server_id} K ${a._server_id} m,s,0 `
    );
    assert.deepEqual(a.relation('r').children, []);
    assert.deepEqual(b.relation('r').children, [c._server_id]);
    assert.deepEqual(c.parentLinks(), [{ relation: 'r', id: b._server_id }]);
  });

  it('a new node created and linked in one request: its creation, its info, then the K that names it', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const p = parent._server_id;
    const element = new Model({ v: 1 });
    const child = new GraphNode({ id: 'new-1', name: 'n' });
    const grandChild = new GraphNode({ id: 'new-2' });
    // made on a node the hub does not know yet
    const linked = child.addChildren('s', [grandChild]);
    const withElement = child.setElement(element);
    const added = parent.addChildren('r', [child]);
    assert.deepEqual(parent.relation('r').children, [child], 'given as the node itself while it has no id');
    assert.deepEqual(parent.relation('r').staticIds, ['new-1']);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(grandChild.parentLinks(), [{ relation: 's', id: child }]);
    assert.equal(child.nodeVersion(), undefined);
    const b = batch(fs);
    const [tc, tg, te] = [child._server_id, grandChild._server_id, element._server_id];
    assert.ok(tc % 4 && tg % 4 && te % 4, 'temporary ids');
    // the creations first (N), then the changes; the K naming a new node after its creation
    const words = b.sent.split(' ');
    const at = (command) => b.sent.indexOf(command);
    assert.ok(at(`N ${tc} GraphNode `) >= 0 && at(`N ${tg} GraphNode `) >= 0 && at(`N ${te} Model `) >= 0, b.sent);
    assert.ok(words.lastIndexOf('N') < words.indexOf('K'), 'creations before the commands');
    const ks = b.sent.match(/K \d+ \S+ /g);
    assert.deepEqual(ks, [
      `K ${tc} i,${child.info._server_id} `,
      `K ${tg} i,${grandChild.info._server_id} `,
      `K ${tc} a,s,0,${tg} `,
      `K ${tc} e,${te} `,
      `K ${p} a,r,0,${tc} `,
    ]);
    assert.equal(b.again.match(/K \d+ \S+ /g).join(''), ks.join(''));
    // the hub gives the ids and answers each K, every node in step (a new node starts at version 0)
    const real = new Map(b.out.registered.map((model) => [model, newId()]));
    const [rc, rg] = [real.get(child), real.get(grandChild)];
    fromHub(
      fs,
      answer(
        ...Array.from(real, ([model, id]) => tmpId(model._server_id, id)),
        nodeAck(rc, 0, 0, [[rc, 2]]),
        nodeAck(rg, 0, 0, [[rg, 2]]),
        nodeAck(rc, 0, 1, [[rc, 3], [rg, 3]]),
        nodeAck(rc, 0, 0, [[rc, 4]]),
        nodeAck(p, 0, 1, [[p, 2], [rc, 5]])
      )
    );
    answered(fs, b.out);
    assert.deepEqual(await linked, { status: 0, done: 1 });
    assert.deepEqual(await withElement, { status: 0, done: 0 });
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.equal(child._server_id, rc);
    assert.equal(child.nodeVersion(), 4);
    assert.equal(grandChild.nodeVersion(), 2);
    assert.equal(parent.nodeVersion(), 1);
    assert.deepEqual(parent.relation('r'), { name: 'r', count: 1, contexts: [], listed: true, children: [rc], staticIds: ['new-1'] });
    assert.deepEqual(child.relation('s').children, [rg]);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(grandChild.parentLinks(), [{ relation: 's', id: rc }]);
    assert.equal(child.elementId(), element._server_id);
    assert.deepEqual(fs.asked, []);
    assert.equal(internals.flying.length, 0);
  });

  it('a new node a model refers to is created with what was made on it', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const list = new Lst();
    list._server_id = newId();
    const node = new GraphNode({ id: 'in-a-list' });
    const context = hubNode(fs, 0);
    node.addContexts([context]);
    list.push(node);
    const b = batch(fs, { models: [list] });
    const t = node._server_id;
    assert.match(b.sent, new RegExp(`^N ${t} GraphNode .*K ${t} i,\\d+ K ${t} c,${context._server_id} .*${list._server_id}`));
  });

  it('100,000 new children in one call: one K, in time', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const p = parent._server_id;
    const n = 100000;
    const start = Date.now();
    const children = [];
    for (let i = 0; i < n; i++) children.push(new GraphNode());
    const added = parent.addChildren('r', children);
    const made = Date.now() - start;
    assert.equal(parent.relation('r').count, n);
    const b = batch(fs);
    const written = Date.now() - start;
    const ks = b.sent.match(/K \d+ /g);
    assert.equal(ks.length, 1, 'no info to write for these: one command');
    assert.equal(b.out.registered.length, n);
    const ids = b.out.registered.map(() => newId());
    const ops = b.out.registered.map((model, i) => tmpId(model._server_id, ids[i]));
    // over the limit of the hub: the relation is no longer listed, the parent is not in step and comes whole; the
    // children, that nobody else follows, are not named
    fromHub(fs, answer(...ops, nodeAck(p, 0, n, [[p, 0]])), true);
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: n });
    assert.equal(parent.nodeVersion(), undefined);
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], n]] })));
    const total = Date.now() - start;
    assert.equal(parent.nodeVersion(), 0);
    assert.deepEqual(parent.relation('r'), { name: 'r', count: n, contexts: [], listed: false }, 'over the limit: the count only');
    assert.equal(children[n - 1].nodeVersion(), 0);
    assert.deepEqual(children[n - 1].parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(fs.asked, []);
    assert.ok(total < 20000, `made in ${made} ms, written in ${written} ms, answered in ${total} ms`);
    // one more child, 2,000 times: not slower each time
    const again = Date.now();
    for (let i = 0; i < 2000; i++) parent.addChildren('r', [new GraphNode()]);
    const b2 = batch(fs);
    assert.equal(b2.sent.match(/K \d+ /g).length, 2000);
    assert.ok(Date.now() - again < 5000, `2,000 single adds in ${Date.now() - again} ms`);
  });

  it('a batch that is full keeps the K for the next one, its new children created first', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const children = Array.from({ length: 50 }, (_, i) => new GraphNode({ id: `c${i}` }));
    parent.addChildren('r', children);
    const first = batch(fs, { budget: 600 });
    assert.ok(first.out.registered.length > 0 && children.some((c) => c._server_id == null), 'some children created');
    assert.ok(!/K \d+ a,/.test(first.sent), 'the K waits');
    assert.deepEqual(first.later, [internals.sentinel]);
    const second = batch(fs);
    assert.match(second.sent, new RegExp(`K ${parent._server_id} a,r,0,${children.map((c) => c._server_id).join(',')} $`));
  });

  it('graph.op by server id, with nothing loaded', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const made = graph.op(777700, { kind: 'a', relation: 'r', context: 777704, children: [777708, 777712] });
    const out = graph.op(777708, { kind: 'g' });
    const b = batch(fs);
    assert.equal(b.sent, 'K 777700 a,r,777704,777708,777712 K 777708 g ');
    fromHub(fs, answer(nodeAck(777700, 0, 2), nodeAck(777708, 0, 1)));
    assert.deepEqual(await made, { status: 0, done: 2 });
    assert.deepEqual(await out, { status: 0, done: 1 });
    // a node the program holds is changed all the same
    const held = hubNode(fs, 4);
    const byId = graph.op(777700, { kind: 'a', relation: 'r', children: [held._server_id] });
    assert.deepEqual(held.parentLinks(), [{ relation: 'r', id: 777700 }]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(777700, 0, 1, [[held._server_id, 6]])));
    await byId;
    assert.equal(held.nodeVersion(), 5);
    answered(fs, b2.out);
  });

  it('refused before any request: a child given twice or already there, a wrong argument', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const child = new GraphNode();
    await rejects(parent.addChildren('r', [child, child]), (e) => (assert.equal(e.status, 1), assert.equal(e.local, true)));
    await rejects(parent.addChildren('r', [4000]), (e) => assert.equal(e.status, 1));
    await rejects(graph.op(999000, { kind: 'a', relation: 'r', children: [5, 5] }), (e) => assert.equal(e.status, 1));
    // the same static id (info.id), in the command or in the relation: the hub would refuse it (1)
    await rejects(parent.addChildren('r', [new GraphNode({ id: 'a' })]), (e) => (assert.equal(e.status, 1), assert.equal(e.local, true)));
    await rejects(parent.addChildren('new', [new GraphNode({ id: 'x' }), new GraphNode({ id: 'x' })]), (e) => assert.equal(e.status, 1));
    // 0 names no node (5); it stays "no context" in a and m, "no element" in e
    await rejects(graph.op(0, { kind: 'g' }), (e) => (assert.equal(e.status, 5), assert.equal(e.local, true), assert.equal(e.code, 'refused')));
    await rejects(parent.addChildren('r', [0]), (e) => assert.equal(e.status, 5));
    await rejects(parent.addContexts([0]), (e) => assert.equal(e.status, 5));
    await rejects(parent.removeContexts([2000, 0]), (e) => assert.equal(e.status, 5));
    await rejects(graph.op(parent, { kind: 'C', relation: 'r', contexts: [0] }), (e) => assert.equal(e.status, 5));
    await rejects(graph.op(parent, { kind: 'D', relation: 'r', contexts: [0] }), (e) => assert.equal(e.status, 5));
    await rejects(parent.removeChildren('r', [0]), (e) => assert.equal(e.status, 5));
    await rejects(parent.addChildren('', [child]), (e) => assert.equal(e.status, 4));
    await rejects(parent.addChildren('x'.repeat(1025), [child]), (e) => assert.equal(e.status, 4));
    await rejects(parent.addChildren('r', ['text']), (e) => assert.equal(e.status, 4));
    await rejects(parent.addChildren('r', child), (e) => assert.equal(e.status, 4));
    await rejects(graph.op(parent, { kind: 'z' }), (e) => assert.equal(e.status, 4));
    assert.deepEqual(parent.relation('r').children, [4000]);
    assert.deepEqual(parent.relationNames(), ['r']);
    assert.equal(batch(fs).sent, '');
    // 0 where it means none
    parent.makeRelation('r', 0);
    parent.setElement(0);
    parent.addChildren('r', [child], 0);
    assert.match(batch(fs).sent, new RegExp(`K ${parent._server_id} m,r,0 K ${parent._server_id} e,0 K ${parent._server_id} a,r,0,\\d+ $`));
    // nothing to change is answered at once
    assert.deepEqual(await parent.removeChildren('r', []), { status: 0, done: 0 });
  });

  it('the hub refuses (1, 2, 4, 5): the promise rejects with the status, the nodes it names are the ones the hub sends', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    for (const status of [1, 2, 4, 5]) {
      const parent = hubNode(fs, 3, { relations: [['big', [], 300]] });
      const child = hubNode(fs, 1);
      const other = hubNode(fs, 0);
      const [p, c] = [parent._server_id, child._server_id];
      const added = parent.addChildren('big', [child, other]);
      assert.equal(parent.relation('big').count, 302);
      assert.deepEqual(child.parentLinks(), [{ relation: 'big', id: p }]);
      const b = batch(fs);
      // the hub names the nodes of the command the session follows, at 0: it sends each of them again
      fromHub(fs, answer(nodeAck(p, status, 0, [[p, 0], [c, 0], [other._server_id, 0]])), true);
      answered(fs, b.out);
      await rejects(added, (e) => (assert.equal(e.status, status), assert.equal(e.code, 'refused'), assert.ok(!e.local)));
      // taken back at once, and not confirmed until the hub sends them
      assert.equal(parent.relation('big').count, 300);
      assert.deepEqual(child.parentLinks(), []);
      assert.equal(parent.nodeVersion(), undefined, 'until the hub sends it');
      assert.equal(child.nodeVersion(), undefined);
      assert.equal(other.nodeVersion(), undefined);
      fromHub(fs, answer(whole(p, 3, { relations: [['big', [], 300]] }), whole(c, 1), whole(other._server_id, 0)));
      assert.equal(parent.nodeVersion(), 3);
      assert.equal(child.nodeVersion(), 1);
      assert.equal(other.nodeVersion(), 0);
      assert.deepEqual(fs.asked, [], 'the hub sends them: not asked');
    }
    // a refusal that names nothing (the session follows none of them): nothing waits
    const far = graph.op(777700, { kind: 'x', relation: 'r', children: [777704] });
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(777700, 2, 0)), true);
    answered(fs, b.out);
    await rejects(far, (e) => assert.equal(e.status, 2));
  });

  it('a request the hub ran already (3) is not a refusal: the promise resolves with 3, the nodes are the ones the hub sends', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3);
    const child = hubNode(fs, 1);
    const [p, c] = [parent._server_id, child._server_id];
    const added = parent.addChildren('r', [child]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 3, 0, [[p, 0], [c, 0]])), true);
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 3, done: 0 });
    assert.deepEqual(parent.relation('r').children, [c], 'kept as made');
    assert.equal(parent.nodeVersion(), undefined);
    assert.equal(child.nodeVersion(), undefined);
    fromHub(fs, answer(whole(p, 4, { relations: [['r', [], [c], ['']]] }), whole(c, 2, { parents: [['r', [p]]] })));
    assert.equal(parent.nodeVersion(), 4);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(fs.asked, []);
  });

  it('not in step (0): the node is unconfirmed until it comes whole, and replaced by it', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['r', [], [4000], ['a']]] });
    const child = hubNode(fs, 1);
    const [p, c] = [parent._server_id, child._server_id];
    const added = parent.addChildren('r', [child]);
    const b = batch(fs);
    // another program added 4004 before: the session was not at the version of the hub
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0], [c, 3]])));
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), undefined);
    assert.equal(child.nodeVersion(), 2);
    assert.deepEqual(parent.relation('r').children, [4000, c], 'as made here, meanwhile');
    fromHub(fs, answer(whole(p, 5, { relations: [['r', [], [4000, 4004, c], ['a', 'b', '']]] })));
    assert.equal(parent.nodeVersion(), 5);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, c]);
    assert.deepEqual(fs.asked, [], 'the hub sends it: not asked');
  });

  it('not in step or refused, the whole node in the same answer: the node is the one of the hub at once, nothing asked', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    internals.setNodeWait(100);
    const parent = hubNode(fs, 3, { relations: [['r', [], [4000], ['a']], ['big', [], 300]] });
    const child = hubNode(fs, 1);
    const [p, c] = [parent._server_id, child._server_id];
    const after = { relations: [['r', [], [4000, 4004, c], ['a', 'b', '']], ['big', [], 301]] };
    const added = parent.addChildren('r', [child]);
    const counted = parent.addChildren('big', [child]);
    const b = batch(fs);
    // (the acks are applied once the answer is, wherever the node is in it)
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0], [c, 3]]), whole(p, 6, after), nodeAck(p, 0, 1, [[p, 0], [c, 4]])));
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.deepEqual(await counted, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), 6);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, c]);
    assert.equal(parent.relation('big').count, 301, 'not counted twice');
    assert.equal(child.nodeVersion(), 3);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }, { relation: 'big', id: p }]);
    // refused, with the node
    const twice = parent.addChildren('big', [child]);
    assert.equal(parent.relation('big').count, 302);
    const b2 = batch(fs);
    fromHub(fs, answer(whole(p, 6, after), nodeAck(p, 1, 0)));
    answered(fs, b2.out);
    await rejects(twice, (e) => assert.equal(e.status, 1));
    assert.equal(parent.nodeVersion(), 6);
    assert.equal(parent.relation('big').count, 301);
    assert.equal(child.parentLinks().length, 2);
    await sleep(400);
    assert.deepEqual(fs.asked, []);
    // the next change of the hub applies
    fromHub(fs, answer(nodeOp(p, 7, [2, 'r', 2, [4000]])));
    assert.deepEqual(parent.relation('r').children, [4004, c]);
  });

  it('not in step, and the whole node in the same answer is an older one: it is not taken, the node of the hub is still waited for', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    internals.setNodeWait(150);
    const parent = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const p = parent._server_id;
    const added = parent.makeRelation('s');
    const b = batch(fs);
    fromHub(fs, answer(whole(p, 3, { relations: [] }), nodeAck(p, 0, 0, [[p, 0]])), true);
    answered(fs, b.out);
    await added;
    assert.equal(parent.nodeVersion(), undefined, 'not confirmed by the older node');
    assert.deepEqual(parent.relationNames(), ['r', 's']);
    fromHub(fs, answer(whole(p, 7, { relations: [['r', [], [4000], ['a']], ['q', [], [], []], ['s', [], [], []]] })));
    assert.equal(parent.nodeVersion(), 7);
    assert.deepEqual(parent.relationNames(), ['r', 'q', 's']);
    internals.setNodeWait(3000);
  });

  it('a whole node that does not come after a 0 or a refusal is asked (Z)', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    internals.setNodeWait(150);
    const parent = hubNode(fs, 3);
    const p = parent._server_id;
    const added = parent.makeRelation('r');
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 0, [[p, 0]])));
    answered(fs, b.out);
    await added;
    assert.deepEqual(fs.asked, []);
    assert.ok(await until(() => fs.asked.length === 1, 3000), 'asked after the wait');
    assert.deepEqual(fs.asked, [p]);
  });

  it('two programs adding to the same relation at once: the order of the hub, whichever answer comes first', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    for (const order of ['change first', 'answer first', 'between request and answer']) {
      const parent = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
      const mine = hubNode(fs, 0);
      const [p, m] = [parent._server_id, mine._server_id];
      const added = parent.addChildren('r', [mine]);
      assert.deepEqual(parent.relation('r').children, [4000, m]);
      // the other program's child got there first (version 6), this one after (version 7): the hub saw the session
      // at 6 once it wrote it the change, so in step
      const theirs = answer(nodeOp(p, 6, [1, 'r', 2, 3, [4444], ['t']]));
      const ack = answer(nodeAck(p, 0, 1, [[p, 8], [m, 2]]));
      let b;
      if (order === 'change first') {
        fromHub(fs, theirs);
        assert.deepEqual(parent.relation('r').children, [4000, 4444, m], 'made again on the node of the hub');
        b = batch(fs);
        fromHub(fs, ack);
      } else if (order === 'between request and answer') {
        b = batch(fs);
        fromHub(fs, theirs);
        assert.deepEqual(parent.relation('r').children, [4000, 4444, m]);
        fromHub(fs, ack);
      } else {
        b = batch(fs);
        fromHub(fs, ack);
        assert.equal(parent.nodeVersion(), 5, 'waits for the change made before its own');
        fromHub(fs, theirs);
      }
      answered(fs, b.out);
      await added;
      assert.deepEqual(parent.relation('r'), { name: 'r', count: 3, contexts: [], listed: true, children: [4000, 4444, m], staticIds: ['a', 't', ''] }, order);
      assert.equal(parent.nodeVersion(), 7, order);
      assert.equal(mine.nodeVersion(), 1);
      assert.deepEqual(fs.asked, [], order);
    }
  });

  it('a change of the hub that comes before the answer to the one made before it waits for that answer', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 5, { relations: [['r', [], [], []]] });
    const mine = hubNode(fs, 0);
    const [p, m] = [parent._server_id, mine._server_id];
    const added = parent.addChildren('r', [mine]);
    const b = batch(fs);
    // made after this program's (6), it comes first, through the long poll
    fromHub(fs, answer(nodeOp(p, 7, [1, 'r', 2, 3, [4444], ['t']])));
    assert.deepEqual(fs.asked, [], 'not asked: the answer is on its way');
    assert.equal(parent.nodeVersion(), 5);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 7], [m, 2]])));
    answered(fs, b.out);
    await added;
    assert.equal(parent.nodeVersion(), 7);
    assert.deepEqual(parent.relation('r').children, [m, 4444]);
    assert.deepEqual(fs.asked, []);
  });

  it('a whole node that comes while a change waits: the change is made again on it', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const mine = hubNode(fs, 0);
    const [p, m] = [parent._server_id, mine._server_id];
    const added = parent.addChildren('r', [mine]);
    parent.addContexts([2000]);
    // the node of the hub before the change
    fromHub(fs, answer(whole(p, 8, { relations: [['r', [], [4000, 4004], ['a', 'b']]] })));
    assert.deepEqual(parent.relation('r').children, [4000, 4004, m]);
    assert.deepEqual(parent.contextIds(), [2000]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 10], [m, 2]]), nodeAck(p, 0, 0, [[p, 11]])));
    answered(fs, b.out);
    await added;
    assert.equal(parent.nodeVersion(), 10);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, m]);
    // the node of the hub after the change: nothing is made twice
    const again = parent.removeChildren('r', [4000]);
    const b2 = batch(fs);
    fromHub(fs, answer(whole(p, 11, { contexts: [2000], relations: [['r', [], [4004, m], ['b', '']]] })));
    assert.deepEqual(parent.relation('r').children, [4004, m]);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 12]])));
    answered(fs, b2.out);
    await again;
    assert.equal(parent.nodeVersion(), 11);
    assert.deepEqual(parent.relation('r').children, [4004, m]);
  });

  it('the answer in step comes before the whole node that was asked: the change is made on that node when it comes', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 5, { relations: [['r', [], [4000], ['a']]] });
    const mine = hubNode(fs, 0);
    const [p, m] = [parent._server_id, mine._server_id];
    // a change of the hub was missed: the node is asked
    fromHub(fs, answer(nodeOp(p, 7, [7, 2000])));
    assert.deepEqual(fs.asked, [p]);
    const added = parent.addChildren('r', [mine]);
    const b = batch(fs);
    // the hub wrote the whole node (7) to the long poll, then made the command (8) and another program's (9): the
    // answer and that change are here before the node
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 9], [m, 2]])));
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    fromHub(fs, answer(nodeOp(p, 9, [7, 2004])));
    assert.equal(parent.nodeVersion(), undefined);
    assert.deepEqual(parent.relation('r').children, [4000, m]);
    assert.deepEqual(parent.contextIds(), []);
    fromHub(fs, answer(whole(p, 7, { contexts: [2000], relations: [['r', [], [4000, 4004], ['a', 'b']]] })));
    assert.equal(parent.nodeVersion(), 9);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, m]);
    assert.deepEqual(parent.contextIds(), [2000, 2004]);
    assert.equal(mine.nodeVersion(), 1);
    assert.deepEqual(mine.parentLinks(), [{ relation: 'r', id: p }]);
    // a whole node that has them already holds them
    const other = hubNode(fs, 5);
    const o = other._server_id;
    fromHub(fs, answer(nodeOp(o, 7, [7, 2000])));
    const made = other.addContexts([2008]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(o, 0, 0, [[o, 9]])));
    answered(fs, b2.out);
    await made;
    fromHub(fs, answer(whole(o, 9, { contexts: [2000, 2008, 2012] })));
    assert.equal(other.nodeVersion(), 9);
    assert.deepEqual(other.contextIds(), [2000, 2008, 2012]);
  });

  it('a whole node older than the node here (written before changes that came first) is not taken', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 5);
    const id = node._server_id;
    fromHub(fs, answer(nodeOp(id, 6, [7, 2000])));
    fromHub(fs, answer(whole(id, 5)));
    assert.equal(node.nodeVersion(), 6);
    assert.deepEqual(node.contextIds(), [2000]);
    // asked again at 6: the copy of before is not the answer, the next one is
    fromHub(fs, answer(nodeOp(id, 8, [7, 2004])));
    assert.equal(node.nodeVersion(), undefined);
    fromHub(fs, answer(whole(id, 5)));
    assert.equal(node.nodeVersion(), undefined);
    fromHub(fs, answer(whole(id, 8, { contexts: [2000, 2008, 2004] })));
    assert.equal(node.nodeVersion(), 8);
    assert.deepEqual(node.contextIds(), [2000, 2008, 2004]);
    // another session: its versions are its own
    fs.session = 'S2';
    fromHub(fs, answer(whole(id, 2, { contexts: [2000] })));
    assert.equal(node.nodeVersion(), 2);
    assert.deepEqual(node.contextIds(), [2000]);
  });

  it('a new node another program changed before the answer that gives its id: the change is kept and made', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const p = parent._server_id;
    const child = new GraphNode();
    const added = parent.addChildren('r', [child]);
    const b = batch(fs);
    const real = newId();
    // the long poll is faster than the answer: the node has no id here yet
    fromHub(fs, answer(nodeOp(real, 2, [7, 2000])));
    fromHub(fs, answer(tmpId(child._server_id, real), nodeAck(p, 0, 1, [[p, 2], [real, 2]])));
    answered(fs, b.out);
    await added;
    assert.equal(child._server_id, real);
    assert.equal(child.nodeVersion(), 2);
    assert.deepEqual(child.contextIds(), [2000]);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(fs.asked, []);
  });

  it('a relation that passes the limit of the hub by a change made here: not in step, the whole node says it is no longer listed', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    // (a hub started with --graph-list-max 3)
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000, 4004], ['a', 'b']]] });
    const p = parent._server_id;
    const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
    const one = parent.addChildren('r', [k1]);
    const over = parent.addChildren('r', [k2]);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, k1._server_id, k2._server_id], 'the limit is with the hub: listed until it says');
    const b = batch(fs);
    // nobody else follows these nodes: no version. The second command passes the limit: 0 for the parent
    fromHub(fs, answer(nodeAck(p, 0, 1), nodeAck(p, 0, 1, [[p, 0]])), true);
    answered(fs, b.out);
    assert.deepEqual(await one, { status: 0, done: 1 });
    assert.deepEqual(await over, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), undefined);
    assert.equal(k2.nodeVersion(), 0, 'not named: as it is here');
    assert.deepEqual(k2.parentLinks(), [{ relation: 'r', id: p }]);
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], 4]] })));
    assert.deepEqual(parent.relation('r'), { name: 'r', count: 4, contexts: [], listed: false });
    assert.equal(parent.nodeVersion(), 0);
    // a child removed from a relation that is not listed: the count follows what the hub removed
    const removed = parent.removeChildren('r', [k1, 5555]);
    assert.equal(parent.relation('r').count, 4, 'what the hub removes is not known yet');
    assert.deepEqual(k1.parentLinks(), []);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1)), true);
    answered(fs, b2.out);
    assert.deepEqual(await removed, { status: 0, done: 1 });
    assert.equal(parent.relation('r').count, 3);
    assert.equal(parent.nodeVersion(), 0);
    assert.deepEqual(fs.asked, []);
    // back under the limit: 0 again, and the whole node lists it
    const back = parent.removeChildren('r', [4000]);
    const b3 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0]])), true);
    answered(fs, b3.out);
    assert.deepEqual(await back, { status: 0, done: 1 });
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4004, k2._server_id], ['b', '']]] })));
    assert.deepEqual(parent.relation('r').children, [4004, k2._server_id]);
    assert.deepEqual(fs.asked, []);
  });

  it('a node nobody else follows has no version: the answer does not name it, the change stays as made', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const child = hubNode(fs, 0);
    const [p, c] = [parent._server_id, child._server_id];
    const added = parent.addChildren('r', [child], 2000);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1)), true);
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), 0);
    assert.equal(child.nodeVersion(), 0);
    assert.deepEqual(parent.relation('r').children, [4000, c]);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: p }]);
    assert.deepEqual(child.contextIds(), [2000]);
    assert.deepEqual(fs.asked, []);
    // another program follows the parent from here: its versions are counted, the child's are not
    const more = parent.addContexts([2004]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 0, [[p, 2]])), true);
    answered(fs, b2.out);
    await more;
    assert.equal(parent.nodeVersion(), 1);
    assert.equal(child.nodeVersion(), 0);
    assert.deepEqual(fs.asked, []);
  });

  it('an answer that does not name a node the program has at a version: the hub made it before that version, the node is asked', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 0);
    const n = node._server_id;
    const made = node.addContexts([2000]);
    const b = batch(fs);
    // the first change of another program (the versions are counted from it) comes before the answer
    fromHub(fs, answer(nodeOp(n, 1, [7, 2004])));
    assert.equal(node.nodeVersion(), 1);
    fromHub(fs, answer(nodeAck(n, 0, 0)), true);
    answered(fs, b.out);
    assert.deepEqual(await made, { status: 0, done: 0 });
    assert.deepEqual(fs.asked, [n], 'made at version 0: before the change of the other program, not after');
    fromHub(fs, answer(whole(n, 1, { contexts: [2000, 2004] })));
    assert.deepEqual(node.contextIds(), [2000, 2004]);
    assert.equal(node.nodeVersion(), 1);
  });

  it('a node whose versions are counted, not named by the answer: the hub changed nothing in it, nothing is asked', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 2, { contexts: [2000] });
    const n = node._server_id;
    // a context it has already; a child it does not have
    const same = node.addContexts([2000]);
    const none = node.removeChildren('r', [4000]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(n, 0, 0), nodeAck(n, 0, 0)), true);
    answered(fs, b.out);
    assert.deepEqual(await same, { status: 0, done: 0 });
    assert.deepEqual(await none, { status: 0, done: 0 });
    assert.equal(node.nodeVersion(), 2);
    assert.deepEqual(node.contextIds(), [2000]);
    assert.deepEqual(fs.asked, []);
    // what the program believed it changed (the hub had it already: an operation on its way says so) is taken back
    const twice = node.addContexts([2004]);
    assert.deepEqual(node.contextIds(), [2000, 2004]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(n, 0, 0)), true);
    answered(fs, b2.out);
    await twice;
    assert.deepEqual(node.contextIds(), [2000], 'until the operation of the hub comes');
    fromHub(fs, answer(nodeOp(n, 3, [7, 2004])));
    assert.deepEqual(node.contextIds(), [2000, 2004]);
    assert.equal(node.nodeVersion(), 3);
    assert.deepEqual(fs.asked, []);
  });

  it('the hub said twice it sends a node and wrote it once: the node that came is shown, and confirmed when no other comes', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    internals.setNodeWait(150);
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
    const [p, c1, c2] = [parent._server_id, k1._server_id, k2._server_id];
    const first = parent.addChildren('r', [k1]);
    const second = parent.addChildren('r', [k2]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0]]), nodeAck(p, 0, 1, [[p, 0]])), true);
    answered(fs, b.out);
    await first;
    await second;
    // a node at version 0 does not tell when it was written: this one can be the first of two
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, 4004, c1, c2], ['a', 'b', '', '']]] })));
    assert.deepEqual(parent.relation('r').children, [4000, 4004, c1, c2], 'shown');
    assert.equal(parent.nodeVersion(), undefined, 'not confirmed yet');
    assert.ok(await until(() => parent.nodeVersion() === 0, 3000), 'confirmed after the wait');
    assert.deepEqual(fs.asked, [], 'nothing asked');
    // the first change another program sees then gives it a version: the node here is not sure to be the one the hub
    // made it on, it is asked and comes at its version
    const more = parent.addContexts([2000]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 0, [[p, 2]])), true);
    answered(fs, b2.out);
    await more;
    assert.deepEqual(fs.asked, [p]);
    assert.equal(parent.nodeVersion(), undefined);
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000], ['a']]] })));
    assert.equal(parent.nodeVersion(), undefined, 'an older one is not taken');
    fromHub(fs, answer(whole(p, 1, { contexts: [2000], relations: [['r', [], [4000, 4004, c1, c2], ['a', 'b', '', '']]] })));
    assert.equal(parent.nodeVersion(), 1);
    assert.deepEqual(parent.contextIds(), [2000]);
    internals.setNodeWait(3000);
  });

  it('the hub said twice it sends a node and wrote it twice: the second one is the node', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
    const [p, c1, c2] = [parent._server_id, k1._server_id, k2._server_id];
    const first = parent.addChildren('r', [k1]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0]])), true);
    answered(fs, b.out);
    await first;
    const second = parent.addChildren('r', [k2]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0]])), true);
    answered(fs, b2.out);
    await second;
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, 4004, c1], ['a', 'b', '']]] })));
    assert.equal(parent.nodeVersion(), undefined);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, c1]);
    fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, 4004, c1, c2], ['a', 'b', '', '']]] })));
    assert.equal(parent.nodeVersion(), 0);
    assert.deepEqual(parent.relation('r').children, [4000, 4004, c1, c2]);
    assert.deepEqual(fs.asked, []);
  });

  it('a relation made here and by another program at once, the answer does not name the node: its place is with the hub, the node is asked', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const n = node._server_id;
    const made = node.makeRelation('t');
    const b = batch(fs);
    // the hub made it after the changes of another program (versions 1 and 2), where it changed nothing: not named
    fromHub(fs, answer(nodeAck(n, 0, 0)), true);
    answered(fs, b.out);
    await made;
    assert.deepEqual(node.relationNames(), ['r', 't']);
    assert.deepEqual(fs.asked, []);
    fromHub(fs, answer(nodeOp(n, 1, [1, 's', 1, 3, [4004], ['b']]), nodeOp(n, 2, [1, 't', 1, 3, [4008], ['c']])));
    assert.deepEqual(fs.asked, [n], 'the relation may be before or after the one of the other program');
    fromHub(fs, answer(whole(n, 2, { relations: [['r', [], [4000], ['a']], ['s', [], [4004], ['b']], ['t', [], [4008], ['c']]] })));
    assert.deepEqual(node.relationNames(), ['r', 's', 't']);
    assert.equal(node.nodeVersion(), 2);
  });

  it('a whole node at version 0 that comes by the long poll after answers without a version: what it lacks of them is made again on it', async () => {
    for (const hubHas of ['before', 'after', 'request']) {
      const fs = fakeFs();
      internals.setFs(fs);
      const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
      const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
      const [p, c1, c2] = [parent._server_id, k1._server_id, k2._server_id];
      // not in step: the hub sends the node
      const first = parent.addChildren('r', [k1]);
      const b = batch(fs);
      fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 0]])), true);
      answered(fs, b.out);
      await first;
      assert.equal(parent.nodeVersion(), undefined);
      // one more change, answered before that node comes
      const second = parent.addChildren('r', [k2]);
      const b2 = batch(fs);
      fromHub(fs, answer(nodeAck(p, 0, 1)), true);
      answered(fs, b2.out);
      await second;
      assert.equal(parent.nodeVersion(), undefined);
      assert.deepEqual(parent.relation('r').children, [4000, c1, c2]);
      if (hubHas === 'before') {
        // written before the second change
        fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, 4004, c1], ['a', 'b', '']]] })));
        assert.deepEqual(parent.relation('r').children, [4000, 4004, c1, c2]);
      } else if (hubHas === 'after') {
        fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, 4004, c1, c2], ['a', 'b', '', '']]] })));
        assert.deepEqual(parent.relation('r').children, [4000, 4004, c1, c2]);
      } else {
        // in the answer to a request: written after every change the hub answered, it is the node
        fromHub(fs, answer(whole(p, 0, { relations: [['r', [], [4000, c1], ['a', '']]] })), true);
        assert.deepEqual(parent.relation('r').children, [4000, c1]);
      }
      assert.equal(parent.nodeVersion(), 0);
      assert.deepEqual(fs.asked, []);
    }
    // a count that cannot tell whether the node was written before or after: asked
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0, { relations: [['big', [], 300]] });
    const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
    const p = parent._server_id;
    const first = parent.addChildren('big', [k1]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 2, 0, [[p, 0], [k1._server_id, 0]])), true);
    answered(fs, b.out);
    await rejects(first);
    const second = parent.addChildren('big', [k2]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1)), true);
    answered(fs, b2.out);
    await second;
    fromHub(fs, answer(whole(p, 0, { relations: [['big', [], 301]] })));
    assert.deepEqual(fs.asked, [p]);
    fromHub(fs, answer(whole(p, 0, { relations: [['big', [], 301]] })));
    assert.equal(parent.relation('big').count, 301);
    assert.equal(parent.nodeVersion(), 0);
  });

  it('a new session: the first whole node can be one the hub wrote before a change it answered since', async () => {
    // (an answer and the long poll do not arrive in the order written: a child moved away was seen in its old parent
    // for good, and the next link to it was refused by the program itself)
    for (const hubHas of ['before', 'after', 'request']) {
      const fs = fakeFs('S1');
      internals.setFs(fs);
      const [k1, k2] = [hubNode(fs, 0), hubNode(fs, 0)];
      const [c1, c2] = [k1._server_id, k2._server_id];
      const parent = hubNode(fs, 0, { relations: [['r', [], [4000, c1], ['a', '']]] });
      const p = parent._server_id;
      fs.session = 'S2';
      const out = parent.removeChildren('r', [k1]);
      const into = parent.addChildren('r', [k2]);
      const b = batch(fs);
      fromHub(fs, answer(nodeAck(p, 0, 1), nodeAck(p, 0, 1)), true);
      answered(fs, b.out);
      await Promise.all([out, into]);
      const kids = hubHas === 'before' ? [4000, 4004, c1] : hubHas === 'after' ? [4000, 4004, c2] : [4000, 4004];
      const older = answer(whole(p, 0, { relations: [['r', [], kids, kids.map((id) => (id < 5000 ? `s${id}` : ''))]] }));
      fromHub(fs, older, hubHas === 'request');
      assert.deepEqual(parent.relation('r').children, hubHas === 'request' ? [4000, 4004] : [4000, 4004, c2], hubHas);
      assert.equal(parent.nodeVersion(), 0);
      assert.deepEqual(fs.asked, []);
      if (hubHas !== 'before') continue;
      const back = parent.addChildren('r', [k1]);
      const b2 = batch(fs);
      fromHub(fs, answer(nodeAck(p, 0, 1)), true);
      answered(fs, b2.out);
      await back;
      assert.deepEqual(parent.relation('r').children, [4000, 4004, c2, c1]);
    }
  });

  it('C makes the relation the node does not have; D on a relation it does not have changes nothing', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 0);
    const n = node._server_id;
    const made = node.addRelationContexts('new', [2000, 2004]);
    assert.deepEqual(node.relation('new'), { name: 'new', count: 0, contexts: [2000, 2004], listed: true, children: [], staticIds: [] });
    const none = node.removeRelationContexts('none', [2000]);
    assert.deepEqual(node.relationNames(), ['new']);
    const b = batch(fs);
    assert.equal(b.sent, `K ${n} C,new,2000,2004 K ${n} D,none,2000 `);
    fromHub(fs, answer(nodeAck(n, 0, 2), nodeAck(n, 0, 0)), true);
    answered(fs, b.out);
    assert.deepEqual(await made, { status: 0, done: 2 });
    assert.deepEqual(await none, { status: 0, done: 0 });
    assert.deepEqual(node.relationNames(), ['new']);
    assert.deepEqual(fs.asked, []);
  });

  it('a node out of the graph, a relation removed: a child the node here does not list yet loses its parent too', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    // another program added the child; its operation on the parent is on its way, the child was loaded since
    const parent = hubNode(fs, 0, { relations: [['r', [], [4000], ['a']]] });
    const p = parent._server_id;
    const child = hubNode(fs, 0, { parents: [['r', [p]], ['s', [p]]] });
    const c = child._server_id;
    const removed = parent.removeRelation('r');
    assert.deepEqual(child.parentLinks(), [{ relation: 's', id: p }]);
    const out = parent.removeFromGraph();
    assert.deepEqual(child.parentLinks(), []);
    const b = batch(fs);
    // (nobody else follows the child: the answers do not name it)
    fromHub(fs, answer(nodeAck(p, 0, 2, [[p, 3]]), nodeAck(p, 0, 1, [[p, 4]])), true);
    answered(fs, b.out);
    fromHub(fs, answer(nodeOp(p, 1, [4, 's'], [1, 'r', 2, 3, [c], ['']], [1, 's', 1, 3, [c], ['']])));
    assert.deepEqual(await removed, { status: 0, done: 2 });
    assert.deepEqual(await out, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), 3);
    assert.deepEqual(parent.relationNames(), []);
    assert.deepEqual(child.parentLinks(), []);
    assert.equal(child.nodeVersion(), 0);
    assert.deepEqual(fs.asked, []);
  });

  it('a change made on a new node before anything names it leaves with the request that names it, before that change', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const held = hubNode(fs, 0);
    const [p, h] = [parent._server_id, held._server_id];
    const fresh = new GraphNode();
    const own = fresh.addContexts([2000]);
    const far = fresh.addChildren('s', [held]);
    // a change made after them is written first: nothing names the new node yet
    const before = held.addContexts([2004]);
    const b = batch(fs);
    assert.equal(b.sent, `K ${h} c,2004 `);
    fromHub(fs, answer(nodeAck(h, 0, 0)), true);
    answered(fs, b.out);
    await before;
    const linked = parent.addChildren('r', [fresh]);
    const b2 = batch(fs);
    const t = fresh._server_id;
    assert.deepEqual(b2.sent.match(/K \d+ \S+ /g), [`K ${t} c,2000 `, `K ${t} a,s,0,${h} `, `K ${p} a,r,0,${t} `]);
    const [id] = created(fs, b2.out);
    fromHub(fs, answer(nodeAck(id, 0, 0), nodeAck(id, 0, 1), nodeAck(p, 0, 1)), true);
    answered(fs, b2.out);
    assert.deepEqual(await own, { status: 0, done: 0 });
    assert.deepEqual(await far, { status: 0, done: 1 });
    assert.deepEqual(await linked, { status: 0, done: 1 });
    assert.equal(fresh.nodeVersion(), 0);
    assert.deepEqual(fresh.contextIds(), [2000]);
    // the node of the hub it changed after a later change of that node: the order here is not the hub's, it is asked
    assert.deepEqual(fs.asked, [h]);
    fromHub(fs, answer(whole(h, 0, { contexts: [2004], parents: [['s', [id]]] })));
    assert.deepEqual(held.parentLinks(), [{ relation: 's', id }]);
  });

  it('a child added by id that the program does not hold: the node is asked for its static id', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const p = parent._server_id;
    const added = parent.addChildren('r', [888800]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 2]])));
    answered(fs, b.out);
    await added;
    assert.deepEqual(fs.asked, [p]);
    fromHub(fs, answer(whole(p, 1, { relations: [['r', [], [888800], ['its-id']]] })));
    assert.deepEqual(parent.relation('r').staticIds, ['its-id']);
  });

  it('a link the program did not know (the hub had it): a node out of the graph, a relation removed, are made on the other node all the same', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 2);
    const n = node._server_id;
    // the node does not know that parent and that child here (their links came to the hub meanwhile)
    const unknownParent = hubNode(fs, 4, { parents: [['x', [n]]], relations: [['r', [], [4000, n], ['', '']], ['s', [], [n], ['']]] });
    const unknownChild = hubNode(fs, 7, { parents: [['a', [4000]], ['b', [n]]] });
    const gone = node.removeFromGraph();
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(n, 0, 4, [[n, 4], [unknownParent._server_id, 6], [unknownChild._server_id, 9]])));
    answered(fs, b.out);
    await gone;
    assert.equal(node.nodeVersion(), 3);
    assert.equal(unknownParent.nodeVersion(), 5);
    assert.deepEqual(unknownParent.relation('r').children, [4000]);
    assert.deepEqual(unknownParent.relation('s').children, []);
    assert.deepEqual(unknownParent.parentLinks(), []);
    assert.equal(unknownChild.nodeVersion(), 8);
    assert.deepEqual(unknownChild.parentLinks(), [{ relation: 'a', id: 4000 }]);
    assert.deepEqual(fs.asked, []);
    // a relation removed whose children are not known here (it was not listed)
    const big = hubNode(fs, 1, { relations: [['big', [], 300]] });
    const child = hubNode(fs, 3, { parents: [['big', [big._server_id]], ['other', [big._server_id]]] });
    const removed = big.removeRelation('big');
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(big._server_id, 0, 300, [[big._server_id, 3], [child._server_id, 5]])));
    answered(fs, b2.out);
    assert.deepEqual(await removed, { status: 0, done: 300 });
    assert.deepEqual(child.parentLinks(), [{ relation: 'other', id: big._server_id }]);
    assert.equal(child.nodeVersion(), 4);
    assert.deepEqual(fs.asked, []);
    // a node with a relation that is not listed: whether the node that left was in it is with the hub
    const out = hubNode(fs, 0);
    const holder = hubNode(fs, 2, { relations: [['big', [], 300], ['r', [], [out._server_id], ['']]] });
    const left = graph.op(out._server_id, { kind: 'g' });
    assert.deepEqual(holder.relation('r').children, [out._server_id], 'not known here that it is its child');
    const b3 = batch(fs);
    fromHub(fs, answer(nodeAck(out._server_id, 0, 2, [[out._server_id, 2], [holder._server_id, 4]])));
    answered(fs, b3.out);
    await left;
    assert.deepEqual(holder.relation('r').children, []);
    assert.deepEqual(fs.asked, [holder._server_id]);
    assert.equal(holder.nodeVersion(), undefined);
  });

  it('a new session: the changes written before are answered there, the nodes come whole', async () => {
    const fs = fakeFs('S1');
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['r', [], [], []]] });
    const child = hubNode(fs, 1);
    const [p, c] = [parent._server_id, child._server_id];
    const added = parent.addChildren('r', [child]);
    const b = batch(fs);
    assert.equal(b.again, `K ${p} a,r,0,${c} `, 'the batch sent again in the next session carries it as it is');
    // the hub restarted: the batch is answered in the new session, where the session follows nothing yet
    fs.session = 'S2';
    fromHub(fs, answer(nodeAck(p, 0, 1)));
    answered(fs, b.out);
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.equal(parent.nodeVersion(), undefined);
    assert.deepEqual(parent.relation('r').children, [c]);
    assert.deepEqual(fs.asked, [], 'the new session loads its nodes again');
    fromHub(fs, answer(whole(p, 1, { relations: [['r', [], [c], ['']]] }), whole(c, 1, { parents: [['r', [p]]] })));
    assert.equal(parent.nodeVersion(), 1);
    assert.equal(child.nodeVersion(), 1);
    // refused there because the first run made it: said
    const twice = parent.addChildren('s', [child]);
    const b2 = batch(fs);
    fs.session = 'S3';
    fromHub(fs, answer(nodeAck(p, 1, 0)));
    answered(fs, b2.out);
    await rejects(twice, (e) => (assert.equal(e.status, 1), assert.equal(e.resent, true)));
  });

  it('a request the hub answers without an answer for a K: rejected, the nodes asked', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3);
    const added = parent.makeRelation('r');
    const b = batch(fs);
    answered(fs, b.out);
    await rejects(added, (e) => assert.equal(e.code, 'unanswered'));
    assert.deepEqual(fs.asked, [parent._server_id]);
    assert.equal(parent.nodeVersion(), undefined);
  });

  it('a batch the hub refused: its changes are rejected and the nodes asked; a new node is created again with its changes', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3);
    const p = parent._server_id;
    const child = new GraphNode({ id: 'again' });
    const inChild = child.addContexts([2000]);
    const added = parent.addChildren('r', [child]);
    const b = batch(fs);
    const tmp = child._server_id;
    assert.match(b.sent, new RegExp(`K ${tmp} i,\\d+ K ${tmp} c,2000 K ${p} a,r,0,${tmp} $`));
    // dropped: the new models forget their temporary id (HubConnection.dropBatch), then the commands are given back
    for (const model of b.out.registered) {
      delete FileSystem._tmp_objects[model._server_id];
      model._server_id = undefined;
    }
    hooks.dropped(b.out.nodeOps);
    await rejects(added, (e) => assert.equal(e.code, 'dropped'));
    assert.deepEqual(parent.relationNames(), [], 'taken back');
    assert.deepEqual(child.parentLinks(), []);
    assert.deepEqual(child.contextIds(), [2000], 'what was made on the new node stays');
    assert.deepEqual(fs.asked, [p]);
    assert.equal(internals.flying.length, 0);
    // linked again: created again, with its info and what was made on it
    fromHub(fs, answer(whole(p, 3)));
    const second = parent.addChildren('r', [child]);
    const b2 = batch(fs);
    const tmp2 = child._server_id;
    assert.notEqual(tmp2, tmp);
    assert.match(b2.sent, new RegExp(`K ${tmp2} i,\\d+ K ${tmp2} c,2000 K ${p} a,r,0,${tmp2} $`));
    const ids = created(fs, b2.out);
    const rc = child._server_id;
    assert.ok(ids.includes(rc));
    fromHub(fs, answer(nodeAck(rc, 0, 0, [[rc, 2]]), nodeAck(rc, 0, 0, [[rc, 3]]), nodeAck(p, 0, 1, [[p, 5], [rc, 4]])));
    answered(fs, b2.out);
    assert.deepEqual(await inChild, { status: 0, done: 0 });
    assert.deepEqual(await second, { status: 0, done: 1 });
    assert.equal(child.nodeVersion(), 3);
    assert.equal(parent.nodeVersion(), 4);
  });

  it('a hub that does not know the nodes: the change is refused, a new node goes as a model with its info', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    fs.nodes = false;
    const parent = new GraphNode({ id: 'p' });
    parent._server_id = newId();
    FileSystem._models.set(parent._server_id, parent);
    await rejects(parent.makeRelation('r'), (e) => assert.equal(e.code, 'unsupported'));
    // not known yet when the change is made (no answer of the hub yet): told when the request is written
    fs._hub_version = null;
    const made = parent.makeRelation('r');
    const child = new GraphNode({ id: 'c' });
    const inChild = child.addContexts([parent]);
    const list = new Lst();
    list._server_id = newId();
    list.push(child);
    fs._hub_version = [4, 6, 15];
    const b = batch(fs, { models: [list] });
    assert.ok(!/K /.test(b.sent), b.sent);
    assert.match(b.sent, new RegExp(`N ${child._server_id} GraphNode .*C ${child._server_id} info:${child.info._server_id} `));
    await rejects(made, (e) => assert.equal(e.code, 'unsupported'));
    await rejects(inChild, (e) => assert.equal(e.code, 'unsupported'));
    assert.deepEqual(parent.relationNames(), []);
    assert.deepEqual(child.contextIds(), []);
    assert.equal(graph.supported(fs), false);
  });
});

describe('reading the children and the static ids', () => {
  it('graph.children / loadChildren: M with its page, the nodes of the page loaded', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = hubNode(fs, 0, { relations: [['big', [], 100000]] });
    const id = node._server_id;
    const page = node.loadChildren('big room', { offset: 60000, limit: 2, staticIds: true });
    assert.ok(await until(() => fs.sent.length === 1));
    const m = /^M (\d+) (\d+) big%20room,60000,2,1 $/.exec(fs.sent[0]);
    assert.ok(m, fs.sent[0]);
    assert.equal(Number(m[2]), id);
    // the nodes of the page come before the operation, as a load
    const [a, b] = [newId(), newId()];
    fromHub(fs, answer(create(a, 'GraphNode'), whole(a, 0), create(b, 'GraphNode'), whole(b, 0), nodeChildren(Number(m[1]), 0, id, 100000, 60000, [a, b], ['sa', 'sb'])));
    const got = await page;
    assert.equal(got.total, 100000);
    assert.equal(got.offset, 60000);
    assert.deepEqual(got.ids, [a, b]);
    assert.deepEqual(got.staticIds, ['sa', 'sb']);
    assert.deepEqual(got.nodes, [FileSystem._models.get(a), FileSystem._models.get(b)]);
    assert.equal(FileSystem._callbacks[Number(m[1])], undefined);
    // ids only, every relation, by server id
    const ids = graph.children(id, undefined, { idsOnly: true });
    assert.ok(await until(() => fs.sent.length === 2));
    const m2 = /^M (\d+) (\d+) ,0,0,2 $/.exec(fs.sent[1]);
    assert.ok(m2, fs.sent[1]);
    fromHub(fs, answer(nodeChildren(Number(m2[1]), 0, id, 1, 0, [a])));
    assert.deepEqual(await ids, { total: 1, offset: 0, ids: [a] });
    // refused: not a node of the hub
    const bad = graph.children(424242);
    assert.ok(await until(() => fs.sent.length === 3));
    const cb = Number(/^M (\d+) /.exec(fs.sent[2])[1]);
    fromHub(fs, answer(nodeChildren(cb, 2, 424242, 0, 0, [])));
    await rejects(bad, (e) => assert.equal(e.status, 2));
    // a session that does not get the nodes: the hub answers the callback with an error
    const failed = graph.children(424242);
    assert.ok(await until(() => fs.sent.length === 4));
    fromHub(fs, answer(callback(Number(/^M (\d+) /.exec(fs.sent[3])[1]), 0, 1)));
    await rejects(failed, (e) => assert.equal(e.code, 'failed'));
  });

  it('the children of a node the hub does not know yet are read here', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const node = new GraphNode();
    const kids = [new GraphNode({ id: 'k1' }), new GraphNode({ id: 'k2' }), new GraphNode({ id: 'k3' })];
    node.addChildren('r', kids);
    const page = await node.loadChildren('r', { offset: 1, limit: 5, staticIds: true });
    assert.equal(page.total, 3);
    assert.deepEqual(page.nodes, [kids[1], kids[2]]);
    assert.deepEqual(page.staticIds, ['k2', 'k3']);
    assert.deepEqual(fs.sent, []);
  });

  it('graph.byStaticId: J, the nodes of each id in order', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const found = graph.byStaticId(['a,b', '', 'é', 'none']);
    assert.ok(await until(() => fs.sent.length === 1));
    const m = /^J (\d+) 1 a%2Cb,%C3%A9,none $/.exec(fs.sent[0]);
    assert.ok(m, fs.sent[0]);
    const [a, b, c] = [newId(), newId(), newId()];
    fromHub(
      fs,
      answer(...[a, b, c].flatMap((id) => [create(id, 'GraphNode'), whole(id, 0)]), nodeIds(Number(m[1]), 0, [[a, b], [c], []]))
    );
    const nodes = await found;
    assert.deepEqual(nodes, [[FileSystem._models.get(a), FileSystem._models.get(b)], [], [FileSystem._models.get(c)], []]);
    const ids = graph.byStaticId(['x'], false);
    assert.ok(await until(() => fs.sent.length === 2));
    const m2 = /^J (\d+) 0 x $/.exec(fs.sent[1]);
    fromHub(fs, answer(nodeIds(Number(m2[1]), 0, [[a]])));
    assert.deepEqual(await ids, [[a]]);
    assert.deepEqual(await graph.byStaticId([]), []);
    assert.deepEqual(await graph.byStaticId(['']), [[]]);
    await rejects(graph.byStaticId([5]), (e) => assert.equal(e.status, 4));
  });

  it('loadElement, loadParents', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const element = hubModel({ v: 1 });
    const [p1, p2] = [hubNode(fs, 0), hubNode(fs, 0)];
    const node = hubNode(fs, 0, {
      element: element._server_id,
      parents: [['r', [p1._server_id]], ['s', [p2._server_id, p1._server_id]]],
    });
    assert.equal(await node.loadElement(), element);
    assert.deepEqual(await node.loadParents(), [p1, p2]);
    assert.deepEqual(await node.loadParents('s'), [p2, p1]);
    assert.equal(await hubNode(fs, 0).loadElement(), undefined);
    const fresh = new GraphNode();
    const own = new Model({ v: 2 });
    fresh.setElement(own);
    assert.equal(await fresh.loadElement(), own);
    assert.equal(graph.native(fs), true);
    assert.equal(graph.node(node._server_id), node);
    assert.equal(graph.node(node), node);
  });
});

describe('the resync hash of a node (kind N)', () => {
  it('is the hash of its links, info its one child', () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const info = hubModel({ id: 'h' });
    const node = hubNode(fs, 0, {
      info: info._server_id,
      element: 5000,
      contexts: [2000],
      parents: [['p', [3000]]],
      relations: [['é', [2004], [4000, 4004], ['a', 'b']], ['big', [], 70000]],
    });
    // the record, as the page gives it
    const rec = [];
    const u32 = (v) => rec.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
    const u64 = (v) => (u32(v % 4294967296), u32(Math.floor(v / 4294967296)));
    const str = (s) => (u32(Buffer.from(s).length), rec.push(...Buffer.from(s)));
    rec.push(0x4e);
    u64(5000);
    u32(1), u64(2000);
    u32(1), str('p'), u64(3000);
    u32(2);
    str('é'), u32(1), u64(2004), u32(2), rec.push(1), u64(4000), u64(4004);
    str('big'), u32(0), u32(70000), rec.push(0);
    // then the id of its child
    u64(info._server_id);
    const expected = hashHex(murmur3_x86_128(Uint8Array.from(rec), rec.length));
    assert.equal(hashHex(ownHash(node)), expected);
    const walk = new BranchWalk(2);
    const i = walk.walk(node);
    assert.equal(hashHex(walk.ownOf(i)), expected);
    assert.deepEqual(walk.models.map((m) => m._server_id), [node._server_id, info._server_id, info.id._server_id]);
    // a link that moves changes it
    const before = hashHex(walk.hashOf(i));
    fromHub(fs, answer(nodeOp(node._server_id, 1, [8, 2000])));
    const w2 = new BranchWalk(2);
    assert.notEqual(hashHex(w2.hashOf(w2.walk(node))), before);
  });
});

// ---- changes at random against a model of the hub --------------------------------------------------------------------

/**
 * What a hub does with the commands K (SpinalHub 4.7.0, GraphNode::apply and cmd_node_op), for the nodes one session
 * follows (the program under test) and the changes of other programs: the versions (counted once a session other
 * than the one that changes a node follows it, and for ever from then on), the operations written to the long poll
 * of the session, the answers in step or not, the whole nodes. max: --graph-list-max. (No info here: the static ids
 * are empty.)
 */
class ModelHub {
  constructor(max) {
    this.max = max;
    this.nodes = new Map();
    /** node the session follows -> the version it was sent */
    this.known = new Map();
    this.needWhole = new Set();
    /** the operations written to the long poll of the session, in order */
    this.poll = [];
  }
  add(follow, version) {
    const id = newId();
    // counted: its changes have versions; watched: another program follows it
    this.nodes.set(id, { id, v: 0, counted: false, watched: false, element: 0, contexts: [], parents: [], rels: new Map() });
    if (follow) this.known.set(id, version);
    return id;
  }
  /** the whole node, written for the session */
  wholeOp(id) {
    const n = this.nodes.get(id);
    const parents = [];
    for (const p of n.parents) {
      const last = parents[parents.length - 1];
      if (last && last[0] === p.relation) last[1].push(p.id);
      else parents.push([p.relation, [p.id]]);
    }
    const relations = Array.from(n.rels.values(), (r) =>
      r.children.length <= this.max ? [r.name, r.contexts.slice(), r.children.slice(), r.children.map(() => '')] : [r.name, r.contexts.slice(), r.children.length]
    );
    this.known.set(id, n.v);
    this.needWhole.delete(id);
    return whole(id, n.v, { element: n.element, contexts: n.contexts.slice(), parents, relations });
  }
  /** makes a command; me: sent by the session (its answer: status, done, steps), otherwise by another program */
  run(home, cmd, me) {
    const n = this.nodes.get(home);
    const unknown = (id) => !this.nodes.has(id);
    /** not made: the session gets again, whole, the nodes the command names that it follows */
    const refuse = (status) => {
      const steps = [];
      if (me) {
        for (const id of [home, cmd.kind !== 'e' ? cmd.id : 0, ...(cmd.ids || [])]) {
          if (!id || !this.known.has(id) || steps.some((step) => step[0] === id)) continue;
          this.needWhole.add(id);
          steps.push([id, 0]);
        }
      }
      return { status, done: 0, steps };
    };
    if (!n || (cmd.ids && cmd.ids.some(unknown)) || (cmd.kind !== 'e' && cmd.id && unknown(cmd.id))) return refuse(2);
    const changes = new Map();
    const on = (id, change) => (changes.has(id) ? changes.get(id).push(change) : changes.set(id, [change]));
    /** nodes whose change is not kept as an operation (a relation listed again) */
    const notKept = new Set();
    /** nodes a relation of which is no longer listed: who made the change gets the node */
    const inexact = new Set();
    const unlink = (child, relation) => {
      const c = this.nodes.get(child);
      c.parents = c.parents.filter((p) => !(p.relation === relation && p.id === home));
      on(child, [6, relation, home]);
    };
    let done = 0;
    let rel = cmd.relation !== undefined ? n.rels.get(cmd.relation) : undefined;
    const make = () => {
      rel = { name: cmd.relation, contexts: [], children: [] };
      n.rels.set(cmd.relation, rel);
    };
    switch (cmd.kind) {
      case 'e':
        if (n.element !== cmd.id) {
          n.element = cmd.id;
          on(home, [11, cmd.id]);
        }
        break;
      case 'a': {
        if (new Set(cmd.ids).size !== cmd.ids.length || (rel && cmd.ids.some((c) => rel.children.includes(c)))) return refuse(1);
        if (!rel) make();
        const listedBefore = rel.children.length <= this.max;
        rel.children.push(...cmd.ids);
        const listed = rel.children.length <= this.max;
        if (listedBefore && !listed) inexact.add(home);
        on(home, [1, cmd.relation, rel.children.length, listed ? 3 : 0, cmd.ids.slice(), cmd.ids.map(() => '')]);
        if (cmd.id && !rel.contexts.includes(cmd.id)) {
          rel.contexts.push(cmd.id);
          on(home, [9, cmd.relation, cmd.id]);
        }
        for (const c of cmd.ids) {
          const child = this.nodes.get(c);
          child.parents.push({ relation: cmd.relation, id: home });
          on(c, [5, cmd.relation, home]);
          if (cmd.id && !child.contexts.includes(cmd.id)) {
            child.contexts.push(cmd.id);
            on(c, [7, cmd.id]);
          }
        }
        done = cmd.ids.length;
        break;
      }
      case 'x': {
        if (!rel) break;
        const before = rel.children.length;
        const removed = [];
        for (const c of cmd.ids) {
          const i = rel.children.indexOf(c);
          if (i < 0) continue;
          rel.children.splice(i, 1);
          removed.push(c);
          unlink(c, cmd.relation);
        }
        if (removed.length === 0) break;
        on(home, [2, cmd.relation, rel.children.length, removed]);
        done = removed.length;
        if (before > this.max && rel.children.length <= this.max) notKept.add(home);
        break;
      }
      case 'm':
        if (!rel) {
          make();
          on(home, [4, cmd.relation]);
        }
        if (cmd.id && !rel.contexts.includes(cmd.id)) {
          rel.contexts.push(cmd.id);
          on(home, [9, cmd.relation, cmd.id]);
        }
        break;
      case 'r':
        if (!rel) break;
        n.rels.delete(cmd.relation);
        on(home, [3, cmd.relation]);
        for (const c of rel.children) unlink(c, cmd.relation);
        done = rel.children.length;
        break;
      case 'c':
        for (const c of cmd.ids) {
          if (n.contexts.includes(c)) continue;
          n.contexts.push(c);
          on(home, [7, c]);
        }
        break;
      case 'd':
        for (const c of cmd.ids) {
          if (!n.contexts.includes(c)) continue;
          n.contexts.splice(n.contexts.indexOf(c), 1);
          on(home, [8, c]);
        }
        break;
      case 'C':
        if (!rel) {
          make();
          on(home, [4, cmd.relation]);
        }
        for (const c of cmd.ids) {
          if (rel.contexts.includes(c)) continue;
          rel.contexts.push(c);
          on(home, [9, cmd.relation, c]);
        }
        break;
      case 'D':
        if (!rel) break;
        for (const c of cmd.ids) {
          if (!rel.contexts.includes(c)) continue;
          rel.contexts.splice(rel.contexts.indexOf(c), 1);
          on(home, [10, cmd.relation, c]);
        }
        break;
      case 'g': {
        for (const p of n.parents) {
          const r = this.nodes.get(p.id).rels.get(p.relation);
          const before = r.children.length;
          r.children.splice(r.children.indexOf(home), 1);
          on(p.id, [2, p.relation, r.children.length, [home]]);
          if (before > this.max && r.children.length <= this.max) notKept.add(p.id);
          done++;
        }
        if (n.parents.length) on(home, [13]);
        n.parents = [];
        n.rels.forEach((r) => {
          for (const c of r.children) unlink(c, r.name);
          done += r.children.length;
        });
        if (n.rels.size) on(home, [14]);
        n.rels = new Map();
        break;
      }
      default:
        return refuse(4);
    }
    const steps = [];
    changes.forEach((list, id) => {
      const node = this.nodes.get(id);
      const before = node.v;
      const follows = this.known.has(id);
      // counted once someone else than who changes it follows it, and from then on
      if (node.counted || node.watched || (!me && follows)) {
        node.counted = true;
        node.v = before + 1;
      }
      if (!follows) return;
      const has = this.known.get(id) === before && !this.needWhole.has(id);
      if (me) {
        // in step: the session has the node of the hub once it made the same change; named when its version moved
        const inStep = has && !notKept.has(id) && !inexact.has(id);
        if (inStep) this.known.set(id, node.v);
        else this.needWhole.add(id);
        if (!inStep || node.v !== before) steps.push([id, inStep ? node.v + 1 : 0]);
      } else if (has && !notKept.has(id)) {
        this.known.set(id, node.v);
        this.poll.push(nodeOp(id, node.v, ...list));
      } else this.needWhole.add(id);
    });
    return { status: 0, done, steps };
  }
}

describe('changes made here and by other programs at random, against a model of the hub', () => {
  afterEach(() => {
    internals.setNodeWait(3000);
    drain();
  });

  const MAX = 5;
  const RELATIONS = ['r', 's', 't'];

  /** one run, on a clock of its own (the waits of the nodes are part of it: the same run gives the same result) */
  async function run(seed, steps, trace) {
    drain();
    // (a round of the binds an earlier test left waiting on the real clock: it runs first, the rounds of this run are
    // then on its clock)
    while (ModelProcessManager._timeout != null) await new Promise((resolve) => setTimeout(resolve, 2));
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    try {
      return await runOnClock(seed, steps, trace);
    } finally {
      internals.resetWatch();
      mock.timers.reset();
    }
  }

  async function runOnClock(seed, steps, trace) {
    const wait = async (ms) => {
      mock.timers.tick(ms);
      await null;
    };
    // GRAPH_FUZZ_NODE=<id>: with each line of what happened, what the program holds for that node
    const watched = Number(process.env.GRAPH_FUZZ_NODE || 0);
    const peek = () => {
      const node = watched && FileSystem._models.get(watched);
      if (!node || !node._gn) return '';
      const g = node._gn;
      const idOf = (ref) => ref._server_id || ref;
      const links = (rels) => rels.map((r) => `${r.name}:${(r.children || [r.count]).map(idOf).join(',')}`).join(' ');
      const waiting = [];
      g.pend.forEach((e) => waiting.push(`${e.op.cmd.kind}@${e.at === undefined ? '-' : e.at}:${e.changes.map((c) => c.kind).join('.')}`));
      return [
        `   [v${g.v}${g.owed ? ` owed ${g.owed}` : ''}${g.prov ? ' shown' : ''}${g.skip ? ` skip ${g.skip}` : ''}${g.doubt ? ' doubt' : ''} waiting ${waiting.join(' ')} answered ${g.acked}`,
        `of the hub ${g.wait ? g.wait.map((w) => w.version).join(',') : '-'}`,
        `parents ${node.parentLinks().map((l) => `${l.relation}:${idOf(l.id)}`).join(' ')}`,
        `relations ${links(node.relationNames().map((name) => node.relation(name)))}`,
        `confirmed ${g.base ? links(Array.from(g.base.rels.values())) : '='}]`,
      ].join(' ');
    };
    const note = trace ? (...args) => trace.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + peek()) : () => undefined;
    let x = seed >>> 0;
    const random = (n) => {
      x = (x + 0x6d2b79f5) >>> 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const pick = (list) => list[random(list.length)];
    const some = (list, n) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const v = pick(list);
        if (!out.includes(v)) out.push(v);
      }
      return out;
    };
    const fs = fakeFs();
    // (as the connection: a node asked again is not asked twice before it comes)
    const waited = new Set();
    fs._hub.listStale = (id) => (waited.has(id) ? false : (waited.add(id), fs.asked.push(id), true));
    fs._hub.listWhole = (id) => waited.delete(id);
    internals.setFs(fs);
    internals.setNodeWait(20);
    const hub = new ModelHub(MAX);
    /** the nodes of the hub, and the ones the program can name (it learns the id of a node it made with the answer) */
    const hubAll = [];
    const all = [];
    for (let i = 0; i < 9; i++) all.push(hub.add(i < 6, undefined));
    hubAll.push(...all);
    /** a command at random on that node, with the other nodes */
    const command = (home, from = all) => {
      const others = from.filter((id) => id !== home);
      switch (random(13)) {
        case 0: case 1: case 2: case 3:
          return { kind: 'a', relation: pick(RELATIONS), id: random(4) === 0 ? pick(others) : 0, ids: some(others, 1 + random(3)) };
        case 4: case 5:
          return { kind: 'x', relation: pick(RELATIONS), ids: some(others, 1 + random(2)) };
        case 6:
          return { kind: 'm', relation: pick(RELATIONS), id: random(3) === 0 ? pick(others) : 0 };
        case 7:
          return { kind: 'r', relation: pick(RELATIONS) };
        case 8: case 9:
          return { kind: random(3) ? 'c' : 'd', ids: some(others, 1 + random(2)) };
        case 10:
          return { kind: random(3) ? 'C' : 'D', relation: pick(RELATIONS), ids: some(others, 1 + random(2)) };
        case 11:
          return { kind: 'e', id: random(3) ? 9000 + 4 * random(3) : 0 };
        default:
          return { kind: 'g' };
      }
    };
    for (const id of all) hub.nodes.get(id).watched = random(3) === 0;
    for (let i = 0; i < 12; i++) hub.run(pick(all), command(pick(all)), false);
    // the program loads six of the nine nodes
    const held = all.slice(0, 6).map((id) => {
      fromHub(fs, answer(create(id, 'GraphNode'), hub.wholeOp(id)));
      return FileSystem._models.get(id);
    });
    const fresh = [];
    const counts = { made: 0, refused: 0, others: 0, requests: 0, asked: 0, created: 0 };
    // onChildren and onParents on every node held: what the events tell, from the node at the start, must end as the
    // node (each child and each parent told once, nothing told twice, nothing missed)
    const key = (ref) => (typeof ref === 'number' ? ref : ref._server_id && ref._server_id % 4 === 0 ? ref._server_id : ref);
    const mirrors = new Map();
    const stops = [];
    for (const node of held) {
      const kids = new Map();
      const fill = (name) => {
        const rel = node.relation(name);
        const ids = rel.listed ? new Map(rel.children.map((id) => [key(id), 1])) : null;
        kids.set(name, { ids, count: rel.count });
      };
      for (const name of node.relationNames()) fill(name);
      // [relation, parent, n]
      const ups = [];
      const up = (relation, id, n) => ups.push([relation, id, n]);
      for (const link of node.parentLinks()) up(link.relation, link.id, 1);
      mirrors.set(node, { kids, ups });
      stops.push(
        node.onChildren((e) => {
          note('  event', node._server_id, e.relation, e.added && e.added.map(key), e.removed && e.removed.map(key), e.count, e.local ? 'local' : 'hub', e.refused ? 'refused' : '', e.created ? 'created' : '', e.deleted ? 'deleted' : '');
          if (e.deleted) return kids.delete(e.relation);
          // (not known: read again; such an event comes after the others of its relation in the round)
          if (e.added === undefined) return node.relation(e.relation) ? fill(e.relation) : kids.delete(e.relation);
          let m = kids.get(e.relation);
          if (m === undefined) kids.set(e.relation, (m = { ids: new Map(), count: 0 }));
          m.count = e.count;
          if (m.ids === null) return undefined;
          for (const id of e.added) m.ids.set(key(id), (m.ids.get(key(id)) || 0) + 1);
          for (const id of e.removed) m.ids.set(key(id), (m.ids.get(key(id)) || 0) - 1);
          return undefined;
        }),
        node.onParents((e) => {
          for (const id of e.added) up(e.relation, id, 1);
          for (const id of e.removed) up(e.relation, id, -1);
        })
      );
    }
    /** a change made by the program: on a node it holds, on a new one, or by id on one it does not hold */
    const change = () => {
      const where = random(10);
      const home = where < 7 ? pick(held) : where < 8 && fresh.length ? pick(fresh) : pick(all);
      const cmd = command(typeof home === 'number' ? home : home._server_id);
      let c;
      if (cmd.kind === 'a') {
        const children = cmd.ids.slice();
        if (random(6) === 0) {
          const node = new GraphNode();
          fresh.push(node);
          children.push(node);
        }
        c = { kind: 'a', relation: cmd.relation, context: cmd.id, children };
      } else if (cmd.kind === 'x') c = { kind: 'x', relation: cmd.relation, children: cmd.ids.concat(fresh.length && random(4) === 0 ? [pick(fresh)] : []) };
      else if (cmd.kind === 'm') c = { kind: 'm', relation: cmd.relation, context: cmd.id };
      else if (cmd.kind === 'c' || cmd.kind === 'd' || cmd.kind === 'C' || cmd.kind === 'D') c = { kind: cmd.kind, relation: cmd.relation, contexts: cmd.ids };
      else if (cmd.kind === 'e') c = { kind: 'e', model: cmd.id };
      else c = { kind: cmd.kind, relation: cmd.relation };
      counts.made++;
      note('change', typeof home === 'number' ? home : home._server_id || 'new', { ...c, children: c.children && c.children.map((k) => (typeof k === 'number' ? k : k._server_id || 'new')) });
      graph.op(home, c).catch((e) => (note('  rejected', e.status, e.code, e.local ? 'local' : ''), counts.refused++));
      // (a new node nothing holds is never sent, nor what was made on it: it is put in the graph)
      if (typeof home !== 'number' && home._server_id == null) {
        const parent = pick(held);
        note('change', parent._server_id, 'holds the new node');
        graph.op(parent, { kind: 'a', relation: pick(RELATIONS), children: [home] }).catch(() => counts.refused++);
      }
    };
    /** the hub makes the commands of a request: its answer */
    const makeRequest = (b) => {
      const ops = [];
      const real = new Map();
      for (const model of b.out.registered) {
        // a node the session made: it has it, at version 0
        const id = hub.add(true, 0);
        real.set(model._server_id, id);
        hubAll.push(id);
        counts.created++;
        ops.push(tmpId(model._server_id, id));
      }
      const idOf = (id) => real.get(id) || id;
      for (const m of b.sent.matchAll(/K (\d+) (\S+) /g)) {
        const cmd = parseNodeCommand(m[2]);
        const home = idOf(Number(m[1]));
        if (cmd.id) cmd.id = idOf(cmd.id);
        if (cmd.ids) cmd.ids = cmd.ids.map(idOf);
        const res = hub.run(home, cmd, true);
        note('  hub makes', home, cmd, '->', res);
        ops.push(nodeAck(home, res.status, res.done, res.steps || []));
      }
      // the whole nodes the session needs: with this answer, or through the long poll later
      if (random(2)) for (const id of Array.from(hub.needWhole)) (note('  whole in the answer', id, hub.nodes.get(id).v), ops.push(hub.wholeOp(id)));
      counts.requests++;
      return ops;
    };
    let inflight = null;
    const send = () => {
      if (inflight) return;
      const b = batch(fs);
      if (b.sent || b.out.registered.length) inflight = { b, ops: null };
      if (inflight) note('send', b.sent);
    };
    const deliver = () => {
      note('answer delivered');
      for (const id of hubAll) if (!all.includes(id)) all.push(id);
      fromHub(fs, answer(...inflight.ops), true);
      answered(fs, inflight.b.out);
      inflight = null;
    };
    const asked = () => {
      for (const id of fs.asked.splice(0)) {
        counts.asked++;
        note('Z', id);
        if (hub.known.has(id)) hub.needWhole.add(id);
      }
      for (const id of Array.from(hub.needWhole)) (note('whole to the poll', id, hub.nodes.get(id).v), hub.poll.push(hub.wholeOp(id)));
    };
    for (let step = 0; step < steps; step++) {
      const r = random(100);
      if (r < 30) change();
      else if (r < 42) {
        const home = pick(hubAll);
        const cmd = command(home, hubAll);
        const res = hub.run(home, cmd, false);
        note('other', home, cmd, '->', res.status, 'poll', hub.poll.length);
        counts.others++;
      } else if (r < 55) send();
      else if (r < 68) {
        if (inflight && !inflight.ops) (note('request made'), (inflight.ops = makeRequest(inflight.b)));
      } else if (r < 80) {
        if (inflight && inflight.ops) deliver();
      } else if (r < 93) {
        if (hub.poll.length) {
          const n = 1 + random(3);
          note('poll delivered', Math.min(n, hub.poll.length));
          fromHub(fs, answer(...hub.poll.splice(0, n)));
        }
      } else if (r < 96) asked();
      else if (r < 98) {
        // another program starts following a node, or stops
        const node = hub.nodes.get(pick(hubAll));
        node.watched = !node.watched;
        note('other', node.id, node.watched ? 'followed' : 'no longer followed');
      } else await wait(25);
    }
    // everything on its way arrives
    for (let round = 0; ; round++) {
      assert.ok(round < 500, `seed ${seed}: never at rest`);
      send();
      if (inflight) {
        inflight.ops = inflight.ops || makeRequest(inflight.b);
        deliver();
      }
      note('round', round, '(the end)');
      asked();
      while (hub.poll.length) (note('poll delivered', 1, '(the end)'), fromHub(fs, answer(hub.poll.shift())));
      const busy = () => internals.queue.length || internals.flying.length || hub.poll.length || hub.needWhole.size || fs.asked.length || internals.watch.size;
      if (busy()) {
        await wait(10);
        continue;
      }
      await wait(50);
      if (!busy()) break;
    }
    // the program has the nodes of the hub
    const shown = (node) => ({
      version: node.nodeVersion(),
      element: node.elementId(),
      contexts: node.contextIds(),
      parents: node.parentLinks(),
      relations: node.relationNames().map((name) => node.relation(name)),
    });
    for (const node of held.concat(fresh)) {
      if (node._server_id == null || node._server_id % 4) continue; // never linked: the hub does not know it
      const n = hub.nodes.get(node._server_id);
      const expected = {
        version: n.v,
        element: n.element,
        contexts: n.contexts,
        parents: n.parents,
        relations: Array.from(n.rels.values(), (r) =>
          r.children.length <= MAX
            ? { name: r.name, count: r.children.length, contexts: r.contexts, listed: true, children: r.children, staticIds: r.children.map(() => '') }
            : { name: r.name, count: r.children.length, contexts: r.contexts, listed: false }
        ),
      };
      assert.deepEqual(shown(node), expected, `seed ${seed}, ${steps} steps, node ${node._server_id} (${JSON.stringify(counts)})`);
    }
    for (const [node, { kids, ups }] of mirrors) {
      const where = `seed ${seed}, ${steps} steps, events of node ${node._server_id}`;
      assert.deepEqual(Array.from(kids.keys()).sort(), node.relationNames().sort(), `${where}: the relations`);
      for (const [name, m] of kids) {
        const rel = node.relation(name);
        assert.equal(m.count, rel.count, `${where}: the count of ${name}`);
        if (m.ids === null) continue;
        const told = [];
        let sum = 0;
        // (a new node is told as itself until the hub gives it its id)
        const byKey = new Map();
        m.ids.forEach((n, id) => byKey.set(key(id), (byKey.get(key(id)) || 0) + n));
        byKey.forEach((n, id) => {
          sum += n;
          if (n !== 0) told.push(n === 1 ? id : `${id} x${n}`);
        });
        assert.equal(sum, rel.count, `${where}: the children told in ${name} (${told.join(' ')})`);
        if (rel.listed) assert.deepEqual(told.sort(), rel.children.map(key).sort(), `${where}: the children of ${name}`);
      }
      const told = [];
      const byLink = new Map();
      for (const [relation, id, n] of ups) {
        const link = `${relation} ${key(id)}`;
        byLink.set(link, (byLink.get(link) || 0) + n);
      }
      byLink.forEach((n, link) => n !== 0 && told.push(n === 1 ? link : `${link} x${n}`));
      assert.deepEqual(told.sort(), node.parentLinks().map((l) => `${l.relation} ${key(l.id)}`).sort(), `${where}: the parents`);
    }
    for (const stop of stops) stop();
    return counts;
  }

  // GRAPH_FUZZ="seed steps": one run, with what happened when it fails; GRAPH_FUZZ="from to steps": those seeds
  if (process.env.GRAPH_FUZZ) {
    it('one run', { timeout: 3600000 }, async () => {
      const [seed, to, steps] = process.env.GRAPH_FUZZ.split(' ').map(Number);
      if (steps !== undefined) {
        const failed = [];
        for (let i = seed; i <= to; i++) {
          try {
            await run(i, steps);
          } catch (error) {
            failed.push(i);
            drain();
          }
        }
        assert.deepEqual(failed, []);
        return;
      }
      const trace = [];
      try {
        await run(seed, to, trace);
        if (process.env.GRAPH_FUZZ_NODE) console.log(trace.join("\n"));
      } catch (error) {
        console.log(trace.join('\n'));
        throw error;
      }
    });
  }

  it('the program ends with the nodes of the hub, at their versions (500 runs of 600 steps)', async (t) => {
    const total = { made: 0, refused: 0, others: 0, requests: 0, asked: 0, created: 0 };
    for (let seed = 1; seed <= 500; seed++) {
      const counts = await run(seed, 600);
      for (const key of Object.keys(total)) total[key] += counts[key];
    }
    // (the changes were real ones: most are made, some refused, the nodes asked again now and then)
    t.diagnostic(JSON.stringify(total));
    assert.ok(total.made > 50000 && total.refused < total.made / 2 && total.created > 1000 && total.asked > 1000, JSON.stringify(total));
  });
});

// ---- a fake hub: what the connection asks, what it does with the answers ---------------------------------------------

/** answers the requests of a connector as a hub naming `features` would: handler(text, req) gives the operations */
class FakeHub {
  constructor(features, version = '4.7.0') {
    this.powerBy = `SpinalHub v${version} (${features})`;
    this.requests = [];
    this.polls = [];
    this.waiting = [];
    this.pending = [];
    this.handler = () => [];
    this.session = 'fake-1';
  }
  async start() {
    this.server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const head = { PowerBy: this.powerBy, 'Content-Type': 'application/x-spinal-answer' };
        if (req.method === 'GET') {
          this.polls.push({ url: req.url, headers: req.headers });
          if (req.headers['x-spinal-session'] !== this.session) {
            res.writeHead(400, { PowerBy: this.powerBy, 'X-Spinal-Error': 'unknown_session' });
            return res.end('unknown session');
          }
          const send = (data) => {
            res.writeHead(200, head);
            res.end(Buffer.from(data));
          };
          if (this.pending.length) return send(this.pending.shift());
          this.waiting.push(send);
          return;
        }
        const body = Buffer.concat(chunks);
        const textForm = requestText(body, req.headers['content-type']);
        this.requests.push({ text: textForm, headers: req.headers, url: req.url });
        const opening = /^U \S+ \S+ S (\d+) /.exec(textForm);
        if (!opening && !textForm.startsWith(`s ${this.session} `)) {
          res.writeHead(400, { PowerBy: this.powerBy, 'X-Spinal-Error': 'unknown_session' });
          return res.end('unknown session');
        }
        const ops = opening ? [(o) => o.u8(13).uv(Number(opening[1])).str(this.session)] : [];
        ops.push(...(this.handler(textForm, req) || []));
        res.writeHead(200, head);
        res.end(Buffer.from(answer(...ops)));
      });
    });
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
  }
  /** an answer of the long poll */
  push(...ops) {
    const data = answer(...ops);
    const send = this.waiting.shift();
    if (send) send(data);
    else this.pending.push(data);
  }
  /** the commands the connector sent since the session was opened, as text */
  commands() {
    return this.requests.map((r) => r.text.replace(/^s \S+ /, '').replace(/E $/, '')).join('');
  }
  async close() {
    for (const send of this.waiting.splice(0)) send(answer());
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

describe('the connection and a hub that names graph-node, or not', { timeout: 60000 }, () => {
  let hub;
  let conn;
  const realExit = process.exit;

  afterEach(async () => {
    if (conn) conn.close();
    conn = null;
    if (hub) await hub.close();
    hub = null;
    process.exit = realExit;
    FileSystem._objects_to_send.clear();
    internals.setFs(undefined);
  });

  async function connect(features, version) {
    hub = new FakeHub(features, version);
    await hub.start();
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.port}/`);
    assert.ok(await until(() => hub.polls.length > 0, 10000), 'the long poll started');
  }
  const idle = () => until(() => FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data && internals.queue.length === 0 && internals.flying.length === 0, 10000);

  it('asks for the nodes on its requests and its long poll; a change goes as a K and its answer confirms it', async () => {
    await connect('list-delta graph-node graph-native');
    assert.equal(graph.supported(conn), true);
    assert.equal(graph.native(), true);
    const parent = 500000;
    const child = new GraphNode({ id: 'made-here' });
    // the hub: ids for the new models, an answer per K; the parent is not followed by the session
    hub.handler = (textForm) => {
      const ops = [];
      const ids = new Map();
      let next = 600000;
      for (const m of textForm.matchAll(/N (\d+) /g)) ids.set(m[1], (next += 4));
      ids.forEach((id, tmp) => ops.push(tmpId(Number(tmp), id)));
      for (const m of textForm.matchAll(/K (\d+) (\S+) /g)) {
        const node = ids.get(m[1]) || Number(m[1]);
        ops.push(m[2].startsWith('a') ? nodeAck(node, 0, 1, [[ids.get(m[2].split(',')[3]), 3]]) : nodeAck(node, 0, 0, [[node, 2]]));
      }
      return ops;
    };
    const added = graph.op(parent, { kind: 'a', relation: 'r', children: [child] });
    assert.deepEqual(await added, { status: 0, done: 1 });
    assert.ok(await idle());
    const posts = hub.requests.filter((r) => /K /.test(r.text));
    assert.equal(posts.length, 1, 'one request');
    assert.equal(posts[0].headers['x-spinal-lists'], 'delta,nodes');
    assert.equal(posts[0].headers['content-type'], 'application/x-spinal-commands');
    assert.equal(hub.polls[hub.polls.length - 1].headers['x-spinal-lists'], 'delta,nodes');
    const tmp = /N (\d+) GraphNode/.exec(posts[0].text)[1];
    assert.match(posts[0].text, new RegExp(`K ${tmp} i,\\d+ K ${parent} a,r,0,${tmp} E $`));
    assert.equal(child.nodeVersion(), 2);
    assert.deepEqual(child.parentLinks(), [{ relation: 'r', id: parent }]);
    assert.equal(child.info.id.get(), 'made-here');

    // through the long poll: a change of another program on the child, then one that cannot be applied -> Z
    hub.push(nodeOp(child._server_id, 3, [7, 700000]));
    assert.ok(await until(() => child.contextIds().length === 1));
    assert.equal(child.nodeVersion(), 3);
    hub.handler = (textForm) => {
      const z = /Z (\d+) /.exec(textForm);
      if (z) hub.push(whole(Number(z[1]), 9, { info: child.info._server_id, contexts: [700000, 700004], parents: [['r', [parent]]] }));
      return [];
    };
    hub.push(nodeOp(child._server_id, 9, [7, 700004]));
    assert.ok(await until(() => child.nodeVersion() === 9), 'asked again and received whole');
    assert.match(hub.commands(), new RegExp(`Z ${child._server_id} `));
    assert.deepEqual(child.contextIds(), [700000, 700004]);
    assert.equal(conn._hub.listsAskedAgain, 1);

    // a refusal: the promise rejects, the node the hub sends is taken
    hub.handler = (textForm) => {
      const k = /K (\d+) /.exec(textForm);
      if (!k) return [];
      hub.push(whole(Number(k[1]), 9, { info: child.info._server_id, contexts: [700000, 700004], parents: [['r', [parent]]] }));
      return [nodeAck(Number(k[1]), 1, 0)];
    };
    await rejects(child.addChildren('s', [parent]), (e) => assert.equal(e.status, 1));
    assert.ok(await until(() => child.nodeVersion() === 9));
    assert.deepEqual(child.relationNames(), []);

    // M and J leave as commands of the session, in binary
    hub.handler = (textForm) => {
      const m = /M (\d+) (\d+) (\S+) /.exec(textForm);
      const j = /J (\d+) (\d+) (\S+) /.exec(textForm);
      return [
        ...(m ? [nodeChildren(Number(m[1]), 0, Number(m[2]), 5, 0, [child._server_id])] : []),
        ...(j ? [nodeIds(Number(j[1]), 0, [[child._server_id]])] : []),
      ];
    };
    const page = await graph.children(parent, 'r', { limit: 10 });
    assert.deepEqual(page, { total: 5, offset: 0, ids: [child._server_id], nodes: [child] });
    assert.deepEqual(await graph.byStaticId(['made-here']), [[child]]);
    assert.match(hub.commands(), new RegExp(`M \\d+ ${parent} r,0,10,0 `));
    assert.match(hub.commands(), /J \d+ 1 made-here /);
  });

  it('the first session is opened alone: a load made at once leaves with the next request, which asks for the nodes', async () => {
    hub = new FakeHub('list-delta graph-node graph-native');
    await hub.start();
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.port}/`);
    // (the load of a node by its id in the same task as the connection: the features of the hub are not known yet)
    conn.send('l 1 500000 ', true);
    assert.ok(await until(() => hub.requests.length >= 2, 10000), 'two requests');
    assert.match(hub.requests[0].text, /^U 168 pw S \d+ E $/, 'the opening, alone');
    assert.equal(hub.requests[0].headers['x-spinal-lists'], undefined);
    assert.match(hub.requests[1].text, /^s fake-1 l 1 500000 E $/);
    assert.equal(hub.requests[1].headers['x-spinal-lists'], 'delta,nodes');
    assert.equal(hub.requests.length, 2);
  });

  it('a program without the graph entry point opens its session with its first loads, as before', async () => {
    const saved = FileSystem._graph;
    FileSystem._graph = undefined;
    try {
      hub = new FakeHub('list-delta graph-node graph-native');
      await hub.start();
      process.exit = () => undefined;
      conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.port}/`);
      conn.send('l 1 500000 ', true);
      assert.ok(await until(() => hub.requests.length >= 1, 10000));
      assert.match(hub.requests[0].text, /^U 168 pw S \d+ l 1 500000 E $/);
    } finally {
      FileSystem._graph = saved;
    }
  });

  it('nodes alone when the changes of the lists are off', async () => {
    const before = FileSystem.list_delta;
    FileSystem.list_delta = false;
    try {
      await connect('list-delta graph-node');
      conn.send('l 1 4 ', true);
      assert.ok(await until(() => hub.requests.length >= 2));
      assert.equal(hub.requests[hub.requests.length - 1].headers['x-spinal-lists'], 'nodes');
      assert.equal(hub.polls[hub.polls.length - 1].headers['x-spinal-lists'], 'nodes');
      assert.equal(graph.native(), false, 'the hub does not name graph-native');
    } finally {
      FileSystem.list_delta = before;
    }
  });

  it('a hub that does not name graph-node is asked nothing, and gets no K', async () => {
    await connect('list-delta', '4.6.15');
    assert.equal(graph.supported(conn), false);
    const node = new GraphNode({ id: 'x' });
    await rejects(node.addChildren('r', [new GraphNode()]), (e) => assert.equal(e.code, 'unsupported'));
    await rejects(graph.children(4), (e) => assert.equal(e.code, 'unsupported'));
    await rejects(graph.byStaticId(['x']), (e) => assert.equal(e.code, 'unsupported'));
    conn.send('l 1 4 ', true);
    assert.ok(await until(() => hub.requests.length >= 2));
    for (const r of hub.requests.slice(1)) assert.equal(r.headers['x-spinal-lists'], 'delta');
    assert.equal(hub.polls[hub.polls.length - 1].headers['x-spinal-lists'], 'delta');
    assert.ok(!/ K | M | J /.test(` ${hub.commands()}`));
  });

  it('answers that are not binary: the nodes are not asked', async () => {
    const before = FileSystem.answer_format;
    FileSystem.answer_format = 'json';
    try {
      hub = new FakeHub('list-delta graph-node');
      await hub.start();
      process.exit = () => undefined;
      conn = spinalCore.connect(`http://168:pw@127.0.0.1:${hub.port}/`);
      assert.ok(await until(() => hub.requests.length >= 1, 10000));
      assert.equal(conn._hub_graph_nodes(), false);
      for (const r of hub.requests) assert.equal(r.headers['x-spinal-lists'], undefined);
    } finally {
      FileSystem.answer_format = before;
    }
  });

  it('a program that did not load the graph entry point asks for nothing', async () => {
    const saved = FileSystem._graph;
    FileSystem._graph = undefined;
    try {
      await connect('list-delta graph-node graph-native');
      assert.equal(conn._hub_graph_nodes(), false);
      conn.send('l 1 4 ', true);
      assert.ok(await until(() => hub.requests.length >= 2));
      assert.equal(hub.requests[hub.requests.length - 1].headers['x-spinal-lists'], 'delta');
      assert.equal(hub.polls[hub.polls.length - 1].headers['x-spinal-lists'], 'delta');
    } finally {
      FileSystem._graph = saved;
    }
  });
});

describe('the entry points', () => {
  const node = process.execPath;
  const root = path.join(__dirname, '..');
  const run = (code) => execFileSync(node, ['-e', code], { cwd: root, encoding: 'utf8' }).trim();

  it('the main entry point does not load the graph code', () => {
    const out = run(`
      const core = require('.');
      const loaded = Object.keys(require.cache).filter((file) => /[\\\\/]graph[\\\\/]|graph\\.js$/.test(file));
      console.log(JSON.stringify({ loaded, graph: core.FileSystem._graph === undefined, exported: 'GraphNode' in core, def: 'GraphNode' in core.ModelProcessManager._def }));
    `);
    assert.deepEqual(JSON.parse(out), { loaded: [], graph: true, exported: false, def: false });
  });

  it("require('spinal-core-connectorjs/graph') gives GraphNode, its base HubNode and graph, on the same connector", () => {
    const out = run(`
      const g = require('./graph');
      const core = require('.');
      const again = require('./dist/graph');
      console.log(JSON.stringify({
        keys: Object.keys(g).sort(),
        same: g.GraphNode === again.GraphNode,
        hooks: typeof core.FileSystem._graph,
        def: core.ModelProcessManager._def.GraphNode === g.GraphNode,
        model: new g.GraphNode() instanceof core.Model,
      }));
    `);
    assert.deepEqual(JSON.parse(out), { keys: ['GraphError', 'GraphNode', 'HubNode', 'graph'], same: true, hooks: 'object', def: true, model: true });
    const pkg = require('../package.json');
    assert.equal(pkg.exports, undefined, 'no exports map: other packages read dist/ directly');
  });

  it('a subclass is created as its own type, a GraphNode for the hub', () => {
    class SpinalNodeTest extends GraphNode {}
    spinalCore.register_models(SpinalNodeTest, 'SpinalNodeTest');
    const fs = fakeFs();
    internals.setFs(fs);
    const n = new SpinalNodeTest({ id: 's' });
    const plain = new GraphNode();
    const b = batch(fs, { models: [n, plain], format: 'text' });
    assert.match(b.sent, new RegExp(`N ${n._server_id} GraphNode `));
    assert.match(b.sent, new RegExp(`T ${n._server_id} SpinalNodeTest `));
    assert.match(b.sent, new RegExp(`N ${plain._server_id} GraphNode `));
    assert.ok(!new RegExp(`T ${plain._server_id} `).test(b.sent), 'a plain GraphNode has no other type to tell');
    // the hub sends one of that type: created as the class of the program
    const got = hubNode(fs, 0, {}, 'SpinalNodeTest');
    assert.ok(got instanceof SpinalNodeTest);
  });
});

describe('onChildren and onParents: the children (the parents) a node gained or lost', () => {
  afterEach(() => {
    internals.setNodeWait(3000);
    drain();
  });
  /** the events a node gives, kept; a round of the binds is waited for before they are read */
  const follow = (node, relation, parents = false) => {
    const events = [];
    const callback = (event) => events.push(event);
    const stop = parents ? (relation ? node.onParents(relation, callback) : node.onParents(callback)) : relation ? node.onChildren(relation, callback) : node.onChildren(callback);
    return { events, stop };
  };
  /** an event without its node, the fields it has */
  const plain = (event) => {
    const out = { ...event };
    delete out.node;
    return out;
  };
  const round = () => sleep(20);

  it('a change made here: told once, in the round of the binds, not again when the hub confirms it', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 2, { relations: [['r', [], [4000], ['a']]] });
    const child = hubNode(fs, 0, { info: hubModel({ id: 'kid' })._server_id });
    const [p, c] = [parent._server_id, child._server_id];
    const { events } = follow(parent);
    let binds = 0;
    parent.bind(() => binds++, false);
    const added = parent.addChildren('r', [child]);
    assert.deepEqual(events, [], 'in the round of the binds, not in the call');
    await round();
    assert.equal(binds, 1);
    assert.equal(events.length, 1);
    assert.equal(events[0].node, parent);
    assert.deepEqual(plain(events[0]), { relation: 'r', added: [c], removed: [], addedStaticIds: ['kid'], removedStaticIds: [], count: 2, listed: true, local: true });
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 4], [c, 2]])));
    answered(fs, b.out);
    await added;
    await round();
    assert.equal(parent.nodeVersion(), 3);
    assert.equal(events.length, 1, 'confirmed: not told again');
    // removed, and moved to another relation in one round: an event per relation
    parent.removeChildren('r', [4000]);
    parent.addChildren('s', [4000]);
    await round();
    assert.deepEqual(events.slice(1).map(plain), [
      { relation: 'r', added: [], removed: [4000], addedStaticIds: [], removedStaticIds: ['a'], count: 1, listed: true, local: true },
      { relation: 's', added: [4000], removed: [], addedStaticIds: [''], removedStaticIds: [], count: 1, listed: true, local: true, created: true },
    ]);
    const b2 = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 5]]), nodeAck(p, 0, 1, [[p, 6]])));
    answered(fs, b2.out);
    await round();
    assert.equal(events.length, 3, 'confirmed: not told again');
  });

  it('a change made here on a node nobody else follows (version 0, answered without the node): told once', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 0);
    const child = hubNode(fs, 0);
    const { events } = follow(parent);
    parent.addChildren('r', [child]);
    await round();
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(parent._server_id, 0, 1)));
    answered(fs, b.out);
    await round();
    assert.deepEqual(events.map(plain), [{ relation: 'r', added: [child._server_id], removed: [], addedStaticIds: [''], removedStaticIds: [], count: 1, listed: true, local: true, created: true }]);
    // the node the hub sends again later is the same: nothing
    fromHub(fs, answer(whole(parent._server_id, 0, { relations: [['r', [], [child._server_id], ['']]] })));
    await round();
    assert.equal(events.length, 1);
  });

  it('a change of another program (the hub sends it): local false, with the static ids', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['r', [], [4000], ['a']]] });
    const p = parent._server_id;
    const { events } = follow(parent);
    fromHub(fs, answer(nodeOp(p, 4, [1, 'r', 3, 3, [4004, 4008], ['b', 'c']])));
    await round();
    fromHub(fs, answer(nodeOp(p, 5, [2, 'r', 2, [4000]]), nodeOp(p, 6, [4, 'n'])));
    await round();
    fromHub(fs, answer(nodeOp(p, 7, [3, 'n'])));
    await round();
    assert.deepEqual(events.map(plain), [
      { relation: 'r', added: [4004, 4008], removed: [], addedStaticIds: ['b', 'c'], removedStaticIds: [], count: 3, listed: true, local: false },
      { relation: 'r', added: [], removed: [4000], addedStaticIds: [], removedStaticIds: ['a'], count: 2, listed: true, local: false },
      { relation: 'n', added: [], removed: [], addedStaticIds: [], removedStaticIds: [], count: 0, listed: true, local: false, created: true },
      { relation: 'n', added: [], removed: [], addedStaticIds: [], removedStaticIds: [], count: 0, listed: true, local: false, deleted: true },
    ]);
    // a whole node that differs (the hub sent it again): what changed, by the lists
    fromHub(fs, answer(whole(p, 9, { relations: [['r', [], [4008, 4012], ['c', 'd']]] })));
    await round();
    assert.deepEqual(plain(events[4]), { relation: 'r', added: [4012], removed: [4004], addedStaticIds: ['d'], removedStaticIds: ['b'], count: 2, listed: true, local: false });
  });

  it('a change the hub refuses: the reverse is told (refused), the node it sends again tells nothing more', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['r', [], [4000], ['a']], ['big', [], 300]] });
    const child = hubNode(fs, 1);
    const [p, c] = [parent._server_id, child._server_id];
    const { events } = follow(parent);
    const kid = follow(child, undefined, true);
    const added = parent.addChildren('r', [child]);
    const counted = parent.addChildren('big', [child]);
    await round();
    assert.deepEqual(events.map((e) => [e.relation, e.added, e.removed, e.count, e.local, e.refused]), [
      ['r', [c], [], 2, true, undefined],
      ['big', [c], [], 301, true, undefined],
    ]);
    assert.deepEqual(kid.events.map(plain), [{ relation: 'r', added: [p], removed: [], local: true }, { relation: 'big', added: [p], removed: [], local: true }]);
    const b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 1, 0, [[p, 0], [c, 0]]), nodeAck(p, 1, 0, [[p, 0], [c, 0]])), true);
    answered(fs, b.out);
    await rejects(added);
    await rejects(counted);
    await round();
    assert.deepEqual(events.slice(2).map(plain), [
      { relation: 'r', added: [], removed: [c], addedStaticIds: [], removedStaticIds: [''], count: 1, listed: true, local: true, refused: true },
      { relation: 'big', added: [], removed: [c], addedStaticIds: [], removedStaticIds: [''], count: 300, listed: false, local: true, refused: true },
    ]);
    assert.deepEqual(kid.events.slice(2).map((e) => [e.relation, e.removed, e.refused]), [['r', [p], true], ['big', [p], true]]);
    fromHub(fs, answer(whole(p, 3, { relations: [['r', [], [4000], ['a']], ['big', [], 300]] }), whole(c, 1)));
    await round();
    assert.equal(events.length, 4, 'the node the hub sends again is the one shown');
    assert.equal(kid.events.length, 4);
  });

  it('a relation that is not listed: the ids the hub sends with its change, the count; a removal made here is told once the hub said how many', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['big', [], 70000]] });
    const child = hubNode(fs, 0, { info: hubModel({ id: 'kid' })._server_id });
    const [p, c] = [parent._server_id, child._server_id];
    const { events } = follow(parent);
    // another program
    fromHub(fs, answer(nodeOp(p, 4, [1, 'big', 70001, 0, [4000]])));
    await round();
    fromHub(fs, answer(nodeOp(p, 5, [2, 'big', 70000, [4000]])));
    await round();
    assert.deepEqual(events.map(plain), [
      { relation: 'big', added: [4000], removed: [], addedStaticIds: [''], removedStaticIds: [], count: 70001, listed: false, local: false },
      { relation: 'big', added: [], removed: [4000], addedStaticIds: [], removedStaticIds: [''], count: 70000, listed: false, local: false },
    ]);
    // made here: told at once, not again when confirmed
    const added = parent.addChildren('big', [child]);
    await round();
    assert.deepEqual(plain(events[2]), { relation: 'big', added: [c], removed: [], addedStaticIds: ['kid'], removedStaticIds: [], count: 70001, listed: false, local: true });
    let b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 7], [c, 2]])));
    answered(fs, b.out);
    await added;
    await round();
    assert.equal(events.length, 3);
    assert.equal(parent.nodeVersion(), 6);
    // removed here: the count moves when the hub said how many it removed
    const removed = parent.removeChildren('big', [child]);
    await round();
    assert.equal(events.length, 3, 'not before the answer');
    b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 1, [[p, 8], [c, 3]])));
    answered(fs, b.out);
    await removed;
    await round();
    assert.deepEqual(plain(events[3]), { relation: 'big', added: [], removed: [c], addedStaticIds: [], removedStaticIds: ['kid'], count: 70000, listed: false, local: true });
    // a removal of which the hub found none: nothing
    const none = parent.removeChildren('big', [4444]);
    b = batch(fs);
    fromHub(fs, answer(nodeAck(p, 0, 0)));
    answered(fs, b.out);
    await none;
    await round();
    assert.equal(events.length, 4);
    // the hub sends the node whole (a change of more than 4,096 children, a log forgotten): the count, no ids
    fromHub(fs, answer(whole(p, 20, { relations: [['big', [], 75000]] })));
    await round();
    assert.deepEqual(plain(events[4]), { relation: 'big', added: undefined, removed: undefined, count: 75000, listed: false, local: false });
    // listed again by a whole node: what was removed is not known, the count is
    fromHub(fs, answer(whole(p, 21, { relations: [['big', [], [4000, 4004], ['a', 'b']]] })));
    await round();
    assert.deepEqual(plain(events[5]), { relation: 'big', added: undefined, removed: undefined, count: 2, listed: true, local: false });
    // a relation that is listed no more by a change of another program: the ids it carried
    const many = Array.from({ length: 300 }, (_, i) => 8000 + 4 * i);
    fromHub(fs, answer(nodeOp(p, 22, [1, 'big', 302, 0, many])));
    await round();
    assert.deepEqual([events[6].added.length, events[6].removed, events[6].count, events[6].listed], [300, [], 302, false]);
    assert.equal(events.length, 7);
  });

  it('a relation filter, the function that stops; relations made and removed, a node out of the graph', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const p = newId();
    const child = hubNode(fs, 1, { parents: [['r', [p]]] });
    fromHub(fs, answer(create(p, 'GraphNode'), whole(p, 3, { relations: [['r', [], [4000, child._server_id], ['a', '']], ['s', [], [4004], ['b']]] })));
    const parent = FileSystem._models.get(p);
    const onlyS = follow(parent, 's');
    const all = follow(parent);
    fromHub(fs, answer(nodeOp(p, 4, [1, 'r', 3, 1, [4008]]), nodeOp(p, 5, [1, 's', 2, 1, [4012]])));
    await round();
    assert.deepEqual(onlyS.events.map((e) => [e.relation, e.added]), [['s', [4012]]]);
    assert.deepEqual(all.events.map((e) => [e.relation, e.added]), [['r', [4008]], ['s', [4012]]]);
    all.stop();
    all.stop();
    assert.ok(parent._gn.kw !== null, 'one still follows');
    parent.makeRelation('t');
    parent.removeRelation('s');
    await round();
    assert.equal(all.events.length, 2, 'stopped');
    assert.deepEqual(onlyS.events.slice(1).map(plain), [
      { relation: 's', added: [], removed: [4004, 4012], addedStaticIds: [], removedStaticIds: ['b', ''], count: 0, listed: true, local: true, deleted: true },
    ]);
    onlyS.stop();
    assert.equal(parent._gn.kw, null, 'nothing follows the node any more');
    assert.ok(!parent._processes.some((process) => process.constructor.name === 'BindProcess'), 'unbound');
    // a node out of the graph: its relations removed, its parents lose it
    const own = follow(child);
    const up = follow(child, undefined, true);
    const kids = follow(parent, 'r');
    child.addChildren('k', [4100]);
    await round();
    child.removeFromGraph();
    await round();
    assert.deepEqual(own.events.map((e) => [e.relation, e.added, e.removed, e.deleted, e.created]), [
      ['k', [4100], [], undefined, true],
      ['k', [], [4100], true, undefined],
    ]);
    assert.deepEqual(up.events.map(plain), [{ relation: 'r', added: [], removed: [p], local: true }]);
    assert.deepEqual(kids.events.map((e) => [e.relation, e.removed, e.local]), [['r', [child._server_id], true]]);
  });

  it('a callback that throws: the others are called, the error is thrown afterwards', async () => {
    const fs = fakeFs();
    internals.setFs(fs);
    const parent = hubNode(fs, 3, { relations: [['r', [], [], []]] });
    const stopThrowing = parent.onChildren(() => {
      throw new Error('callback');
    });
    const { events } = follow(parent);
    fromHub(fs, answer(nodeOp(parent._server_id, 4, [1, 'r', 1, 1, [4000]])));
    // (the error is thrown by a timer of its own, after the round: caught here)
    const realSetTimeout = global.setTimeout;
    const thrown = [];
    global.setTimeout = (fn, ms, ...args) => {
      if (ms === 0) {
        try {
          fn();
        } catch (error) {
          thrown.push(error);
        }
        return realSetTimeout(() => undefined, 0);
      }
      return realSetTimeout(fn, ms, ...args);
    };
    try {
      await new Promise((resolve) => realSetTimeout(resolve, 20));
    } finally {
      global.setTimeout = realSetTimeout;
    }
    stopThrowing();
    assert.equal(events.length, 1, 'the other callback ran');
    assert.equal(thrown.length, 1);
    assert.match(String(thrown[0]), /callback/);
    assert.throws(() => parent.onChildren('r'), TypeError);
  });
});
