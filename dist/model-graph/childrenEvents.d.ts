import { type NodeRef } from '../graph/GraphNode';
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
export declare function watchChildren(node: any, a: unknown, b?: unknown): () => void;
