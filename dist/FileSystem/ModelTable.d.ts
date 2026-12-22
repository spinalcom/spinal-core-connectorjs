import type { Model } from '../Models/Model';
/**
 * The models of the hub in memory, by server id. V8 makes an object with more
 * than 2^23 keys unusable (each new key renumbers all of them, ~2.5 s) and a Map
 * refuses its 2^23th entry : the models are spread over 64 Maps.
 * @export
 * @class ModelTable
 */
export declare class ModelTable {
    /**
     * ids of one group (id / 2^32), keyed by (id mod 2^32) / 4 : a Smi, not a boxed number. The hubs now count their
     * ids by 4 (before, they were addresses, multiples of 16): keyed by id / 16, three ids out of four gave a fraction,
     * a boxed number per entry (41 bytes per model instead of 29, reads 2 times slower)
     */
    private _groups;
    private _last_high;
    private _last_group;
    private _other_high;
    private _other_group;
    /**
     * set while an answer of the hub in JavaScript is evaluated: what FSo[id] gives for a model not in memory (a
     * stand-in, see FileSystem._stand_in), instead of undefined
     */
    missing: ((server_id: number) => Model) | undefined;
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
    private _group;
}
