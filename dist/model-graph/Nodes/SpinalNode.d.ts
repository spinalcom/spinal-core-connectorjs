import { Lst, Model, Str, Val } from '../../index';
import { HubNode } from '../../graph/GraphNode';
import { type SpinalChildrenEvent } from '../childrenEvents';
import type { AnySpinalRelation } from '../interfaces/AnySpinalRelation';
import { RelationSearch } from '../interfaces/RelationSearch';
import type { SpinalNodeFindOnePredicateFunc } from '../interfaces/SpinalNodeFindOnePredicateFunc';
import type { SpinalNodeFindPredicateFunc } from '../interfaces/SpinalNodeFindPredicateFunc';
import type { SpinalNodeForEachFunc } from '../interfaces/SpinalNodeForEachFunc';
import type { SpinalNodeInfoModel } from '../interfaces/SpinalNodeInfoModel';
import type { SpinalNodeMapFunc } from '../interfaces/SpinalNodeMapFunc';
import { SpinalMap } from '../SpinalMap';
import { SpinalNodePointer } from '../SpinalNodePointer';
import { SpinalSet } from '../SpinalSet';
import { SpinalContext } from './SpinalContext';
import type { SpinalHubDataResult, SpinalHubDataSearch, SpinalHubQuery, SpinalHubSearch, SpinalHubSearchOptions, SpinalHubSearchResult } from '../HubSearch';
import type { IGetChildrenGenOpt, IGetChildrenOpt } from '../interfaces/IGetChildrenOpt';
export declare const DEFAULT_FIND_PREDICATE: SpinalNodeFindPredicateFunc;
/**
 * Node of a graph.
 * @extends Model
 * @template T extends Model = ElementType
 */
