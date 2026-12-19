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
var __values = (this && this.__values) || function(o) {
    var s = typeof Symbol === "function" && Symbol.iterator, m = s && o[s], i = 0;
    if (m) return m.call(o);
    if (o && typeof o.length === "number") return {
        next: function () {
            if (o && i >= o.length) o = void 0;
            return { value: o && o[i++], done: !o };
        }
    };
    throw new TypeError(s ? "Object is not iterable." : "Symbol.iterator is not defined.");
};
exports.__esModule = true;
exports.ModelTable = void 0;
var SHARD_BITS = 6;
/**
 * The models of the hub in memory, by server id. V8 makes an object with more
 * than 2^23 keys unusable (each new key renumbers all of them, ~2.5 s) and a Map
 * refuses its 2^23th entry : the models are spread over 64 Maps.
 * @export
 * @class ModelTable
 */
var ModelTable = /** @class */ (function () {
    function ModelTable() {
        /** ids below 2^34 of one group (id / 2^34), keyed by (id mod 2^34) / 16 : a Smi, not a boxed number */
        this._groups = new Map();
        this._last_high = NaN;
        this._last_group = undefined;
        /**
         * set while an answer of the hub in JavaScript is evaluated: what FSo[id] gives for a model not in memory (a
         * stand-in, see FileSystem._stand_in), instead of undefined
         */
        this.missing = undefined;
    }
    ModelTable.prototype.get = function (server_id) {
        var sid = +server_id; // an id given as a string is the same model, as in an object
        var high = Math.floor(sid / LOW_SPAN);
        var group = this._group(high, false);
        if (group === undefined)
            return undefined;
        var key = (sid - high * LOW_SPAN) / 16;
        return group[shardOf(key)].get(key);
    };
    ModelTable.prototype.set = function (server_id, model) {
        var sid = +server_id;
        var high = Math.floor(sid / LOW_SPAN);
        var key = (sid - high * LOW_SPAN) / 16;
        this._group(high, true)[shardOf(key)].set(key, model);
    };
    ModelTable.prototype.has = function (server_id) {
        var sid = +server_id;
        var high = Math.floor(sid / LOW_SPAN);
        var group = this._group(high, false);
        if (group === undefined)
            return false;
        var key = (sid - high * LOW_SPAN) / 16;
        return group[shardOf(key)].has(key);
    };
    ModelTable.prototype["delete"] = function (server_id) {
        var sid = +server_id;
        var high = Math.floor(sid / LOW_SPAN);
        var group = this._group(high, false);
        if (group === undefined)
            return false;
        var key = (sid - high * LOW_SPAN) / 16;
        return group[shardOf(key)]["delete"](key);
    };
    ModelTable.prototype.count = function () {
        var count = 0;
        this._groups.forEach(function (group) {
            var e_1, _a;
            try {
                for (var group_1 = __values(group), group_1_1 = group_1.next(); !group_1_1.done; group_1_1 = group_1.next()) {
                    var shard = group_1_1.value;
                    count += shard.size;
                }
            }
            catch (e_1_1) { e_1 = { error: e_1_1 }; }
            finally {
                try {
                    if (group_1_1 && !group_1_1.done && (_a = group_1["return"])) _a.call(group_1);
                }
                finally { if (e_1) throw e_1.error; }
            }
        });
        return count;
    };
    ModelTable.prototype.forEach = function (callback) {
        this._groups.forEach(function (group, high) {
            var e_2, _a;
            try {
                for (var group_2 = __values(group), group_2_1 = group_2.next(); !group_2_1.done; group_2_1 = group_2.next()) {
                    var shard = group_2_1.value;
                    shard.forEach(function (model, key) { return callback(model, high * LOW_SPAN + key * 16); });
                }
            }
            catch (e_2_1) { e_2 = { error: e_2_1 }; }
            finally {
                try {
                    if (group_2_1 && !group_2_1.done && (_a = group_2["return"])) _a.call(group_2);
                }
                finally { if (e_2) throw e_2.error; }
            }
        });
    };
    /**
     * the table seen as an object { [server_id]: model }, for the programs and
     * the answers of the hub (FSo[id]). Object.keys and for...in on it can't go
     * past 2^23 models, V8 caps the keys of a proxy : use forEach
     * @return {*}  {{ [server_id: number]: Model }}
     * @memberof ModelTable
     */
    ModelTable.prototype.asObject = function () {
        var table = this;
        var handler = {
            get: function (target, key) {
                var sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.get(target, key);
                var model = table.get(sid);
                return model !== undefined || table.missing === undefined ? model : table.missing(sid);
            },
            set: function (target, key, value) {
                var sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.set(target, key, value);
                table.set(sid, value);
                return true;
            },
            has: function (target, key) {
                var sid = serverIdOf(key);
                return sid === sid ? table.has(sid) : Reflect.has(target, key);
            },
            deleteProperty: function (target, key) {
                var sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.deleteProperty(target, key);
                table["delete"](sid);
                return true;
            },
            defineProperty: function (target, key, descriptor) {
                var sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.defineProperty(target, key, descriptor);
                // a model is a plain property : writable, enumerable and configurable
                if (!('value' in descriptor) || descriptor.configurable === false) {
                    return false;
                }
                table.set(sid, descriptor.value);
                return true;
            },
            ownKeys: function (target) {
                var keys = [];
                table.forEach(function (model, sid) { return keys.push(String(sid)); });
                return keys.concat(Reflect.ownKeys(target));
            },
            getOwnPropertyDescriptor: function (target, key) {
                var sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.getOwnPropertyDescriptor(target, key);
                if (!table.has(sid))
                    return undefined;
                return {
                    value: table.get(sid),
                    writable: true,
                    enumerable: true,
                    configurable: true
                };
            }
        };
        return new Proxy({}, handler);
    };
    ModelTable.prototype._group = function (high, create) {
        if (high === this._last_high)
            return this._last_group;
        var group = this._groups.get(high);
        if (group === undefined) {
            if (!create)
                return undefined;
            group = [];
            for (var i = 0; i < 1 << SHARD_BITS; i++)
                group.push(new Map());
            this._groups.set(high, group);
        }
        this._last_high = high;
        this._last_group = group;
        return group;
    };
    return ModelTable;
}());
exports.ModelTable = ModelTable;
var LOW_SPAN = 17179869184; // 2^34
/**
 * the ids of the hub are addresses, multiples of 16 : hashed, so that no
 * pattern of them fills one Map
 */
function shardOf(key) {
    return Math.imul(key, 0x9e3779b1) >>> (32 - SHARD_BITS);
}
/**
 * the server id a property name stands for : its canonical decimal form only,
 * the one of FSo[id]. "1e3" or "012" stay properties of their own, as in an object
 * @param {(string | symbol)} key
 * @return {*}  {number} NaN when it is not one
 */
function serverIdOf(key) {
    if (typeof key !== 'string')
        return NaN;
    var sid = Number(key);
    return Number.isSafeInteger(sid) && String(sid) === key ? sid : NaN;
}
//# sourceMappingURL=ModelTable.js.map