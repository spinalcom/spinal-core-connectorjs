import { FileSystem, type GraphHooks } from '../FileSystem/FileSystem';
import type { NodeChange } from '../FileSystem/HubAnswer';
import { type NodeCommand } from '../FileSystem/HubCommands';
import type { IFsData } from '../interfaces/IFsData';
import { Model } from '../Models/Model';
import { BindProcess } from '../Processes/BindProcess';
/**
 * The node of a graph as one model of the hub (SpinalHub 4.7.0 alpha, docs/feature-graph-node.md of SpinalHub): the
 * class HubNode, what a program does with its links, and what the core of the connector needs to follow them
 * (FileSystem._graph). Loaded on demand, by require('spinal-core-connectorjs/graph'): nothing of the core imports it.
 *
 * How the links are kept in step with the hub. A node holds what the program sees (its state) and, while changes
 * made here wait for their answer, the state the hub last gave (its base) with the effects of those changes on the
 * node, in the order made. A change is applied to the state at once; when the hub answers that the node of this
 * session is in step, the effect is applied to the base at the version the hub gives, after the changes of the other
 * programs made before it; a change of the hub is applied to the base, and the state is made again from the base and
 * the effects still waiting. With no change waiting the state is the base: the node of the hub.
 *
 * The hub counts the versions of a node only from the first change a session other than the one making it sees. A
 * node at version 0 has had no change but the ones of this session, and the answer to a command names it only when
 * the hub sends it again (step 0): a change answered without the node being named is applied to the base as it
 * is, at no version. Whole nodes at version 0 do not tell when the hub wrote them, and the answers to the requests
 * and the long poll do not arrive in the order written, so: the nodes the hub is to send are counted, and the node
 * is confirmed by the last one only (owed); the changes answered while one is waited for are kept, and made again
 * on a node that lacks them (flats); and where it cannot be told, the node is asked (Z). From its first version on,
 * the versions tell everything.
 */
/** a node: its server id, or the HubNode itself while the hub has not given it an id */
export type NodeRef = number | HubNode;
/** a model: its server id, or the model itself */
export type ModelRef = number | Model;
/**
 * The answer of the hub to a change: done, the children added or removed (for the other changes a count that is
 * information only). status 3: the request ran already, its first run made the change and its answer is lost (done
 * is 0); the nodes are then the ones the hub sends
 */
export interface GraphAnswer {
    status: 0 | 3;
    done: number;
}
/** what a relation of a node is, as the program holds it */
export interface GraphRelation {
    name: string;
    /** its children on the hub, also when they are not listed */
    count: number;
    contexts: NodeRef[];
    /** false: only the count is kept (a relation over the limit of the hub), read its children by page */
    listed: boolean;
    children?: NodeRef[];
    /** the text of info.id of each child, '' when it has none */
    staticIds?: string[];
}
/** a change of the links of a node, for graph.op */
export type GraphChange = {
    kind: 'i';
    model: ModelRef;
} | {
    kind: 'e';
    model: ModelRef | null;
} | {
    kind: 'a';
    relation: string;
    context?: NodeRef | null;
    children: NodeRef[];
} | {
    kind: 'x';
    relation: string;
    children: NodeRef[];
} | {
    kind: 'r';
    relation: string;
} | {
    kind: 'm';
    relation: string;
    context?: NodeRef | null;
} | {
    kind: 'c' | 'd';
    contexts: NodeRef[];
} | {
    kind: 'C' | 'D';
    relation: string;
    contexts: NodeRef[];
} | {
    kind: 'g';
};
/** what graph.children and HubNode.loadChildren ask */
export interface ChildrenOptions {
    offset?: number;
    /** 0 or over 100,000: 100,000 */
    limit?: number;
    /** the static id of each child in the answer */
    staticIds?: boolean;
    /** the ids only: the nodes of the page are not loaded */
    idsOnly?: boolean;
}
/** a page of the children of a node */
export interface ChildrenPage {
    /** the children of the relation (of all the relations) on the hub */
    total: number;
    offset: number;
    ids: NodeRef[];
    staticIds?: string[];
    /** the nodes of the page, unless idsOnly */
    nodes?: HubNode[];
}
/**
 * The error of a change the hub refused, or that could not be made. status: 1 a child is already in the relation (the
 * node itself, or one of the same static id), 2 unknown or wrong model, 4 malformed or over a limit, 5 the id 0
 * where a node is named (reserved). Without a status, code says why: 'unsupported' (the hub does not know the nodes, or the answers are not binary),
 * 'dropped' (the hub refused the request that carried it), 'unanswered', 'timeout', 'failed'
 */
