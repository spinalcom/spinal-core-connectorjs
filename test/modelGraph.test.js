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

// The classes of the graph library (the entry point model-graph) without a hub: the same calls on the two layouts of
// a node (classic: a model with the attributes parents, children, contextIds, element; native: a node of the hub),
// and what differs by decision. With a real hub: modelGraphHub.test.js.

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const path = require('path');
const { Model, FileSystem } = require('..');
const mg = require('../model-graph');
const { SpinalNode, SpinalContext, SpinalGraph, SpinalRelationPtrLst, SpinalRelationLstPtr, SpinalRelationRef,
  SpinalNodePointer, setGraphLayout } = mg;

const names = (nodes) => nodes.map((n) => n.getName().get());

async function twin() {
  const graph = new SpinalGraph('twin');
  const context = new SpinalContext('spatial');
  await graph.addContext(context);
  const building = new SpinalNode('building', 'geographicBuilding', new Model({ area: 12 }));
  await context.addChildInContext(building, 'hasBuilding', 'PtrLst', context);
  const floors = [];
  for (let f = 0; f < 3; f++) {
    floors.push(await building.addChildInContext(new SpinalNode(`floor${f}`, 'geographicFloor'), 'hasFloor', 'LstPtr', context));
  }
  const note = await building.addChild(new Model({ text: 'x' }), 'hasNote', 'Ref');
  return { graph, context, building, floors, note };
}

for (const layout of ['classic', 'native']) {
  describe(`the graph library without a hub, ${layout} layout`, () => {
    it('builds and reads a graph with the calls of today', async () => {
      setGraphLayout(layout);
      const { graph, context, building, floors, note } = await twin();
      assert.equal(mg.graphLayout(), layout);
      assert.equal(building.getLayout(), layout);
      assert.ok(context instanceof SpinalNode && graph instanceof SpinalNode);
      assert.deepEqual(names(await graph.getChildren()), ['spatial']);
      assert.equal(await graph.getContext('spatial'), context);
      assert.deepEqual(names(await building.getChildren('hasFloor')), ['floor0', 'floor1', 'floor2']);
      assert.deepEqual(names(await building.getChildren()), ['floor0', 'floor1', 'floor2', 'undefined']);
      assert.deepEqual(names(await building.getChildrenInContext(context)), ['floor0', 'floor1', 'floor2']);
      assert.deepEqual(names(await floors[1].getParents()), ['building']);
      assert.deepEqual(names(await building.getParentsInContext(context)), ['spatial']);
      assert.deepEqual(building.getRelationNames().sort(), ['hasFloor', 'hasNote']);
      assert.equal(building.getNbChildren(), 4);
      assert.equal(building.getChildrenIds().length, 4);
      assert.deepEqual(floors[0].getContextIds(), [context.getId().get()]);
      assert.equal(floors[0].belongsToContext(context), true);
      assert.equal((await building.getElement()).area.get(), 12);
      assert.equal((await note.getElement()).text.get(), 'x');
      const found = await context.findInContext(context, (n) => n.getType().get() === 'geographicFloor');
      assert.deepEqual(names(found), ['floor0', 'floor1', 'floor2']);
      // a child is in a relation once
      await assert.rejects(building.addChild(floors[0], 'hasFloor', 'LstPtr'), /Cannot add a child twice/);
      await assert.rejects(building.addChild(building, 'hasFloor'), /child of itself/);
      await assert.rejects(building.addChild(floors[0], 'hasFloor', 'no such type'));
      // removals
      await building.removeChild(floors[0], 'hasFloor', 'LstPtr');
      await assert.rejects(building.removeChild(floors[0], 'hasFloor', 'LstPtr'));
      assert.deepEqual(names(await building.getChildren('hasFloor')), ['floor1', 'floor2']);
      assert.deepEqual(names(await floors[0].getParents()), []);
      await building.removeRelation('hasNote', 'Ref');
      assert.equal(building.hasRelation('hasNote'), false);
      await floors[1].removeFromGraph();
      assert.deepEqual(names(await building.getChildren()), ['floor2']);
      setGraphLayout('auto');
    });
  });
}

