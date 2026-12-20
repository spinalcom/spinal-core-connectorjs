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
        this._shards = [];
        /**
         * set while an answer of the hub in JavaScript is evaluated: what FSo[id] gives for a model not in memory (a
         * stand-in, see FileSystem._stand_in), instead of undefined
         */
        this.missing = undefined;
        for (let i = 0; i < 1 << SHARD_BITS; i++)
            this._shards.push(new Map());
    }
    get(server_id) {
        const sid = +server_id; // an id given as a string is the same model, as in an object
        return this._shard(sid).get(sid);
    }
    set(server_id, model) {
        const sid = +server_id;
        this._shard(sid).set(sid, model);
    }
    has(server_id) {
        const sid = +server_id;
        return this._shard(sid).has(sid);
    }
    delete(server_id) {
        const sid = +server_id;
        return this._shard(sid).delete(sid);
    }
    count() {
        let count = 0;
        for (const shard of this._shards)
            count += shard.size;
        return count;
    }
    forEach(callback) {
        for (const shard of this._shards) {
            shard.forEach((model, sid) => callback(model, sid));
        }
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
    /**
     * the ids of the hub are addresses, multiples of 16 : hashed, so that no
     * pattern of them fills one Map
     * @private
     * @param {number} sid
     * @return {*}  {Map<number, Model>}
     * @memberof ModelTable
     */
    _shard(sid) {
        const low = (sid / 16) | 0;
        const high = (sid / 68719476736) | 0; // 2^36
        return this._shards[Math.imul(low ^ high, 0x9e3779b1) >>> (32 - SHARD_BITS)];
    }
}
exports.ModelTable = ModelTable;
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