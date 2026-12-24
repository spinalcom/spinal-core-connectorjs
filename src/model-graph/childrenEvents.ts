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

// SpinalNode.onChildren on both layouts. A node of the hub: the events of the connector (GraphNode.onChildren),
// with the static ids first, as this library names children. A classic node: the same events, made from the
// relation models of the node (their lists of child ids) at each round of the binds where one of them changed.

import { FileSystem } from '../FileSystem/FileSystem';
import { nodeInternals, type ChildrenEvent, type NodeRef } from '../graph/GraphNode';
import { Model } from '../Models/Model';
import { BindProcess } from '../Processes/BindProcess';
import { SPINAL_RELATION_PTR_LST_TYPE } from './constants';
import { isNative } from './Nodes/NativeNode';

/** What SpinalNode.onChildren gives, once per relation whose children changed in a round of the binds */
export interface SpinalChildrenEvent {
  /** the SpinalNode (SpinalContext, SpinalGraph) */
  node: any;
  relation: string;
  /** the type of the relation (PtrLst on a node of the hub) */
  relationType: string;
  /**
   * the static ids (info.id) of the children added, as getChildrenIds() gives them; '' for a child the program does
   * not hold in a relation of a node of the hub that is not listed (its server id is in addedServerIds).
   * undefined: not known (the hub sent the node whole: read the relation again)
   */
  added: string[] | undefined;
  removed: string[] | undefined;
  /** (a node of the hub) the server ids of the children, as the connector gives them */
  addedServerIds?: NodeRef[];
  removedServerIds?: NodeRef[];
  /** the children of the relation after the change (0 once removed) */
  count: number;
  /** always true on a classic node; on a node of the hub: the relation is listed with its node (at most 256 children) */
  listed: boolean;
  /** made by this program */
  local: boolean;
  /** (a node of the hub) a change of this program the hub refused: what it did is undone */
  refused?: boolean;
  created?: boolean;
  deleted?: boolean;
  layout: 'classic' | 'native';
}

/** node.onChildren([relation,] callback): the function that stops it */
export function watchChildren(node: any, a: unknown, b?: unknown): () => void {
  const relation = typeof a === 'function' ? undefined : a;
  const callback = (typeof a === 'function' ? a : b) as (event: SpinalChildrenEvent) => void;
  if (typeof callback !== 'function') throw new TypeError('a callback is expected');
  if (relation !== undefined && (typeof relation !== 'string' || relation.length === 0)) throw new TypeError('a relation name is expected');
  if (isNative(node)) {
    const fromHub = (e: ChildrenEvent): void => {
      const event: SpinalChildrenEvent = {
        node,
        relation: e.relation,
        relationType: SPINAL_RELATION_PTR_LST_TYPE,
        added: e.added === undefined ? undefined : e.addedStaticIds,
        removed: e.removed === undefined ? undefined : e.removedStaticIds,
        count: e.count,
        listed: e.listed,
        local: e.local,
        layout: 'native',
      };
      if (e.added !== undefined) {
        event.addedServerIds = e.added;
        event.removedServerIds = e.removed;
      }
      if (e.refused) event.refused = true;
      if (e.created) event.created = true;
      if (e.deleted) event.deleted = true;
      callback(event);
    };
    return relation === undefined ? nodeInternals.watchLinks(node, false, fromHub) : nodeInternals.watchLinks(node, false, relation, fromHub);
  }
  return watchClassic(node, relation as string | undefined, callback);
}

// ---- a classic node --------------------------------------------------------------------------------------------------

interface ClassicSub {
  relation: string | undefined;
  callback: (event: SpinalChildrenEvent) => void;
}

interface Seen {
  local: boolean;
  hub: boolean;
}

interface ClassicWatch {
  node: any;
  subs: ClassicSub[];
  // by relation name: the static ids told last (in order), the type, the relation models it was read from
  snap: Map<string, { ids: string[]; type: string; models: Model[] }>;
  // who changed each model watched since the last round (a model of the relation, or node.children)
  seen: Map<Model, Seen>;
  process: BindProcess;
}

const classicWatches = new WeakMap<object, ClassicWatch>();
const base = Model.prototype as any;

/** each change of the model (or of a model under it) is noted as made by this program or by the hub */
function noteSource(w: ClassicWatch, model: Model): void {
  if (w.seen.has(model)) return;
  w.seen.set(model, { local: false, hub: false });
  const own = Object.getPrototypeOf(model)._signal_change || base._signal_change;
  Object.defineProperty(model, '_signal_change', {
    configurable: true,
    enumerable: false,
    writable: true,
    value: function (this: Model, level?: number) {
      const seen = w.seen.get(model);
      if (seen !== undefined) {
        if (FileSystem._sig_server) seen.local = true;
        else seen.hub = true;
      }
      return own.call(this, level);
    },
  });
}

function forgetSource(model: Model): void {
  if (Object.prototype.hasOwnProperty.call(model, '_signal_change')) delete (model as any)._signal_change;
}

/** the relations of a classic node by name: their models, the type of the first, the static ids of their children */
function relationsOf(node: any): Map<string, { type: string; models: Model[] }> {
  const out = new Map<string, { type: string; models: Model[] }>();
  const children = node.children;
  if (!(children instanceof Model)) return out;
  for (const [type, relationMap] of children as any) {
    if (!(relationMap instanceof Model)) continue;
    for (const name of (relationMap as any).keys()) {
      const relation = (relationMap as any).getElement(name);
      if (!(relation instanceof Model)) continue;
      let entry = out.get(name);
      if (entry === undefined) out.set(name, (entry = { type: typeof relation.getType === 'function' ? relation.getType() : type, models: [] }));
      entry.models.push(relation);
    }
  }
  return out;
}

