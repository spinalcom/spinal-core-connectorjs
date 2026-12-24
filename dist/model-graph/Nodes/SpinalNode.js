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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpinalNode = exports.DEFAULT_FIND_PREDICATE = void 0;
const index_1 = require("../../index");
const GraphNode_1 = require("../../graph/GraphNode");
const layout_1 = require("../layout");
const native = __importStar(require("./NativeNode"));
const NativeNode_1 = require("./NativeNode");
const childrenEvents_1 = require("../childrenEvents");
const constants_1 = require("../constants");
const SpinalRelationFactory_1 = require("../Relations/SpinalRelationFactory");
const SpinalMap_1 = require("../SpinalMap");
const SpinalNodePointer_1 = require("../SpinalNodePointer");
const SpinalSet_1 = require("../SpinalSet");
const Utilities_1 = require("../Utilities");
const SpinalContext_1 = require("./SpinalContext");
const HubSearch_1 = require("../HubSearch");
const DEFAULT_FIND_PREDICATE = () => true;
exports.DEFAULT_FIND_PREDICATE = DEFAULT_FIND_PREDICATE;
/**
 * Node of a graph.
 * @extends Model
 * @template T extends Model = ElementType
 */
class SpinalNode extends GraphNode_1.HubNode {
    /**
     * Constructor for the SpinalNode class.
     * @param {string} [name="undefined"] Name of the node
     * @param {string} [type="undefined"] Type of the node
     * @param {Model} [element] Element of the node
     * @throws {TypeError} If the element is not a Model
     */
    constructor(name = 'undefined', type = 'SpinalNode', element) {
        super();
        if (index_1.FileSystem._sig_server === false)
            return;
        if ((0, layout_1.graphLayout)() === 'native') {
            // a node of the hub: info, and the links the hub keeps
            this.add_attr({
                info: {
                    name,
                    type,
                    id: (0, Utilities_1.guid)(),
                    directModificationDate: Date.now(),
                    indirectModificationDate: Date.now(),
                },
            });
            native.markNative(this);
            if (element) {
                if (!(element instanceof index_1.Model)) {
                    throw new TypeError('The pointed value must be a Model');
                }
                native.setElement(this, element);
            }
            if (layout_1._testHooks.created !== undefined)
                layout_1._testHooks.created(this);
            return;
        }
        this.add_attr({
            info: {
                name,
                type,
                id: (0, Utilities_1.guid)(),
                directModificationDate: Date.now(),
                indirectModificationDate: Date.now(),
            },
            parents: new SpinalMap_1.SpinalMap(),
            children: new SpinalMap_1.SpinalMap(),
            contextIds: new SpinalSet_1.SpinalSet(),
        });
        if (element)
            this.add_attr('element', new SpinalNodePointer_1.SpinalNodePointer(element));
        if (layout_1._testHooks.created !== undefined)
            layout_1._testHooks.created(this);
    }
    /**
     * @private the node is laid out as models with attributes (classic layout): the connector treats it as a model
     */
    _node_is_models() {
        return (this._gn === undefined &&
            Object.prototype.hasOwnProperty.call(this, 'children'));
    }
    /**
     * @private a classic node about to be created on a hub that keeps its nodes (it was built before the program knew
     * its hub): it becomes a node of the hub, with the new nodes it leads to
     */
    _node_to_hub() {
        if (!(0, layout_1.hubIsNative)())
            return false;
        try {
            native.toNative(this);
            return true;
        }
        catch (error) {
            console.error(`[model-graph] a node made before the hub was known is stored as models on a hub that keeps its nodes: ${error === null || error === void 0 ? void 0 : error.message}`);
            return false;
        }
    }
    /**
     * @private true when the node is a node of the hub. A classic node the hub does not have yet, on a hub that keeps
     * its nodes, becomes one first (a node made before the program knew its hub, about to get links): the two layouts
     * do not mix in one graph.
     */
    _isHubNode() {
        if ((0, NativeNode_1.isNative)(this))
            return true;
        if (this._server_id === undefined &&
            Object.prototype.hasOwnProperty.call(this, 'children') &&
            (0, layout_1.hubIsNative)()) {
            return this._node_to_hub();
        }
        return false;
    }
    /**
     * The layout of the node: 'native' for a node of the hub (SpinalHub 4.7.0, a converted hub), 'classic' for a model
     * with the attributes parents, children, contextIds and element.
     */
    getLayout() {
        return (0, NativeNode_1.isNative)(this) ? 'native' : 'classic';
    }
    // element was an attribute: programs that add or remove it as one still can on a node of the hub
    add_attr(name, instanceOfModel, signal_change = true) {
        if ((0, NativeNode_1.isNative)(this)) {
            if (name === 'element')
                return native.setElement(this, instanceOfModel);
            if (name !== null && typeof name === 'object' && 'element' in name) {
                const { element, ...rest } = name;
                native.setElement(this, element);
                name = rest;
            }
        }
        return super.add_attr(name, instanceOfModel, signal_change);
    }
    rem_attr(name, signal_change = true) {
        if (name === 'element' && (0, NativeNode_1.isNative)(this)) {
            if (native.hasElement(this))
                native.setElement(this, null);
            return;
        }
        return super.rem_attr(name, signal_change);
    }
    /**
     * Returns the id.
     * @returns {Str} Id of the node
     */
    getId() {
        return this.info.id;
    }
    /**
     * Returns the name.
     * @returns {Str} Name of the node
     */
    getName() {
        return this.info.name;
    }
    /**
     * Returns the type.
     * @returns {Str} Type of the node
     */
    getType() {
        return this.info.type;
    }
    /**
     * Returns the DirectModificationDate.
     * @returns {Date} Direct Modification Date of the node
     */
    getDirectModificationDate() {
        if (typeof this.info.directModificationDate === 'undefined') {
            this.info.add_attr('directModificationDate', Date.now());
        }
        return this.info.directModificationDate;
    }
    /**
     * Returns the IndirectModificationDate.
     * @returns {Date} Indirect Modification Date of the node
     */
    getIndirectModificationDate() {
        if (typeof this.info.indirectModificationDate === 'undefined') {
            this.info.add_attr('indirectModificationDate', Date.now());
        }
        return this.info.indirectModificationDate;
    }
    /**
     * Sets the value corresponding to the key.
     * @param {Date} date Key to the value
     * @throws {TypeError} If the date is not of type Date
     */
    setIndirectModificationDate(date = Date.now()) {
        if (typeof date !== 'number') {
            throw new TypeError('The date must be a number');
        }
        if (this.info.indirectModificationDate) {
            this.info.indirectModificationDate.set(date);
        }
        else
            this.info.add_attr('indirectModificationDate', date);
    }
    /**
     * Sets the value corresponding to the key.
     * @param {Date} date Key to the value
     * @throws {TypeError} If the date is not of type Date
     */
    setDirectModificationDate(date = Date.now()) {
        if (typeof date !== 'number') {
            throw new TypeError('The date must be a number');
        }
        if (this.info.directModificationDate) {
            this.info.directModificationDate.set(date);
        }
        else
            this.info.add_attr('directModificationDate', date);
        this.setIndirectModificationDate(date);
    }
    /**
     * Returns the element. if noCreate is true and the element is not present, it will not create one
     * @param {boolean} [noCreate=false] if true will not create a element and if element doesn't exist will return undefined
     * @returns {Promise<T> | undefined} A promise where the parameter of the resolve method is the element
     */
    async getElement(noCreate = false) {
        if ((0, NativeNode_1.isNative)(this)) {
            if (native.hasElement(this))
                return native.loadElement(this);
            if (noCreate === true)
                return undefined;
            const created = new index_1.Model();
            native.setElement(this, created);
            return created;
        }
        if (this.element === undefined) {
            if (noCreate === true)
                return undefined;
            const model = new index_1.Model();
            this.add_attr('element', new SpinalNodePointer_1.SpinalNodePointer(model));
            return model;
        }
        return await this.element.load();
    }
    /**
     * Returns all the children ids in an array.
     * @returns {string[]} Ids of the children
     */
    getChildrenIds() {
        if ((0, NativeNode_1.isNative)(this))
            return native.childrenIds(this);
        const nodeChildrenIds = [];
        for (const [, relationMap] of this.children) {
            for (const [, relation] of relationMap) {
                const relChildrenIds = relation.getChildrenIds();
                for (const relChildrenId of relChildrenIds) {
                    nodeChildrenIds.push(relChildrenId);
                }
            }
        }
        return nodeChildrenIds;
    }
    /**
     * Computes and returns the number of children of the node.
     * @returns {number} The number of children
     */
    getNbChildren() {
        if ((0, NativeNode_1.isNative)(this))
            return native.nbChildren(this);
        let count = 0;
        for (const [, relationMap] of this.children) {
            for (const [, relation] of relationMap) {
                count += relation.getNbChildren();
            }
        }
        return count;
    }
    /**
     * Adds an id to the context ids of the node.
     * @param {string} id Id of the context
     * @throws {TypeError} If the id is not a string
     */
    addContextId(id) {
        if (typeof id !== 'string') {
            throw new TypeError('id must be a string');
        }
        if ((0, NativeNode_1.isNative)(this)) {
            if (native.nodeAddContextId(this, id))
                this.setDirectModificationDate();
            return;
        }
        if (!this.contextIds.has(id)) {
            this.contextIds.add(id);
            this.setDirectModificationDate();
        }
    }
    /**
     * Remove an id to the context ids of the node.
     * @param {string} id
     */
    removeContextId(id) {
        if (typeof id !== 'string') {
            throw new TypeError('id must be a string');
        }
        if ((0, NativeNode_1.isNative)(this)) {
            if (native.nodeRemoveContextId(this, id))
                this.setDirectModificationDate();
            return;
        }
        if (this.contextIds.has(id)) {
            this.contextIds.delete(id);
            this.setDirectModificationDate();
        }
    }
    /**
     * Returns a list of the contexts the node is associated to.
     * @returns {string[]} An array of ids of the associated contexts
     */
    getContextIds() {
        if ((0, NativeNode_1.isNative)(this))
            return native.nodeContextIds(this);
        return this.contextIds.values();
    }
    /**
     * Returns true if the node has the context id.
     * @param {string} id
     * @return {*}  {boolean}
     */
    hasContextId(id) {
        if (typeof id !== 'string') {
            throw new TypeError('id must be a string');
        }
        if ((0, NativeNode_1.isNative)(this))
            return native.nodeHasContextId(this, id);
        if (this.contextIds.has(id)) {
            return true;
        }
        return false;
    }
    /**
     * Returns true if the node belongs to the context.
     * @param {SpinalContext} context The context that might own the node
     * @returns {boolean} A boolean
     * @throws {TypeError} If context is not a SpinalContext
     */
    belongsToContext(context) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        if ((0, NativeNode_1.isNative)(this))
            return native.nodeBelongsToContext(this, context);
        return this.contextIds.has(context.getId().get());
    }
    hasRelation(relationName) {
        if (typeof relationName !== 'string') {
            throw new TypeError('the relation name must be a string');
        }
        if ((0, NativeNode_1.isNative)(this))
            return native.hasRelation(this, relationName);
        for (const [, relationMap] of this.children) {
            for (const [relname] of relationMap) {
                if (relname === relationName)
                    return true;
            }
        }
        return false;
    }
    /**
     * Verify if the node contains the relation name in the context.
     * @param {string} relationName
     * @param {SpinalContext} context
     * @return {*}  {boolean}
     */
    hasRelationInContext(relationName, context) {
        if (typeof relationName !== 'string') {
            throw new TypeError('the relation name must be a string');
        }
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        if ((0, NativeNode_1.isNative)(this)) {
            const rel = native.getRelation(this, relationName);
            return rel !== undefined && rel.belongsToContext(context);
        }
        for (const [, relationMap] of this.children) {
            for (const [relname, rel] of relationMap) {
                if (relname === relationName && rel.belongsToContext(context))
                    return true;
            }
        }
        return false;
    }
    hasRelations(relationNames) {
        if (!Array.isArray(relationNames)) {
            throw new TypeError('The relation names must be in an array');
        }
        for (const relationName of relationNames) {
            if (!this.hasRelation(relationName)) {
                return false;
            }
        }
        return true;
    }
    onChildren(a, b) {
        return (0, childrenEvents_1.watchChildren)(this, a, b);
    }
    /**
     * Returns all the relation names of the node.
     * @returns {string[]} The names of the relations of the node
     */
    getRelationNames() {
        if ((0, NativeNode_1.isNative)(this))
            return native.relationNames(this);
        const names = new Set();
        for (const [, relationMap] of this.children) {
            for (const relname of relationMap.keys()) {
                names.add(relname);
            }
        }
        return Array.from(names);
    }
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
    async addChild(child, relationName, relationType = constants_1.SPINAL_RELATION_PTR_LST_TYPE) {
        if (!(child instanceof index_1.Model)) {
            throw new TypeError('Cannot add a child witch is not an instance of SpinalNode or Model.');
        }
        if (child === this) {
            throw new Error('Cannot add a node as child of itself.');
        }
        if (this._isHubNode()) {
            // one command of the hub: nothing is loaded, the relation is made if missing, its type is not kept
            if (typeof relationName !== 'string') {
                throw new TypeError('name must be a string');
            }
            native.checkType(relationType);
            const added = await native.addChild(this, relationName, child, null, Error);
            this.setDirectModificationDate();
            this.sendEventFunc(constants_1.ADD_CHILD_EVENT, added);
            return added;
        }
        let relation = this._getRelation(relationName);
        if (!relation) {
            relation = this._createRelation(relationName, relationType);
            this.setDirectModificationDate();
        }
        if (SpinalNode.DISABLE_UPGRADE_TO_LST_PTR_LST === false &&
            SpinalRelationFactory_1.SpinalRelationFactory.canUpgradeRelation(relation)) {
            relation = await SpinalRelationFactory_1.SpinalRelationFactory.upgradeRelationToLstPtrLst(relation, this);
        }
        const res = await relation.addChild(child);
        this.setDirectModificationDate();
        // Send add child event via spinal-event-emitter
        this.sendEventFunc(constants_1.ADD_CHILD_EVENT, child);
        return res;
    }
    async addChildInContext(child, relationName, relationTypeOrContext, context) {
        let relation;
        let childCreate = child;
        let relationType = constants_1.SPINAL_RELATION_PTR_LST_TYPE;
        if (context === undefined &&
            relationTypeOrContext instanceof SpinalContext_1.SpinalContext) {
            context = relationTypeOrContext;
            relationType = constants_1.SPINAL_RELATION_PTR_LST_TYPE;
        }
        else if (relationTypeOrContext !== undefined) {
            relationType = relationTypeOrContext;
        }
        if (typeof relationName !== 'string') {
            throw new TypeError('relationName must be a string');
        }
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        if (child === this) {
            throw new Error('Cannot add a node as child of itself.');
        }
        if (!(child instanceof index_1.Model)) {
            throw new TypeError('Cannot add a child witch is not an instance of SpinalNode or Model.');
        }
        else if (!(child instanceof SpinalNode)) {
            childCreate = new SpinalNode(undefined, undefined, child);
        }
        const tmpchildCreate = childCreate;
        if (this._isHubNode()) {
            // one command: the child added, the relation and the child put in the context
            native.checkType(relationType);
            await native.addChild(this, relationName, tmpchildCreate, context, Error);
            this.setDirectModificationDate();
            this.sendEventFunc(constants_1.ADD_CHILD_IN_CONTEXT_EVENT, tmpchildCreate, context);
            return tmpchildCreate;
        }
        if (!this.hasRelation(relationName)) {
            relation = this._createRelation(relationName, relationType);
        }
        else {
            relation = this._getRelation(relationName);
        }
        tmpchildCreate.addContextId(context.getId().get());
        relation.addContextId(context.getId().get());
        await relation.addChild(tmpchildCreate);
        this.setDirectModificationDate();
        // Send add child event via spinal-event-emitter
        this.sendEventFunc(constants_1.ADD_CHILD_IN_CONTEXT_EVENT, childCreate, context);
        return tmpchildCreate;
    }
    removeChild(node, relationName) {
        if (!this.hasRelation(relationName)) {
            throw Error("The relation doesn't exist");
        }
        const rel = this._getRelation(relationName);
        const res = rel.removeChild(node);
        // change the res way
        this.setDirectModificationDate();
        // Send add child event via spinal-event-emitter
        this.sendEventFunc(constants_1.REMOVE_CHILD_EVENT, node);
        return res;
    }
    async removeChildren(nodes, relationName) {
        if (!Array.isArray(nodes)) {
            throw new TypeError('nodes must be an array');
        }
        if (!this.hasRelation(relationName)) {
            throw Error("The relation doesn't exist");
        }
        const rel = this._getRelation(relationName);
        const res = await rel.removeChildren(nodes);
        // change the res way
        this.setDirectModificationDate();
        // Send add child event via spinal-event-emitter
        this.sendEventFunc(constants_1.REMOVE_CHILDREN_EVENT, nodes);
        return res;
    }
    async removeRelation(relationName) {
        if (!this.hasRelation(relationName)) {
            throw Error("The relation doesn't exist");
        }
        const rel = this._getRelation(relationName);
        let res = await rel.removeFromGraph();
        // change the res way
        this.setDirectModificationDate();
        return res;
    }
    /**
     * Remove the node from the graph
     * i.e remove the node from all the parent relations and remove all the children relations.
     * This operation might delete all the sub-graph under this node.
     * After this operation the node can be deleted without fear.
     * @returns {Promise<void>} An empty promise
     */
    async removeFromGraph() {
        if ((0, NativeNode_1.isNative)(this))
            return native.removeFromGraph(this);
        await Promise.all([this._removeFromParents(), this._removeFromChildren()]);
    }
    async getChild(predicate, relationName) {
        if (typeof predicate !== 'function') {
            throw new TypeError('the predicate must be a function');
        }
        if (!this.hasRelation(relationName)) {
            throw Error("The relation doesn't exist");
        }
        const relation = this._getRelation(relationName);
        for await (const child of relation.getChildrenGen(0, false)) {
            if (predicate(child)) {
                return child;
            }
        }
        return undefined;
    }
    /**
     * Returns the children of the node for the relation names.
     * @param {string[]} [relationNames=[]]
     * Array containing the relation names of the desired children
     * @returns {Promise<SpinalNode[]>} The children that were found
     * @throws {TypeError} If relationNames is neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     */
    async getChildren(relationNames = [], options = {}) {
        var _a;
        // check option maxNbrChildren
        const maxNbrChildren = (_a = options.maxNbrChildren) !== null && _a !== void 0 ? _a : 0;
        if (typeof maxNbrChildren !== 'number' || maxNbrChildren < 0) {
            throw new TypeError('maxNbrChildren must be a non-negative number');
        }
        const res = [];
        for await (const child of this.getChildrenGen(relationNames, options)) {
            res.push(child);
            if (maxNbrChildren && res.length >= maxNbrChildren) {
                break;
            }
        }
        return res;
    }
    /**
     * Return the children of the node that are registered in the context
     * @param {SpinalContext} context Context to use for the search
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Relation names to filter the children. If empty or undefined all the relations will be used
     * @param {Partial<IGetChildrenGenOpt>} [options={}] Options to filter the children
     * @returns {Promise<SpinalNode[]>} The children that were found
     * @throws {TypeError} If the context is not a SpinalContext
     */
    async getChildrenInContext(context, relationNames = [], options = {}) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        options.context = context;
        return this.getChildren(relationNames, options);
    }
    async *getChildrenGen(relationNames = [], options = {}) {
        const validatedOptions = (0, Utilities_1.validateGetChildrenOptions)(options);
        const matchingRelations = this._getValidRelationsChildren(relationNames, validatedOptions.context);
        if (validatedOptions.reverse)
            matchingRelations.reverse();
        // a node of the hub: the children of its relations that the program lacks are asked in one request
        if (matchingRelations.length > 1 && (0, NativeNode_1.isNative)(this)) {
            await native.preloadChildren([this], Array.isArray(relationNames) ? relationNames : [relationNames], validatedOptions.context);
        }
        let counter = 0;
        for (const relation of matchingRelations) {
            for await (const child of relation.getChildrenGen(validatedOptions.offset, validatedOptions.reverse, validatedOptions.context, counter)) {
                counter++;
                yield child;
            }
        }
    }
    /**
     * Return all parents for the relation names no matter the type of relation
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Array containing the relation names of the desired parents
     * @returns {Promise<Array<SpinalNode<any>>>} Promise containing the parents that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     */
    async getParents(relationNames = []) {
        if ((0, NativeNode_1.isNative)(this)) {
            return native.getParents(this, this._checkedRelationNames(relationNames));
        }
        const ptrRelations = await this._getValidPtrRelationsParents(relationNames);
        const prom = [];
        for (const ptrRelation of ptrRelations) {
            prom.push((0, Utilities_1.loadParentRelation)(ptrRelation));
        }
        const res = await Promise.all(prom);
        return res.filter((e) => e !== undefined);
    }
    async getParentsInContext(context, relationNames = []) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        if ((0, NativeNode_1.isNative)(this)) {
            return native.getParents(this, this._checkedRelationNames(relationNames), context);
        }
        const ptrRelations = await this._getValidPtrRelationsParents(relationNames);
        const prom = [];
        for (const ptrRelation of ptrRelations) {
            prom.push((0, Utilities_1.loadParentRelation)(ptrRelation, context));
        }
        const res = await Promise.all(prom);
        return res.filter((e) => e !== undefined);
    }
    /**
     * Recursively finds and return the FIRST FOUND parent nodes for which the predicate is true
     * @param {string[]} relationNames Arry of relation
     * @param {(node)=> boolean} predicate function stop search if return true
     */
    async findOneParent(relationNames = [], predicate = exports.DEFAULT_FIND_PREDICATE) {
        return this.findParents(relationNames, (node, stopFct) => {
            const res = predicate(node);
            if (res)
                stopFct();
            return res;
        }).then((e) => e[0]); // can do that because it stop to fist find
    }
    /**
     * Recursively finds all the parent nodes for which the predicate is true
     * @param {(string | RegExp | (string | RegExp)[])} [relationNames=[]] Arry of relation
     * @param {SpinalNodeFindPredicateFunc} [predicate=DEFAULT_FIND_PREDICATE]
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    async findParents(relationNames = [], predicate = exports.DEFAULT_FIND_PREDICATE) {
        let stop = false;
        if (typeof predicate !== 'function') {
            throw new TypeError('predicate must be a function');
        }
        function stopFct() {
            stop = true;
        }
        let found = [];
        for await (const node of this.visitParents(relationNames)) {
            if (predicate(node, stopFct))
                found.push(node);
            if (stop)
                break;
        }
        return found;
    }
    async findParentsInContext(context, predicate = exports.DEFAULT_FIND_PREDICATE) {
        if (typeof predicate !== 'function') {
            throw new TypeError('predicate must be a function');
        }
        let stop = false;
        function stopFct() {
            stop = true;
        }
        let found = [];
        for await (const node of this.visitParentsInContext(context)) {
            if (predicate(node, stopFct))
                found.push(node);
            if (stop)
                break;
        }
        return found;
    }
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
    async find(relationNames, predicate = exports.DEFAULT_FIND_PREDICATE) {
        if (!Array.isArray(relationNames) &&
            relationNames !== undefined &&
            !(typeof relationNames === 'string' || relationNames instanceof RegExp)) {
            throw new TypeError('relationNames must be an array, a string or omitted');
        }
        if (typeof predicate !== 'function') {
            throw new TypeError('predicate must be a function');
        }
        const found = [];
        let stop = false;
        function stopFct() {
            stop = true;
        }
        for await (const node of this.visitChildren(relationNames)) {
            if (predicate(node, stopFct))
                found.push(node);
            if (stop)
                break;
        }
        return found;
    }
    /**
     * @param {RelationSearch} relations
     * @param {(node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>} predicate
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    async findAsyncPredicate(relations, predicate) {
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        const result = [];
        let stop = false;
        function stopFct() {
            stop = true;
        }
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const curNode of currentGen) {
                promises.push(async () => {
                    const arr = await curNode.getChildren(relations);
                    const resProm = [];
                    for (const child of arr) {
                        // @ts-ignore
                        if (stop === true)
                            break;
                        resProm.push(async () => {
                            // @ts-ignore
                            if (stop === true)
                                return;
                            const res = await predicate(child, stopFct);
                            if (res)
                                result.push(child);
                        });
                    }
                    await (0, Utilities_1.consumeBatch)(resProm, 30);
                    return arr;
                });
            }
            const childrenArrays = await (0, Utilities_1.consumeBatch)(promises, 30);
            // @ts-ignore
            if (stop === true)
                break;
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
        return result;
    }
    /**
     * @param {SpinalContext<any>} context
     * @param {(node: SpinalNode<any>, stopFct?: () => void) => Promise<boolean>} predicate
     * @return {*}  {Promise<SpinalNode<any>[]>}
     */
    async findInContextAsyncPredicate(context, predicate) {
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        const result = [];
        let stop = false;
        function stopFct() {
            stop = true;
        }
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const curNode of currentGen) {
                promises.push(async () => {
                    const arr = await curNode.getChildrenInContext(context);
                    const resProm = [];
                    for (const child of arr) {
                        resProm.push(async () => {
                            if (stop === true)
                                return;
                            const res = await predicate(child, stopFct);
                            if (res)
                                result.push(child);
                        });
                    }
                    await (0, Utilities_1.consumeBatch)(resProm);
                    return arr;
                });
            }
            const childrenArrays = await (0, Utilities_1.consumeBatch)(promises, 30);
            // @ts-ignore
            if (stop === true)
                break;
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
        return result;
    }
    /**
     * Recursively finds all the children nodes with type "nodeType".
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<Array<SpinalNode<any>>>} The nodes that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    findByType(relationNames, nodeType) {
        return this.find(relationNames, (node) => {
            return node.getType().get() === nodeType;
        });
    }
    /**
     * Recursively finds all the children nodes and classify them by type.
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    async browseAndClassifyByType(relationNames) {
        let dataStructure = {
            types: [],
            data: {},
        };
        for await (const node of this.visitChildren(relationNames)) {
            let type = node.getType().get();
            if (dataStructure.types.indexOf(type) === -1) {
                dataStructure.types.push(type);
            }
            if (typeof dataStructure.data[type] === 'undefined') {
                dataStructure.data[type] = [];
            }
            dataStructure.data[type].push(node);
        }
        return dataStructure;
    }
    /**
     * The name of browseAndClassifyByType in the 2.5.x line, kept.
     * @deprecated use browseAndClassifyByType
     */
    browseAnClassifyByType(relationNames) {
        return this.browseAndClassifyByType(relationNames);
    }
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {SpinalContext} context Context to use for the search
     * @param {findPredicate} predicate Function returning true if the node needs to be returned
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    async findInContext(context, predicate = exports.DEFAULT_FIND_PREDICATE) {
        if (typeof predicate !== 'function') {
            throw new TypeError('The predicate function must be a function');
        }
        const found = [];
        let stop = false;
        function stopFct() {
            stop = true;
        }
        for await (const node of this.visitChildrenInContext(context)) {
            if (predicate(node, stopFct))
                found.push(node);
            if (stop)
                break;
        }
        return found;
    }
    /**
     * Recursively finds the first child node in the context for which the predicate is true.
     * @param {SpinalContext} context Context to use for the search
     * @param {findPredicate} predicate Function returning true if the node needs to be returned
     * @returns {Promise<SpinalNode | undefined>} The node that was found or undefined if no node was found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    async findOneInContext(context, predicate = exports.DEFAULT_FIND_PREDICATE) {
        if (typeof predicate !== 'function') {
            throw new TypeError('The predicate function must be a function');
        }
        for await (const node of this.visitChildrenInContext(context)) {
            if (predicate(node))
                return node;
        }
        return undefined;
    }
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {SpinalContext} context Context to use for the search
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    findInContextByType(context, nodeType) {
        return this.findInContext(context, (node) => {
            return node.getType().get() === nodeType;
        });
    }
    /**
     * Recursively finds all the children nodes in the context and classify them by type.
     * @param {SpinalContext} context Context to use for the search
     * @returns {Object<{types : string[], data : Object<string : SpinalNode[]>}>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    async browseAndClassifyByTypeInContext(context) {
        const dataStructure = {
            types: [],
            data: {},
        };
        for await (const node of this.visitChildrenInContext(context)) {
            const type = node.getType().get();
            if (dataStructure.types.indexOf(type) === -1) {
                dataStructure.types.push(type);
            }
            if (typeof dataStructure.data[type] === 'undefined') {
                dataStructure.data[type] = [];
            }
            dataStructure.data[type].push(node);
        }
        return dataStructure;
    }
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
    async searchOnHub(search = {}) {
        (0, HubSearch_1.checkHubQuery)(search);
        const { context, limit } = search;
        const fallback = search.fallback !== false;
        if (context !== undefined && !(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        let names = search.relations === undefined
            ? []
            : Array.isArray(search.relations)
                ? search.relations
                : [search.relations];
        for (const name of names) {
            if (typeof name !== 'string' && !(name instanceof RegExp)) {
                throw new TypeError('The RelationNames must be string | RegExp | (string | RegExp)[]');
            }
        }
        if (context !== undefined && names.length > 0) {
            throw new TypeError('searchOnHub: give a context or relations, not both');
        }
        if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
            throw new TypeError('limit must be a positive integer');
        }
        const walk = async (why) => {
            if (!fallback)
                throw (0, HubSearch_1.hubSearchError)(why);
            const nodes = await this._walkForHubSearch(search, names);
            return { nodes, onHub: false, truncated: false, why };
        };
        if (names.some((name) => name instanceof RegExp))
            return walk('regexp');
        if (search.info && Object.keys(search.info).length > 4) {
            return walk('query');
        }
        const fs = (0, HubSearch_1.hubSearchConnection)();
        if (fs === undefined)
            return walk('no-connection');
        if (fs === null)
            return walk('connector');
        const wire = {
            limit: limit === undefined
                ? HubSearch_1.HUB_SEARCH_MAX_LIMIT
                : Math.min(limit, HubSearch_1.HUB_SEARCH_MAX_LIMIT),
        };
        for (const key of ['types', 'id', 'name', 'info']) {
            if (search[key] !== undefined)
                wire[key] = search[key];
        }
        if (context !== undefined)
            wire.context = context;
        if (names.length > 0)
            wire.relations = names;
        let res;
        try {
            res = await fs.find_nodes(this, wire);
        }
        catch (e) {
            const code = (0, HubSearch_1.isHubSearchFallback)(e);
            if (code && fallback)
                return walk(code);
            throw e;
        }
        const complete = !res.truncated ||
            (limit !== undefined && res.ids.length >= limit) ||
            (search.id !== undefined && res.ids.length > 0);
        if (!complete && fallback)
            return walk('budget');
        const models = await fs.load_ptrs(res.ids);
        return {
            nodes: models.filter((m) => m !== undefined && m !== null),
            onHub: true,
            truncated: !complete,
            visited: res.visited,
        };
    }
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
    async dataOnHub(search = {}) {
        (0, HubSearch_1.checkHubQuery)(search);
        const { context } = search;
        if (context !== undefined && !(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        const names = search.relations === undefined
            ? []
            : Array.isArray(search.relations)
                ? search.relations
                : [search.relations];
        if (names.some((name) => typeof name !== 'string')) {
            throw new TypeError('dataOnHub: relation names are strings');
        }
        if (context !== undefined && names.length > 0) {
            throw new TypeError('dataOnHub: give a context or relations, not both');
        }
        const limit = search.limit === undefined ? HubSearch_1.HUB_DATA_PAGE : search.limit;
        if (!Number.isInteger(limit) || limit < 1 || limit > HubSearch_1.HUB_SEARCH_MAX_LIMIT) {
            throw new TypeError('limit must be an integer from 1 to 100000');
        }
        if (search.offset !== undefined &&
            (!Number.isSafeInteger(search.offset) || search.offset < 0)) {
            throw new TypeError('offset must be a non-negative safe integer');
        }
        const fs = (0, HubSearch_1.hubSearchConnection)();
        if (fs === undefined)
            throw (0, HubSearch_1.hubSearchError)('no-connection');
        if (fs === null)
            throw (0, HubSearch_1.hubSearchError)('connector');
        const wire = { limit, data: search.data === undefined ? true : search.data };
        for (const key of ['types', 'id', 'name', 'info', 'maxDepth', 'minDepth', 'filter', 'offset', 'count']) {
            if (search[key] !== undefined)
                wire[key] = search[key];
        }
        if (context !== undefined)
            wire.context = context;
        if (names.length > 0)
            wire.relations = names;
        const res = await fs.find_nodes(this, wire);
        return {
            items: res.items || [],
            ids: res.ids,
            matched: res.matched === undefined ? res.ids.length : res.matched,
            truncated: res.truncated,
            visited: res.visited,
        };
    }
    /**
     * find with the search on the hub (searchOnHub): the nodes under this node, following relationNames, that match
     * the query, in the order of find.
     * @param {RelationSearch} [relationNames=[]] relation names to follow, exact; [] all. A RegExp: the client walk
     * @param {SpinalHubQuery} [query={}] types, id, name, info
     * @param {SpinalHubSearchOptions} [options={}] limit, fallback
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    async findOnHub(relationNames = [], query = {}, options = {}) {
        const res = await this.searchOnHub({
            ...query,
            ...options,
            relations: relationNames,
        });
        return res.nodes;
    }
    /**
     * findByType with the search on the hub (searchOnHub).
     * @param {string|string[]} relationNames relation names to follow
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findByTypeOnHub(relationNames, nodeType) {
        return this.findOnHub(relationNames, { types: nodeType });
    }
    /**
     * findInContext with the search on the hub (searchOnHub): the nodes under this node in the context that match the
     * query, in the order of findInContext.
     * @param {SpinalContext} context Context to use for the search
     * @param {SpinalHubQuery} [query={}] types, id, name, info
     * @param {SpinalHubSearchOptions} [options={}] limit, fallback
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    async findInContextOnHub(context, query = {}, options = {}) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        const res = await this.searchOnHub({ ...query, ...options, context });
        return res.nodes;
    }
    /**
     * findInContextByType with the search on the hub (searchOnHub).
     * @param {SpinalContext} context Context to use for the search
     * @param {string} nodeType Type of node to find in children
     * @returns {Promise<SpinalNode<any>[]>} The nodes that were found
     */
    findInContextByTypeOnHub(context, nodeType) {
        return this.findInContextOnHub(context, { types: nodeType });
    }
    /**
     * findOneInContext with the search on the hub (searchOnHub): the first node of the walk in the context that
     * matches the query.
     * @param {SpinalContext} context Context to use for the search
     * @param {SpinalHubQuery} query types, id, name, info
     * @returns {Promise<SpinalNode<any> | undefined>} The node, or undefined
     */
    async findOneInContextOnHub(context, query) {
        const nodes = await this.findInContextOnHub(context, query, { limit: 1 });
        return nodes[0];
    }
    /**
     * The node of this info.id under this node (this node included), searched on the hub (searchOnHub): the first one
     * of the walk. For the nodes not loaded yet (the graph service's getNodeAsync).
     * @param {string} id info.id of the node
     * @param {RelationSearch} [relationNames=[]] relation names to follow; [] all
     * @returns {Promise<SpinalNode<any> | undefined>} The node, or undefined
     */
    async findByIdOnHub(id, relationNames = []) {
        if (typeof id !== 'string')
            throw new TypeError('id must be a string');
        const nodes = await this.findOnHub(relationNames, { id });
        return nodes[0];
    }
    /**
     * browseAndClassifyByType with the search on the hub (searchOnHub).
     * @param {string|string[]} relationNames relation names to follow
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     */
    async browseAndClassifyByTypeOnHub(relationNames) {
        return (0, HubSearch_1.classifyByType)(await this.findOnHub(relationNames));
    }
    /**
     * browseAndClassifyByTypeInContext with the search on the hub (searchOnHub).
     * @param {SpinalContext} context Context to use for the search
     * @return {*}  {Promise<{ types: string[]; data: { [type: string]: SpinalNode<any>[] } }>}
     */
    async browseAndClassifyByTypeInContextOnHub(context) {
        return (0, HubSearch_1.classifyByType)(await this.findInContextOnHub(context));
    }
    /** the client walk of searchOnHub: find / findInContext with the predicate of the query */
    async _walkForHubSearch(search, names) {
        var _a;
        const predicate = (0, HubSearch_1.hubQueryPredicate)(search);
        // the hub stops at the first node of the id
        const max = search.id !== undefined ? 1 : (_a = search.limit) !== null && _a !== void 0 ? _a : Infinity;
        const found = [];
        const nodes = search.context
            ? this.visitChildrenInContext(search.context)
            : this.visitChildren(names);
        for await (const node of nodes) {
            if (predicate(node)) {
                found.push(node);
                if (found.length >= max)
                    break;
            }
        }
        return found;
    }
    /**
     * Recursively applies a function to all the children nodes.
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @param {SpinalNodeForEachFunc<SpinalNode<any>>} callback Function to apply to the nodes
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the callback is not a function
     */
    async forEach(relationNames, callback) {
        if (typeof callback !== 'function') {
            throw new TypeError('callback must be a function');
        }
        const nodes = await this.find(relationNames);
        for (const node of nodes) {
            callback(node);
        }
    }
    /**
     * Recursively applies a function to all the children nodes in the context.
     * @param {SpinalContext} context Context to use for the search
     * @param {forEachCallback} callback Function to apply to the nodes
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the callback is not a function
     */
    async forEachInContext(context, callback) {
        if (typeof callback !== 'function') {
            throw new TypeError('callback must be a function');
        }
        const nodes = await this.findInContext(context);
        for (const node of nodes) {
            callback(node);
        }
    }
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
    async map(relationNames, callback) {
        if (typeof callback !== 'function') {
            throw new TypeError('The callback function must be a function');
        }
        const nodes = await this.find(relationNames);
        const results = [];
        for (const node of nodes) {
            results.push(callback(node));
        }
        return results;
    }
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
    async mapInContext(context, callback) {
        if (typeof callback !== 'function') {
            throw new TypeError('The callback function must be a function');
        }
        const nodes = await this.findInContext(context);
        const results = [];
        for (const node of nodes) {
            results.push(callback(node));
        }
        return results;
    }
    /**
     * @param {RelationSearch} relationNames
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    async *visitParents(relationNames) {
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const node of currentGen) {
                yield node;
                promises.push(node.getParents(relationNames));
            }
            // eslint-disable-next-line no-await-in-loop
            const childrenArrays = await Promise.all(promises);
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
    }
    /**
     * @param {SpinalContext<any>} context
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    async *visitParentsInContext(context, relationNames = [new RegExp('.*')]) {
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const node of currentGen) {
                yield node;
                promises.push(node.getParentsInContext(context, relationNames));
            }
            // eslint-disable-next-line no-await-in-loop
            const childrenArrays = await Promise.all(promises);
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
    }
    /**
     * @param {RelationSearch} relationNames
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    async *visitChildren(relationNames) {
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const node of currentGen) {
                yield node;
                promises.push(() => node.getChildren(relationNames));
            }
            // nodes of the hub: the children of the whole level the program lacks are asked together
            if ((0, NativeNode_1.isNative)(this)) {
                await native.preloadChildren(currentGen, relationNames === undefined
                    ? []
                    : Array.isArray(relationNames)
                        ? relationNames
                        : [relationNames]);
            }
            const childrenArrays = await (0, Utilities_1.consumeBatch)(promises, 30);
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
    }
    /**
     * @param {SpinalContext<any>} context
     * @return {*}  {AsyncGenerator<SpinalNode<any>, void, void>}
     */
    async *visitChildrenInContext(context, relationNames = [new RegExp('.*')]) {
        if (!(context instanceof SpinalContext_1.SpinalContext)) {
            throw new TypeError('context must be a SpinalContext');
        }
        const seen = new Set([this]);
        let promises = [];
        let nextGen = [this];
        let currentGen = [];
        while (nextGen.length) {
            currentGen = nextGen;
            promises = [];
            nextGen = [];
            for (const node of currentGen) {
                yield node;
                promises.push(() => node.getChildrenInContext(context, relationNames));
            }
            // nodes of the hub: the children of the whole level the program lacks are asked together
            if ((0, NativeNode_1.isNative)(this)) {
                await native.preloadChildren(currentGen, Array.isArray(relationNames) ? relationNames : [relationNames], context);
            }
            const childrenArrays = await (0, Utilities_1.consumeBatch)(promises, 30);
            for (const children of childrenArrays) {
                for (const child of children) {
                    if (!seen.has(child)) {
                        nextGen.push(child);
                        seen.add(child);
                    }
                }
            }
        }
    }
    /**
     * Return the relation list corresponding to the relation type.
     * @param {string} relationType Type of the relation
     * @returns {SpinalMap} Return the relation list corresponding to the relation type
     * @private
     */
    _getChildrenType(relationType) {
        // (a node of the hub has no relation type: every relation, whatever the type asked)
        if ((0, NativeNode_1.isNative)(this))
            return native.childrenTypeView(this);
        return this.children.getElement(relationType);
    }
    /**
     * Return the relation corresponding.
     * @param {string} relationName Name of the relation
     * @returns {SpinalRelation} The relation corresponding
     * @protected
     */
    _getRelation(relationName) {
        if ((0, NativeNode_1.isNative)(this)) {
            return native.getRelation(this, relationName);
        }
        for (const [, relationMap] of this.children) {
            for (const [name, relation] of relationMap) {
                if (name === relationName) {
                    return relation;
                }
            }
        }
    }
    /**
     * Removes a parent relation of the node.
     * @param {AnySpinalRelation} relation Relation to remove
     * @protected
     */
    _removeParent(relation) {
        if ((0, NativeNode_1.isNative)(this))
            return native.removeParent(this, relation);
        const parentLst = this.parents.getElement(relation.getName().get());
        if (parentLst === undefined)
            return;
        for (let i = 0; i < parentLst.length; i += 1) {
            if (parentLst[i].getId().get() === relation.getId().get()) {
                parentLst.splice(i);
                // change the res way
                this.setDirectModificationDate();
                break;
            }
        }
    }
    /**
     * Removes the node from all parent relation the property parents.
     * @protected
     */
    async _removeFromParents() {
        if ((0, NativeNode_1.isNative)(this))
            return native.removeFromParents(this);
        const promises = [];
        for (const [, parent] of this.parents) {
            for (let i = 0; i < parent.length; i += 1) {
                parent[i].load().then((parentRel) => {
                    promises.push(parentRel.removeChild(this));
                });
            }
        }
        await Promise.all(promises);
    }
    /**
     * Adds the relation as parent of the node.
     * @param {AnySpinalRelation} relation Parent relation
     * @protected
     */
    _addParent(relation) {
        if ((0, NativeNode_1.isNative)(this))
            return native.addParent(this, relation);
        const relationName = relation.getName().get();
        if (this.parents.has(relationName)) {
            this.parents
                .getElement(relationName)
                .push(new SpinalNodePointer_1.SpinalNodePointer(relation, true));
        }
        else {
            const list = new index_1.Lst();
            list.push(new SpinalNodePointer_1.SpinalNodePointer(relation, true));
            this.parents.setElement(relationName, list);
            // change the res way
            this.setDirectModificationDate();
        }
    }
    /**
     * Create a new relation for this node.
     * @param {string} relationName Name of the relation
     * @param {string} relationType Type of the relation
     * @protected
     */
    _createRelation(relationName, relationType) {
        if (this._isHubNode()) {
            const made = native.createRelation(this, relationName, relationType);
            this.setDirectModificationDate();
            return made;
        }
        const relation = SpinalRelationFactory_1.SpinalRelationFactory.getNewRelation(this, relationName, relationType);
        if (!this.children.has(relationType)) {
            this.children.setElement(relationType, new SpinalMap_1.SpinalMap());
            // change the res way
            this.setDirectModificationDate();
        }
        this._getChildrenType(relationType).setElement(relationName, relation);
        // change the res way
        this.setDirectModificationDate();
        return relation;
    }
    /**
     * Remove all children relation from the graph.
     * @returns {Promise<void>} An empty promise
     * @protected
     */
    async _removeFromChildren() {
        if ((0, NativeNode_1.isNative)(this))
            return native.removeRelations(this);
        const promises = [];
        for (const [, relationMap] of this.children) {
            for (const [, relation] of relationMap) {
                promises.push(relation.removeFromGraph());
            }
        }
        await Promise.all(promises);
    }
    /**
     * Return all the children relations for the relation names no matter the type of relation
     * @private
     * @param {RelationSearch} [relationNames=[]]
     * @param {SpinalContext} [context] if provided, only relations belonging to this context will be returned
     * @return {*}
     */
    _getValidRelationsChildren(relationNames = [], context) {
        if (!Array.isArray(relationNames)) {
            relationNames = [relationNames];
        }
        for (const searchRelation of relationNames) {
            if (typeof searchRelation !== 'string' &&
                !(searchRelation instanceof RegExp)) {
                throw new TypeError('The RelationNames must be string | RegExp | (string | RegExp)[]');
            }
        }
        if ((0, NativeNode_1.isNative)(this)) {
            return native.validRelations(this, relationNames, context);
        }
        const relations = new Set();
        for (const [, relationMap] of this.children) {
            for (const [name, relation] of relationMap) {
                // if no relation names are provided, return all relations
                if (relationNames.length === 0) {
                    if (context && !relation.belongsToContext(context))
                        continue;
                    relations.add(relation);
                    continue;
                }
                // if relation names are provided,
                // check if the relation name matches any of them
                for (const searchRelation of relationNames) {
                    if (typeof searchRelation === 'string') {
                        if (name === searchRelation) {
                            if (context && !relation.belongsToContext(context))
                                continue;
                            relations.add(relation);
                        }
                    }
                    else if (searchRelation instanceof RegExp) {
                        if (name.match(searchRelation)) {
                            if (context && !relation.belongsToContext(context))
                                continue;
                            relations.add(relation);
                        }
                    }
                }
            }
        }
        return Array.from(relations);
    }
    async _getValidPtrRelationsParents(relationNames = []) {
        if (!Array.isArray(relationNames)) {
            relationNames = [relationNames];
        }
        for (const searchRelation of relationNames) {
            if (typeof searchRelation !== 'string' &&
                !(searchRelation instanceof RegExp)) {
                throw new TypeError('The RelationNames must be string | RegExp | (string | RegExp)[]');
            }
        }
        const ptrParents = new Set();
        for (const [name, nodeRelationLst] of this.parents) {
            if (relationNames.length === 0) {
                for (const nodeRelation of nodeRelationLst) {
                    ptrParents.add(nodeRelation);
                }
            }
            else {
                for (const searchRelation of relationNames) {
                    if (typeof searchRelation === 'string') {
                        if (name === searchRelation) {
                            for (const nodeRelation of nodeRelationLst) {
                                ptrParents.add(nodeRelation);
                            }
                        }
                    }
                    else if (searchRelation instanceof RegExp) {
                        if (name.match(searchRelation)) {
                            for (const nodeRelation of nodeRelationLst) {
                                ptrParents.add(nodeRelation);
                            }
                        }
                    }
                }
            }
        }
        return Array.from(ptrParents);
    }
    /** @private the relation names of a search, checked, as an array */
    _checkedRelationNames(relationNames = []) {
        const names = Array.isArray(relationNames) ? relationNames : [relationNames];
        for (const searchRelation of names) {
            if (typeof searchRelation !== 'string' &&
                !(searchRelation instanceof RegExp)) {
                throw new TypeError('The RelationNames must be string | RegExp | (string | RegExp)[]');
            }
        }
        return names;
    }
    sendEventFunc(eventName, childNode, contextNode) {
        if (this.info.activeEventSender && this.info.activeEventSender.get()) {
            const data = {
                nodeId: this.getId().get(),
                ...(childNode &&
                    !Array.isArray(childNode) && { childId: childNode.getId().get() }),
                ...(childNode &&
                    Array.isArray(childNode) && {
                    childrenIds: childNode.map((node) => node.getId().get()),
                }),
                contextId: contextNode && contextNode.getId().get(),
            };
            const emitter = (0, layout_1.eventEmitter)();
            if (emitter)
                emitter.emit(eventName, data);
        }
    }
}
exports.SpinalNode = SpinalNode;
/**
 * use this static variable to disable the upgrade of relations to LstPtrLst when adding a child.
 * This is useful for performance reasons when adding many children to a node
 * or when the organ using the graph is supposed to only read it.
 * @static
 * @type {boolean}
 */
