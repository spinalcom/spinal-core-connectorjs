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

// What SpinalNode, SpinalContext and SpinalGraph do when the node is a node of the hub (GraphNode, SpinalHub 4.7.0
// alpha, a converted hub): the links are kept by the hub, read from what it sent and changed by its commands (one
// small command per change, nothing loaded for it). The objects of this file give those links the shape programs
// know: the relation (NativeRelation, with the methods of the relation classes), node.children (a map of maps of
// relations), node.parents (a map of lists of pointers to relations), node.contextIds (a set), node.element (a
// pointer). None of them is a model: nothing of them is stored, they are made when asked.
//
// What differs from the classic layout, by decision:
// - a relation is its name: the type given to a call is ignored, the type asked back is PtrLst, a relation has no
//   server id (0) and its id is computed from the node and the name;
// - the children of a relation of more than 256 children (the limit of the hub, --graph-list-max) are not listed
//   with the node: the synchronous calls that need their ids throw a SpinalGraphDataError unless the program holds
//   them all, the asynchronous ones read them by page;
// - a context is a node: a context id (a text) is the static id of a context node.

import { FileSystem } from '../../FileSystem/FileSystem';
import { GraphError, HubNode, nodeInternals } from '../../graph/GraphNode';
import type { LinkRef, NodeLinks, NodeLinksRelation } from '../../graph/GraphNode';
import { Model } from '../../Models/Model';
import { Str } from '../../Models/Str';
import { RELATION_TYPE_LIST, SPINAL_RELATION_PTR_LST_TYPE } from '../constants';
import { madeNow, SpinalGraphDataError, track } from '../layout';

const I = nodeInternals;

/** the classes this file needs at run time (set by their own files: no import cycle) */
export const runtime: { SpinalNode: any; SpinalContext: any } = {
  SpinalNode: undefined,
  SpinalContext: undefined,
};

/** children read from the hub by page, for the relations that are not listed with their node */
export const CHILDREN_PAGE = 10000;

type Node = any;

/** the node is a node of the hub (it has the links the hub keeps), not a model with attributes */
export function isNative(node: any): boolean {
  return node != null && node._gn !== undefined;
}

function links(node: Node): NodeLinks {
  return I.links(node);
}

/** a node the program creates is a node of the hub from now on */
export function markNative(node: Node): void {
  I.links(node);
  if (isContext(node)) contextNodes.add(node);
}

/** the model of a reference when the program holds it */
function held(ref: LinkRef | 0): any {
  if (ref === 0) return undefined;
  const model: any = typeof ref === 'number' ? FileSystem._models.get(ref) : ref;
  return model === undefined || model._hub_stand_in === true ? undefined : model;
}

function describe(node: Node): string {
  const id = node != null ? node._server_id : undefined;
  return `node ${typeof id === 'number' && I.isReal(id) ? id : '(new)'}`;
}

function isContext(context: any): boolean {
  return context instanceof runtime.SpinalContext;
}

/** the error the classes always gave for a refusal of the hub, when they had one */
function asLibraryError(error: any): any {
  if (error instanceof GraphError && error.status === 1) {
    const twice: any = new Error('Cannot add a child twice to the same relation.');
    twice.status = 1;
    twice.local = error.local;
    return twice;
  }
  return error;
}

// ------------------------------------------------------------------------------------------------- contexts

// A node names its contexts by server id; programs name them by static id (the text of info.id). The contexts a
// node names are loaded when the node arrives (a context is a small node, and there are few), so that the
// synchronous calls of the classes (getContextIds, hasContextId, node.contextIds) answer for any node a call of
// this library gave. A call made before they came throws a SpinalGraphDataError('context-not-loaded').

const contextNodes = new Set<any>();
const contextsAsked = new Set<number>();
const contextsGone = new Set<number>();
let contextsBatch: number[] | null = null;
let contextsLoading: Promise<void> = Promise.resolve();
let contextsPending = 0;
/** the context ids (static) being added to a node while the hub is asked which node each is */
const contextsAdding = new WeakMap<object, Set<string>>();

export function registerContext(context: any): void {
  contextNodes.add(context);
}

function wantContext(ref: LinkRef | 0): void {
  if (ref === 0) return;
  const key = I.norm(ref);
  if (typeof key !== 'number') return;
  if (contextsAsked.has(key) || FileSystem._models.get(key) !== undefined) return;
  contextsAsked.add(key);
  if (contextsBatch === null) {
    const batch: number[] = (contextsBatch = []);
    contextsPending++;
    const run = async (): Promise<void> => {
      // (after the answer that named them is applied)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      contextsBatch = null;
      try {
        const fs = I.theFs();
        if (!fs) return;
        const models: any[] = await fs.load_ptrs(batch);
        for (let i = 0; i < batch.length; i++) {
          if (models[i] === undefined) contextsGone.add(batch[i]);
          else if (isContext(models[i])) contextNodes.add(models[i]);
        }
      } catch (error) {
        for (const id of batch) contextsAsked.delete(id);
      } finally {
        contextsPending--;
      }
    };
    contextsLoading = contextsLoading.then(run, run);
  }
  contextsBatch.push(key);
}

/** the contexts the nodes received so far name are in the program */
export async function contextsReady(): Promise<void> {
  while (contextsPending > 0) await contextsLoading;
}

I.onNode = (node: HubNode): void => {
  const st = links(node);
  for (const ref of st.contexts) wantContext(ref);
  st.rels.forEach((rel) => {
    for (const ref of rel.contexts) wantContext(ref);
  });
  if (isContext(node)) contextNodes.add(node);
};

/** the static id of a context a node names; undefined: the hub has it no more */
function contextStaticId(ref: LinkRef): string | undefined {
  const id = I.staticIdOf(ref);
  if (id !== undefined) return id;
  const key = I.norm(ref);
  if (typeof key === 'number' && contextsGone.has(key)) return undefined;
  wantContext(ref);
  throw new SpinalGraphDataError(
    'context-not-loaded',
    'a context of the node is not loaded yet: the ids of the contexts of a node are known once its contexts are ' +
      'in the program (await ensureContextsLoaded(), or get the node through a call of the library)'
  );
}

function staticIdsOf(refs: LinkRef[], adding?: Set<string>): string[] {
  const out: string[] = [];
  for (const ref of refs) {
    const id = contextStaticId(ref);
    if (id !== undefined) out.push(id);
  }
  if (adding !== undefined) adding.forEach((id) => out.indexOf(id) < 0 && out.push(id));
  return out;
}

