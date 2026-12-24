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

/*
 * The long retention of the time series, stage 2 of SpinalHub (alpha, docs/feature-timeseries.md "Long retention,
 * stage 2"): the types of what the hub answers about the reduced past, the rule of a series, the adds to many series
 * (B) and the counters, and the pure functions reading them. The calls are on the TimeSeries model.
 */

/** the feature the hub names in PowerBy with everything of stage 2 (B, the rows, the rule, the letter r, the counters) */
export const TIMESERIES_LONG_FEATURE = 'timeseries-batch';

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
  values: { date: number; value: V }[];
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
  approximateDays?: { segments: number; values: number };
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
  copy?: { dir: boolean; active: boolean; copied: number; repaired: number; failed: number; read_from_copy: number };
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
  budgets?: { disk_mb: number; memory_mb: number; disk_full: boolean; seal_early: boolean };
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
export type TimeSeriesAddReason =
  | 'taken'
  | 'unknown-series'
  | 'malformed'
  | 'wrong-kind'
  | 'over-rate'
  | 'over-disk-budget'
  | 'reduced-day'
  | 'refused';

const REASONS: TimeSeriesAddReason[] = [
  'taken',
  'unknown-series',
  'malformed',
  'wrong-kind',
  'over-rate',
  'over-disk-budget',
  'reduced-day',
];

export function addReasonOf(code: number): TimeSeriesAddReason {
  return Number.isInteger(code) && code >= 0 && code < REASONS.length ? REASONS[code] : 'refused';
}

const REASON_TEXT: { [r in TimeSeriesAddReason]: string } = {
  taken: 'taken',
  'unknown-series': 'not a time series of the hub, or no right to write it',
  malformed: 'malformed values',
  'wrong-kind': 'values of another kind than the series (texts into numbers, numbers into texts)',
  'over-rate': 'over the values a second the hub takes for one series (--timeseries-max-values-per-s)',
  'over-disk-budget': 'the store of the hub is over its disk budget (--timeseries-disk-budget-mb)',
  'reduced-day': 'values dated in days the hub already reduced to buckets (not taken; the others are)',
  refused: 'refused by the hub',
};

/**
 * Why a call about time series failed:
 * - 'unsupported': the hub does not have it (`TimeSeriesNotSupportedError`)
 * - the reasons of TimeSeriesAddReason but 'taken', for values refused (addMany)
 * - 'rule-refused': the hub refused the rule (past its limits: --timeseries-min-bucket-ms, --timeseries-max-full-days)
 * - 'refused': the hub refused the command (a wrong id, a text series asked for rows...), or the session (HTTP 401)
 * - 'timeout': no answer in time; 'failed': anything else (no connection, the series never created on the hub...)
 */
export type TimeSeriesErrorCode = Exclude<TimeSeriesAddReason, 'taken'> | 'unsupported' | 'rule-refused' | 'timeout' | 'failed';

export class TimeSeriesError extends Error {
  constructor(public code: TimeSeriesErrorCode, message: string) {
    super(message);
    this.name = 'TimeSeriesError';
  }
}

/**
 * A call of the long retention (stage 2) on a hub that does not name "timeseries-batch" in PowerBy (SpinalHub 4.8.0
 * alpha before it, 4.7.x, beta 4.5.x, stable 4.2.x): decided from what the hub announces, nothing is sent.
 */
export class TimeSeriesNotSupportedError extends TimeSeriesError {
  constructor(public call: string, public hubVersion: string, public feature: string = TIMESERIES_LONG_FEATURE) {
    super(
      'unsupported',
      `${call}: the hub (SpinalHub ${hubVersion}) has no long retention of its time series: it needs a hub naming "${feature}" in PowerBy (SpinalHub alpha, long retention stage 2)`
    );
    this.name = 'TimeSeriesNotSupportedError';
  }
}

