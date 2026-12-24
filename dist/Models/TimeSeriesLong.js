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
exports.TimeSeriesNotSupportedError = exports.TimeSeriesError = exports.TIMESERIES_LONG_FEATURE = void 0;
exports.addReasonOf = addReasonOf;
exports.addErrorOf = addErrorOf;
exports.rowsOf = rowsOf;
exports.spansOf = spansOf;
exports.inSpans = inSpans;
exports.gapsOf = gapsOf;
exports.widthMs = widthMs;
exports.checkRule = checkRule;
exports.ruleText = ruleText;
exports.parseRuleText = parseRuleText;
exports.sameRule = sameRule;
exports.infoOf = infoOf;
exports.ruleStateOf = ruleStateOf;
/*
 * The long retention of the time series, stage 2 of SpinalHub (alpha, docs/feature-timeseries.md "Long retention,
 * stage 2"): the types of what the hub answers about the reduced past, the rule of a series, the adds to many series
 * (B) and the counters, and the pure functions reading them. The calls are on the TimeSeries model.
 */
/** the feature the hub names in PowerBy with everything of stage 2 (B, the rows, the rule, the letter r, the counters) */
exports.TIMESERIES_LONG_FEATURE = 'timeseries-batch';
const REASONS = [
    'taken',
    'unknown-series',
    'malformed',
    'wrong-kind',
    'over-rate',
    'over-disk-budget',
    'reduced-day',
];
function addReasonOf(code) {
    return Number.isInteger(code) && code >= 0 && code < REASONS.length ? REASONS[code] : 'refused';
}
const REASON_TEXT = {
    taken: 'taken',
    'unknown-series': 'not a time series of the hub, or no right to write it',
    malformed: 'malformed values',
    'wrong-kind': 'values of another kind than the series (texts into numbers, numbers into texts)',
    'over-rate': 'over the values a second the hub takes for one series (--timeseries-max-values-per-s)',
    'over-disk-budget': 'the store of the hub is over its disk budget (--timeseries-disk-budget-mb)',
    'reduced-day': 'values dated in days the hub already reduced to buckets (not taken; the others are)',
    refused: 'refused by the hub',
};
class TimeSeriesError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'TimeSeriesError';
    }
}
exports.TimeSeriesError = TimeSeriesError;
/**
 * A call of the long retention (stage 2) on a hub that does not name "timeseries-batch" in PowerBy (SpinalHub 4.8.0
 * alpha before it, 4.7.x, beta 4.5.x, stable 4.2.x): decided from what the hub announces, nothing is sent.
 */
class TimeSeriesNotSupportedError extends TimeSeriesError {
    constructor(call, hubVersion, feature = exports.TIMESERIES_LONG_FEATURE) {
        super('unsupported', `${call}: the hub (SpinalHub ${hubVersion}) has no long retention of its time series: it needs a hub naming "${feature}" in PowerBy (SpinalHub alpha, long retention stage 2)`);
        this.call = call;
        this.hubVersion = hubVersion;
        this.feature = feature;
        this.name = 'TimeSeriesNotSupportedError';
    }
}
exports.TimeSeriesNotSupportedError = TimeSeriesNotSupportedError;
/** the error of values refused (addMany), undefined when taken */
function addErrorOf(code, seriesId) {
    const reason = addReasonOf(code);
    if (reason === 'taken')
        return undefined;
    const which = seriesId === undefined ? '' : ` (series ${seriesId})`;
    return new TimeSeriesError(reason, `values of a time series refused${which}: ${REASON_TEXT[reason]} (code ${code})`);
}
/** the rows of an answer of Q flag 16: 8 numbers a row */
function rowsOf(flat) {
    const rows = [];
    for (let i = 0; i + 7 < flat.length; i += 8) {
        const n = flat.slice(i, i + 8).map(Number);
        rows.push({ start: n[0], width: n[1], count: n[2], min: n[3], max: n[4], first: n[5], last: n[6], mean: n[7] });
    }
    return rows;
}
/** the reduced parts of GET /ts (`reduced`: [[from, to, width], ...]) */
function spansOf(reduced) {
    const out = [];
    if (!Array.isArray(reduced))
        return out;
    for (const r of reduced) {
        if (!Array.isArray(r) || r.length < 3)
            continue;
        const [from, to, width] = r.map((x) => (x === null ? NaN : Number(x)));
        const form = width > 0 ? 'buckets' : width === -1 ? 'changes' : 'unknown';
        out.push({ from, to, width, form });
    }
    return out.sort((a, b) => a.from - b.from);
}
/** whether a date is in one of the spans (their first and last dates included) */
function inSpans(date, spans) {
    for (const s of spans)
        if (date >= s.from && date <= s.to)
            return true;
    return false;
}
/**
 * The parts of [start, end] outside the spans, as [from, to] (their edges included: the values on an edge belong to
 * the span, the caller leaves them out with inSpans)
 */