for (const layout of ['classic', 'native']) {
  describe(`the calls of the 2.5.x line keep their defaults, ${layout} layout`, () => {
    it('relation.getChildren() with no argument: every child in order, for each type of relation', async () => {
      setGraphLayout(layout);
      const context = new SpinalContext('ctx');
      const all = ['c0', 'c1', 'c2', 'c3', 'c4'];
      for (const type of ['PtrLst', 'LstPtr', 'Ref', 'LstPtrLst']) {
        const parent = new SpinalNode(`p-${type}`);
        for (let i = 0; i < all.length; i++) {
          const kid = new SpinalNode(all[i]);
          if (i % 2 === 0) await parent.addChildInContext(kid, 'rel', type, context);
          else await parent.addChild(kid, 'rel', type);
        }
        const rel = parent._getRelation('rel');
        assert.deepEqual(names(await rel.getChildren()), all, type);
        assert.deepEqual(names(await rel.getChildren(undefined, undefined)), all, type);
        const gen = [];
        for await (const n of rel.getChildrenGen()) gen.push(n);
        assert.deepEqual(names(gen), all, type);
        // the given arguments keep their meaning
        assert.deepEqual(names(await rel.getChildren(3, false)), ['c3', 'c4'], type);
        assert.deepEqual(names(await rel.getChildren(2, true)), ['c2', 'c1', 'c0'], type);
        // getChildrenInContext(context) of the 2.5.x relations, kept
        assert.deepEqual(names(await rel.getChildrenInContext(context)), ['c0', 'c2', 'c4'], type);
        await assert.rejects(rel.getChildrenInContext(parent), TypeError);
        // removeChildren() with no argument still empties the relation
        await rel.removeChildren();
        assert.deepEqual(names(await parent.getChildren('rel')), [], type);
      }
      setGraphLayout('auto');
    });

    it('the node methods of the 2.5.x line: browseAnClassifyByType, the default relations of the context calls', async () => {
      setGraphLayout(layout);
      const { context, building, floors } = await twin();
      const byType = await building.browseAnClassifyByType(['hasFloor']);
      assert.deepEqual(byType.types, ['geographicBuilding', 'geographicFloor']);
      assert.deepEqual(names(byType.data.geographicFloor), ['floor0', 'floor1', 'floor2']);
      // no relation names: every relation, as [/.*/] was in 2.5.x
      assert.deepEqual(names(await building.getChildrenInContext(context)),
        names(await building.getChildrenInContext(context, [/.*/])));
      assert.deepEqual(names(await floors[0].getParentsInContext(context)),
        names(await floors[0].getParentsInContext(context, [/.*/])));
      assert.deepEqual(names(await floors[0].getParentsInContext(context)), ['building']);
      setGraphLayout('auto');
    });
  });
}

describe('the graph library without a hub: what differs on a node of the hub', () => {
  it('the type of a relation is ignored, a relation is no model, the attributes are views', async () => {
    setGraphLayout('native');
    const { context, building, floors } = await twin();
    const relation = building._getRelation('hasFloor');
    assert.equal(relation.getType(), 'PtrLst');
    assert.equal(relation._server_id, 0);
    assert.ok(relation instanceof SpinalRelationPtrLst);
    assert.ok(!(relation instanceof SpinalRelationLstPtr) && !(relation instanceof SpinalRelationRef));
    assert.ok(!(relation instanceof Model));
    assert.equal(typeof relation.getId().get(), 'string');
    assert.equal(building.children.LstPtr.hasFloor, relation);
    assert.equal(building.children.PtrLst.hasFloor, relation);
    assert.equal(building.children.getElement('Ref').getElement('hasFloor'), relation);
    assert.deepEqual(building.children.keys(), ['PtrLst']);
    assert.equal(relation.children.info.ids.length, 3);
    assert.equal(new SpinalRelationRef(building, 'hasFloor'), relation);
    assert.deepEqual(building._attribute_names, ['info']);
    assert.equal(await relation.getParent(), building);
    // parents: pointers to the relations of the parents
    const pointer = floors[0].parents.hasFloor[0];
    assert.equal(await pointer.load(), relation);
    assert.equal(await (await pointer.ptr.load()).parent.ptr.load(), building);
    assert.deepEqual(floors[0].parents.keys(), ['hasFloor']);
    // context ids: a set of the info.id of the context nodes
    assert.equal(floors[0].contextIds.has(context.getId().get()), true);
    assert.deepEqual(Object.keys(floors[0].contextIds.get()), [context.getId().get()]);
    assert.equal(floors[0].contextIds._attribute_names[0], context.getId().get());
    // the element as an attribute
    floors[0].add_attr('element', new SpinalNodePointer(new Model({ level: 3 })));
    assert.equal((await floors[0].element.load()).level.get(), 3);
    assert.equal((await floors[0].getElement()).level.get(), 3);
    floors[0].rem_attr('element');
    assert.equal(floors[0].element, undefined);
    // children that are not children: the others are removed, then the error
    await assert.rejects(relation.removeChildren([floors[0], new SpinalNode('other')]), /Could not remove all nodes/);
    assert.deepEqual(names(await building.getChildren('hasFloor')), ['floor1', 'floor2']);
    setGraphLayout('auto');
  });

  it('a node made classic is made a node of the hub with the new nodes it leads to', async () => {
    setGraphLayout('classic');
    const { graph, context, building, floors } = await twin();
    assert.equal(building.getLayout(), 'classic');
    require('../dist/model-graph/Nodes/NativeNode').toNative(floors[1]);
    for (const node of [graph, context, building, ...floors]) assert.equal(node.getLayout(), 'native');
    assert.deepEqual(names(await building.getChildren('hasFloor')), ['floor0', 'floor1', 'floor2']);
    assert.deepEqual(names(await building.getChildrenInContext(context)), ['floor0', 'floor1', 'floor2']);
    assert.deepEqual(names(await floors[2].getParentsInContext(context)), ['building']);
    assert.deepEqual(names(await graph.getChildren()), ['spatial']);
    assert.equal((await building.getElement()).area.get(), 12);
    assert.deepEqual(floors[0].getContextIds(), [context.getId().get()]);
    setGraphLayout('auto');
  });
});

