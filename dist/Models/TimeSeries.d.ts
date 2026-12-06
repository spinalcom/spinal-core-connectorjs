import type { IFsData } from '../interfaces/IFsData';
import { Model } from './Model';
/** the values of a series: numbers, booleans or texts (set when it is created) */
export declare type TimeSeriesKind = 'number' | 'boolean' | 'text';
/** the value type of each kind */
export declare type TimeSeriesValueOf<K extends TimeSeriesKind> = K extends 'text' ? string : K extends 'boolean' ? boolean : number;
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
export declare type TimeSeriesFigure = 'mean' | 'meanPositive' | 'integral' | 'max' | 'min' | 'sum' | 'count';
/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures / durations, added with add / insert.
 *
 * The values are numbers, booleans or texts (`kind`, set at creation: `new TimeSeries(-1, 'text')`); booleans and
 * texts need a hub naming "timeseries-types".
 */
export declare class TimeSeries<V extends number | boolean | string = number> extends Model {
    static _constructorName: string;
    /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
    maxDay: number;
    kind: TimeSeriesKind;
    count: number;
    firstDate: number;
    lastDate: number;
    /** NaN when empty (a text series: '') */
    lastValue: V | number;
    private _pending;
    private _flushTimer;
    private _flushWaiters;
    constructor(maxDay?: number, kind?: TimeSeriesKind);
    /** the state as an object */
    get(): {
        maxDay: number;
        kind: TimeSeriesKind;
        count: number;
        firstDate: number;
        lastDate: number;
        lastValue: V | number;
    };
    /** the last value, as 1.x getCurrent gave it ({NaN, NaN} when empty) */
    current(): TimeSeriesValue<V | number>;
    /** changes the retention (the hub drops the days older than it) */
    setMaxDay(maxDay: number): void;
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
    /** the state the hub sends: maxDay,count,firstDate,lastDate,lastValue,kind (the last text URL-encoded) */
    protected _set(value: any): boolean;
    /** what the program changes: the retention, and the kind (kept by the hub once the series has values) */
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
    private _flushNow;
}
