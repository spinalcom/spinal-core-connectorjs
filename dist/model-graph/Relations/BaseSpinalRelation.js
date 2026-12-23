"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseSpinalRelation = void 0;
const index_1 = require("../../index");
const SpinalContext_1 = require("../Nodes/SpinalContext");
const SpinalNode_1 = require("../Nodes/SpinalNode");
const SpinalMap_1 = require("../SpinalMap");
const SpinalNodePointer_1 = require("../SpinalNodePointer");
const Utilities_1 = require("../Utilities");
const NativeNode_1 = require("../Nodes/NativeNode");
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
class BaseSpinalRelation extends index_1.Model {
    // the relation of a node of the hub is no model (NativeNode.ts): `instanceof` still tells it is a relation, of the
    // one type such a relation has (PtrLst)
    static [Symbol.hasInstance](instance) {
        return (Function.prototype[Symbol.hasInstance].call(this, instance) ||
            (0, NativeNode_1.isNativeRelation)(instance, this._relationType));
    }
    /**
     * Constructor for the BaseSpinalRelation class.
     * @param {SpinalNode<Model>} parent Parent of the relation
     * @param {string} name Name of the relation
     * @throws {TypeError} If the parent is not a node
     * @throws {TypeError} If the name is not a string
     */
    constructor(parent, name) {
        super();
        if (index_1.FileSystem._sig_server === false)
            return;
        // instanceof doesn't work here
        if (!SpinalNode_1.SpinalNode.prototype.isPrototypeOf(parent)) {
            throw new TypeError('parent must be a node');
        }
        if (typeof name !== 'string') {
            throw new TypeError('name must be a string');
        }
        // the relation of a node of the hub is kept by the hub in the node: the relation of that name of the node is
        // given (made empty if the node has none), the type of the class is not kept
        if ((0, NativeNode_1.isNative)(parent) || parent._isHubNode())
            return (0, NativeNode_1.relationMade)(parent, name);
        this.add_attr({
            name,
            id: (0, Utilities_1.guid)(),
            parent: new SpinalNodePointer_1.SpinalNodePointer(parent, true),
            contextIds: new SpinalMap_1.SpinalMap(),
        });
    }
    /**
     * Shortcut to id.
     * @returns {Str} Id of the relation
     */
    getId() {
        return this.id;
    }
    /**
     * Returns the name of the relation.
     * @returns {Str} Name of the relation
     */
    getName() {
        return this.name;
    }
    // /**
    //  * @returns {Promise<SpinalNode<Model>>} Returns a promise where the resolve is the parent
    //  */
    /**
     * Returns the parent of the relation.
     * @template T
     * @return {*}  {Promise<SpinalNode<T>>} Returns a promise where the resolve is the parent
     */
    getParent() {
        return this.parent.load();
    }
    /**
     * Adds an id to the context ids of the relation.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    addContextId(id) {
        if (typeof id !== 'string') {
            throw new TypeError('id must be a string');
        }
        if (!this.contextIds.has(id)) {
            this.contextIds.setElement(id, new index_1.Val(0));
        }
    }
    /**
     * Returns a list of the contexts the relation is associated to.
     * @returns {Array<string>} A list of ids of the associated contexts
     */
    getContextIds() {
        return this.contextIds.keys();
    }
    /**
     * Returns true if the relation belongs to the context.
     * @param {SpinalContext<T>} context The context that might own the node
     * @returns {boolean} A boolean
     * @throws {TypeError} If the context is not a SpinalContext
     */
    belongsToContext(context) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        return this.contextIds.has(context.getId().get());
    }
    /**
     * Remove an id to the context ids of the relation.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    removeContextId(id) {
        if (typeof id !== 'string') {
            throw new TypeError('id must be a string');
        }
        if (this.contextIds.has(id)) {
            this.contextIds.delete(id);
        }
    }
    /**
     * Removes children from the relation.
     * @param {Array<SpinalNode<Model>>} [nodesToDelete=[]] Childs to remove
     * @returns {Promise<void>} An empty promise
     * @throws {TypeError} If nodes is not an array or omitted
     * @throws {Error} If one of the nodes is not a child
     */
    async removeChildren(nodesToDelete = []) {
        let nodes = nodesToDelete;
        const promises = [];
        if (!Array.isArray(nodes)) {
            throw new TypeError('node must be an array');
        }
        if (nodes.length === 0) {
            nodes = await this.getChildren(0, false);
        }
        for (const node of nodes) {
            promises.push(this.removeChild(node));
        }
        const res = await Promise.allSettled(promises);
        const rejected = res.filter((r) => r.status === 'rejected');
        if (rejected.length > 0) {
            throw Error('Could not remove all nodes');
        }
    }
    /**
     * Return the children of the relation. Without argument, every child in order (as the 2.5.x line answered).
     * @param {number} [offset=0] children skipped (counted after `counter`)
     * @param {boolean} [reverse=false] last child first
     * @param {SpinalContext} [context] only the children in that context
     * @param {number} [counter=0] children already given by the relations before this one
     * @return {*}  {Promise<SpinalNode<any>[]>} The children of the relation
     */
    async getChildren(offset = 0, reverse = false, context, counter = 0) {
        const results = [];
        const gen = this.getChildrenGen(offset, reverse, context, counter);
        for await (let node of gen) {
            results.push(node);
        }
        return results;
    }
    /**
     * Return the children of the relation that are in the context (the 2.5.x method, kept).
     * @param {SpinalContext} context Context to use for the search
     * @return {*}  {Promise<SpinalNode<any>[]>} The children associated to the context
     * @throws {TypeError} If the context is not a SpinalContext
     */
    async getChildrenInContext(context) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        return this.getChildren(0, false, context);
    }
    /**
     * Removes the relation from the graph.
     * @returns {Promise<void>} An empty promise
     */
    async removeFromGraph() {
        await Promise.all([this._removeFromParent(), this.removeChildren()]);
    }
    /**
     * Removes the relation from the parent.
     * @returns {Promise<void>} An empty promise
     * @private
     */
    async _removeFromParent() {
        const parent = await this.getParent();
        const relationMap = parent._getChildrenType(this.getType());
        relationMap === null || relationMap === void 0 ? void 0 : relationMap.delete(this.getName().get());
        this.parent.unset();
    }
}
exports.BaseSpinalRelation = BaseSpinalRelation;
exports.default = BaseSpinalRelation;
//# sourceMappingURL=BaseSpinalRelation.js.map