describe('the entry points of the connector', () => {
  const loaded = (code) =>
    JSON.parse(execFileSync(process.execPath, ['-e', `${code}; console.log(JSON.stringify(Object.keys(require.cache).filter((f) => /dist.(graph|model-graph)./.test(f)).length))`],
      { cwd: path.join(__dirname, '..'), encoding: 'utf8' }));

  it('a program that asks for neither graph entry point loads none of their code', () => {
    assert.equal(loaded("const c = require('.'); if (c.FileSystem._graph !== undefined) throw new Error('graph hooks set')"), 0);
    assert.ok(loaded("require('./graph')") > 0);
    assert.ok(loaded("require('./model-graph')") > loaded("require('./graph')"));
  });

  it('no layout is forced and no connection exists: the nodes are classic', () => {
    assert.equal(Object.keys(FileSystem._insts).length, 0);
    assert.equal(mg.graphLayout(), 'classic');
    assert.equal(new SpinalNode('a').getLayout(), 'classic');
  });
});

// graphSettled while the hub does not answer (down): it waits, as it should, but its loop hung a handler on every
// change still waiting at each turn (every 15 ms), kept until the change ends: hundreds of MB a second with some
// hundreds of changes waiting (the unit tests of the API server ran out of their 4 GB heap so).
describe('graphSettled while changes wait for the hub', () => {
  // (a connection whose hub does not answer: the first connection of the program, as nodeInternals.theFs gives it)
  const { graph } = require('../graph');
  afterEach(() => graph._internals.setFs(undefined));

  it('waits without hanging more and more on the changes waiting', async () => {
    const { track } = require('../dist/model-graph/layout');
    graph._internals.setFs({});
    let thens = 0;
    class Counted extends Promise {
      then(...args) {
        thens++;
        return super.then(...args);
      }
    }
    const ends = [];
    for (let i = 0; i < 500; i++) {
      const p = new Counted((resolve) => ends.push(resolve));
      track(p, 'a change of the test');
    }
    // (as a program whose data is on its way to a hub that does not answer: graphSettled waits)
    const { FileSystem } = require('..');
    const sending = FileSystem._sending_data;
    FileSystem._sending_data = true;
    const before = thens;
    let settled = false;
    const all = mg.graphSettled().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(settled, false);
    // (before: 500 for each turn of 15 ms, about 10,000)
    assert.ok(thens - before < 50, `${thens - before} handlers hung on the changes waiting`);
    FileSystem._sending_data = sending;
    for (const end of ends) end();
    await all;
    assert.equal(settled, true);
  });

  // Without a connection nothing can leave or be answered: it waited for ever (the unit tests of the API server on
  // the layout of a converted hub hung on it, their nodes having the ids of a hub they do not run).
  it('returns at once without a connection, with the refusals met so far', async () => {
    const { track } = require('../dist/model-graph/layout');
    assert.equal(Object.keys(FileSystem._insts).length, 0);
    await mg.graphSettled(); // (the refusals of the tests before)
    const errors = console.error;
    console.error = () => undefined;
    const sending = FileSystem._sending_data;
    const ends = [];
    try {
      for (let i = 0; i < 3; i++) track(new Promise((resolve) => ends.push(resolve)), 'a change of the test');
      const refusal = Promise.reject(new Error('refused by the test'));
      track(refusal, 'a refused change of the test');
      await refusal.catch(() => undefined);
      const started = Date.now();
      const refused = await Promise.race([
        mg.graphSettled(),
        new Promise((resolve) => setTimeout(() => resolve('still waiting'), 1000)),
      ]);
      assert.notEqual(refused, 'still waiting');
      assert.ok(Date.now() - started < 500, `${Date.now() - started} ms`);
      assert.deepEqual(refused.map((r) => r.what), ['a refused change of the test']);
      // (given once)
      assert.deepEqual(await mg.graphSettled(), []);
      // the same changes with a connection whose hub does not answer (data on its way): waited for
      graph._internals.setFs({});
      FileSystem._sending_data = true;
      let settled = false;
      const all = mg.graphSettled().then(() => (settled = true));
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(settled, false);
      // the connection closed (FileSystem.close takes it out of FileSystem._insts): the wait ends
      graph._internals.setFs(undefined);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(settled, true);
      await all;
    } finally {
      FileSystem._sending_data = sending;
      console.error = errors;
      for (const end of ends) end();
    }
  });
});

