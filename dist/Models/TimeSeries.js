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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TimeSeries = void 0;
const FileSystem_1 = require("../FileSystem/FileSystem");
const HubCommands_1 = require("../FileSystem/HubCommands");
const getUrlPath_1 = require("../Utils/getUrlPath");
const Model_1 = require("./Model");
const TimeSeriesLong_1 = require("./TimeSeriesLong");
__exportStar(require("./TimeSeriesLong"), exports);
const KIND_LETTER = { number: 'n', boolean: 'b', text: 's' };
const LETTER_KIND = { n: 'number', b: 'boolean', s: 'text' };
const LETTER = {
    mean: 'm',
    meanPositive: 'p',
    integral: 'i',
    max: 'M',
    min: 'n',
    sum: 's',
    count: 'c',
};
/** how long values added wait to go in one command (ms) */
const ADD_DELAY = 20;
/** values in one V command at most */
const ADD_BATCH = 20000;
/** values in one B command at most (as V), and series */
const BATCH_VALUES = 20000;
const BATCH_SERIES = 5000;
/** rows asked in one page at most (the hub gives 25,000 at most) */
const ROWS_PAGE = 25000;
/** a page that came back empty with "more" (the budget of a request of the hub): asked again this many times */
const EMPTY_PAGES = 5;
// values that could not be queued are tried again after ADD_RETRY ms, doubling up to ADD_RETRY_MAX
const ADD_RETRY = 1000;
const ADD_RETRY_MAX = 30000;
/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures / durations, added with add / insert.
 *
 * The values are numbers, booleans or texts (`kind`, set at creation: `new TimeSeries(-1, 'text')`); booleans and
 * texts need a hub naming "timeseries-types". A number series can be rounded by the hub (`setDecimals`, a hub naming
 * "timeseries-decimals").
 */
