import type { IFsData } from '../interfaces/IFsData';
import { Model } from './Model';
import { TimeSeriesError, type TimeSeriesAddCode, type TimeSeriesAddReason, type TimeSeriesHubCounters, type TimeSeriesInfo, type TimeSeriesRead, type TimeSeriesReadOptions, type TimeSeriesReducedSpan, type TimeSeriesRow, type TimeSeriesRowsPage, type TimeSeriesRule, type TimeSeriesRuleState } from './TimeSeriesLong';
export * from './TimeSeriesLong';
/** the values of a series: numbers, booleans or texts (set when it is created) */
export type TimeSeriesKind = 'number' | 'boolean' | 'text';
/** the value type of each kind */
export type TimeSeriesValueOf<K extends TimeSeriesKind> = K extends 'text' ? string : K extends 'boolean' ? boolean : number;
/** a date (ms since 1970) and its value (a boolean series: NaN when unknown) */
export interface TimeSeriesValue<V = number> {
    date: number;
    value: V;
}
/** a page of a range: the values, and whether the range has more after them */
export interface TimeSeriesPage<V = number> {
    values: TimeSeriesValue<V>[];
    more: boolean;
    /**
     * Set only when the range reaches days the hub keeps reduced (a hub with the long retention, stage 2): the widest
     * bucket there (ms), -1 when they are kept as their changes (booleans, texts). The values of those days are then
     * one point per bucket (its last value, at the date of its last value), or the changes: `read` gives them as
     * buckets. Absent: every value of the range is at full resolution.
     */
    reduced?: number;
}
/** values to add to a series with the others (TimeSeries.addMany) */
export interface TimeSeriesBatchItem<V extends number | boolean | string = any> {
    series: TimeSeries<V>;
    values: TimeSeriesValue<V>[];
}
/** what the hub did with the values of an item of TimeSeries.addMany */
export interface TimeSeriesAddResult<V extends number | boolean | string = any> {
    series: TimeSeries<V>;
    /** values taken */
    taken: number;
    /** values refused */
    refused: number;
    /** the code of the hub (the first refusal when the values went in several commands): 0 taken */
    code: TimeSeriesAddCode;
    reason: TimeSeriesAddReason;
    /** the refusal as an error (code: the reason), undefined when taken */
    error?: TimeSeriesError;
}
/** how long a value held over a range (ms) */
export interface TimeSeriesDuration<V = number> {
    value: V;
    duration: number;
}
/** the figures the hub computes on a range (SpinalHub docs/feature-timeseries.md) */
export type TimeSeriesFigure = 'mean' | 'meanPositive' | 'integral' | 'max' | 'min' | 'sum' | 'count';
/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures / durations, added with add / insert.
 *
 * The values are numbers, booleans or texts (`kind`, set at creation: `new TimeSeries(-1, 'text')`); booleans and
 * texts need a hub naming "timeseries-types". A number series can be rounded by the hub (`setDecimals`, a hub naming
 * "timeseries-decimals").
 */
