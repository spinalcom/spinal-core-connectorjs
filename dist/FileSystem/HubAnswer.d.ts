/**
 * The answers of the hub in the formats of SpinalHub 4.4.0 (docs/feature-answer-protocol.md of SpinalHub): binary by
 * default, JSON for debugging. They say what the JavaScript of the older hubs says, without eval: the operations are
 * applied to the models through an AnswerTarget, in the order of the JavaScript.
 */
/** what the connector asks the hub to answer with */
export type AnswerFormat = 'binary' | 'json' | 'javascript';
/** an answer read: the JavaScript of a hub that answers with it, or the operations of 4.4.0 */
export type HubAnswer = string | {
    format: 'binary';
    data: Uint8Array;
} | {
    format: 'json';
    data: any;
} | null;
/** what the operations of an answer act on (FileSystem) */
export interface AnswerTarget {
    /** a model the session gets for the first time: _w(id, "Type") */
    create(id: number, type: string): void;
    /** the model of an id, undefined if not in memory: FSo[id] */
    model(id: number): any;
    /** a load or creation answered: _c.push([cb, id, error]) */
    callback(cb: number, id: number, error: boolean): void;
    /** the real id of a model created with a temporary one */
    tmpId(tmp: number, id: number): void;
    /** the session opened for the instance inst */
    session(inst: number, session: string): void;
    /** end of a long poll */
    poll(inst: number): void;
    /**
     * the place of a change of the client (answer to a POST) or of the value of model id that follows (push), in the
     * order of the changes of the hub (SpinalHub 4.4.0, "Order of the changes")
     */
    seq?(id: number, order: number): void;
    /** the model the values of id set: by default model(id); something standing for it to keep them aside or drop them */
    values?(id: number): any;
    /**
     * the session the versions of the lists are given in (SpinalHub 4.6.15 alpha, docs/feature-list-delta.md): a list
     * keeps it beside its version, which says nothing in another session. Undefined: no session, no version is kept
     */
    listEpoch?(): unknown;
    /** a change of the list id could not be applied (the list is not at the version it was made on): to ask again */
    listStale?(id: number): void;
    /** the hub sent the list id whole */
    listWhole?(id: number): void;
    /**
     * the answer to the changes of the list id this request carried: its list of the hub is the one the request made,
     * at version; undefined: it is not, the hub sends its list
     */
    listAck?(id: number, version: number | undefined): void;
    /**
     * The node of a graph as one model of the hub (SpinalHub 4.7.0 alpha, docs/feature-graph-node.md of SpinalHub),
     * operations 26 to 30. Only a program that loaded the graph entry point (spinal-core-connectorjs/graph) has these:
     * without them the operations are read over.
     * node: the whole node id, which is at version (parents: one entry per link, in order).
     */
    node?(id: number, version: number, info: number, element: number, contexts: number[], parents: NodeParent[], relations: NodeRelation[]): void;
    /** the changes of one command, made on version - 1 of the node id, which is then at version */
    nodeOp?(id: number, version: number, changes: NodeChange[]): void;
    /** the answer to M: a page of the children of a node (staticIds: null when not asked) */
    nodeChildren?(cb: number, status: number, node: number, total: number, offset: number, children: number[], staticIds: string[] | null): void;
    /** the answer to J: for each static id asked, the nodes that have it */
    nodeIds?(cb: number, status: number, ids: number[][]): void;
    /** the answer to a K on the node id: nodes holds (node, step) pairs flat, step 0: not the node of the hub anymore */
    nodeAck?(id: number, status: number, done: number, nodes: number[]): void;
    /** load if different (H): the branches of the load cb whose hash the hub has the same (SpinalHub 4.4.0) */
    same?(cb: number, ids: number[]): void;
    /** load if different (H): the chunks [list, start, count] of the load cb the hub has the same (SpinalHub 4.5.0) */
    sameChunks?(cb: number, chunks: number[][]): void;
    /** range of a time series (Q): date, value, date, value... (SpinalHub docs/feature-timeseries.md) */
    seriesValues?(cb: number, more: boolean, values: number[]): void;
    /** figures of a time series (G), in the order of the letters asked */
    seriesFigures?(cb: number, values: number[]): void;
    /** range of a text series: (date or ms, text) pairs flat */
    seriesTexts?(cb: number, more: boolean, values: (number | string)[]): void;
    /**
     * graph search (F, SpinalHub docs/feature-graph-search.md): status 0 done, 1 bad query, 2 unknown root or context,
     * 3 root or context not loaded by the session, 4 a node the API v2 code could not read (node query); the server ids
     * found, and their info texts when asked; for a node query (data, filter, offset, count) the matches met, the items
     * and the reason of a failure (found_data, SpinalHub 4.6.6 alpha with graph-search-data)
     */
    found?(cb: number, status: number, truncated: boolean, visited: number, ids: number[], meta: FoundMeta[] | null, extra?: FoundData): void;
}
/** a parent link of a node: the relation of the parent node id that holds the node */
export interface NodeParent {
    relation: string;
    id: number;
}
/** a relation of a whole node (operation 26): children when it is listed, staticIds (info.id of each) when given */
export interface NodeRelation {
    name: string;
    contexts: number[];
    count: number;
    children?: number[];
    staticIds?: string[];
}
/**
 * a change of a node (operation 27). kind 1 children appended (count: the children after it, flags bit 0: the
 * relation is listed after it), 2 children removed, 3 relation removed, 4 relation made, 5 / 6 parent added / removed,
 * 7 / 8 context added / removed, 9 / 10 context added to / removed from a relation, 11 the element, 12 info, 13 every
 * parent removed, 14 every relation removed. id: the parent, the context, the element or info
 */
