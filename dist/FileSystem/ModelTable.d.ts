import type { Model } from '../Models/Model';
/**
 * The models of the hub in memory, by server id. V8 makes an object with more
 * than 2^23 keys unusable (each new key renumbers all of them, ~2.5 s) and a Map
 * refuses its 2^23th entry : the models are spread over 64 Maps.
 * @export
 * @class ModelTable
 */
export declare class ModelTable {
    private _shards;
    /**
     * set while an answer of the hub in JavaScript is evaluated: what FSo[id] gives for a model not in memory (a
     * stand-in, see FileSystem._stand_in), instead of undefined
     */
    missing: ((server_id: number) => Model) | undefined;
    constructor();
    get(server_id: number): Model | undefined;
    set(server_id: number, model: Model): void;
    has(server_id: number): boolean;
    delete(server_id: number): boolean;
    count(): number;
    forEach(callback: (model: Model, server_id: number) => void): void;
    /**
     * the table seen as an object { [server_id]: model }, for the programs and
     * the answers of the hub (FSo[id]). Object.keys and for...in on it can't go
     * past 2^23 models, V8 caps the keys of a proxy : use forEach
     * @return {*}  {{ [server_id: number]: Model }}
     * @memberof ModelTable
     */
    asObject(): {
        [server_id: number]: Model;
    };
    /**
     * the ids of the hub are addresses, multiples of 16 : hashed, so that no
     * pattern of them fills one Map
     * @private
     * @param {number} sid
     * @return {*}  {Map<number, Model>}
     * @memberof ModelTable
     */
    private _shard;
}