class TimeSeries extends Model_1.Model {
    constructor(maxDay = -1, kind = 'number', decimals = -1) {
        super();
        /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
        this.maxDay = -1;
        this.kind = 'number';
        /** the decimals the hub rounds the numbers added to (0 to 9), -1: as they come */
        this.decimals = -1;
        this.count = 0;
        this.firstDate = NaN;
        this.lastDate = NaN;
        /** NaN when empty (a text series: '') */
        this.lastValue = NaN;
        this._pending = [];
        this._flushTimer = null;
        this._flushWaiters = [];
        this._flushFailures = 0;
        this.maxDay = maxDay;
        this.kind = kind;
        this.decimals = checkDecimals(decimals);
    }
    /** the state as an object */
    get() {
        return {
            maxDay: this.maxDay,
            kind: this.kind,
            decimals: this.decimals,
            count: this.count,
            firstDate: this.firstDate,
            lastDate: this.lastDate,
            lastValue: this.lastValue,
        };
    }
    /** the last value, as 1.x getCurrent gave it ({NaN, NaN} when empty) */
    current() {
        return { date: this.lastDate, value: this.lastValue };
    }
    /** changes the retention (the hub drops the days older than it) */
    setMaxDay(maxDay) {
        if (maxDay === this.maxDay)
            return;
        this.maxDay = maxDay;
        this._signal_change();
    }
    /**
     * the decimals the hub rounds the numbers added next to (0 to 9; -1: as they come); the values already there stay.
     * Sent to a hub naming "timeseries-decimals" only (`hasDecimals()`): elsewhere the hub keeps the numbers as they come
     */
    setDecimals(decimals) {
        decimals = checkDecimals(decimals);
        if (decimals === this.decimals)
            return;
        this.decimals = decimals;
        this._signal_change();
    }
    /** the hub of this connection rounds series (feature timeseries-decimals) */
    static hasDecimals() {
        const fs = FileSystem_1.FileSystem.get_inst();
        return !!fs && fs._hub_has('timeseries-decimals');
    }
    /**
     * the hub of this connection has the long retention of its series, stage 2 (it names "timeseries-batch"): reduced
     * past, rows, the rule of a series, addMany, the counters. False while its version is not known yet
     */
    static hasLongRetention() {
        const fs = FileSystem_1.FileSystem.get_inst();
        return !!fs && fs._hub_has(TimeSeriesLong_1.TIMESERIES_LONG_FEATURE);
    }
    /** adds a value at a date (ms, default now); a date the series has gets the new value */
    insert(value, date = Date.now()) {
        return this.add([{ date: toMs(date), value }]);
    }
    /**
     * adds values; resolves once they are queued for the hub (sent with the next request). A text series takes texts
     * (anything else as its text), a boolean series true / false (a number: true but 0), a number series numbers
     */
    add(values) {
        for (const x of this._encode(values))
            this._pending.push(x);
        return new Promise((resolve) => {
            this._flushWaiters.push(resolve);
            if (this._flushTimer === null)
                this._flushTimer = setTimeout(() => this._flush(), ADD_DELAY);
        });
    }
    /** a page of the values from start to end included (at most limit, the hub's maximum when 0) */
    async range(start = 0, end = Date.now(), options = {}) {
        const s = toMs(start);
        const e = toMs(end);
        const asked = this._page(s, e, options);
        // the widest bucket the range reaches, in the same request (only a hub with the long retention reduces)
        const fs = FileSystem_1.FileSystem.get_inst();
        const reduced = TimeSeries.say_reduced && fs && fs._hub_has(TimeSeriesLong_1.TIMESERIES_LONG_FEATURE)
            ? this._ask('G', `${s},${e},r`).then((got) => Number(got.values[0]), () => 0)
            : undefined;
        const page = await asked;
        const width = reduced === undefined ? 0 : await reduced;
        if (width !== 0 && !isNaN(width))
            page.reduced = width;
        return page;
    }
    /** a page of a range, as the hub answers it */
    async _page(start, end, options) {
        const flags = (options.lastBeforeStart ? 1 : 0) | (options.startExcluded ? 2 : 0);
        const flat = await this._ask('Q', `${start},${end},${flags},${options.limit || 0}`);
        const values = [];
        for (let i = 0; i + 1 < flat.values.length; i += 2) {
            values.push({ date: flat.values[i], value: this._valueOf(flat.values[i + 1]) });
        }
        return { values, more: flat.more };
    }
    /**
     * how long each value held from start to end (ms), sorted by value: the value before start counts from start, the
     * last one up to end, or now if it is earlier. For states (modes, alarms, booleans): how long each lasted
     */
    async durations(start, end = Date.now()) {
        const flat = await this._ask('Q', `${toMs(start)},${toMs(end)},8,0`, true);
        const out = [];
        for (let i = 0; i + 1 < flat.values.length; i += 2) {
            // texts: (ms, text); the others: (value, ms)
            if (this.kind === 'text')
                out.push({ value: flat.values[i + 1], duration: flat.values[i] });
            else
                out.push({ value: this._valueOf(flat.values[i]), duration: flat.values[i + 1] });
        }
        return out;
    }
    /** every value from start to end included, page after page */
    async *rangeGen(start = 0, end = Date.now(), lastBeforeStart = false) {
        let page = await this.range(start, end, { lastBeforeStart });
        for (;;) {
            for (const v of page.values)
                yield v;
            if (!page.more || page.values.length === 0)
                return;
            page = await this.range(page.values[page.values.length - 1].date, end, { startExcluded: true });
        }
    }
    /** the figures of the range, computed by the hub (the formulas of 1.x SpinalServiceTimeseries); a text series: count */
    async figures(start, end, which) {
        const letters = which.map((f) => LETTER[f]).join('');
        const got = await this._ask('G', `${toMs(start)},${toMs(end)},${letters}`);
        const out = {};
        which.forEach((f, i) => (out[f] = got.values[i]));
        return out;
    }
    /** the UTC days with values (start of the day) and how many each has, from start to end */
    async days(start = 0, end = Date.now()) {
        const out = [];
        let from = toMs(start);
        let flags = 4;
        for (;;) {
            const page = await this._ask('Q', `${from},${toMs(end)},${flags},0`);
            for (let i = 0; i + 1 < page.values.length; i += 2)
                out.push({ day: page.values[i], count: page.values[i + 1] });
            if (!page.more || page.values.length === 0)
                return out;
            from = page.values[page.values.length - 2] + 86400000 - 1;
            flags = 4 | 2;
        }
    }
    // ---------------------------------------------------------------- long retention (SpinalHub stage 2)
    /**
     * The widest bucket the hub keeps over the range (ms): 0 every value is at full resolution, -1 the range reaches
     * days kept as their changes (booleans, texts). Letter r of G.
     */
    async reducedWidth(start = 0, end = Date.now()) {
        await needLong(hubOf(), 'TimeSeries.reducedWidth');
        const got = await this._ask('G', `${toMs(start)},${toMs(end)},r`);
        return Number(got.values[0]);
    }
    /** the parts of the range the hub keeps reduced, in date order (empty: none); read over HTTP (GET /ts/<id>) */
    async reducedSpans(start = 0, end = Date.now()) {
        const fs = hubOf();
        await needLong(fs, 'TimeSeries.reducedSpans');
        const id = await this._ready(fs);
        const json = await hubGet(fs, id, `start=${toMs(start)}&end=${toMs(end)}&figures=r`);
        return (0, TimeSeriesLong_1.spansOf)(json && json.reduced);
    }
    /**
     * A page of rows: the buckets of `step` ms (default 15 minutes; it divides a day) from start to end, folded by the
     * hub over the values it keeps at full resolution, its buckets where it reduced: never narrower than what it keeps
     * (a step of 15 minutes over 1-hour buckets gives 1-hour rows). A row is in the range when its bucket meets it.
     * Numbers and booleans (1 / 0); a text series has none. At most `limit` rows (default and most: 25,000); the hub
     * may give fewer with `more` set (ask again from the end of the last row, as rowsGen does).
     */
    async rows(start = 0, end = Date.now(), options = {}) {
        await needLong(hubOf(), 'TimeSeries.rows');
        if (this.kind === 'text')
            throw new TimeSeriesLong_1.TimeSeriesError('refused', 'a text series has no rows (its changes: range)');
        const step = options.step === undefined || options.step === 0 ? 0 : (0, TimeSeriesLong_1.widthMs)(options.step, 'step');
        const limit = Math.max(1, Math.min(ROWS_PAGE, Math.floor(options.limit || ROWS_PAGE)));
        // the limit counts rows (docs/feature-timeseries.md); a hub may give fewer a page (982c8a4: limit / 4): `more`
        // says so, rowsGen and read page on whatever size comes
        const flat = await this._ask('Q', `${toMs(start)},${toMs(end)},16,${limit},${step}`);
        return { rows: (0, TimeSeriesLong_1.rowsOf)(flat.values), more: flat.more };
    }
    /** every row from start to end (see rows), page after page */
    async *rowsGen(start = 0, end = Date.now(), options = {}) {
        let from = toMs(start);
        const to = toMs(end);
        for (let empty = 0;;) {
            const page = await this.rows(from, to, options);
            for (const r of page.rows)
                yield r;
            if (!page.more)
                return;
            if (page.rows.length === 0) {
                // the budget of the request of the hub was spent by other reads: asked again
                if (++empty > EMPTY_PAGES)
                    return;
                continue;
            }
            empty = 0;
            const last = page.rows[page.rows.length - 1];
            // the next bucket: a row is in a range when its bucket ends after the start
            from = last.start + last.width;
        }
    }
    /**
     * The range at the resolution the hub keeps, said as such: the values where the hub has them at full resolution,
     * the buckets where it reduced them (numbers), the changes where it kept the changes (booleans, texts), and which
     * parts are reduced. resolution 'raw': the values at full resolution only; 'buckets': rows over the whole range
     * (step: their width, default 15 minutes). Every page is read (see TimeSeriesRead).
     */
    async read(start = 0, end = Date.now(), options = {}) {
        const fs = hubOf();
        await needLong(fs, 'TimeSeries.read');
        const resolution = options.resolution || 'auto';
        if (resolution !== 'auto' && resolution !== 'raw' && resolution !== 'buckets') {
            throw new RangeError(`resolution of a read: 'auto', 'raw' or 'buckets', not ${resolution}`);
        }
        const step = options.step === undefined ? undefined : (0, TimeSeriesLong_1.widthMs)(options.step, 'step');
        const s = toMs(start);
        const e = toMs(end);
        if (resolution === 'buckets') {
            const rows = [];
            for await (const r of this.rowsGen(s, e, { step: step !== null && step !== void 0 ? step : 0 }))
                rows.push(r);
            return { values: [], rows, reduced: await this.reducedSpans(s, e) };
        }
        const reduced = await this.reducedSpans(s, e);
        // the parts of buckets: rows; the rest: the values (the changes of booleans and texts are values with their dates)
        const buckets = reduced.filter((r) => r.form === 'buckets');
        const rows = [];
        if (resolution === 'auto') {
            for (const span of buckets) {
                const from = Math.max(s, span.from);
                const to = Math.min(e, span.to);
                if (from > to)
                    continue;
                for await (const r of this.rowsGen(from, to, { step: step !== null && step !== void 0 ? step : span.width }))
                    rows.push(r);
            }
        }
        // left out of the values: every reduced part (raw); the buckets and the forms not known here (auto: their points
        // are not values as they came, and the reduced parts say where they are)
        const left = resolution === 'raw' ? reduced : reduced.filter((r) => r.form !== 'changes');
        const values = [];
        for (const [from, to] of (0, TimeSeriesLong_1.gapsOf)(s, e, left)) {
            for (const v of await this._allValues(from, to))
                if (!(0, TimeSeriesLong_1.inSpans)(v.date, left))
                    values.push(v);
        }
        return { values, rows, reduced };
    }
    /** the rule of the series, what it follows and the days kept (read over HTTP, GET /ts/<id>?info=1) */
    async getRule() {
        return (0, TimeSeriesLong_1.ruleStateOf)(await this._info('TimeSeries.getRule'));
    }
    /**
     * Gives the series its own rule (the fields left out: the hub's; see TimeSeriesRule), e.g. a fast series: `{
     * fullDays: 1, width1: '1m' }`; `neverReduced: true` keeps every value. Checked here (RangeError) and by the hub
     * against its own limits: resolves once the hub follows it, rejects with a TimeSeriesError 'rule-refused' when it
     * refused it (the series keeps the rule it had). The values of the series do not change.
     */
    async setRule(rule) {
        const checked = (0, TimeSeriesLong_1.checkRule)(rule);
        return this._sendRule((0, TimeSeriesLong_1.ruleText)(checked) || null, checked.neverReduced, 'TimeSeries.setRule', checked);
    }
    /** the hub's rule again (and the series reduced as the others) */
    clearRule() {
        return this._sendRule('default', false, 'TimeSeries.clearRule', null);
    }
    /** the rule, the levels followed and the counters of the series (values added, refused, rate, segments by width) */
    info() {
        return this._info('TimeSeries.info');
    }
    /**
     * Adds the values of many series in one command a series group (B), and says per item what the hub took: the
     * values refused (a value of the wrong kind, over the rate or disk caps of the hub, into a day it already reduced)
     * are in each result (`code`, `reason`, `error`), the others are taken. The values each series has waiting from
     * add / insert go first. At most 20,000 values and 5,000 series a command, the commands one after the other (each
     * waits for its answer). Rejects with a TimeSeriesNotSupportedError on a hub without it (nothing is sent), a
     * TimeSeriesError 'timeout' (its `results`: the commands answered so far) when the hub does not answer in time.
     */
    static async addMany(items, options = {}) {
        var _a;
        const fs = hubOf();
        await needLong(fs, 'TimeSeries.addMany');
        const timeout = (_a = options.timeout) !== null && _a !== void 0 ? _a : TimeSeries.timeout;
        for (const item of items) {
            if (!item || !(item.series instanceof TimeSeries) || !Array.isArray(item.values)) {
                throw new TypeError('TimeSeries.addMany: items of { series: TimeSeries, values: [{ date, value }] }');
            }
        }
        const series = [...new Set(items.map((item) => item.series))];
        // what they have waiting goes first, in its order
        for (const one of series)
            await one._flushNow();
        const ids = new Map();
        for (const one of series)
            ids.set(one, await one._ready(fs));
        const results = items.map((item) => ({ series: item.series, taken: 0, refused: 0, code: 0 }));
        const parts = [];
        items.forEach((item, index) => {
            const pairs = item.series._encode(item.values);
            if (pairs.length > 0)
                parts.push({ index, id: ids.get(item.series), text: item.series.kind === 'text', pairs });
        });
        try {
            for (const chunk of chunksOf(parts)) {
                const answer = await sendBatch(fs, chunk, timeout);
                chunk.forEach((part, k) => {
                    const r = results[part.index];
                    r.taken += Number(answer[4 * k + 1]) || 0;
                    r.refused += Number(answer[4 * k + 2]) || 0;
                    const code = Number(answer[4 * k + 3]);
                    if (r.code === 0 && code !== 0)
                        r.code = isNaN(code) ? -1 : code;
                });
            }
        }
        catch (error) {
            if (error instanceof TimeSeriesLong_1.TimeSeriesError)
                error.results = results.map((r) => resultOf(r, ids));
            throw error;
        }
        return results.map((r) => resultOf(r, ids));
    }
    /**
     * The counters of the time series of the hub (`timeseries` of the counters of /etc/Status, written by the hub once
     * a minute): values added and refused (by rate, disk, reduced days), values a second, the busiest series, the
     * reducer, the second copy, the budgets, the warnings. Null until the hub wrote them. /etc/Status is loaded once
     * (and followed) by the connection.
     */
    static async hubCounters() {
        const fs = hubOf();
        await needLong(fs, 'TimeSeries.hubCounters');
        const status = await statusOf(fs);
        const text = status && status.counters && typeof status.counters.get === 'function' ? status.counters.get() : '';
        if (typeof text !== 'string' || text === '')
            return null;
        try {
            const counters = JSON.parse(text);
            return counters && typeof counters.timeseries === 'object' ? counters.timeseries : null;
        }
        catch (error) {
            return null;
        }
    }
    /** the values in the form of the commands: date, value (a text URL-encoded, a boolean 1 / 0 / NaN), date... */
    _encode(values) {
        const out = [];
        for (const v of values) {
            if (isNaN(v.date))
                continue;
            const value = v.value;
            if (this.kind === 'text')
                out.push(v.date, encodeURIComponent(String(value)));
            else if (this.kind === 'boolean')
                out.push(v.date, typeof value === 'number' && isNaN(value) ? NaN : value ? 1 : 0);
            else
                out.push(v.date, Number(value));
        }
        return out;
    }
    async _info(what) {
        const fs = hubOf();
        await needLong(fs, what);
        const id = await this._ready(fs);
        return (0, TimeSeriesLong_1.infoOf)(await hubGet(fs, id, 'info=1'));
    }
    async _sendRule(text, neverReduced, what, wanted) {
        const fs = hubOf();
        await needLong(fs, what);
        if (this._pending.length > 0 || this._flushTimer !== null)
            await this._flushNow();
        const id = await this._ready(fs);
        // maxDay as the program has it (its change, if any, goes in the same request, before), the kind and the decimals
        // kept (empty words), the fourth word never reduced, the fifth the rule (empty: kept)
        const never = neverReduced === undefined ? '' : neverReduced ? '1' : '0';
        fs.send(`C ${id} ${this.maxDay},,,${never},${text !== null && text !== void 0 ? text : ''} `);
        // its answer comes after the change: the hub took it or refused it then
        await this._ask('G', `0,0,R`);
        const info = await this._info(what);
        const state = (0, TimeSeriesLong_1.ruleStateOf)(info);
        const refused = (text !== null && !(0, TimeSeriesLong_1.sameRule)(state.rule, text === 'default' ? null : wanted)) ||
            (neverReduced !== undefined && state.neverReduced !== neverReduced);
        if (refused) {
            throw new TimeSeriesLong_1.TimeSeriesError('rule-refused', `${what}: the hub refused the rule ${text === null ? '' : `"${text}" `}of series ${id} (past its limits: --timeseries-min-bucket-ms, --timeseries-max-full-days); it follows ${info.ruleText ? `"${info.ruleText}"` : "the hub's rule"}`);
        }
        return state;
    }
    /** every value from start to end included (a page with "more" and no value: the budget of the request, asked again) */
    async _allValues(start, end) {
        const out = [];
        let page = await this._page(start, end, {});
        for (let empty = 0;;) {
            for (const v of page.values)
                out.push(v);
            if (!page.more)
                return out;
            if (page.values.length === 0) {
                if (++empty > EMPTY_PAGES)
                    return out;
            }
            else
                empty = 0;
            const from = out.length > 0 ? out[out.length - 1].date : start;
            page = await this._page(from, end, { startExcluded: out.length > 0 });
        }
    }
    // ---------------------------------------------------------------- the hub
    /**
     * the state the hub sends: maxDay,count,firstDate,lastDate,lastValue,kind[,decimals] (the last text URL-encoded,
     * decimals when the series is rounded)
     */
    _set(value) {
        var _a;
        if (typeof value !== 'string')
            return false;
        const p = value.split(',');
        if (p.length < 5)
            return false;
        const kind = (_a = LETTER_KIND[p[5]]) !== null && _a !== void 0 ? _a : this.kind;
        const decimals = p.length > 6 && p[6] !== '' && Number.isInteger(Number(p[6])) ? Number(p[6]) : -1;
        const n = p.slice(0, 4).map(Number);
        const last = kind === 'text'
            ? safeDecode(p[4])
            : kind === 'boolean' && p[4] !== 'NaN'
                ? Number(p[4]) !== 0
                : Number(p[4]);
        const changed = n[0] !== this.maxDay ||
            kind !== this.kind ||
            decimals !== this.decimals ||
            n[1] !== this.count ||
            !same(n[2], this.firstDate) ||
            !same(n[3], this.lastDate) ||
            !same(last, this.lastValue);
        [this.maxDay, this.count, this.firstDate, this.lastDate] = n;
        this.kind = kind;
        this.decimals = decimals;
        this.lastValue = last;
        return changed;
    }
    /**
     * what the program changes: the retention, the kind (kept by the hub once the series has values), and the decimals
     * for a hub naming timeseries-decimals (another hub would refuse the whole change)
     */
    _get_fs_data(out) {
        FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
        let text = this.kind === 'number' ? String(this.maxDay) : `${this.maxDay},${KIND_LETTER[this.kind]}`;
        if (TimeSeries.hasDecimals()) {
            // an empty kind keeps the hub's (as maxDay alone did for a number series)
            text = `${this.maxDay},${this.kind === 'number' ? '' : KIND_LETTER[this.kind]},${this.decimals}`;
        }
        if (out.w)
            out.w.raw(this._server_id, text);
        else
            out.mod += `C ${this._server_id} ${text} `;
    }
    _get_state() {
        const last = this.kind === 'text' ? encodeURIComponent(String(this.lastValue)) : Number(this.lastValue);
        const state = `${this.maxDay},${this.count},${this.firstDate},${this.lastDate},${last},${KIND_LETTER[this.kind]}`;
        return this.decimals >= 0 ? `${state},${this.decimals}` : state;
    }
    _set_state(str) {
        this._set(str);
    }
    deep_copy() {
        const res = new TimeSeries(this.maxDay, this.kind, this.decimals);
        res._set(this._get_state());
        return res;
    }
    /** a value of an answer, as the kind gives it */
    _valueOf(v) {
        if (this.kind === 'boolean' && typeof v === 'number' && !isNaN(v))
            return (v !== 0);
        return v;
    }
    _hubId() {
        const id = this._server_id;
        // a temporary id (the batch creating the node not answered yet) is not known outside its request
        return id !== undefined && id % 4 === 0 ? id : undefined;
    }
    /** waits for the node to exist on the hub (it is created with the next batch if it was never sent) */
    async _ready(fs) {
        if (this._server_id === undefined)
            this._signal_change();
        const startedAt = Date.now();
        for (;;) {
            const id = this._hubId();
            if (id !== undefined)
                return id;
            if (Date.now() - startedAt > FileSystem_1.FileSystem._callback_wait_timeout) {
                throw new Error('the time series was not created on the hub');
            }
            await new Promise((r) => setTimeout(r, 50));
        }
    }
    async _flush() {
        this._flushTimer = null;
        const waiters = this._flushWaiters;
        this._flushWaiters = [];
        try {
            const fs = hubOf();
            const id = await this._ready(fs);
            if (this.kind !== 'number' && !fs._hub_has('timeseries-types')) {
                // this hub will not take them: said, and add() answers as before (the values are kept for a hub that does)
                console.error('[hub] values of a time series not sent:', new Error('the hub has no booleans or texts in its time series (feature timeseries-types)'));
            }
            else {
                if (TimeSeries.batch_adds && fs._hub_has(TimeSeriesLong_1.TIMESERIES_LONG_FEATURE)) {
                    // opt-in: with the values of the other series waiting, in one command B
                    if (this._pending.length > 0)
                        queueBatch(fs, { index: 0, id, text: this.kind === 'text', pairs: this._pending.splice(0), series: this });
                }
                else {
                    const letter = this.kind === 'text' ? 'W' : 'V';
                    while (this._pending.length > 0) {
                        const part = this._pending.splice(0, 2 * ADD_BATCH);
                        const words = [];
                        for (let i = 0; i + 1 < part.length; i += 2)
                            words.push(`${part[i]}:${part[i + 1]}`);
                        fs.send(`${letter} ${id} ${words.join(',')} `);
                    }
                }
                this._flushFailures = 0;
            }
        }
        catch (error) {
            // not queued (no connection yet, the series not created on the hub in time): the values are kept and tried
            // again, add() resolves once they are queued. It resolved here, with the values left until a next add()
            const delay = Math.min(ADD_RETRY_MAX, ADD_RETRY * 2 ** Math.min(this._flushFailures++, 10));
            console.error(`[hub] values of a time series not sent, tried again in ${delay / 1000} s:`, error);
            this._flushWaiters = waiters.concat(this._flushWaiters);
            if (this._flushTimer === null)
                this._flushTimer = setTimeout(() => this._flush(), delay);
            return;
        }
        for (const w of waiters)
            w();
    }
    async _ask(letter, args, types = false) {
        if (this._pending.length > 0 || this._flushTimer !== null)
            await this._flushNow();
        const fs = hubOf();
        if (!fs._hub_has('timeseries'))
            throw new Error('the hub has no time series (SpinalHub 4.5.0 with timeseries)');
        if ((types || this.kind !== 'number') && !fs._hub_has('timeseries-types')) {
            throw new Error('the hub has no booleans, texts or durations in its time series (feature timeseries-types)');
        }
        const id = await this._ready(fs);
        return new Promise((resolve, reject) => {
            const cb = FileSystem_1.FileSystem._nb_callbacks++;
            FileSystem_1.FileSystem._series_callbacks.set(cb, (values, more, error) => {
                if (error)
                    reject(new TimeSeriesLong_1.TimeSeriesError('refused', 'the hub refused the time series command'));
                else
                    resolve({ values, more });
            });
            fs.send(`${letter} ${cb} ${id} ${args} `, true);
        });
    }
    /** one try to queue the values waiting, now (it may fail: they are then tried again later, see _flush) */
    _flushNow() {
        if (this._flushTimer !== null) {
            clearTimeout(this._flushTimer);
            this._flushTimer = null;
            return this._flush();
        }
        return Promise.resolve();
    }
    /** a series is equal to itself only (Model.equals: no attribute, every series was equal to every other) */
    equals(m) {
        return this === m;
    }
}
exports.TimeSeries = TimeSeries;
TimeSeries._constructorName = 'TimeSeries';
/**
 * `range` says when its range reaches days the hub keeps reduced (`reduced` of the page), by asking the hub the
 * widest bucket there in the same request (a hub with the long retention only; the others reduce nothing). False:
 * not asked, the page as before.
 */