export declare class GraphError extends Error {
    code: string;
    status?: number;
    /** the change was refused here, before any request (a wrong argument, a child given twice or already there) */
    local?: boolean;
    /** the request that carried the change was sent again in another session: the first run may have made it */
    resent?: boolean;
    constructor(code: string, message: string, status?: number);
}
type Ref = number | Model;
interface Rel {
    name: string;
    count: number;
    contexts: Ref[];
    children: Ref[] | null;
    statics: string[] | null;
    index: Set<Ref> | null;
}
interface State {
    info: Ref | 0;
    element: Ref | 0;
    contexts: Ref[];
    parents: {
        relation: string;
        id: Ref;
    }[];
    rels: Map<string, Rel>;
}
interface Change {
    kind: number;
    relation?: string;
    count?: number;
    flags?: number;
    ids?: Ref[];
    staticIds?: string[];
    id?: Ref | 0;
    names?: string[];
}
interface Cmd {
    kind: NodeCommand['kind'];
    relation?: string;
    ref?: Ref | 0;
    refs?: Ref[];
}
interface Op {
    home: Ref;
    cmd: Cmd;
    effects: Effect[];
    resolve: ((answer: GraphAnswer) => void) | null;
    reject: ((error: Error) => void) | null;
    state: number;
    epoch?: unknown;
    done?: number;
    ok?: boolean;
    verify?: boolean;
    seq: number;
    late?: boolean;
    park?: {
        at: number;
        most: number;
        alone?: boolean;
    };
}
interface Effect {
    op: Op;
    node: HubNode;
    changes: Change[];
    at?: number;
    e?: unknown;
    shared?: boolean;
    cnt?: unknown;
}
interface NodeData {
    st: State;
    base: State | null;
    v: number | undefined;
    e: unknown;
    top: number | undefined;
    pend: Fifo<Effect>;
    acked: number;
    log: Fifo<Op> | null;
    wait: {
        version: number;
        changes: NodeChange[];
    }[] | null;
    waitE: unknown;
    flats: Effect[] | null;
    flatsE: unknown;
    flatsFrom: number;
    zOut: boolean;
    told: boolean;
    asked: number;
    wSeq: number;
    owed: number;
    prov: boolean;
    skip: number;
    skipAt: number;
    doubt: boolean;
    flatAt: number;
    cnt: unknown;
    ups: Set<Ref> | null;
    upsAt: number;
    dirty: boolean;
    reg: number;
    due: boolean;
    kw: LinksWatch | null;
}
/** a queue read from its start, without moving its items at each one taken */
declare class Fifo<T> {
    items: T[];
    head: number;
    get length(): number;
    push(item: T): void;
    first(): T | undefined;
    shift(): T | undefined;
    /** items put back at the start, in order */
    unshift(items: T[]): void;
    remove(item: T): boolean;
    indexOf(item: T): number;
    forEach(fn: (item: T) => void): void;
    find(fn: (item: T) => boolean): T | undefined;
}
/** the id of a model when the hub gave it one, the model otherwise */
declare function norm(ref: Ref | 0): Ref | 0;
declare function same(a: Ref | 0, b: Ref | 0): boolean;
/** the id to write in a command: the server id, or the temporary one */
declare function idNow(ref: Ref | 0): number;
declare function indexOfRef(list: Ref[], ref: Ref): number;
declare function relHas(rel: Rel, ref: Ref): boolean;
/** the connection the nodes are followed on: the first one */
declare function theFs(): any;
/**
 * What a node of the hub is for the connector, without the methods a program calls: the links of the node and how
 * they are written and followed. GraphNode adds the methods; the classes of the graph library (SpinalNode...,
 * spinal-core-connectorjs/model-graph) extend this one with the methods programs know, so that no name of theirs
 * meets one of GraphNode. A class is created on the hub with its own type name, as a GraphNode.
 * @export
 * @class HubNode
 * @extends {Model}
 */
