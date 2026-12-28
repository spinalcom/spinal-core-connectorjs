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
exports.Lst = void 0;
const FileSystem_1 = require("../FileSystem/FileSystem");
const ModelProcessManager_1 = require("../ModelProcessManager");
const Model_1 = require("./Model");
const ModelArrays_1 = require("./ModelArrays");
/**
 * The lists that hold one of their items more than once, with the number of times they hold each item (extra: the
 * holds past the first of each). Kept only while there is such an item. A list the hub sends again with its items
 * moved (another program removed the first one) holds each item twice for a moment, as they are put in place one by
 * one: to know whether the item a place loses is still held, the whole list was searched, for each item (a list of
 * 40,000 items sent again shifted by one took 1.9 s; and every later removal searched the list, for ever).
 */
const heldTwice = new WeakMap();
/** the item remove() and remove_ref() are taking out (see Lst._remove_at) */
let removing;
/**
 * Bese representation of an Array
 * @export
 * @class Lst
 * @extends {Model}
 * @template T
 */
class Lst extends Model_1.Model {
    /**
     * Creates an instance of Lst.
     * @param {*} [data]
     * @memberof Lst
     */
    constructor(data) {
        super();
        /**
         * @type {number}
         * @memberof Lst
         */
        this.length = 0;
        const s = this.static_length();
        if (s >= 0) {
            const d = this.default_value();
            for (let i = 0; i <= s; i++) {
                this.push(d, true);
            }
        }
        if (data)
            this._set(data);
    }
    /**
     * @return {*}  {number}
     * @memberof Lst
     */
    static_length() {
        return -1;
    }
    /**
     * @protected
     * @return {*}  {number}
     * @memberof Lst
     */
    default_value() {
        return 0;
    }
    /**
     * @protected
     * @return {*}  {*}
     * @memberof Lst
     */
    base_type() {
        return undefined;
    }
    /**
     * @return {*}  {ReturnType<T['get']>[]}
     * @memberof Lst
     */
    get() {
        const res = [];
        for (let i = 0; i < this.length; i++) {
            if (this[i])
                res.push(this[i].get());
        }
        return res;
    }
    /**
     * @return {*}  {[number]}
     * @memberof Lst
     */
    size() {
        return [this.length];
    }
    /**
     * @return {*}  {string}
     * @memberof Lst
     */
    toString() {
        let res = [];
        for (let i = 0; i < this.length; i++) {
            res.push(this[i].toString());
        }
        if (res.length > 0)
            return res.join();
        return '';
    }
    /**
     * @param {Lst<T>} lst
     * @return {*}  {boolean}
     * @memberof Lst
     */
    equals(lst) {
        // (undefined, null: it threw)
        if (lst == null)
            return false;
        if (lst.length !== this.length)
            return false;
        for (let i = 0; i < this.length; i++) {
            if (!this[i].equals(lst[i]))
                return false;
        }
        return true;
    }
    /**
     * @param {*} value
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    push(value, force = false) {
        if (this._static_size_check(force))
            return;
        FileSystem_1.FileSystem.before_change(this);
        let b = this.base_type();
        if (b) {
            if (!(value instanceof b))
                value = new b(value);
        }
        else {
            value = ModelProcessManager_1.ModelProcessManager.conv(value);
        }
        const again = ModelArrays_1.ModelArrays.hasParent(value, this);
        if (!again)
            ModelArrays_1.ModelArrays.addParent(value, this);
        if (again || this._holds_twice === true)
            this._hold(value, again);
        this[this.length++] = value;
        this._note(again ? { op: 'A', item: value, again } : { op: 'A', item: value });
        this._signal_change();
    }
    /**
     * item is about to take a place in the list (the places are still as they were); again: the list was a parent of
     * it already. Keeps the count of the items held twice (heldTwice) up to date, and makes it at the first item held
     * twice.
     */
    _hold(item, again) {
        let twice = heldTwice.get(this);
        if (twice === undefined) {
            // (no item held twice so far. Not a parent yet: nothing to count)
            this._holds_twice = true;
            if (!again)
                return;
            const counts = new Map();
            let extra = 0;
            for (let i = 0; i < this.length; i++) {
                const held = this[i];
                if (held == null)
                    continue;
                const n = (counts.get(held) || 0) + 1;
                counts.set(held, n);
                if (n > 1)
                    extra++;
            }
            twice = { counts, extra };
        }
        const n = (twice.counts.get(item) || 0) + 1;
        twice.counts.set(item, n);
        if (n > 1)
            twice.extra++;
        // (none held twice: the list holds item by an attribute. No count kept: the items are searched when one goes)
        if (twice.extra > 0)
            heldTwice.set(this, twice);
    }
    /**
     * see Model._unlink. With the count of the items held twice, an item leaving its place (name: its index) is known
     * to be held elsewhere without searching the list.
     */
    _unlink(item, name) {
        const twice = this._holds_twice === true ? heldTwice.get(this) : undefined;
        if (twice === undefined)
            return super._unlink(item, name);
        // an attribute of the list (a name, or an index left in its names by a version before 2.8.1), not an item
        const attribute = this._attribute_names.length > 0 && this._attribute_names.indexOf(name) >= 0;
        const n = twice.counts.get(item);
        if (attribute) {
            if (n !== undefined)
                return;
        }
        else if (n === undefined) {
            // not counted (put in the list by another way than its methods): searched, as without the count
            return super._unlink(item, name);
        }
        else if (n > 1) {
            twice.counts.set(item, n - 1);
            if (--twice.extra === 0) {
                // no item is held twice any more
                heldTwice.delete(this);
                if (this._attribute_names.length === 0)
                    this._holds_twice = false;
            }
            return;
        }
        else
            twice.counts.delete(item);
        // no longer an item: an attribute still?
        if (this._attribute_names.length > 0 && super._holds_also(item, name))
            return;
        if (ModelArrays_1.ModelArrays.removeParent(item, this) && item._par === undefined)
            item.destructor();
    }
    /**
     * a change of the items: the list is no longer at the version the hub gave. Made here (not one the hub sends), it
     * is kept to be sent as such: change, or none for a change that is written as the whole list
     */
    _note(change) {
        const at = this._lv;
        if (at !== undefined)
            this._lv = undefined;
        if (!FileSystem_1.FileSystem._sig_server) {
            // a change the hub sends while changes made here wait: the version those were made on is not the list's anymore
            if (this._mb !== undefined)
                this._mb = undefined;
            return;
        }
        if (change !== undefined)
            FileSystem_1.FileSystem._list_change(this, change);
        const ops = this._merge_ops;
        if (ops === null)
            return;
        if (ops === undefined) {
            // the first change since the list was written: made on the version it was at
            this._mb = at;
            this._merge_ops = change === undefined ? null : [change];
            return;
        }
        if (change === undefined) {
            this._merge_ops = null;
            return;
        }
        if (change.op === 'S') {
            const last = ops.length > 0 ? ops[ops.length - 1] : undefined;
            if (last !== undefined && last.op === 'S' && last.items.length === 0 && change.items.length === 0) {
                // items taken out one after the other (pop, shift, clear): one change
                if (change.index === last.index || change.index + change.removed === last.index) {
                    last.index = change.index;
                    last.removed += change.removed;
                    return;
                }
            }
            if (ops.length >= Lst._max_changes) {
                this._merge_ops = null;
                return;
            }
        }
        ops.push(change);
    }
    /**
     * removed taken out and added put at the end, in one walk and one signal; sent as the removes and the pushes they are.
     * No item twice, in the list nor in added (HubConnection.sendDifference: thousands of them after a restart; one by
     * one, each remove moved the rest of the list)
     * An item with an id may have been lost by the hub with the changes: it is pushed alone (the hub ignores a whole push
     * when it does not have one of its items: those pushed with it were lost too)
     */
    _take_and_push(removed, added) {
        FileSystem_1.FileSystem.before_change(this);
        if (removed.length > 0) {
            const out = new Set(removed);
            const { length } = this;
            let to = 0;
            for (let i = 0; i < length; i++) {
                const item = this[i];
                if (out.has(item)) {
                    this._note({ op: 'X', item });
                    this.rem_attr(i.toString(10), false);
                }
                else {
                    if (to !== i)
                        this[to] = item;
                    to++;
                }
            }
            for (let i = to; i < length; i++)
                delete this[i];
            this.length = to;
        }
        for (const item of added) {
            ModelArrays_1.ModelArrays.addParent(item, this);
            if (this._holds_twice === true)
                this._hold(item, false);
            this[this.length++] = item;
            this._note(item._server_id > 0 && item._server_id % 4 === 0 ? { op: 'A', item, alone: true } : { op: 'A', item });
        }
        this._signal_change();
    }
    /** a change made here that goes as the whole list */
    _merge_off() {
        if (!FileSystem_1.FileSystem._sig_server || this._merge_ops === null)
            return;
        if (this._merge_ops === undefined)
            this._mb = this._lv;
        this._merge_ops = null;
    }
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    pop() {
        if (this._static_size_check(false))
            return;
        if (this.length <= 0)
            return;
        // before length changes
        FileSystem_1.FileSystem.before_change(this);
        this._note({ op: 'S', index: this.length - 1, removed: 1, items: [] });
        const res = this[--this.length];
        this.rem_attr(this.length.toString(10));
        return res;
    }
    /**
     * @memberof Lst
     */
    clear() {
        // (more than a few items: the empty list is written)
        if (this.length > Lst._max_changes)
            this._note();
        while (this.length) {
            this.pop();
        }
    }
    /**
     * @param {*} value
     * @return {*}  {number}
     * @memberof Lst
     */
    unshift(value) {
        if (this._static_size_check(false)) {
            return;
        }
        FileSystem_1.FileSystem.before_change(this);
        const b = this.base_type();
        if (b != null) {
            if (!(value instanceof b))
                value = new b(value);
        }
        else
            value = ModelProcessManager_1.ModelProcessManager.conv(value);
        const again = ModelArrays_1.ModelArrays.hasParent(value, this);
        if (!again)
            ModelArrays_1.ModelArrays.addParent(value, this);
        if (again || this._holds_twice === true)
            this._hold(value, again);
        this._note({ op: 'S', index: 0, removed: 0, items: [value] });
        if (this.length) {
            for (let i = this.length - 1; i >= 0; i--) {
                this[i + 1] = this[i];
            }
        }
        this[0] = value;
        this.length += 1;
        this._signal_change();
        return this.length;
    }
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    shift() {
        if (this.length === 0)
            return undefined;
        const res = this[0];
        // NB: slice() returns a *copy* and does not mutate ; splice() is what
        // actually removes the first element and shifts the rest down.
        this.splice(0, 1);
        return res;
    }
    /**
     * @param {T} item
     * @memberof Lst
     */
    remove(item) {
        this._remove_at(this.indexOf(item));
    }
    /** removes the item at index: sent as a remove of that item (merge ops) */
    _remove_at(index) {
        if (index < 0)
            return;
        // (splice notes it as the remove of that item, which merges with the changes of the other programs, not as a
        // change at an index)
        removing = this[index];
        try {
            this.splice(index, 1);
        }
        finally {
            removing = undefined;
        }
    }
    /**
     * @param {T} item
     * @memberof Lst
     */
    remove_ref(item) {
        this._remove_at(this.indexOf_ref(item));
    }
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T[]}
     * @memberof Lst
     */
    filter(f) {
        const res = [];
        for (let i = 0; i < this.length; i++) {
            if (f(this[i]))
                res.push(this[i]);
        }
        return res;
    }
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T}
     * @memberof Lst
     */
    detect(f) {
        for (let i = 0; i < this.length; i++) {
            if (f(this[i]))
                return this[i];
        }
        return undefined;
    }
    /**
     * @param {SpinalSortFunction<T>} sort
     * @return {*}  {Array<T>}
     * @memberof Lst
     */
    sorted(sort) {
        const res = [];
        for (let i = 0; i < this.length; i++) {
            res.push(this[i]);
        }
        return res.sort(sort);
    }
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {boolean}
     * @memberof Lst
     */
    has(f) {
        for (let i = 0; i < this.length; i++) {
            if (f(this[i]))
                return true;
        }
        return false;
    }
    /**
     * @param {T} value
     * @return {*}  {(number | -1)} -1 if not found
     * @memberof Lst
     */
    indexOf(value) {
        for (let i = 0; i < this.length; i++) {
            if (this[i].equals(value))
                return i;
        }
        return -1;
    }
    /**
     * @param {T} value
     * @return {*}  {number}
     * @memberof Lst
     */
    indexOf_ref(value) {
        for (let i = 0; i < this.length; i++) {
            if (this[i] == value)
                return i;
        }
        return -1;
    }
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    contains(value) {
        return this.indexOf(value) !== -1;
    }
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    contains_ref(value) {
        return this.indexOf_ref(value) !== -1;
    }
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    toggle(value) {
        const index = this.indexOf(value);
        if (index !== -1) {
            this.splice(index);
            return false;
        }
        else {
            this.push(value);
            return true;
        }
    }
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    toggle_ref(value) {
        const index = this.indexOf_ref(value);
        if (index !== -1) {
            this.splice(index);
            return false;
        }
        else {
            this.push(value);
            return true;
        }
    }
    /**
     * @param {number} begin
     * @param {number} [end=this.length]
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    slice(begin, end = this.length) {
        const res = new Lst();
        if (begin < 0)
            begin = 0;
        if (end > this.length)
            end = this.length;
        for (let i = begin; i < end; i++) {
            res.push(this[i].get());
        }
        return res;
    }
    /**
     * @param {Lst<T>} new_tab
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    concat(new_tab, force = false) {
        if (this._static_size_check(force))
            return;
        if (new_tab.length) {
            for (let i = 0; i < new_tab.length; i++) {
                this.push(new_tab[i]);
            }
        }
    }
    /**
     * @param {number} index
     * @param {number} [n=1]
     * @return {*}  {void}
     * @memberof Lst
     */
    splice(index, n = 1) {
        if (this._static_size_check(false))
            return;
        // as Array.prototype.splice: a negative index counts from the end, and no more items are removed than the list
        // holds after index (a count past the end left a negative length and an empty list). Nothing is removed for a
        // count of 0 or less, an index past the end, or an index or a count that is no number
        const length = this.length;
        index = Math.trunc(Number(index));
        if (index < 0)
            index = Math.max(length + index, 0);
        n = Math.min(Math.trunc(Number(n)), length - index);
        if (!(index < length) || !(n > 0))
            return;
        FileSystem_1.FileSystem.before_change(this);
        if (removing !== undefined && n === 1 && this[index] === removing)
            this._note({ op: 'X', item: removing });
        else
            this._note({ op: 'S', index, removed: n, items: [] });
        for (let i = index; i < index + n; i++)
            this.rem_attr(i.toString(10));
        for (let i = index; i < length - n; i++)
            this[i] = this[i + n];
        for (let i = length - n; i < length; i++)
            delete this[i];
        this.length = length - n;
        this._signal_change();
    }
    /**
     * @param {number} index
     * @param {(Lst<T> | T[] | Lst<any> | any[])} lst
     * @memberof Lst
     */
    insert(index, lst) {
        if (this._static_size_check(false))
            return;
        // (as before: past the end or no number, at the end; before the start, at the start; 1.5: at 1. The items after
        // the place were popped, then pushed back one by one: every one of them left the list for a moment)
        const length = this.length;
        const place = Math.trunc(Number(index));
        const at = !(place < length) ? length : place < 0 ? 0 : place;
        const b = this.base_type();
        const items = [];
        for (let i = 0; i < lst.length; i++) {
            let value = lst[i];
            if (b) {
                if (!(value instanceof b))
                    value = new b(value);
            }
            else
                value = ModelProcessManager_1.ModelProcessManager.conv(value);
            items.push(value);
        }
        this._splice_in(at, 0, items);
    }
    /**
     * @param {number} index
     * @param {T} val
     * @return {*}  {void}
     * @memberof Lst
     */
    set_or_push(index, val) {
        if (index < this.length) {
            // (the item it has: nothing to do, as mod_attr finds out; a list the hub sends again has most of its items)
            if (this[index] === val)
                return;
            return this.mod_attr(index.toString(), val);
        }
        if (index === this.length) {
            this.push(val);
        }
    }
    /**
     * replaces the item at an index (name: the index as text), as set_or_push and set_state do: the index is not an
     * attribute name. Model.mod_attr left it in _attribute_names of the list, one name per index ever replaced, each
     * later replace scanning them all (a list of 40,000 items the hub sent again shifted took seconds)
     */
    mod_attr(name, instanceOfModel, signal_change = true) {
        const index = Number(name);
        if (!(Number.isInteger(index) && index >= 0 && index < this.length && String(index) === String(name))) {
            return super.mod_attr(name, instanceOfModel, signal_change);
        }
        const old = this[index];
        if (old === instanceOfModel)
            return;
        FileSystem_1.FileSystem.before_change(this);
        const model = ModelProcessManager_1.ModelProcessManager.conv(instanceOfModel);
        // (an item replaced here is no push nor remove: a change at an index, or the whole list. Called directly or by
        // set_state it was not noted: the pushes waiting left alone, and the new item never reached a hub taking the
        // pushes as such)
        this._note({ op: 'S', index, removed: 1, items: [model] });
        const again = ModelArrays_1.ModelArrays.hasParent(model, this);
        if (!again)
            ModelArrays_1.ModelArrays.addParent(model, this);
        // (before model takes the place: old is counted in it)
        if (again || this._holds_twice === true)
            this._hold(model, again);
        this[index] = model;
        if (old instanceof Model_1.Model && old !== model)
            this._unlink(old, String(index));
        this._signal_change();
    }
    /** see Model._holds_also: the items too */
    _holds_also(item, except) {
        for (let i = 0; i < this.length; i++) {
            if (this[i] === item && String(i) !== except)
                return true;
        }
        return super._holds_also(item, except);
    }
    /**
     * the hub gave the whole list with its version, in the session epoch: the list is at that version (called once
     * its items are in place). Without a version or a session: at none
     */
    _list_at(version, epoch) {
        if (version === undefined || epoch === undefined) {
            if (this._lv !== undefined)
                this._lv = undefined;
            return;
        }
        this._lv = version;
        this._le = epoch;
        // (changes made here wait: the version they were made on is not the one of the list anymore)
        if (this._mb !== undefined)
            this._mb = undefined;
    }
    /**
     * the hub sends the whole list with its version (SpinalHub 'list-delta'): the items (a model, or nothing for an
     * item to leave as it is) are put in place, unless the list is at a later version of the same session (an answer
     * that comes after a later one)
     */
    _list_set(version, epoch, items) {
        const at = this._lv;
        if (at !== undefined && at >= 0 && epoch !== undefined && this._le === epoch && version < at)
            return;
        const n = items.length;
        for (let i = 0; i < n; i++)
            if (items[i])
                this.set_or_push(i, items[i]);
        this.trim(n);
        this._list_at(this.length === n ? version : undefined, epoch);
    }
    /**
     * A change of the list the hub sends as such (SpinalHub 'list-delta'): at index, removed items go and items come,
     * which makes the version of the list given, of length items. Applied only when the list is at the version before,
     * of the same session. True when the list is now at that version or after (a change it has already is skipped);
     * false when it cannot be applied (the caller asks the hub for the whole list): the list was changed here, a change
     * before this one never came, the version is of another session.
     */
    _list_splice(version, epoch, index, removed, items, length) {
        const at = this._lv;
        if (at === undefined || at < 0 || epoch === undefined || this._le !== epoch)
            return false;
        if (version <= at)
            return true;
        const before = this.length;
        if (version !== at + 1 ||
            index > before ||
            removed > before - index ||
            before - removed + items.length !== length ||
            this.static_length() >= 0) {
            this._lv = undefined;
            return false;
        }
        for (let i = 0; i < items.length; i++) {
            if (!(items[i] instanceof Model_1.Model)) {
                this._lv = undefined;
                return false;
            }
        }
        this._splice_in(index, removed, items);
        if (this.length !== length)
            return false;
        this._lv = version;
        if (this._mb !== undefined)
            this._mb = undefined;
        return true;
    }
    /**
     * The answer of the hub to the changes of this list a request carried (SpinalHub 'list-delta'). version: the list
     * of the hub is the one this list was when written, at that version; undefined: it is not (another program changed
     * it meanwhile, a change was refused), the hub sends its list. True when the list must be written again, whole:
     * the hub refused its changes at an index, which the list of the hub therefore lacks.
     */
    _list_ack(version, epoch) {
        if (epoch === undefined || this._le !== epoch)
            return false;
        const sent = this._lv === Lst.SENT || this._lv === Lst.SENT_AT ? this._lv : undefined;
        // changed here since it was written: those changes were made on the list the request made
        const based = sent === undefined && (this._mb === Lst.SENT || this._mb === Lst.SENT_AT) ? this._mb : undefined;
        if (version !== undefined) {
            if (sent !== undefined)
                this._lv = version;
            else if (based !== undefined)
                this._mb = version;
            return false;
        }
        if (sent !== undefined)
            this._lv = undefined;
        if (based !== undefined)
            this._mb = undefined;
        if (sent !== Lst.SENT_AT && based !== Lst.SENT_AT)
            return false;
        // the list of the hub lacks the changes made here at an index: the list goes whole, as it did before the
        // changes went as such (the last one to write a place wins)
        this._merge_ops = null;
        return true;
    }
    /**
     * removed items go at index, items take their place: one pass over the items after index, whatever the length
     * before it. A class that redefines how an item is put or taken (push, pop, mod_attr, set_or_push, trim) has its
     * methods called, as for a whole list of the hub.
     */
    _splice_in(index, removed, items) {
        const length = this.length;
        const added = items.length;
        if (removed === 0 && added === 0)
            return;
        const proto = Lst.prototype;
        if (this.push !== proto.push ||
            this.pop !== proto.pop ||
            this.mod_attr !== proto.mod_attr ||
            this.set_or_push !== proto.set_or_push ||
            this.trim !== proto.trim ||
            this._unlink !== proto._unlink) {
            const tail = items.slice();
            for (let i = index + removed; i < length; i++)
                tail.push(this[i]);
            for (let i = 0; i < tail.length; i++)
                this.set_or_push(index + i, tail[i]);
            this.trim(index + tail.length);
            return;
        }
        FileSystem_1.FileSystem.before_change(this);
        if (added > 0 && removed === 0 && index === length) {
            // an append: no place moves; made here, it merges on the hub as the pushes do
            for (let i = 0; i < added; i++) {
                const item = items[i];
                const again = ModelArrays_1.ModelArrays.hasParent(item, this);
                if (!again)
                    ModelArrays_1.ModelArrays.addParent(item, this);
                if (again || this._holds_twice === true)
                    this._hold(item, again);
                this[this.length++] = item;
                this._note(again ? { op: 'A', item, again } : { op: 'A', item });
            }
            this._signal_change();
            return;
        }
        this._note({ op: 'S', index, removed, items });
        // the items that come, counted before a place changes (see _hold)
        for (let i = 0; i < added; i++) {
            const item = items[i];
            const again = ModelArrays_1.ModelArrays.hasParent(item, this);
            if (!again)
                ModelArrays_1.ModelArrays.addParent(item, this);
            if (again || this._holds_twice === true)
                this._hold(item, again);
        }
        // the items that go: each leaves its place before the next one is looked at (an item held twice in the run)
        for (let i = index; i < index + removed; i++) {
            const old = this[i];
            if (old instanceof Model_1.Model)
                this._unlink(old, String(i));
            this[i] = undefined;
        }
        const shift = added - removed;
        if (shift > 0) {
            for (let i = length - 1; i >= index + removed; i--)
                this[i + shift] = this[i];
        }
        else if (shift < 0) {
            for (let i = index + removed; i < length; i++)
                this[i + shift] = this[i];
            for (let i = length + shift; i < length; i++)
                delete this[i];
        }
        for (let i = 0; i < added; i++)
            this[index + i] = items[i];
        this.length = length + shift;
        this._signal_change();
    }
    /**
     * @param {number} size
     * @memberof Lst
     */
    trim(size) {
        // (the end of a whole list the hub sends, also when no item changed: the list is at the version of none)
        if (!FileSystem_1.FileSystem._sig_server && this._lv !== undefined)
            this._lv = undefined;
        while (this.length > size)
            this.pop();
    }
    /**
     * @param {string} sep
     * @return {*}  {string}
     * @memberof Lst
     */
    join(sep) {
        return this.get().join(sep);
    }
    /**
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    deep_copy() {
        // a list of its class, as Model.deep_copy (a Directory was copied as a plain Lst); a class that can't be built
        // without arguments is copied as a plain Lst, as before
        const named = ModelProcessManager_1.ModelProcessManager._def[ModelProcessManager_1.ModelProcessManager.get_object_class(this)];
        const ctor = named !== undefined && this instanceof named ? named : this.constructor;
        let res;
        try {
            res = new ctor();
        }
        catch (error) {
            res = new Lst();
        }
        if (!(res instanceof Lst))
            res = new Lst();
        if (res.static_length() >= 0) {
            // a list of fixed size has its items already: they take the values
            for (let i = 0; i < this.length && i < res.length; i++)
                res[i].set(this[i]);
            return res;
        }
        if (res.length > 0)
            res.clear();
        for (let i = 0; i < this.length; i++)
            res.push(this[i].deep_copy());
        return res;
    }
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    back() {
        return this[this.length - 1];
    }
    /**
     * @return {*}  {boolean}
     * @memberof Lst
     */
    real_change() {
        if (this.has_been_directly_modified())
            return true;
        for (let i = 0; i < this.length; i++) {
            if (this[i].real_change())
                return true;
        }
        return false;
    }
    /**
     * @protected
     * @param {Lst<T>} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    _set(value) {
        this._merge_off();
        let change = Number(this.length != value.length);
        const s = this.static_length();
        if (s >= 0 && change) {
            console.error(`resizing a static array (type ${ModelProcessManager_1.ModelProcessManager.get_object_class(this)}) is forbidden`);
        }
        for (let i = 0; i < value.length; i++) {
            // @ts-ignore
            if (i < this.length)
                change |= this[i].set(value[i]);
            else if (s < 0) {
                // @ts-ignore
                this.push(value[i]);
            }
        }
        if (s < 0) {
            while (this.length > value.length) {
                this.pop();
            }
            this.length = value.length;
        }
        return Boolean(change);
    }
    /**
     * @protected
     * @param {IFlatModelMap} map
     * @param {number} date
     * @return {*}  {IFlatModelMap}
     * @memberof Lst
     */
    _get_flat_model_map(map, date) {
        map[this.model_id] = this;
        for (let i = 0; i < this.length; i++) {
            // the id of the item: hasOwnProperty(this[i]) asked for its text, an item whose value was the id of a model
            // already in the map was left out of the state
            if (map[this[i].model_id] == null)
                if (this[i]._date_last_modification > date)
                    this[i]._get_flat_model_map(map, date);
        }
        return map;
    }
    /**
     * @param {IFsData} out
     * @memberof Lst
     */
    _get_fs_data(out) {
        // the hub has the list already: the changes made since apply to it; a new list is written whole
        const known = this._server_id != null;
        if (!known)
            this._merge_ops = null;
        FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
        const ops = this._merge_ops;
        const w = out.w;
        const plain = !this.constructor._whole_lists_only;
        const changes = known && plain && ops !== null && ops !== undefined && ops.length > 0 ? ops : undefined;
        // a hub that follows the versions of the lists: the changes as such, with the version they were made on
        if (w && w.listDelta && changes !== undefined) {
            const done = this._write_changes(out, w, changes);
            if (done !== undefined) {
                if (!done)
                    out.later.push(this);
                else {
                    if (out.wrote !== undefined)
                        out.wrote.push({ model: this, ops: changes });
                    if (!Lst._at_an_index(changes))
                        (out.ops || (out.ops = [])).push({ model: this, ops: changes });
                }
                return;
            }
        }
        const res = [];
        for (let i = 0; i < this.length; i++) {
            const obj = this[i];
            if (!FileSystem_1.FileSystem._register(out, obj)) {
                // the batch is full : the items that fit are created, the list is written in a next batch
                out.later.push(this);
                return;
            }
            res.push(obj._server_id);
        }
        if (w && w.listOps && !w.listDelta && changes !== undefined && !Lst._at_an_index(changes)) {
            // (after the push of an item the list held already, as they were made: the remove of that item takes out its
            // first occurrence, not the one pushed. The two were dropped as if nothing had changed: the hub kept its order)
            const merged = Lst._pushed_again(changes)
                ? Lst._grouped(changes)
                : Lst._merged(changes);
            for (const group of merged) {
                for (const item of group.items) {
                    if (!FileSystem_1.FileSystem._register(out, item)) {
                        out.later.push(this);
                        return;
                    }
                }
            }
            merged.forEach((group, i) => w.listOp(group.op, this._server_id, group.items.map((item) => item._server_id), i === 0 ? res : null));
        }
        else if (w) {
            w.list(this._server_id, res);
            // (its version comes with the answer of a hub that follows them)
            if (w.listDelta && plain) {
                this._lv = Lst.SENT;
                this._le = w.listEpoch;
                w.wholeLists.push(this);
            }
        }
        else
            out.mod += `C ${this._server_id} ${res.join(',')} `;
        const as_ops = w && w.listOps && !w.listDelta && changes !== undefined && !Lst._at_an_index(changes);
        if (as_ops)
            (out.ops || (out.ops = [])).push({ model: this, ops: changes });
        if (out.wrote !== undefined && known) {
            out.wrote.push(as_ops ? { model: this, ops: changes } : { model: this, items: Array.from(this) });
        }
        this._merge_ops = undefined;
        this._mb = undefined;
    }
    /** one of the changes is the push of an item the list held already */
    static _pushed_again(changes) {
        for (const change of changes)
            if (change.op === 'A' && change.again === true)
                return true;
        return false;
    }
    static _at_an_index(changes) {
        for (const change of changes)
            if (change.op === 'S')
                return true;
        return false;
    }
    /**
     * Writes the changes made here as such (D, SpinalHub 'list-delta'): the first one with the version of the hub they
     * were made on, when known, the next ones on the change before. The hub makes a change at an index on that version
     * only; a push and a remove always (they merge with the changes of the other programs). The items of the list are
     * not read: only the ones the changes name. Undefined when they cannot go as such (changes at an index made on a
     * version that is not known: the whole list is written); false when the batch is full.
     */
    _write_changes(out, w, changes) {
        const positional = Lst._at_an_index(changes);
        const made_on = this._mb;
        const base = made_on !== undefined && made_on >= 0 && this._le === w.listEpoch ? made_on : undefined;
        if (positional && base === undefined)
            return undefined;
        // as they were made when the place of an item counts: with changes at an index, and after the push of an item
        // the list held already (the remove of that item then takes out its first occurrence, not the one pushed)
        const groups = positional || Lst._pushed_again(changes)
            ? Lst._grouped(changes)
            : Lst._merged(changes);
        for (const group of groups) {
            for (const item of group.items)
                if (!FileSystem_1.FileSystem._register(out, item))
                    return false;
        }
        this._merge_ops = undefined;
        this._mb = undefined;
        // (pushes removed since: nothing to send; the list is at no version until the hub sends it)
        if (groups.length === 0)
            return true;
        groups.forEach((group, i) => w.listChange(this._server_id, group.op, i === 0 ? base : undefined, group.index || 0, group.removed || 0, group.items.map((item) => item._server_id)));
        w.changedLists.push(this);
        this._lv = positional ? Lst.SENT_AT : Lst.SENT;
        this._le = w.listEpoch;
        return true;
    }
    /** the changes in commands, as they were made: the consecutive pushes in one, the consecutive removes in one */
    static _grouped(changes) {
        const groups = [];
        for (const change of changes) {
            if (change.op === 'S') {
                groups.push({ op: 'S', items: change.items, index: change.index, removed: change.removed });
                continue;
            }
            const last = change.alone === true ? undefined : groups[groups.length - 1];
            if (last !== undefined && last.op === change.op && last.alone !== true)
                last.items.push(change.item);
            else
                groups.push({ op: change.op, items: [change.item], alone: change.alone });
        }
        return groups;
    }
    /**
     * the pushes and removes in commands: a remove of an item pushed since cancels that push, a remove of an item the
     * hub never had (no id) is dropped, the consecutive ones of the same kind go in one command
     */
    static _merged(ops) {
        const kept = [];
        // (the items pushed so far: the others are not looked for)
        const items = new Set();
        for (const o of ops) {
            if (o.op === 'A')
                items.add(o.item);
            else {
                let pushed = -1;
                for (let i = items.has(o.item) ? kept.length - 1 : -1; i >= 0 && pushed < 0; i--)
                    if (kept[i].op === 'A' && kept[i].item === o.item)
                        pushed = i;
                if (pushed >= 0) {
                    kept.splice(pushed, 1);
                    continue;
                }
                if (o.item._server_id == null)
                    continue;
            }
            kept.push(o);
        }
        const groups = [];
        for (const o of kept) {
            const last = o.alone === true ? undefined : groups[groups.length - 1];
            if (last !== undefined && last.op === o.op && last.alone !== true)
                last.items.push(o.item);
            else
                groups.push({ op: o.op, items: [o.item], alone: o.alone });
        }
        return groups;
    }
    /**
     * @protected
     * @return {*}  {string}
     * @memberof Lst
     */
    _get_state() {
        const res = [];
        for (let i = 0; i < this.length; i++) {
            res.push(this[i].model_id);
        }
        return res.join(',');
    }
    /**
     * @param {string} str
     * @param {IStateMap<T>} map
     * @memberof Lst
     */
    _set_state(str, map) {
        const l_id = str.split(',').filter((x) => {
            return x.length;
        });
        while (this.length > l_id.length)
            this.pop();
        for (let i = 0; i < this.length; i++) {
            const k_id = l_id[i];
            if (map[k_id].buff) {
                if (map[k_id].buff != this[i])
                    this.mod_attr(i.toString(10), map[k_id].buff);
            }
            else if (!this[i]._set_state_if_same_type(k_id, map)) {
                this.mod_attr(i.toString(10), ModelProcessManager_1.ModelProcessManager._new_model_from_state(k_id, map));
            }
        }
        for (let i = this.length; i < l_id.length; i++) {
            const k_id = l_id[i];
            if (map[k_id].hasOwnProperty('buff') && map[k_id].buff !== null)
                this.push(map[k_id].buff);
            else
                this.push(ModelProcessManager_1.ModelProcessManager._new_model_from_state(k_id, map));
        }
    }
    /**
     * @param {boolean} force
     * @return {*}  {boolean}
     * @memberof Lst
     */
    _static_size_check(force) {
        if (this.static_length() >= 0 && !force) {
            console.error(`resizing a static array (type ` +
                `${ModelProcessManager_1.ModelProcessManager.get_object_class(this)}) is forbidden`);
            return true;
        }
        return false;
    }
    /**
     * @return {*}  {Generator<T, void, unknown>}
     * @memberof Lst
     */
    *[Symbol.iterator]() {
        for (let i = 0; i < this.length; i++) {
            yield this[i];
        }
    }
}
exports.Lst = Lst;
/**
 * @static
 * @type {string}
 * @memberof Lst
 */
Lst._constructorName = 'Lst';
/** a list of this class is always written whole (a Directory: the hub keeps its names unique) */
Lst._whole_lists_only = false;
/** changes at an index kept per list between two requests; past it the whole list is written */
Lst._max_changes = 64;
/** _lv, _mb: the list was written to the hub (SENT_AT: with changes at an index), its version comes with the answer */
Lst.SENT = -1;
Lst.SENT_AT = -2;
//# sourceMappingURL=Lst.js.map