/** the context node of a static id, among the contexts the program holds */
function heldContext(id: string, among?: LinkRef[]): any {
  if (among !== undefined) {
    for (const ref of among) if (I.staticIdOf(ref) === id) return held(ref) || ref;
  }
  for (const context of contextNodes) {
    const info = context.info;
    if (info != null && info.id != null && info.id.get() === id) return context;
  }
  return undefined;
}

/**
 * Puts a node (or a relation of it) in the context of that static id. The context is found among those the program
 * holds, else asked to the hub by its static id (the id counts as added meanwhile). An id no node has is dropped,
 * with a warning: on a hub that keeps its nodes a context is a node.
 */
function addContextByStaticId(node: Node, relation: string | undefined, id: string): void {
  const key: object = relation === undefined ? node : relationOf(node, relation);
  const send = (context: any): void => {
    track(
      I.op(node, relation === undefined ? { kind: 'c', contexts: [context] } : { kind: 'C', relation, contexts: [context] }),
      `${describe(node)}: context ${id} added`
    );
  };
  const known = heldContext(id);
  if (known !== undefined) return send(known);
  let adding = contextsAdding.get(key);
  if (adding === undefined) contextsAdding.set(key, (adding = new Set()));
  adding.add(id);
  const pending = adding;
  track(
    I.byStaticId([id], true).then(
      (found: any[][]) => {
        pending.delete(id);
        const nodes = found[0] || [];
        const context = nodes.find((n) => isContext(n)) || nodes[0];
        if (context === undefined) {
          console.warn(`[model-graph] ${describe(node)}: the context id "${id}" names no node of the hub: not added`);
          return;
        }
        if (isContext(context)) contextNodes.add(context);
        send(context);
      },
      (error: any) => {
        pending.delete(id);
        throw error;
      }
    ),
    `${describe(node)}: context ${id} looked up`
  );
}

export function nodeAddContextId(node: Node, id: string): boolean {
  if (nodeHasContextId(node, id)) return false;
  addContextByStaticId(node, undefined, id);
  return true;
}

export function nodeHasContextId(node: Node, id: string): boolean {
  const adding = contextsAdding.get(node);
  if (adding !== undefined && adding.has(id)) return true;
  for (const ref of links(node).contexts) if (contextStaticId(ref) === id) return true;
  return false;
}

export function nodeRemoveContextId(node: Node, id: string): boolean {
  const adding = contextsAdding.get(node);
  if (adding !== undefined) adding.delete(id);
  const refs = links(node).contexts.filter((ref) => contextStaticId(ref) === id);
  if (refs.length === 0) return false;
  track(I.op(node, { kind: 'd', contexts: refs as any[] }), `${describe(node)}: context ${id} removed`);
  return true;
}

export function nodeContextIds(node: Node): string[] {
  return staticIdsOf(links(node).contexts, contextsAdding.get(node));
}

export function nodeBelongsToContext(node: Node, context: any): boolean {
  if (isContext(context)) contextNodes.add(context);
  for (const ref of links(node).contexts) if (I.same(ref, context)) return true;
  // (a context of the other layout, or one being added by its id)
  const adding = contextsAdding.get(node);
  if (adding !== undefined && context.info != null && adding.has(context.info.id.get())) return true;
  return false;
}

/**
 * The contexts of these nodes are in the program: getContextIds(), hasContextId() and node.contextIds answer. Needed
 * only for a node the program got without this library (FileSystem._objects, a load by server id).
 */
export async function ensureContextsLoaded(nodes: any | any[]): Promise<void> {
  for (const node of Array.isArray(nodes) ? nodes : [nodes]) {
    if (!isNative(node)) continue;
    const st = links(node);
    for (const ref of st.contexts) wantContext(ref);
    st.rels.forEach((rel) => {
      for (const ref of rel.contexts) wantContext(ref);
    });
  }
  await contextsReady();
}

// ------------------------------------------------------------------------------------------------- relation

/** the id of a relation: the one a hub converted back to models gives it (GraphNodeConvert.cpp, relation_id) */
function relationId(node: Node, name: string): string {
  const mask = BigInt('0xffffffffffffffff');
  const prime = BigInt('0x100000001b3');
  let h = BigInt('0xcbf29ce484222325');
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(name) : Array.from(name, (c) => c.charCodeAt(0) & 255);
  for (let i = 0; i < bytes.length; i++) h = ((h ^ BigInt(bytes[i])) * prime) & mask;
  const id = typeof node._server_id === 'number' ? node._server_id : 0;
  return `SpinalRelation-${id.toString(16)}-${h.toString(16)}`;
}

const relations = new WeakMap<object, Map<string, NativeRelation>>();

/** the relation object of a name of a node (one object per relation, kept with the node) */
export function relationOf(node: Node, name: string): NativeRelation {
  let byName = relations.get(node);
  if (byName === undefined) relations.set(node, (byName = new Map()));
  let relation = byName.get(name);
  if (relation === undefined) byName.set(name, (relation = new NativeRelation(node, name)));
  return relation;
}

/** the children of a listed relation, loaded in one request when the program lacks some */
async function loadListed(node: Node, rel: NodeLinksRelation): Promise<any[]> {
  const refs = rel.children as LinkRef[];
  const out: any[] = new Array(refs.length);
  let missing = false;
  for (let i = 0; i < refs.length; i++) {
    const child = I.nodeOf(refs[i]);
    if (child === undefined) {
      missing = true;
      break;
    }
    out[i] = child;
  }
  if (!missing) return out;
  const page = await I.children(node, rel.name, {});
  await contextsReady();
  return page.nodes || [];
}

/**
 * A relation of a node kept by the hub in the node: the methods of the relation classes (SpinalRelationRef / LstPtr
 * / PtrLst / LstPtrLst), over the commands of the hub. It is a SpinalRelationPtrLst for `instanceof`.
 */
/** the ids of the children held of a relation (I.childrenHeldKept), made once for each array of nodes */
const heldIds = new WeakMap<any[], string[]>();

export class NativeRelation {
  /** a relation is no model of the hub: it has no server id (the dynamicId of a relation is 0) */
  public readonly _server_id: number = 0;
  public isInUpgradeProcess?: Promise<any>;
  private _nameStr?: Str;
  private _idStr?: Str;

