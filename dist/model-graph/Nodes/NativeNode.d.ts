import type { LinkRef, NodeLinksRelation } from '../../graph/GraphNode';
import { Str } from '../../Models/Str';
/** the classes this file needs at run time (set by their own files: no import cycle) */
export declare const runtime: {
    SpinalNode: any;
    SpinalContext: any;
};
/** children read from the hub by page, for the relations that are not listed with their node */
export declare const CHILDREN_PAGE = 10000;
type Node = any;
/** the node is a node of the hub (it has the links the hub keeps), not a model with attributes */
export declare function isNative(node: any): boolean;
/** a node the program creates is a node of the hub from now on */
export declare function markNative(node: Node): void;
export declare function registerContext(context: any): void;
/** the contexts the nodes received so far name are in the program */
export declare function contextsReady(): Promise<void>;
export declare function nodeAddContextId(node: Node, id: string): boolean;
export declare function nodeHasContextId(node: Node, id: string): boolean;
export declare function nodeRemoveContextId(node: Node, id: string): boolean;
export declare function nodeContextIds(node: Node): string[];
export declare function nodeBelongsToContext(node: Node, context: any): boolean;
/**
 * The contexts of these nodes are in the program: getContextIds(), hasContextId() and node.contextIds answer. Needed
 * only for a node the program got without this library (FileSystem._objects, a load by server id).
 */
export declare function ensureContextsLoaded(nodes: any | any[]): Promise<void>;
/** the relation object of a name of a node (one object per relation, kept with the node) */
export declare function relationOf(node: Node, name: string): NativeRelation;
/**
 * A relation of a node kept by the hub in the node: the methods of the relation classes (SpinalRelationRef / LstPtr
 * / PtrLst / LstPtrLst), over the commands of the hub. It is a SpinalRelationPtrLst for `instanceof`.
 */
export declare class NativeRelation {
    _node: Node;
    _name: string;
    /** a relation is no model of the hub: it has no server id (the dynamicId of a relation is 0) */
    readonly _server_id: number;
    isInUpgradeProcess?: Promise<any>;
    private _nameStr?;
    private _idStr?;
    constructor(_node: Node, _name: string);
    /** what the node holds of it; undefined when the node has no such relation (removed, or not made yet) */
    _rel(): NodeLinksRelation | undefined;
    get name(): Str;
    get id(): Str;
    /** as the pointer of a relation to its node */
    get parent(): any;
    /** the context ids of the relation, as its SpinalMap (the keys are the ids) */
    get contextIds(): any;
    /** what the attribute children of the relation classes is read for: the count, the ids, the nodes */
    get children(): any;
    getId(): Str;
    getName(): Str;
    getType(): string;
    getParent(): Promise<any>;
    bind(f: any, onchange_construction?: boolean): any;
    unbind(f: any): void;
    addContextId(id: string): void;
    getContextIds(): string[];
    belongsToContext(context: any): boolean;
    removeContextId(id: string): void;
    getNbChildren(): number;
    /** the children are listed with the node (a relation of at most 256 children, the limit of the hub) */
    isListed(): boolean;
    /**
     * info.id of each child. From the node for a listed relation; for a longer one, from the children when the
     * program holds them all (after getChildren()), else a SpinalGraphDataError('children-not-listed'): use
     * getChildrenIdsAsync(), getChildren() or the pages of the hub.
     */
    getChildrenIds(): string[];
    /** info.id of each child, read on the hub when they are not listed with the node (nothing is loaded) */
    getChildrenIdsAsync(): Promise<string[]>;
    hasId(id: string): boolean;
    getChildrenGen(offset?: number, reverse?: boolean, context?: any, counter?: number): AsyncGenerator<any, void, unknown>;
    /** without argument every child in order, as the 2.5.x line answered */
    getChildren(offset?: number, reverse?: boolean, context?: any, counter?: number): Promise<any[]>;
    /** the children that are in the context (the 2.5.x method, kept) */
    getChildrenInContext(context: any): Promise<any[]>;
    addChild(node: any): Promise<any>;
    /** the node is a child: known from the node when the relation is listed, else from the child when it is held */
    _has(node: any): boolean;
    removeChild(node: any): Promise<void>;
    /**
     * Without nodes, every child. With nodes: those that are children are removed, then an error is thrown when one was
     * none (as the relation classes do, but SpinalRelationPtrLst, which passed such a node over in silence).
     */
    removeChildren(nodesToDelete?: any[]): Promise<void>;
    /** the relation is removed from its node: its children lose this parent */
    removeFromGraph(): Promise<void>;
    _removeFromParent(): Promise<void>;
    /** the lists of a SpinalRelationLstPtrLst packed again: nothing to pack here */
    restructureChildren(): Promise<void>;
}
/** `x instanceof SpinalRelationPtrLst` (and BaseSpinalRelation) stays true for the relation of a node of the hub */
export declare function isNativeRelation(x: any, type?: string): boolean;
export declare function checkType(relationType: unknown): void;
/**
 * A child added to a relation of a node: one command, nothing loaded. Returns once the change is made here and on
 * its way; the answer of the hub is followed by graphSettled().
 */
