/** the feature the hub names in PowerBy with everything of stage 2 (B, the rows, the rule, the letter r, the counters) */
export declare const TIMESERIES_LONG_FEATURE = "timeseries-batch";
/**
 * A bucket of the reduced past, or a bucket the hub folded from the values (`rows`, `read`): the values whose date is
 * in [start, start + width). `first` and `last` are the first and last values of the bucket, `mean` the plain mean of
 * its values (not weighted by time). A bucket holding only NaN values: count > 0, the other figures NaN.
 */
export interface TimeSeriesRow {
    /** ms, a multiple of width (UTC) */
    start: number;
    /** ms */
    width: number;
    /** values the bucket stands for */
    count: number;
    min: number;
    max: number;
    first: number;
    last: number;
    mean: number;
}
/** a page of rows, and whether the range has more after them */
export interface TimeSeriesRowsPage {
    rows: TimeSeriesRow[];
    more: boolean;
}
/** what a reduced part of a series holds: buckets (numbers), the changes (booleans, texts), or a form this connector does not know yet */
export type TimeSeriesReducedForm = 'buckets' | 'changes' | 'unknown';
/**
 * A part of a series the hub keeps reduced: from the date of its first value to the date of its last one. `width`
 * as the hub gives it: the width of its buckets (ms) for `buckets`, -1 for `changes`; another value (a later hub may
 * add a form) gives `unknown`, with the width the hub said.
 */
export interface TimeSeriesReducedSpan {
    from: number;
    to: number;
    width: number;
    form: TimeSeriesReducedForm;
}
/**
 * What `read` gives:
 * - `values`: the values the hub keeps at full resolution in the range, and (resolution 'auto') the points of the
 *   parts kept as their changes (booleans, texts: each change with its exact date and value, a value repeated is not
 *   there) or in a form not known yet; never a point standing for a bucket
 * - `rows`: the buckets of the reduced parts ('auto'), of the whole range ('buckets'), none ('raw')
 * - `reduced`: the reduced parts the range reaches (empty: every value of the range is at full resolution)
 */
export interface TimeSeriesRead<V = number> {
    values: {
        date: number;
        value: V;
    }[];
    rows: TimeSeriesRow[];
    reduced: TimeSeriesReducedSpan[];
}
/**
 * 'auto': the values where the hub has them, the buckets where it reduced; 'raw': only the values it has at full
 * resolution (the reduced parts are left out, `reduced` says which); 'buckets': rows over the whole range
 */
export type TimeSeriesResolution = 'auto' | 'raw' | 'buckets';
export interface TimeSeriesReadOptions {
    /** default 'auto' */
    resolution?: TimeSeriesResolution;
    /**
     * the width of the rows wanted (ms, it must divide a day): never narrower than the store has. 'auto': default the
     * width of each reduced part; 'buckets': default 15 minutes. '15m', '1h', '900s' are taken too
     */
    step?: number | string;
}
/**
 * The rule of a series (each field left out: the hub's): `fullDays` days kept at full resolution, then buckets of
 * `width1` until `until1Days` days, then buckets of `width2` (0: no second level), the days sealed `sealHours` after
 * they end. A width in ms or as the hub writes it: '900s', '15m', '1h', '500ms'; it divides a day. `neverReduced`:
 * the series keeps every value (the reducer leaves it).
 */
export interface TimeSeriesRule {
    fullDays?: number;
    width1?: number | string;
    until1Days?: number;
    width2?: number | string;
    sealHours?: number;
    neverReduced?: boolean;
}
/** what the series follows: its rule over the hub's (GET /ts/<id>?info=1, "followed") */
export interface TimeSeriesLevels {
    reduced: boolean;
    fullDays: number;
    /** ms; 'changes' for booleans and texts */
    width1: number | 'changes';
    until1Days?: number;
    width2?: number;
    sealHours: number;
}
/** the rule of a series and what it follows */
export interface TimeSeriesRuleState {
    /** its own rule, widths in ms (fields left out: the hub's); null: none, the hub's rule */
    rule: TimeSeriesRule | null;
    neverReduced: boolean;
    followed: TimeSeriesLevels;
    /** the days kept (the retention of the series, with the hub's least retention): -1 all */
    keptDays: number;
}
/** the segments of a series out of memory, by what they hold */
export interface TimeSeriesInfoSegments {
    /** 0 full resolution, the width of the buckets (ms), or 'changes' */
    width: number | 'changes';
    segments: number;
    values: number;
    /**
     * segments of changes written before the hub kept the count of each change (a day inside one counts its changes,
     * not its values): only given by a hub that keeps the counts, when the series has such segments
     */
    approximateDays?: {
        segments: number;
        values: number;
    };
}
/** a refusal of values added to a series, as the hub codes it (B, the counters): see TimeSeriesAddReason */
export type TimeSeriesAddCode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | number;
/** the rule, the levels followed and the counters of a series (GET /ts/<id>?info=1 of the hub) */
export interface TimeSeriesInfo {
    kind: 'number' | 'boolean' | 'text';
    maxDay: number;
    keptDays: number;
    neverReduced: boolean;
    /** the rule as the hub writes it ("full;width1;until1;width2;seal", '' none) */
    ruleText: string;
    followed: TimeSeriesLevels;
    count: number;
    inMemory: number;
    memoryBytes: number;
    /** values added since the hub started */
    added: number;
    /** values refused since the hub started */
    refused: number;
    /** over the last whole minute */
    valuesPerSecond: number;
    /** the code of the last refusal (0: none) */
    lastRefusal: TimeSeriesAddCode;
    segments: TimeSeriesInfoSegments[];
}
/**
 * The counters of the time series of the hub (`timeseries` in the counters of /etc/Status, written by the hub once a
 * minute), the names as the hub gives them. Fields of the hub not listed here are kept as they come.
 */