SpinalNode.DISABLE_UPGRADE_TO_LST_PTR_LST = false;
native.runtime.SpinalNode = SpinalNode;
// parents, children, contextIds and element are attributes of a classic node, and views of a node of the hub
for (const name of ['parents', 'children', 'contextIds', 'element']) {
    Object.defineProperty(SpinalNode.prototype, name, {
        configurable: true,
        enumerable: false,
        get() {
            if (!(0, NativeNode_1.isNative)(this))
                return undefined;
            switch (name) {
                case 'parents':
                    return native.parentsView(this);
                case 'children':
                    return native.childrenView(this);
                case 'contextIds':
                    return native.contextIdsView(this);
                default:
                    return native.hasElement(this)
                        ? new native.ElementPointerView(this)
                        : undefined;
            }
        },
        set(value) {
            if ((0, NativeNode_1.isNative)(this)) {
                if (name === 'element')
                    return native.setElement(this, value);
                throw new Error(`${name} of a node of the hub is kept by the hub: use the methods of the node`);
            }
            // (a classic node: its attribute)
            Object.defineProperty(this, name, {
                value,
                writable: true,
                enumerable: true,
                configurable: true,
            });
        },
    });
}
index_1.spinalCore.register_models([SpinalNode]);
exports.default = SpinalNode;
//# sourceMappingURL=SpinalNode.js.map