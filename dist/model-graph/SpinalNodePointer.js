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
exports.SpinalNodePointer = void 0;
const index_1 = require("../index");
const SpinalNode_1 = require("./Nodes/SpinalNode");
const BaseSpinalRelation_1 = require("./Relations/BaseSpinalRelation");
const NativeNode_1 = require("./Nodes/NativeNode");
/**
 * Wrapper over SpinalNodePointer containing some information about the pointed element
 * @class SpinalNodePointer
 * @extends {Model}
 * @template T extends Model
 */
class SpinalNodePointer extends index_1.Model {
    /**
     * Constructor for the SpinalNodePointer class.
     * @param {T} element Element to wich the SpinalNodePointer will point
     * @param blockRights determine if the pointer is a pbr
     */
    constructor(element, blockRights = false) {
        super();
        if (index_1.FileSystem._sig_server === false)
            return;
        // (the relation of a node of the hub is no model: what points to it is computed, as in node.parents)
        if ((0, NativeNode_1.isNativeRelation)(element))
            return (0, NativeNode_1.pointerToRelation)(element);
        this.add_attr({
            ptr: blockRights ? new index_1.Pbr() : new index_1.Ptr(),
            info: {},
        });
        this.setElement(element);
    }
    /**
     * Sets pointer to point to an element.
     * @param {T} element Element to point to
     * @throws {TypeError} If the element is not a Model
     */
    setElement(element) {
        if (!(element instanceof index_1.Model)) {
            throw new TypeError('The pointed value must be a Model');
        }
        if (element instanceof SpinalNode_1.SpinalNode ||
            element instanceof BaseSpinalRelation_1.BaseSpinalRelation) {
            this.info.mod_attr('pointedId', element.getId());
            this.info.mod_attr('pointedType', element.getType());
        }
        this.ptr.set(element);
    }
    /**
     * Loads the model to which the pointer is pointing.
     * @returns {Promise<T>} The model to which the pointer is pointing
     */
    load() {
        return new Promise((resolve) => {
            if (this.ptr) {
                if (this.ptr.data.model)
                    return resolve(this.ptr.data.model);
                if (this.ptr.data.value) {
                    if (typeof index_1.FileSystem._objects[this.ptr.data.value] !== 'undefined') {
                        return resolve(index_1.FileSystem._objects[this.ptr.data.value]);
                    }
                    if (typeof index_1.FileSystem._tmp_objects[this.ptr.data.value] !== 'undefined') {
                        return resolve(index_1.FileSystem._tmp_objects[this.ptr.data.value]);
                    }
                }
            }
            this.ptr.load(resolve);
        });
    }
    /**
     * Unsets the pointer. The pointer shouldn't be used after that.
     */
    unset() {
        this.info.rem_attr('pointedId');
        this.info.rem_attr('pointedType');
        this.ptr.set(0);
    }
    /**
     * Returns the id of the pointed element.
     * @returns {Str}  Id of the pointed element
     */
    getId() {
        return this.info.pointedId;
    }
    /**
     * This function returns the type of the pointed element.
     * @returns {Str} Type of the pointed element
     */
    getType() {
        return this.info.pointedType;
    }
}
exports.SpinalNodePointer = SpinalNodePointer;
index_1.spinalCore.register_models([SpinalNodePointer]);
exports.default = SpinalNodePointer;
//# sourceMappingURL=SpinalNodePointer.js.map