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

// The classes of the graph library (the entry point model-graph: SpinalNode, SpinalContext, SpinalGraph...) against a
// real hub (SPINALHUB_BIN), used by programs of their own (modelGraphProgram.js) with the calls programs make today.
// The same programs run on three hubs:
//   classic     a hub that keeps a node as a model with attributes (any hub; a 4.7.0 hub that was not converted)
//   native      a 4.7.0 hub that keeps its nodes from its first start (--graph-native)
//   converted   a 4.7.0 hub whose database was built classic, then converted as a whole (--convert-graph to-native)
// What must be the same on the three is compared with one list of expectations; what differs by decision (no relation
// type, no dynamic id of a relation, relations past what a node lists, a node by its static id) has its own.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Hub, hubBinary, skip, skipBefore, freePort } = require('./realHub');

/** children up to which the hub of these tests lists a relation (--graph-list-max) */
const LIST_MAX = 16;
/** children of the relation past that limit */
const BIG = 40;
const PROGRAM = path.join(__dirname, 'modelGraphProgram.js');

function run(hub, scenario, arg = {}) {
  return new Promise((resolve, reject) =>
    execFile(process.execPath, [PROGRAM, hub.port, hub.password, scenario, JSON.stringify(arg)], { timeout: 120000, maxBuffer: 16 << 20 },
      (error, stdout) => {
        const line = String(stdout).split('\n').find((l) => l.startsWith('RESULT '));
        if (!line) return reject(new Error(`${scenario}: no result (${error ? error.message : 'no error'})`));
        const result = JSON.parse(line.slice(7));
        if (result.failed) return reject(new Error(`${scenario}: ${result.failed}`));
        resolve(result);
      })
  );
}

/** the database of a stopped hub converted as a whole */
function convert(hub) {
  return new Promise((resolve, reject) => {
    const log = fs.openSync(path.join(hub.dir, 'convert.log'), 'a');
    const proc = spawn(hubBinary, ['--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '--convert-graph', 'to-native'],
      { cwd: hub.dir, stdio: ['ignore', log, log] });
    fs.closeSync(log);
    proc.once('error', reject);
    proc.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`the conversion ended with ${code}`))));
  });
}

const rooms = [];
for (let f = 0; f < 3; f++) for (let r = 0; r < 4; r++) rooms.push(`room${f}${r}`);
const eq = (i) => `eq${String(i).padStart(3, '0')}`;