TimeSeries.say_reduced = true;
/**
 * Opt-in: the values added one series at a time (add, insert) leave as one command B for all the series that have
 * some waiting, on a hub naming "timeseries-batch" (SpinalHub stage 2); elsewhere one command V a series as before.
 * add() resolves as before, once the values are queued; what the hub refuses goes to on_add_refused. Off by default:
 * V is what every hub takes, and B gains little when the values of a moment go in one request anyway.
 */
TimeSeries.batch_adds = false;
/** values refused by the hub when batch_adds sent them (null: told on the console, once a minute at most) */
TimeSeries.on_add_refused = null;
/** ms the calls of the long retention wait for the hub (an answer to B, an HTTP read, the hub's version) */
TimeSeries.timeout = 60000;
/** the parts in commands of at most BATCH_VALUES values and BATCH_SERIES series (a long series over several) */
function chunksOf(parts) {
    const out = [];
    let chunk = [];
    let values = 0;
    for (const part of parts) {
        for (let at = 0; at < part.pairs.length;) {
            if (values >= BATCH_VALUES || chunk.length >= BATCH_SERIES) {
                out.push(chunk);
                chunk = [];
                values = 0;
            }
            const take = Math.min(part.pairs.length - at, 2 * (BATCH_VALUES - values));
            chunk.push({ ...part, pairs: part.pairs.slice(at, at + take) });
            values += take / 2;
            at += take;
        }
    }
    if (chunk.length > 0)
        out.push(chunk);
    return out;
}
/** the text of a command B */
function batchText(cb, chunk) {
    const items = chunk.map((part) => {
        const words = [];
        for (let i = 0; i + 1 < part.pairs.length; i += 2)
            words.push(`${part.pairs[i]}:${part.pairs[i + 1]}`);
        return `${part.id}=${words.join(',')}`;
    });
    return `B ${cb} ${items.join(';')} `;
}
/** sends a command B, resolves with its answer: id, taken, refused, code per part */
function sendBatch(fs, chunk, timeout) {
    const cb = FileSystem_1.FileSystem._nb_callbacks++;
    HubCommands_1.batchTextSeries.set(cb, new Set(chunk.filter((p) => p.text).map((p) => p.id)));
    return new Promise((resolve, reject) => {
        const timer = timeout > 0 && Number.isFinite(timeout)
            ? setTimeout(() => {
                FileSystem_1.FileSystem._series_callbacks.delete(cb);
                HubCommands_1.batchTextSeries.delete(cb);
                reject(new TimeSeriesLong_1.TimeSeriesError('timeout', `TimeSeries.addMany: no answer of the hub in ${timeout} ms (the values may have been taken)`));
            }, timeout)
            : null;
        FileSystem_1.FileSystem._series_callbacks.set(cb, (values, more, error) => {
            if (timer !== null)
                clearTimeout(timer);
            HubCommands_1.batchTextSeries.delete(cb);
            if (error)
                reject(new TimeSeriesLong_1.TimeSeriesError('malformed', 'TimeSeries.addMany: the hub refused the command (malformed)'));
            else
                resolve(values.map(Number));
        });
        fs.send(batchText(cb, chunk), true);
    });
}
function resultOf(r, ids) {
    const out = { ...r, reason: (0, TimeSeriesLong_1.addReasonOf)(r.code) };
    const error = (0, TimeSeriesLong_1.addErrorOf)(r.code, ids.get(r.series));
    if (error)
        out.error = error;
    return out;
}
// the values of add / insert waiting to go as one command B (TimeSeries.batch_adds)
let batchQueue = [];
let batchTimer = null;
let refusedSaidAt = 0;
let refusedNotSaid = 0;
function queueBatch(fs, part) {
    batchQueue.push(part);
    if (batchTimer === null)
        batchTimer = setTimeout(() => flushBatchQueue(fs), 0);
}
function flushBatchQueue(fs) {
    batchTimer = null;
    const parts = batchQueue;
    batchQueue = [];
    for (const chunk of chunksOf(parts)) {
        sendBatch(fs, chunk, 0).then((answer) => chunk.forEach((part, k) => {
            const code = Number(answer[4 * k + 3]);
            if (code === 0)
                return;
            const result = {
                series: part.series,
                taken: Number(answer[4 * k + 1]) || 0,
                refused: Number(answer[4 * k + 2]) || 0,
                code,
                reason: (0, TimeSeriesLong_1.addReasonOf)(code),
                error: (0, TimeSeriesLong_1.addErrorOf)(code, part.id),
            };
            tellRefused(result);
        }), (error) => console.error('[hub] values of time series sent with B:', error));
    }
}
function tellRefused(result) {
    if (TimeSeries.on_add_refused) {
        try {
            TimeSeries.on_add_refused(result);
        }
        catch (error) {
            console.error('[hub] TimeSeries.on_add_refused threw:', error);
        }
        return;
    }
    const now = Date.now();
    if (now - refusedSaidAt < 60000) {
        refusedNotSaid++;
        return;
    }
    refusedSaidAt = now;
    const more = refusedNotSaid > 0 ? ` (and ${refusedNotSaid} refusals since the last one said)` : '';
    refusedNotSaid = 0;
    console.error(`[hub] ${result.refused} values of a time series refused${more}:`, result.error && result.error.message);
}
/** throws a TimeSeriesNotSupportedError when the hub does not name the long retention (waits for its version first) */
async function needLong(fs, what) {
    const startedAt = Date.now();
    while (fs._hub_version === null && Date.now() - startedAt < TimeSeries.timeout) {
        if (fs._hub && fs._hub.isClosed())
            break;
        await new Promise((r) => setTimeout(r, 50));
    }
    if (!fs._hub_has(TimeSeriesLong_1.TIMESERIES_LONG_FEATURE)) {
        throw new TimeSeriesLong_1.TimeSeriesNotSupportedError(what, fs._hub_version ? fs._hub_version.join('.') : 'unknown');
    }
}
/** GET /ts/<id>?<params> of the hub with the session of the connection, its JSON */
async function hubGet(fs, id, params) {
    const opened = fs._hub.whenSessionOpen();
    let timer = null;
    const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new TimeSeriesLong_1.TimeSeriesError('timeout', 'no session of the hub in time')), TimeSeries.timeout);
    });
    try {
        await Promise.race([opened, late]);
    }
    finally {
        if (timer !== null)
            clearTimeout(timer);
    }
    const session = fs._session_num;
    const { query, headers } = fs._session_transport(session, params, 'put');
    const base = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, '');
    const at = base.lastIndexOf('/sceen/_');
    const url = `${at >= 0 ? base.slice(0, at) : base.replace(/\/[^/]*\/?[^/]*$/, '')}/ts/${id}${query}`;
    let response;
    try {
        response = await fs._axiosInst.get(url, {
            headers,
            timeout: TimeSeries.timeout,
            responseType: 'text',
            transformResponse: (x) => x,
            validateStatus: () => true,
        });
    }
    catch (error) {
        throw new TimeSeriesLong_1.TimeSeriesError('failed', `GET /ts/${id} of the hub failed: ${error && error.message}`);
    }
    if (response.status === 401) {
        fs._hub.rejectedByHub(session, new Error('401 on GET /ts'));
        throw new TimeSeriesLong_1.TimeSeriesError('refused', `GET /ts/${id}: the hub refused the session (401)`);
    }
    if (response.status !== 200) {
        throw new TimeSeriesLong_1.TimeSeriesError('refused', `GET /ts/${id}: the hub answered ${response.status}`);
    }
    try {
        return JSON.parse(String(response.data));
    }
    catch (error) {
        throw new TimeSeriesLong_1.TimeSeriesError('failed', `GET /ts/${id}: not JSON`);
    }
}
// /etc/Status of each connection, loaded once (hubCounters)
const statusOfFs = new WeakMap();
function statusOf(fs) {
    let status = statusOfFs.get(fs);
    if (status === undefined) {
        status = (async () => {
            const etc = await fs.load('/etc');
            let file = null;
            for (let i = 0; etc && i < etc.length; i++) {
                const item = etc[i];
                if (item && item.name && typeof item.name.get === 'function' && item.name.get() === 'Status')
                    file = item;
            }
            if (file === null)
                throw new TimeSeriesLong_1.TimeSeriesError('refused', 'TimeSeries.hubCounters: no /etc/Status (a session that may not read it?)');
            return file.load();
        })();
        statusOfFs.set(fs, status);
        status.catch(() => statusOfFs.delete(fs));
    }
    return status;
}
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
        throw new RangeError(`decimals of a time series: an integer from 0 to 9, or -1 (not rounded), not ${decimals}`);
    }
    return decimals;
}
function hubOf() {
    const fs = FileSystem_1.FileSystem.get_inst();
    if (!fs)
        throw new Error('no connection to a hub');
    return fs;
}
//# sourceMappingURL=TimeSeries.js.map