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


// Graph search in the hub (SpinalHub docs/feature-graph-search.md, spinal-core-connectorjs 2.8.0 find_nodes /
// load_ptrs): the query of the ...OnHub methods of SpinalNode, the predicate the client walk uses when the hub cannot
// answer, and the call to the connector.

import { Bool, FileSystem, Str, Val } from '../index';
import type { SpinalNode } from './Nodes/SpinalNode';

/** what a node must match: every field given must match (all optional) */
export interface SpinalHubQuery {
  /** info.type in this list */
  types?: string | string[];
  /** info.id equal; the search stops at the first node found */
  id?: string;
  /**
   * info.name: a text (equal) or { equals | contains, caseInsensitive }. The case folding takes the capitals of
   * ASCII, Latin-1, Latin Extended-A, Greek and Cyrillic ("température" finds "TEMPÉRATURE"), on the hub and in the
   * client walk alike
   */
  name?:
    | string
    | { equals?: string; contains?: string; caseInsensitive?: boolean };
  /**
   * up to 4 info keys and their exact values, compared as ===: a string matches a Str, a number a Val, a boolean a
   * Bool, e.g. { dbid: 1234, bimFileId: '...' }. More than 4 keys: the client walk
   */
  info?: { [key: string]: string | number | boolean };
}

export interface SpinalHubSearchOptions {
  /**
   * at most this many nodes: the first ones of the walk. Default: all of them (the hub gives at most 100,000 per
   * search: past that, the client walk)
   */
  limit?: number;
  /**
   * true (default): when the hub cannot answer (a hub or a connector without graph search, the root not on the hub
   * yet, the root not loaded by this connection, the hub's budget reached), walk the graph on the client as the
   * methods without OnHub do. false: reject with the error of the connector (a GraphSearchError) instead, or give
   * what the hub found with truncated true (searchOnHub)
   */
  fallback?: boolean;
}

export interface SpinalHubSearch extends SpinalHubQuery, SpinalHubSearchOptions {
  /**
   * follow only the relations and the children in this context (as findInContext). Not with relations: the client
   * walk ignores relation names at the contexts it meets, the hub does not
   */
  context?: import('./Nodes/SpinalContext').SpinalContext<any>;
  /**
   * relation names to follow, exact (as find); none or []: all. A RegExp: the client walk (the hub has no regular
   * expressions)
   */
  relations?: string | RegExp | (string | RegExp)[];
}

export interface SpinalHubSearchResult {
  /** the nodes found, in the order of the walk (breadth first, the root first) */
  nodes: SpinalNode<any>[];
  /** true: the hub searched; false: the client walked the graph (why says why) */
  onHub: boolean;
  /** the hub stopped before the end (only with fallback false: else the client walk completes the search) */
  truncated: boolean;
  /** the nodes the hub walked (onHub only) */
  visited?: number;
  /** why the client walked: 'regexp', 'query', 'no-connection', 'connector', 'unsupported', 'unknown', 'refused', 'budget' */
  why?: string;
}

/** the most nodes one search of the hub gives */
export const HUB_SEARCH_MAX_LIMIT = 100000;

/** the page of dataOnHub when no limit is given: the 200 items of a page of the API v2 */
export const HUB_DATA_PAGE = 200;

/**
 * the data of each node found (SpinalHub docs/feature-graph-search.md, "Node query"), with the texts and the rules of
 * the API v2 node reads of spinal-organ-api-server (getNodeData)
 */
export interface SpinalHubData {
  /** info fields: true (all), false (none), 'staticId,name,metadata.unit' (dot paths); default
   * 'staticId,name,type,color,icon,virtual,bimFileId,dbid' */
  info?: boolean | string;
  /** categorised attributes: true, false (default), 'Spatial/area,Technical' */
  attributes?: boolean | string;
  /** each attribute as { value, lastModification } */
  attributesDate?: boolean;
  /** element fields: true, false (default), dot paths */
  element?: boolean | string;
  /** parentDynamicId: the node the walk came from */
  parent?: boolean;
}

