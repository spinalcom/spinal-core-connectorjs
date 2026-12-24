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

// The node of a graph as one model of the hub, with a real hub that names graph-node (SpinalHub 4.7.0 alpha,
// SPINALHUB_BIN): programs of their own (graphProgram.js) create nodes, link them, follow them, and all end with the
// nodes of the hub. Skipped without a hub, and with a hub that does not name graph-node (4.2, 4.5, 4.6).
// graphNode.test.js checks the same without a hub, byte by byte.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { Hub, skip, sleep, freePort } = require('./realHub');

/** children up to which the hub of these tests lists a relation (--graph-list-max) */
const LIST_MAX = 16;

/** the features the hub names (PowerBy) */
const hubFeatures = (port) =>
  new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/get_user_id?u=x&p=y', agent: false }, (res) => {
      res.resume();
      const found = /\(([^)]*)\)/.exec(res.headers.powerby || '');
      resolve(found ? found[1].split(/[\s,]+/).filter(Boolean) : []);
    }).on('error', reject);
  });

describe('the nodes of a graph as models of a real hub', { skip, timeout: 900000 }, () => {
  let dir, hub;
  let nodes = false;
  // the hub names graph-native from its start: it was started with --graph-native (or holds nodes already)
  let native = false;
  let features = [];
  const programs = [];
  const hubArgs = ['--graph-list-max', String(LIST_MAX)];

  /** a program of its own: ask(cmd, args) resolves with its answer */
  const program = async (options = {}) => {
    const proc = spawn(process.execPath, [path.join(__dirname, 'graphProgram.js'), hub.port, hub.password, JSON.stringify(options)], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const waiting = new Map();
    let next = 0;
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      let answer;
      try {
        answer = JSON.parse(line);
      } catch (error) {
        return; // a log line of the connector
      }
      const resolve = waiting.get(answer.id);
      waiting.delete(answer.id);
      if (resolve) resolve(answer);
    });
    const p = {
      proc,
      ask: (cmd, args = {}) =>
        new Promise((resolve, reject) => {
          const id = ++next;
          const timer = setTimeout(() => reject(new Error(`no answer to ${cmd}`)), 180000);
          waiting.set(id, (answer) => {
            clearTimeout(timer);
            if (answer.error) reject(new Error(answer.error));
            else resolve(answer);
          });
          proc.stdin.write(`${JSON.stringify({ id, cmd, ...args })}\n`);
        }),
      stop: () => {
        if (proc.exitCode === null) proc.kill('SIGKILL');
        const at = programs.indexOf(p);
        if (at >= 0) programs.splice(at, 1);
      },
    };
    programs.push(p);
    p.opened = await p.ask('connect');
    return p;
  };
  const at = (name) => `/__users__/admin/${name}`;
  /** a program that made the node `name` and stored it at its path */
  const seed = async (name, options) => {
    const p = await program(options);
    p.root = await p.ask('create', { path: at(name), name });
    assert.equal(p.root.supported, true, `the session gets the nodes (features ${p.root.features})`);
    return p;
  };
  /** a program that loaded the node stored at the path of `name`, and holds it */
  const follower = async (name, options) => {
    const p = await program(options);
    p.root = await p.ask('load', { path: at(name) });
    assert.equal(p.root.node, true, 'loaded as a GraphNode');
    return p;
  };
  /** the nodes of the hub: what a program that loads them now gets (by static id) */
  const truth = async (names) => {
    const p = await program();
    try {
      const { found } = await p.ask('byStaticId', { ids: names });
      found.forEach((list, i) => assert.ok(list.length <= 1, `one node of static id ${names[i]} (${list.length})`));
      return await p.ask('state', { names });
    } finally {
      p.stop();
    }
  };
  const links = (n) => n && JSON.stringify({ id: n.id, info: n.info, element: n.element, contexts: n.contexts, parents: n.parents, relations: n.relations });
  const show = (n) =>
    n
      ? `v${n.version} ${n.relations.map((r) => `${r.name}:${r.listed ? `[${r.children.join(' ')}]` : `(${r.count})`}${r.contexts.length ? `@${r.contexts.join(',')}` : ''}`).join(' ')} parents ${n.parents.map((p) => p.join(':')).join(' ')} contexts ${n.contexts.join(' ')} element ${n.element}`
      : 'not held';
  /**
   * every program has, of the nodes it holds among `names`, what the hub has: the same links at the same version,
   * confirmed by the hub. Gives the states of the programs and of the hub
   */
  const converged = async (names, followers, what) => {
    const start = Date.now();
    let states, hubState;
    for (;;) {
      hubState = await truth(names);
      states = await Promise.all(followers.map((p) => p.ask('state', { names })));
      const same = states.every((s) =>
        names.every((name) => {
          const mine = s.nodes[name];
          const theirs = hubState.nodes[name];
          // (a node no relation holds any more is freed by the hub sooner or later: nothing to compare it with)
          if (mine === null || theirs === null) return true;
          return mine.version !== null && mine.version === theirs.version && links(mine) === links(theirs);
        })
      );
      if (same) return { states, hub: hubState };
      if (Date.now() - start > 30000) break;
      await sleep(250);
    }
    const lines = [];
    for (const name of names) {
      lines.push(`${name}: hub ${show(hubState.nodes[name])}`);
      states.forEach((s, i) => {
        if (s.nodes[name] !== null && hubState.nodes[name] !== null && (links(s.nodes[name]) !== links(hubState.nodes[name]) || s.nodes[name].version !== hubState.nodes[name].version)) {
          lines.push(`  program ${i}: ${show(s.nodes[name])}`);
        }
      });
    }
    assert.fail(`${what}: the nodes differ.\n${lines.join('\n')}`);
  };
  const ok = (results, what) => results.forEach((r, i) => assert.equal(r.error, undefined, `${what} (change ${i}): ${JSON.stringify(r.error)}`));
  const relationOf = (state, name, relation) => state.nodes[name].relations.find((r) => r.name === relation);
  /** the parents of a node of a state; none for a node the hub freed (no relation held it any more) */
  const parentsOf = (state, name) => (state.nodes[name] ? state.nodes[name].parents : []);
  /** a test of the nodes: skipped when the hub does not name graph-node */
  const nodeIt = (name, fn) =>
    it(name, async (t) => {
      if (!nodes) return t.skip(`the hub does not name graph-node (${features.join(' ') || 'no feature'})`);
      try {
        await fn(t);
      } finally {
        for (const p of programs.slice()) p.stop();
      }
      return undefined;
    });

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-graph-node-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    features = await hubFeatures(hub.port);
    nodes = features.includes('graph-node');
    native = features.includes('graph-native');
    if (nodes) {
      // again with its limit of listed children (an older hub would not start with the option)
      await hub.stop();
      await hub.start({}, hubArgs);
    }
  });

  after(async () => {
    for (const p of programs.slice()) p.stop();
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a hub that does not name graph-node: a GraphNode is a model with its info, the changes of links are refused', async (t) => {
    if (nodes) return t.skip('the hub names graph-node');
    try {
      const writer = await program();
      const made = await writer.ask('create', { path: at('classic'), name: 'classic' });
      assert.equal(made.supported, false);
      assert.equal(made.native, false);
      assert.ok(made.sid > 0 && made.sid % 4 === 0, 'stored');
      const refused = await writer.ask('do', { changes: [['add', 'classic', 'r', ['classic-a']], ['ctx+', 'classic', ['classic-a']], ['out', 'classic']] });
      assert.deepEqual(refused.results.map((r) => r.error && r.error.code), ['unsupported', 'unsupported', 'unsupported']);
      assert.equal(refused.posts, 0, 'nothing sent');
      const page = await writer.ask('children', { node: 'classic', relation: 'r' });
      assert.equal(page.refused && page.refused.code, 'unsupported');
      await writer.ask('rename', { name: 'classic', value: 'renamed' });
      // another program, with the graph entry point and without
      for (const options of [{}, { graph: false }]) {
        const other = await program(options);
        const got = await other.ask('load', { path: at('classic') });
        assert.deepEqual([got.sid, got.name, got.attributes, got.node], [made.sid, 'classic', ['info'], options.graph !== false]);
        if (options.graph === false) continue;
        const state = await other.ask('state', { names: ['classic'] });
        assert.deepEqual(
          [state.nodes.classic.version, state.nodes.classic.info, state.nodes.classic.relations, state.nodes.classic.parents],
          [null, { id: 'classic', name: 'renamed' }, [], []]
        );
        assert.equal(state.stats.asked, 0);
      }
    } finally {
      for (const p of programs.slice()) p.stop();
    }
    return undefined;
  });

  nodeIt('nodes created and linked in one request; another program reads the same nodes', async () => {
    const writer = await seed('one');
    const made = await writer.ask('do', {
      changes: [
        ['add', 'one', 'hasContext', ['one-ctx']],
        ['add', 'one', 'hasChild', ['one-a', 'one-b', 'one-c'], 'one-ctx'],
        ['add', 'one-a', 'hasChild', ['one-a1']],
        ['element', 'one-a', 42],
      ],
    });
    assert.deepEqual(made.results.slice(0, 3), [{ status: 0, done: 1 }, { status: 0, done: 3 }, { status: 0, done: 1 }]);
    assert.equal(made.results[3].status, 0);
    assert.equal(made.posts, 1, 'five new nodes, their info, an element and four commands: one request');
    assert.equal(writer.root.native, native);
    // nobody else follows these nodes: the hub counts no version, and names none in its answers
    const alone = await writer.ask('state', { names: ['one', 'one-a'] });
    assert.deepEqual([alone.nodes.one.version, alone.nodes['one-a'].version], [0, 0]);
    assert.deepEqual([alone.stats.inStep, alone.stats.notInStep, alone.stats.asked], [0, 0, 0], JSON.stringify(alone.stats));
    const names = ['one', 'one-ctx', 'one-a', 'one-b', 'one-c', 'one-a1'];
    const reader = await follower('one');
    assert.equal(reader.root.features.includes('graph-native'), native, `graph-native is named from the start of the hub, or not (${reader.root.features})`);
    assert.deepEqual((await reader.ask('hold', { name: 'one', relation: 'hasChild' })).nodes, ['one-a', 'one-b', 'one-c']);
    assert.deepEqual((await reader.ask('hold', { name: 'one', relation: 'hasContext' })).nodes, ['one-ctx']);
    assert.deepEqual((await reader.ask('hold', { name: 'one-a' })).nodes, ['one-a1']);
    const { states, hub: hubState } = await converged(names, [writer, reader], 'after the creation');
    const [w] = states;
    const id = (name) => hubState.nodes[name].id;
    for (const name of names) assert.ok(id(name) > 0 && id(name) % 4 === 0, `${name} has a server id`);
    assert.deepEqual(hubState.nodes.one.relations, [
      { name: 'hasContext', count: 1, listed: true, contexts: [], children: [id('one-ctx')], staticIds: ['one-ctx'] },
      { name: 'hasChild', count: 3, listed: true, contexts: [id('one-ctx')], children: [id('one-a'), id('one-b'), id('one-c')], staticIds: ['one-a', 'one-b', 'one-c'] },
    ]);
    assert.deepEqual(hubState.nodes['one-a'].parents, [['hasChild', id('one')]]);
    assert.deepEqual(hubState.nodes['one-a'].contexts, [id('one-ctx')]);
    assert.deepEqual(hubState.nodes['one-a1'].parents, [['hasChild', id('one-a')]]);
    assert.deepEqual(hubState.nodes['one-a1'].contexts, []);
    assert.deepEqual(hubState.nodes['one-ctx'].parents, [['hasContext', id('one')]]);
    assert.equal(hubState.nodes['one-b'].info.name, 'one-b');
    assert.ok(hubState.nodes['one-a'].element > 0);
    assert.equal((await reader.ask('element', { name: 'one-a' })).value, 42);
    assert.deepEqual((await reader.ask('parents', { name: 'one-a1' })).names, ['one-a']);
    // the writer was in step for each of its commands: nothing asked again
    assert.equal(w.stats.asked, 0, JSON.stringify(w.stats));
    assert.equal(w.stats.refused, 0);
    assert.equal(w.stats.acks, 10, 'an answer per command: the info of the six nodes, the four changes');
  });

  nodeIt('a node loaded by its id in the same task as the connection is a node of the hub, with its links', async () => {
    const writer = await seed('first');
    ok((await writer.ask('do', { changes: [['add', 'first', 'r', ['first-a']]] })).results, 'a child');
    // (the session is opened alone: the load leaves once the hub said it knows the nodes)
    const reader = await program({ atOnce: writer.root.sid });
    assert.deepEqual(reader.opened.atOnce, { node: true, relations: ['r'], version: 0 });
    // a program of before gets the model with its info, as it asks for nothing
    const old = await program({ graph: false, atOnce: writer.root.sid });
    assert.equal(old.opened.atOnce.node, false);
  });

  nodeIt('a follower receives the change of a node as an operation, not the node', async () => {
    const writer = await seed('two');
    ok((await writer.ask('do', { changes: [['add', 'two', 'r', ['two-a', 'two-b']]] })).results, 'first children');
    const other = await follower('two');
    await other.ask('hold', { name: 'two', relation: 'r' });
    const all = [writer, other];
    const names = ['two', 'two-a', 'two-b', 'two-c'];
    const before = (await converged(names, all, 'at the start')).states;
    ok((await writer.ask('do', { changes: [['add', 'two', 'r', ['two-c']]] })).results, 'one more child');
    let { states } = await converged(names, all, 'a child added');
    assert.equal(states[1].stats.wholes, before[1].stats.wholes, 'no whole node for the follower');
    assert.equal(states[1].stats.ops, before[1].stats.ops + 1, 'one operation: the child added to the parent');
    assert.equal(states[1].stats.asked, 0);
    assert.deepEqual(relationOf(states[1], 'two', 'r').staticIds, ['two-a', 'two-b', 'two-c'], 'with the static id of the child');
    assert.equal(states[0].stats.asked, 0, JSON.stringify(states[0].stats));
    assert.equal(states[0].stats.notInStep, 0, 'the writer was in step');
    // a change of the follower, the writer gets it the same way; both nodes of the link for a program that holds both
    ok((await other.ask('do', { changes: [['remove', 'two', 'r', ['two-a']], ['add', 'two-b', 's', ['two-a']]] })).results, 'a child moved');
    ({ states } = await converged(names, all, 'a child moved by the follower'));
    assert.deepEqual(states[0].nodes['two-a'].parents, [['s', states[0].nodes['two-b'].id]]);
    assert.equal(states[0].stats.asked, 0);
    assert.equal(states[1].stats.asked, 0);
    assert.equal(states[0].stats.wholes, before[0].stats.wholes, 'operations for the writer too');
    // info is a model as before
    await writer.ask('rename', { name: 'two-b', value: 'renamed' });
    ({ states } = await converged(names, all, 'a field of info changed'));
    assert.equal(states[1].nodes['two-b'].info.name, 'renamed');
  });

  nodeIt('two programs adding to the same relation at once: both add, the same order everywhere', async () => {
    const first = await seed('three');
    const second = await follower('three');
    const third = await follower('three');
    const all = [first, second, third];
    const [a, b] = await Promise.all([
      first.ask('adds', { name: 'three', relation: 'r', count: 7, prefix: 'three-a', pause: 130 }),
      second.ask('adds', { name: 'three', relation: 'r', count: 7, prefix: 'three-b', pause: 130 }),
    ]);
    assert.equal(a.refused, 0, JSON.stringify(a.results));
    assert.equal(b.refused, 0, JSON.stringify(b.results));
    const { hub: hubState, states } = await converged(['three'], all, 'after both added');
    const r = relationOf(hubState, 'three', 'r');
    assert.equal(r.count, 14);
    assert.deepEqual(r.staticIds.slice().sort(), [...Array.from({ length: 7 }, (_, i) => `three-a${i}`), ...Array.from({ length: 7 }, (_, i) => `three-b${i}`)].sort());
    // each program's own children in the order it added them
    for (const prefix of ['three-a', 'three-b']) {
      assert.deepEqual(r.staticIds.filter((s) => s.startsWith(prefix)), Array.from({ length: 7 }, (_, i) => `${prefix}${i}`));
    }
    for (const s of states) assert.ok(s.stats.asked <= 2, `asked again ${s.stats.asked} times`);
    // and in a relation that is not listed: 100 each, the count
    const [c, d] = await Promise.all([
      first.ask('adds', { name: 'three', relation: 'big', count: 100, prefix: 'three-c', pause: 4 }),
      second.ask('adds', { name: 'three', relation: 'big', count: 100, prefix: 'three-d', pause: 4 }),
    ]);
    assert.equal(c.refused + d.refused, 0);
    const end = await converged(['three'], all, 'after 200 more');
    assert.deepEqual(relationOf(end.hub, 'three', 'big'), { name: 'big', count: 200, listed: false, contexts: [], children: null, staticIds: null });
    const page = await third.ask('children', { node: 'three', relation: 'big', options: { idsOnly: true } });
    assert.equal(page.total, 200);
    assert.equal(new Set(page.ids).size, 200);
  });

  nodeIt('a child already there is refused whole and nothing changes; an unknown id, a model that is no node', async () => {
    const writer = await seed('four');
    ok((await writer.ask('do', { changes: [['add', 'four', 'r', ['four-a', 'four-b']], ['add', 'four', 'other', ['four-c']]] })).results, 'children');
    const names = ['four', 'four-a', 'four-b', 'four-c'];
    const start = await converged(names, [writer], 'at the start');
    const id = (name) => start.hub.nodes[name].id;
    // a program that holds the relation refuses it at once
    const again = await writer.ask('do', { changes: [['add', 'four', 'r', ['four-new', 'four-a']]] });
    assert.deepEqual([again.results[0].error.status, again.results[0].error.local, again.posts], [1, true, 0]);
    // a program that holds nothing: the hub refuses, with the new child of the same command
    const blind = await program();
    const refused = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'r', children: [id('four-c'), id('four-a')] } });
    assert.deepEqual([refused.result.error.status, refused.result.error.local], [1, false], JSON.stringify(refused));
    const twice = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'r', children: [id('four-c'), id('four-c')] } });
    assert.equal(twice.result.error.status, 1);
    const unknown = await blind.ask('op', { node: 999999996, change: { kind: 'g' } });
    assert.equal(unknown.result.error.status, 2, JSON.stringify(unknown));
    const noChild = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'r', children: [id('four') + 4000000] } });
    assert.equal(noChild.result.error.status, 2, 'a child the hub does not have');
    // nothing to do is no error
    const nothing = await blind.ask('op', { node: id('four'), change: { kind: 'x', relation: 'r', children: [id('four-c')] } });
    assert.deepEqual(nothing.result, { status: 0, done: 0 });
    const made = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'r', children: [id('four-c')] } });
    assert.deepEqual(made.result, { status: 0, done: 1 });
    const end = await converged(names, [writer], 'after the refusals and one add by id');
    assert.deepEqual(relationOf(end.hub, 'four', 'r').children, [id('four-a'), id('four-b'), id('four-c')]);
    assert.deepEqual(end.hub.nodes['four-c'].parents, [['other', id('four')], ['r', id('four')]]);
    assert.equal(end.hub.nodes.four.version, start.hub.nodes.four.version + 1, 'a refused command moves no version');
    // a program that holds the node, refused by the hub (a child the hub does not have): the hub sends it the node
    const held = await writer.ask('state', { names: ['four'] });
    const gone = await writer.ask('do', { changes: [['add', 'four', 'r', [id('four') + 4000000]]] });
    assert.deepEqual([gone.results[0].error.status, gone.results[0].error.local], [2, false], JSON.stringify(gone.results));
    const sent = await converged(names, [writer], 'after a refusal by the hub');
    assert.equal(sent.states[0].stats.refused, held.stats.refused + 1);
    assert.equal(sent.states[0].stats.asked, held.stats.asked, 'the hub sends the node: not asked');
    assert.ok(sent.states[0].stats.wholes > held.stats.wholes, 'the node came whole');
    assert.deepEqual(relationOf(sent.states[0], 'four', 'r').children, [id('four-a'), id('four-b'), id('four-c')]);
    // another node with the static id of a child of the relation: refused too (1), by the hub for a program that
    // does not hold the relation
    const maker = await program();
    await maker.ask('create', { path: at('four-elsewhere'), name: 'four-elsewhere' });
    ok((await maker.ask('do', { changes: [['add', 'four-elsewhere', 'x', ['four-a']]] })).results, 'a second node named four-a');
    const twin = (await maker.ask('state', { names: ['four-a'] })).nodes['four-a'].id;
    assert.ok(twin > 0 && twin !== id('four-a'));
    const sameName = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'r', children: [twin] } });
    assert.deepEqual([sameName.result.error && sameName.result.error.status, sameName.result.error && sameName.result.error.local], [1, false], JSON.stringify(sameName));
    const elsewhere = await blind.ask('op', { node: id('four'), change: { kind: 'a', relation: 'other', children: [twin] } });
    assert.deepEqual(elsewhere.result, { status: 0, done: 1 }, 'in a relation that has no child of that static id');
  });

  nodeIt('two programs adding the same child at once: one is refused and takes the node of the hub', async () => {
    const first = await seed('five');
    ok((await first.ask('do', { changes: [['add', 'five', 'pool', ['five-x']]] })).results, 'the child, elsewhere');
    const second = await follower('five');
    await second.ask('hold', { name: 'five', relation: 'pool' });
    await converged(['five', 'five-x'], [first, second], 'at the start');
    const [a, b] = await Promise.all([
      first.ask('do', { changes: [['add', 'five', 'r', ['five-x']]] }),
      second.ask('do', { changes: [['add', 'five', 'r', ['five-x']]] }),
    ]);
    const errors = [a.results[0].error, b.results[0].error].filter(Boolean);
    assert.equal(errors.length, 1, `one of the two is refused: ${JSON.stringify([a.results, b.results])}`);
    assert.equal(errors[0].status, 1);
    const { hub: hubState } = await converged(['five', 'five-x'], [first, second], 'after the refusal');
    assert.equal(relationOf(hubState, 'five', 'r').count, 1);
    assert.deepEqual(hubState.nodes['five-x'].parents.map((p) => p[0]), ['pool', 'r']);
  });

  nodeIt('children removed, a relation removed, a node taken out of the graph', async () => {
    const writer = await seed('six');
    ok(
      (await writer.ask('do', {
        changes: [
          ['add', 'six', 'r', ['six-a', 'six-b', 'six-c', 'six-d']],
          ['add', 'six', 's', ['six-a', 'six-e']],
          ['add', 'six-b', 't', ['six-b1', 'six-b2']],
          ['add', 'six-c', 't', ['six-b1']],
        ],
      })).results,
      'the graph'
    );
    const other = await follower('six');
    await other.ask('hold', { name: 'six' });
    await other.ask('hold', { name: 'six-b' });
    const all = [writer, other];
    const names = ['six', 'six-a', 'six-b', 'six-c', 'six-d', 'six-e', 'six-b1', 'six-b2'];
    const start = await converged(names, all, 'at the start');
    const id = (name) => start.hub.nodes[name].id;
    // children removed: one that is not there is skipped
    const removed = await writer.ask('do', { changes: [['remove', 'six', 'r', ['six-a', 'six-e', 'six-d']]] });
    assert.deepEqual(removed.results, [{ status: 0, done: 2 }]);
    let now = await converged(names, all, 'children removed');
    assert.deepEqual(relationOf(now.hub, 'six', 'r').children, [id('six-b'), id('six-c')]);
    assert.deepEqual(now.hub.nodes['six-a'].parents, [['s', id('six')]]);
    assert.deepEqual(parentsOf(now.hub, 'six-d'), []);
    // out of the graph: its parents lose it, its children lose it
    assert.deepEqual((await other.ask('do', { changes: [['out', 'six-b']] })).results.map((r) => r.status), [0]);
    now = await converged(names, all, 'a node out of the graph');
    assert.deepEqual(relationOf(now.hub, 'six', 'r').children, [id('six-c')]);
    if (now.hub.nodes['six-b']) assert.deepEqual(now.hub.nodes['six-b'].relations, []);
    assert.deepEqual(parentsOf(now.hub, 'six-b'), []);
    assert.deepEqual(now.hub.nodes['six-b1'].parents, [['t', id('six-c')]]);
    assert.deepEqual(parentsOf(now.hub, 'six-b2'), []);
    // the program that did it has the same, at once
    const mine = await other.ask('state', { names: ['six-b', 'six-b2'] });
    assert.deepEqual([mine.nodes['six-b'].relations, mine.nodes['six-b'].parents, mine.nodes['six-b2'].parents], [[], [], []]);
    // a relation removed, also empty; then made again
    assert.deepEqual((await writer.ask('do', { changes: [['removeRelation', 'six', 's'], ['make', 'six', 'empty'], ['add', 'six', 'zero', []]] })).results.map((r) => r.status), [0, 0, 0]);
    now = await converged(names, all, 'a relation removed, one made');
    assert.deepEqual(now.hub.nodes.six.relations.map((r) => [r.name, r.count]), [['r', 1], ['empty', 0], ['zero', 0]], 'children added to a relation that is not there make it, even none');
    assert.deepEqual(parentsOf(now.hub, 'six-a'), []);
    assert.deepEqual(parentsOf(now.hub, 'six-e'), []);
    for (const s of now.states) assert.equal(s.stats.asked, 0, JSON.stringify(s.stats));
  });

  nodeIt('the contexts of a node and of a relation', async () => {
    const writer = await seed('seven');
    ok((await writer.ask('do', { changes: [['add', 'seven', 'ctx', ['seven-c1', 'seven-c2']], ['add', 'seven', 'r', ['seven-a']]] })).results, 'the graph');
    const other = await follower('seven');
    await other.ask('hold', { name: 'seven' });
    const all = [writer, other];
    const names = ['seven', 'seven-a', 'seven-b', 'seven-c1', 'seven-c2'];
    const start = await converged(names, all, 'at the start');
    const id = (name) => start.hub.nodes[name].id;
    const steps = [
      [[['ctx+', 'seven-a', ['seven-c1', 'seven-c2']]], (n) => assert.deepEqual(n['seven-a'].contexts, [id('seven-c1'), id('seven-c2')])],
      [[['ctx+', 'seven-a', ['seven-c1']]], (n) => assert.deepEqual(n['seven-a'].contexts, [id('seven-c1'), id('seven-c2')])],
      [[['ctx-', 'seven-a', ['seven-c1']]], (n) => assert.deepEqual(n['seven-a'].contexts, [id('seven-c2')])],
      [[['rctx+', 'seven', 'r', ['seven-c1']]], (n) => assert.deepEqual(n.seven.relations[1].contexts, [id('seven-c1')])],
      [[['rctx+', 'seven', 'r', ['seven-c2']], ['rctx-', 'seven', 'r', ['seven-c1']]], (n) => assert.deepEqual(n.seven.relations[1].contexts, [id('seven-c2')])],
      [[['make', 'seven', 'made', 'seven-c1']], (n) => assert.deepEqual(n.seven.relations[2], { name: 'made', count: 0, listed: true, contexts: [id('seven-c1')], children: [], staticIds: [] })],
      // the contexts of a relation the node does not have: put, they make it; taken away, nothing
      [[['rctx+', 'seven', 'fresh', ['seven-c2']], ['rctx-', 'seven', 'none', ['seven-c1']]], (n) => (assert.deepEqual(n.seven.relations[3], { name: 'fresh', count: 0, listed: true, contexts: [id('seven-c2')], children: [], staticIds: [] }), assert.equal(n.seven.relations.length, 4))],
      // a child added in a context: the relation and the child are put in it
      [[['add', 'seven', 'r', ['seven-b'], 'seven-c1']], (n) => (assert.deepEqual(n.seven.relations[1].contexts, [id('seven-c2'), id('seven-c1')]), assert.deepEqual(n['seven-b'].contexts, [id('seven-c1')]))],
    ];
    let turn = 0;
    for (const [changes, check] of steps) {
      const p = all[turn++ % 2];
      ok((await p.ask('do', { changes })).results, JSON.stringify(changes));
      if (changes[0][0] === 'add') await other.ask('hold', { name: 'seven', relation: 'r' });
      const now = await converged(names, all, JSON.stringify(changes));
      check(now.hub.nodes);
    }
    const end = await Promise.all(all.map((p) => p.ask('state', { names: [] })));
    for (const s of end) assert.equal(s.stats.asked, 0, JSON.stringify(s.stats));
  });

  nodeIt(`a relation that passes ${LIST_MAX} children keeps its count only, and is read by page`, async () => {
    const writer = await seed('eight');
    const child = (i) => `eight-${i}`;
    ok((await writer.ask('do', { changes: [['add', 'eight', 'r', Array.from({ length: LIST_MAX - 2 }, (_, i) => child(i))]] })).results, 'children');
    const other = await follower('eight');
    const all = [writer, other];
    ok((await writer.ask('do', { changes: [['add', 'eight', 'r', [child(LIST_MAX - 2), child(LIST_MAX - 1)]]] })).results, 'up to the limit');
    let now = await converged(['eight'], all, 'at the limit');
    assert.equal(relationOf(now.hub, 'eight', 'r').listed, true);
    assert.equal(relationOf(now.hub, 'eight', 'r').children.length, LIST_MAX);
    const ids = relationOf(now.hub, 'eight', 'r').children;
    // one more: the operation says the relation is no longer listed
    const wholes = now.states[1].stats.wholes;
    ok((await writer.ask('do', { changes: [['add', 'eight', 'r', [child(LIST_MAX)]]] })).results, 'past the limit');
    now = await converged(['eight'], all, 'past the limit');
    assert.deepEqual(relationOf(now.hub, 'eight', 'r'), { name: 'r', count: LIST_MAX + 1, listed: false, contexts: [], children: null, staticIds: null });
    assert.equal(now.states[1].stats.wholes, wholes, 'told by the operation');
    assert.equal(now.states[1].stats.asked, 0);
    assert.equal(now.states[0].stats.asked, 0, JSON.stringify(now.states[0].stats));
    // each change after it: the count
    ok((await other.ask('do', { changes: [['add', 'eight', 'r', [child(LIST_MAX + 1)]]] })).results, 'one more by the follower');
    now = await converged(['eight'], all, 'one more');
    assert.equal(relationOf(now.hub, 'eight', 'r').count, LIST_MAX + 2);
    assert.equal(now.states[0].stats.asked, 0);
    // by page
    const total = LIST_MAX + 2;
    const first = await other.ask('hold', { name: 'eight', relation: 'r', options: { offset: 0, limit: 10, staticIds: true } });
    assert.equal(first.total, total);
    assert.deepEqual(first.ids, ids.slice(0, 10));
    assert.deepEqual(first.staticIds, Array.from({ length: 10 }, (_, i) => child(i)));
    assert.deepEqual(first.nodes, first.staticIds, 'the nodes of the page are loaded');
    const second = await other.ask('children', { node: 'eight', relation: 'r', options: { offset: 10, limit: 10, idsOnly: true } });
    assert.deepEqual([second.total, second.offset, second.ids.length, second.nodes], [total, 10, total - 10, undefined]);
    assert.deepEqual(second.ids.slice(0, LIST_MAX - 10), ids.slice(10));
    const past = await other.ask('children', { node: 'eight', relation: 'r', options: { offset: total, idsOnly: true } });
    assert.deepEqual([past.total, past.ids.length], [total, 0]);
    // every relation of the node, by id with nothing loaded
    ok((await writer.ask('do', { changes: [['add', 'eight', 's', ['eight-s']]] })).results, 'another relation');
    const blind = await program();
    const every = await blind.ask('children', { node: writer.root.sid, options: { idsOnly: true, staticIds: true } });
    assert.equal(every.total, total + 1);
    assert.equal(every.staticIds[total], 'eight-s');
    const unknown = await blind.ask('children', { node: 999999996, options: { idsOnly: true } });
    assert.equal(unknown.refused && unknown.refused.status, 2, JSON.stringify(unknown));
    // back under the limit: listed again, by a whole node
    ok((await writer.ask('do', { changes: [['remove', 'eight', 'r', [child(0), child(1), child(2)]]] })).results, 'three removed');
    now = await converged(['eight'], all, 'back under the limit');
    const r = relationOf(now.hub, 'eight', 'r');
    assert.equal(r.listed, true);
    assert.deepEqual(r.staticIds, Array.from({ length: total - 3 }, (_, i) => child(i + 3)));
  });

  nodeIt('the nodes of a static id', async () => {
    const writer = await seed('nine');
    ok((await writer.ask('do', { changes: [['add', 'nine', 'r', ['nine-a', 'nine,é b', 'nine-twice']]] })).results, 'children');
    // another program makes a node with a static id that exists
    const other = await follower('nine');
    ok((await other.ask('do', { changes: [['add', 'nine', 's', ['nine-twice']]] })).results, 'a second node of the same static id');
    const state = (await converged(['nine'], [writer, other], 'at the start')).hub.nodes.nine;
    const [a, b, twice1] = state.relations[0].children;
    const [twice2] = state.relations[1].children;
    assert.notEqual(twice1, twice2);
    const blind = await program();
    const ids = await blind.ask('byStaticId', { ids: ['nine-a', 'nine-none', 'nine,é b', 'nine-twice', 'nine'], load: false });
    assert.deepEqual(ids.found.map((list) => list.slice().sort((x, y) => x - y)), [[a], [], [b], [twice1, twice2].sort((x, y) => x - y), [writer.root.sid]]);
    assert.deepEqual((await blind.ask('state', {})).nodes, {}, 'ids only: nothing loaded');
    const loaded = await blind.ask('byStaticId', { ids: ['nine-a', 'nine,é b'] });
    assert.deepEqual(loaded.found, [[a], [b]]);
    const held = await blind.ask('state', {});
    assert.deepEqual(Object.keys(held.nodes).sort(), ['nine,é b', 'nine-a']);
    assert.deepEqual(held.nodes['nine-a'].parents, [['r', writer.root.sid]]);
    assert.notEqual(held.nodes['nine-a'].version, null);
    // followed: a change reaches it
    ok((await writer.ask('do', { changes: [['add', 'nine-a', 't', ['nine-a1']]] })).results, 'a child for it');
    await converged(['nine-a'], [writer, blind], 'a node loaded by its static id is followed');
  });

  nodeIt('requests in JSON and in text make the same changes', async () => {
    const writer = await seed('ten', { request_format: 'json' });
    const textProgram = await follower('ten', { request_format: 'text' });
    const other = await follower('ten');
    const all = [writer, textProgram, other];
    let i = 0;
    for (const p of [writer, textProgram, writer, textProgram]) {
      const n = i++;
      const changes = [['add', 'ten', 'ctx', [`ten-${n}c`]], ['add', 'ten', 'has room', [`ten-${n}a`, `ten-${n}b`], `ten-${n}c`], ['ctx+', 'ten', [`ten-${n}c`]]];
      ok((await p.ask('do', { changes })).results, `adds ${n}`);
      await converged(['ten'], all, `adds ${n}`);
      ok((await p.ask('do', { changes: [['remove', 'ten', 'has room', [`ten-${n}a`]], ['rctx-', 'ten', 'has room', [`ten-${n}c`]], ['make', 'ten', `é ${n},x`]] })).results, `removes ${n}`);
      await converged(['ten'], all, `removes ${n}`);
    }
    const { hub: hubState, states } = await converged(['ten'], all, 'at the end');
    assert.deepEqual(hubState.nodes.ten.relations.map((r) => r.name), ['ctx', 'has room', 'é 0,x', 'é 1,x', 'é 2,x', 'é 3,x']);
    assert.deepEqual(hubState.nodes.ten.relations[1].staticIds, ['ten-0b', 'ten-1b', 'ten-2b', 'ten-3b']);
    assert.deepEqual(hubState.nodes.ten.relations[1].contexts, []);
    assert.equal(hubState.nodes.ten.contexts.length, 4);
    for (const s of states) assert.equal(s.stats.asked, 0, JSON.stringify(s.stats));
  });

  nodeIt('an operation that never reached a program: the next one is not applied, the node is asked again', async () => {
    const writer = await seed('eleven');
    ok((await writer.ask('do', { changes: [['add', 'eleven', 'r', ['eleven-a']]] })).results, 'a child');
    const other = await follower('eleven');
    const all = [writer, other];
    await converged(['eleven'], all, 'at the start');
    await other.ask('lose', { count: 1 });
    ok((await writer.ask('do', { changes: [['add', 'eleven', 'r', ['eleven-lost']]] })).results, 'a child the follower does not get');
    await sleep(1200);
    const behind = await other.ask('state', { names: ['eleven'] });
    assert.deepEqual(relationOf(behind, 'eleven', 'r').staticIds, ['eleven-a']);
    ok((await writer.ask('do', { changes: [['add', 'eleven', 'r', ['eleven-next']]] })).results, 'the next change');
    const { states } = await converged(['eleven'], all, 'after the operation that was lost');
    assert.deepEqual(relationOf(states[1], 'eleven', 'r').staticIds, ['eleven-a', 'eleven-lost', 'eleven-next']);
    assert.equal(states[1].stats.asked, 1, JSON.stringify(states[1].stats));
    assert.equal(states[1].stats.wholes, behind.stats.wholes + 1);
    // in step again
    ok((await writer.ask('do', { changes: [['remove', 'eleven', 'r', ['eleven-a']]] })).results, 'a change after');
    const end = await converged(['eleven'], all, 'a change after');
    assert.equal(end.states[1].stats.asked, 1);
    assert.equal(end.states[1].stats.ops, states[1].stats.ops + 1);
    // a change made here on a node that is behind: the hub says not in step and sends the node
    await other.ask('lose', { count: 1 });
    ok((await writer.ask('do', { changes: [['add', 'eleven', 'r', ['eleven-lost-2']]] })).results, 'another the follower does not get');
    await sleep(1200);
    ok((await other.ask('do', { changes: [['add', 'eleven', 'r', ['eleven-mine']]] })).results, 'a change of the follower, behind');
    const last = await converged(['eleven'], all, 'after a change made behind');
    assert.deepEqual(relationOf(last.hub, 'eleven', 'r').staticIds, ['eleven-lost', 'eleven-next', 'eleven-lost-2', 'eleven-mine']);
    // (the hub wrote the session that operation: it answers in step; the program sees the version that is missing)
    assert.equal(last.states[1].stats.asked, 2, JSON.stringify(last.states[1].stats));
  });

  nodeIt('3,000 children created in one call: one command, read by page', async () => {
    const writer = await seed('twelve');
    const other = await follower('twelve');
    const start = Date.now();
    const acks = (await writer.ask('state', { names: [] })).stats.acks;
    const made = await writer.ask('do', { changes: [['addNew', 'twelve', 'many', 3000, 'twelve-']] });
    assert.deepEqual(made.results, [{ status: 0, done: 3000 }]);
    const took = Date.now() - start;
    assert.ok(took < 60000, `${took} ms`);
    const { states, hub: hubState } = await converged(['twelve'], [writer, other], 'after the creation');
    assert.deepEqual(relationOf(hubState, 'twelve', 'many'), { name: 'many', count: 3000, listed: false, contexts: [], children: null, staticIds: null });
    assert.equal(states[0].stats.acks, acks + 3001, 'the info of each new node, and one command for the 3,000 links');
    assert.equal(states[0].stats.asked, 0, JSON.stringify(states[0].stats));
    const seen = new Set();
    for (let offset = 0; offset < 3000; offset += 1000) {
      const page = await other.ask('children', { node: 'twelve', relation: 'many', options: { offset, limit: 1000, idsOnly: true, staticIds: true } });
      assert.equal(page.total, 3000);
      assert.equal(page.ids.length, 1000);
      assert.deepEqual(page.staticIds.slice(0, 2), [`twelve-${offset}`, `twelve-${offset + 1}`]);
      for (const id of page.ids) seen.add(id);
    }
    assert.equal(seen.size, 3000);
    // a page of nodes, loaded: each with its parent
    const page = await other.ask('hold', { name: 'twelve', relation: 'many', options: { offset: 2990, limit: 50 } });
    assert.deepEqual(page.nodes, Array.from({ length: 10 }, (_, i) => `twelve-${2990 + i}`));
    const held = await other.ask('state', { names: ['twelve-2999'] });
    assert.deepEqual(held.nodes['twelve-2999'].parents, [['many', writer.root.sid]]);
  });

  nodeIt('a program that does not load the graph entry point reads info, not the links', async () => {
    const writer = await seed('thirteen');
    ok((await writer.ask('do', { changes: [['add', 'thirteen', 'r', ['thirteen-a']]] })).results, 'a child');
    await converged(['thirteen'], [writer], 'made');
    const old = await program({ graph: false });
    const got = await old.ask('load', { path: at('thirteen') });
    assert.equal(got.node, false);
    assert.equal(got.name, 'thirteen');
    assert.deepEqual(got.attributes, ['info']);
    // and a change goes on for the others
    ok((await writer.ask('do', { changes: [['add', 'thirteen', 'r', ['thirteen-b']]] })).results, 'one more child');
    await converged(['thirteen'], [writer], 'with a program of before connected');
  });

  nodeIt('after a restart of the hub the nodes are sent whole again, and the changes go on', async () => {
    const writer = await seed('fourteen');
    ok((await writer.ask('do', { changes: [['add', 'fourteen', 'r', ['fourteen-a', 'fourteen-b']]] })).results, 'before');
    const other = await follower('fourteen');
    await other.ask('hold', { name: 'fourteen' });
    const all = [writer, other];
    const names = ['fourteen', 'fourteen-a', 'fourteen-b'];
    // (changes another program sees: the versions are counted)
    ok((await writer.ask('do', { changes: [['ctx+', 'fourteen-a', ['fourteen-b']], ['make', 'fourteen', 's']] })).results, 'followed');
    const before = await converged(names, all, 'before the restart');
    assert.ok(before.hub.nodes.fourteen.version >= 1);
    assert.ok(before.hub.nodes['fourteen-a'].version >= 1);
    await sleep(3500); // saved
    await hub.stop();
    await hub.start({}, hubArgs);
    await sleep(1500);
    // what the dump kept: the links, not the versions
    const back = await converged(names, all, 'after the restart');
    assert.deepEqual(back.hub.nodes.fourteen.relations, before.hub.nodes.fourteen.relations);
    assert.deepEqual(back.hub.nodes['fourteen-a'], { ...before.hub.nodes['fourteen-a'], version: 0 });
    assert.equal(back.hub.nodes.fourteen.version, 0, 'the versions start again');
    assert.ok(back.states[1].stats.wholes > before.states[1].stats.wholes, 'the follower got its nodes whole');
    const late = await follower('fourteen');
    assert.ok(late.root.features.includes('graph-native'), `a hub that holds nodes when it starts names graph-native (${late.root.features})`);
    late.stop();
    // the first change is the version 1 of nodes the programs had at a version of before
    ok((await writer.ask('do', { changes: [['add', 'fourteen', 'r', ['fourteen-after-1']]] })).results, 'first change after');
    await converged(names, all, 'first change after the restart');
    ok((await other.ask('do', { changes: [['remove', 'fourteen', 'r', ['fourteen-a']], ['add', 'fourteen', 'r', ['fourteen-after-2']]] })).results, 'a change by the follower');
    const end = await converged(names, all, 'a change by the follower after the restart');
    assert.deepEqual(relationOf(end.hub, 'fourteen', 'r').staticIds, ['fourteen-b', 'fourteen-after-1', 'fourteen-after-2']);
    assert.deepEqual(parentsOf(end.hub, 'fourteen-a'), []);
  });

  nodeIt('the versions of a node are counted from the first change another program sees, and for good', async () => {
    const writer = await seed('sixteen');
    ok((await writer.ask('do', { changes: [['add', 'sixteen', 'r', ['sixteen-a']], ['ctx+', 'sixteen-a', ['sixteen']]] })).results, 'alone');
    let state = await writer.ask('state', { names: ['sixteen', 'sixteen-a'] });
    assert.deepEqual([state.nodes.sixteen.version, state.nodes['sixteen-a'].version], [0, 0]);
    assert.deepEqual([state.stats.inStep, state.stats.notInStep, state.stats.asked], [0, 0, 0], JSON.stringify(state.stats));
    const other = await follower('sixteen');
    ok((await writer.ask('do', { changes: [['add', 'sixteen', 'r', ['sixteen-b']]] })).results, 'followed');
    const now = await converged(['sixteen'], [writer, other], 'the first change another program sees');
    assert.equal(now.hub.nodes.sixteen.version, 1);
    assert.ok(now.states[0].stats.inStep >= 1, JSON.stringify(now.states[0].stats));
    assert.equal(now.states[1].stats.ops, 1, 'the follower got it as an operation');
    // its children, that nobody else follows, still have none
    state = await writer.ask('state', { names: ['sixteen-a', 'sixteen-b'] });
    assert.deepEqual([state.nodes['sixteen-a'].version, state.nodes['sixteen-b'].version], [0, 0]);
    // a change that changes nothing moves no version and is not named: nothing asked
    ok((await writer.ask('do', { changes: [['ctx+', 'sixteen', []], ['remove', 'sixteen', 'r', ['sixteen']]] })).results, 'nothing to change');
    // once the other program is gone the versions go on
    other.stop();
    await sleep(500);
    ok((await writer.ask('do', { changes: [['add', 'sixteen', 'r', ['sixteen-c']]] })).results, 'alone again');
    const end = await converged(['sixteen'], [writer], 'alone again');
    assert.equal(end.hub.nodes.sixteen.version, 2);
    assert.equal(end.states[0].stats.asked, 0, JSON.stringify(end.states[0].stats));
  });

  nodeIt('changes made while the hub is away reach it, and the others, once', async () => {
    const writer = await seed('fifteen');
    ok((await writer.ask('do', { changes: [['add', 'fifteen', 'r', ['fifteen-a']]] })).results, 'before');
    const other = await follower('fifteen');
    const all = [writer, other];
    await converged(['fifteen'], all, 'at the start');
    await sleep(3500);
    await hub.stop();
    // (the answers come once the hub is back)
    const away = writer.ask('do', { changes: [['add', 'fifteen', 'r', ['fifteen-away-1', 'fifteen-away-2']], ['remove', 'fifteen', 'r', ['fifteen-a']]] });
    await sleep(1000);
    const later = writer.ask('do', { changes: [['add', 'fifteen-away-1', 's', ['fifteen-away-3']]] });
    await sleep(500);
    await hub.start({}, hubArgs);
    const results = [...(await away).results, ...(await later).results];
    assert.deepEqual(results.map((r) => r.error && r.error.status), [undefined, undefined, undefined], JSON.stringify(results));
    await other.ask('hold', { name: 'fifteen' });
    const { hub: hubState } = await converged(['fifteen', 'fifteen-away-1', 'fifteen-away-3'], all, 'once the hub is back');
    assert.deepEqual(relationOf(hubState, 'fifteen', 'r').staticIds, ['fifteen-away-1', 'fifteen-away-2']);
    assert.deepEqual(hubState.nodes['fifteen-away-3'].parents, [['s', hubState.nodes['fifteen-away-1'].id]]);
    ok((await other.ask('do', { changes: [['add', 'fifteen', 'r', ['fifteen-then']]] })).results, 'a change after');
    await converged(['fifteen'], all, 'a change after');
  });

  // ---- onChildren / onParents with a real hub ----

  /** the children told added (+1) and removed (-1) in a relation, by server id (a new node as new:<static id>) */
  const sums = (events, relation, local) => {
    const out = {};
    for (const e of events) {
      if (e.kind !== 'children' || e.relation !== relation || (local !== undefined && e.local !== local)) continue;
      for (const id of e.added || []) out[id] = (out[id] || 0) + 1;
      for (const id of e.removed || []) out[id] = (out[id] || 0) - 1;
    }
    for (const id of Object.keys(out)) if (out[id] === 0) delete out[id];
    return out;
  };
  /** the static id of a node a program made, as it tells it before the hub gave it its id, or its server id */
  const told = (hubState, name, events) => {
    const id = hubState.nodes[name].id;
    return events.some((e) => (e.added || []).concat(e.removed || []).includes(`new:${name}`)) ? `new:${name}` : String(id);
  };

  nodeIt('onChildren: a change of another program is told with its ids, one of this program once; past the list limit too; a refusal undone', async () => {
    const writer = await seed('kids');
    ok((await writer.ask('do', { changes: [['add', 'kids', 'r', ['kids-a', 'kids-b']], ['addNew', 'kids', 'big', LIST_MAX + 4, 'kids-big-']] })).results, 'at the start');
    const reader = await follower('kids');
    await reader.ask('hold', { name: 'kids', relation: 'r' });
    const all = [writer, reader];
    await converged(['kids'], all, 'at the start');
    // (the ids of the children removed below: the hub frees a node no relation holds any more)
    const first = await truth(['kids', 'kids-a', 'kids-big-0']);
    for (const p of all) {
      await p.ask('watch', { name: 'kids' });
      await p.ask('watch', { name: 'kids-a', parents: true });
    }
    ok((await writer.ask('do', { changes: [['add', 'kids', 'r', ['kids-c']], ['remove', 'kids', 'r', ['kids-a']], ['add', 'kids', 'big', ['kids-big-x']], ['remove', 'kids', 'big', ['kids-big-0']]] })).results, 'the changes');
    await converged(['kids'], all, 'after the changes');
    const hubState = await truth(['kids-c', 'kids-big-x']);
    const id = (name) => String((first.nodes[name] || hubState.nodes[name]).id);
    const w = (await writer.ask('told', { name: 'kids' })).events;
    const r = (await reader.ask('told', { name: 'kids' })).events;
    // the reader: changes of another program, with the server ids, listed or not
    assert.ok(r.every((e) => e.local === false), JSON.stringify(r));
    assert.deepEqual(sums(r, 'r'), { [id('kids-c')]: 1, [id('kids-a')]: -1 }, JSON.stringify(r));
    assert.deepEqual(sums(r, 'big'), { [id('kids-big-x')]: 1, [id('kids-big-0')]: -1 }, JSON.stringify(r));
    const big = r.filter((e) => e.relation === 'big');
    assert.ok(big.every((e) => e.listed === false && e.added !== undefined), 'past the limit: listed false, with the ids');
    assert.equal(big[big.length - 1].count, LIST_MAX + 4);
    const rel = r.filter((e) => e.relation === 'r');
    assert.equal(rel[rel.length - 1].count, 2);
    assert.ok(rel.some((e) => (e.addedStaticIds || []).includes('kids-c')), 'the static id of a listed child');
    // the writer: its own changes, each told once, not again when the hub confirmed them
    assert.ok(w.every((e) => e.local === true && !e.refused), JSON.stringify(w));
    assert.deepEqual(sums(w, 'r'), { [told(hubState, 'kids-c', w)]: 1, [id('kids-a')]: -1 }, JSON.stringify(w));
    assert.deepEqual(sums(w, 'big'), { [told(hubState, 'kids-big-x', w)]: 1, [id('kids-big-0')]: -1 }, JSON.stringify(w));
    assert.equal(w.filter((e) => e.relation === 'r').length + w.filter((e) => e.relation === 'big').length <= 4, true, JSON.stringify(w));
    // the parents of kids-a: it left r
    for (const p of all) {
      const ups = (await p.ask('told', { name: 'kids-a' })).events;
      assert.deepEqual(ups.map((e) => [e.kind, e.relation, e.added, e.removed]), [['parents', 'r', [], [Number(id('kids'))]]], JSON.stringify(ups));
      assert.equal(ups[0].local, p === writer);
    }
    // a child already in a relation that is not listed: the program cannot see it, the hub refuses, the event is undone
    const before = r.length;
    const one = (await truth(['kids-big-1'])).nodes['kids-big-1'].id;
    const refused = await reader.ask('do', { changes: [['add', 'kids', 'big', [one]]] });
    assert.equal(refused.results[0].error && refused.results[0].error.status, 1, JSON.stringify(refused.results));
    await converged(['kids'], all, 'after the refusal');
    const after = (await reader.ask('told', { name: 'kids' })).events.slice(before);
    assert.deepEqual(after.map((e) => [e.relation, e.added, e.removed, e.local, e.refused]), [
      ['big', [one], [], true, false],
      ['big', [], [one], true, true],
    ], JSON.stringify(after));
    assert.equal((await writer.ask('told', { name: 'kids' })).events.length, w.length, 'nothing for the writer');
  });

  nodeIt('onChildren after a restart of the hub: the nodes sent whole again tell nothing, the changes after are told', async () => {
    const writer = await seed('kidsr');
    ok((await writer.ask('do', { changes: [['add', 'kidsr', 'r', ['kidsr-a', 'kidsr-b']], ['addNew', 'kidsr', 'big', LIST_MAX + 2, 'kidsr-big-']] })).results, 'before');
    const reader = await follower('kidsr');
    await reader.ask('hold', { name: 'kidsr', relation: 'r' });
    const all = [writer, reader];
    ok((await writer.ask('do', { changes: [['make', 'kidsr', 's']] })).results, 'followed');
    const was = await converged(['kidsr'], all, 'before the restart');
    for (const p of all) await p.ask('watch', { name: 'kidsr' });
    await sleep(3500); // saved
    await hub.stop();
    await hub.start({}, hubArgs);
    await sleep(1500);
    const back = await converged(['kidsr'], all, 'after the restart');
    assert.ok(back.states[1].stats.wholes > was.states[1].stats.wholes, 'the follower got its nodes whole');
    await sleep(500);
    for (const p of all) assert.deepEqual((await p.ask('told', { name: 'kidsr' })).events, [], 'no event: the same node');
    ok((await reader.ask('do', { changes: [['add', 'kidsr', 'r', ['kidsr-after']], ['add', 'kidsr', 'big', ['kidsr-big-after']]] })).results, 'after');
    const { hub: hubState } = await converged(['kidsr', 'kidsr-after', 'kidsr-big-after'], all, 'a change after the restart');
    const w = (await writer.ask('told', { name: 'kidsr' })).events;
    assert.deepEqual(sums(w, 'r'), { [hubState.nodes['kidsr-after'].id]: 1 }, JSON.stringify(w));
    assert.deepEqual(sums(w, 'big'), { [hubState.nodes['kidsr-big-after'].id]: 1 }, JSON.stringify(w));
    assert.ok(w.every((e) => !e.local));
    const r = (await reader.ask('told', { name: 'kidsr' })).events;
    assert.ok(r.every((e) => e.local), JSON.stringify(r));
    assert.equal(r.length, 2, JSON.stringify(r));
  });
});
