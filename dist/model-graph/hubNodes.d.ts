import type { SpinalNode } from './Nodes/SpinalNode';
/**
 * The nodes of static ids (the text of info.id), asked to the hub in one request: for each id, in order, the nodes
 * that have it (none: an empty array; two nodes of one id are both given). The nodes come loaded.
 */
export declare function nodesByStaticId(ids: string[]): Promise<SpinalNode<any>[][]>;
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
export declare function childrenPage(node: SpinalNode<any>, relationName: string, offset?: number, limit?: number): Promise<SpinalChildrenPage>;