export declare class HubNode extends Model {
    /** @private the links of the node (see the top of the file) */
    _gn: NodeData;
    /**
     * @param {*} [info] the model `info` of the node (an object becomes a Model)
     */
    constructor(info?: any);
    /**
     * @private true for a node of this class that is laid out as models with attributes (the layout of a hub that was
     * not converted: a class of the graph library holds both): nothing of this file applies to it, it is a model
     */
    _node_is_models(): boolean;
    /**
     * @private called for a node laid out as models when the hub is about to create it: true when the class made it
     * a node of the hub (the graph library, for a node built before the program knew what its hub holds)
     */
    _node_to_hub(): boolean;
    /** @private the type the hub creates a subclass as; a plain GraphNode has none to tell */
    get _underlying_fs_type(): (() => string) | undefined;
    /**
     * @private its creation on the hub and what was made on it before, or info when the program gave it another model
     */
    _get_fs_data(out: IFsData): void;
    /**
     * @private the value of the node in a resync hash (kind N): the element, the contexts, the parents, the relations
     * with their contexts, their count and, when listed, their children (FileSystem/ResyncHash.ts)
     */
    _node_record(rec: {
        u8(v: number): void;
        u32(v: number): void;
        u64(v: number): void;
        text(s: string): void;
    }): void;
}
/**
 * The node of a graph, one model of the hub: `info` is its only attribute, its element, contexts, parents and
 * relations are kept by the hub and changed by the methods below. A program can extend it: its class is created on
 * the hub with its own type name, as a GraphNode.
 * @export
 * @class GraphNode
 * @extends {HubNode}
 */
export declare class GraphNode extends HubNode {
    static _constructorName: string;
    /**
     * the version of the node the hub confirmed to this session, the links read here being the node of the hub at that
     * version (with the changes made here since); undefined: not confirmed (a node the hub does not know yet, a new
     * session, a node the hub is sending again)
     */
    nodeVersion(): number | undefined;
    /** the server id of the element, 0: none (or an element the hub has not given an id yet: see hasElement) */
    elementId(): number;
    hasElement(): boolean;
    /** the context nodes the node is in, in order */
    contextIds(): NodeRef[];
    /** the relations of other nodes that hold this one, in order */
    parentLinks(): {
        relation: string;
        id: NodeRef;
    }[];
    relationNames(): string[];
    relation(name: string): GraphRelation | undefined;
    /** the child is in the relation; undefined when the relation is not listed here (ask the hub) */
    hasChild(relation: string, child: NodeRef): boolean | undefined;
    /** the element of the node is that model (null: none) */
    setElement(model: ModelRef | null): Promise<GraphAnswer>;
    /** appends children to a relation (made if missing); with a context, the relation and each child are put in it */
    addChildren(relation: string, children: NodeRef[], context?: NodeRef | null): Promise<GraphAnswer>;
    removeChildren(relation: string, children: NodeRef[]): Promise<GraphAnswer>;
    /** makes the relation if missing, and puts it in the context when one is given */
    makeRelation(relation: string, context?: NodeRef | null): Promise<GraphAnswer>;
    /** removes the relation: its children lose this parent */
    removeRelation(relation: string): Promise<GraphAnswer>;
    addContexts(contexts: NodeRef[]): Promise<GraphAnswer>;
    removeContexts(contexts: NodeRef[]): Promise<GraphAnswer>;
    addRelationContexts(relation: string, contexts: NodeRef[]): Promise<GraphAnswer>;
    removeRelationContexts(relation: string, contexts: NodeRef[]): Promise<GraphAnswer>;
    /** out of the graph: out of the relations of its parents, its own relations removed; info, element, contexts stay */
    removeFromGraph(): Promise<GraphAnswer>;
    /** the element, loaded when needed; undefined when the node has none */
    loadElement<T extends Model = Model>(): Promise<T | undefined>;
    /** the parent nodes (of that relation), in the order of the links, each once */
    loadParents(relation?: string): Promise<HubNode[]>;
    /** a page of the children of a relation (of every relation, without a name), read on the hub */
    loadChildren(relation?: string, options?: ChildrenOptions): Promise<ChildrenPage>;
    /**
     * Calls back once per relation whose children changed in a round of the binds (the round the binds of the node run
     * in): which children were added and removed, by this program (local) or by another one (the hub sent it). A change
     * made here is told when it is made, not again when the hub confirms it; one the hub refuses is told undone
     * (refused). With a relation name: that relation only. Gives the function that stops it.
     */
    onChildren(callback: (event: ChildrenEvent) => void): () => void;
    onChildren(relation: string, callback: (event: ChildrenEvent) => void): () => void;
    /** the same for the parent links of the node: which parents it gained or lost, by relation name */
    onParents(callback: (event: ParentsEvent) => void): () => void;
    onParents(relation: string, callback: (event: ParentsEvent) => void): () => void;
}
/** the HubNode of a reference, when the program holds it */
declare function nodeOf(ref: Ref | 0): HubNode | undefined;
/**
 * A model the hub sends as a node: of a HubNode class already, or made one. A type the program registered no class
 * for got a plain class when it was created (FileSystem._create_model_by_name): it becomes a class of nodes, and its
 * models with it. A class of the program that is not a HubNode stays what it is: its nodes are read without links.
 */