export declare function addChild(parent: Node, relationName: string, node: any, context: any, ErrorClass: ErrorConstructor): Promise<any>;
/** `new SpinalRelationPtrLst(node, name)` (or another relation class) on a node of the hub: the relation of that
 * name of the node, made empty when the node has none */
export declare function relationMade(node: Node, name: string): NativeRelation;
/** `new SpinalNodePointer(relation)` for the relation of a node of the hub: as a pointer of node.parents */
export declare function pointerToRelation(relation: NativeRelation): ParentPointerView;
export declare function getRelation(node: Node, name: string): NativeRelation | undefined;
export declare function createRelation(node: Node, name: string, relationType: string): NativeRelation;
export declare function relationNames(node: Node): string[];
export declare function hasRelation(node: Node, name: string): boolean;
export declare function nbChildren(node: Node): number;
export declare function childrenIds(node: Node): string[];
/** the relations of a node that a search by names keeps (strings and regular expressions), in a context or not */
export declare function validRelations(node: Node, relationNames: (string | RegExp)[], context?: any): NativeRelation[];
/**
 * The children of these nodes the program lacks are asked in one request (the listed relations kept by the names
 * and the context), so that a walk makes one request per level and not one per node.
 */
export declare function preloadChildren(nodes: Node[], relationNames: (string | RegExp)[], context?: any): Promise<void>;
/** the parents of a node, one per link, in the order of the relation names then of the links (as node.parents) */
export declare function getParents(node: Node, relationNames: (string | RegExp)[], context?: any): Promise<any[]>;
export declare function removeFromGraph(node: Node): Promise<void>;
/** the node is taken out of the relations of its parents (they need not be loaded) */
export declare function removeFromParents(node: Node): Promise<void>;
/** every relation of the node is removed: its children lose this parent */
export declare function removeRelations(node: Node): Promise<void>;
/** the node is taken out of that relation of its parent (the parent needs not be loaded) */
export declare function removeParent(node: Node, relation: any): void;
/** the node is put in that relation of a parent */
export declare function addParent(node: Node, relation: any): void;
export declare function setElement(node: Node, value: any): void;
export declare function hasElement(node: Node): boolean;
export declare function loadElement(node: Node): Promise<any>;
/** the element of a node, as its SpinalNodePointer */
export declare class ElementPointerView {
    private _node;
    constructor(_node: Node);
    _ref(): LinkRef | 0;
    /** as the Ptr of the pointer: data.value is the server id of the element, data.model the element when new */
    get ptr(): any;
    get info(): any;
    setElement(element: any): void;
    load(): Promise<any>;
    unset(): void;
    getId(): Str;
    getType(): Str;
}
/** the context ids of a node, as its SpinalSet */
export declare function contextIdsView(node: Node): any;
/**
 * The relations of a node by type then name, as node.children. There is one type, PtrLst; the three other type names
 * give the same map (not listed among the keys), so that code reading node.children.Ref or .LstPtr finds the relation.
 */
export declare function childrenView(node: Node): any;
/** the relations of a node by name, as node.children.<type> */
export declare function childrenTypeView(node: Node): any;
/** one parent of a node, as the SpinalNodePointer to the relation of the parent */
export declare class ParentPointerView {
    _node: Node;
    _link: {
        relation: string;
        id: LinkRef;
    };
    constructor(_node: Node, _link: {
        relation: string;
        id: LinkRef;
    });
    /** the relation of the parent node that has the node as a child (the parent is loaded if need be) */
    load(): Promise<any>;
    get ptr(): any;
    /** the id of the relation (computed from the parent and the name) */
    getId(): Str;
    getType(): Str;
    get info(): any;
}
/** the parents of a node by relation name, as node.parents (lists of pointers to relations) */
export declare function parentsView(node: Node): any;
/**
 * A node of the classic layout that the hub does not have yet (created before the program knew its hub keeps nodes)
 * becomes a node of the hub, with the nodes it leads to: its relations, contexts and element are made again as
 * links, its structure models are dropped. Throws for a node the hub already has as models.
 */
export declare function toNative(start: Node): void;
export {};