export declare class TimeSeries<V extends number | boolean | string = number> extends Model {
    static _constructorName: string;
    /**
     * `range` says when its range reaches days the hub keeps reduced (`reduced` of the page), by asking the hub the
     * widest bucket there in the same request (a hub with the long retention only; the others reduce nothing). False:
     * not asked, the page as before.
     */
    static say_reduced: boolean;
    /**
     * Opt-in: the values added one series at a time (add, insert) leave as one command B for all the series that have
     * some waiting, on a hub naming "timeseries-batch" (SpinalHub stage 2); elsewhere one command V a series as before.
     * add() resolves as before, once the values are queued; what the hub refuses goes to on_add_refused. Off by default:
     * V is what every hub takes, and B gains little when the values of a moment go in one request anyway.
     */
    static batch_adds: boolean;
    /** values refused by the hub when batch_adds sent them (null: told on the console, once a minute at most) */
    static on_add_refused: ((result: TimeSeriesAddResult) => void) | null;
    /** ms the calls of the long retention wait for the hub (an answer to B, an HTTP read, the hub's version) */
    static timeout: number;
    /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
    maxDay: number;
    kind: TimeSeriesKind;
    /** the decimals the hub rounds the numbers added to (0 to 9), -1: as they come */
    decimals: number;
    count: number;
    firstDate: number;
    lastDate: number;
    /** NaN when empty (a text series: '') */
    lastValue: V | number;
    private _pending;
    private _flushTimer;
    private _flushWaiters;
    private _flushFailures;
    constructor(maxDay?: number, kind?: TimeSeriesKind, decimals?: number);
    /** the state as an object */
    get(): {
        maxDay: number;
        kind: TimeSeriesKind;
        decimals: number;
        count: number;
        firstDate: number;
        lastDate: number;
        lastValue: V | number;
    };
    /** the last value, as 1.x getCurrent gave it ({NaN, NaN} when empty) */
    current(): TimeSeriesValue<V | number>;
    /** changes the retention (the hub drops the days older than it) */
    setMaxDay(maxDay: number): void;
    /**
     * the decimals the hub rounds the numbers added next to (0 to 9; -1: as they come); the values already there stay.
     * Sent to a hub naming "timeseries-decimals" only (`hasDecimals()`): elsewhere the hub keeps the numbers as they come
     */
    setDecimals(decimals: number): void;
    /** the hub of this connection rounds series (feature timeseries-decimals) */
    static hasDecimals(): boolean;
    /**
     * the hub of this connection has the long retention of its series, stage 2 (it names "timeseries-batch"): reduced
     * past, rows, the rule of a series, addMany, the counters. False while its version is not known yet
     */
    static hasLongRetention(): boolean;
    /** adds a value at a date (ms, default now); a date the series has gets the new value */
    insert(value: V, date?: number | string | Date): Promise<void>;
    /**
     * adds values; resolves once they are queued for the hub (sent with the next request). A text series takes texts
     * (anything else as its text), a boolean series true / false (a number: true but 0), a number series numbers
     */
    add(values: TimeSeriesValue<V>[]): Promise<void>;
    /** a page of the values from start to end included (at most limit, the hub's maximum when 0) */
    range(start?: number | string | Date, end?: number | string | Date, options?: {
        lastBeforeStart?: boolean;
        limit?: number;
        startExcluded?: boolean;
    }): Promise<TimeSeriesPage<V>>;
    /** a page of a range, as the hub answers it */
    private _page;
    /**
     * how long each value held from start to end (ms), sorted by value: the value before start counts from start, the
     * last one up to end, or now if it is earlier. For states (modes, alarms, booleans): how long each lasted
     */
    durations(start: number | string | Date, end?: number | string | Date): Promise<TimeSeriesDuration<V>[]>;
    /** every value from start to end included, page after page */
    rangeGen(start?: number | string | Date, end?: number | string | Date, lastBeforeStart?: boolean): AsyncIterableIterator<TimeSeriesValue<V>>;
    /** the figures of the range, computed by the hub (the formulas of 1.x SpinalServiceTimeseries); a text series: count */
    figures<F extends TimeSeriesFigure>(start: number | string | Date, end: number | string | Date, which: F[]): Promise<{
        [K in F]: number;
    }>;
    /** the UTC days with values (start of the day) and how many each has, from start to end */
    days(start?: number | string | Date, end?: number | string | Date): Promise<{
        day: number;
        count: number;
    }[]>;
    /**
     * The widest bucket the hub keeps over the range (ms): 0 every value is at full resolution, -1 the range reaches
     * days kept as their changes (booleans, texts). Letter r of G.
     */
    reducedWidth(start?: number | string | Date, end?: number | string | Date): Promise<number>;
    /** the parts of the range the hub keeps reduced, in date order (empty: none); read over HTTP (GET /ts/<id>) */
    reducedSpans(start?: number | string | Date, end?: number | string | Date): Promise<TimeSeriesReducedSpan[]>;
    /**
     * A page of rows: the buckets of `step` ms (default 15 minutes; it divides a day) from start to end, folded by the
     * hub over the values it keeps at full resolution, its buckets where it reduced: never narrower than what it keeps
     * (a step of 15 minutes over 1-hour buckets gives 1-hour rows). A row is in the range when its bucket meets it.
     * Numbers and booleans (1 / 0); a text series has none. At most `limit` rows (default and most: 25,000); the hub
     * may give fewer with `more` set (ask again from the end of the last row, as rowsGen does).
     */
    rows(start?: number | string | Date, end?: number | string | Date, options?: {
        step?: number | string;
        limit?: number;
    }): Promise<TimeSeriesRowsPage>;
    /** every row from start to end (see rows), page after page */
    rowsGen(start?: number | string | Date, end?: number | string | Date, options?: {
        step?: number | string;
    }): AsyncIterableIterator<TimeSeriesRow>;
    /**
     * The range at the resolution the hub keeps, said as such: the values where the hub has them at full resolution,
     * the buckets where it reduced them (numbers), the changes where it kept the changes (booleans, texts), and which
     * parts are reduced. resolution 'raw': the values at full resolution only; 'buckets': rows over the whole range
     * (step: their width, default 15 minutes). Every page is read (see TimeSeriesRead).
     */
    read(start?: number | string | Date, end?: number | string | Date, options?: TimeSeriesReadOptions): Promise<TimeSeriesRead<V>>;
    /** the rule of the series, what it follows and the days kept (read over HTTP, GET /ts/<id>?info=1) */
    getRule(): Promise<TimeSeriesRuleState>;
    /**
     * Gives the series its own rule (the fields left out: the hub's; see TimeSeriesRule), e.g. a fast series: `{
     * fullDays: 1, width1: '1m' }`; `neverReduced: true` keeps every value. Checked here (RangeError) and by the hub
     * against its own limits: resolves once the hub follows it, rejects with a TimeSeriesError 'rule-refused' when it
     * refused it (the series keeps the rule it had). The values of the series do not change.
     */
    setRule(rule: TimeSeriesRule): Promise<TimeSeriesRuleState>;
    /** the hub's rule again (and the series reduced as the others) */
    clearRule(): Promise<TimeSeriesRuleState>;
    /** the rule, the levels followed and the counters of the series (values added, refused, rate, segments by width) */
    info(): Promise<TimeSeriesInfo>;
    /**
     * Adds the values of many series in one command a series group (B), and says per item what the hub took: the
     * values refused (a value of the wrong kind, over the rate or disk caps of the hub, into a day it already reduced)
     * are in each result (`code`, `reason`, `error`), the others are taken. The values each series has waiting from
     * add / insert go first. At most 20,000 values and 5,000 series a command, the commands one after the other (each
     * waits for its answer). Rejects with a TimeSeriesNotSupportedError on a hub without it (nothing is sent), a
     * TimeSeriesError 'timeout' (its `results`: the commands answered so far) when the hub does not answer in time.
     */
    static addMany<V extends number | boolean | string = any>(items: TimeSeriesBatchItem<V>[], options?: {
        timeout?: number;
    }): Promise<TimeSeriesAddResult<V>[]>;
    /**
     * The counters of the time series of the hub (`timeseries` of the counters of /etc/Status, written by the hub once
     * a minute): values added and refused (by rate, disk, reduced days), values a second, the busiest series, the
     * reducer, the second copy, the budgets, the warnings. Null until the hub wrote them. /etc/Status is loaded once
     * (and followed) by the connection.
     */
    static hubCounters(): Promise<TimeSeriesHubCounters | null>;
    /** the values in the form of the commands: date, value (a text URL-encoded, a boolean 1 / 0 / NaN), date... */
    _encode(values: TimeSeriesValue<V>[]): (number | string)[];
    private _info;
    private _sendRule;
    /** every value from start to end included (a page with "more" and no value: the budget of the request, asked again) */
    private _allValues;
    /**
     * the state the hub sends: maxDay,count,firstDate,lastDate,lastValue,kind[,decimals] (the last text URL-encoded,
     * decimals when the series is rounded)
     */
    protected _set(value: any): boolean;
    /**
     * what the program changes: the retention, the kind (kept by the hub once the series has values), and the decimals
     * for a hub naming timeseries-decimals (another hub would refuse the whole change)
     */
    _get_fs_data(out: IFsData): void;
    protected _get_state(): string;
    _set_state(str: string): void;
    deep_copy(): TimeSeries<V>;
    /** a value of an answer, as the kind gives it */
    private _valueOf;
    private _hubId;
    /** waits for the node to exist on the hub (it is created with the next batch if it was never sent) */
    private _ready;
    private _flush;
    private _ask;
    /** one try to queue the values waiting, now (it may fail: they are then tried again later, see _flush) */
    private _flushNow;
    /** a series is equal to itself only (Model.equals: no attribute, every series was equal to every other) */
    equals(m: Model): boolean;
}
