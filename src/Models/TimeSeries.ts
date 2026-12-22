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

import { FileSystem } from '../FileSystem/FileSystem';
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

const KIND_LETTER: { [k in TimeSeriesKind]: string } = { number: 'n', boolean: 'b', text: 's' };
const LETTER_KIND: { [l: string]: TimeSeriesKind } = { n: 'number', b: 'boolean', s: 'text' };

/** the figures the hub computes on a range (SpinalHub docs/feature-timeseries.md) */
export type TimeSeriesFigure = 'mean' | 'meanPositive' | 'integral' | 'max' | 'min' | 'sum' | 'count';
const LETTER: { [f in TimeSeriesFigure]: string } = {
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
export class TimeSeries<V extends number | boolean | string = number> extends Model {
  public static _constructorName: string = 'TimeSeries';

  /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 1.x) */
  public maxDay: number = -1;
  public kind: TimeSeriesKind = 'number';
  /** the decimals the hub rounds the numbers added to (0 to 9), -1: as they come */
  public decimals: number = -1;
  public count: number = 0;
  public firstDate: number = NaN;
  public lastDate: number = NaN;
  /** NaN when empty (a text series: '') */
  public lastValue: V | number = NaN;

  private _pending: (number | string)[] = [];
  private _flushTimer: ReturnType<typeof setTimeout> | null = null;
  private _flushWaiters: (() => void)[] = [];
  private _flushFailures = 0;

  public constructor(maxDay: number = -1, kind: TimeSeriesKind = 'number', decimals: number = -1) {
    super();
    this.maxDay = maxDay;
    this.kind = kind;
    this.decimals = checkDecimals(decimals);
  }

  /** the state as an object */
  public get(): {
    maxDay: number;
    kind: TimeSeriesKind;
    decimals: number;
    count: number;
    firstDate: number;
    lastDate: number;
    lastValue: V | number;
  } {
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
  public current(): TimeSeriesValue<V | number> {
    return { date: this.lastDate, value: this.lastValue };
  }

  /** changes the retention (the hub drops the days older than it) */
  public setMaxDay(maxDay: number): void {
    if (maxDay === this.maxDay) return;
    this.maxDay = maxDay;
    this._signal_change();
  }

  /**
   * the decimals the hub rounds the numbers added next to (0 to 9; -1: as they come); the values already there stay.
   * Sent to a hub naming "timeseries-decimals" only (`hasDecimals()`): elsewhere the hub keeps the numbers as they come
   */
  public setDecimals(decimals: number): void {
    decimals = checkDecimals(decimals);
    if (decimals === this.decimals) return;
    this.decimals = decimals;
    this._signal_change();
  }

  /** the hub of this connection rounds series (feature timeseries-decimals) */
  public static hasDecimals(): boolean {
    const fs = FileSystem.get_inst();
    return !!fs && fs._hub_has('timeseries-decimals');
  }

  /** adds a value at a date (ms, default now); a date the series has gets the new value */
  public insert(value: V, date: number | string | Date = Date.now()): Promise<void> {
    return this.add([{ date: toMs(date), value }]);
  }

  /**
   * adds values; resolves once they are queued for the hub (sent with the next request). A text series takes texts
   * (anything else as its text), a boolean series true / false (a number: true but 0), a number series numbers
   */
  public add(values: TimeSeriesValue<V>[]): Promise<void> {
    for (const v of values) {
      if (isNaN(v.date)) continue;
      const value: any = v.value;
      if (this.kind === 'text') this._pending.push(v.date, encodeURIComponent(String(value)));
      else if (this.kind === 'boolean') this._pending.push(v.date, typeof value === 'number' && isNaN(value) ? NaN : value ? 1 : 0);
      else this._pending.push(v.date, Number(value));
    }
    return new Promise((resolve) => {
      this._flushWaiters.push(resolve);
      if (this._flushTimer === null) this._flushTimer = setTimeout(() => this._flush(), ADD_DELAY);
    });
  }

  /** a page of the values from start to end included (at most limit, the hub's maximum when 0) */
  public async range(
    start: number | string | Date = 0,
    end: number | string | Date = Date.now(),
    options: { lastBeforeStart?: boolean; limit?: number; startExcluded?: boolean } = {}
  ): Promise<TimeSeriesPage<V>> {
    const flags = (options.lastBeforeStart ? 1 : 0) | (options.startExcluded ? 2 : 0);
    const flat = await this._ask('Q', `${toMs(start)},${toMs(end)},${flags},${options.limit || 0}`);
    const values: TimeSeriesValue<V>[] = [];
    for (let i = 0; i + 1 < flat.values.length; i += 2) {
      values.push({ date: flat.values[i], value: this._valueOf(flat.values[i + 1]) });
    }
    return { values, more: flat.more };
  }

  /**
   * how long each value held from start to end (ms), sorted by value: the value before start counts from start, the
   * last one up to end, or now if it is earlier. For states (modes, alarms, booleans): how long each lasted
   */
  public async durations(
    start: number | string | Date,
    end: number | string | Date = Date.now()
  ): Promise<TimeSeriesDuration<V>[]> {
    const flat = await this._ask('Q', `${toMs(start)},${toMs(end)},8,0`, true);
    const out: TimeSeriesDuration<V>[] = [];
    for (let i = 0; i + 1 < flat.values.length; i += 2) {
      // texts: (ms, text); the others: (value, ms)
      if (this.kind === 'text') out.push({ value: <V>flat.values[i + 1], duration: flat.values[i] });
      else out.push({ value: this._valueOf(flat.values[i]), duration: flat.values[i + 1] });
    }
    return out;
  }

  /** every value from start to end included, page after page */
  public async *rangeGen(
    start: number | string | Date = 0,
    end: number | string | Date = Date.now(),
    lastBeforeStart: boolean = false
  ): AsyncIterableIterator<TimeSeriesValue<V>> {
    let page = await this.range(start, end, { lastBeforeStart });
    for (;;) {
      for (const v of page.values) yield v;
      if (!page.more || page.values.length === 0) return;
      page = await this.range(page.values[page.values.length - 1].date, end, { startExcluded: true });
    }
  }

  /** the figures of the range, computed by the hub (the formulas of 1.x SpinalServiceTimeseries); a text series: count */
  public async figures<F extends TimeSeriesFigure>(
    start: number | string | Date,
    end: number | string | Date,
    which: F[]
  ): Promise<{ [K in F]: number }> {
    const letters = which.map((f) => LETTER[f]).join('');
    const got = await this._ask('G', `${toMs(start)},${toMs(end)},${letters}`);
    const out = {} as { [K in F]: number };
    which.forEach((f, i) => (out[f] = got.values[i]));
    return out;
  }

  /** the UTC days with values (start of the day) and how many each has, from start to end */
  public async days(
    start: number | string | Date = 0,
    end: number | string | Date = Date.now()
  ): Promise<{ day: number; count: number }[]> {
    const out: { day: number; count: number }[] = [];
    let from = toMs(start);
    let flags = 4;
    for (;;) {
      const page = await this._ask('Q', `${from},${toMs(end)},${flags},0`);
      for (let i = 0; i + 1 < page.values.length; i += 2) out.push({ day: page.values[i], count: page.values[i + 1] });
      if (!page.more || page.values.length === 0) return out;
      from = page.values[page.values.length - 2] + 86400000 - 1;
      flags = 4 | 2;
    }
  }

  // ---------------------------------------------------------------- the hub

  /**
   * the state the hub sends: maxDay,count,firstDate,lastDate,lastValue,kind[,decimals] (the last text URL-encoded,
   * decimals when the series is rounded)
   */
  protected _set(value: any): boolean {
    if (typeof value !== 'string') return false;
    const p = value.split(',');
    if (p.length < 5) return false;
    const kind = LETTER_KIND[p[5]] ?? this.kind;
    const decimals = p.length > 6 && p[6] !== '' && Number.isInteger(Number(p[6])) ? Number(p[6]) : -1;
    const n = p.slice(0, 4).map(Number);
    const last: any =
      kind === 'text'
        ? safeDecode(p[4])
        : kind === 'boolean' && p[4] !== 'NaN'
        ? Number(p[4]) !== 0
        : Number(p[4]);
    const changed =
      n[0] !== this.maxDay ||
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
  public _get_fs_data(out: IFsData): void {
    FileSystem.set_server_id_if_necessary(out, this);
    let text = this.kind === 'number' ? String(this.maxDay) : `${this.maxDay},${KIND_LETTER[this.kind]}`;
    if (TimeSeries.hasDecimals()) {
      // an empty kind keeps the hub's (as maxDay alone did for a number series)
      text = `${this.maxDay},${this.kind === 'number' ? '' : KIND_LETTER[this.kind]},${this.decimals}`;
    }
    if (out.w) out.w.raw(this._server_id, text);
    else out.mod += `C ${this._server_id} ${text} `;
  }

  protected _get_state(): string {
    const last = this.kind === 'text' ? encodeURIComponent(String(this.lastValue)) : Number(this.lastValue);
    const state = `${this.maxDay},${this.count},${this.firstDate},${this.lastDate},${last},${KIND_LETTER[this.kind]}`;
    return this.decimals >= 0 ? `${state},${this.decimals}` : state;
  }

  public _set_state(str: string): void {
    this._set(str);
  }

  public deep_copy(): TimeSeries<V> {
    const res = new TimeSeries<V>(this.maxDay, this.kind, this.decimals);
    res._set(this._get_state());
    return res;
  }

  /** a value of an answer, as the kind gives it */
  private _valueOf(v: number | string): V {
    if (this.kind === 'boolean' && typeof v === 'number' && !isNaN(v)) return <V>(v !== 0);
    return <V>v;
  }

  private _hubId(): number | undefined {
    const id = this._server_id;
    // a temporary id (the batch creating the node not answered yet) is not known outside its request
    return id !== undefined && id % 4 === 0 ? id : undefined;
  }

  /** waits for the node to exist on the hub (it is created with the next batch if it was never sent) */
  private async _ready(fs: FileSystem): Promise<number> {
    if (this._server_id === undefined) this._signal_change();
    const startedAt = Date.now();
    for (;;) {
      const id = this._hubId();
      if (id !== undefined) return id;
      if (Date.now() - startedAt > FileSystem._callback_wait_timeout) {
        throw new Error('the time series was not created on the hub');
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  private async _flush(): Promise<void> {
    this._flushTimer = null;
    const waiters = this._flushWaiters;
    this._flushWaiters = [];
    try {
      const fs = hubOf();
      const id = await this._ready(fs);
      if (this.kind !== 'number' && !fs._hub_has('timeseries-types')) {
        // this hub will not take them: said, and add() answers as before (the values are kept for a hub that does)
        console.error(
          '[hub] values of a time series not sent:',
          new Error('the hub has no booleans or texts in its time series (feature timeseries-types)')
        );
      } else {
        const letter = this.kind === 'text' ? 'W' : 'V';
        while (this._pending.length > 0) {
          const part = this._pending.splice(0, 2 * ADD_BATCH);
          const words: string[] = [];
          for (let i = 0; i + 1 < part.length; i += 2) words.push(`${part[i]}:${part[i + 1]}`);
          fs.send(`${letter} ${id} ${words.join(',')} `);
        }
        this._flushFailures = 0;
      }
    } catch (error) {
      // not queued (no connection yet, the series not created on the hub in time): the values are kept and tried
      // again, add() resolves once they are queued. It resolved here, with the values left until a next add()
      const delay = Math.min(ADD_RETRY_MAX, ADD_RETRY * 2 ** Math.min(this._flushFailures++, 10));
      console.error(`[hub] values of a time series not sent, tried again in ${delay / 1000} s:`, error);
      this._flushWaiters = waiters.concat(this._flushWaiters);
      if (this._flushTimer === null) this._flushTimer = setTimeout(() => this._flush(), delay);
      return;
    }
    for (const w of waiters) w();
  }

  private async _ask(letter: 'Q' | 'G', args: string, types: boolean = false): Promise<{ values: any[]; more: boolean }> {
    if (this._pending.length > 0 || this._flushTimer !== null) await this._flushNow();
    const fs = hubOf();
    if (!fs._hub_has('timeseries')) throw new Error('the hub has no time series (SpinalHub 4.5.0 with timeseries)');
    if ((types || this.kind !== 'number') && !fs._hub_has('timeseries-types')) {
      throw new Error('the hub has no booleans, texts or durations in its time series (feature timeseries-types)');
    }
    const id = await this._ready(fs);
    return new Promise((resolve, reject) => {
      const cb = FileSystem._nb_callbacks++;
      FileSystem._series_callbacks.set(cb, (values, more, error) => {
        if (error) reject(new Error('the hub refused the time series command'));
        else resolve({ values, more });
      });
      fs.send(`${letter} ${cb} ${id} ${args} `, true);
    });
  }

  /** one try to queue the values waiting, now (it may fail: they are then tried again later, see _flush) */
  private _flushNow(): Promise<void> {
    if (this._flushTimer !== null) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
      return this._flush();
    }
    return Promise.resolve();
  }

  /** a series is equal to itself only (Model.equals: no attribute, every series was equal to every other) */
  public equals(m: Model): boolean {
    return this === m;
  }
}

function toMs(d: number | string | Date): number {
  return typeof d === 'number' ? d : new Date(d).getTime();
}

function same(a: any, b: any): boolean {
  return a === b || (typeof a === 'number' && typeof b === 'number' && isNaN(a) && isNaN(b));
}

function safeDecode(t: string): string {
  try {
    return decodeURIComponent(t);
  } catch (error) {
    return t;
  }
}

/** an integer from -1 to 9 (the hub's range), else an error */
function checkDecimals(decimals: number): number {
  if (!Number.isInteger(decimals) || decimals < -1 || decimals > 9) {
    throw new RangeError(`decimals of a time series: an integer from 0 to 9, or -1 (not rounded), not ${decimals}`);
  }
  return decimals;
}

function hubOf(): FileSystem {
  const fs = FileSystem.get_inst();
  if (!fs) throw new Error('no connection to a hub');
  return fs;
}