declare class SpinalNode<T extends Model = any> extends HubNode {
    info: SpinalNodeInfoModel;
    parents: SpinalMap<Lst<SpinalNodePointer<AnySpinalRelation>>>;
    children: SpinalMap<SpinalMap<AnySpinalRelation>>;
    element?: SpinalNodePointer<T>;
    contextIds: SpinalSet;
    /**
     * use this static variable to disable the upgrade of relations to LstPtrLst when adding a child.
     * This is useful for performance reasons when adding many children to a node
     * or when the organ using the graph is supposed to only read it.
     * @static
     * @type {boolean}
     */
    static DISABLE_UPGRADE_TO_LST_PTR_LST: boolean;
    /**
     * Constructor for the SpinalNode class.
     * @param {string} [name="undefined"] Name of the node
     * @param {string} [type="undefined"] Type of the node
     * @param {Model} [element] Element of the node
     * @throws {TypeError} If the element is not a Model
     */
    constructor(name?: string, type?: string, element?: T);
    /**
     * @private the node is laid out as models with attributes (classic layout): the connector treats it as a model
     */
    _node_is_models(): boolean;
    /**
     * @private a classic node about to be created on a hub that keeps its nodes (it was built before the program knew
     * its hub): it becomes a node of the hub, with the new nodes it leads to
     */
    _node_to_hub(): boolean;
    /**
     * @private true when the node is a node of the hub. A classic node the hub does not have yet, on a hub that keeps
     * its nodes, becomes one first (a node made before the program knew its hub, about to get links): the two layouts
     * do not mix in one graph.
     */
    _isHubNode(): boolean;
    /**
     * The layout of the node: 'native' for a node of the hub (SpinalHub 4.7.0, a converted hub), 'classic' for a model
     * with the attributes parents, children, contextIds and element.
     */
    getLayout(): 'classic' | 'native';
    add_attr(name: any, instanceOfModel?: any, signal_change?: boolean): void;
    rem_attr(name: string, signal_change?: boolean): void;
    /**
     * Returns the id.
     * @returns {Str} Id of the node
     */
    getId(): Str;
    /**
     * Returns the name.
     * @returns {Str} Name of the node
     */
    getName(): Str;
    /**
     * Returns the type.
     * @returns {Str} Type of the node
     */
    getType(): Str;
    /**
     * Returns the DirectModificationDate.
     * @returns {Date} Direct Modification Date of the node
     */
    getDirectModificationDate(): Val;
    /**
     * Returns the IndirectModificationDate.
     * @returns {Date} Indirect Modification Date of the node
     */
    getIndirectModificationDate(): Val;
    /**
     * Sets the value corresponding to the key.
     * @param {Date} date Key to the value
     * @throws {TypeError} If the date is not of type Date
     */
    setIndirectModificationDate(date?: number): void;
    /**
     * Sets the value corresponding to the key.
     * @param {Date} date Key to the value
     * @throws {TypeError} If the date is not of type Date
     */
    setDirectModificationDate(date?: number): void;
    /**
     * Returns the element. if noCreate is true and the element is not present, it will not create one
     * @param {boolean} [noCreate=false] if true will not create a element and if element doesn't exist will return undefined
     * @returns {Promise<T> | undefined} A promise where the parameter of the resolve method is the element
     */
    getElement(noCreate?: boolean): Promise<T | undefined>;
    /**
     * Returns all the children ids in an array.
     * @returns {string[]} Ids of the children
     */
    getChildrenIds(): string[];
    /**
     * Computes and returns the number of children of the node.
     * @returns {number} The number of children
     */
    getNbChildren(): number;
    /**
     * Adds an id to the context ids of the node.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    addContextId(id: string): void;
    /**
     * Remove an id to the context ids of the node.
     * @param {string} id
     */
    removeContextId(id: string): void;
    /**
     * Returns a list of the contexts the node is associated to.
     * @returns {string[]} An array of ids of the associated contexts
     */
    getContextIds(): string[];
    /**
     * Returns true if the node has the context id.
     * @param {string} id
     * @return {*}  {boolean}
     */
    hasContextId(id: string): boolean;
    /**
     * Returns true if the node belongs to the context.
     * @param {SpinalContext} context The context that might own the node
     * @returns {boolean} A boolean
     * @throws {TypeError} If context is not a SpinalContext
     */
    belongsToContext(context: SpinalContext<any>): boolean;
    /**
     * Verify if the node contains the relation name.
     * @param {string} relationName Name of the relation
     * @returns {boolean} Return true is the relation is contained in the node and false otherwise.
     * @throws {TypeError} If the relation name is not a string
     * @throws {Error} If the relation type doesn't exist
     */
    hasRelation(relationName: string): boolean;
    /**
     * Verify if the node contains the relation name.
     * @deprecated Use relationType is not used anymore, use hasRelation(relationName) instead
     */
    hasRelation(relationName: string, relationType: string): boolean;
    /**
     * Verify if the node contains the relation name in the context.
     * @param {string} relationName
     * @param {SpinalContext} context
     * @return {*}  {boolean}
     */
    hasRelationInContext(relationName: string, context: SpinalContext): boolean;
    /**
     * Verify if the node contains all the relation names.
     * @param {string[]} relationNames Array containing all the relation name
     * @returns {boolean} Return true if the node contains
     * all the relations in relationNames,false otherwise.
     * @throws {TypeError} If the relation names are not in an array
     * @throws {TypeError} If one of the relation names is not a string
     * @throws {Error} If the relation type doesn't exist
     */
    hasRelations(relationNames: string[]): boolean;
    /**
     * Verify if the node contains all the relation names.
     * @deprecated Use relationType is not used anymore, use hasRelations(relationNames) instead
     */
    hasRelations(relationNames: string[], relationType: string): boolean;
    /**
     * Calls back once per relation whose children changed in a round of the binds: the static ids of the children
     * added and removed, by this program (local) or by another one, on both layouts (a node of the hub: the events of
     * the connector, GraphNode.onChildren; a classic node: read from its relation models when one of them changed).
     * With a relation name: that relation only. Gives the function that stops it.
     * @param {string} relationName (optional) the relation followed
     * @param {function} callback called with a SpinalChildrenEvent
     * @returns {function} stops it
     */
    onChildren(callback: (event: SpinalChildrenEvent) => void): () => void;
    onChildren(relationName: string, callback: (event: SpinalChildrenEvent) => void): () => void;
    /**
     * Returns all the relation names of the node.
     * @returns {string[]} The names of the relations of the node
     */
    getRelationNames(): string[];
    /**
     * Add the node as child of the relation.
     * @param {T|SpinalNode<T>} child Element to add as child
     * @param {string} relationName Name of the relation
     * @param {string} [relationType=SPINAL_RELATION_PTR_LST_TYPE] Type of the relation
     * @returns {Promise<SpinalNode>} The child node in a promise
     * @throws {TypeError} If the child is not a model
     * @throws {TypeError} If the relation name is not a string
     * @throws {Error} If the relation type is invalid
     * @throws {Error} If the child is itself
     */
    addChild<K extends Model>(child: K | SpinalNode<K>, relationName: string, relationType?: string | string): Promise<SpinalNode<K>>;
    /**
     * Adds a child and notices the context if a new relation was created.
     * @param {SpinalNode | Model} child Node to add as child
     * @param {string} relationName Name of the relation
     * @param {string} relationType Type of the relation
     * @param {SpinalContext} context Context to update
     * @returns {Promise<SpinalNode>} The child node in a promise
     * @throws {TypeError} If the child is not a model
     * @throws {TypeError} If the relation name is not a string
     * @throws {TypeError} If the context is not a SpinalContext
     * @throws {Error} If the relation type is invalid
     * @throws {Error} If the child is itself
     */
    addChildInContext<K extends Model>(child: K | SpinalNode<K>, relationName: string, relationType: string, context: SpinalContext<any>): Promise<SpinalNode<K>>;
    /**
     * @template K
     * @param {(K | SpinalNode<K>)} child
     * @param {string} relationName
     * @param {SpinalContext<any>} context
     * @return {*}  {Promise<SpinalNode<K>>}
     */
    addChildInContext<K extends Model>(child: K | SpinalNode<K>, relationName: string, context: SpinalContext<any>): Promise<SpinalNode<K>>;
    /**
     * Removes the node from the relation children.
     * @param {SpinalNode} node Node to remove
     * @param {string} relationName Name of the relation to wich the node belongs
     * @returns {Promise<void>} An empty promise
     * @throws {TypeError} If relation name is not a string
     * @throws {Error} If relation type is invalid
     * @throws {Error} If relation doesn't exist
     * @throws {Error} If the child doesn't exist
     */
    removeChild(node: SpinalNode<any>, relationName: string): Promise<void>;
    /**
     * Removes the node from the relation children.
     * @deprecated Use relationType is not used anymore, use removeChild(node, relationName) instead
     */
    removeChild(node: SpinalNode<any>, relationName: string, relationType: string): Promise<void>;
    /**
     * Removes children in the given relation.
     * @param {SpinalNode[]} nodes Nodes to delete
     * @param {string} relationName Name of the relation
     * @returns {Promise<void>} An empty promise
     * @throws {TypeError} If nodes is not an array
     * @throws {TypeError} If an element of nodes is not a SpinalNode
     * @throws {TypeError} If relation name is not a string
     * @throws {Error} If relation type is invalid
     * @throws {Error} If the relation doesn't exist
     * @throws {Error} If one of the nodes is not a child
     */
    removeChildren(nodes: SpinalNode<any>[], relationName: string): Promise<void>;
    /**
     * Removes children in the given relation.
     * @deprecated Use relationType is not used anymore, use removeChildren(nodes, relationName) instead
     */
    removeChildren(nodes: SpinalNode<any>[], relationName: string, relationType: string): Promise<void>;
    /**
     * Removes a child relation of the node.
     * @param {string} relationName Name of the relation to remove
     * @returns {Promise<void>} An empty promise
     * @throws {TypeError} If the relationName is not a string
     * @throws {Error} If the relationType is invalid
     * @throws {Error} If the relation doesn't exist
     */
    removeRelation(relationName: string): Promise<void>;
    /**
     * Removes a child relation of the node.
     * @deprecated Use relationType is not used anymore, use removeRelation(relationName) instead
     */
    removeRelation(relationName: string, relationType: string): Promise<void>;
    /**
     * Remove the node from the graph
     * i.e remove the node from all the parent relations and remove all the children relations.
     * This operation might delete all the sub-graph under this node.
     * After this operation the node can be deleted without fear.
     * @returns {Promise<void>} An empty promise
     */
    removeFromGraph(): Promise<void>;
    /**
     * Returns the first child in the given relation for which the predicate is true.
     * @param {SpinalNodeFindPredicateFunc} predicate
     * Functions that takes a node and returns a boolean
     * @param {string} relationName Name of the relation
     * @returns {Promise<SpinalNode<any> | undefined>}
     * The first child for which the predicate is true, undefined if no child verify the predicate
     * @throws {TypeError} If predicate is not a function
     * @throws {TypeError} If relation name is not a string
     * @throws {Error} If relation type is invalid
     * @throws {Error} If relation doesn't exist
     */
    getChild(predicate: SpinalNodeFindPredicateFunc, relationName: string): Promise<SpinalNode<any> | undefined>;
    /**
     * Returns the first child in the given relation for which the predicate is true.
     * @deprecated Use relationType is not used anymore, use getChild(predicate, relationName) instead
     */ getChild(predicate: SpinalNodeFindPredicateFunc, relationName: string, relationType: string): Promise<SpinalNode<any> | undefined>;
    /**
     * Returns the children of the node for the relation names.
     * @param {string[]} [relationNames=[]]
     * Array containing the relation names of the desired children
     * @returns {Promise<SpinalNode[]>} The children that were found
     * @throws {TypeError} If relationNames is neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     */
    getChildren(relationNames?: string | RegExp | (string | RegExp)[], options?: Partial<IGetChildrenOpt>): Promise<SpinalNode<any>[]>;
    /**
     * Return the children of the node that are registered in the context
     * @param {SpinalContext} context Context to use for the search
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Relation names to filter the children. If empty or undefined all the relations will be used
     * @param {Partial<IGetChildrenGenOpt>} [options={}] Options to filter the children
     * @returns {Promise<SpinalNode[]>} The children that were found
     * @throws {TypeError} If the context is not a SpinalContext
     */
    getChildrenInContext(context: SpinalContext<any>, relationNames?: string | RegExp | (string | RegExp)[], options?: Partial<IGetChildrenOpt>): Promise<SpinalNode<any>[]>;
    getChildrenGen(relationNames?: string | RegExp | (string | RegExp)[], options?: Partial<IGetChildrenGenOpt>): AsyncGenerator<SpinalNode<T>, void, void>;
    /**
     * Return all parents for the relation names no matter the type of relation
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Array containing the relation names of the desired parents
     * @returns {Promise<Array<SpinalNode<any>>>} Promise containing the parents that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     */
    getParents(relationNames?: string | RegExp | (string | RegExp)[]): Promise<SpinalNode<any>[]>;
    getParentsInContext(context: SpinalContext<any>, relationNames?: string | RegExp | (string | RegExp)[]): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds and return the FIRST FOUND parent nodes for which the predicate is true
     * @param {string[]} relationNames Arry of relation
     * @param {(node)=> boolean} predicate function stop search if return true
     */
    findOneParent(relationNames?: string | RegExp | (string | RegExp)[], predicate?: SpinalNodeFindOnePredicateFunc): Promise<SpinalNode<any>>;
    /**
     * Recursively finds all the parent nodes for which the predicate is true
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Arry of relation
     * @param {SpinalNodeFindPredicateFunc} [predicate=DEFAULT_FIND_PREDICATE]
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    findParents(relationNames?: string | RegExp | (string | RegExp)[], predicate?: SpinalNodeFindPredicateFunc): Promise<SpinalNode<any>[]>;
    findParentsInContext(context: SpinalContext<any>, predicate?: SpinalNodeFindPredicateFunc): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds all the children nodes for which the predicate is true.
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {SpinalNodeFindPredicateFunc} predicate
     * Function returning true if the node needs to be returned
     * @returns {Promise<Array<SpinalNode<any>>>} The nodes that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    find(relationNames: RelationSearch, predicate?: SpinalNodeFindPredicateFunc): Promise<SpinalNode<any>[]>;
    /**
     * @param {RelationSearch} relations
     * @param {(node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>} predicate
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    findAsyncPredicate(relations: RelationSearch, predicate: (node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>): Promise<SpinalNode<any>[]>;
    /**
     * @param {SpinalContext<any>} context
     * @param {(node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>} predicate
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    findInContextAsyncPredicate(context: SpinalContext<any>, predicate: (node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds all the children nodes with type "nodeType".
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<Array<SpinalNode<any>>>} The nodes that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    findByType(relationNames: string | string[], nodeType: string): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds all the children nodes and classify them by type.
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    browseAndClassifyByType(relationNames: string | string[]): Promise<{
        types: string[];
        data: {
            [type: string]: SpinalNode<any>[];
        };
    }>;
    /**
     * The name of browseAndClassifyByType in the 2.5.x line, kept.
     * @deprecated use browseAndClassifyByType
     */
    browseAnClassifyByType(relationNames: string | string[]): Promise<{
        types: string[];
        data: {
            [type: string]: SpinalNode<any>[];
        };
    }>;
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {SpinalContext} context Context to use for the search
     * @param {findPredicate} predicate Function returning true if the node needs to be returned
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    findInContext(context: SpinalContext<any>, predicate?: SpinalNodeFindPredicateFunc): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds the first child node in the context for which the predicate is true.
     * @param {SpinalContext} context Context to use for the search
     * @param {findPredicate} predicate Function returning true if the node needs to be returned
     * @returns {Promise<SpinalNode | undefined>} The node that was found or undefined if no node was found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    findOneInContext(context: SpinalContext<any>, predicate?: SpinalNodeFindPredicateFunc): Promise<SpinalNode<any> | undefined>;
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {SpinalContext} context Context to use for the search
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    findInContextByType(context: SpinalContext<any>, nodeType: string): Promise<SpinalNode<any>[]>;
    /**
     * Recursively finds all the children nodes in the context and classify them by type.
     * @param {SpinalContext} context Context to use for the search
     * @returns {Object<{types : string[], data : Object<string : SpinalNode[]>}>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    browseAndClassifyByTypeInContext(context: SpinalContext<any>): Promise<{
        types: string[];
        data: {
            [type: string]: SpinalNode<any>[];
        };
    }>;
    /**
     * Searches the nodes under this node in the memory of the hub (graph search: SpinalHub 4.6.6 alpha or later with
     * graph-search and spinal-core-connectorjs 2.8.0), then loads only the nodes found. Gives the nodes the client walk
     * of find / findInContext gives for the same filters, in the same order (breadth first, this node first when it
     * matches), without loading the nodes on the way.
     *
     * When the hub cannot answer, the client walks the graph as find / findInContext do (unless fallback is false), and
     * the result says why: a hub or a connector without graph search ('unsupported', 'connector', 'no-connection'),
     * this node or the context not on the hub yet ('unknown'), this node not loaded by this connection ('refused'), the
     * hub's budget or its 100,000 nodes per search reached before the end ('budget'), a RegExp relation name
     * ('regexp'), more than 4 info keys ('query').
     *
     * The hub searches what it has: changes of this program not yet sent to the hub are not seen (the client walk sees
     * them). A node the hub found and freed before its load is left out.
     * @param {SpinalHubSearch} [search={}] filters (types, id, name, info), context or relations, limit, fallback
     * @returns {Promise<SpinalHubSearchResult>} the nodes, and whether the hub searched
     * @throws {TypeError} If the search is malformed
     */
    searchOnHub(search?: SpinalHubSearch): Promise<SpinalHubSearchResult>;
    /**
     * The data of the nodes under this node that match the search, read by the hub (node query: SpinalHub 4.6.6 alpha
     * naming graph-search-data, spinal-core-connectorjs 2.8.0 review/node-query): one item per node, as the API v2 node
     * reads of spinal-organ-api-server give it (info, categorised attributes, element, parentDynamicId), filtered and
     * paged by the hub (filter, offset, limit). No node is loaded.
     *
     * No client walk: when the hub cannot answer, rejects with the connector's GraphSearchError ('unsupported' for a
     * hub or a connector without node query, 'refused', 'unknown', 'bad-query' with the hub's reason, 'failed' when a
     * node could not be read as the API reads it, 'timeout'); the caller keeps its own code for that case.
     * @param {SpinalHubDataSearch} [search={}] filters (types, id, name, info, filter), context or relations, maxDepth,
     * minDepth, data, offset, limit (200 by default), count
     * @returns {Promise<SpinalHubDataResult>} the items, their ids, the matches met, truncated, visited
     * @throws {TypeError} If the search is malformed
     */
    dataOnHub(search?: SpinalHubDataSearch): Promise<SpinalHubDataResult>;
    /**
     * find with the search on the hub (searchOnHub): the nodes under this node, following relationNames, that match
     * the query, in the order of find.
     * @param {RelationSearch} [relationNames=[]] relation names to follow, exact; [] all. A RegExp: the client walk
     * @param {SpinalHubQuery} [query={}] types, id, name, info
     * @param {SpinalHubSearchOptions} [options={}] limit, fallback
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findOnHub(relationNames?: RelationSearch, query?: SpinalHubQuery, options?: SpinalHubSearchOptions): Promise<SpinalNode<any>[]>;
    /**
     * findByType with the search on the hub (searchOnHub).
     * @param {string|string[]} relationNames relation names to follow
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findByTypeOnHub(relationNames: string | string[], nodeType: string): Promise<SpinalNode<any>[]>;
    /**
     * findInContext with the search on the hub (searchOnHub): the nodes under this node in the context that match the
     * query, in the order of findInContext.
     * @param {SpinalContext} context Context to use for the search
     * @param {SpinalHubQuery} [query={}] types, id, name, info
     * @param {SpinalHubSearchOptions} [options={}] limit, fallback
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findInContextOnHub(context: SpinalContext<any>, query?: SpinalHubQuery, options?: SpinalHubSearchOptions): Promise<SpinalNode<any>[]>;
    /**
     * findInContextByType with the search on the hub (searchOnHub).
     * @param {SpinalContext} context Context to use for the search
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findInContextByTypeOnHub(context: SpinalContext<any>, nodeType: string): Promise<SpinalNode<any>[]>;
    /**
     * findOneInContext with the search on the hub (searchOnHub): the first node of the walk in the context that
     * matches the query.
     * @param {SpinalContext} context Context to use for the search
     * @param {SpinalHubQuery} query types, id, name, info
     * @returns {Promise<SpinalNode<any> | undefined>} The node, or undefined
     */
    findOneInContextOnHub(context: SpinalContext<any>, query: SpinalHubQuery): Promise<SpinalNode<any> | undefined>;
    /**
     * The node of this info.id under this node (this node included), searched on the hub (searchOnHub): the first one
     * of the walk. For the nodes not loaded yet (the graph service's getNodeAsync).
     * @param {string} id info.id of the node
     * @param {RelationSearch} [relationNames=[]] relation names to follow; [] all
     * @returns {Promise<SpinalNode<any> | undefined>} The node, or undefined
     */
    findByIdOnHub(id: string, relationNames?: RelationSearch): Promise<SpinalNode<any> | undefined>;
    /**
     * browseAndClassifyByType with the search on the hub (searchOnHub).
     * @param {string|string[]} relationNames relation names to follow
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     */
    browseAndClassifyByTypeOnHub(relationNames: string | string[]): Promise<{
        types: string[];
        data: {
            [type: string]: SpinalNode<any>[];
        };
    }>;
    /**
     * browseAndClassifyByTypeInContext with the search on the hub (searchOnHub).
     * @param {SpinalContext} context Context to use for the search
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     */
    browseAndClassifyByTypeInContextOnHub(context: SpinalContext<any>): Promise<{
        types: string[];
        data: {
            [type: string]: SpinalNode<any>[];
        };
    }>;
    /** the client walk of searchOnHub: find / findInContext with the predicate of the query */
    private _walkForHubSearch;
    /**
     * Recursively applies a function to all the children nodes.
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {SpinalNodeForEachFunc<SpinalNode<any>>} callback Function to apply to the nodes
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the callback is not a function
     */
    forEach(relationNames: string | string[], callback: SpinalNodeForEachFunc): Promise<void>;
    /**
     * Recursively applies a function to all the children nodes in the context.
     * @param {SpinalContext} context Context to use for the search
     * @param {forEachCallback} callback Function to apply to the nodes
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the callback is not a function
     */
    forEachInContext(context: SpinalContext<any>, callback: SpinalNodeForEachFunc): Promise<void>;
    /**
     * Recursively applies a function to all the children nodes and returns the results in an array.
     * @template T
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {SpinalNodeMapFunc} callback Function to apply to the nodes
     * @returns {Promise<T[]>} The results of the callback for each node
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the callback is not a function
     */
    map<T>(relationNames: string | string[], callback: SpinalNodeMapFunc<T>): Promise<T[]>;
    /**
     * Recursively applies a function to all the children nodes in the context
     * and returns the results in an array.
     * @template T
     * @param {SpinalContext} context Context to use for the search
     * @param {function} callback Function to apply to the nodes
     * @returns {Promise<Array<*>>} The results of the callback for each node
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the callback is not a function
     */
    mapInContext<T>(context: SpinalContext<any>, callback: SpinalNodeMapFunc<T>): Promise<T[]>;
    /**
     * @param {RelationSearch} relationNames
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    visitParents(relationNames: RelationSearch): AsyncGenerator<SpinalNode<any>, void, void>;
    /**
     * @param {SpinalContext<any>} context
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    visitParentsInContext(context: SpinalContext<any>, relationNames?: string | RegExp | (string | RegExp)[]): AsyncGenerator<SpinalNode<any>, void, void>;
    /**
     * @param {RelationSearch} relationNames
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    visitChildren(relationNames: RelationSearch): AsyncGenerator<SpinalNode<any>, void, void>;
    /**
     * @param {SpinalContext<any>} context
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    visitChildrenInContext(context: SpinalContext<any>, relationNames?: string | RegExp | (string | RegExp)[]): AsyncGenerator<SpinalNode<any>, void, void>;
    /**
     * Return the relation list corresponding to the relation type.
     * @param {string} relationType Type of the relation
     * @returns {SpinalMap} Return the relation list corresponding to the relation type
     * @private
     */
    _getChildrenType(relationType: string): SpinalMap<AnySpinalRelation>;
    /**
     * Return the relation corresponding.
     * @param {string} relationName Name of the relation
     * @returns {SpinalRelation} The relation corresponding
     * @protected
     */
    _getRelation(relationName: string): AnySpinalRelation | undefined;
    /**
     * Removes a parent relation of the node.
     * @param {AnySpinalRelation} relation Relation to remove
     * @protected
     */
    _removeParent(relation: AnySpinalRelation): void;
    /**
     * Removes the node from all parent relation the property parents.
     * @protected
     */
    _removeFromParents(): Promise<void>;
    /**
     * Adds the relation as parent of the node.
     * @param {AnySpinalRelation} relation Parent relation
     * @protected
     */
    _addParent(relation: AnySpinalRelation): void;
    /**
     * Create a new relation for this node.
     * @param {string} relationName Name of the relation
     * @param {string} relationType Type of the relation
     * @protected
     */
    _createRelation(relationName: string, relationType: string): AnySpinalRelation;
    /**
     * Remove all children relation from the graph.
     * @returns {Promise<void>} An empty promise
     * @protected
     */
    _removeFromChildren(): Promise<void>;
    /**
     * Return all the children relations for the relation names no matter the type of relation
     * @private
     * @param {RelationSearch} [relationNames=[]]
     * @param {SpinalContext} [context] if provided, only relations belonging to this context will be returned
     * @return {*}
     */
    private _getValidRelationsChildren;
    private _getValidPtrRelationsParents;
    /** @private the relation names of a search, checked, as an array */
    private _checkedRelationNames;
    private sendEventFunc;
}
export default SpinalNode;
export { SpinalNode };
