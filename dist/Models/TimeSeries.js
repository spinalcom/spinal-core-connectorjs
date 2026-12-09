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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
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
var __await = (this && this.__await) || function (v) { return this instanceof __await ? (this.v = v, this) : new __await(v); }
var __asyncGenerator = (this && this.__asyncGenerator) || function (thisArg, _arguments, generator) {
    if (!Symbol.asyncIterator) throw new TypeError("Symbol.asyncIterator is not defined.");
    var g = generator.apply(thisArg, _arguments || []), i, q = [];
    return i = Object.create((typeof AsyncIterator === "function" ? AsyncIterator : Object).prototype), verb("next"), verb("throw"), verb("return", awaitReturn), i[Symbol.asyncIterator] = function () { return this; }, i;
    function awaitReturn(f) { return function (v) { return Promise.resolve(v).then(f, reject); }; }
    function verb(n, f) { if (g[n]) { i[n] = function (v) { return new Promise(function (a, b) { q.push([n, v, a, b]) > 1 || resume(n, v); }); }; if (f) i[n] = f(i[n]); } }
    function resume(n, v) { try { step(g[n](v)); } catch (e) { settle(q[0][3], e); } }
    function step(r) { r.value instanceof __await ? Promise.resolve(r.value.v).then(fulfill, reject) : settle(q[0][2], r); }
    function fulfill(value) { resume("next", value); }
    function reject(value) { resume("throw", value); }
    function settle(f, v) { if (f(v), q.shift(), q.length) resume(q[0][0], q[0][1]); }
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
var __read = (this && this.__read) || function (o, n) {
    var m = typeof Symbol === "function" && o[Symbol.iterator];
    if (!m) return o;
    var i = m.call(o), r, ar = [], e;
    try {
        while ((n === void 0 || n-- > 0) && !(r = i.next()).done) ar.push(r.value);
    }
    catch (error) { e = { error: error }; }
    finally {
        try {
            if (r && !r.done && (m = i["return"])) m.call(i);
        }
        finally { if (e) throw e.error; }
    }
    return ar;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TimeSeries = void 0;
var FileSystem_1 = require("../FileSystem/FileSystem");
var Model_1 = require("./Model");
var KIND_LETTER = { number: 'n', boolean: 'b', text: 's' };
var LETTER_KIND = { n: 'number', b: 'boolean', s: 'text' };
var LETTER = {
    mean: 'm',
    meanPositive: 'p',
    integral: 'i',
    max: 'M',
    min: 'n',
    sum: 's',
    count: 'c',
};
/** how long values added wait to go in one command (ms) */
var ADD_DELAY = 20;
/** values in one V command at most */
var ADD_BATCH = 20000;
/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures / durations, added with add / insert.
 *
 * The values are numbers, booleans or texts (`kind`, set at creation: `new TimeSeries(-1, 'text')`); booleans and
 * texts need a hub naming "timeseries-types". A number series can be rounded by the hub (`setDecimals`, a hub naming
 * "timeseries-decimals").
 */
var TimeSeries = /** @class */ (function (_super) {
    __extends(TimeSeries, _super);
    function TimeSeries(maxDay, kind, decimals) {
        if (maxDay === void 0) { maxDay = -1; }
        if (kind === void 0) { kind = 'number'; }
        if (decimals === void 0) { decimals = -1; }
        var _this = _super.call(this) || this;
        /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
        _this.maxDay = -1;
        _this.kind = 'number';
        /** the decimals the hub rounds the numbers added to (0 to 9), -1: as they come */
        _this.decimals = -1;
        _this.count = 0;
        _this.firstDate = NaN;
        _this.lastDate = NaN;
        /** NaN when empty (a text series: '') */
        _this.lastValue = NaN;
        _this._pending = [];
        _this._flushTimer = null;
        _this._flushWaiters = [];
        _this.maxDay = maxDay;
        _this.kind = kind;
        _this.decimals = checkDecimals(decimals);
        return _this;
    }
    /** the state as an object */
    TimeSeries.prototype.get = function () {
        return {
            maxDay: this.maxDay,
            kind: this.kind,
            decimals: this.decimals,
            count: this.count,
            firstDate: this.firstDate,
            lastDate: this.lastDate,
            lastValue: this.lastValue,
        };
    };
    /** the last value, as 1.x getCurrent gave it ({NaN, NaN} when empty) */
    TimeSeries.prototype.current = function () {
        return { date: this.lastDate, value: this.lastValue };
    };
    /** changes the retention (the hub drops the days older than it) */
    TimeSeries.prototype.setMaxDay = function (maxDay) {
        if (maxDay === this.maxDay)
            return;
        this.maxDay = maxDay;
        this._signal_change();
    };
    /**
     * the decimals the hub rounds the numbers added next to (0 to 9; -1: as they come); the values already there stay.
     * Sent to a hub naming "timeseries-decimals" only (`hasDecimals()`): elsewhere the hub keeps the numbers as they come
     */
    TimeSeries.prototype.setDecimals = function (decimals) {
        decimals = checkDecimals(decimals);
        if (decimals === this.decimals)
            return;
        this.decimals = decimals;
        this._signal_change();
    };
    /** the hub of this connection rounds series (feature timeseries-decimals) */
    TimeSeries.hasDecimals = function () {
        var fs = FileSystem_1.FileSystem.get_inst();
        return !!fs && fs._hub_has('timeseries-decimals');
    };
    /** adds a value at a date (ms, default now); a date the series has gets the new value */
    TimeSeries.prototype.insert = function (value, date) {
        if (date === void 0) { date = Date.now(); }
        return this.add([{ date: toMs(date), value: value }]);
    };
    /**
     * adds values; resolves once they are queued for the hub (sent with the next request). A text series takes texts
     * (anything else as its text), a boolean series true / false (a number: true but 0), a number series numbers
     */
    TimeSeries.prototype.add = function (values) {
        var e_1, _a;
        var _this = this;
        try {
            for (var values_1 = __values(values), values_1_1 = values_1.next(); !values_1_1.done; values_1_1 = values_1.next()) {
                var v = values_1_1.value;
                if (isNaN(v.date))
                    continue;
                var value = v.value;
                if (this.kind === 'text')
                    this._pending.push(v.date, encodeURIComponent(String(value)));
                else if (this.kind === 'boolean')
                    this._pending.push(v.date, typeof value === 'number' && isNaN(value) ? NaN : value ? 1 : 0);
                else
                    this._pending.push(v.date, Number(value));
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (values_1_1 && !values_1_1.done && (_a = values_1.return)) _a.call(values_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
        return new Promise(function (resolve) {
            _this._flushWaiters.push(resolve);
            if (_this._flushTimer === null)
                _this._flushTimer = setTimeout(function () { return _this._flush(); }, ADD_DELAY);
        });
    };
    /** a page of the values from start to end included (at most limit, the hub's maximum when 0) */
    TimeSeries.prototype.range = function () {
        return __awaiter(this, arguments, void 0, function (start, end, options) {
            var flags, flat, values, i;
            if (start === void 0) { start = 0; }
            if (end === void 0) { end = Date.now(); }
            if (options === void 0) { options = {}; }
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        flags = (options.lastBeforeStart ? 1 : 0) | (options.startExcluded ? 2 : 0);
                        return [4 /*yield*/, this._ask('Q', "".concat(toMs(start), ",").concat(toMs(end), ",").concat(flags, ",").concat(options.limit || 0))];
                    case 1:
                        flat = _a.sent();
                        values = [];
                        for (i = 0; i + 1 < flat.values.length; i += 2) {
                            values.push({ date: flat.values[i], value: this._valueOf(flat.values[i + 1]) });
                        }
                        return [2 /*return*/, { values: values, more: flat.more }];
                }
            });
        });
    };
    /**
     * how long each value held from start to end (ms), sorted by value: the value before start counts from start, the
     * last one up to end, or now if it is earlier. For states (modes, alarms, booleans): how long each lasted
     */
    TimeSeries.prototype.durations = function (start_1) {
        return __awaiter(this, arguments, void 0, function (start, end) {
            var flat, out, i;
            if (end === void 0) { end = Date.now(); }
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0: return [4 /*yield*/, this._ask('Q', "".concat(toMs(start), ",").concat(toMs(end), ",8,0"), true)];
                    case 1:
                        flat = _a.sent();
                        out = [];
                        for (i = 0; i + 1 < flat.values.length; i += 2) {
                            // texts: (ms, text); the others: (value, ms)
                            if (this.kind === 'text')
                                out.push({ value: flat.values[i + 1], duration: flat.values[i] });
                            else
                                out.push({ value: this._valueOf(flat.values[i]), duration: flat.values[i + 1] });
                        }
                        return [2 /*return*/, out];
                }
            });
        });
    };
    /** every value from start to end included, page after page */
    TimeSeries.prototype.rangeGen = function () {
        return __asyncGenerator(this, arguments, function rangeGen_1(start, end, lastBeforeStart) {
            var page, _a, _b, v, e_2_1;
            var e_2, _c;
            if (start === void 0) { start = 0; }
            if (end === void 0) { end = Date.now(); }
            if (lastBeforeStart === void 0) { lastBeforeStart = false; }
            return __generator(this, function (_d) {
                switch (_d.label) {
                    case 0: return [4 /*yield*/, __await(this.range(start, end, { lastBeforeStart: lastBeforeStart }))];
                    case 1:
                        page = _d.sent();
                        _d.label = 2;
                    case 2:
                        _d.trys.push([2, 8, 9, 10]);
                        _a = (e_2 = void 0, __values(page.values)), _b = _a.next();
                        _d.label = 3;
                    case 3:
                        if (!!_b.done) return [3 /*break*/, 7];
                        v = _b.value;
                        return [4 /*yield*/, __await(v)];
                    case 4: return [4 /*yield*/, _d.sent()];
                    case 5:
                        _d.sent();
                        _d.label = 6;
                    case 6:
                        _b = _a.next();
                        return [3 /*break*/, 3];
                    case 7: return [3 /*break*/, 10];
                    case 8:
                        e_2_1 = _d.sent();
                        e_2 = { error: e_2_1 };
                        return [3 /*break*/, 10];
                    case 9:
                        try {
                            if (_b && !_b.done && (_c = _a.return)) _c.call(_a);
                        }
                        finally { if (e_2) throw e_2.error; }
                        return [7 /*endfinally*/];
                    case 10:
                        if (!(!page.more || page.values.length === 0)) return [3 /*break*/, 12];
                        return [4 /*yield*/, __await(void 0)];
                    case 11: return [2 /*return*/, _d.sent()];
                    case 12: return [4 /*yield*/, __await(this.range(page.values[page.values.length - 1].date, end, { startExcluded: true }))];
                    case 13:
                        page = _d.sent();
                        _d.label = 14;
                    case 14: return [3 /*break*/, 2];
                    case 15: return [2 /*return*/];
                }
            });
        });
    };
    /** the figures of the range, computed by the hub (the formulas of 1.x SpinalServiceTimeseries); a text series: count */
    TimeSeries.prototype.figures = function (start, end, which) {
        return __awaiter(this, void 0, void 0, function () {
            var letters, got, out;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        letters = which.map(function (f) { return LETTER[f]; }).join('');
                        return [4 /*yield*/, this._ask('G', "".concat(toMs(start), ",").concat(toMs(end), ",").concat(letters))];
                    case 1:
                        got = _a.sent();
                        out = {};
                        which.forEach(function (f, i) { return (out[f] = got.values[i]); });
                        return [2 /*return*/, out];
                }
            });
        });
    };
    /** the UTC days with values (start of the day) and how many each has, from start to end */
    TimeSeries.prototype.days = function () {
        return __awaiter(this, arguments, void 0, function (start, end) {
            var out, from, flags, page, i;
            if (start === void 0) { start = 0; }
            if (end === void 0) { end = Date.now(); }
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        out = [];
                        from = toMs(start);
                        flags = 4;
                        _a.label = 1;
                    case 1: return [4 /*yield*/, this._ask('Q', "".concat(from, ",").concat(toMs(end), ",").concat(flags, ",0"))];
                    case 2:
                        page = _a.sent();
                        for (i = 0; i + 1 < page.values.length; i += 2)
                            out.push({ day: page.values[i], count: page.values[i + 1] });
                        if (!page.more || page.values.length === 0)
                            return [2 /*return*/, out];
                        from = page.values[page.values.length - 2] + 86400000 - 1;
                        flags = 4 | 2;
                        _a.label = 3;
                    case 3: return [3 /*break*/, 1];
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    // ---------------------------------------------------------------- the hub
    /**
     * the state the hub sends: maxDay,count,firstDate,lastDate,lastValue,kind[,decimals] (the last text URL-encoded,
     * decimals when the series is rounded)
     */
    TimeSeries.prototype._set = function (value) {
        var _a;
        var _b;
        if (typeof value !== 'string')
            return false;
        var p = value.split(',');
        if (p.length < 5)
            return false;
        var kind = (_b = LETTER_KIND[p[5]]) !== null && _b !== void 0 ? _b : this.kind;
        var decimals = p.length > 6 && p[6] !== '' && Number.isInteger(Number(p[6])) ? Number(p[6]) : -1;
        var n = p.slice(0, 4).map(Number);
        var last = kind === 'text'
            ? safeDecode(p[4])
            : kind === 'boolean' && p[4] !== 'NaN'
                ? Number(p[4]) !== 0
                : Number(p[4]);
        var changed = n[0] !== this.maxDay ||
            kind !== this.kind ||
            decimals !== this.decimals ||
            n[1] !== this.count ||
            !same(n[2], this.firstDate) ||
            !same(n[3], this.lastDate) ||
            !same(last, this.lastValue);
        _a = __read(n, 4), this.maxDay = _a[0], this.count = _a[1], this.firstDate = _a[2], this.lastDate = _a[3];
        this.kind = kind;
        this.decimals = decimals;
        this.lastValue = last;
        return changed;
    };
    /**
     * what the program changes: the retention, the kind (kept by the hub once the series has values), and the decimals
     * for a hub naming timeseries-decimals (another hub would refuse the whole change)
     */
    TimeSeries.prototype._get_fs_data = function (out) {
        FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
        var text = this.kind === 'number' ? String(this.maxDay) : "".concat(this.maxDay, ",").concat(KIND_LETTER[this.kind]);
        if (TimeSeries.hasDecimals()) {
            // an empty kind keeps the hub's (as maxDay alone did for a number series)
            text = "".concat(this.maxDay, ",").concat(this.kind === 'number' ? '' : KIND_LETTER[this.kind], ",").concat(this.decimals);
        }
        if (out.w)
            out.w.raw(this._server_id, text);
        else
            out.mod += "C ".concat(this._server_id, " ").concat(text, " ");
    };
    TimeSeries.prototype._get_state = function () {
        var last = this.kind === 'text' ? encodeURIComponent(String(this.lastValue)) : Number(this.lastValue);
        var state = "".concat(this.maxDay, ",").concat(this.count, ",").concat(this.firstDate, ",").concat(this.lastDate, ",").concat(last, ",").concat(KIND_LETTER[this.kind]);
        return this.decimals >= 0 ? "".concat(state, ",").concat(this.decimals) : state;
    };
    TimeSeries.prototype._set_state = function (str) {
        this._set(str);
    };
    TimeSeries.prototype.deep_copy = function () {
        var res = new TimeSeries(this.maxDay, this.kind, this.decimals);
        res._set(this._get_state());
        return res;
    };
    /** a value of an answer, as the kind gives it */
    TimeSeries.prototype._valueOf = function (v) {
        if (this.kind === 'boolean' && typeof v === 'number' && !isNaN(v))
            return (v !== 0);
        return v;
    };
    TimeSeries.prototype._hubId = function () {
        var id = this._server_id;
        // a temporary id (the batch creating the node not answered yet) is not known outside its request
        return id !== undefined && id % 4 === 0 ? id : undefined;
    };
    /** waits for the node to exist on the hub (it is created with the next batch if it was never sent) */
    TimeSeries.prototype._ready = function (fs) {
        return __awaiter(this, void 0, void 0, function () {
            var startedAt, id;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (this._server_id === undefined)
                            this._signal_change();
                        startedAt = Date.now();
                        _a.label = 1;
                    case 1:
                        id = this._hubId();
                        if (id !== undefined)
                            return [2 /*return*/, id];
                        if (Date.now() - startedAt > FileSystem_1.FileSystem._callback_wait_timeout) {
                            throw new Error('the time series was not created on the hub');
                        }
                        return [4 /*yield*/, new Promise(function (r) { return setTimeout(r, 50); })];
                    case 2:
                        _a.sent();
                        _a.label = 3;
                    case 3: return [3 /*break*/, 1];
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    TimeSeries.prototype._flush = function () {
        return __awaiter(this, void 0, void 0, function () {
            var fs, waiters, id, letter, part, words, i, error_1, waiters_1, waiters_1_1, w;
            var e_3, _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        this._flushTimer = null;
                        fs = hubOf();
                        waiters = this._flushWaiters;
                        this._flushWaiters = [];
                        _b.label = 1;
                    case 1:
                        _b.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, this._ready(fs)];
                    case 2:
                        id = _b.sent();
                        if (this.kind !== 'number' && !fs._hub_has('timeseries-types')) {
                            throw new Error('the hub has no booleans or texts in its time series (feature timeseries-types)');
                        }
                        letter = this.kind === 'text' ? 'W' : 'V';
                        while (this._pending.length > 0) {
                            part = this._pending.splice(0, 2 * ADD_BATCH);
                            words = [];
                            for (i = 0; i + 1 < part.length; i += 2)
                                words.push("".concat(part[i], ":").concat(part[i + 1]));
                            fs.send("".concat(letter, " ").concat(id, " ").concat(words.join(','), " "));
                        }
                        return [3 /*break*/, 4];
                    case 3:
                        error_1 = _b.sent();
                        console.error('[hub] values of a time series not sent:', error_1);
                        return [3 /*break*/, 4];
                    case 4:
                        try {
                            for (waiters_1 = __values(waiters), waiters_1_1 = waiters_1.next(); !waiters_1_1.done; waiters_1_1 = waiters_1.next()) {
                                w = waiters_1_1.value;
                                w();
                            }
                        }
                        catch (e_3_1) { e_3 = { error: e_3_1 }; }
                        finally {
                            try {
                                if (waiters_1_1 && !waiters_1_1.done && (_a = waiters_1.return)) _a.call(waiters_1);
                            }
                            finally { if (e_3) throw e_3.error; }
                        }
                        return [2 /*return*/];
                }
            });
        });
    };
    TimeSeries.prototype._ask = function (letter_1, args_1) {
        return __awaiter(this, arguments, void 0, function (letter, args, types) {
            var fs, id;
            if (types === void 0) { types = false; }
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!(this._pending.length > 0 || this._flushTimer !== null)) return [3 /*break*/, 2];
                        return [4 /*yield*/, this._flushNow()];
                    case 1:
                        _a.sent();
                        _a.label = 2;
                    case 2:
                        fs = hubOf();
                        if (!fs._hub_has('timeseries'))
                            throw new Error('the hub has no time series (SpinalHub 4.5.0 with timeseries)');
                        if ((types || this.kind !== 'number') && !fs._hub_has('timeseries-types')) {
                            throw new Error('the hub has no booleans, texts or durations in its time series (feature timeseries-types)');
                        }
                        return [4 /*yield*/, this._ready(fs)];
                    case 3:
                        id = _a.sent();
                        return [2 /*return*/, new Promise(function (resolve, reject) {
                                var cb = FileSystem_1.FileSystem._nb_callbacks++;
                                FileSystem_1.FileSystem._series_callbacks.set(cb, function (values, more, error) {
                                    if (error)
                                        reject(new Error('the hub refused the time series command'));
                                    else
                                        resolve({ values: values, more: more });
                                });
                                fs.send("".concat(letter, " ").concat(cb, " ").concat(id, " ").concat(args, " "));
                            })];
                }
            });
        });
    };
    TimeSeries.prototype._flushNow = function () {
        var _this = this;
        if (this._flushTimer !== null) {
            clearTimeout(this._flushTimer);
            this._flushTimer = null;
            var p = new Promise(function (r) { return _this._flushWaiters.push(r); });
            void this._flush();
            return p;
        }
        return Promise.resolve();
    };
    TimeSeries._constructorName = 'TimeSeries';
    return TimeSeries;
}(Model_1.Model));
exports.TimeSeries = TimeSeries;
function toMs(d) {
    return typeof d === 'number' ? d : new Date(d).getTime();
}
function same(a, b) {
    return a === b || (typeof a === 'number' && typeof b === 'number' && isNaN(a) && isNaN(b));
}
function safeDecode(t) {
    try {
        return decodeURIComponent(t);
    }
    catch (error) {
        return t;
    }
}
/** an integer from -1 to 9 (the hub's range), else an error */
function checkDecimals(decimals) {
    if (!Number.isInteger(decimals) || decimals < -1 || decimals > 9) {
        throw new RangeError("decimals of a time series: an integer from 0 to 9, or -1 (not rounded), not ".concat(decimals));
    }
    return decimals;
}
function hubOf() {
    var fs = FileSystem_1.FileSystem.get_inst();
    if (!fs)
        throw new Error('no connection to a hub');
    return fs;
}
//# sourceMappingURL=TimeSeries.js.map