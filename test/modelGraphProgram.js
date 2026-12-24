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

// A program of its own for modelGraphHub.test.js: it uses the classes of the graph library (SpinalNode, SpinalContext,
// SpinalGraph: require('../model-graph')) with the calls programs make today, the same on a hub that keeps its nodes
// and on one that does not, and prints one JSON line: RESULT {...}.
//
//   node modelGraphProgram.js <port> <password> <scenario> [argument as JSON]

const http = require('http');
const { spinalCore, FileSystem, Model, Ptr } = require('..');
const mg = require('../model-graph');
const { SpinalNode, SpinalContext, SpinalGraph, SpinalRelationPtrLst, SpinalRelationLstPtr, SpinalRelationRef,
  SpinalRelationLstPtrLst, SpinalNodePointer } = mg;

const [port, password, scenario, argText] = process.argv.slice(2);
const arg = JSON.parse(argText || '{}');
const PATH = '/__users__/admin/twin';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const url = `http://168:${password}@127.0.0.1:${port}/`;
const name = (node) => node.getName().get();
const names = (nodes) => nodes.map(name);
const errorOf = async (fn) => {
  try {
    await fn();
    return null;
  } catch (error) {
    return { name: error.name, code: error.code, message: String(error.message).slice(0, 90) };
  }
};
const post = (body) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/sceen/_', agent: false }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.end(body);
  });
const store = (conn, model, path) =>
  new Promise((resolve, reject) => spinalCore.store(conn, model, path, resolve, () => reject(new Error('not stored'))));
/** what the program sent is on the hub */
const flushed = async () => {
  const refused = await mg.graphSettled();
  const start = Date.now();
  while ((FileSystem._objects_to_send.size > 0 || FileSystem._sending_data) && Date.now() - start < 30000) await sleep(20);
  await sleep(150);
  return refused.concat(await mg.graphSettled());
};
const child = async (node, relation, wanted) => (await node.getChildren(relation)).find((n) => name(n) === wanted);

