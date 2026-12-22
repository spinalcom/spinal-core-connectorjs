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

// Graph search (SpinalHub docs/feature-graph-search.md): FileSystem.find_nodes and load_ptrs. The decoders and the
// command without a hub; then against a real hub with graph search, a graph shaped as spinal-model-graph writes it,
// searched by a program started afterwards (nothing in memory), compared with the walk of the library:
//
//   SPINALHUB_BIN=/path/to/spinalhub (with graph-search) [SPINALHUB_OLD_BIN=/path/to/spinalhub_4.5.0] npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, GraphSearchError } = require('..');
const { applyBinary, applyJson } = require('../dist/FileSystem/HubAnswer');
const { CommandWriter } = require('../dist/FileSystem/HubCommands');
const { Hub, skip, sleep, freePort } = require('./realHub');
const { twin, toModels, walk, all } = require('./graphTwin');

const uv = (v) => {
  const out = [];
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    out.push(v ? b | 0x80 : b);
  } while (v);
  return out;
};
const utf8 = (s) => [...Buffer.from(s)];

describe('graph search: answers and command', () => {
  it('decodes the found operation in binary and JSON', () => {
    const calls = [];
    const target = { found: (...a) => calls.push(a) };
    // cb 7, status 0, truncated + name + type, 1234 walked, ids 8 and 2^40, then the texts
    const bytes = [21, ...uv(7), 0, 1 | (6 << 1), ...uv(1234), ...uv(2), ...uv(8), ...uv(2 ** 40)];
    for (const t of ['Salle é', 'room', 'B', 'room']) bytes.push(...uv(utf8(t).length), ...utf8(t));
    bytes.push(21, ...uv(9), 3, 0, ...uv(0), ...uv(0));
    applyBinary(new Uint8Array([1, ...bytes]), target);
    assert.deepEqual(calls, [
      [7, 0, true, 1234, [8, 2 ** 40], [{ name: 'Salle é', type: 'room' }, { name: 'B', type: 'room' }]],
      [9, 3, false, 0, [], null],
    ]);
    calls.length = 0;
    applyJson({ v: 1, f: [[7, 0, 1, 1234, [8, 12], [{ name: 'Salle é' }, { name: 'B' }]], [9, 2, 0, 0, []]] }, target);
    assert.deepEqual(calls, [
      [7, 0, true, 1234, [8, 12], [{ name: 'Salle é' }, { name: 'B' }]],
      [9, 2, false, 0, [], null],
    ]);
    assert.throws(() => applyJson({ v: 1, f: [[7, 0, 0, 1, [-1]]] }, target), /JSON answer: f/);
    assert.throws(() => applyJson({ v: 1, f: [[7, 0, 0, 1, [1], [{ name: 2 }]]] }, target), /JSON answer: f/);
  });

  it('decodes the found_data operation (node query) in binary, JSON and JavaScript', () => {
    const calls = [];
    const target = { found: (...a) => calls.push(a) };
    const items = JSON.stringify([{ dynamicId: 8, info: { name: 'Salle é' } }, { dynamicId: 12 }]);
    // cb 7, status 0, truncated + items, 30 walked, 5 matched, ids 8 and 12, the items, no message
    const bytes = [22, ...uv(7), 0, 1 | 16, ...uv(30), ...uv(5), ...uv(2), ...uv(8), ...uv(12)];
    bytes.push(...uv(utf8(items).length), ...utf8(items), 0);
    // cb 9, status 4, no items, a message
    bytes.push(22, ...uv(9), 4, 0, ...uv(3), ...uv(1), ...uv(0), ...uv(utf8('a category without a name').length),
      ...utf8('a category without a name'));
    applyBinary(new Uint8Array([1, ...bytes]), target);
    assert.deepEqual(calls, [
      [7, 0, true, 30, [8, 12], null, { matched: 5, message: '', data: JSON.parse(items) }],
      [9, 4, false, 3, [], null, { matched: 1, message: 'a category without a name' }],
    ]);
    calls.length = 0;
    applyJson({ v: 1, f: [[7, 0, 0, 30, [8], null, { matched: 1, data: [{ dynamicId: 8 }], message: '' }],
      [9, 1, 0, 0, [], null, { matched: 0, message: 'Unsupported filter field: x' }]] }, target);
    assert.deepEqual(calls, [
      [7, 0, false, 30, [8], null, { matched: 1, data: [{ dynamicId: 8 }], message: '' }],
      [9, 1, false, 0, [], null, { matched: 0, message: 'Unsupported filter field: x' }],
    ]);
    assert.throws(() => applyJson({ v: 1, f: [[7, 0, 0, 1, [1], null, { matched: 1 }]] }, target), /JSON answer: f/);
    assert.throws(() => applyJson({ v: 1, f: [[7, 0, 0, 1, [1], null]] }, target), /JSON answer: f/);
    // graph-search-links: with count, the total before the filter (flag 32, after matched)
    calls.length = 0;
    const one = JSON.stringify([{ dynamicId: 8 }]);
    applyBinary(new Uint8Array([1, 22, ...uv(5), 0, 16 | 32, ...uv(9), ...uv(3), ...uv(300), ...uv(1), ...uv(8),
      ...uv(one.length), ...utf8(one), 0]), target);
    applyJson({ v: 1, f: [[6, 0, 0, 9, [8], null, { matched: 3, total: 300, data: [{ dynamicId: 8 }], message: '' }]] }, target);
    assert.deepEqual(calls, [
      [5, 0, false, 9, [8], null, { matched: 3, total: 300, message: '', data: [{ dynamicId: 8 }] }],
      [6, 0, false, 9, [8], null, { matched: 3, total: 300, message: '', data: [{ dynamicId: 8 }] }],
    ]);
    assert.throws(() => applyJson({ v: 1, f: [[7, 0, 0, 1, [1], null, { matched: 1, total: -1, message: '' }]] }, target), /JSON answer: f/);
    let got;
    FileSystem._find_callbacks.set(78, (a) => (got = a));
    FileSystem._found(78, 0, false, 3, [4], null, { matched: 1, data: [{ dynamicId: 4 }], message: '' });
    assert.deepEqual(got.extra, { matched: 1, data: [{ dynamicId: 4 }], message: '' });
  });

  it('writes F in binary (28) and JSON as the hub reads them', () => {
    const query = { types: ['geographicRoom'], name: { contains: 'é' } };
    const word = encodeURIComponent(JSON.stringify(query));
    const bin = new CommandWriter('binary').body('S1', `F 5 1024 ${word} E `);
    const q = utf8(JSON.stringify(query));
    assert.deepEqual([...bin], [1, 1, 2, ...utf8('S1'), 28, 5, ...uv(1024), ...uv(q.length), ...q, 4]);
    const json = JSON.parse(new CommandWriter('json').body('S1', `F 5 1024 ${word} E `));
    assert.deepEqual(json, [1, ['s', 'S1'], ['F', 5, 1024, word], ['E']]);
  });

  it('gives the answer to the search waiting for it (also from a JavaScript answer)', () => {
    let got;
    FileSystem._find_callbacks.set(77, (a) => (got = a));
    FileSystem._found(76, 0, false, 1, [4], null); // nobody waits: ignored
    FileSystem._found(77, 0, true, 3, [4, 8], [{ id: 'x' }, { id: 'y' }]);
    assert.deepEqual(got, { status: 0, truncated: true, visited: 3, ids: [4, 8], meta: [{ id: 'x' }, { id: 'y' }] });
    assert.equal(FileSystem._find_callbacks.has(77), false);
  });

  // a FileSystem of a hub with graph search, whose commands are kept instead of sent
  const searcher = () => {
    const conn = Object.create(FileSystem.prototype);
    conn._hub_version = [4, 6, 6];
    conn._hub_features = ['graph-search'];
    conn.sent = [];
    conn.send = (cmd) => conn.sent.push(cmd);
    return conn;
  };
  const withoutChannel = async (f) => {
    const sendChan = FileSystem._send_chan;
    FileSystem._send_chan = () => {};
    try {
      await f();
    } finally {
      FileSystem._send_chan = sendChan;
    }
  };
  const cbOf = (cmd) => Number(/^F (\d+) /.exec(cmd)[1]);

  it('node query: refused without graph-search-data; items, matched and the reasons of the hub', () =>
    withoutChannel(async () => {
      const old = searcher();
      await assert.rejects(old.find_nodes(8, { data: true }), (e) => e.code === 'unsupported' && /graph-search-data/.test(e.message));
      assert.equal(old.sent.length, 0);
      const conn = searcher();
      conn._hub_features = ['graph-search', 'graph-search-data'];
      const found = conn.find_nodes(8, { data: { info: 'name' }, filter: { 'info.name': { exists: true } }, offset: 1 });
      await sleep(5);
      assert.deepEqual(JSON.parse(decodeURIComponent(/^F \d+ 8 (\S+) /.exec(conn.sent[0])[1])),
        { data: { info: 'name' }, filter: { 'info.name': { exists: true } }, offset: 1 });
      FileSystem._found(cbOf(conn.sent[0]), 0, false, 4, [12], null, { matched: 2, data: [{ dynamicId: 12, info: { name: 'B' } }], message: '' });
      assert.deepEqual(await found, { ids: [12], truncated: false, visited: 4, matched: 2, items: [{ dynamicId: 12, info: { name: 'B' } }] });
      const bad = conn.find_nodes(8, { filter: { x: 1 } });
      await sleep(5);
      FileSystem._found(cbOf(conn.sent[1]), 1, false, 0, [], null, { matched: 0, message: 'Unsupported filter field: x' });
      await assert.rejects(bad, (e) => e.code === 'bad-query' && /: Unsupported filter field: x$/.test(e.message));
      const failed = conn.find_nodes(8, { data: { attributes: 'true' } });
      await sleep(5);
      FileSystem._found(cbOf(conn.sent[2]), 4, false, 3, [], null, { matched: 1, message: 'a category without a name' });
      await assert.rejects(failed, (e) => e.code === 'failed' && /a category without a name$/.test(e.message));
    }));

  it('node query links: refused without graph-search-links; the fields sent; total', () =>
    withoutChannel(async () => {
      const data = searcher();
      data._hub_features = ['graph-search', 'graph-search-data'];
      for (const q of [{ perParent: true, maxDepth: 1 }, { parents: true }, { relationTypes: ['Ref'] }, { data: { relation: true } }]) {
        await assert.rejects(data.find_nodes(8, q), (e) => e.code === 'unsupported' && /graph-search-links/.test(e.message), JSON.stringify(q));
      }
      await assert.rejects(searcher().find_nodes(8, { minDepth: 1 }), (e) => e.code === 'unsupported' && /graph-search-data/.test(e.message));
      assert.equal(data.sent.length, 0);
      const conn = searcher();
      conn._hub_features = ['graph-search', 'graph-search-data', 'graph-search-links'];
      const q = { minDepth: 3, maxDepth: 3, perParent: true, relationTypes: ['LstPtr'], count: true, data: { info: 'name', parent: true, relation: true } };
      const found = conn.find_nodes(8, q);
      await sleep(5);
      assert.deepEqual(JSON.parse(decodeURIComponent(/^F \d+ 8 (\S+) /.exec(conn.sent[0])[1])), q);
      const items = [{ dynamicId: 12, parentDynamicId: 20, info: { name: 'X' }, relationType: 'LstPtr', relationName: 'groupHasBIMObject' },
        { dynamicId: 12, parentDynamicId: 24, info: { name: 'X' }, relationType: 'LstPtr', relationName: 'groupHasBIMObject' }];
      FileSystem._found(cbOf(conn.sent[0]), 0, false, 9, [12, 12], null, { matched: 2, total: 5, data: items, message: '' });
      assert.deepEqual(await found, { ids: [12, 12], truncated: false, visited: 9, matched: 2, total: 5, items });
    }));

  it('rejects with code timeout when the hub does not answer in time, and forgets the search', () =>
    withoutChannel(async () => {
      const conn = searcher();
      const started = Date.now();
      await assert.rejects(conn.find_nodes(8, { types: ['room'] }, { timeout: 80 }), (e) => {
        assert.ok(e instanceof GraphSearchError);
        assert.equal(e.code, 'timeout');
        assert.match(e.message, /80 ms/);
        return true;
      });
      assert.ok(Date.now() - started >= 70);
      const cb = cbOf(conn.sent[0]);
      assert.equal(FileSystem._find_callbacks.has(cb), false);
      FileSystem._found(cb, 0, false, 1, [8], null); // the answer coming later: ignored
      // FileSystem.find_timeout is the default
      const before = FileSystem.find_timeout;
      FileSystem.find_timeout = 30;
      try {
        await assert.rejects(conn.find_nodes(8), { name: 'GraphSearchError', code: 'timeout' });
      } finally {
        FileSystem.find_timeout = before;
      }
    }));

  it('resolves with an answer before the timeout, which no longer fires', () =>
    withoutChannel(async () => {
      const conn = searcher();
      const found = conn.find_nodes(8, {}, { timeout: 100 });
      await sleep(10);
      FileSystem._found(cbOf(conn.sent[0]), 0, false, 2, [8, 12], null);
      assert.deepEqual(await found, { ids: [8, 12], truncated: false, visited: 2 });
      await sleep(150); // a timer left would reject a settled promise: nothing to see, but no callback either
      assert.equal(FileSystem._find_callbacks.size, 0);
      // 0: no timeout
      const forever = conn.find_nodes(8, {}, { timeout: 0 });
      await sleep(30);
      FileSystem._found(cbOf(conn.sent[1]), 2, false, 0, [], null);
      await assert.rejects(forever, { code: 'unknown' });
    }));
});

