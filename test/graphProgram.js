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

// A program of its own (its own FileSystem) for graphNodeHub.test.js: holds nodes of a real hub (GraphNode) and
// changes their links as the test asks, one JSON command per line on its input, one JSON answer per line on its
// output. A node is named by its static id (the text of info.id). (An answer has the id of its command: a server id
// is given as sid.)
//
//   node graphProgram.js <port> <password> [options as JSON]
//
// options: request_format (FileSystem.request_format), graph false (the graph entry point is not loaded: a program
// of before), atOnce (a server id: the node is loaded in the same task as the connection)

const readline = require('readline');
const { spinalCore, FileSystem, Model } = require('..');

const [port, password, optionsText] = process.argv.slice(2);
const options = JSON.parse(optionsText || '{}');
if (options.request_format) FileSystem.request_format = options.request_format;
const { GraphNode, graph } = options.graph === false ? {} : require('../graph');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// what the hub sent for the nodes: whole nodes, operations (applied or not), answers to the commands
const stats = { wholes: 0, ops: 0, acks: 0, inStep: 0, notInStep: 0, refused: 0 };
// (the test of an operation that never came) the next operations of the hub to lose
let lose = 0;
if (graph) {
  const hooks = graph._internals.hooks;
  const { node, nodeOp, acks } = hooks;
  hooks.node = (...args) => {
    stats.wholes++;
    return node.apply(hooks, args);
  };
  hooks.nodeOp = (...args) => {
    if (lose > 0) {
      lose--;
      return undefined;
    }
    stats.ops++;
    return nodeOp.apply(hooks, args);
  };
  hooks.acks = (fs, list) => {
    for (const [, status, , nodes] of list) {
      stats.acks++;
      if (status !== 0) stats.refused++;
      for (let i = 1; i < nodes.length; i += 2) nodes[i] === 0 ? stats.notInStep++ : stats.inStep++;
    }
    return acks.call(hooks, fs, list);
  };
}
// the requests sent and the bytes both ways
const traffic = { posts: 0, sent: 0, received: 0 };

let conn;
/** the nodes the program holds, by static id */
const nodes = new Map();
const idle = async () => {
  await sleep(120);
  const internals = graph ? graph._internals : { queue: [], flying: [] };
  while (
    Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length || FileSystem._objects_to_send.size ||
    FileSystem._sending_data || internals.queue.length || internals.flying.length
  ) {
    await sleep(40);
  }
};
const staticId = (node) => (node.info && node.info.id ? String(node.info.id.get()) : undefined);
const keep = (list) => {
  for (const node of list) {
    const id = node && staticId(node);
    if (id !== undefined) nodes.set(id, node);
  }
};
/** the node of that name: one the program holds, or a new one (not known to the hub before it is linked) */
const named = (name) => {
  if (typeof name === 'number') return name;
  let node = nodes.get(name);
  if (!node) nodes.set(name, (node = new GraphNode({ id: name, name })));
  return node;
};
const idOf = (ref) => (typeof ref === 'number' ? ref : ref._server_id);
const outcome = (promise) =>
  promise.then(
    (answer) => answer,
    (error) => ({ error: { status: error.status, code: error.code, local: !!error.local, text: String(error.message) } })
  );

function change([kind, name, ...a]) {
  const node = named(name);
  switch (kind) {
    case 'add': return node.addChildren(a[0], a[1].map(named), a[2] === undefined ? undefined : named(a[2]));
    case 'addNew': return node.addChildren(a[0], Array.from({ length: a[1] }, (_, i) => named(`${a[2]}${i}`)));
    case 'remove': return node.removeChildren(a[0], a[1].map(named));
    case 'make': return node.makeRelation(a[0], a[1] === undefined ? undefined : named(a[1]));
    case 'removeRelation': return node.removeRelation(a[0]);
    case 'out': return node.removeFromGraph();
    case 'ctx+': return node.addContexts(a[0].map(named));
    case 'ctx-': return node.removeContexts(a[0].map(named));
    case 'rctx+': return node.addRelationContexts(a[0], a[1].map(named));
    case 'rctx-': return node.removeRelationContexts(a[0], a[1].map(named));
    case 'element': return node.setElement(a[0] === null ? null : new Model({ v: a[0] }));
    default: throw new Error(`unknown change ${kind}`);
  }
}

const page = (p) => {
  if (p.nodes) keep(p.nodes);
  return { total: p.total, offset: p.offset, ids: p.ids, staticIds: p.staticIds, nodes: p.nodes ? p.nodes.map((n) => staticId(n)) : undefined };
};

/** what onChildren / onParents told, by the static id of the node followed */
const told = new Map();
const stops = new Map();
const tellRef = (ref) => (typeof ref === 'number' ? ref : `new:${staticId(ref)}`);