  constructor(public _node: Node, public _name: string) {}

  /** what the node holds of it; undefined when the node has no such relation (removed, or not made yet) */
  _rel(): NodeLinksRelation | undefined {
    return links(this._node).rels.get(this._name);
  }

  get name(): Str {
    if (this._nameStr === undefined) this._nameStr = new Str(this._name);
    return this._nameStr;
  }

  get id(): Str {
    const id = relationId(this._node, this._name);
    if (this._idStr === undefined || this._idStr.get() !== id) this._idStr = new Str(id);
    return this._idStr;
  }

  /** as the pointer of a relation to its node */
  get parent(): any {
    const node = this._node;
    const load = (callback?: (model: any) => void): Promise<any> => {
      if (typeof callback === 'function') callback(node);
      return Promise.resolve(node);
    };
    return {
      load: (): Promise<any> => Promise.resolve(node),
      ptr: { data: { value: node._server_id, model: node }, load },
      info: { pointedId: node.info.id, pointedType: node.info.type },
      getId: (): Str => node.getId(),
      getType: (): Str => node.getType(),
      unset: (): void => {},
    };
  }

  /** the context ids of the relation, as its SpinalMap (the keys are the ids) */
  get contextIds(): any {
    return idsView(
      () => this.getContextIds(),
      (id) => this.addContextId(id),
      (id) => this.removeContextId(id)
    );
  }

  /** what the attribute children of the relation classes is read for: the count, the ids, the nodes */
  get children(): any {
    const self = this;
    return {
      get length(): number {
        return self.getNbChildren();
      },
      info: {
        get ids(): any[] {
          return self.getChildrenIds().map((id) => ({ get: (): string => id, toString: (): string => id }));
        },
      },
      load: (callback?: (nodes: any[]) => void): Promise<any[]> => {
        const res = self.getChildren(0, false);
        if (typeof callback === 'function') res.then(callback);
        return res;
      },
    };
  }

  getId(): Str {
    return this.id;
  }

  getName(): Str {
    return this.name;
  }

  getType(): string {
    return SPINAL_RELATION_PTR_LST_TYPE;
  }

  getParent(): Promise<any> {
    return Promise.resolve(this._node);
  }

  bind(f: any, onchange_construction?: boolean): any {
    return this._node.bind(f, onchange_construction);
  }

  unbind(f: any): void {
    this._node.unbind(f);
  }

  addContextId(id: string): void {
    if (typeof id !== 'string') throw new TypeError('id must be a string');
    if (this.getContextIds().indexOf(id) >= 0) return;
    addContextByStaticId(this._node, this._name, id);
  }

  getContextIds(): string[] {
    const rel = this._rel();
    return staticIdsOf(rel === undefined ? [] : rel.contexts, contextsAdding.get(this));
  }

  belongsToContext(context: any): boolean {
    if (!isContext(context)) throw new TypeError('context must be a SpinalContext');
    const rel = this._rel();
    if (rel !== undefined) for (const ref of rel.contexts) if (I.same(ref, context)) return true;
    const adding = contextsAdding.get(this);
    return adding !== undefined && adding.has(context.info.id.get());
  }

  removeContextId(id: string): void {
    if (typeof id !== 'string') throw new TypeError('id must be a string');
    const adding = contextsAdding.get(this);
    if (adding !== undefined) adding.delete(id);
    const rel = this._rel();
    if (rel === undefined) return;
    const refs = rel.contexts.filter((ref) => contextStaticId(ref) === id);
    if (refs.length === 0) return;
    track(
      I.op(this._node, { kind: 'D', relation: this._name, contexts: refs as any[] }),
      `${describe(this._node)}: context ${id} removed from the relation ${this._name}`
    );
  }

  getNbChildren(): number {
    const rel = this._rel();
    return rel === undefined ? 0 : rel.count;
  }

  /** the children are listed with the node (a relation of at most 256 children, the limit of the hub) */
  isListed(): boolean {
    const rel = this._rel();
    return rel === undefined || rel.children !== null;
  }

  /**
   * info.id of each child. From the node for a listed relation; for a longer one, from the children when the
   * program holds them all (after getChildren()), else a SpinalGraphDataError('children-not-listed'): use
   * getChildrenIdsAsync(), getChildren() or the pages of the hub.
   */
  getChildrenIds(): string[] {
    const rel = this._rel();
    if (rel === undefined) return [];
    if (rel.children === null) {
      // (fewer nodes held than the count: not all, known without reading them; asked again and again by a program, as
      // the graph service does for each ref, the reading was the cost)
      if (I.childrenHeldAtMost(this._node) >= rel.count) {
        // (the same array of nodes while they hold: their ids are made once)
        const kids = I.childrenHeldKept(this._node, this._name);
        if (kids.length === rel.count) {
          let ids = heldIds.get(kids);
          if (ids === undefined) heldIds.set(kids, (ids = kids.map((kid) => I.staticIdOf(kid) || '')));
          return ids.slice();
        }
      }
      throw new SpinalGraphDataError(
        'children-not-listed',
        `the relation "${this._name}" has ${rel.count} children: over the limit of the hub (256, --graph-list-max) ` +
          'their ids do not come with the node. Use getChildrenIdsAsync(), getChildren(), or getNbChildren() for the count'
      );
    }
    const res: string[] = new Array(rel.children.length);
    for (let i = 0; i < res.length; i++) {
      const id = I.staticIdOf(rel.children[i]);
      res[i] = id !== undefined ? id : rel.statics[i] || '';
    }
    return res;
  }

  /** info.id of each child, read on the hub when they are not listed with the node (nothing is loaded) */
  async getChildrenIdsAsync(): Promise<string[]> {
    const rel = this._rel();
    if (rel === undefined) return [];
    if (rel.children !== null) return this.getChildrenIds();
    const out: string[] = [];
    for (let at = 0; ; ) {
      const page = await I.children(this._node, this._name, { offset: at, limit: 100000, staticIds: true, idsOnly: true });
      if (page.staticIds) for (const id of page.staticIds) out.push(id);
      at += page.ids.length;
      if (page.ids.length === 0 || at >= page.total) break;
    }
    return out;
  }

  hasId(id: string): boolean {
    return this.getChildrenIds().indexOf(id) >= 0;
  }