function suite(kind) {
  const nodes = kind !== 'classic';
  describe(`the graph library on a real hub: ${kind}`, { skip: nodes ? skipBefore('4.7.0') : skip, timeout: 600000 }, () => {
    let dir, hub, built, read;
    // A run can give every hub more options (HUBOPTS=--graph-native of the test scripts): the hub then keeps its nodes
    // without this suite asking. The suites "classic" and "converted" have nothing of their own to say there: skipped,
    // the suite "native" says it.
    let forced = false;
    const test = (name, fn) =>
      it(name, (t) => (forced ? t.skip('this run starts every hub with --graph-native: see the suite "native"') : fn(t)));
    // (a hub before 4.7.0 has no such option: it lists nothing)
    const listMax = skipBefore('4.7.0') === false ? ['--graph-list-max', String(LIST_MAX)] : [];

    before(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), `model-graph-${kind}-`));
      hub = new Hub(dir, await freePort(), await freePort());
      await hub.start({}, kind === 'native' ? [...listMax, '--graph-native'] : listMax);
      built = await run(hub, 'build', { big: BIG });
      forced = kind !== 'native' && built.layout === 'native';
      if (forced) return;
      if (kind === 'converted') {
        await hub.stop();
        await convert(hub);
        await hub.start({}, listMax);
      }
      read = await run(hub, 'read', { big: BIG, ids: built.ids });
    });
    after(async () => {
      if (hub) await hub.stop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    test('a program that builds its graph right after connect() stores it in the layout of the hub', () => {
      // (the hub is not known when the first node is made: the nodes are made classic, and become nodes of the hub
      // when they are first written to a hub that keeps its nodes)
      assert.equal(built.layoutAtFirst, 'classic');
      assert.equal(built.layout, kind === 'native' ? 'native' : 'classic');
      assert.equal(built.refused, 0);
      assert.equal(read.layout, nodes ? 'native' : 'classic');
    });

    test('another program reads the same graph with the calls of today', () => {
      assert.deepEqual(read.classes, ['SpinalGraph', 'SpinalContext', 'SpinalNode']);
      assert.equal(read.spatialIsContext, true);
      assert.deepEqual(read.contexts.slice().sort(), ['groups', 'spatial']);
      const inSpatial = ['spatial', 'building', 'floor0', 'floor1', 'floor2', 'big', ...rooms];
      for (let i = 0; i < BIG; i += 2) inSpatial.push(eq(i));
      assert.deepEqual(read.walk.slice().sort(), inSpatial.sort());
      assert.equal(read.walk[0], 'spatial');
      assert.equal(read.walk[1], 'building');
      assert.deepEqual(read.findRooms, rooms);
      assert.deepEqual(read.find, rooms);
      assert.deepEqual(read.relationNames, ['hasFloor', 'hasNote', 'hasZone']);
      assert.deepEqual(read.floors, ['floor0', 'floor1', 'floor2']);
      assert.equal(read.floorIds, 3);
      assert.equal(read.idsThroughInternals, 3);
      assert.deepEqual(read.hasRelation, [true, false, true]);
      assert.equal(read.nbChildren, 5);
      assert.equal(read.relationParent, 'building');
      assert.equal(read.relationIdIsText, true);
      assert.equal(read.findByIdOnHub, 'group');
    });

    test('the element of a node, through getElement and through the pointer', () => {
      assert.equal(read.element, 1200);
      assert.equal(read.elementThroughPointer, 1200);
      assert.equal(read.elementPointerValue, true);
    });

    test('parents, and parents within a context (the context is the parent of a node right under it)', () => {
      assert.deepEqual(read.roomParents, ['floor0', 'group']);
      assert.deepEqual(read.roomParentsHasRoom, ['floor0']);
      assert.deepEqual(read.roomParentsInSpatial, ['floor0']);
      assert.deepEqual(read.roomParentsInGroups, ['group']);
      assert.deepEqual(read.buildingParents, ['spatial']);
      assert.deepEqual(read.buildingParentsInSpatial, ['spatial']);
      assert.deepEqual(read.parentsKeys, ['groupHasRoom', 'hasRoom']);
      assert.equal(read.parentThroughPointer, 'floor0');
      assert.equal(read.parentThroughPtr, 'floor0');
    });

    test('contexts of a node and of a relation, by id and by node', () => {
      assert.equal(read.roomContextIds, 2);
      assert.deepEqual(read.roomInSpatial, [true, true, false]);
      assert.deepEqual(read.contextIdsSet, [true, false, 2, 2]);
      assert.deepEqual(read.relationContexts, [true, false, 1]);
      assert.deepEqual(read.inContext, []);
    });

    test('the type of a relation: kept by a classic hub, ignored by a hub that keeps its nodes (it answers PtrLst)', () => {
      if (!nodes) {
        assert.deepEqual(read.relationTypes, { hasFloor: 'LstPtr', hasBuilding: 'PtrLst' });
        assert.deepEqual(read.relationInstanceOf, { PtrLst: false, LstPtr: true, Ref: false, LstPtrLst: false });
        assert.deepEqual(read.childrenByType, { PtrLst: false, LstPtr: true, getElement: true });
        assert.deepEqual(read.attributeNames, ['info', 'parents', 'children', 'contextIds', 'element']);
        return;
      }
      assert.deepEqual(read.relationTypes, { hasFloor: 'PtrLst', hasBuilding: 'PtrLst' });
      assert.deepEqual(read.relationInstanceOf, { PtrLst: true, LstPtr: false, Ref: false, LstPtrLst: false });
      // (node.children.<any type>.<name> finds the relation)
      assert.deepEqual(read.childrenByType, { PtrLst: true, LstPtr: true, getElement: true });
      assert.deepEqual(read.attributeNames, ['info']);
    });

    test('the dynamic id of a relation: its model on a classic hub, 0 on a hub that keeps its nodes', () => {
      if (nodes) assert.equal(read.relationDynamicId, 0);
      else assert.ok(read.relationDynamicId > 0);
    });

    test(`a relation of ${BIG} children, past what a node lists (${LIST_MAX}): count, pages, every child`, () => {
      const big = read.big;
      assert.equal(big.nb, BIG);
      assert.equal(big.relationNb, BIG);
      assert.equal(big.children, BIG);
      assert.deepEqual(big.first, [eq(0), eq(1), eq(2)]);
      assert.deepEqual(big.last, [eq(BIG - 2), eq(BIG - 1)]);
      assert.equal(big.inContext, BIG / 2);
      assert.deepEqual(big.reverse, [eq(BIG - 1), eq(BIG - 2)]);
      assert.deepEqual(big.offset, [eq(BIG - 3), eq(BIG - 2), eq(BIG - 1)]);
      // relation.getChildren() with no argument (the 2.5.x call): every child in order; getChildrenInContext kept
      assert.deepEqual(big.relationNoArg, { n: BIG, first: [eq(0), eq(1)], last: [eq(BIG - 1)] });
      assert.equal(big.relationInContext, BIG / 2);
      // once the program holds every child, the synchronous call answers on both layouts
      assert.equal(big.syncIdsAfter, BIG);
      if (!nodes) {
        assert.equal(big.syncIdsBefore, null);
        assert.equal(big.nodeSyncIdsBefore, null);
        return;
      }
      // the ids of the children do not come with the node: the synchronous call says so, the others answer
      assert.equal(big.type, 'PtrLst');
      assert.equal(big.listed, false);
      assert.equal(big.syncIdsBefore.name, 'SpinalGraphDataError');
      assert.equal(big.syncIdsBefore.code, 'children-not-listed');
      assert.equal(big.nodeSyncIdsBefore.code, 'children-not-listed');
      assert.deepEqual(big.page, { total: BIG, names: [eq(20), eq(21), eq(22), eq(23), eq(24)], ids: 5 });
      assert.equal(big.idsAsync, BIG);
      assert.equal(big.nothingLoadedForCount, true);
    });

    test('a node by its static id: asked to the hub that keeps its nodes, through the search elsewhere', () => {
      if (nodes) assert.deepEqual(read.byStaticId, [['group'], [], ['big']]);
      else assert.equal(read.byStaticIdError.code, 'unsupported');
    });

    test('two programs add children to the same relation at once', async () => {
      const at = Date.now() + 2500;
      const total = 4 + 2 * 30;
      const [a, b] = await Promise.all([
        run(hub, 'adder', { tag: 'a', count: 30, at, total }),
        run(hub, 'adder', { tag: 'b', count: 30, at, total }),
      ]);
      if (!nodes) {
        // (a classic relation is a list both programs write: what each hub makes of it is not the subject here)
        assert.ok(a.nb >= 34 && b.nb >= 34, `${a.nb} ${b.nb}`);
        return;
      }
      // one small change per child on the hub: none is lost, none is refused, each program gets those of the other
      assert.deepEqual([a.refused, b.refused], [0, 0]);
      assert.deepEqual([a.nb, b.nb], [total, total]);
    });

    test('a child is in a relation once: refused at once in the program, by the hub between two programs', async () => {
      const at = Date.now() + 2500;
      const [a, b] = await Promise.all([run(hub, 'same', { at }), run(hub, 'same', { at })]);
      for (const p of [a, b]) {
        assert.ok(p.second, 'the second addChild of the same node is refused');
        assert.equal(p.second.message, 'Cannot add a child twice to the same relation.');
      }
      if (!nodes) return;
      // one of the two programs added it; the other was refused: here if the change of the first had come already,
      // else by the hub (its change taken back, and told by graphSettled)
      const refusals = [a, b].map((p) => (p.first ? 1 : 0) + p.refused.length);
      assert.equal(refusals[0] + refusals[1], 1, JSON.stringify([a, b]));
      assert.deepEqual([a.notes, b.notes], [1, 1]);
      assert.deepEqual([a.nb, b.nb], [5, 5]);
    });

    test('a connection given an existing session id gets the graph in the layout of the hub', async () => {
      const got = await run(hub, 'session');
      assert.equal(got.graph, 'SpinalGraph');
      assert.equal(got.layout, nodes ? 'native' : 'classic');
      assert.equal(got.addedLayout, got.layout);
      assert.deepEqual(got.contexts.slice().sort(), ['groups', 'spatial']);
      assert.deepEqual(got.floors, ['floor0', 'floor1', 'floor2']);
      assert.deepEqual(got.notes, ['note', 'late']);
      assert.equal(got.refused, 0);
    });

    test('SpinalNode.onChildren: the child another program adds, then one of this program, each told once', async () => {
      const at = Date.now() + 4000;
      const [watched, added] = await Promise.all([run(hub, 'watchNotes'), run(hub, 'addNote', { at })]);
      assert.equal(watched.refused + added.refused, 0);
      assert.deepEqual(watched.events.map((e) => [e.added, e.removed, e.local, e.listed, e.layout]), [
        [[added.theirs], [], false, true, nodes ? 'native' : 'classic'],
        [[watched.mine], [], true, true, nodes ? 'native' : 'classic'],
      ], JSON.stringify(watched.events));
      assert.equal(watched.events[1].count, watched.events[0].count + 1);
      assert.deepEqual(watched.all, ['hasNote', 'hasNote'], 'no event for the relations that did not change');
    });

    test('removals, the element as an attribute, contexts by id: read back by another program', async () => {
      const changed = await run(hub, 'change');
      assert.ok(changed.notAChild, 'removing a node that is no child is an error');
      assert.ok(changed.noRelation, 'removing from a relation that does not exist is an error');
      assert.deepEqual(changed.groupRelations, []);
      assert.equal(changed.refused, 0);
      const got = await run(hub, 'after');
      assert.deepEqual(got.floors, ['floor0', 'floor1']);
      assert.deepEqual(got.rooms, ['room03']);
      assert.deepEqual(got.groupRelations, []);
      assert.equal(got.groupChildren, 0);
      assert.deepEqual(got.roomParents, ['floor0']);
      assert.equal(got.roomContexts, 1);
      assert.equal(got.noteElement, 'hello');
      assert.equal(got.area, 1500);
      assert.equal(got.noteInGroups, true);
      // (a context id that names no node is kept by a classic node, not by a node of the hub: a context is a node)
      assert.equal(got.noteContexts, nodes ? 1 : 2);
    });
  });
}

