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
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (_) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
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
exports.Lst = void 0;
var FileSystem_1 = require("../FileSystem/FileSystem");
var ModelProcessManager_1 = require("../ModelProcessManager");
var Model_1 = require("./Model");
var ModelArrays_1 = require("./ModelArrays");
/**
 * Bese representation of an Array
 * @export
 * @class Lst
 * @extends {Model}
 * @template T
 */
var Lst = /** @class */ (function (_super) {
    __extends(Lst, _super);
    /**
     * Creates an instance of Lst.
     * @param {*} [data]
     * @memberof Lst
     */
    function Lst(data) {
        var _this = _super.call(this) || this;
        /**
         * @type {number}
         * @memberof Lst
         */
        _this.length = 0;
        var s = _this.static_length();
        if (s >= 0) {
            var d = _this.default_value();
            for (var i = 0; i <= s; i++) {
                _this.push(d, true);
            }
        }
        if (data)
            _this._set(data);
        return _this;
    }
    /**
     * @return {*}  {number}
     * @memberof Lst
     */
    Lst.prototype.static_length = function () {
        return -1;
    };
    /**
     * @protected
     * @return {*}  {number}
     * @memberof Lst
     */
    Lst.prototype.default_value = function () {
        return 0;
    };
    /**
     * @protected
     * @return {*}  {*}
     * @memberof Lst
     */
    Lst.prototype.base_type = function () {
        return undefined;
    };
    /**
     * @return {*}  {ReturnType<T['get']>[]}
     * @memberof Lst
     */
    Lst.prototype.get = function () {
        var res = [];
        for (var i = 0; i < this.length; i++) {
            if (this[i])
                res.push(this[i].get());
        }
        return res;
    };
    /**
     * @return {*}  {[number]}
     * @memberof Lst
     */
    Lst.prototype.size = function () {
        return [this.length];
    };
    /**
     * @return {*}  {string}
     * @memberof Lst
     */
    Lst.prototype.toString = function () {
        var res = [];
        for (var i = 0; i < this.length; i++) {
            res.push(this[i].toString());
        }
        if (res.length > 0)
            return res.join();
        return '';
    };
    /**
     * @param {Lst<T>} lst
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.equals = function (lst) {
        if (lst.length !== this.length)
            return false;
        for (var i = 0; i < this.length; i++) {
            if (!this[i].equals(lst[i]))
                return false;
        }
        return true;
    };
    /**
     * @param {*} value
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    Lst.prototype.push = function (value, force) {
        if (force === void 0) { force = false; }
        if (this._static_size_check(force))
            return;
        FileSystem_1.FileSystem.before_change(this);
        var b = this.base_type();
        if (b) {
            if (!(value instanceof b))
                value = new b(value);
        }
        else {
            value = ModelProcessManager_1.ModelProcessManager.conv(value);
        }
        if (value._parents.indexOf(this) === -1) {
            // the previous item : the brother sharing its [this]
            value._parents = ModelArrays_1.ModelArrays.withParent(value._parents, this, this[this.length - 1]);
        }
        this[this.length++] = value;
        this._merge_op('A', value);
        this._signal_change();
    };
    /** a push or a remove made here (not one the hub sends) */
    Lst.prototype._merge_op = function (op, item) {
        if (!FileSystem_1.FileSystem._sig_server || this._merge_ops === null)
            return;
        if (this._merge_ops === undefined)
            this._merge_ops = [];
        this._merge_ops.push({ op: op, item: item });
    };
    /** another change made here: the whole list is written */
    Lst.prototype._merge_off = function () {
        if (FileSystem_1.FileSystem._sig_server)
            this._merge_ops = null;
    };
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    Lst.prototype.pop = function () {
        if (this._static_size_check(false))
            return;
        if (this.length <= 0)
            return;
        // before length changes
        FileSystem_1.FileSystem.before_change(this);
        this._merge_off();
        var res = this[--this.length];
        this.rem_attr(this.length.toString(10));
        return res;
    };
    /**
     * @memberof Lst
     */
    Lst.prototype.clear = function () {
        while (this.length) {
            this.pop();
        }
    };
    /**
     * @param {*} value
     * @return {*}  {number}
     * @memberof Lst
     */
    Lst.prototype.unshift = function (value) {
        if (this._static_size_check(false)) {
            return;
        }
        FileSystem_1.FileSystem.before_change(this);
        var b = this.base_type();
        if (b != null) {
            if (!(value instanceof b))
                value = new b(value);
        }
        else
            value = ModelProcessManager_1.ModelProcessManager.conv(value);
        if (value._parents.indexOf(this) < 0) {
            value._parents = ModelArrays_1.ModelArrays.withParent(value._parents, this, this[0]);
        }
        this._merge_off();
        if (this.length) {
            for (var i = this.length - 1; i >= 0; i--) {
                this[i + 1] = this[i];
            }
        }
        this[0] = value;
        this.length += 1;
        this._signal_change();
        return this.length;
    };
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    Lst.prototype.shift = function () {
        if (this.length === 0)
            return undefined;
        var res = this[0];
        // NB: slice() returns a *copy* and does not mutate ; splice() is what
        // actually removes the first element and shifts the rest down.
        this.splice(0, 1);
        return res;
    };
    /**
     * @param {T} item
     * @memberof Lst
     */
    Lst.prototype.remove = function (item) {
        this._remove_at(this.indexOf(item));
    };
    /** removes the item at index: sent as a remove of that item (merge ops) */
    Lst.prototype._remove_at = function (index) {
        if (index < 0)
            return;
        var removed = this[index];
        var ops = this._merge_ops;
        this.splice(index, 1);
        if (ops === null || !FileSystem_1.FileSystem._sig_server)
            return;
        this._merge_ops = ops;
        this._merge_op('X', removed);
    };
    /**
     * @param {T} item
     * @memberof Lst
     */
    Lst.prototype.remove_ref = function (item) {
        this._remove_at(this.indexOf_ref(item));
    };
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T[]}
     * @memberof Lst
     */
    Lst.prototype.filter = function (f) {
        var res = [];
        for (var i = 0; i < this.length; i++) {
            if (f(this[i]))
                res.push(this[i]);
        }
        return res;
    };
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {T}
     * @memberof Lst
     */
    Lst.prototype.detect = function (f) {
        for (var i = 0; i < this.length; i++) {
            if (f(this[i]))
                return this[i];
        }
        return undefined;
    };
    /**
     * @param {SpinalSortFunction<T>} sort
     * @return {*}  {Array<T>}
     * @memberof Lst
     */
    Lst.prototype.sorted = function (sort) {
        var res = [];
        for (var i = 0; i < this.length; i++) {
            res.push(this[i]);
        }
        return res.sort(sort);
    };
    /**
     * @param {SpinalFilterFunction<T>} f
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.has = function (f) {
        for (var i = 0; i < this.length; i++) {
            if (f(this[i]))
                return true;
        }
        return false;
    };
    /**
     * @param {T} value
     * @return {*}  {(number | -1)} -1 if not found
     * @memberof Lst
     */
    Lst.prototype.indexOf = function (value) {
        for (var i = 0; i < this.length; i++) {
            if (this[i].equals(value))
                return i;
        }
        return -1;
    };
    /**
     * @param {T} value
     * @return {*}  {number}
     * @memberof Lst
     */
    Lst.prototype.indexOf_ref = function (value) {
        for (var i = 0; i < this.length; i++) {
            if (this[i] == value)
                return i;
        }
        return -1;
    };
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.contains = function (value) {
        return this.indexOf(value) !== -1;
    };
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.contains_ref = function (value) {
        return this.indexOf_ref(value) !== -1;
    };
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.toggle = function (value) {
        var index = this.indexOf(value);
        if (index !== -1) {
            this.splice(index);
            return false;
        }
        else {
            this.push(value);
            return true;
        }
    };
    /**
     * @param {T} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.toggle_ref = function (value) {
        var index = this.indexOf_ref(value);
        if (index !== -1) {
            this.splice(index);
            return false;
        }
        else {
            this.push(value);
            return true;
        }
    };
    /**
     * @param {number} begin
     * @param {number} [end=this.length]
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    Lst.prototype.slice = function (begin, end) {
        if (end === void 0) { end = this.length; }
        var res = new Lst();
        if (begin < 0)
            begin = 0;
        if (end > this.length)
            end = this.length;
        for (var i = begin; i < end; i++) {
            res.push(this[i].get());
        }
        return res;
    };
    /**
     * @param {Lst<T>} new_tab
     * @param {boolean} [force=false]
     * @return {*}  {void}
     * @memberof Lst
     */
    Lst.prototype.concat = function (new_tab, force) {
        if (force === void 0) { force = false; }
        if (this._static_size_check(force))
            return;
        if (new_tab.length) {
            for (var i = 0; i < new_tab.length; i++) {
                this.push(new_tab[i]);
            }
        }
    };
    /**
     * @param {number} index
     * @param {number} [n=1]
     * @return {*}  {void}
     * @memberof Lst
     */
    Lst.prototype.splice = function (index, n) {
        if (n === void 0) { n = 1; }
        if (this._static_size_check(false))
            return;
        FileSystem_1.FileSystem.before_change(this);
        this._merge_off();
        var end = Math.min(index + n, this.length);
        for (var i = index; i < end; i++)
            this.rem_attr(i.toString(10));
        for (var i = index; i < this.length - n; i++)
            this[i] = this[i + n];
        for (var i = this.length - n; i < this.length; i++)
            delete this[i];
        this.length -= n;
        this._signal_change();
    };
    /**
     * @param {number} index
     * @param {(Lst<T> | T[] | Lst<any> | any[])} lst
     * @memberof Lst
     */
    Lst.prototype.insert = function (index, lst) {
        var end = Math.max(this.length - index, 0);
        var res = [];
        for (var i = 0; i < end; i++) {
            res.push(this.pop());
        }
        res.reverse();
        for (var i = 0; i < lst.length; i++) {
            // @ts-ignore
            this.push(lst[i]);
        }
        for (var i = 0; i < res.length; i++) {
            this.push(res[i]);
        }
    };
    /**
     * @param {number} index
     * @param {T} val
     * @return {*}  {void}
     * @memberof Lst
     */
    Lst.prototype.set_or_push = function (index, val) {
        if (index < this.length) {
            this._merge_off();
            return this.mod_attr(index.toString(), val);
        }
        if (index === this.length) {
            this.push(val);
        }
    };
    /**
     * @param {number} size
     * @memberof Lst
     */
    Lst.prototype.trim = function (size) {
        while (this.length > size)
            this.pop();
    };
    /**
     * @param {string} sep
     * @return {*}  {string}
     * @memberof Lst
     */
    Lst.prototype.join = function (sep) {
        return this.get().join(sep);
    };
    /**
     * @return {*}  {Lst<T>}
     * @memberof Lst
     */
    Lst.prototype.deep_copy = function () {
        var res = new Lst();
        for (var i = 0; i < this.length; i++)
            res.push(this[i].deep_copy());
        return res;
    };
    /**
     * @return {*}  {T}
     * @memberof Lst
     */
    Lst.prototype.back = function () {
        return this[this.length - 1];
    };
    /**
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype.real_change = function () {
        if (this.has_been_directly_modified())
            return true;
        for (var i = 0; i < this.length; i++) {
            if (this[i].real_change())
                return true;
        }
        return false;
    };
    /**
     * @protected
     * @param {Lst<T>} value
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype._set = function (value) {
        this._merge_off();
        var change = Number(this.length != value.length);
        var s = this.static_length();
        if (s >= 0 && change) {
            console.error("resizing a static array (type ".concat(ModelProcessManager_1.ModelProcessManager.get_object_class(this), ") is forbidden"));
        }
        for (var i = 0; i < value.length; i++) {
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
    };
    /**
     * @protected
     * @param {IFlatModelMap} map
     * @param {number} date
     * @return {*}  {IFlatModelMap}
     * @memberof Lst
     */
    Lst.prototype._get_flat_model_map = function (map, date) {
        map[this.model_id] = this;
        for (var i = 0; i < this.length; i++) {
            if (!map.hasOwnProperty(this[i]))
                if (this[i]._date_last_modification > date)
                    this[i]._get_flat_model_map(map, date);
        }
        return map;
    };
    /**
     * @param {IFsData} out
     * @memberof Lst
     */
    Lst.prototype._get_fs_data = function (out) {
        var e_1, _a, e_2, _b;
        var _this = this;
        // the hub has the list already: the pushes and removes made since apply to it; a new list is written whole
        var known = this._server_id != null;
        if (!known)
            this._merge_ops = null;
        FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
        var res = [];
        for (var i = 0; i < this.length; i++) {
            var obj = this[i];
            if (!FileSystem_1.FileSystem._register(out, obj)) {
                // the batch is full : the items that fit are created, the list is written in a next batch
                out.later.push(this);
                return;
            }
            res.push(obj._server_id);
        }
        var ops = this._merge_ops;
        var w = out.w;
        if (w && w.listOps && known && ops && ops.length > 0 && !this.constructor._whole_lists_only) {
            var merged = Lst._merged(ops);
            try {
                for (var merged_1 = __values(merged), merged_1_1 = merged_1.next(); !merged_1_1.done; merged_1_1 = merged_1.next()) {
                    var group = merged_1_1.value;
                    try {
                        for (var _c = (e_2 = void 0, __values(group.items)), _d = _c.next(); !_d.done; _d = _c.next()) {
                            var item = _d.value;
                            if (!FileSystem_1.FileSystem._register(out, item)) {
                                out.later.push(this);
                                return;
                            }
                        }
                    }
                    catch (e_2_1) { e_2 = { error: e_2_1 }; }
                    finally {
                        try {
                            if (_d && !_d.done && (_b = _c["return"])) _b.call(_c);
                        }
                        finally { if (e_2) throw e_2.error; }
                    }
                }
            }
            catch (e_1_1) { e_1 = { error: e_1_1 }; }
            finally {
                try {
                    if (merged_1_1 && !merged_1_1.done && (_a = merged_1["return"])) _a.call(merged_1);
                }
                finally { if (e_1) throw e_1.error; }
            }
            merged.forEach(function (group, i) { return w.listOp(group.op, _this._server_id, group.items.map(function (item) { return item._server_id; }), i === 0 ? res : null); });
        }
        else if (w)
            w.list(this._server_id, res);
        else
            out.mod += "C ".concat(this._server_id, " ").concat(res.join(','), " ");
        this._merge_ops = undefined;
    };
    /**
     * the pushes and removes in commands: a remove of an item pushed since cancels that push, a remove of an item the
     * hub never had (no id) is dropped, the consecutive ones of the same kind go in one command
     */
    Lst._merged = function (ops) {
        var e_3, _a, e_4, _b;
        var kept = [];
        try {
            for (var ops_1 = __values(ops), ops_1_1 = ops_1.next(); !ops_1_1.done; ops_1_1 = ops_1.next()) {
                var o = ops_1_1.value;
                if (o.op === 'X') {
                    var pushed = -1;
                    for (var i = kept.length - 1; i >= 0 && pushed < 0; i--)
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
        }
        catch (e_3_1) { e_3 = { error: e_3_1 }; }
        finally {
            try {
                if (ops_1_1 && !ops_1_1.done && (_a = ops_1["return"])) _a.call(ops_1);
            }
            finally { if (e_3) throw e_3.error; }
        }
        var groups = [];
        try {
            for (var kept_1 = __values(kept), kept_1_1 = kept_1.next(); !kept_1_1.done; kept_1_1 = kept_1.next()) {
                var o = kept_1_1.value;
                var last = groups[groups.length - 1];
                if (last !== undefined && last.op === o.op)
                    last.items.push(o.item);
                else
                    groups.push({ op: o.op, items: [o.item] });
            }
        }
        catch (e_4_1) { e_4 = { error: e_4_1 }; }
        finally {
            try {
                if (kept_1_1 && !kept_1_1.done && (_b = kept_1["return"])) _b.call(kept_1);
            }
            finally { if (e_4) throw e_4.error; }
        }
        return groups;
    };
    /**
     * @protected
     * @return {*}  {string}
     * @memberof Lst
     */
    Lst.prototype._get_state = function () {
        var res = [];
        for (var i = 0; i < this.length; i++) {
            res.push(this[i].model_id);
        }
        return res.join(',');
    };
    /**
     * @param {string} str
     * @param {IStateMap<T>} map
     * @memberof Lst
     */
    Lst.prototype._set_state = function (str, map) {
        var l_id = str.split(',').filter(function (x) {
            return x.length;
        });
        while (this.length > l_id.length)
            this.pop();
        for (var i = 0; i < this.length; i++) {
            var k_id = l_id[i];
            if (map[k_id].buff) {
                if (map[k_id].buff != this[i])
                    this.mod_attr(i.toString(10), map[k_id].buff);
            }
            else if (!this[i]._set_state_if_same_type(k_id, map)) {
                this.mod_attr(i.toString(10), ModelProcessManager_1.ModelProcessManager._new_model_from_state(k_id, map));
            }
        }
        for (var i = this.length; i < l_id.length; i++) {
            var k_id = l_id[i];
            if (map[k_id].hasOwnProperty('buff') && map[k_id].buff !== null)
                this.push(map[k_id].buff);
            else
                this.push(ModelProcessManager_1.ModelProcessManager._new_model_from_state(k_id, map));
        }
    };
    /**
     * @param {boolean} force
     * @return {*}  {boolean}
     * @memberof Lst
     */
    Lst.prototype._static_size_check = function (force) {
        if (this.static_length() >= 0 && !force) {
            console.error("resizing a static array (type " +
                "".concat(ModelProcessManager_1.ModelProcessManager.get_object_class(this), ") is forbidden"));
            return true;
        }
        return false;
    };
    /**
     * @return {*}  {Generator<T, void, unknown>}
     * @memberof Lst
     */
    Lst.prototype[Symbol.iterator] = function () {
        var i;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    i = 0;
                    _a.label = 1;
                case 1:
                    if (!(i < this.length)) return [3 /*break*/, 4];
                    return [4 /*yield*/, this[i]];
                case 2:
                    _a.sent();
                    _a.label = 3;
                case 3:
                    i++;
                    return [3 /*break*/, 1];
                case 4: return [2 /*return*/];
            }
        });
    };
    /**
     * @static
     * @type {string}
     * @memberof Lst
     */
    Lst._constructorName = 'Lst';
    /** a list of this class is always written whole (a Directory: the hub keeps its names unique) */
    Lst._whole_lists_only = false;
    return Lst;
}(Model_1.Model));
exports.Lst = Lst;
//# sourceMappingURL=Lst.js.map