/** the error of values refused (addMany), undefined when taken */
export function addErrorOf(code: number, seriesId?: number): TimeSeriesError | undefined {
  const reason = addReasonOf(code);
  if (reason === 'taken') return undefined;
  const which = seriesId === undefined ? '' : ` (series ${seriesId})`;
  return new TimeSeriesError(reason, `values of a time series refused${which}: ${REASON_TEXT[reason]} (code ${code})`);
}

/** the rows of an answer of Q flag 16: 8 numbers a row */
export function rowsOf(flat: any[]): TimeSeriesRow[] {
  const rows: TimeSeriesRow[] = [];
  for (let i = 0; i + 7 < flat.length; i += 8) {
    const n = flat.slice(i, i + 8).map(Number);
    rows.push({ start: n[0], width: n[1], count: n[2], min: n[3], max: n[4], first: n[5], last: n[6], mean: n[7] });
  }
  return rows;
}

/** the reduced parts of GET /ts (`reduced`: [[from, to, width], ...]) */
export function spansOf(reduced: unknown): TimeSeriesReducedSpan[] {
  const out: TimeSeriesReducedSpan[] = [];
  if (!Array.isArray(reduced)) return out;
  for (const r of reduced) {
    if (!Array.isArray(r) || r.length < 3) continue;
    const [from, to, width] = r.map((x: unknown) => (x === null ? NaN : Number(x)));
    const form: TimeSeriesReducedForm = width > 0 ? 'buckets' : width === -1 ? 'changes' : 'unknown';
    out.push({ from, to, width, form });
  }
  return out.sort((a, b) => a.from - b.from);
}

/** whether a date is in one of the spans (their first and last dates included) */
export function inSpans(date: number, spans: TimeSeriesReducedSpan[]): boolean {
  for (const s of spans) if (date >= s.from && date <= s.to) return true;
  return false;
}

/**
 * The parts of [start, end] outside the spans, as [from, to] (their edges included: the values on an edge belong to
 * the span, the caller leaves them out with inSpans)
 */
export function gapsOf(start: number, end: number, spans: TimeSeriesReducedSpan[]): [number, number][] {
  const out: [number, number][] = [];
  let from = start;
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    if (s.to < from || s.from > end) continue;
    if (s.from > from) out.push([from, Math.min(s.from, end)]);
    from = Math.max(from, s.to);
  }
  if (from <= end) out.push([from, end]);
  return out;
}

const DAY = 86400000;

/** a width of a rule or of rows in ms: a number of ms, or '900s', '15m', '1h', '500ms'; it divides a day */
export function widthMs(width: number | string, what: string = 'width'): number {
  let ms: number;
  if (typeof width === 'number') ms = width;
  else {
    const m = /^(\d{1,9})(ms|s|m|h)?$/.exec(width.trim());
    if (m === null) throw new RangeError(`${what} of a time series: a number of ms or '900s', '15m', '1h', not '${width}'`);
    ms = Number(m[1]) * (m[2] === 's' ? 1000 : m[2] === 'm' ? 60000 : m[2] === 'h' ? 3600000 : 1);
  }
  if (!Number.isInteger(ms) || ms < 1 || ms > DAY || DAY % ms !== 0) {
    throw new RangeError(`${what} of a time series: ms that divide a day (1 s, 15 min, 1 h...), not ${width}`);
  }
  return ms;
}

function days(v: number, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 36600) {
    throw new RangeError(`${what} of a time series: days from 0 to 36600, not ${v}`);
  }
  return v;
}

/**
 * The rule checked as the hub checks it (but its own limits, --timeseries-min-bucket-ms and
 * --timeseries-max-full-days: the hub refuses past them), widths in ms. Throws a RangeError.
 */