function idsOf(models: Model[]): string[] {
  const ids: string[] = [];
  for (const relation of models as any[]) {
    for (const id of relation.getChildrenIds()) ids.push(id);
  }
  return ids;
}

function wanted(w: ClassicWatch, name: string): boolean {
  for (const sub of w.subs) if (sub.relation === undefined || sub.relation === name) return true;
  return false;
}

function classicRound(w: ClassicWatch): void {
  if (classicWatches.get(w.node) !== w) return;
  const now = relationsOf(w.node);
  const mapSeen = w.node.children instanceof Model ? w.seen.get(w.node.children) : undefined;
  const whoOf = (models: Model[] | undefined, fallback?: Seen): boolean => {
    let local = false;
    let hub = false;
    for (const model of models || []) {
      const seen = w.seen.get(model);
      if (seen === undefined) continue;
      local = local || seen.local;
      hub = hub || seen.hub;
    }
    if (!local && !hub && fallback !== undefined) return fallback.local && !fallback.hub;
    // (a round where this program and the hub both changed the relation: told as the hub's)
    return local && !hub;
  };
  const events: SpinalChildrenEvent[] = [];
  const names: string[] = Array.from(now.keys());
  w.snap.forEach((_, name) => {
    if (!now.has(name)) names.push(name);
  });
  const next = new Map<string, { ids: string[]; type: string; models: Model[] }>();
  for (const name of names) {
    const cur = now.get(name);
    const prev = w.snap.get(name);
    if (!wanted(w, name)) {
      if (cur !== undefined) next.set(name, { ids: prev !== undefined ? prev.ids : idsOf(cur.models), type: cur.type, models: cur.models });
      continue;
    }
    if (cur === undefined) {
      events.push({
        node: w.node, relation: name, relationType: prev.type, added: [], removed: prev.ids.slice(), count: 0, listed: true,
        local: whoOf(prev.models, mapSeen), deleted: true, layout: 'classic',
      });
      continue;
    }
    // (a relation whose models are the same and did not change in this round: as it was)
    const same = prev !== undefined && prev.models.length === cur.models.length && prev.models.every((m, i) => m === cur.models[i]);
    const changed = !same || cur.models.some((m: any) => m.has_been_modified());
    const ids = changed || prev === undefined ? idsOf(cur.models) : prev.ids;
    next.set(name, { ids, type: cur.type, models: cur.models });
    for (const model of cur.models) noteSource(w, model);
    if (!changed && prev !== undefined) continue;
    // the change, as multisets of ids
    const had = new Map<string, number>();
    for (const id of prev !== undefined ? prev.ids : []) had.set(id, (had.get(id) || 0) + 1);
    const added: string[] = [];
    for (const id of ids) {
      const n = had.get(id);
      if (n) had.set(id, n - 1);
      else added.push(id);
    }
    const removed: string[] = [];
    for (const id of prev !== undefined ? prev.ids : []) {
      const n = had.get(id);
      if (!n) continue;
      had.set(id, n - 1);
      removed.push(id);
    }
    if (prev !== undefined && added.length === 0 && removed.length === 0) continue;
    const event: SpinalChildrenEvent = {
      node: w.node, relation: name, relationType: cur.type, added, removed, count: ids.length, listed: true,
      local: prev === undefined ? whoOf(undefined, mapSeen) || whoOf(cur.models) : whoOf(cur.models), layout: 'classic',
    };
    if (prev === undefined) event.created = true;
    events.push(event);
  }
  w.snap = next;
  // the models no longer under the node are not watched any more
  w.seen.forEach((_, model) => {
    if (model === w.node.children) return;
    let kept = false;
    next.forEach((entry) => (kept = kept || entry.models.indexOf(model) >= 0));
    if (!kept) {
      forgetSource(model);
      w.seen.delete(model);
    }
  });
  w.seen.forEach((seen) => {
    seen.local = false;
    seen.hub = false;
  });
  let failed: unknown[] | undefined;
  for (const event of events) {
    for (const sub of w.subs.slice()) {
      if ((sub.relation !== undefined && sub.relation !== event.relation) || w.subs.indexOf(sub) < 0) continue;
      try {
        sub.callback(event);
      } catch (error) {
        if (failed === undefined) failed = [];
        failed.push(error);
      }
    }
  }
  if (failed !== undefined) {
    for (const error of failed) {
      setTimeout((): never => {
        throw error;
      }, 0);
    }
  }
}

function watchClassic(node: any, relation: string | undefined, callback: (event: SpinalChildrenEvent) => void): () => void {
  let w = classicWatches.get(node);
  if (w === undefined) {
    const made: ClassicWatch = { node, subs: [], snap: new Map(), seen: new Map(), process: undefined as BindProcess };
    // (bound to the node: node.children, and the relations under it, signal it)
    made.process = new BindProcess(node, false, () => classicRound(made));
    if (node.children instanceof Model) noteSource(made, node.children);
    relationsOf(node).forEach((entry, name) => {
      made.snap.set(name, { ids: idsOf(entry.models), type: entry.type, models: entry.models });
      for (const model of entry.models) noteSource(made, model);
    });
    classicWatches.set(node, (w = made));
  }
  const sub: ClassicSub = { relation, callback };
  w.subs.push(sub);
  const watch = w;
  return (): void => {
    const at = watch.subs.indexOf(sub);
    if (at < 0) return;
    watch.subs.splice(at, 1);
    if (watch.subs.length > 0) return;
    node.unbind(watch.process);
    watch.seen.forEach((_, model) => forgetSource(model));
    watch.seen.clear();
    if (classicWatches.get(node) === watch) classicWatches.delete(node);
  };
}
