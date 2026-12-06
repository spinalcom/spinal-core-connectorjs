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

/**
 * A time series kept by the hub (SpinalHub 4.5.0, feature "timeseries"): the hub holds the values, this model only
 * its state (retention, count, first date, last date and value), updated by the hub at each round where values were
 * added: bind it to see them. The values are read with range / figures, added with add / insert.
 */
export class TimeSeries extends Model {
  public static _constructorName: string = 'TimeSeries';

  /** 0 keeps nothing, < 0 everything, n the last n UTC days (as spinal-model-timeseries 2.x) */
  public maxDay: number = -1;
  public count: number = 0;
  public firstDate: number = NaN;
  public lastDate: number = NaN;
  public lastValue: number = NaN;

  private _pending: number[] = [];
  private _flushTimer: ReturnType<typeof setTimeout> | null = null;
  private _flushWaiters: (() => void)[] = [];

  public constructor(maxDay: number = -1) {
    super();
    this.maxDay = maxDay;
  }

  /** the state as an object */
  public get(): { maxDay: number; count: number; firstDate: number; lastDate: number; lastValue: number } {
    return {
      maxDay: this.maxDay,
      count: this.count,
      firstDate: this.firstDate,
      lastDate: this.lastDate,
      lastValue: this.lastValue,
    };
  }

  /** the last value, as 2.x getCurrent gave it ({NaN, NaN} when empty) */
  public current(): TimeSeriesValue {
    return { date: this.lastDate, value: this.lastValue };
  }

  /** changes the retention (the hub drops the days older than it) */
  public setMaxDay(maxDay: number): void {
    if (maxDay === this.maxDay) return;
    this.maxDay = maxDay;
    this._signal_change();
  }

  /** adds a value at a date (ms, default now); a date the series has gets the new value */
  public insert(value: number, date: number | string | Date = Date.now()): Promise<void> {
    return this.add([{ date: toMs(date), value }]);
  }

  /** adds values; resolves once they are queued for the hub (sent with the next request) */
  public add(values: TimeSeriesValue[]): Promise<void> {
    for (const v of values) {
      if (isNaN(v.date)) continue;
      this._pending.push(v.date, v.value);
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
  ): Promise<TimeSeriesPage> {
    const flags = (options.lastBeforeStart ? 1 : 0) | (options.startExcluded ? 2 : 0);
    const flat = await this._ask('Q', `${toMs(start)},${toMs(end)},${flags},${options.limit || 0}`);
    const values: TimeSeriesValue[] = [];
    for (let i = 0; i + 1 < flat.values.length; i += 2) values.push({ date: flat.values[i], value: flat.values[i + 1] });
    return { values, more: flat.more };
  }

  /** every value from start to end included, page after page */
  public async *rangeGen(
    start: number | string | Date = 0,
    end: number | string | Date = Date.now(),
    lastBeforeStart: boolean = false
  ): AsyncIterableIterator<TimeSeriesValue> {
    let page = await this.range(start, end, { lastBeforeStart });
    for (;;) {
      for (const v of page.values) yield v;
      if (!page.more || page.values.length === 0) return;
      page = await this.range(page.values[page.values.length - 1].date, end, { startExcluded: true });
    }
  }

  /** the figures of the range, computed by the hub (the formulas of 2.x SpinalServiceTimeseries) */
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

  /** the state the hub sends: maxDay,count,firstDate,lastDate,lastValue */
  protected _set(value: any): boolean {
    if (typeof value !== 'string') return false;
    const p = value.split(',').map(Number);
    if (p.length < 5) return false;
    const changed =
      p[0] !== this.maxDay || p[1] !== this.count || !same(p[2], this.firstDate) || !same(p[3], this.lastDate) || !same(p[4], this.lastValue);
    [this.maxDay, this.count, this.firstDate, this.lastDate, this.lastValue] = p;
    return changed;
  }

  /** what the program changes: the retention only */
  public _get_fs_data(out: IFsData): void {
    FileSystem.set_server_id_if_necessary(out, this);
    if (out.w) out.w.raw(this._server_id, String(this.maxDay));
    else out.mod += `C ${this._server_id} ${this.maxDay} `;
  }

  protected _get_state(): string {
    return `${this.maxDay},${this.count},${this.firstDate},${this.lastDate},${this.lastValue}`;
  }

  public _set_state(str: string): void {
    this._set(str);
  }

  public deep_copy(): TimeSeries {
    const res = new TimeSeries(this.maxDay);
    res._set(this._get_state());
    return res;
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
    const fs = hubOf();
    const waiters = this._flushWaiters;
    this._flushWaiters = [];
    try {
      const id = await this._ready(fs);
      while (this._pending.length > 0) {
        const part = this._pending.splice(0, 2 * ADD_BATCH);
        const words: string[] = [];
        for (let i = 0; i + 1 < part.length; i += 2) words.push(`${part[i]}:${part[i + 1]}`);
        fs.send(`V ${id} ${words.join(',')} `);
      }
    } catch (error) {
      console.error('[hub] values of a time series not sent:', error);
    }
    for (const w of waiters) w();
  }

  private async _ask(letter: 'Q' | 'G', args: string): Promise<{ values: number[]; more: boolean }> {
    if (this._pending.length > 0 || this._flushTimer !== null) await this._flushNow();
    const fs = hubOf();
    if (!fs._hub_has('timeseries')) throw new Error('the hub has no time series (SpinalHub 4.5.0 with timeseries)');
    const id = await this._ready(fs);
    return new Promise((resolve, reject) => {
      const cb = FileSystem._nb_callbacks++;
      FileSystem._series_callbacks.set(cb, (values, more, error) => {
        if (error) reject(new Error('the hub refused the time series command'));
        else resolve({ values, more });
      });
      fs.send(`${letter} ${cb} ${id} ${args} `);
    });
  }

  private _flushNow(): Promise<void> {
    if (this._flushTimer !== null) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
      const p = new Promise<void>((r) => this._flushWaiters.push(r));
      void this._flush();
      return p;
    }
    return Promise.resolve();
  }
}

function toMs(d: number | string | Date): number {
  return typeof d === 'number' ? d : new Date(d).getTime();
}

function same(a: number, b: number): boolean {
  return a === b || (isNaN(a) && isNaN(b));
}

function hubOf(): FileSystem {
  const fs = FileSystem.get_inst();
  if (!fs) throw new Error('no connection to a hub');
  return fs;
}