export interface SpinalHubDataSearch extends SpinalHubQuery {
  /** follow only the relations and the children in this context (as findInContext) */
  context?: import('./Nodes/SpinalContext').SpinalContext<any>;
  /** relation names to follow, exact; none: all. Not with context */
  relations?: string | string[];
  /** nodes at this depth (this node is 0) are matched but not walked further */
  maxDepth?: number;
  /** nodes nearer than this are walked, never matched: { minDepth: 1, maxDepth: 1 } the children of this node */
  minDepth?: number;
  /** what each item gives: true (the defaults) when not given */
  data?: SpinalHubData | true;
  /** the API v2 filter: { 'info.key' | 'attributes.category.label' | 'dynamicId': value or { eq, ne, gt, gte, lt,
   * lte, exists } }, ANDed, or its JSON text */
  filter?: { [field: string]: any } | string;
  /** matches skipped (after the filters) */
  offset?: number;
  /** the page: at most this many items, HUB_DATA_PAGE (200) by default, 100,000 at most */
  limit?: number;
  /** walk on past the page to count every match (matched) */
  count?: boolean;
}

export interface SpinalHubDataResult {
  /** one item per node found ({ dynamicId, parentDynamicId?, info?, attributes?, element? }), in the order of the walk */
  items: any[];
  /** their server ids */
  ids: number[];
  /** the matches met: those skipped by offset included; all of them with count unless truncated */
  matched: number;
  /** the page is full, or the hub's budget stopped the walk: there may be more from offset + items.length */
  truncated: boolean;
  /** the nodes the hub walked */
  visited: number;
}

/** the folding of the hub (GraphSearch.cpp fold): capitals of ASCII, Latin-1, Latin Extended-A, Greek, Cyrillic */
export function foldName(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    let l = c;
    if (c >= 0x41 && c <= 0x5a) l = c + 32;
    else if (
      (c >= 0xc0 && c <= 0xde && c !== 0xd7) ||
      (c >= 0x391 && c <= 0x3ab && c !== 0x3a2) ||
      (c >= 0x410 && c <= 0x42f)
    )
      l = c + 0x20;
    else if (c >= 0x400 && c <= 0x40f) l = c + 0x50;
    else if (c === 0x178) l = 0xff;
    else if (
      (c >= 0x100 && c <= 0x12f) ||
      (c >= 0x132 && c <= 0x137) ||
      (c >= 0x14a && c <= 0x177)
    )
      l = c | 1;
    else if ((c >= 0x139 && c <= 0x148) || (c >= 0x179 && c <= 0x17e))
      l = c & 1 ? c + 1 : c;
    out += l === c ? ch : String.fromCodePoint(l);
  }
  return out;
}

function list(v: string | string[] | undefined, what: string): string[] | undefined {
  if (v === undefined) return undefined;
  const arr = Array.isArray(v) ? v : [v];
  for (const s of arr) {
    if (typeof s !== 'string') throw new TypeError(`${what} must be a string or an array of strings`);
  }
  return arr;
}

/** checks the query; throws a TypeError for a query neither the hub nor the walk can run */
export function checkHubQuery(q: SpinalHubQuery): void {
  if (q === null || typeof q !== 'object') throw new TypeError('the query must be an object');
  list(q.types, 'types');
  if (q.id !== undefined && typeof q.id !== 'string') throw new TypeError('id must be a string');
  if (q.name !== undefined && typeof q.name !== 'string') {
    const n = q.name;
    if (n === null || typeof n !== 'object' || (n.equals === undefined) === (n.contains === undefined))
      throw new TypeError('name must be a string or { equals | contains, caseInsensitive }');
    const text = n.equals !== undefined ? n.equals : n.contains;
    if (typeof text !== 'string') throw new TypeError('name: equals or contains must be a string');
  }
  if (q.info !== undefined) {
    if (q.info === null || typeof q.info !== 'object') throw new TypeError('info must be an object');
    for (const key in q.info) {
      const t = typeof q.info[key];
      if (t !== 'string' && t !== 'number' && t !== 'boolean')
        throw new TypeError(`info.${key} must be a string, a number or a boolean`);
    }
  }
}