const commands = {
  /** follows the children (or the parents) of a node: onChildren / onParents, what they tell is kept */
  async watch({ name, relation, parents }) {
    const node = named(name);
    if (!told.has(name)) told.set(name, []);
    const list = told.get(name);
    const keep = (e) =>
      list.push({
        kind: parents ? 'parents' : 'children', relation: e.relation,
        added: e.added && e.added.map(tellRef), removed: e.removed && e.removed.map(tellRef),
        addedStaticIds: e.addedStaticIds, removedStaticIds: e.removedStaticIds, count: e.count, listed: e.listed,
        local: e.local, refused: !!e.refused, created: !!e.created, deleted: !!e.deleted,
      });
    const on = parents ? node.onParents.bind(node) : node.onChildren.bind(node);
    const stop = relation === undefined ? on(keep) : on(relation, keep);
    stops.set(`${name} ${relation} ${!!parents}`, stop);
    return {};
  },
  async unwatch({ name, relation, parents }) {
    const stop = stops.get(`${name} ${relation} ${!!parents}`);
    if (stop) stop();
    return { stopped: !!stop };
  },
  /** what was told for that node since the watch (all of it), once the program is at rest and a round ran */
  async told({ name }) {
    await idle();
    await sleep(50);
    return { events: told.get(name) || [] };
  },

  async connect() {
    conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    if (conn._axiosInst && conn._axiosInst.interceptors) {
      conn._axiosInst.interceptors.request.use((config) => {
        if (config.method === 'post') {
          traffic.posts++;
          traffic.sent += config.data ? config.data.length || config.data.byteLength || 0 : 0;
        }
        return config;
      });
      conn._axiosInst.interceptors.response.use((response) => {
        const data = response.data;
        traffic.received += data ? data.byteLength || data.length || 0 : 0;
        return response;
      });
    }
    // (atOnce: a node loaded by its server id in the same task as the connection, before the hub answered anything)
    if (options.atOnce) {
      const [node] = await conn.load_ptrs([options.atOnce]);
      const isNode = !!graph && node instanceof GraphNode;
      return { atOnce: { node: isNode, relations: isNode ? node.relationNames() : undefined, version: isNode ? node.nodeVersion() : undefined } };
    }
    return {};
  },
  /** a node of that static id stored at that path */
  async create({ path, name }) {
    const node = named(name);
    await new Promise((resolve, reject) => spinalCore.store(conn, node, path, () => resolve(), reject));
    await idle();
    return { sid: node._server_id, features: conn._hub_features || [], supported: graph.supported(conn), native: graph.native(conn) };
  },
  async load({ path }) {
    const node = await spinalCore.load(conn, path);
    await idle();
    if (graph && node instanceof GraphNode) keep([node]);
    return {
      sid: node._server_id,
      name: node.info && node.info.id ? node.info.id.get() : undefined,
      node: !!graph && node instanceof GraphNode,
      attributes: node._attribute_names,
      features: conn._hub_features || [],
    };
  },
  /** the next count operations of the hub on nodes are lost on the way */
  async lose({ count }) {
    lose = count;
    return {};
  },
  /** changes made one after the other without waiting: one request when they fit; the answer of the hub to each */
  async do({ changes }) {
    const posts = traffic.posts;
    const results = await Promise.all(changes.map((c) => outcome(change(c))));
    return { results, posts: traffic.posts - posts };
  },
  /** a change by server ids, nothing loaded */
  async op({ node, change: c }) {
    return { result: await outcome(graph.op(node, c)) };
  },
  /** count changes one by one: a new child each time in that relation */
  async adds({ name, relation, count, prefix, pause = 0 }) {
    const node = named(name);
    const promises = [];
    for (let i = 0; i < count; i++) {
      promises.push(outcome(node.addChildren(relation, [named(`${prefix}${i}`)])));
      if (pause) await sleep(pause);
    }
    const results = await Promise.all(promises);
    return { refused: results.filter((r) => r.error).length, results: results.filter((r) => r.error).slice(0, 3) };
  },
  /** holds the children of a page of that node */
  async hold({ name, relation, options: o }) {
    return page(await named(name).loadChildren(relation, o));
  },
  async children({ node, relation, options: o }) {
    const got = await outcome(graph.children(typeof node === 'number' ? node : named(node), relation, o));
    return got.error ? { refused: got.error } : page(got);
  },
  async byStaticId({ ids, load }) {
    const found = await graph.byStaticId(ids, load);
    if (load !== false) for (const list of found) keep(list);
    return { found: found.map((list) => list.map((n) => (typeof n === 'number' ? n : n._server_id))) };
  },
  async parents({ name, relation }) {
    const list = await named(name).loadParents(relation);
    keep(list);
    return { names: list.map((n) => staticId(n)) };
  },
  async element({ name }) {
    const element = await named(name).loadElement();
    return { value: element && element.v ? element.v.get() : undefined, sid: element ? element._server_id : 0 };
  },
  /** the text of a field of info written (a model change as any other) */
  async rename({ name, value }) {
    named(name).info.name.set(value);
    await idle();
    return {};
  },
  /** the nodes held, as the hub gave them and the program changed them (server ids) */
  async state({ names }) {
    await idle();
    const out = {};
    for (const name of names || Array.from(nodes.keys())) {
      const node = nodes.get(name);
      if (!node) {
        out[name] = null;
        continue;
      }
      out[name] = {
        id: node._server_id,
        version: node.nodeVersion() === undefined ? null : node.nodeVersion(),
        type: node.constructor.name,
        info: node.info ? { id: staticId(node), name: node.info.name ? node.info.name.get() : undefined } : null,
        element: idOf(node.elementId()) || 0,
        contexts: node.contextIds().map(idOf),
        parents: node.parentLinks().map((p) => [p.relation, idOf(p.id)]),
        relations: node.relationNames().map((r) => {
          const rel = node.relation(r);
          return {
            name: r, count: rel.count, listed: rel.listed, contexts: rel.contexts.map(idOf),
            children: rel.children ? rel.children.map(idOf) : null, staticIds: rel.staticIds || null,
          };
        }),
      };
    }
    return { nodes: out, stats: { ...stats, asked: conn._hub ? conn._hub.listsAskedAgain || 0 : 0 }, traffic: { ...traffic } };
  },
};

const input = readline.createInterface({ input: process.stdin });
input.on('line', async (line) => {
  const { id, cmd, ...args } = JSON.parse(line);
  if (cmd === 'exit') process.exit(0);
  try {
    const result = await commands[cmd](args);
    process.stdout.write(`${JSON.stringify({ id, ...result })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ id, error: String((error && error.stack) || error) })}\n`);
  }
});
input.on('close', () => process.exit(0));