for (const layout of ['classic', 'native']) {
  describe(`SpinalNode.onChildren, ${layout} layout`, () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const plain = (e) => {
      const out = { ...e };
      delete out.node;
      delete out.relationType;
      delete out.addedServerIds;
      delete out.removedServerIds;
      return out;
    };
    it('the same call and the same events on both layouts: added, removed, relations made and removed, a filter, the stop', async () => {
      setGraphLayout(layout);
      try {
        const parent = new SpinalNode('parent');
        const [a, b, c] = [new SpinalNode('a'), new SpinalNode('b'), new SpinalNode('c')];
        const [ia, ib, ic] = [a, b, c].map((n) => n.getId().get());
        const events = [];
        const stop = parent.onChildren((e) => events.push(e));
        const only = [];
        const stopOnly = parent.onChildren('hasB', (e) => only.push(e));
        await parent.addChild(a, 'hasA', 'PtrLst');
        await parent.addChild(b, 'hasB', 'LstPtr');
        await sleep(20);
        assert.deepEqual(events.map(plain), [
          { relation: 'hasA', added: [ia], removed: [], count: 1, listed: true, local: true, created: true, layout },
          { relation: 'hasB', added: [ib], removed: [], count: 1, listed: true, local: true, created: true, layout },
        ]);
        assert.equal(events[0].node, parent);
        assert.equal(events[1].relationType, layout === 'classic' ? 'LstPtr' : 'PtrLst');
        if (layout === 'native') assert.equal(events[0].addedServerIds[0], a, 'a node the hub has not given an id yet');
        // in one round: added to one relation, removed from another
        await parent.addChild(c, 'hasA', 'PtrLst');
        await parent.removeChild(a, 'hasA', 'PtrLst');
        await parent.removeChild(b, 'hasB', 'LstPtr');
        await sleep(20);
        assert.deepEqual(events.slice(2).map(plain), [
          { relation: 'hasA', added: [ic], removed: [ia], count: 1, listed: true, local: true, layout },
          { relation: 'hasB', added: [], removed: [ib], count: 0, listed: true, local: true, layout },
        ]);
        await parent.removeRelation('hasA', 'PtrLst');
        await sleep(20);
        assert.deepEqual(plain(events[4]), { relation: 'hasA', added: [], removed: [ic], count: 0, listed: true, local: true, deleted: true, layout });
        assert.deepEqual(only.map((e) => e.relation), ['hasB', 'hasB'], 'the filter');
        stop();
        stopOnly();
        await parent.addChild(new SpinalNode('d'), 'hasA', 'PtrLst');
        await sleep(20);
        assert.equal(events.length, 5, 'stopped');
        if (layout === 'classic') {
          // the hub changed it (another program): local false
          const seen = [];
          const stopSeen = parent.onChildren((e) => seen.push(e));
          FileSystem._apply_from_hub(() => parent._getRelation('hasA').children.info.ids.push('from-hub'));
          await sleep(20);
          assert.deepEqual(seen.map(plain), [{ relation: 'hasA', added: ['from-hub'], removed: [], count: 2, listed: true, local: false, layout }]);
          stopSeen();
          assert.ok(!Object.prototype.hasOwnProperty.call(parent.children, '_signal_change'), 'nothing left on the models');
        }
      } finally {
        setGraphLayout('auto');
      }
    });
  });
}