export interface TimeSeriesHubCounters {
    series: number;
    format: number;
    retention_days: number;
    seal_delay_hours: number;
    packs?: number;
    segments?: number;
    index_bytes?: number;
    damaged_packs?: number;
    newer_packs?: number;
    missing_segments: number;
    reduced_not_read: number;
    reduce?: {
        on: boolean;
        full_days: number;
        width1_ms: number;
        until1_days: number;
        width2_ms: number;
        passes: number;
        running: boolean;
        segments_made: number;
        values_reduced: number;
        bytes_written: number;
        failed: number;
        planned_again: number;
        last_pass_ms: number;
        cpu_s: number;
    };
    disk_bytes?: number;
    copy?: {
        dir: boolean;
        active: boolean;
        copied: number;
        repaired: number;
        failed: number;
        read_from_copy: number;
    };
    adds?: {
        added: number;
        refused: number;
        refused_rate: number;
        refused_disk: number;
        refused_reduced: number;
        values_per_s: number;
        memory_values: number;
        memory_bytes: number;
        /** [series id, values a second] of the series adding the most */
        top: [number, number][];
    };
    budgets?: {
        disk_mb: number;
        memory_mb: number;
        disk_full: boolean;
        seal_early: boolean;
    };
    /** the warnings of the hub about its series (a series over --timeseries-warn-values-per-s, the store near its budget...) */
    warnings?: string[];
    [other: string]: unknown;
}
/**
 * Why values were refused: 'taken' (code 0), 'unknown-series' (1: not a series, or no right to write it),
 * 'malformed' (2), 'wrong-kind' (3: a value of another kind), 'over-rate' (4: over --timeseries-max-values-per-s),
 * 'over-disk-budget' (5: the store over --timeseries-disk-budget-mb), 'reduced-day' (6: some values into days the hub
 * already reduced: those are not taken, the others are), 'refused' (a code this connector does not know)
 */
export type TimeSeriesAddReason = 'taken' | 'unknown-series' | 'malformed' | 'wrong-kind' | 'over-rate' | 'over-disk-budget' | 'reduced-day' | 'refused';
export declare function addReasonOf(code: number): TimeSeriesAddReason;
/**
 * Why a call about time series failed:
 * - 'unsupported': the hub does not have it (`TimeSeriesNotSupportedError`)
 * - the reasons of TimeSeriesAddReason but 'taken', for values refused (addMany)
 * - 'rule-refused': the hub refused the rule (past its limits: --timeseries-min-bucket-ms, --timeseries-max-full-days)
 * - 'refused': the hub refused the command (a wrong id, a text series asked for rows...), or the session (HTTP 401)
 * - 'timeout': no answer in time; 'failed': anything else (no connection, the series never created on the hub...)
 */
export type TimeSeriesErrorCode = Exclude<TimeSeriesAddReason, 'taken'> | 'unsupported' | 'rule-refused' | 'timeout' | 'failed';
export declare class TimeSeriesError extends Error {
    code: TimeSeriesErrorCode;
    constructor(code: TimeSeriesErrorCode, message: string);
}
/**
 * A call of the long retention (stage 2) on a hub that does not name "timeseries-batch" in PowerBy (SpinalHub 4.8.0
 * alpha before it, 4.7.x, beta 4.5.x, stable 4.2.x): decided from what the hub announces, nothing is sent.
 */
export declare class TimeSeriesNotSupportedError extends TimeSeriesError {
    call: string;
    hubVersion: string;
    feature: string;
    constructor(call: string, hubVersion: string, feature?: string);
}
/** the error of values refused (addMany), undefined when taken */
export declare function addErrorOf(code: number, seriesId?: number): TimeSeriesError | undefined;
/** the rows of an answer of Q flag 16: 8 numbers a row */
export declare function rowsOf(flat: any[]): TimeSeriesRow[];
/** the reduced parts of GET /ts (`reduced`: [[from, to, width], ...]) */
export declare function spansOf(reduced: unknown): TimeSeriesReducedSpan[];
/** whether a date is in one of the spans (their first and last dates included) */
export declare function inSpans(date: number, spans: TimeSeriesReducedSpan[]): boolean;
/**
 * The parts of [start, end] outside the spans, as [from, to] (their edges included: the values on an edge belong to
 * the span, the caller leaves them out with inSpans)
 */
export declare function gapsOf(start: number, end: number, spans: TimeSeriesReducedSpan[]): [number, number][];
/** a width of a rule or of rows in ms: a number of ms, or '900s', '15m', '1h', '500ms'; it divides a day */
export declare function widthMs(width: number | string, what?: string): number;
/**
 * The rule checked as the hub checks it (but its own limits, --timeseries-min-bucket-ms and
 * --timeseries-max-full-days: the hub refuses past them), widths in ms. Throws a RangeError.
 */
export declare function checkRule(rule: TimeSeriesRule): TimeSeriesRule;
/** the text of a rule (checked) as the hub writes it: "full;width1;until1;width2;seal" ('' when nothing is set) */
export declare function ruleText(rule: TimeSeriesRule): string;
/** a rule from its text ("7;3600000;;0;", what GET /ts?info=1 gives), null for '' */
export declare function parseRuleText(text: string): TimeSeriesRule | null;
/** the same rule (widths in ms; neverReduced not compared) */
export declare function sameRule(a: TimeSeriesRule | null, b: TimeSeriesRule | null): boolean;
/** the answer of GET /ts/<id>?info=1, typed */
export declare function infoOf(json: any): TimeSeriesInfo;
/** the rule state of an info */
export declare function ruleStateOf(info: TimeSeriesInfo): TimeSeriesRuleState;
