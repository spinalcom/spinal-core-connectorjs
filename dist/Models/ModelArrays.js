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
exports.ModelArrays = void 0;
var NO_NAMES = Object.freeze([]);
var root = { names: NO_NAMES, next: undefined };
// shared array of names -> its layout
var layouts = new Map([[NO_NAMES, root]]);
/**
 * The arrays of a model the others share. Most models of a graph have the same
 * attribute names as many others (a node, its info, a relation...), the same
 * parent as their brothers, and no process : an array costs 32 bytes empty, and
 * V8 gives it 17 slots at its first push (184 bytes for one item).
 *
 * The shared arrays are frozen : the connector gives a model that changes
 * another array (Model.add_attr, rem_attr, bind, Lst.push...), it never changes
 * a shared one. A program reading _attribute_names or _parents gets the array of
 * the moment, the next change replaces it.
 * @export
 * @class ModelArrays
 */
var ModelArrays = /** @class */ (function () {
    function ModelArrays() {
    }
    /**
     * the attribute names of a model with one more name
     * @static
     * @param {string[]} names
     * @param {string} name
     * @return {*}  {string[]}
     * @memberof ModelArrays
     */
    ModelArrays.withName = function (names, name) {
        var layout = layouts.get(names);
        if (layout === undefined) {
            // an array of its own
            names.push(name);
            return names;
        }
        var next = layout.next === undefined ? undefined : layout.next.get(name);
        if (next === undefined) {
            var longer = names.concat([name]);
            if (longer.length > ModelArrays.max_shared_names ||
                layouts.size >= ModelArrays.max_layouts) {
                return longer;
            }
            next = { names: Object.freeze(longer), next: undefined };
            if (layout.next === undefined)
                layout.next = new Map();
            layout.next.set(name, next);
            layouts.set(next.names, next);
        }
        return next.names;
    };
    /**
     * the attribute names of a model without the one at index
     * @static
     * @param {string[]} names
     * @param {number} index
     * @return {*}  {string[]}
     * @memberof ModelArrays
     */
    ModelArrays.withoutName = function (names, index) {
        if (!layouts.has(names)) {
            names.splice(index, 1);
            return names;
        }
        var fewer = NO_NAMES;
        for (var i = 0; i < names.length; i++) {
            if (i !== index)
                fewer = ModelArrays.withName(fewer, names[i]);
        }
        return fewer;
    };
    /**
     * the parents of a model with one more parent. A model added next to brother
     * (the previous attribute or item of parent) shares its array when it holds
     * only parent
     * @static
     * @param {Model[]} parents
     * @param {Model} parent
     * @param {Model} [brother]
     * @return {*}  {Model[]}
     * @memberof ModelArrays
     */
    ModelArrays.withParent = function (parents, parent, brother) {
        if (parents.length === 0) {
            var shared = brother != null ? brother._parents : undefined;
            if (shared !== undefined &&
                shared.length === 1 &&
                shared[0] === parent &&
                Object.isFrozen(shared)) {
                return shared;
            }
            return Object.freeze([parent]);
        }
        if (Object.isFrozen(parents))
            return parents.concat([parent]);
        parents.push(parent);
        return parents;
    };
    /**
     * the parents of a model without the one at index
     * @static
     * @param {Model[]} parents
     * @param {number} index
     * @return {*}  {Model[]}
     * @memberof ModelArrays
     */
    ModelArrays.withoutParent = function (parents, index) {
        if (!Object.isFrozen(parents)) {
            parents.splice(index, 1);
            return parents;
        }
        if (parents.length === 1)
            return ModelArrays.NO_PARENTS;
        var fewer = parents.slice();
        fewer.splice(index, 1);
        return fewer;
    };
    /**
     * the processes of a model with one more process
     * @static
     * @param {Process[]} processes
     * @param {Process} process
     * @return {*}  {Process[]}
     * @memberof ModelArrays
     */
    ModelArrays.withProcess = function (processes, process) {
        if (processes === ModelArrays.NO_PROCESSES)
            return [process];
        processes.push(process);
        return processes;
    };
    /**
     * a model of an answer of the hub keeps only what its own arrays hold
     * (attribute names past max_shared_names, several parents)
     * @static
     * @param {Model} model
     * @memberof ModelArrays
     */
    ModelArrays.compact = function (model) {
        if (model._parents.length > 0 && !Object.isFrozen(model._parents)) {
            model._parents = model._parents.slice();
        }
        var names = model._attribute_names;
        if (names.length > 0 && !layouts.has(names)) {
            model._attribute_names = names.slice();
        }
    };
    /** names beyond which a model (a map, a set) gets an array of its own */
    ModelArrays.max_shared_names = 32;
    /** layouts of names known at most, the next ones are not shared */
    ModelArrays.max_layouts = 16384;
    ModelArrays.NO_NAMES = NO_NAMES;
    ModelArrays.NO_PARENTS = Object.freeze([]);
    ModelArrays.NO_PROCESSES = Object.freeze([]);
    return ModelArrays;
}());
exports.ModelArrays = ModelArrays;
//# sourceMappingURL=ModelArrays.js.map