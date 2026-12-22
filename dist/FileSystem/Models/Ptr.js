"use strict";
/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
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
exports.Ptr = void 0;
const Model_1 = require("../../Models/Model");
const ModelProcessManager_1 = require("../../ModelProcessManager");
const FileSystem_1 = require("../FileSystem");
/**
 * @export
 * @class Ptr
 * @extends {Model}
 * @template T
 */
class Ptr extends Model_1.Model {
    /**
     * Creates an instance of Ptr.
     * @param {*} [model]
     * @memberof Ptr
     */
    constructor(model) {
        super();
        /**
         * @type {{ model?: T; value?: any }}
         * @memberof Ptr
         */
        this.data = {};
        this._set(model);
    }
    /**
     * @param {SpinalLoadCallBack<T>} [callback]
     * @return {*}  {Promise<T>}
     * @memberof Ptr
     */
    load(callback) {
        var _a, _b;
        if (this.data.model != null) {
            if (typeof callback === 'function') {
                callback(this.data.model, false);
            }
            else {
                return Promise.resolve(this.data.model);
            }
        }
        else {
            if (this.data.value === 0)
                console.error(`Ptr ${this._server_id} load with value 0.`);
            if (typeof callback === 'function') {
                (_a = FileSystem_1.FileSystem.get_inst()) === null || _a === void 0 ? void 0 : _a.load_ptr(this.data.value, callback);
            }
            else {
                return (_b = FileSystem_1.FileSystem.get_inst()) === null || _b === void 0 ? void 0 : _b.load_ptr(this.data.value);
            }
        }
    }
    /**
     * @param {IFsData} out
     * @memberof Ptr
     */
    _get_fs_data(out) {
        FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
        if (this.data.model != null) {
            if (!FileSystem_1.FileSystem._register(out, this.data.model)) {
                // the batch is full : the pointer is written in the next one
                out.later.push(this);
                return;
            }
            if (out.w)
                out.w.ptr(this._server_id, this.data.model._server_id);
            else
                out.mod += `C ${this._server_id} ${this.data.model._server_id} `;
            this.data.value = this.data.model._server_id;
            if (this.data.model._server_id & 3) {
                // several pointers may wait for the same model (bug hunt 2026-12-19, round 12)
                const tmp = this.data.model._server_id;
                const waiting = FileSystem_1.FileSystem._ptr_to_update[tmp];
                if (waiting === undefined || waiting === this)
                    FileSystem_1.FileSystem._ptr_to_update[tmp] = this;
                else if (!Array.isArray(waiting))
                    FileSystem_1.FileSystem._ptr_to_update[tmp] = [waiting, this];
                else if (waiting.indexOf(this) < 0)
                    waiting.push(this);
            }
        }
        else {
            if (out.w && typeof this.data.value === 'number')
                out.w.ptr(this._server_id, this.data.value);
            else if (out.w)
                out.w.raw(this._server_id, String(this.data.value));
            else
                out.mod += `C ${this._server_id} ${this.data.value} `;
        }
    }
    /**
     * @protected
     * @param {(number | T)} model
     * @return {*}  {boolean}
     * @memberof Ptr
     */
    _set(model) {
        if (typeof model === 'number') {
            const res = this.data.value !== model;
            this.data = {
                value: model,
            };
            return res;
        }
        if (model instanceof Model_1.Model) {
            // a model the hub does not have yet has no id to compare: another model is a change (from one unsaved model
            // to another, set answered false and no bind was called)
            const res = model._server_id == null ? this.data.model !== model : this.data.value !== model._server_id;
            this.data = {
                model: model,
                value: model._server_id,
            };
            return res;
        }
        return false;
    }
    /**
     * @protected
     * @return {*}
     * @memberof Ptr
     */
    /**
     * the state of the pointer: the id its target has on the hub, 0 when it has none (it gave "[object Object]")
     */
    _get_state() {
        const target = this._target_id();
        return String(typeof target === 'number' ? target : 0);
    }
    /** the pointer takes the target of a state (an id on the hub); a state without one leaves it as it is */
    _set_state(str, _map) {
        const id = Number(str);
        if (!(id > 0) || this._target_id() === id)
            return false;
        return this.set(id);
    }
    /** the id its target has on the hub, undefined when it has none (yet) */
    _target_id() {
        const data = this.data;
        const id = data.model != null && data.model._server_id != null ? data.model._server_id : data.value;
        return typeof id === 'number' ? id : undefined;
    }
    /**
     * true for the same pointer, a pointer to the same model, or the id of its target on the hub. Without it a pointer
     * was equal to every pointer (Model.equals: no attribute on either side): indexOf, contains and remove of a list
     * of pointers took the first one
     */
    equals(m) {
        if (this === m)
            return true;
        if (typeof m === 'number')
            return this._target_id() === m;
        if (!(m instanceof Ptr))
            return false;
        const mine = this.data.model;
        const theirs = m.data.model;
        if (mine != null && theirs != null)
            return mine === theirs;
        // one of them (or both) only knows the id of its target
        const a = this._target_id();
        const b = m._target_id();
        if (mine != null || theirs != null)
            return a !== undefined && a === b;
        return this.data.value === m.data.value;
    }
    /** a pointer of the same class to the same target (Model.deep_copy gave a pointer to nothing) */
    deep_copy() {
        const named = ModelProcessManager_1.ModelProcessManager._def[ModelProcessManager_1.ModelProcessManager.get_object_class(this)];
        const ctor = named !== undefined && this instanceof named ? named : this.constructor;
        let res;
        try {
            res = new ctor();
        }
        catch (error) {
            res = new Ptr();
        }
        if (!(res instanceof Ptr))
            res = new Ptr();
        if (this.data.model != null)
            res.data = { model: this.data.model, value: this.data.model._server_id };
        else if (this.data.value !== undefined)
            res.data = { value: this.data.value };
        return res;
    }
}
exports.Ptr = Ptr;
/**
 * @static
 * @type {string}
 * @memberof Ptr
 */
Ptr._constructorName = 'Ptr';
//# sourceMappingURL=Ptr.js.map