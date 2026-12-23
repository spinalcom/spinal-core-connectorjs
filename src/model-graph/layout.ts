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

import { FileSystem } from '../FileSystem/FileSystem';
import { graph, nodeInternals } from '../graph/GraphNode';

/**
 * Which layout the nodes of a graph have (spinal-core-connectorjs/model-graph).
 *
 * - classic: a node is a model with the attributes info, parents, children, contextIds and element, its relations
 *   are models (the layout of every hub before SpinalHub 4.7.0, and of a 4.7.0 hub that was not converted);
 * - native: a node is one model of the hub (GraphNode, spinal-core-connectorjs/graph), its links are kept by the hub.
 *
 * A node read from the hub has the layout the hub sent it in. A node the program creates takes the layout of the
 * hub of the connection, once the hub said what it is (its first answer); before that, and without a connection,
 * it is classic, and it is turned into a node of the hub when it is first written to a hub that holds such nodes.
 */
export type GraphLayout = 'classic' | 'native';

let forced: GraphLayout | undefined;

/**
 * The layout of the nodes the program creates from now on: 'auto' (the default: what the hub of the connection
 * holds), or one layout whatever the hub says (tests; a program that fills a hub started with --graph-native).
 */
export function setGraphLayout(layout: GraphLayout | 'auto'): void {
  if (layout !== 'auto' && layout !== 'classic' && layout !== 'native') {
    throw new TypeError("layout must be 'auto', 'classic' or 'native'");
  }
  forced = layout === 'auto' ? undefined : layout;
}

/** the layout a node created now takes */
export function graphLayout(fs?: FileSystem): GraphLayout {
  if (forced !== undefined) return forced;
  return hubIsNative(fs) ? 'native' : 'classic';
}

/** the hub of the connection holds its nodes as models of the hub, and this session is sent their links */
export function hubIsNative(fs?: FileSystem): boolean {
  const inst: any = fs || nodeInternals.theFs();
  if (!inst || inst._hub_version == null) return false;
  if (!graph.native(inst)) return false;
  if (!graph.supported(inst)) {
    if (!warnedAnswers) {
      warnedAnswers = true;
      console.error(
        '[model-graph] the hub holds the nodes of its graphs as models of the hub, and this connection does not get ' +
          'their links (the answers must be binary: FileSystem.answer_format): the nodes are read with their info only'
      );
    }
    return false;
  }
  return true;
}
let warnedAnswers = false;

/**
 * Resolves once the hub of the connection said what it is (its first answer), with the layout of its nodes. A
 * program that creates nodes right after spinalCore.connect can wait for it; one that loads something first has no
 * need to.
 */
export async function graphReady(fs?: FileSystem, timeoutMs: number = 30000): Promise<GraphLayout> {
  const startedAt = Date.now();
  for (;;) {
    const inst: any = fs || nodeInternals.theFs();
    if (inst && inst._hub_version != null) return graphLayout(inst);
    // (a connection given its session has no opening request to learn the hub from: it is asked)
    if (inst && inst._hub && typeof inst._hub.learnHub === 'function') inst._hub.learnHub();
    if (Date.now() - startedAt >= timeoutMs) throw new Error('graphReady: the hub did not answer');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** @private (tests) called with each node a program creates, on either layout */
export const _testHooks: { created?: (node: any) => void } = {};

// ----------------------------------------------------------------------------------------------- event emitter

let emitter: any;

/**
 * The emitter the nodes send their events to (addChild, addChildInContext, removeChild, removeChildren, for the
 * nodes whose info.activeEventSender is set). The package spinal-model-graph gives the one of
 * spinal-env-viewer-plugin-event-emitter; without one, globalThis.spinal.spinalEventEmitter is used when it exists.
 */
export function setEventEmitter(eventEmitter: any): void {
  emitter = eventEmitter;
}

export function eventEmitter(): any {
  if (emitter !== undefined) return emitter;
  const root: any = globalThis as any;
  return root.spinal != null ? root.spinal.spinalEventEmitter : undefined;
}

// ------------------------------------------------------------------------------- changes the hub has not answered

/** a change of the links of a node the hub refused after the call that made it had returned */
export interface RefusedChange {
  /** what was asked, for a log */
  what: string;
  error: any;
}

const waiting = new Set<Promise<unknown>>();
let refusedChanges: RefusedChange[] = [];
/** the graphSettled calls waiting for a change of `waiting`: each is called once, then dropped */
const wakers = new Set<() => void>();
function wake(): void {
  for (const fn of Array.from(wakers)) fn();
}

/**
 * The classes of this library apply a change of links here at once and return, as they always did; the hub answers
 * later. A refusal (a child another program added meanwhile, a model the hub does not know) is taken back here by
 * the connector, logged, and kept for graphSettled.
 * @private
 */
export function track(promise: Promise<unknown>, what: string): void {
  waiting.add(promise);
  promise.then(
    () => {
      waiting.delete(promise);
      wake();
    },
    (error: any) => {
      waiting.delete(promise);
      wake();
      // (refused here before any request: the caller was told already)
      if (error != null && error.local === true) return;
      refusedChanges.push({ what, error });
      if (refusedChanges.length > 1000) refusedChanges.shift();
      console.error(`[model-graph] ${what}: ${error != null && error.message ? error.message : error}`);
    }
  );
}

/**
 * Resolves once the hub answered every change of links made so far by the classes of this library on the nodes of
 * the hub, with the changes it refused since the last call (none: an empty array). The changes of nodes that were
 * never stored (nothing the hub has names them) are not waited for. On the classic layout there is nothing to wait
 * for: an empty array. Without a connection (none opened yet, or every one closed) nothing can leave or be answered:
 * it returns at once, the changes still waiting are neither confirmed nor refused.
 */
export async function graphSettled(): Promise<RefusedChange[]> {
  // (the changes of a node the program never stored, and that no stored node names, never leave: as the attributes
  // of a model that is never stored. They are not waited for)
  let quiet = 0;
  while (waiting.size > 0 && quiet < 3) {
    // (no connection: before, it waited for ever, e.g. the unit tests of a program that give nodes the ids of a hub
    // they do not run, or a program whose connection was closed. A connection whose hub does not answer is waited for)
    if (nodeInternals.theFs() == null) break;
    // (woken by a change that ends, or after 15 ms. Not Promise.allSettled(waiting) at each turn: each turn hung a
    // handler on every change still waiting, kept until it ends; a hub that does not answer for a while made a
    // program that waits here grow by hundreds of MB a second)
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, 15);
      wakers.add(done);
    });
    quiet = nodeInternals.idle() && !(FileSystem as any)._sending_data && FileSystem._objects_to_send.size === 0 ? quiet + 1 : 0;
  }
  const out = refusedChanges;
  refusedChanges = [];
  return out;
}

const NOW = {};
/**
 * A promise of a change, looked at without waiting for the hub: throws at once what was refused here (a wrong
 * argument, a child already there), returns when the change is on its way.
 * @private
 */
export async function madeNow<T>(promise: Promise<T>): Promise<void> {
  await Promise.race([promise, NOW]);
}

/**
 * The error of a synchronous call the data of which is not in the program: `code` says which
 * ('children-not-listed': a relation over the limit of the hub, 256 children; 'context-not-loaded': a context of
 * the node the program does not hold yet).
 */
export class SpinalGraphDataError extends Error {
  constructor(public code: 'children-not-listed' | 'context-not-loaded', message: string) {
    super(message);
    this.name = 'SpinalGraphDataError';
  }
}
