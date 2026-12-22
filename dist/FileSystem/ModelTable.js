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
exports.ModelTable = void 0;
const SHARD_BITS = 6;
/**
 * The models of the hub in memory, by server id. V8 makes an object with more
 * than 2^23 keys unusable (each new key renumbers all of them, ~2.5 s) and a Map
 * refuses its 2^23th entry : the models are spread over 64 Maps.
 * @export
 * @class ModelTable
 */
class ModelTable {
    constructor() {
        /**
         * ids of one group (id / 2^32), keyed by (id mod 2^32) / 4 : a Smi, not a boxed number. The hubs now count their
         * ids by 4 (before, they were addresses, multiples of 16): keyed by id / 16, three ids out of four gave a fraction,
         * a boxed number per entry (41 bytes per model instead of 29, reads 2 times slower)
         */
        this._groups = new Map();
        // the two groups used last: the ids of a hub whose ids are addresses spread over a few groups
        this._last_high = NaN;
        this._last_group = undefined;
        this._other_high = NaN;
        this._other_group = undefined;
        /**
         * set while an answer of the hub in JavaScript is evaluated: what FSo[id] gives for a model not in memory (a
         * stand-in, see FileSystem._stand_in), instead of undefined
         */
        this.missing = undefined;
    }
    get(server_id) {
        const sid = +server_id; // an id given as a string is the same model, as in an object
        const high = Math.floor(sid / LOW_SPAN);
        const group = this._group(high, false);
        if (group === undefined)
            return undefined;
        const key = (sid - high * LOW_SPAN) / ID_STEP;
        return group[shardOf(key)].get(key);
    }
    set(server_id, model) {
        const sid = +server_id;
        const high = Math.floor(sid / LOW_SPAN);
        const key = (sid - high * LOW_SPAN) / ID_STEP;
        this._group(high, true)[shardOf(key)].set(key, model);
    }
    has(server_id) {
        const sid = +server_id;
        const high = Math.floor(sid / LOW_SPAN);
        const group = this._group(high, false);
        if (group === undefined)
            return false;
        const key = (sid - high * LOW_SPAN) / ID_STEP;
        return group[shardOf(key)].has(key);
    }
    delete(server_id) {
        const sid = +server_id;
        const high = Math.floor(sid / LOW_SPAN);
        const group = this._group(high, false);
        if (group === undefined)
            return false;
        const key = (sid - high * LOW_SPAN) / ID_STEP;
        return group[shardOf(key)].delete(key);
    }
    count() {
        let count = 0;
        this._groups.forEach((group) => {
            for (const shard of group)
                count += shard.size;
        });
        return count;
    }
    forEach(callback) {
        this._groups.forEach((group, high) => {
            for (const shard of group) {
                shard.forEach((model, key) => callback(model, high * LOW_SPAN + key * ID_STEP));
            }
        });
    }
    /**
     * the table seen as an object { [server_id]: model }, for the programs and
     * the answers of the hub (FSo[id]). Object.keys and for...in on it can't go
     * past 2^23 models, V8 caps the keys of a proxy : use forEach
     * @return {*}  {{ [server_id: number]: Model }}
     * @memberof ModelTable
     */
    asObject() {
        const table = this;
        const handler = {
            get(target, key) {
                const sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.get(target, key);
                const model = table.get(sid);
                return model !== undefined || table.missing === undefined ? model : table.missing(sid);
            },
            set(target, key, value) {
                const sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.set(target, key, value);
                table.set(sid, value);
                return true;
            },
            has(target, key) {
                const sid = serverIdOf(key);
                return sid === sid ? table.has(sid) : Reflect.has(target, key);
            },
            deleteProperty(target, key) {
                const sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.deleteProperty(target, key);
                table.delete(sid);
                return true;
            },
            defineProperty(target, key, descriptor) {
                const sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.defineProperty(target, key, descriptor);
                // a model is a plain property : writable, enumerable and configurable
                if (!('value' in descriptor) || descriptor.configurable === false) {
                    return false;
                }
                table.set(sid, descriptor.value);
                return true;
            },
            ownKeys(target) {
                const keys = [];
                table.forEach((model, sid) => keys.push(String(sid)));
                return keys.concat(Reflect.ownKeys(target));
            },
            getOwnPropertyDescriptor(target, key) {
                const sid = serverIdOf(key);
                if (sid !== sid)
                    return Reflect.getOwnPropertyDescriptor(target, key);
                if (!table.has(sid))
                    return undefined;
                return {
                    value: table.get(sid),
                    writable: true,
                    enumerable: true,
                    configurable: true,
                };
            },
        };
        return new Proxy({}, handler);
    }
    _group(high, create) {
        if (high === this._last_high)
            return this._last_group;
        let group;
        if (high === this._other_high)
            group = this._other_group;
        else {
            group = this._groups.get(high);
            if (group === undefined) {
                if (!create)
                    return undefined;
                group = [];
                for (let i = 0; i < 1 << SHARD_BITS; i++)
                    group.push(new Map());
                this._groups.set(high, group);
            }
        }
        this._other_high = this._last_high;
        this._other_group = this._last_group;
        this._last_high = high;
        this._last_group = group;
        return group;
    }
}
exports.ModelTable = ModelTable;
const LOW_SPAN = 4294967296; // 2^32
const ID_STEP = 4;
/**
 * the ids of the hub are counted by 4, or addresses, multiples of 16 : hashed, so that no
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
    const sid = Number(key);
    return Number.isSafeInteger(sid) && String(sid) === key ? sid : NaN;
}
//# sourceMappingURL=ModelTable.js.map