import { Model, Str, Val } from '../../index';
import { SpinalContext } from '../Nodes/SpinalContext';
import { SpinalNode } from '../Nodes/SpinalNode';
import { SpinalMap } from '../SpinalMap';
import { SpinalNodePointer } from '../SpinalNodePointer';
/**
 * Base for all relation in a SpinalGraph.
 * @abstract
 * @class BaseSpinalRelation
 * @abstract
 * @property {Str} name
 * @property {Str} id
 * @property {SpinalNodePointer<SpinalNode>} parent
 * @property {SpinalMap<Val>} contextIds
 * @extends {Model}
 */
declare abstract class BaseSpinalRelation extends Model {
    /** the type of the relations of this class ('PtrLst'...), undefined for the base class */
    static _relationType?: string;
    static [Symbol.hasInstance](instance: any): boolean;
    name: Str;
    id: Str;
    parent: SpinalNodePointer<SpinalNode<any>>;
    contextIds: SpinalMap<Val>;
    /**
     * Constructor for the BaseSpinalRelation class.
     * @param {SpinalNode<Model>} parent Parent of the relation
     * @param {string} name Name of the relation
     * @throws {TypeError} If the parent is not a node
     * @throws {TypeError} If the name is not a string
     */
    constructor(parent?: SpinalNode<any>, name?: string);
    /**
     * Shortcut to id.
     * @returns {Str} Id of the relation
     */
    getId(): Str;
    /**
     * Returns the name of the relation.
     * @returns {Str} Name of the relation
     */
    getName(): Str;
    /**
     * Returns the parent of the relation.
     * @template T
     * @return {*}  {Promise<SpinalNode<T>>} Returns a promise where the resolve is the parent
     */
    getParent<T extends Model>(): Promise<SpinalNode<T>>;
    /**
     * Adds an id to the context ids of the relation.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    addContextId(id: string): void;
    /**
     * Returns a list of the contexts the relation is associated to.
     * @returns {Array<string>} A list of ids of the associated contexts
     */
    getContextIds(): string[];
    /**
     * Returns true if the relation belongs to the context.
     * @param {SpinalContext<T>} context The context that might own the node
     * @returns {boolean} A boolean
     * @throws {TypeError} If the context is not a SpinalContext
     */
    belongsToContext(context: SpinalContext<any>): boolean;
    /**
     * Remove an id to the context ids of the relation.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    removeContextId(id: string): void;
    /**
     * Removes children from the relation.
     * @param {Array<SpinalNode<Model>>} [nodesToDelete=[]] Childs to remove
     * @returns {Promise<void>} An empty promise
     * @throws {TypeError} If nodes is not an array or omitted
     * @throws {Error} If one of the nodes is not a child
     */
    removeChildren(nodesToDelete?: SpinalNode<any>[]): Promise<void>;
    /**
     * Removes a child from the relation.
     * @abstract
     * @param {SpinalNode<any>} node Child to remove
     * @return {*}  {Promise<void>} An empty promise
     */
    abstract removeChild(node: SpinalNode<any>): Promise<void>;
    /**
     * Return the children of the relation. Without argument, every child in order (as the 2.5.x line answered).
     * @param {number} [offset=0] children skipped (counted after `counter`)
     * @param {boolean} [reverse=false] last child first
     * @param {SpinalContext} [context] only the children in that context
     * @param {number} [counter=0] children already given by the relations before this one
     * @return {*}  {Promise<SpinalNode<any>[]>} The children of the relation
     */
    getChildren(offset?: number, reverse?: boolean, context?: SpinalContext, counter?: number): Promise<SpinalNode<any>[]>;
    /**
     * Return the children of the relation that are in the context (the 2.5.x method, kept).
     * @param {SpinalContext} context Context to use for the search
     * @return {*}  {Promise<SpinalNode<any>[]>} The children associated to the context
     * @throws {TypeError} If the context is not a SpinalContext
     */
    getChildrenInContext(context: SpinalContext<any>): Promise<SpinalNode<any>[]>;
    /**
     * Return an async generator that yields each children of the relation.
     * @abstract
     * @param {number} offset
     * @param {boolean} reverse
     * @param {SpinalContext} [context]
     * @param {number} [counter]
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, unknown>}
     */
    abstract getChildrenGen(offset?: number, reverse?: boolean, context?: SpinalContext, counter?: number): AsyncGenerator<SpinalNode<any>, void, unknown>;
    /**
     * Returns the type of the relation.
     * @abstract
     * @return {*}  {string} Type of the relation
     */
    abstract getType(): string;
    /**
     * returns the number of children of the relation.
     * @abstract
     * @return {*}  {number}
     */
    abstract getNbChildren(): number;
    /**
     * Retrieves all the ids of the children of the relation and return them inside an array.
     * @abstract
     * @return {*}  {string[]} Array containing all the children ids of the relation
     */
    abstract getChildrenIds(): string[];
    /**
     * Removes the relation from the graph.
     * @returns {Promise<void>} An empty promise
     */
    removeFromGraph(): Promise<void>;
    /**
     * Removes the relation from the parent.
     * @returns {Promise<void>} An empty promise
     * @private
     */
    _removeFromParent(): Promise<void>;
}
export default BaseSpinalRelation;
export { BaseSpinalRelation };
