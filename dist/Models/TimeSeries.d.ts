import type { IFsData } from '../interfaces/IFsData';
import { Model } from './Model';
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