  async *getChildrenGen(
    offset: number = 0,
    reverse: boolean = false,
    context?: any,
    counter: number = 0
  ): AsyncGenerator<any, void, unknown> {
    if (context && !isContext(context)) throw new TypeError('context must be a SpinalContext');
    const rel = this._rel();
    if (rel === undefined) return;
    const realOffset = Math.max(0, offset - counter);
    if (realOffset >= rel.count) return;
    if (rel.children !== null) {
      const children = await loadListed(this._node, rel);
      if (reverse) {
        for (let i = children.length - 1 - realOffset; i >= 0; i -= 1) {
          const child = children[i];
          if (context && !child.belongsToContext(context)) continue;
          yield child;
        }
      } else {
        for (let i = realOffset; i < children.length; i += 1) {
          const child = children[i];
          if (context && !child.belongsToContext(context)) continue;
          yield child;
        }
      }
      return;
    }
    // not listed: by page, where they are on the hub
    if (reverse) {
      let end = rel.count - realOffset;
      while (end > 0) {
        const start = Math.max(0, end - CHILDREN_PAGE);
        const page = await I.children(this._node, this._name, { offset: start, limit: end - start });
        await contextsReady();
        const nodes = page.nodes || [];
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
          if (context && !(nodes[i] as any).belongsToContext(context)) continue;
          yield nodes[i];
        }
        end = start;
      }
      return;
    }
    for (let at = realOffset; ; ) {
      const page = await I.children(this._node, this._name, { offset: at, limit: CHILDREN_PAGE });
      await contextsReady();
      for (const child of page.nodes || []) {
        if (context && !(child as any).belongsToContext(context)) continue;
        yield child;
      }
      at += page.ids.length;
      if (page.ids.length === 0 || at >= page.total) break;
    }
  }

  /** without argument every child in order, as the 2.5.x line answered */
  async getChildren(offset: number = 0, reverse: boolean = false, context?: any, counter: number = 0): Promise<any[]> {
    const results: any[] = [];
    for await (const node of this.getChildrenGen(offset, reverse, context, counter)) results.push(node);
    return results;
  }

  /** the children that are in the context (the 2.5.x method, kept) */
  async getChildrenInContext(context: any): Promise<any[]> {
    if (!isContext(context)) throw new TypeError('context must be a SpinalContext');
    return this.getChildren(0, false, context);
  }

  async addChild(node: any): Promise<any> {
    return addChild(this._node, this._name, node, null, Error);
  }

  /** the node is a child: known from the node when the relation is listed, else from the child when it is held */
  _has(node: any): boolean {
    const rel = this._rel();
    if (rel === undefined) return false;
    if (rel.children !== null) return I.relHas(rel, node);
    if (!isNative(node)) return true; // (not known here: the hub tells)
    for (const link of links(node).parents) {
      if (link.relation === this._name && I.same(link.id, this._node)) return true;
    }
    return false;
  }

  async removeChild(node: any): Promise<void> {
    if (!(node instanceof Model) || !this._has(node)) throw Error('The node is not a child');
    const made = I.op(this._node, { kind: 'x', relation: this._name, children: [node as any] });
    track(made, `${describe(this._node)}: a child removed from ${this._name}`);
    await madeNow(made);
  }

  /**
   * Without nodes, every child. With nodes: those that are children are removed, then an error is thrown when one was
   * none (as the relation classes do, but SpinalRelationPtrLst, which passed such a node over in silence).
   */
  async removeChildren(nodesToDelete: any[] = []): Promise<void> {
    if (!Array.isArray(nodesToDelete)) throw new TypeError('node must be an array');
    const rel = this._rel();
    const node = this._node;
    const name = this._name;
    if (nodesToDelete.length > 0) {
      const children = nodesToDelete.filter((n) => n instanceof Model && rel !== undefined && this._has(n));
      if (children.length > 0) {
        const made = I.op(node, { kind: 'x', relation: name, children: children as any[] });
        track(made, `${describe(node)}: children removed from ${name}`);
        await madeNow(made);
      }
      if (children.length !== nodesToDelete.length) throw Error('Could not remove all nodes');
      return;
    }
    if (rel === undefined) return;
    if (rel.count === 0) return;
    if (rel.children !== null) {
      const made = I.op(node, { kind: 'x', relation: name, children: rel.children.slice() as any[] });
      track(made, `${describe(node)}: every child removed from ${name}`);
      return madeNow(made);
    }
    // a relation that is not listed: removed and made again, empty, in its contexts
    const contexts = rel.contexts.slice() as any[];
    const removed = I.op(node, { kind: 'r', relation: name });
    track(removed, `${describe(node)}: every child removed from ${name}`);
    await madeNow(removed);
    const again = I.op(node, { kind: 'm', relation: name, context: contexts.length > 0 ? contexts[0] : null });
    track(again, `${describe(node)}: relation ${name} made again`);
    if (contexts.length > 1) {
      track(I.op(node, { kind: 'C', relation: name, contexts: contexts.slice(1) }), `${describe(node)}: contexts of ${name}`);
    }
    return madeNow(again);
  }

  /** the relation is removed from its node: its children lose this parent */
  async removeFromGraph(): Promise<void> {
    if (this._rel() === undefined) return;
    const made = I.op(this._node, { kind: 'r', relation: this._name });
    track(made, `${describe(this._node)}: relation ${this._name} removed`);
    await madeNow(made);
  }

  async _removeFromParent(): Promise<void> {
    return this.removeFromGraph();
  }

  /** the lists of a SpinalRelationLstPtrLst packed again: nothing to pack here */
  async restructureChildren(): Promise<void> {}
}

/** `x instanceof SpinalRelationPtrLst` (and BaseSpinalRelation) stays true for the relation of a node of the hub */
export function isNativeRelation(x: any, type?: string): boolean {
  return x instanceof NativeRelation && (type === undefined || type === SPINAL_RELATION_PTR_LST_TYPE);
}

// ------------------------------------------------------------------------------------- what a node does, natively

export function checkType(relationType: unknown): void {
  // (given for the classic layout, checked as it was, and not used)
  if (relationType !== undefined && !(<readonly string[]>RELATION_TYPE_LIST).includes(relationType as string)) {
    throw new Error('Unknown relationType');
  }
}

/**
 * A child added to a relation of a node: one command, nothing loaded. Returns once the change is made here and on
 * its way; the answer of the hub is followed by graphSettled().
 */
