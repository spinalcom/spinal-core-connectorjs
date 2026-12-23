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

import { nodeInternals } from '../graph/GraphNode';
import { hubIsNative } from './layout';
import { contextsReady, isNative } from './Nodes/NativeNode';
import type { SpinalNode } from './Nodes/SpinalNode';

// What a hub that keeps its nodes (SpinalHub 4.7.0 alpha, converted) answers itself, with nothing loaded first: the
// nodes of static ids (its index) and the children of a node by page. On a hub that was not converted these reject
// with an error whose code is 'unsupported': the caller keeps its own way (the search of the hub, or the walk).

function unsupported(what: string): Error {
  const error: any = new Error(
    `${what}: the hub does not keep its nodes as models of the hub (a hub that was not converted)`
  );
  error.code = 'unsupported';
  return error;
}

/**
 * The nodes of static ids (the text of info.id), asked to the hub in one request: for each id, in order, the nodes
 * that have it (none: an empty array; two nodes of one id are both given). The nodes come loaded.
 */
export async function nodesByStaticId(ids: string[]): Promise<SpinalNode<any>[][]> {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new TypeError('ids must be an array of strings');
  }
  await nodeInternals.ready().catch((): void => undefined);
  if (!hubIsNative()) throw unsupported('nodesByStaticId');
  const found = await nodeInternals.byStaticId(ids, true);
  await contextsReady();
  return <SpinalNode<any>[][]>(<unknown>found);
}

/** a page of the children of a relation of a node */
export interface SpinalChildrenPage {
  /** the children of the relation on the hub */
  total: number;
  offset: number;
  nodes: SpinalNode<any>[];
  /** info.id of each child of the page */
  ids: string[];
}

/**
 * A page of the children of a relation of a node, read where it is on the hub: the page of 200 children at offset
 * 60,000 of 100,000 loads 200 nodes. limit: 100,000 at most.
 */
export async function childrenPage(
  node: SpinalNode<any>,
  relationName: string,
  offset: number = 0,
  limit: number = 200
): Promise<SpinalChildrenPage> {
  if (typeof relationName !== 'string' || relationName === '') {
    throw new TypeError('relationName must be a string');
  }
  if (!isNative(node)) throw unsupported('childrenPage');
  const page = await nodeInternals.children(<any>node, relationName, { offset, limit, staticIds: true });
  await contextsReady();
  return {
    total: page.total,
    offset: page.offset,
    nodes: <SpinalNode<any>[]>(<unknown>(page.nodes || [])),
    ids: page.staticIds || [],
  };
}