function gapsOf(start, end, spans) {
    const out = [];
    let from = start;
    for (const s of [...spans].sort((a, b) => a.from - b.from)) {
        if (s.to < from || s.from > end)
            continue;
        if (s.from > from)
            out.push([from, Math.min(s.from, end)]);
        from = Math.max(from, s.to);
    }
    if (from <= end)
        out.push([from, end]);
    return out;
}
const DAY = 86400000;
/** a width of a rule or of rows in ms: a number of ms, or '900s', '15m', '1h', '500ms'; it divides a day */
function widthMs(width, what = 'width') {
    let ms;
    if (typeof width === 'number')
        ms = width;
    else {
        const m = /^(\d{1,9})(ms|s|m|h)?$/.exec(width.trim());
        if (m === null)
            throw new RangeError(`${what} of a time series: a number of ms or '900s', '15m', '1h', not '${width}'`);
        ms = Number(m[1]) * (m[2] === 's' ? 1000 : m[2] === 'm' ? 60000 : m[2] === 'h' ? 3600000 : 1);
    }
    if (!Number.isInteger(ms) || ms < 1 || ms > DAY || DAY % ms !== 0) {
        throw new RangeError(`${what} of a time series: ms that divide a day (1 s, 15 min, 1 h...), not ${width}`);
    }
    return ms;
}
function days(v, what) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 36600) {
        throw new RangeError(`${what} of a time series: days from 0 to 36600, not ${v}`);
    }
    return v;
}
/**
 * The rule checked as the hub checks it (but its own limits, --timeseries-min-bucket-ms and
 * --timeseries-max-full-days: the hub refuses past them), widths in ms. Throws a RangeError.
 */
function checkRule(rule) {
    if (rule === null || typeof rule !== 'object')
        throw new RangeError('the rule of a time series: an object');
    const out = {};
    if (rule.fullDays !== undefined)
        out.fullDays = days(rule.fullDays, 'fullDays');
    if (rule.width1 !== undefined)
        out.width1 = widthMs(rule.width1, 'width1');
    if (rule.until1Days !== undefined)
        out.until1Days = days(rule.until1Days, 'until1Days');
    if (rule.width2 !== undefined)
        out.width2 = rule.width2 === 0 || rule.width2 === '0' ? 0 : widthMs(rule.width2, 'width2');
    if (rule.sealHours !== undefined) {
        if (typeof rule.sealHours !== 'number' || !(rule.sealHours >= 0 && rule.sealHours <= 8784)) {
            throw new RangeError(`sealHours of a time series: hours from 0 to 8784, not ${rule.sealHours}`);
        }
        out.sealHours = rule.sealHours;
    }
    if (rule.neverReduced !== undefined)
        out.neverReduced = !!rule.neverReduced;
    if (out.width2 && out.width1 && (Number(out.width2) % Number(out.width1) !== 0 || out.width2 === out.width1)) {
        throw new RangeError('width2 of a time series: a multiple of width1, wider');
    }
    if (out.fullDays !== undefined && out.until1Days !== undefined && out.until1Days < out.fullDays) {
        throw new RangeError('until1Days of a time series: at least fullDays');
    }
    return out;
}
/** the text of a rule (checked) as the hub writes it: "full;width1;until1;width2;seal" ('' when nothing is set) */
function ruleText(rule) {
    const n = (v) => (v === undefined ? '' : String(v));
    const parts = [n(rule.fullDays), n(rule.width1), n(rule.until1Days), n(rule.width2), n(rule.sealHours)];
    return parts.every((p) => p === '') ? '' : parts.join(';');
}
/** a rule from its text ("7;3600000;;0;", what GET /ts?info=1 gives), null for '' */
function parseRuleText(text) {
    if (typeof text !== 'string' || text === '')
        return null;
    const f = text.split(';');
    const rule = {};
    const num = (i) => (f[i] === undefined || f[i] === '' ? undefined : Number(f[i]));
    if (num(0) !== undefined)
        rule.fullDays = num(0);
    if (num(1) !== undefined)
        rule.width1 = num(1);
    if (num(2) !== undefined)
        rule.until1Days = num(2);
    if (num(3) !== undefined)
        rule.width2 = num(3);
    if (num(4) !== undefined)
        rule.sealHours = num(4);
    return rule;
}
/** the same rule (widths in ms; neverReduced not compared) */
function sameRule(a, b) {
    return ruleText(a || {}) === ruleText(b || {});
}
function num(v) {
    return v === null || v === undefined ? NaN : Number(v);
}
function levelsOf(f) {
    const out = {
        reduced: !!(f && f.reduced),
        fullDays: num(f && f.fullDays),
        width1: f && f.width1 === 'changes' ? 'changes' : num(f && f.width1),
        sealHours: num(f && f.sealHours),
    };
    if (f && f.until1Days !== undefined)
        out.until1Days = num(f.until1Days);
    if (f && f.width2 !== undefined)
        out.width2 = num(f.width2);
    return out;
}
/** the answer of GET /ts/<id>?info=1, typed */
function infoOf(json) {
    const kind = json.kind === 's' ? 'text' : json.kind === 'b' ? 'boolean' : 'number';
    const segments = Array.isArray(json.segments)
        ? json.segments.map((s) => {
            const one = {
                width: s.width === 'changes' ? 'changes' : num(s.width),
                segments: num(s.segments),
                values: num(s.values),
            };
            if (s.approximateDays && typeof s.approximateDays === 'object') {
                one.approximateDays = { segments: num(s.approximateDays.segments), values: num(s.approximateDays.values) };
            }
            return one;
        })
        : [];
    return {
        kind,
        maxDay: num(json.maxDay),
        keptDays: num(json.keptDays),
        neverReduced: !!json.keepFull,
        ruleText: typeof json.rule === 'string' ? json.rule : '',
        followed: levelsOf(json.followed),
        count: num(json.count),
        inMemory: num(json.inMemory),
        memoryBytes: num(json.memoryBytes),
        added: num(json.added),
        refused: num(json.refused),
        valuesPerSecond: num(json.valuesPerSecond),
        lastRefusal: num(json.lastRefusal),
        segments,
    };
}
/** the rule state of an info */
function ruleStateOf(info) {
    return {
        rule: parseRuleText(info.ruleText),
        neverReduced: info.neverReduced,
        followed: info.followed,
        keptDays: info.keptDays,
    };
}
//# sourceMappingURL=TimeSeriesLong.js.map