const realExit = process.exit;

function runReader(hub, user, password, mode, args, env = {}) {
  return new Promise((resolve, reject) =>
    execFile(process.execPath, [path.join(__dirname, 'graphSearchReader.js'), hub.port, user, password, mode, JSON.stringify(args)],
      { timeout: 90000, env: { ...process.env, ...env } },
      (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(JSON.parse(stdout.trim().split('\n').pop())))));
}

function get(hub, target) {
  return new Promise((resolve, reject) =>
    http.get({ host: '127.0.0.1', port: hub.port, path: target, agent: false }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(data));
    }).on('error', reject));
}

describe('graph search, with a real hub', { skip, timeout: 300000 }, () => {
  let dir, hub, conn, g;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-graph-search-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    g = twin();
    const root = toModels(g.graph);
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/twin', () => resolve(), reject));
    // every model has its server id once the batch is answered
    const nodes = all(g.graph);
    const startedAt = Date.now();
    while (nodes.some((n) => !(n.model._server_id % 4 === 0 && n.model._server_id > 0)) && Date.now() - startedAt < 60000) {
      await sleep(50);
    }
    while (conn._data_to_send.length || FileSystem._objects_to_send.size || FileSystem._sending_data) await sleep(50);
  });

  // on a hub without graph search (SPINALHUB_BIN an older hub: the run that checks the connector against it) these
  // tests are skipped, they failed there
  const needs = (t, feature = 'graph-search') => {
    if (conn._hub_has(feature)) return true;
    t.skip(`the hub does not name ${feature}`);
    return false;
  };

  after(async () => {
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  // [root, query]
  const queries = () => [
    [g.graph, {}],
    [g.spatial, { context: g.spatial, types: 'geographicRoom' }],
    [g.spatial, { context: g.spatial.id, types: ['geographicRoom', 'geographicFloor'], with: ['id', 'name', 'type'] }],
    [g.graph, { types: 'BIMObject', info: { bimFileId: 'file-1' } }],
    [g.network, { context: g.network, types: 'BmsEndpoint', name: { contains: 'température', caseInsensitive: true }, with: ['name'] }],
    [g.graph, { context: g.network, types: 'BmsEndpoint' }], // the graph's relation to its contexts is in no context
    [g.spatial, { name: { contains: 'Œil-de-bœuf' } }],
    [g.graph, { relations: ['hasContext', 'hasGeographicBuilding'] }],
    [g.network, { info: { dbid: 2, active: false } }],
    [g.graph, { id: g.rooms[5].id, with: ['name'] }],
    [g.graph, { maxDepth: 2 }],
    [g.graph, { limit: 7 }],
    [g.spatial, { context: g.spatial, limit: 1 }],
    [g.spatial, { context: g.spatial, types: 'BIMObject' }],
    // a node query (graph-search-data): same ids, the items decoded in each answer format
    [g.spatial, { context: g.spatial, types: 'geographicRoom', data: true }],
  ];
  const wire = (q) => {
    const out = { ...q };
    if (q.context && typeof q.context === 'object') out.context = q.context.model._server_id;
    return out;
  };

  it('finds what the walk of the library finds, in the same order, from the connection that has the graph', async (t) => {
    if (!needs(t)) return;
    for (const [root, q] of queries()) {
      const want = walk(root, q);
      // the root and the context as models of the connector
      const asModel = { ...q };
      if (q.context && typeof q.context === 'object') asModel.context = q.context.model;
      const res = await conn.find_nodes(root.model, asModel);
      assert.deepEqual(res.ids, want.nodes.map((n) => n.model._server_id), JSON.stringify(wire(q)));
      assert.equal(res.truncated, want.truncated, JSON.stringify(wire(q)));
      if (q.with) {
        assert.deepEqual(res.meta, want.nodes.map((n) => Object.fromEntries(q.with.map((k) => [k, n[k]]))));
      } else assert.equal(res.meta, undefined);
      assert.ok(res.visited >= res.ids.length);
    }
  });

  for (const [request, answer] of [['binary', 'binary'], ['json', 'json'], ['text', 'javascript']]) {
    it(`a program starting with nothing in memory finds and loads the nodes (${request} requests, ${answer} answers)`, async (t) => {
      if (!needs(t)) return;
      const qs = queries();
      const out = await runReader(hub, 168, hub.password, 'find',
        { queries: qs.map(([root, q]) => [root.model._server_id, wire(q)]), load: 3 },
        { SPINAL_REQUEST_FORMAT: request, SPINAL_ANSWER_FORMAT: answer });
      qs.forEach(([root, q], i) => {
        const want = walk(root, q);
        assert.ok(out.results[i].ok, `${JSON.stringify(wire(q))}: ${JSON.stringify(out.results[i])}`);
        assert.deepEqual(out.results[i].ok.ids, want.nodes.map((n) => n.model._server_id), JSON.stringify(wire(q)));
      });
      // load_ptrs: the BIM objects of a file, in the order found, none in memory before; a missing id undefined
      const bims = walk(qs[3][0], qs[3][1]).nodes;
      assert.ok(bims.length > 10);
      assert.equal(out.inMemoryBefore, 0);
      assert.deepEqual(out.names, bims.map((n) => n.name).concat([null]));
      assert.deepEqual(out.again, [true, true], 'loaded models given again without a request');
    });
  }

  it('node query: the item of each node found, filtered and paged by the hub', async (t) => {
    if (!needs(t, 'graph-search-data')) return;
    const rooms = walk(g.spatial, { context: g.spatial, types: 'geographicRoom' }).nodes;
    const q = { context: g.spatial.model, types: 'geographicRoom', data: { info: 'name,type', parent: true }, offset: 2, limit: 5, count: true };
    const res = await conn.find_nodes(g.spatial.model, q);
    const page = rooms.slice(2, 7);
    assert.deepEqual(res.ids, page.map((n) => n.model._server_id));
    assert.equal(res.matched, rooms.length);
    assert.equal(res.truncated, false);
    assert.deepEqual(res.items.map((i) => i.info), page.map((n) => ({ name: n.name, type: n.type })));
    res.items.forEach((item, i) => {
      assert.equal(item.dynamicId, res.ids[i]);
      assert.ok(item.parentDynamicId > 0);
    });
    const name = rooms[3].name;
    const f = await conn.find_nodes(g.spatial.model, { context: g.spatial.model, types: 'geographicRoom', filter: { 'info.name': name } });
    assert.deepEqual(f.ids, rooms.filter((n) => n.name === name).map((n) => n.model._server_id));
    assert.equal(f.items, undefined);
    await assert.rejects(conn.find_nodes(g.spatial.model, { filter: { x: 1 } }), (e) => e.code === 'bad-query' && /Unsupported filter field: x$/.test(e.message));
  });

  it('node query links: an item once per group with perParent, its relation, total (graph-search-links)', async (t) => {
    if (!needs(t, 'graph-search-links')) return;
    // a group context: X in the three groups of two categories, Y in G1 by two relations (one not in the context)
    const G = new (require('./graphTwin').Node)('Groupes', 'BIMObjectGroupContext');
    G.contexts.push(G.id);
    const NodeOf = require('./graphTwin').Node;
    const c1 = G.add(new NodeOf('C1', 'groupingCategory'), 'hasCategory', 'Ref', G);
    const c2 = G.add(new NodeOf('C2', 'groupingCategory'), 'hasCategory', 'Ref', G);
    const g1 = c1.add(new NodeOf('G1', 'BIMObjectGroup'), 'hasGroup', 'Ref', G);
    const g2 = c1.add(new NodeOf('G2', 'BIMObjectGroup'), 'hasGroup', 'Ref', G);
    const g3 = c2.add(new NodeOf('G3', 'BIMObjectGroup'), 'hasGroup', 'Ref', G);
    const [x, y, z] = ['X', 'Y', 'Z'].map((n) => new NodeOf(n, 'BIMObject'));
    g1.add(x, 'groupHasBIMObject', 'LstPtr', G);
    g1.add(y, 'groupHasBIMObject', 'LstPtr', G);
    g2.add(x, 'groupHasBIMObject', 'LstPtr', G);
    g2.add(z, 'groupHasBIMObject', 'LstPtr', G);
    g3.add(x, 'groupHasBIMObject', 'PtrLst', G);
    g1.add(y, 'alsoHas', 'Ref');
    const root = toModels(G);
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/groups', () => resolve(), reject));
    const startedAt = Date.now();
    while (all(G).some((n) => !(n.model._server_id > 0)) && Date.now() - startedAt < 60000) await sleep(50);
    while (conn._data_to_send.length || FileSystem._objects_to_send.size || FileSystem._sending_data) await sleep(50);
    const id = (n) => n.model._server_id;
    const q = { context: G.model, minDepth: 3, maxDepth: 3, data: { info: 'name', parent: true } };
    const once = await conn.find_nodes(G.model, q);
    assert.deepEqual(once.ids, [x, y, z].map(id));
    const every = await conn.find_nodes(G.model, { ...q, perParent: true, count: true, data: { ...q.data, relation: true } });
    assert.deepEqual(every.items.map((i) => [i.dynamicId, i.parentDynamicId, i.relationType]),
      [[id(x), id(g1), 'LstPtr'], [id(y), id(g1), 'LstPtr'], [id(x), id(g2), 'LstPtr'], [id(z), id(g2), 'LstPtr'], [id(x), id(g3), 'PtrLst']]);
    assert.equal(every.matched, 5);
    assert.equal(every.total, 5);
    const page = await conn.find_nodes(G.model, { ...q, perParent: true, offset: 2, limit: 2, filter: { 'info.name': { ne: 'Q' } } });
    assert.deepEqual(page.ids, [id(x), id(z)]);
    assert.equal(page.truncated, true);
    const children = await conn.find_nodes(g1.model, { minDepth: 1, maxDepth: 1, perParent: true, relationTypes: ['Ref'], data: { info: 'name', relation: true } });
    assert.deepEqual(children.items, [{ dynamicId: id(y), info: { name: 'Y' }, relationType: 'Ref', relationName: 'alsoHas' }]);
  });

  it('refuses a root the session never loaded, for a user who is not an admin', async (t) => {
    if (!needs(t)) return;
    // since SpinalHub 4.3 an account is made with an admin's id and password
    await get(hub, `/get_new_account?e=graph@test&p=graph_pw&cp=graph_pw&a=168&ap=${encodeURIComponent(hub.password)}`);
    const id = (await get(hub, '/get_user_id?u=graph@test&p=graph_pw')).split(' ')[0];
    const building = g.spatial.rels.get('PtrLst').get('hasGeographicBuilding').children[0];
    const out = await runReader(hub, id, 'graph_pw', 'rights', {
      root: building.model._server_id,
      context: g.spatial.model._server_id,
      contextGuid: g.spatial.id,
    });
    assert.equal(out.before.code, 'refused', JSON.stringify(out.before));
    assert.equal(out.before.name, 'GraphSearchError');
    assert.deepEqual(out.after.ok.ids, walk(building, { types: 'geographicRoom' }).nodes.map((n) => n.model._server_id));
    assert.equal(out.contextById.code, 'refused', 'a context never loaded, by its server id');
    assert.deepEqual(out.contextByGuid.ok.ids, out.after.ok.ids);
    assert.equal(out.badQuery.code, 'bad-query');
    assert.equal(out.unknownRoot.code, 'unknown');
  });

  it('rejects with code unsupported on a hub without graph search', { skip: !process.env.SPINALHUB_OLD_BIN && 'set SPINALHUB_OLD_BIN' }, async () => {
    const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-old-'));
    const old = new Hub(oldDir, await freePort(), await freePort());
    try {
      await startWith(old, process.env.SPINALHUB_OLD_BIN);
      const out = await runReader(old, 168, old.password, 'old', { root: 4 });
      assert.equal(out.find.code, 'unsupported', JSON.stringify(out));
      assert.match(out.find.message, /graph-search/);
    } finally {
      await old.stop();
      fs.rmSync(oldDir, { recursive: true, force: true });
    }
  });

  it('exports GraphSearchError', () => {
    const e = new GraphSearchError('refused', 'x');
    assert.ok(e instanceof Error);
    assert.equal(e.code, 'refused');
  });
});

/** starts hub with another binary than SPINALHUB_BIN (the options of realHub) */
async function startWith(hub, binary) {
  const { spawn } = require('child_process');
  const net = require('net');
  fs.mkdirSync(path.join(hub.dir, 'memory'), { recursive: true });
  fs.mkdirSync(path.join(hub.dir, 'html'), { recursive: true });
  hub.proc = spawn(binary, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '-p', String(hub.port),
    '-q', String(hub.binaryPort), '-t', '2', '-x', hub.password, '-d', '*/2 * * * * *'], { cwd: hub.dir, stdio: 'ignore' });
  const startedAt = Date.now();
  for (;;) {
    const up = await new Promise((resolve) => {
      const s = net.connect(hub.port, '127.0.0.1');
      s.once('connect', () => (s.destroy(), resolve(true)));
      s.once('error', () => resolve(false));
    });
    if (up) return;
    if (hub.proc.exitCode !== null) throw new Error('the old hub exited at start');
    if (Date.now() - startedAt > 20000) throw new Error('the old hub did not start');
    await sleep(50);
  }
}