declare function adopt(model: Model): HubNode | undefined;
/** stands in the changed models of the connector for the changes of nodes waiting: written with the next request */
declare class NodeQueue extends Model {
    static _constructorName: string;
    _get_fs_data(out: IFsData): void;
}
/** the text of info.id of a node the program holds; undefined when it does not hold it */
declare function staticIdOf(ref: Ref): string | undefined;
/**
 * the nodes the program holds that have the node `home` as a parent in that relation (in any: relation undefined),
 * as childrenHeld, and the same array again while they are the same: the caller can keep what it makes of it
 */
declare function childrenHeldKept(home: HubNode, relation?: string): HubNode[];
/**
 * at least as many as the nodes childrenHeld(home) can give (the nodes that had `home` as a parent, some no longer):
 * a program that wants every child of a relation knows from it at once that it does not hold them all
 */
declare function childrenHeldAtMost(home: Ref): number;
/** the nodes the program holds that have the node `home` as a parent (in that relation, or in any) */
declare function childrenHeld(home: Ref, relation?: string): HubNode[];
/**
 * A change of the links of a node, by a command K. node: a HubNode, or a server id: nothing needs to be loaded.
 * The nodes the program holds are changed at once (the node, its children, its parents), their binds run, and the
 * command leaves with the next request. The promise gives the answer of the hub ({status, done}); it rejects with
 * a GraphError carrying the status when the hub refuses the change (1, 2, 4 or 5): the nodes are then the ones the
 * hub sends.
 */
declare function op(node: NodeRef | Model, change: GraphChange): Promise<GraphAnswer>;
declare function loadModel(id: number): Promise<Model | undefined>;
/** the nodes of references, loaded when needed, in order; one the hub has no more is left out */
declare function loadNodes(refs: Ref[]): Promise<HubNode[]>;
/** the connection, once the hub said what it knows; rejects when it does not know the nodes */
declare function ready(): Promise<any>;
/**
 * A page of the children of a node (M), read on the hub where it is. relation: a name, or none for every relation (one
 * entry per link). The nodes of the page are loaded (nodes) unless idsOnly; staticIds: the text of info.id of each.
 */
declare function children(node: NodeRef | Model, relation?: string, options?: ChildrenOptions): Promise<ChildrenPage>;
/**
 * The nodes of static ids (J): for each id, in order, the nodes that have it as the text of info.id (none: an empty
 * array; two nodes with the same static id are both given). load false: their server ids only.
 */
declare function byStaticId(ids: string[], load?: true): Promise<HubNode[][]>;
declare function byStaticId(ids: string[], load: false): Promise<number[][]>;
/**
 * What onChildren gives, once per relation changed in a round of the binds (the same round as the binds of the node):
 * the children the relation gained and lost since the last event, as relation() names them (server ids, or the node
 * itself while the hub has not given it one).
 */