export interface NodeChange {
    kind: number;
    relation?: string;
    count?: number;
    flags?: number;
    ids?: number[];
    staticIds?: string[];
    id?: number;
}
/** what a node query adds to the answer of a graph search */
export interface FoundData {
    /** the matches met by the walk, those skipped by offset included (all of them with count, unless truncated) */
    matched: number;
    /** with count: the nodes found before the filter (graph-search-links) */
    total?: number;
    /** one item per id, when data was asked */
    data?: any[];
    /** why the query failed (status 1 or 4), '' otherwise */
    message: string;
}
/** the info texts of a node found by a graph search, those asked only */
export interface FoundMeta {
    id?: string;
    name?: string;
    type?: string;
}
export declare const BINARY_CONTENT_TYPE = "application/x-spinal-answer";
export declare const JSON_CONTENT_TYPE = "application/json";
/** a malformed answer: the operations before the fault are applied */
export declare class AnswerError extends Error {
    constructor(message: string);
}
/**
 * The body of an answer, from its Content-Type: the operations of a 4.4.0 hub, else JavaScript (as text). null when
 * empty (nothing to apply).
 */
export declare function readAnswer(contentType: unknown, body: ArrayBuffer | Uint8Array | string | null | undefined): HubAnswer;
/**
 * The number written <man>e<exp>, rounded once as JavaScript reads that literal (the hub stores a Val as the decimal
 * digits JavaScript wrote it with). manText: the digits of a mantissa past 2^53, which a number does not hold exactly.
 */
export declare function decimalValue(man: number, exp: number, manText?: string): number;
/**
 * Applies a binary answer (version 1). The integers are read exactly and rounded once, as the numbers of the
 * JavaScript are. Returns the number of operations on a model not in memory (skipped; the JavaScript stopped there).
 * Throws AnswerError on a malformed answer, after applying the operations before it.
 */
export declare function applyBinary(data: Uint8Array, target: AnswerTarget): number;
/**
 * Applies a JSON answer (version 1): the session, the temporary ids, the order of the changes, every creation, every
 * value, the callbacks, the poll. Returns the number of values of a model not in memory (skipped). Throws AnswerError on a malformed answer.
 */
export declare function applyJson(doc: any, target: AnswerTarget): number;
