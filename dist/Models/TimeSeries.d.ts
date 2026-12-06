import type { IFsData } from '../interfaces/IFsData';
import { Model } from './Model';
/** a date (ms since 1970) and its value */
export interface TimeSeriesValue {
    date: number;
    value: number;
}
/** a page of a range: the values, and whether the range has more after them */
export interface TimeSeriesPage {
    values: TimeSeriesValue[];
    more: boolean;
}
/** the figures the hub computes on a range (SpinalHub docs/feature-timeseries.md) */
export declare type TimeSeriesFigure = 'mean' | 'meanPositive' | 'integral' | 'max' | 'min' | 'sum' | 'count';
/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures, added with add / insert.
 */
export declare class TimeSeries extends Model {
    static _constructorName: string;
    /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
    maxDay: number;
    count: number;
    firstDate: number;
    lastDate: number;
    lastValue: number;
    private _pending;
    private _flushTimer;
    private _flushWaiters;
    constructor(maxDay?: number);
    /** the state as an object */
    get(): {
        maxDay: number;
        count: number;
        firstDate: number;
        lastDate: number;
        lastValue: number;
    };
    /** the last value, as 1.x getCurrent gave it ({NaN, NaN} when empty) */
    current(): TimeSeriesValue;
    /** changes the retention (the hub drops the days older than it) */
    setMaxDay(maxDay: number): void;
    /** adds a value at a date (ms, default now); a date the series has gets the new value */
    insert(value: number, date?: number | string | Date): Promise<void>;
    /** adds values; resolves once they are queued for the hub (sent with the next request) */
    add(values: TimeSeriesValue[]): Promise<void>;
    /** a page of the values from start to end included (at most limit, the hub's maximum when 0) */
    range(start?: number | string | Date, end?: number | string | Date, options?: {
        lastBeforeStart?: boolean;
        limit?: number;
        startExcluded?: boolean;
    }): Promise<TimeSeriesPage>;
    /** every value from start to end included, page after page */
    rangeGen(start?: number | string | Date, end?: number | string | Date, lastBeforeStart?: boolean): AsyncIterableIterator<TimeSeriesValue>;
    /** the figures of the range, computed by the hub (the formulas of 1.x SpinalServiceTimeseries) */
    figures<F extends TimeSeriesFigure>(start: number | string | Date, end: number | string | Date, which: F[]): Promise<{
        [K in F]: number;
    }>;
    /** the UTC days with values (start of the day) and how many each has, from start to end */
    days(start?: number | string | Date, end?: number | string | Date): Promise<{
        day: number;
        count: number;
    }[]>;
    /** the state the hub sends: maxDay,count,firstDate,lastDate,lastValue */
    protected _set(value: any): boolean;
    /** what the program changes: the retention only */
    _get_fs_data(out: IFsData): void;
    protected _get_state(): string;
    _set_state(str: string): void;
    deep_copy(): TimeSeries;
    private _hubId;
    /** waits for the node to exist on the hub (it is created with the next batch if it was never sent) */
    private _ready;
    private _flush;
    private _ask;
    private _flushNow;
}
