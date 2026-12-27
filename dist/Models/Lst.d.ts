import type { IFlatModelMap } from '../interfaces/IFlatModelMap';
import type { IFsData } from '../interfaces/IFsData';
import type { IStateMap } from '../interfaces/IStateMap';
import type { SpinalFilterFunction } from '../interfaces/SpinalFilterFunction';
import type { SpinalSortFunction } from '../interfaces/SpinalSortFunction';
import { Model } from './Model';
/**
 * a change of a list made here, kept to be sent as such: a push (A; again: of an item the list held already), the
 * remove of an item (X: its first occurrence), or at an index (S: removed items go, items take their place). alone: a
 * push in a command of its own (see Lst._take_and_push)
 */
export type ListChange = {
    op: 'A' | 'X';
    item: Model;
    again?: boolean;
    alone?: boolean;
} | {
    op: 'S';
    index: number;
    removed: number;
    items: Model[];
};
/**
 * Bese representation of an Array
 * @export
 * @class Lst
 * @extends {Model}
 * @template T
 */
export declare class Lst<T extends Model = any> extends Model {
    /**
     * @static
     * @type {string}
     * @memberof Lst
     */
    static _constructorName: string;
    /**
     * @type {number}
     * @memberof Lst
     */
    length: number;
    /**
     * the changes made here since the list was last written, sent as such to the hubs that take them: the pushes and
     * removes (SpinalHub 4.5.0, docs/feature-merge-ops.md), and the changes at an index, 'S' (SpinalHub 4.6.15 alpha,
     * docs/feature-list-delta.md); undefined: none; null: the whole list is written
     */
    _merge_ops?: ListChange[] | null;
    /**
     * the version of the hub the changes of _merge_ops were made on (the _lv the list had at the first of them):
     * given with a change at an index, which the hub makes on that version only. SENT, SENT_AT: on the list the
     * request in flight makes, whose version its answer brings
     */
    _mb?: number;
    /**
     * the version of the list on the hub this list is at, when the hub gave it (SpinalHub 4.6.15 alpha, 'list-delta',
     * docs/feature-list-delta.md): the hub then sends a change of the list as the items put in and taken out at an
     * index, made on a version, and it is applied only to that version (_list_splice). Undefined once the list changed
     * any other way (here, or by a whole list without a version). SENT, SENT_AT: the list was written to the hub and
     * not changed since, the answer brings its version (_list_ack)
     */
    _lv?: number;
    /** the session _lv was given in: a version says nothing in another one (the hub restarted) */
    _le?: unknown;
    /** a list of this class is always written whole (a Directory: the hub keeps its names unique) */
    static _whole_lists_only: boolean;
    /**
     * Creates an instance of Lst.
     * @param {*} [data]
     * @memberof Lst
     */
    constructor(data?: any);
    /**
     * @return {*}  {number}
     * @memberof Lst
     */
    static_length(): number;
    /**
     * @protected
     * @return {*}  {number}
     * @memberof Lst
     */
    protected default_value(): number;
    /**
     * @protected
     * @return {*}  {*}
     * @memberof Lst
     */
    protected base_type(): any;
    /**
     * @return {*}  {ReturnType<T['get']>[]}
     * @memberof Lst
     */
    get(): ReturnType<T['get']>[];
    /**
     * @return {*}  {[number]}
     * @memberof Lst
     */
    size(): [number];
    /**
     * @return {*}  {string}
     * @memberof Lst
     */
    toString(): string;
    /**
     * @param {Lst<T>} lst
     * @return {*}  {boolean}
     * @memberof Lst
     */
    equals(lst: Lst<T>): boolean;
    /**
     * @param {*} value
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    push(value: any, force?: boolean): void;
    /**
     * item is about to take a place in the list (the places are still as they were); again: the list was a parent of
     * it already. Keeps the count of the items held twice (heldTwice) up to date, and makes it at the first item held
     * twice.
     */
    private _hold;
    /**
     * see Model._unlink. With the count of the items held twice, an item leaving its place (name: its index) is known
     * to be held elsewhere without searching the list.
     */
    protected _unlink(item: Model, name: string): void;
    /**
     * a change of the items: the list is no longer at the version the hub gave. Made here (not one the hub sends), it
     * is kept to be sent as such: change, or none for a change that is written as the whole list
     */
    private _note;
    /**
     * removed taken out and added put at the end, in one walk and one signal; sent as the removes and the pushes they are.
     * No item twice, in the list nor in added (HubConnection.sendDifference: thousands of them after a restart; one by
     * one, each remove moved the rest of the list)
     * An item with an id may have been lost by the hub with the changes: it is pushed alone (the hub ignores a whole push
     * when it does not have one of its items: those pushed with it were lost too)
     */
    _take_and_push(removed: T[], added: T[]): void;
    /** a change made here that goes as the whole list */
    private _merge_off;
    /** changes at an index kept per list between two requests; past it the whole list is written */
    static _max_changes: number;
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    pop(): T;
    /**
     * @memberof Lst
     */
    clear(): void;
    /**
     * @param {*} value
     * @return {*}  {number}
     * @memberof Lst
     */
    unshift(value: any): number;
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    shift(): T;
    /**
     * @param {T} item
     * @memberof Lst
     */
    remove(item: T | ReturnType<T['get']>): void;
    /** removes the item at index: sent as a remove of that item (merge ops) */
    private _remove_at;
    /**
     * @param {T} item
     * @memberof Lst
     */
    remove_ref(item: T | ReturnType<T['get']>): void;
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T[]}
     * @memberof Lst
     */
    filter(f: SpinalFilterFunction<T>): T[];
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T}
     * @memberof Lst
     */
    detect(f: SpinalFilterFunction<T>): T;
    /**
     * @param {SpinalSortFunction<T>} sort
     * @return {*}  {Array<T>}
     * @memberof Lst
     */
    sorted(sort: SpinalSortFunction<T>): Array<T>;
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {boolean}
     * @memberof Lst
     */
    has(f: SpinalFilterFunction<T>): boolean;
    /**
     * @param {T} value
     * @return {*}  {(number | -1)} -1 if not found
     * @memberof Lst
     */
    indexOf(value: T | ReturnType<T['get']>): number | -1;
    /**
     * @param {T} value
     * @return {*}  {number}
     * @memberof Lst
     */
    indexOf_ref(value: T | ReturnType<T['get']>): number;
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    contains(value: T | ReturnType<T['get']>): boolean;
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    contains_ref(value: T | ReturnType<T['get']>): boolean;
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    toggle(value: T | ReturnType<T['get']>): boolean;
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    toggle_ref(value: T | ReturnType<T['get']>): boolean;
    /**
     * @param {number} begin
     * @param {number} [end=this.length]
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    slice(begin: number, end?: number): Lst<T>;
    /**
     * @param {Lst<T>} new_tab
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    concat(new_tab: any, force?: boolean): void;
    /**
     * @param {number} index
     * @param {number} [n=1]
     * @return {*}  {void}
     * @memberof Lst
     */
    splice(index: number, n?: number): void;
    /**
     * @param {number} index
     * @param {(Lst<T> | T[] | Lst<any> | any[])} lst
     * @memberof Lst
     */
    insert(index: number, lst: Lst<T> | T[] | ReturnType<T['get']>[]): void;
    /**
     * @param {number} index
     * @param {T} val
     * @return {*}  {void}
     * @memberof Lst
     */
    set_or_push(index: number, val: T | ReturnType<T['get']>): void;
    /**
     * replaces the item at an index (name: the index as text), as set_or_push and set_state do: the index is not an
     * attribute name. Model.mod_attr left it in _attribute_names of the list, one name per index ever replaced, each
     * later replace scanning them all (a list of 40,000 items the hub sent again shifted took seconds)
     */
    mod_attr(name: string, instanceOfModel: any, signal_change?: boolean): void;
    /** see Model._holds_also: the items too */
    protected _holds_also(item: Model, except: string): boolean;
    /**
     * the hub gave the whole list with its version, in the session epoch: the list is at that version (called once
     * its items are in place). Without a version or a session: at none
     */
    _list_at(version: number | undefined, epoch?: unknown): void;
    /**
     * the hub sends the whole list with its version (SpinalHub 'list-delta'): the items (a model, or nothing for an
     * item to leave as it is) are put in place, unless the list is at a later version of the same session (an answer
     * that comes after a later one)
     */
    _list_set(version: number, epoch: unknown, items: any[]): void;
    /**
     * A change of the list the hub sends as such (SpinalHub 'list-delta'): at index, removed items go and items come,
     * which makes the version of the list given, of length items. Applied only when the list is at the version before,
     * of the same session. True when the list is now at that version or after (a change it has already is skipped);
     * false when it cannot be applied (the caller asks the hub for the whole list): the list was changed here, a change
     * before this one never came, the version is of another session.
     */
    _list_splice(version: number, epoch: unknown, index: number, removed: number, items: Model[], length: number): boolean;
    /**
     * The answer of the hub to the changes of this list a request carried (SpinalHub 'list-delta'). version: the list
     * of the hub is the one this list was when written, at that version; undefined: it is not (another program changed
     * it meanwhile, a change was refused), the hub sends its list. True when the list must be written again, whole:
     * the hub refused its changes at an index, which the list of the hub therefore lacks.
     */
    _list_ack(version: number | undefined, epoch: unknown): boolean;
    /** _lv, _mb: the list was written to the hub (SENT_AT: with changes at an index), its version comes with the answer */
    static readonly SENT = -1;
    static readonly SENT_AT = -2;
    /**
     * removed items go at index, items take their place: one pass over the items after index, whatever the length
     * before it. A class that redefines how an item is put or taken (push, pop, mod_attr, set_or_push, trim) has its
     * methods called, as for a whole list of the hub.
     */
    protected _splice_in(index: number, removed: number, items: Model[]): void;
    /**
     * @param {number} size
     * @memberof Lst
     */
    trim(size: number): void;
    /**
     * @param {string} sep
     * @return {*}  {string}
     * @memberof Lst
     */
    join(sep: string): string;
    /**
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    deep_copy(): Lst<T>;
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    back(): T;
    /**
     * @return {*}  {boolean}
     * @memberof Lst
     */
    real_change(): boolean;
    /**
     * @protected
     * @param {Lst<T>} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    protected _set(value: Lst<T> | ReturnType<T['get']>[] | T[]): boolean;
    /**
     * @protected
     * @param {IFlatModelMap} map
     * @param {number} date
     * @return {*}  {IFlatModelMap}
     * @memberof Lst
     */
    protected _get_flat_model_map(map: IFlatModelMap, date: number): IFlatModelMap;
    /**
     * @param {IFsData} out
     * @memberof Lst
     */
    _get_fs_data(out: IFsData): void;
    /** one of the changes is the push of an item the list held already */
    private static _pushed_again;
    private static _at_an_index;
    /**
     * Writes the changes made here as such (D, SpinalHub 'list-delta'): the first one with the version of the hub they
     * were made on, when known, the next ones on the change before. The hub makes a change at an index on that version
     * only; a push and a remove always (they merge with the changes of the other programs). The items of the list are
     * not read: only the ones the changes name. Undefined when they cannot go as such (changes at an index made on a
     * version that is not known: the whole list is written); false when the batch is full.
     */
    private _write_changes;
    /** the changes in commands, as they were made: the consecutive pushes in one, the consecutive removes in one */
    private static _grouped;
    /**
     * the pushes and removes in commands: a remove of an item pushed since cancels that push, a remove of an item the
     * hub never had (no id) is dropped, the consecutive ones of the same kind go in one command
     */
    private static _merged;
    /**
     * @protected
     * @return {*}  {string}
     * @memberof Lst
     */
    protected _get_state(): string;
    /**
     * @param {string} str
     * @param {IStateMap<T>} map
     * @memberof Lst
     */
    _set_state(str: string, map: IStateMap<T>): void;
    /**
     * @param {boolean} force
     * @return {*}  {boolean}
     * @memberof Lst
     */
    _static_size_check(force: boolean): boolean;
    /**
     * @return {*}  {Generator<T, void, unknown>}
     * @memberof Lst
     */
    [Symbol.iterator](): Generator<T, void, unknown>;
}
type LstAlias<T extends Model = any> = Lst<T>;
declare global {
    export namespace spinal {
        type Lst<T extends Model = any> = LstAlias<T>;
    }
}
export {};