export async function addChild(
  parent: Node,
  relationName: string,
  node: any,
  context: any,
  ErrorClass: ErrorConstructor
): Promise<any> {
  const SpinalNode = runtime.SpinalNode;
  if (!(node instanceof Model)) {
    throw new ErrorClass('Cannot add a child witch is not an instance of SpinalNode or Model.');
  }
  const child: any = node instanceof SpinalNode ? node : new SpinalNode(undefined, undefined, node);
  if (!isNative(child)) toNative(child);
  // refused here as the classes always did: the node, or a node of the same id, is in the relation
  const rel = links(parent).rels.get(relationName);
  if (rel !== undefined && rel.children !== null) {
    const id = child.info != null && child.info.id != null ? child.info.id.get() : '';
    let twice = I.relHas(rel, child);
    for (let i = 0; !twice && id !== '' && i < rel.children.length; i++) {
      const known = I.staticIdOf(rel.children[i]);
      twice = (known !== undefined ? known : rel.statics[i]) === id;
    }
    if (twice) throw new Error('Cannot add a child twice to the same relation.');
  }
  const made = I.op(parent, { kind: 'a', relation: relationName, context: context || null, children: [child] });
  track(made.catch((error) => Promise.reject(asLibraryError(error))), `${describe(parent)}: a child added to ${relationName}`);
  try {
    await madeNow(made);
  } catch (error) {
    throw asLibraryError(error);
  }
  return child;
}

/** `new SpinalRelationPtrLst(node, name)` (or another relation class) on a node of the hub: the relation of that
 * name of the node, made empty when the node has none */
export function relationMade(node: Node, name: string): NativeRelation {
  if (!links(node).rels.has(name)) {
    track(I.op(node, { kind: 'm', relation: name }), `${describe(node)}: relation ${name} made`);
  }
  return relationOf(node, name);
}

/** `new SpinalNodePointer(relation)` for the relation of a node of the hub: as a pointer of node.parents */
export function pointerToRelation(relation: NativeRelation): ParentPointerView {
  return new ParentPointerView(undefined, { relation: relation._name, id: relation._node });
}

export function getRelation(node: Node, name: string): NativeRelation | undefined {
  return links(node).rels.has(name) ? relationOf(node, name) : undefined;
}

export function createRelation(node: Node, name: string, relationType: string): NativeRelation {
  if (typeof name !== 'string') throw new TypeError('name must be a string');
  checkType(relationType);
  if (!links(node).rels.has(name)) {
    track(I.op(node, { kind: 'm', relation: name }), `${describe(node)}: relation ${name} made`);
  }
  return relationOf(node, name);
}

export function relationNames(node: Node): string[] {
  return Array.from(links(node).rels.keys());
}

export function hasRelation(node: Node, name: string): boolean {
  return links(node).rels.has(name);
}

export function nbChildren(node: Node): number {
  let count = 0;
  links(node).rels.forEach((rel) => (count += rel.count));
  return count;
}

export function childrenIds(node: Node): string[] {
  const out: string[] = [];
  for (const name of links(node).rels.keys()) {
    for (const id of relationOf(node, name).getChildrenIds()) out.push(id);
  }
  return out;
}

/** the relations of a node that a search by names keeps (strings and regular expressions), in a context or not */
export function validRelations(node: Node, relationNames: (string | RegExp)[], context?: any): NativeRelation[] {
  const out: NativeRelation[] = [];
  links(node).rels.forEach((rel, name) => {
    let keep = relationNames.length === 0;
    for (let i = 0; !keep && i < relationNames.length; i++) {
      const search = relationNames[i];
      keep = typeof search === 'string' ? name === search : !!name.match(search);
    }
    if (!keep) return;
    if (context) {
      let inContext = false;
      for (const ref of rel.contexts) inContext = inContext || I.same(ref, context);
      if (!inContext) return;
    }
    out.push(relationOf(node, name));
  });
  return out;
}

/**
 * The children of these nodes the program lacks are asked in one request (the listed relations kept by the names
 * and the context), so that a walk makes one request per level and not one per node.
 */
export async function preloadChildren(nodes: Node[], relationNames: (string | RegExp)[], context?: any): Promise<void> {
  const asked: Promise<unknown>[] = [];
  for (const node of nodes) {
    if (!isNative(node)) continue;
    for (const relation of validRelations(node, relationNames, context)) {
      const rel = relation._rel();
      if (rel === undefined || rel.children === null || rel.count === 0) continue;
      let missing = false;
      for (let i = 0; !missing && i < rel.children.length; i++) missing = I.nodeOf(rel.children[i]) === undefined;
      if (missing) asked.push(I.children(node, rel.name, {}).catch((): void => undefined));
    }
  }
  if (asked.length > 0) {
    await Promise.all(asked);
    await contextsReady();
  }
}

function matches(name: string, relationNames: (string | RegExp)[]): boolean {
  if (relationNames.length === 0) return true;
  for (const search of relationNames) {
    if (typeof search === 'string' ? name === search : !!name.match(search)) return true;
  }
  return false;
}

/** the parents of a node, one per link, in the order of the relation names then of the links (as node.parents) */
export async function getParents(node: Node, relationNames: (string | RegExp)[], context?: any): Promise<any[]> {
  const all = links(node).parents;
  const names: string[] = [];
  for (const link of all) if (names.indexOf(link.relation) < 0) names.push(link.relation);
  const kept: { relation: string; id: LinkRef }[] = [];
  for (const name of names) {
    if (!matches(name, relationNames)) continue;
    for (const link of all) if (link.relation === name) kept.push(link);
  }
  if (kept.length === 0) return [];
  const refs: LinkRef[] = [];
  for (const link of kept) if (I.indexOfRef(refs, link.id) < 0) refs.push(link.id);
  await I.loadNodes(refs);
  await contextsReady();
  const out: any[] = [];
  for (const link of kept) {
    const parent: any = I.nodeOf(link.id);
    if (parent === undefined) continue;
    if (context) {
      const relation = getRelation(parent, link.relation);
      if (relation === undefined || !relation.belongsToContext(context)) continue;
      if (parent.belongsToContext(context) === false) continue;
    }
    out.push(parent);
  }
  return out;
}

export function removeFromGraph(node: Node): Promise<void> {
  const made = I.op(node, { kind: 'g' });
  track(made, `${describe(node)}: taken out of the graph`);
  return madeNow(made);
}