suite('classic');
suite('native');
suite('converted');

// The ids of a long relation (past what a node lists) asked again and again with many of its children held: what the
// graph service does for each ref it fills (getInfo), thousands of times in the preload of a SpinalWall API. Each ask
// read every child held, with a list search (n² for n held): 3,000 held made each ask some milliseconds, the preload
// of a real twin minutes long. Now what was read is kept while it holds.
describe('the ids of a long relation asked again and again', { skip: skipBefore('4.7.0'), timeout: 600000 }, () => {
  const N = 3000;
  const CALLS = 3000;
  let dir, hub, got;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-graph-held-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start({}, ['--graph-list-max', String(LIST_MAX), '--graph-native']);
    const built = await run(hub, 'heldBuild', { n: N });
    assert.equal(built.refused, 0);
    got = await run(hub, 'heldRead', { n: N, calls: CALLS });
  });
  after(async () => {
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('answers at once, without the hub, whatever the program holds', () => {
    assert.equal(got.layout, 'native');
    assert.equal(got.listed, false);
    assert.equal(got.none.answer, 'children-not-listed');
    assert.equal(got.someHeld.held, N / 2);
    assert.equal(got.someHeld.answer, 'children-not-listed');
    assert.equal(got.allHeld.held, N);
    assert.equal(got.allHeld.answer, N);
    for (const ask of [got.none, got.someHeld, got.allHeld]) {
      assert.equal(ask.requests, 0);
      // (3,000 asks, hub 4.7.0 in the test container of the laptop: 2.10.0 took 1.6 s with half held and 9.6 s with
      // all; now 15 ms and 170 ms)
      assert.ok(ask.ms < 1000, `${CALLS} asks took ${ask.ms.toFixed(0)} ms`);
    }
  });
});