const scenarios = {
  /** the twin, built as a program does today: connect, build at once (the hub is not known yet), store */
  async build() {
    const conn = spinalCore.connect(url);
    const layoutAtFirst = mg.graphLayout();
    const graph = new SpinalGraph('twin');
    const context = new SpinalContext('spatial', 'geographicContext');
    await graph.addContext(context);
    const building = new SpinalNode('building', 'geographicBuilding', new Model({ area: 1200 }));
    // (the four relation types of the library: a hub that keeps its nodes takes them all, and keeps none)
    await context.addChildInContext(building, 'hasBuilding', 'PtrLst', context);
    for (let f = 0; f < 3; f++) {
      const floor = new SpinalNode(`floor${f}`, 'geographicFloor');
      await building.addChildInContext(floor, 'hasFloor', 'LstPtr', context);
      for (let r = 0; r < 4; r++) {
        const room = new SpinalNode(`room${f}${r}`, 'geographicRoom');
        await floor.addChildInContext(room, 'hasRoom', 'Ref', context);
      }
    }
    // a relation past what a node lists (the hub of the test lists 16 children)
    const big = new SpinalNode('big', 'geographicZone');
    await building.addChildInContext(big, 'hasZone', 'PtrLst', context);
    for (let i = 0; i < arg.big; i++) {
      const equipment = new SpinalNode(`eq${String(i).padStart(3, '0')}`, 'BIMObject');
      if (i % 2 === 0) await big.addChildInContext(equipment, 'hasBimObject', 'LstPtrLst', context);
      else await big.addChild(equipment, 'hasBimObject', 'LstPtrLst');
    }
    // a second context over the same rooms, and a relation outside any context
    const groups = new SpinalContext('groups', 'groupContext');
    await graph.addContext(groups);
    const group = new SpinalNode('group', 'group');
    await groups.addChildInContext(group, 'hasGroup', 'PtrLst', groups);
    const floor0 = await child(building, 'hasFloor', 'floor0');
    for (const room of await floor0.getChildren('hasRoom')) await group.addChildInContext(room, 'groupHasRoom', 'LstPtr', groups);
    await building.addChild(new SpinalNode('note', 'note'), 'hasNote', 'Ref');
    await store(conn, graph, PATH);
    const refused = await flushed();
    return { layoutAtFirst, layout: graph.getLayout(), refused: refused.length, ids: { building: building.getId().get(), big: big.getId().get(), group: group.getId().get() } };
  },

  /** another program reads the twin with the calls of today */
  async read() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const out = { layout: mg.graphLayout(), classes: [graph.constructor.name] };
    const contexts = await graph.getChildren();
    out.contexts = names(contexts);
    const spatial = contexts.find((c) => name(c) === 'spatial');
    const groups = contexts.find((c) => name(c) === 'groups');
    out.classes.push(spatial.constructor.name);
    out.spatialIsContext = spatial instanceof SpinalContext && spatial instanceof SpinalNode;
    const building = (await spatial.getChildrenInContext(spatial))[0];
    out.classes.push(building.constructor.name);
    out.attributeNames = building._attribute_names.slice();
    // the relation past what a node lists, before the program holds its children
    const big = await child(building, 'hasZone', 'big');
    const hasBim = big._getRelation('hasBimObject');
    out.big = { nb: big.getNbChildren(), relationNb: hasBim.getNbChildren(), type: hasBim.getType() };
    out.big.syncIdsBefore = await errorOf(() => hasBim.getChildrenIds());
    out.big.nodeSyncIdsBefore = await errorOf(() => big.getChildrenIds());
    if (out.layout === 'native') {
      out.big.listed = hasBim.isListed();
      const page = await mg.childrenPage(big, 'hasBimObject', 20, 5);
      out.big.page = { total: page.total, names: names(page.nodes), ids: page.ids.length };
      out.big.idsAsync = (await hasBim.getChildrenIdsAsync()).length;
      const made = FileSystem._models.size;
      out.big.count = hasBim.getNbChildren();
      out.big.nothingLoadedForCount = FileSystem._models.size === made;
    }
    out.walk = [];
    for await (const node of spatial.visitChildrenInContext(spatial)) out.walk.push(name(node));
    out.findRooms = names(await spatial.findInContextByType(spatial, 'geographicRoom')).sort();
    out.find = names(await building.find(['hasFloor', 'hasRoom'], (n) => n.getType().get() === 'geographicRoom')).sort();
    // relations: names, the type answered, the id of the relation as a model of the hub (its dynamic id)
    out.relationNames = building.getRelationNames().sort();
    const hasFloor = building._getRelation('hasFloor');
    const hasBuilding = spatial._getRelation('hasBuilding');
    out.relationTypes = { hasFloor: hasFloor.getType(), hasBuilding: hasBuilding.getType() };
    out.relationDynamicId = hasFloor._server_id;
    out.relationIdIsText = typeof hasFloor.getId().get() === 'string' && hasFloor.getId().get().length > 0;
    out.relationInstanceOf = {
      PtrLst: hasFloor instanceof SpinalRelationPtrLst, LstPtr: hasFloor instanceof SpinalRelationLstPtr,
      Ref: hasFloor instanceof SpinalRelationRef, LstPtrLst: hasFloor instanceof SpinalRelationLstPtrLst,
    };
    out.relationParent = name(await hasFloor.getParent());
    // the type given to a call is not needed to find the relation
    out.childrenByType = {
      PtrLst: !!(building.children.PtrLst && building.children.PtrLst.hasFloor),
      LstPtr: !!(building.children.LstPtr && building.children.LstPtr.hasFloor),
      getElement: !!building.children.getElement('LstPtr') && !!building.children.getElement('LstPtr').getElement('hasFloor'),
    };
    out.floors = names(await building.getChildren('hasFloor'));
    out.floorIds = hasFloor.getChildrenIds().length;
    out.idsThroughInternals = hasFloor instanceof SpinalRelationPtrLst ? hasFloor.children.info.ids.length : hasFloor.children.length;
    out.hasRelation = [building.hasRelation('hasFloor'), building.hasRelation('nothing'), building.hasRelations(['hasFloor', 'hasZone'])];
    out.nbChildren = building.getNbChildren();
    // element
    const element = await building.getElement();
    out.element = element.area.get();
    out.elementThroughPointer = (await building.element.load()).area.get();
    out.elementPointerValue = building.element.ptr.data.value === element._server_id;
    // parents, and parents within a context
    const floor0 = await child(building, 'hasFloor', 'floor0');
    const room = await child(floor0, 'hasRoom', 'room00');
    out.roomParents = names(await room.getParents()).sort();
    out.roomParentsHasRoom = names(await room.getParents('hasRoom'));
    out.roomParentsInSpatial = names(await room.getParentsInContext(spatial));
    out.roomParentsInGroups = names(await room.getParentsInContext(groups));
    out.buildingParentsInSpatial = names(await building.getParentsInContext(spatial));
    out.buildingParents = names(await building.getParents());
    out.parentsKeys = room.parents.keys().sort();
    const pointer = room.parents.getElement('hasRoom')[0];
    out.parentThroughPointer = name(await (await pointer.load()).getParent());
    out.parentThroughPtr = name(await (await pointer.ptr.load()).parent.ptr.load());
    // contexts
    out.roomContextIds = room.getContextIds().length;
    out.roomInSpatial = [room.belongsToContext(spatial), room.belongsToContext(groups), building.belongsToContext(groups)];
    out.contextIdsSet = [room.contextIds.has(spatial.getId().get()), room.contextIds.has('nothing'), Object.keys(room.contextIds.get()).length, room.contextIds._attribute_names.length];
    out.relationContexts = [hasFloor.belongsToContext(spatial), hasFloor.belongsToContext(groups), hasFloor.getContextIds().length];
    out.inContext = names(await building.getChildrenInContext(groups));
    // the calls of the 2.5.x line on a relation: no argument is every child, in order (not listed by the hub here)
    const noArg = await hasBim.getChildren();
    out.big.relationNoArg = { n: noArg.length, first: names(noArg.slice(0, 2)), last: names(noArg.slice(-1)) };
    out.big.relationInContext = (await hasBim.getChildrenInContext(spatial)).length;
    const all = await big.getChildren('hasBimObject');
    out.big.children = all.length;
    out.big.first = names(all.slice(0, 3));
    out.big.last = names(all.slice(-2));
    out.big.inContext = (await big.getChildrenInContext(spatial)).length;
    out.big.syncIdsAfter = hasBim.getChildrenIds().length;
    out.big.reverse = names((await hasBim.getChildren(0, true)).slice(0, 2));
    out.big.offset = names((await hasBim.getChildren(arg.big - 3, false)));
    // a node by its static id, asked to the hub
    if (out.layout === 'native') {
      const found = await mg.nodesByStaticId([arg.ids.group, 'nothing', arg.ids.big]);
      out.byStaticId = found.map((list) => names(list));
    } else {
      out.byStaticIdError = await errorOf(() => mg.nodesByStaticId([arg.ids.group]));
    }
    out.findByIdOnHub = name(await graph.findByIdOnHub(arg.ids.group, []).catch(() => ({ getName: () => ({ get: () => 'error' }) })) || { getName: () => ({ get: () => 'none' }) });
    return out;
  },

  /** adds children to floor1 with addChild, as another program does the same */
  async adder() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const spatial = (await graph.getChildren()).find((c) => name(c) === 'spatial');
    const building = (await spatial.getChildren())[0];
    const floor = await child(building, 'hasFloor', 'floor1');
    await floor.getChildren('hasRoom');
    while (Date.now() < arg.at) await sleep(1);
    for (let i = 0; i < arg.count; i++) {
      await floor.addChildInContext(new SpinalNode(`${arg.tag}-${i}`, 'geographicRoom'), 'hasRoom', 'Ref', spatial);
    }
    const refused = await flushed();
    // what the other program added comes to this one
    const start = Date.now();
    while (floor.getNbChildren() < arg.total && Date.now() - start < 15000) await sleep(50);
    return { refused: refused.length, nb: floor.getNbChildren(), layout: floor.getLayout() };
  },

  /** adds the node `note` (a node of the hub, the same for both programs) to the relation hasRoom of floor2 */
  async same() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const spatial = (await graph.getChildren()).find((c) => name(c) === 'spatial');
    const building = (await spatial.getChildren())[0];
    const floor = await child(building, 'hasFloor', 'floor2');
    const note = (await building.getChildren('hasNote'))[0];
    await floor.getChildren('hasRoom');
    while (Date.now() < arg.at) await sleep(1);
    const first = await errorOf(() => floor.addChild(note, 'hasRoom', 'Ref'));
    // the same child again: refused here, at once, as always
    const second = await errorOf(() => floor.addChild(note, 'hasRoom', 'Ref'));
    const refused = await flushed();
    await sleep(1500);
    const children = await floor.getChildren('hasRoom');
    return { first, second, refused: refused.map((r) => String(r.error && r.error.message).slice(0, 60)), notes: children.filter((n) => name(n) === 'note').length, nb: floor.getNbChildren() };
  },

  /** removals, the element, the contexts: what a program changes, read back by the next program */
  async change() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const contexts = await graph.getChildren();
    const spatial = contexts.find((c) => name(c) === 'spatial');
    const groups = contexts.find((c) => name(c) === 'groups');
    const building = (await spatial.getChildren())[0];
    const floor0 = await child(building, 'hasFloor', 'floor0');
    const rooms = await floor0.getChildren('hasRoom');
    const out = {};
    await floor0.removeChild(rooms[0], 'hasRoom', 'Ref');
    out.notAChild = await errorOf(() => floor0.removeChild(rooms[0], 'hasRoom', 'Ref'));
    await floor0.removeChildren([rooms[1], rooms[2]], 'hasRoom', 'Ref');
    out.noRelation = await errorOf(() => floor0.removeChildren([], 'nothing', 'Ref'));
    const group = (await groups.getChildren())[0];
    await group.removeRelation('groupHasRoom', 'LstPtr');
    out.groupRelations = group.getRelationNames();
    const floor2 = await child(building, 'hasFloor', 'floor2');
    await floor2.removeFromGraph();
    // the element: replaced through the attribute, as programs do
    const note = (await building.getChildren('hasNote'))[0];
    note.add_attr('element', new SpinalNodePointer(new Model({ text: 'hello' })));
    const element = await building.getElement();
    element.area.set(1500);
    // contexts by id
    rooms[3].removeContextId(groups.getId().get());
    note.addContextId(groups.getId().get());
    note.addContextId('a-context-that-is-no-node');
    out.refused = (await flushed()).length;
    return out;
  },

  async after() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const contexts = await graph.getChildren();
    const spatial = contexts.find((c) => name(c) === 'spatial');
    const groups = contexts.find((c) => name(c) === 'groups');
    const building = (await spatial.getChildren())[0];
    const floors = await building.getChildren('hasFloor');
    const floor0 = floors.find((f) => name(f) === 'floor0');
    const rooms = await floor0.getChildren('hasRoom');
    const group = (await groups.getChildren())[0];
    const note = (await building.getChildren('hasNote'))[0];
    return {
      floors: names(floors), rooms: names(rooms), groupRelations: group.getRelationNames(), groupChildren: group.getNbChildren(),
      roomParents: names(await rooms[0].getParents()), roomContexts: rooms[0].getContextIds().length,
      noteElement: (await note.getElement()).text.get(), area: (await building.getElement()).area.get(),
      noteInGroups: note.belongsToContext(groups), noteContexts: note.getContextIds().length,
    };
  },

  /** a connection given the session another request opened (a page after its sign-in): the graph is loaded at once */
  async session() {
    const session = (await post(`U 168 ${password} S 0 E `)).match(/_session_num = '([^']+)'/)[1];
    const conn = spinalCore.connectWithSessionId(`http://127.0.0.1:${port}/`, session);
    const graph = await spinalCore.load(conn, PATH);
    const contexts = await graph.getChildren();
    const spatial = contexts.find((c) => name(c) === 'spatial');
    const building = (await spatial.getChildren())[0];
    const added = await building.addChild(new SpinalNode('late', 'note'), 'hasNote', 'Ref');
    const refused = await flushed();
    return { graph: graph.constructor.name, layout: graph.getLayout(), contexts: names(contexts), floors: names(await building.getChildren('hasFloor')),
      notes: names(await building.getChildren('hasNote')), addedLayout: added.getLayout(), refused: refused.length };
  },

  /** follows hasNote of the building (onChildren): the change of another program, then one of its own */
  async watchNotes() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const spatial = (await graph.getChildren()).find((c) => name(c) === 'spatial');
    const building = (await spatial.getChildren())[0];
    await building.getChildren('hasNote');
    const events = [];
    const all = [];
    const stop = building.onChildren('hasNote', (e) =>
      events.push({ relation: e.relation, added: e.added, removed: e.removed, count: e.count, local: e.local, listed: e.listed, layout: e.layout }));
    const stopAll = building.onChildren((e) => all.push(e.relation));
    console.log('WATCHING');
    const start = Date.now();
    while (!events.some((e) => !e.local) && Date.now() - start < 30000) await sleep(20);
    const mine = new SpinalNode('mine', 'note');
    await building.addChild(mine, 'hasNote', 'Ref');
    const refused = await flushed();
    await sleep(500);
    stop();
    stopAll();
    await building.removeChild(mine, 'hasNote', 'Ref');
    await flushed();
    await sleep(300);
    return { events, all, mine: mine.getId().get(), refused: refused.length, layout: building.getLayout() };
  },

  /** adds a note to the building at arg.at */
  async addNote() {
    const conn = spinalCore.connect(url);
    const graph = await spinalCore.load(conn, PATH);
    const spatial = (await graph.getChildren()).find((c) => name(c) === 'spatial');
    const building = (await spatial.getChildren())[0];
    while (Date.now() < arg.at) await sleep(5);
    const theirs = new SpinalNode('theirs', 'note');
    await building.addChild(theirs, 'hasNote', 'Ref');
    const refused = await flushed();
    return { theirs: theirs.getId().get(), refused: refused.length };
  },

  /** a node of arg.n children (PtrLst), alone at /__users__/admin/held */
  async heldBuild() {
    const conn = spinalCore.connect(url);
    await mg.graphReady(conn);
    const many = new SpinalNode('many', 'geographicFloor');
    for (let i = 0; i < arg.n; i++) await many.addChild(new SpinalNode(`kid${i}`, 'geographicRoom'), 'hasRoom', 'PtrLst');
    await store(conn, many, '/__users__/admin/held');
    const refused = await flushed();
    return { layout: mg.graphLayout(), refused: refused.length };
  },

  /**
   * the ids of the children asked arg.calls times (as the graph service does for each ref it fills), with half of
   * the children held, then all: time taken and hub requests sent while asking
   */
  async heldRead() {
    const { HubConnection } = require('../dist/FileSystem/HubConnection');
    let requests = 0;
    const request = HubConnection.prototype.request;
    HubConnection.prototype.request = function (...args) {
      requests++;
      return request.apply(this, args);
    };
    const conn = spinalCore.connect(url);
    await mg.graphReady(conn);
    const many = await spinalCore.load(conn, '/__users__/admin/held');
    const rel = many._getRelation('hasRoom');
    const ask = () => {
      const before = requests;
      const start = process.hrtime.bigint();
      let answer;
      for (let i = 0; i < arg.calls; i++) {
        try {
          answer = many.getChildrenIds().length;
        } catch (error) {
          answer = error.code;
        }
      }
      return { answer, ms: Number(process.hrtime.bigint() - start) / 1e6, requests: requests - before };
    };
    const none = ask();
    const half = await rel.getChildren(arg.n / 2);
    const someHeld = { ...ask(), held: half.length };
    const all = await many.getChildren('hasRoom');
    const allHeld = { ...ask(), held: all.length };
    return { layout: many.getLayout(), listed: rel.isListed(), none, someHeld, allHeld };
  },
};

(async () => {
  const result = await scenarios[scenario]();
  console.log(`RESULT ${JSON.stringify(result)}`);
  process.exit(0);
})().catch((error) => {
  console.log(`RESULT ${JSON.stringify({ failed: String(error && error.stack ? error.stack : error).slice(0, 600) })}`);
  process.exit(1);
});