/** the node is taken out of the relations of its parents (they need not be loaded) */
export function removeFromParents(node: Node): Promise<void> {
  const made: Promise<unknown>[] = [];
  for (const link of links(node).parents.slice()) {
    const one = I.op(link.id as any, { kind: 'x', relation: link.relation, children: [node] });
    track(one, `${describe(node)}: taken out of the relation ${link.relation} of a parent`);
    made.push(madeNow(one));
  }
  return Promise.all(made).then((): void => undefined);
}

/** every relation of the node is removed: its children lose this parent */
export function removeRelations(node: Node): Promise<void> {
  const made: Promise<unknown>[] = [];
  for (const name of relationNames(node)) {
    const one = I.op(node, { kind: 'r', relation: name });
    track(one, `${describe(node)}: relation ${name} removed`);
    made.push(madeNow(one));
  }
  return Promise.all(made).then((): void => undefined);
}

/** what _addParent / _removeParent are given: a relation of this file, or a pointer of node.parents */
function parentOf(relation: any): { node: any; name: string } | undefined {
  if (relation instanceof NativeRelation) return { node: relation._node, name: relation._name };
  if (relation instanceof ParentPointerView) return { node: relation._link.id, name: relation._link.relation };
  return undefined;
}

/** the node is taken out of that relation of its parent (the parent needs not be loaded) */
export function removeParent(node: Node, relation: any): void {
  const parent = parentOf(relation);
  if (parent === undefined) return;
  track(
    I.op(parent.node, { kind: 'x', relation: parent.name, children: [node] }),
    `${describe(node)}: taken out of the relation ${parent.name} of its parent`
  );
}

/** the node is put in that relation of a parent */
export function addParent(node: Node, relation: any): void {
  const parent = parentOf(relation);
  if (parent === undefined) throw new TypeError('the relation must be a relation of a node of the hub');
  track(
    I.op(parent.node, { kind: 'a', relation: parent.name, children: [node] }),
    `${describe(node)}: added to the relation ${parent.name} of a parent`
  );
}

// ------------------------------------------------------------------------------------------------- element

function modelOfPointer(value: any): any {
  if (value == null) return null;
  if (value instanceof ElementPointerView) return value._ref() || null;
  if (value instanceof Model) {
    const ptr: any = (value as any).ptr;
    // a SpinalNodePointer: what it points to
    if (ptr != null && ptr.data != null && ModelIsPointer(value)) {
      if (ptr.data.model) return ptr.data.model;
      return typeof ptr.data.value === 'number' && ptr.data.value !== 0 ? ptr.data.value : null;
    }
    return value;
  }
  throw new TypeError('The pointed value must be a Model');
}

function ModelIsPointer(value: any): boolean {
  const name = value.constructor != null ? value.constructor.name : '';
  return name === 'SpinalNodePointer' || (value._attribute_names.length <= 2 && value._attribute_names.indexOf('ptr') >= 0);
}

export function setElement(node: Node, value: any): void {
  const model = modelOfPointer(value);
  track(I.op(node, { kind: 'e', model }), `${describe(node)}: element set`);
}

export function hasElement(node: Node): boolean {
  return links(node).element !== 0;
}

export async function loadElement(node: Node): Promise<any> {
  const element = links(node).element;
  if (element === 0) return undefined;
  const here = held(element);
  if (here !== undefined) return here;
  return I.loadModel(element as number);
}

/** the element of a node, as its SpinalNodePointer */
export class ElementPointerView {
  constructor(private _node: Node) {}

  _ref(): LinkRef | 0 {
    return links(this._node).element;
  }

  /** as the Ptr of the pointer: data.value is the server id of the element, data.model the element when new */
  get ptr(): any {
    const ref = this._ref();
    const model = held(ref);
    const self = this;
    return {
      data: {
        value: typeof ref === 'number' ? ref : model !== undefined && typeof model._server_id === 'number' ? model._server_id : 0,
        model: typeof ref === 'number' ? undefined : model,
      },
      load: (callback?: (model: any, error?: boolean) => void): Promise<any> => {
        const res = self.load();
        if (typeof callback === 'function') {
          res.then(
            (m) => callback(m, false),
            () => callback(undefined, true)
          );
        }
        return res;
      },
      set: (model: any): void => {
        if (model instanceof Model) self.setElement(model);
        else self.unset();
      },
    };
  }

  get info(): any {
    const el: any = held(this._ref());
    if (el instanceof runtime.SpinalNode) return { pointedId: el.getId(), pointedType: el.getType() };
    return {};
  }

  setElement(element: any): void {
    if (!(element instanceof Model)) throw new TypeError('The pointed value must be a Model');
    setElement(this._node, element);
  }

  load(): Promise<any> {
    return loadElement(this._node);
  }

  unset(): void {
    setElement(this._node, null);
  }

  getId(): Str {
    return this.info.pointedId;
  }

  getType(): Str {
    return this.info.pointedType;
  }
}

// ------------------------------------------------------------------------------------------- views of a node

/** a map with the methods of SpinalMap over keys and values computed when asked; the keys are properties too */
function makeMap<V>(
  keys: string[],
  value: (key: string) => V,
  write?: { set?: (key: string, value: any) => void; delete?: (key: string) => void },
  aliases?: string[]
): any {
  const map: any = Object.create(MAP_METHODS);
  Object.defineProperty(map, '_attribute_names', { value: keys, enumerable: false });
  Object.defineProperty(map, '_write', { value: write, enumerable: false });
  for (const key of keys) {
    Object.defineProperty(map, key, { get: () => value(key), enumerable: true, configurable: true });
  }
  if (aliases !== undefined) {
    Object.defineProperty(map, '_aliases', { value: aliases, enumerable: false });
    for (const key of aliases) {
      if (keys.indexOf(key) < 0) Object.defineProperty(map, key, { get: () => value(key), enumerable: false, configurable: true });
    }
  }
  return map;
}