/** the predicate of the client walk for a query: the same matches as the hub's */
export function hubQueryPredicate(q: SpinalHubQuery): (node: SpinalNode<any>) => boolean {
  const types = list(q.types, 'types');
  let nameText: string | undefined;
  let nameContains = false;
  let nameFold = false;
  if (typeof q.name === 'string') nameText = q.name;
  else if (q.name) {
    nameContains = q.name.contains !== undefined;
    nameFold = q.name.caseInsensitive === true;
    nameText = nameContains ? q.name.contains : q.name.equals;
    if (nameFold) nameText = foldName(nameText!);
  }
  const infos = q.info ? Object.keys(q.info).map((k) => [k, q.info![k]] as const) : [];
  const text = (m: any): string | undefined => (m instanceof Str ? m.get() : undefined);
  return (node: SpinalNode<any>): boolean => {
    const info: any = node && node.info;
    if (!info) return false;
    if (types) {
      const t = text(info.type);
      if (t === undefined || !types.includes(t)) return false;
    }
    if (q.id !== undefined && text(info.id) !== q.id) return false;
    if (nameText !== undefined) {
      let n = text(info.name);
      if (n === undefined) return false;
      if (nameFold) n = foldName(n);
      if (nameContains ? !n.includes(nameText) : n !== nameText) return false;
    }
    for (const [key, want] of infos) {
      const m = info[key];
      if (typeof want === 'string') {
        if (text(m) !== want) return false;
      } else if (typeof want === 'number') {
        if (!(m instanceof Val) || m.get() !== want) return false;
      } else if (!(m instanceof Bool) || m.get() !== want) return false;
    }
    return true;
  };
}

/** the connection the loads of pointers go through (as Ptr.load), when its connector has graph search */
export function hubSearchConnection(): any | undefined {
  const fs: any = FileSystem.get_inst ? FileSystem.get_inst() : undefined;
  if (!fs) return undefined;
  if (typeof fs.find_nodes !== 'function' || typeof fs.load_ptrs !== 'function') return null;
  return fs;
}

/** the codes of a GraphSearchError (spinal-core-connectorjs) after which the client walk can answer */
export function isHubSearchFallback(e: any): string | undefined {
  if (!e || e.name !== 'GraphSearchError') return undefined;
  return e.code === 'unsupported' || e.code === 'unknown' || e.code === 'refused' ? e.code : undefined;
}

/**
 * the error of searchOnHub with fallback false when the hub cannot search: named GraphSearchError as the
 * connector's, code 'unsupported' (no hub search here) or 'bad-query' (a search only the client walk can run)
 */
export function hubSearchError(why: string): Error {
  const e: any = new Error(
    why === 'regexp' || why === 'query'
      ? `searchOnHub: the hub cannot run this search (${why === 'regexp' ? 'a RegExp relation name' : 'more than 4 info keys'})`
      : why === 'budget'
      ? 'searchOnHub: the hub stopped before the end of the search'
      : `searchOnHub: no graph search on the hub through this connection (${why})`
  );
  e.name = 'GraphSearchError';
  e.code = why === 'regexp' || why === 'query' ? 'bad-query' : 'unsupported';
  return e;
}

/** the nodes by type, as browseAndClassifyByType gives them */
export function classifyByType(nodes: SpinalNode<any>[]): {
  types: string[];
  data: { [type: string]: SpinalNode<any>[] };
} {
  const out = {
    types: [] as string[],
    data: {} as { [type: string]: SpinalNode<any>[] },
  };
  for (const node of nodes) {
    const type = node.getType().get();
    if (out.data[type] === undefined) {
      out.types.push(type);
      out.data[type] = [];
    }
    out.data[type].push(node);
  }
  return out;
}
