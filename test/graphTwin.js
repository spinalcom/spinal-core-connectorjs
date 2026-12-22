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

// A graph shaped as spinal-model-graph writes it (nodes, contexts, the four relation kinds), described in plain
// objects, written as models of the connector, and walked with the rules of spinal-model-graph (visitChildren /
// visitChildrenInContext): what graphSearch.test.js compares the hub's find_nodes with.

const { Model, Lst, Ptr, Pbr } = require('..');

let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list) => list[Math.floor(random() * list.length)];
const hex = (n) => Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');

class Node {
  constructor(name, type, info = {}) {
    Object.assign(this, { name, type, info, id: `${hex(8)}-${hex(4)}-${hex(4)}-${hex(12)}`, contexts: [], rels: new Map() });
  }
  add(child, rel, kind = 'LstPtr', context) {
    if (!this.rels.has(kind)) this.rels.set(kind, new Map());
    const rels = this.rels.get(kind);
    if (!rels.has(rel)) rels.set(rel, { name: rel, kind, children: [], contexts: [] });
    const r = rels.get(rel);
    r.children.push(child);
    if (context) {
      if (!r.contexts.includes(context.id)) r.contexts.push(context.id);
      if (!child.contexts.includes(context.id)) child.contexts.push(context.id);
    }
    return child;
  }
}

function twin() {
  seed = 7;
  const graph = new Node('Graphe', 'graph');
  const spatial = graph.add(new Node('Spatial', 'geographicContext'), 'hasContext', 'Ref');
  const network = graph.add(new Node('Réseau', 'Network'), 'hasContext', 'Ref');
  const out = { graph, spatial, network, rooms: [], endpoints: [], bims: [] };
  let dbid = 100;
  for (let b = 0; b < 2; b++) {
    const building = spatial.add(new Node(`Bâtiment ${b}`, 'geographicBuilding'), 'hasGeographicBuilding', 'PtrLst', spatial);
    for (let f = 0; f < 3; f++) {
      const floor = building.add(new Node(`Étage ${b}${f}`, 'geographicFloor'), 'hasGeographicFloor', 'PtrLst', spatial);
      for (let r = 0; r < 8; r++) {
        const label = pick(['Salle de réunion', 'Bureau', 'SALLE TECHNIQUE', 'Œil-de-bœuf']);
        const room = floor.add(new Node(`${label} ${b}${f}${r}`, 'geographicRoom'), 'hasGeographicRoom', pick(['PtrLst', 'LstPtr']), spatial);
        out.rooms.push(room);
        const bim = room.add(new Node(`Mur ${++dbid}`, 'BIMObject', { dbid, bimFileId: `file-${b}` }), 'hasBimObject', 'LstPtr');
        out.bims.push(bim);
      }
    }
  }
  for (let d = 0; d < 3; d++) {
    const device = network.add(new Node(`Automate ${d}`, 'BmsDevice'), 'hasBmsDevice', 'LstPtrLst', network);
    for (let e = 0; e < 10; e++) {
      const label = pick(['Température', 'TEMPÉRATURE ambiante', 'Humidité', 'CO2']);
      const ep = device.add(new Node(`${label} ${d}-${e}`, 'BmsEndpoint', { dbid: e % 4, active: e % 2 === 1 }), 'hasBmsEndpoint',
        'LstPtrLst', network);
      out.endpoints.push(ep);
      if (e % 4 === 0) out.rooms[(d * 7 + e) % out.rooms.length].add(ep, 'hasBmsEndpoint', 'LstPtr');
    }
  }
  return out;
}

function all(root) {
  const seen = new Set([root]);
  const order = [root];
  for (let i = 0; i < order.length; i++) {
    for (const rels of order[i].rels.values())
      for (const r of rels.values())
        for (const c of r.children)
          if (!seen.has(c)) {
            seen.add(c);
            order.push(c);
          }
  }
  return order;
}

/** the models of the connector for the graph (a SpinalNodePointer is { ptr, info }); node.model set */
function toModels(root) {
  const nodes = all(root);
  const pointer = (target, pbr = false) => new Model({ ptr: pbr ? new Pbr(target) : new Ptr(target), info: new Model() });
  for (const n of nodes) {
    n.model = new Model();
    n.model.add_attr({
      info: new Model({ name: n.name, type: n.type, id: n.id, ...n.info }),
      parents: new Model(),
      children: new Model(),
      contextIds: new Model(),
    });
    for (const c of n.contexts) n.model.contextIds.add_attr(c, 0);
  }
  for (const n of nodes) {
    for (const [kind, rels] of n.rels) {
      const byName = new Model();
      for (const r of rels.values()) {
        let children;
        const models = r.children.map((c) => c.model);
        if (kind === 'Ref') children = new Lst(models);
        else if (kind === 'LstPtr') children = new Lst(models.map((m) => pointer(m)));
        else if (kind === 'PtrLst') children = pointer(new Lst(models));
        else {
          children = new Lst();
          for (let i = 0; i < models.length; i += 3) children.push(pointer(new Lst(models.slice(i, i + 3))));
        }
        const contextIds = new Model();
        for (const c of r.contexts) contextIds.add_attr(c, 0);
        const relation = new Model();
        relation.add_attr({ name: r.name, id: `rel-${r.name}-${n.id}`, parent: pointer(n.model, true), contextIds, children });
        byName.add_attr(r.name, relation);
      }
      n.model.children.add_attr(kind, byName);
    }
  }
  return root.model;
}

/** the walk of spinal-model-graph with the filters of the query of find_nodes: { nodes, truncated } */
function walk(root, q) {
  const ctx = q.context && typeof q.context === 'object' ? q.context.id : q.context;
  const list = (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);
  const rels = list(q.relations);
  const types = list(q.types);
  const limit = q.limit ?? 10000;
  const maxDepth = q.maxDepth ?? Infinity;
  const match = (n) => {
    if (types && !types.includes(n.type)) return false;
    if (q.id !== undefined && n.id !== q.id) return false;
    if (q.name !== undefined) {
      const name = typeof q.name === 'string' ? { equals: q.name } : q.name;
      const ci = !!name.caseInsensitive;
      const have = ci ? n.name.toLowerCase() : n.name;
      if (name.equals !== undefined && have !== (ci ? name.equals.toLowerCase() : name.equals)) return false;
      if (name.contains !== undefined && !have.includes(ci ? name.contains.toLowerCase() : name.contains)) return false;
    }
    for (const k in q.info || {}) if (n.info[k] !== q.info[k]) return false;
    return true;
  };
  const seen = new Set([root]);
  const queue = [[root, 0]];
  const found = [];
  while (queue.length) {
    const [n, depth] = queue.shift();
    if (match(n)) {
      found.push(n);
      if (q.id !== undefined) return { nodes: found, truncated: false };
    }
    const full = found.length >= limit;
    if (depth >= maxDepth) {
      if (full) return { nodes: found, truncated: queue.length > 0 };
      continue;
    }
    for (const relsOfKind of n.rels.values())
      for (const r of relsOfKind.values()) {
        if (rels && !rels.includes(r.name)) continue;
        if (ctx && !r.contexts.includes(ctx)) continue;
        for (const c of r.children) {
          if (ctx && !c.contexts.includes(ctx)) continue;
          if (seen.has(c)) continue;
          seen.add(c);
          if (full) return { nodes: found, truncated: true };
          queue.push([c, depth + 1]);
        }
      }
    if (full) return { nodes: found, truncated: queue.length > 0 };
  }
  return { nodes: found, truncated: false };
}

module.exports = { Node, twin, toModels, walk, all };