const MAP_METHODS: any = {
  has(key: string): boolean {
    if (typeof key !== 'string') throw new TypeError('The key must be a string');
    return this._attribute_names.includes(key) || (this._aliases !== undefined && this._aliases.includes(key));
  },
  hasKey(): boolean {
    return this._attribute_names.length > 0;
  },
  keys(): string[] {
    return this._attribute_names.slice();
  },
  getElement(key: string): any {
    return this.has(key) ? this[key] : undefined;
  },
  entries(): [string, any][] {
    return this._attribute_names.map((key: string): [string, any] => [key, this[key]]);
  },
  forEach(fun: (value: any, key: string) => void): void {
    if (typeof fun !== 'function') throw new TypeError('The callback must be a function');
    for (const key of this._attribute_names) fun(this[key], key);
  },
  setElement(key: string, value: any): void {
    if (typeof key !== 'string') throw new TypeError('The key must be a string');
    if (value === undefined) throw new TypeError('The value must be defined');
    if (!this._write || !this._write.set) throw new Error('This map of a node of the hub is read only: use the methods of the node');
    this._write.set(key, value);
  },
  delete(key: string): void {
    if (!this.has(key)) throw Error("The key doesn't exist");
    if (!this._write || !this._write.delete) throw new Error('This map of a node of the hub is read only: use the methods of the node');
    this._write.delete(key);
  },
  get(): any {
    const res: any = {};
    for (const key of this._attribute_names) res[key] = this[key];
    return res;
  },
  *[Symbol.iterator](): IterableIterator<[string, any]> {
    for (const key of this._attribute_names) yield [key, this[key]];
  },
};

const ZERO = Object.freeze({
  get: (): number => 0,
  toString: (): string => '0',
  valueOf: (): number => 0,
});

/** ids (texts) as a SpinalSet / a SpinalMap of Val: each id is a property, with the methods of both */
function idsView(read: () => string[], add: (id: string) => void, remove: (id: string) => void): any {
  const ids = read();
  const view: any = Object.create(IDS_METHODS);
  Object.defineProperty(view, '_attribute_names', { value: ids, enumerable: false });
  Object.defineProperty(view, '_io', { value: { add, remove }, enumerable: false });
  for (const id of ids) Object.defineProperty(view, id, { value: ZERO, enumerable: true, configurable: true });
  return view;
}

const IDS_METHODS: any = {
  add(value: string): void {
    if (typeof value !== 'string') throw new TypeError('The value must be a string');
    this._io.add(value);
  },
  setElement(key: string): void {
    if (typeof key !== 'string') throw new TypeError('The key must be a string');
    this._io.add(key);
  },
  has(value: string): boolean {
    if (typeof value !== 'string') throw new TypeError('The value must be a string');
    return this._attribute_names.indexOf(value) >= 0;
  },
  hasKey(): boolean {
    return this._attribute_names.length > 0;
  },
  getElement(key: string): any {
    return this._attribute_names.indexOf(key) >= 0 ? ZERO : undefined;
  },
  values(): string[] {
    return this._attribute_names.slice();
  },
  keys(): string[] {
    return this._attribute_names.slice();
  },
  entries(): [string, any][] {
    return this._attribute_names.map((id: string): [string, any] => [id, ZERO]);
  },
  delete(value: string): void {
    if (this._attribute_names.indexOf(value) < 0) throw Error("The value doesn't exist");
    this._io.remove(value);
  },
  clear(): void {
    for (const id of this._attribute_names) this._io.remove(id);
  },
  size(): number {
    return this._attribute_names.length;
  },
  get(): any {
    const res: any = {};
    for (const id of this._attribute_names) res[id] = 0;
    return res;
  },
  forEach(fun: (value: string, index: number) => void): void {
    if (typeof fun !== 'function') throw new TypeError('The callback must be a function');
    const values = this.values();
    for (let i = 0; i < values.length; i += 1) fun(values[i], i);
  },
  *[Symbol.iterator](): IterableIterator<string> {
    for (const value of this._attribute_names) yield value;
  },
};

/** the context ids of a node, as its SpinalSet */
export function contextIdsView(node: Node): any {
  return idsView(
    () => nodeContextIds(node),
    (id) => {
      nodeAddContextId(node, id);
    },
    (id) => {
      nodeRemoveContextId(node, id);
    }
  );
}

/**
 * The relations of a node by type then name, as node.children. There is one type, PtrLst; the three other type names
 * give the same map (not listed among the keys), so that code reading node.children.Ref or .LstPtr finds the relation.
 */
export function childrenView(node: Node): any {
  const names = relationNames(node);
  const inner = (): any =>
    makeMap(names, (name: string) => getRelation(node, name), {
      delete: (name: string) => {
        track(I.op(node, { kind: 'r', relation: name }), `${describe(node)}: relation ${name} removed`);
      },
    });
  if (names.length === 0) return makeMap([], inner);
  return makeMap([SPINAL_RELATION_PTR_LST_TYPE], inner, undefined, RELATION_TYPE_LIST.slice());
}

/** the relations of a node by name, as node.children.<type> */
export function childrenTypeView(node: Node): any {
  const names = relationNames(node);
  return makeMap(names, (name: string) => getRelation(node, name), {
    delete: (name: string) => {
      track(I.op(node, { kind: 'r', relation: name }), `${describe(node)}: relation ${name} removed`);
    },
  });
}

/** one parent of a node, as the SpinalNodePointer to the relation of the parent */
export class ParentPointerView {
  constructor(public _node: Node, public _link: { relation: string; id: LinkRef }) {}

  /** the relation of the parent node that has the node as a child (the parent is loaded if need be) */
  async load(): Promise<any> {
    const nodes = await I.loadNodes([this._link.id]);
    if (nodes.length === 0) throw new Error('The parent node is not on the hub');
    await contextsReady();
    return relationOf(nodes[0], this._link.relation);
  }

  get ptr(): any {
    const self = this;
    const id = I.idNow(this._link.id);
    return {
      data: { value: id },
      load: (callback?: (model: any, error?: boolean) => void): Promise<any> => {
        const res = self.load();
        if (typeof callback === 'function') {
          res.then(
            (m) => callback(m, false),
            () => callback(undefined, true)
          );
        }
        return res;
      },
    };
  }

  /** the id of the relation (computed from the parent and the name) */
  getId(): Str {
    const parent: any = held(this._link.id) || { _server_id: I.idNow(this._link.id) };
    return new Str(relationId(parent, this._link.relation));
  }

  getType(): Str {
    return new Str(SPINAL_RELATION_PTR_LST_TYPE);
  }

  get info(): any {
    return { pointedId: this.getId(), pointedType: this.getType() };
  }
}