export interface ChildrenEvent {
    node: HubNode;
    relation: string;
    /** undefined: not known (a relation that is not listed, whose change the hub sent as the whole node: see count) */
    added: NodeRef[] | undefined;
    removed: NodeRef[] | undefined;
    /** the text of info.id of each child of added / removed, '' when not known (a child the program does not hold) */
    addedStaticIds?: string[];
    removedStaticIds?: string[];
    /** the children of the relation after the change (0 once it is removed) */
    count: number;
    /** the relation is listed after the change (for a relation removed: it was listed) */
    listed: boolean;
    /** made by this program (a change of its own, or one taken back: refused) */
    local: boolean;
    /** a change of this program the hub refused, or that was given up: what it had done is undone */
    refused?: boolean;
    /** the relation was made in this round */
    created?: boolean;
    /** the relation was removed in this round (by removeRelation, or the node taken out of the graph) */
    deleted?: boolean;
}
/** What onParents gives, once per relation name of the parent links changed in a round */
export interface ParentsEvent {
    node: HubNode;
    relation: string;
    added: NodeRef[];
    removed: NodeRef[];
    local: boolean;
    refused?: boolean;
}
interface LinksNote {
    rel: string | null;
    what: 'a' | 'x' | 'm' | 'r' | '*' | 'M';
    ids?: Ref[];
    n?: number;
    statics?: string[];
    names?: string[];
    who: number;
}
interface ParentNote {
    relation: string | null;
    id: Ref | 0 | null;
    add: boolean;
    who: number;
}
interface Snap {
    ids: Ref[] | null;
    statics: string[] | null;
    count: number;
}
interface LinksSub {
    relation: string | undefined;
    parents: boolean;
    callback: (event: any) => void;
}
/** what a program follows of a node (NodeData.kw): kept only while it follows something */
interface LinksWatch {
    node: HubNode;
    subs: LinksSub[];
    snap: Map<string, Snap> | null;
    psnap: {
        relation: string;
        id: Ref;
    }[] | null;
    notes: LinksNote[];
    pnotes: ParentNote[];
    process: BindProcess;
}
/**
 * Follows the children (parents false) or the parents of a node: callback(event) once per relation changed in a round
 * of the binds. Gives the function that stops it.
 */
declare function watchLinks(node: HubNode, parents: boolean, a: unknown, b?: unknown): () => void;
/**
 * What a program and a graph library do with the nodes of the hub beyond a node they hold.
 */
export declare const graph: {
    /** the hub holds its nodes as models of the hub (it names graph-native): a library creates its nodes as HubNode */
    native(fs?: FileSystem): boolean;
    /** the hub knows the nodes as models (graph-node) and this session gets their operations (binary answers) */
    supported(fs?: FileSystem): boolean;
    op: typeof op;
    children: typeof children;
    byStaticId: typeof byStaticId;
    /** the HubNode of a server id when the program holds it (a HubNode is given back as it is) */
    node(ref: NodeRef): HubNode | undefined;
    /** @private (tests) */
    _internals: {
        hooks: GraphHooks;
        queue: Fifo<Op>;
        parked: Fifo<Op>;
        flying: Fifo<Op>;
        watch: Map<HubNode, number>;
        sentinel: NodeQueue;
        setFs(fs: any): void;
        setNodeWait(ms: number): void;
        /** no node is waited for any more (tests) */
        resetWatch(): void;
    };
};
/** the links of a node as this file keeps them (for the graph library of this package, model-graph) */
export type NodeLinks = State;
export type NodeLinksRelation = Rel;
export type LinkRef = Ref;
/**
 * @private For the graph library of this package (src/model-graph): the links of a node the program holds, as kept
 * here (read only: they change through op), and what this file already has to load nodes.
 */
export declare const nodeInternals: {
    /** the links the program sees of a node of the hub */
    links(node: HubNode): NodeLinks;
    norm: typeof norm;
    same: typeof same;
    idNow: typeof idNow;
    isReal: (id: unknown) => id is number;
    nodeOf: typeof nodeOf;
    adopt: typeof adopt;
    loadNodes: typeof loadNodes;
    loadModel: typeof loadModel;
    theFs: typeof theFs;
    ready: typeof ready;
    staticIdOf: typeof staticIdOf;
    relHas: typeof relHas;
    indexOfRef: typeof indexOfRef;
    op: typeof op;
    children: typeof children;
    byStaticId: typeof byStaticId;
    childrenHeld: typeof childrenHeld;
    childrenHeldAtMost: typeof childrenHeldAtMost;
    childrenHeldKept: typeof childrenHeldKept;
    /** onChildren / onParents of a node (the graph library calls them for its SpinalNode) */
    watchLinks: typeof watchLinks;
    /** called with each node the hub sends whole, once it is taken (the graph library loads its contexts) */
    /** no change of links is waiting to leave nor waiting for its answer (those of a node the hub does not have yet,
     * and that nothing sent names, wait with the node: they are not counted) */
    idle(): boolean;
    onNode: ((node: HubNode) => void) | undefined;
};
export {};
