import type { IFsData } from '../../interfaces/IFsData';
import type { SpinalLoadCallBack } from '../../interfaces/SpinalLoadCallBack';
import { Model } from '../../Models/Model';
/**
 * @export
 * @class Ptr
 * @extends {Model}
 * @template T
 */
export declare class Ptr<T extends Model = any> extends Model {
    /**
     * @static
     * @type {string}
     * @memberof Ptr
     */
    static _constructorName: string;
    /**
     * @type {{ model?: T; value?: any }}
     * @memberof Ptr
     */
    data: {
        model?: T;
        value?: any;
    };
    /**
     * Creates an instance of Ptr.
     * @param {*} [model]
     * @memberof Ptr
     */
    constructor(model?: any);
    /**
     * @return {*}  {Promise<T>}
     * @memberof Ptr
     */
    load(): Promise<T>;
    /**
     * @param {SpinalLoadCallBack<T>} callback
     * @memberof Ptr
     */
    load(callback: SpinalLoadCallBack<T>): void;
    /**
     * @param {IFsData} out
     * @memberof Ptr
     */
    _get_fs_data(out: IFsData): void;
    /**
     * @protected
     * @param {(number | T)} model
     * @return {*}  {boolean}
     * @memberof Ptr
     */
    protected _set(model: number | T): boolean;
    /**
     * @protected
     * @return {*}
     * @memberof Ptr
     */
    /**
     * the state of the pointer: the id its target has on the hub, 0 when it has none (it gave "[object Object]")
     */
    protected _get_state(): string;
    /** the pointer takes the target of a state (an id on the hub); a state without one leaves it as it is */
    _set_state(str: string, _map: unknown): boolean;
    /** the id its target has on the hub, undefined when it has none (yet) */
    private _target_id;
    /**
     * true for the same pointer, a pointer to the same model, or the id of its target on the hub. Without it a pointer
     * was equal to every pointer (Model.equals: no attribute on either side): indexOf, contains and remove of a list
     * of pointers took the first one
     */
    equals(m: Model | number): boolean;
    /** a pointer of the same class to the same target (Model.deep_copy gave a pointer to nothing) */
    deep_copy(): Ptr<T>;
}
type _Ptr<T extends Model = any> = Ptr<T>;
declare global {
    export namespace spinal {
        type Ptr<T extends Model = any> = _Ptr<T>;
    }
}
export {};