/** the parents of a node by relation name, as node.parents (lists of pointers to relations) */
export function parentsView(node: Node): any {
  const parents = links(node).parents;
  const names: string[] = [];
  for (const link of parents) if (names.indexOf(link.relation) < 0) names.push(link.relation);
  const lists: { [name: string]: ParentPointerView[] } = {};
  return makeMap(names, (name: string) => {
    if (lists[name] === undefined) {
      lists[name] = parents.filter((link) => link.relation === name).map((link) => new ParentPointerView(node, link));
    }
    return lists[name];
  });
}

// ---------------------------------------------------------------- a classic node not stored yet, made a hub node

/** the node of a pointer of the classic layout, when it is in memory */
function pointed(pointer: any): any {
  const ptr = pointer != null ? pointer.ptr : undefined;
  if (ptr == null || ptr.data == null) return undefined;
  if (ptr.data.model) return ptr.data.model;
  const id = ptr.data.value;
  if (typeof id !== 'number' || id === 0) return undefined;
  return FileSystem._models.get(id) || (FileSystem as any)._tmp_objects[id];
}

/** the children of a relation of the classic layout that is in memory (a relation not stored yet) */
function classicChildren(relation: any): any[] | undefined {
  const out: any[] = [];
  const kids = relation.children;
  if (kids == null) return out;
  switch (relation.getType()) {
    case 'Ref':
      for (let i = 0; i < kids.length; i++) out.push(kids[i]);
      return out;
    case 'LstPtr':
      for (let i = 0; i < kids.length; i++) {
        const child = pointed(kids[i]);
        if (child === undefined) return undefined;
        out.push(child);
      }
      return out;
    case 'PtrLst': {
      const list = pointed(kids);
      if (list === undefined) return undefined;
      for (let i = 0; i < list.length; i++) out.push(list[i]);
      return out;
    }
    case 'LstPtrLst':
      for (let i = 0; i < kids.length; i++) {
        const list = pointed(kids[i]);
        if (list === undefined) return undefined;
        for (let j = 0; j < list.length; j++) out.push(list[j]);
      }
      return out;
    default:
      return undefined;
  }
}

function isStored(model: any): boolean {
  return typeof model._server_id === 'number' && I.isReal(model._server_id);
}

/**
 * A node of the classic layout that the hub does not have yet (created before the program knew its hub keeps nodes)
 * becomes a node of the hub, with the nodes it leads to: its relations, contexts and element are made again as
 * links, its structure models are dropped. Throws for a node the hub already has as models.
 */
export function toNative(start: Node): void {
  if (isNative(start)) return;
  const SpinalNode = runtime.SpinalNode;
  const found: any[] = [];
  const seen = new Set<any>();
  const stack: any[] = [start];
  interface Plan {
    node: any;
    element: any;
    contexts: string[];
    rels: { name: string; contexts: string[]; children: any[] }[];
  }
  const plans: Plan[] = [];
  while (stack.length > 0) {
    const node = stack.pop();
    if (seen.has(node) || isNative(node)) continue;
    seen.add(node);
    if (isStored(node)) {
      throw new Error(
        'a node the hub holds as a model with attributes (classic layout) cannot be linked to a node of the hub: ' +
          'the hub must be converted as a whole (spinalhub --convert-graph to-native)'
      );
    }
    const plan: Plan = { node, element: null, contexts: [], rels: [] };
    if (node.element != null) plan.element = pointed(node.element) || null;
    if (node.contextIds != null) plan.contexts = node.contextIds.values();
    if (node.children != null) {
      for (const [, byName] of node.children) {
        for (const [name, relation] of byName) {
          const kids = classicChildren(relation);
          if (kids === undefined) throw new Error('the children of a relation of a new node are not in memory');
          let rel = plan.rels.find((r) => r.name === name);
          if (rel === undefined) plan.rels.push((rel = { name, contexts: [], children: [] }));
          for (const id of relation.getContextIds()) if (rel.contexts.indexOf(id) < 0) rel.contexts.push(id);
          for (const kid of kids) {
            if (!(kid instanceof SpinalNode)) throw new Error('a child of a relation of a new node is no node');
            if (rel.children.indexOf(kid) < 0) rel.children.push(kid);
            stack.push(kid);
          }
        }
      }
    }
    // its parents that are new nodes too: they hold it
    if (node.parents != null) {
      for (const [, list] of node.parents) {
        for (let i = 0; i < list.length; i++) {
          const relation = pointed(list[i]);
          const parent = relation != null ? pointed(relation.parent) : undefined;
          if (parent instanceof SpinalNode && !isNative(parent) && !isStored(parent)) stack.push(parent);
        }
      }
    }
    plans.push(plan);
    found.push(node);
  }
  // the structure models go; from here the nodes are nodes of the hub
  const sig = FileSystem._sig_server;
  FileSystem._sig_server = false;
  try {
    for (const node of found) {
      for (const name of ['parents', 'children', 'contextIds', 'element']) {
        if (Object.prototype.hasOwnProperty.call(node, name)) node.rem_attr(name, false);
      }
      links(node);
      if (isContext(node)) contextNodes.add(node);
    }
  } finally {
    FileSystem._sig_server = sig;
  }
  const byStatic = new Map<string, any>();
  for (const node of found) if (node.info != null && node.info.id != null) byStatic.set(node.info.id.get(), node);
  const contextOf = (id: string): any => byStatic.get(id) || heldContext(id);
  for (const plan of plans) {
    const node = plan.node;
    if (plan.element !== null) setElement(node, plan.element);
    for (const rel of plan.rels) {
      const contexts = rel.contexts.map(contextOf).filter((c) => c !== undefined);
      if (rel.children.length > 0) {
        track(I.op(node, { kind: 'a', relation: rel.name, children: rel.children }), `${describe(node)}: relation ${rel.name}`);
      } else {
        track(I.op(node, { kind: 'm', relation: rel.name }), `${describe(node)}: relation ${rel.name}`);
      }
      if (contexts.length > 0) {
        track(I.op(node, { kind: 'C', relation: rel.name, contexts }), `${describe(node)}: contexts of ${rel.name}`);
      }
    }
    const contexts = plan.contexts.map(contextOf).filter((c) => c !== undefined);
    if (contexts.length > 0) track(I.op(node, { kind: 'c', contexts }), `${describe(node)}: contexts`);
  }
}