export function checkRule(rule: TimeSeriesRule): TimeSeriesRule {
  if (rule === null || typeof rule !== 'object') throw new RangeError('the rule of a time series: an object');
  const out: TimeSeriesRule = {};
  if (rule.fullDays !== undefined) out.fullDays = days(rule.fullDays, 'fullDays');
  if (rule.width1 !== undefined) out.width1 = widthMs(rule.width1, 'width1');
  if (rule.until1Days !== undefined) out.until1Days = days(rule.until1Days, 'until1Days');
  if (rule.width2 !== undefined) out.width2 = rule.width2 === 0 || rule.width2 === '0' ? 0 : widthMs(rule.width2, 'width2');
  if (rule.sealHours !== undefined) {
    if (typeof rule.sealHours !== 'number' || !(rule.sealHours >= 0 && rule.sealHours <= 8784)) {
      throw new RangeError(`sealHours of a time series: hours from 0 to 8784, not ${rule.sealHours}`);
    }
    out.sealHours = rule.sealHours;
  }
  if (rule.neverReduced !== undefined) out.neverReduced = !!rule.neverReduced;
  if (out.width2 && out.width1 && (Number(out.width2) % Number(out.width1) !== 0 || out.width2 === out.width1)) {
    throw new RangeError('width2 of a time series: a multiple of width1, wider');
  }
  if (out.fullDays !== undefined && out.until1Days !== undefined && out.until1Days < out.fullDays) {
    throw new RangeError('until1Days of a time series: at least fullDays');
  }
  return out;
}

/** the text of a rule (checked) as the hub writes it: "full;width1;until1;width2;seal" ('' when nothing is set) */
export function ruleText(rule: TimeSeriesRule): string {
  const n = (v: number | string | undefined): string => (v === undefined ? '' : String(v));
  const parts = [n(rule.fullDays), n(rule.width1), n(rule.until1Days), n(rule.width2), n(rule.sealHours)];
  return parts.every((p) => p === '') ? '' : parts.join(';');
}

/** a rule from its text ("7;3600000;;0;", what GET /ts?info=1 gives), null for '' */
export function parseRuleText(text: string): TimeSeriesRule | null {
  if (typeof text !== 'string' || text === '') return null;
  const f = text.split(';');
  const rule: TimeSeriesRule = {};
  const num = (i: number): number | undefined => (f[i] === undefined || f[i] === '' ? undefined : Number(f[i]));
  if (num(0) !== undefined) rule.fullDays = num(0);
  if (num(1) !== undefined) rule.width1 = num(1);
  if (num(2) !== undefined) rule.until1Days = num(2);
  if (num(3) !== undefined) rule.width2 = num(3);
  if (num(4) !== undefined) rule.sealHours = num(4);
  return rule;
}

/** the same rule (widths in ms; neverReduced not compared) */
export function sameRule(a: TimeSeriesRule | null, b: TimeSeriesRule | null): boolean {
  return ruleText(a || {}) === ruleText(b || {});
}

function num(v: unknown): number {
  return v === null || v === undefined ? NaN : Number(v);
}

function levelsOf(f: any): TimeSeriesLevels {
  const out: TimeSeriesLevels = {
    reduced: !!(f && f.reduced),
    fullDays: num(f && f.fullDays),
    width1: f && f.width1 === 'changes' ? 'changes' : num(f && f.width1),
    sealHours: num(f && f.sealHours),
  };
  if (f && f.until1Days !== undefined) out.until1Days = num(f.until1Days);
  if (f && f.width2 !== undefined) out.width2 = num(f.width2);
  return out;
}

/** the answer of GET /ts/<id>?info=1, typed */
export function infoOf(json: any): TimeSeriesInfo {
  const kind = json.kind === 's' ? 'text' : json.kind === 'b' ? 'boolean' : 'number';
  const segments: TimeSeriesInfoSegments[] = Array.isArray(json.segments)
    ? json.segments.map((s: any) => {
        const one: TimeSeriesInfoSegments = {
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
export function ruleStateOf(info: TimeSeriesInfo): TimeSeriesRuleState {
  return {
    rule: parseRuleText(info.ruleText),
    neverReduced: info.neverReduced,
    followed: info.followed,
    keptDays: info.keptDays,
  };
}
