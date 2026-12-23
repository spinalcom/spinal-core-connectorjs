import { FileSystem } from '../FileSystem/FileSystem';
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
/**
 * The layout of the nodes the program creates from now on: 'auto' (the default: what the hub of the connection
 * holds), or one layout whatever the hub says (tests; a program that fills a hub started with --graph-native).
 */
export declare function setGraphLayout(layout: GraphLayout | 'auto'): void;
/** the layout a node created now takes */
export declare function graphLayout(fs?: FileSystem): GraphLayout;
/** the hub of the connection holds its nodes as models of the hub, and this session is sent their links */
export declare function hubIsNative(fs?: FileSystem): boolean;
/**
 * Resolves once the hub of the connection said what it is (its first answer), with the layout of its nodes. A
 * program that creates nodes right after spinalCore.connect can wait for it; one that loads something first has no
 * need to.
 */
export declare function graphReady(fs?: FileSystem, timeoutMs?: number): Promise<GraphLayout>;
/** @private (tests) called with each node a program creates, on either layout */
export declare const _testHooks: {
    created?: (node: any) => void;
};
/**
 * The emitter the nodes send their events to (addChild, addChildInContext, removeChild, removeChildren, for the
 * nodes whose info.activeEventSender is set). The package spinal-model-graph gives the one of
 * spinal-env-viewer-plugin-event-emitter; without one, globalThis.spinal.spinalEventEmitter is used when it exists.
 */
export declare function setEventEmitter(eventEmitter: any): void;
export declare function eventEmitter(): any;
/** a change of the links of a node the hub refused after the call that made it had returned */
export interface RefusedChange {
    /** what was asked, for a log */
    what: string;
    error: any;
}
/**
 * The classes of this library apply a change of links here at once and return, as they always did; the hub answers
 * later. A refusal (a child another program added meanwhile, a model the hub does not know) is taken back here by
 * the connector, logged, and kept for graphSettled.
 * @private
 */
export declare function track(promise: Promise<unknown>, what: string): void;
/**
 * Resolves once the hub answered every change of links made so far by the classes of this library on the nodes of
 * the hub, with the changes it refused since the last call (none: an empty array). The changes of nodes that were
 * never stored (nothing the hub has names them) are not waited for. On the classic layout there is nothing to wait
 * for: an empty array. Without a connection (none opened yet, or every one closed) nothing can leave or be answered:
 * it returns at once, the changes still waiting are neither confirmed nor refused.
 */
export declare function graphSettled(): Promise<RefusedChange[]>;
/**
 * A promise of a change, looked at without waiting for the hub: throws at once what was refused here (a wrong
 * argument, a child already there), returns when the change is on its way.
 * @private
 */
export declare function madeNow<T>(promise: Promise<T>): Promise<void>;
/**
 * The error of a synchronous call the data of which is not in the program: `code` says which
 * ('children-not-listed': a relation over the limit of the hub, 256 children; 'context-not-loaded': a context of
 * the node the program does not hold yet).
 */
export declare class SpinalGraphDataError extends Error {
    code: 'children-not-listed' | 'context-not-loaded';
    constructor(code: 'children-not-listed' | 'context-not-loaded', message: string);
}
