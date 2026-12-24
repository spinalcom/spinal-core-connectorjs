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

// The reduced past of the time series read through the connector, against a real hub of stage 2 whose clock is set
// (SPINAL_TEST_CLOCK, as the hub's own tests/Integration/timeseries_reduce.py): 45 days of a value every 5 minutes
// (numbers, booleans, texts) added with B by a hub that does not reduce, a rewrite, then the same folder with
// --timeseries-full-days 3 --timeseries-reduce 15m:10,1h and a pass of the reducer every 0.5 s. Read back: the values
// where the hub has them, equal to what was sent; the buckets where it reduced, equal to the sent values folded here;
// the changes of the booleans and texts at their dates; the parts said by range, read, reducedSpans; B into a
// reduced day refused. Skipped on a hub without the long retention.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, TimeSeries } = require('..');
const { Hub, skip, until, freePort, sleep } = require('./realHub');

const DAY = 86400000;
const STEP = 300000;
const QUARTER = 900000;
const HOUR = 3600000;
const DAYS = 45;
const PINNED = 1795525200000; // 2026-11-24 13:00 UTC, as the tests of the hub
const LEVELS = ['--timeseries-full-days', '3', '--timeseries-reduce', '15m:10,1h', '--listen', '127.0.0.1'];
const OFF = ['--timeseries-full-days', '3', '--timeseries-reduce', 'off', '--listen', '127.0.0.1'];
const WORDS = ['on', 'off', 'défaut', 'a,b c', 'mode 2'];
const realExit = process.exit;

const valueOf = (kind, d) => {
  const i = Math.floor(d / STEP);
  if (kind === 'number') return Math.round((20 + 5 * Math.sin(i / 40) + (i % 7) * 0.11) * 100) / 100;
  if (kind === 'boolean') return Math.floor(i / 5) % 3 === 0;
  return WORDS[Math.floor(i / 12) % WORDS.length];
};
const dayStart = (ms) => Math.floor(ms / DAY) * DAY;
const close = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** the rows of the values sent, at a width */
function fold(values, width, from, to) {
  const rows = new Map();
  for (const { date, value } of values) {
    if (date < from || date > to) continue;
    const start = Math.floor(date / width) * width;
    let r = rows.get(start);
    if (!r) rows.set(start, (r = { start, width, count: 0, min: Infinity, max: -Infinity, first: value, last: value, sum: 0 }));
    r.count++;
    r.min = Math.min(r.min, value);
    r.max = Math.max(r.max, value);
    r.last = value;
    r.sum += value;
  }
  return [...rows.values()].map(({ sum, ...r }) => ({ ...r, mean: sum / r.count }));
}

function sameRows(got, want, what) {
  assert.equal(got.length, want.length, `${what}: ${got.length} rows, ${want.length} wanted`);
  got.forEach((r, i) => {
    const w = want[i];
    for (const k of ['start', 'width', 'count', 'min', 'max', 'first', 'last']) assert.equal(r[k], w[k], `${what} row ${i} ${k}`);
    assert.ok(close(r.mean, w.mean), `${what} row ${i} mean ${r.mean} / ${w.mean}`);
  });
}

describe('the reduced past through the connector, with a real hub and its test clock', { skip, timeout: 300000 }, () => {
  let dir, hub, conn, stage2, offset, series, sent, dates, now;

  const connect = async () => {
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    await new Promise((resolve, reject) =>
      spinalCore.store(conn, new Model({ hello: 1 }), `/__users__/admin/hello-${Date.now()}`, resolve, reject));
  };
  const load = (p) => new Promise((resolve, reject) => spinalCore.load(conn, p, resolve, reject));
  /** the backup button of /etc: a rewrite of the dump, the past days to memory/timeseries */
  const rewrite = async () => {
    const etc = await conn.load('/etc');
    for (let i = 0; i < etc.length; i++) {
      const status = etc[i].name.get() === 'Status' ? await etc[i].load() : null;
      const model = status && status.btn;
      if (model && model.backup && model.garbageCollector) {
        const log = path.join(dir, 'hub.log');
        const ends = () => (fs.readFileSync(log, 'latin1').match(/Backup creation end/g) || []).length;
        const n = ends();
        model.backup.set(1);
        assert.ok(await until(() => ends() > n, 120000), 'the backup ended');
        return;
      }
    }
    assert.fail('no backup button in /etc');
  };

  before(async () => {
    process.exit = () => undefined;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-tsreduced-'));
    offset = PINNED - Date.now();
    const clock = path.join(dir, 'clock');
    fs.writeFileSync(clock, `spinalhub-test-clock 1\n${offset}\n`);
    hub = new Hub(dir, await freePort(), await freePort());
    try {
      await hub.start({ SPINAL_TEST_CLOCK: clock }, OFF);
    } catch (error) {
      stage2 = false;
      return;
    }
    await connect();
    stage2 = conn._hub_has('timeseries-batch');
    if (!stage2) return;
    now = Math.floor((Date.now() + offset) / STEP) * STEP;
    dates = Array.from({ length: (DAYS * DAY) / STEP + 1 }, (_, k) => now - DAYS * DAY + k * STEP);
    series = { number: new TimeSeries(-1), boolean: new TimeSeries(-1, 'boolean'), text: new TimeSeries(-1, 'text') };
    await new Promise((resolve, reject) => spinalCore.store(conn, new Model(series), '/__users__/admin/reduced', resolve, reject));
    sent = {};
    for (const kind of Object.keys(series)) sent[kind] = dates.map((date) => ({ date, value: valueOf(kind, date) }));
    const results = await TimeSeries.addMany(Object.keys(series).map((kind) => ({ series: series[kind], values: sent[kind] })));
    assert.deepEqual(results.map((r) => [r.taken, r.code]), [[dates.length, 0], [dates.length, 0], [dates.length, 0]]);
    await rewrite();
    conn.close();
    await hub.stop();
    // the same folder, the reducer on
    await hub.start({ SPINAL_TEST_CLOCK: clock, SPINAL_TEST_REDUCE_PERIOD_MS: '500' }, LEVELS);
    await connect();
    const model = await load('/__users__/admin/reduced');
    series = { number: model.number, boolean: model.boolean, text: model.text };
  });

  after(async () => {
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  // a day of a whole month ended 10 days before now (1 h), a day of 15 min, a day of full resolution
  const oldMonthDay = () => {
    const t = new Date(now - 10 * DAY);
    return dayStart(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - 15 * DAY);
  };
  const quarterDay = () => dayStart(now - 16 * DAY);
  const fullDay = () => dayStart(now - DAY);

  it('the reducer at work: the old month an hour, the last days as sent', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const day2 = oldMonthDay();
    let ok = false;
    for (const started = Date.now(); !ok && Date.now() - started < 120000; await sleep(250)) {
      ok = (await series.number.reducedWidth(day2, day2 + DAY - 1)) === HOUR;
    }
    assert.ok(ok, 'the old month reduced to an hour');
    await sleep(1500); // the passes after it
    assert.equal(await series.number.reducedWidth(quarterDay(), quarterDay() + DAY - 1), QUARTER);
    assert.equal(await series.number.reducedWidth(fullDay(), fullDay() + DAY - 1), 0);
    assert.equal(await series.boolean.reducedWidth(day2, day2 + DAY - 1), -1);
    assert.equal(await series.text.reducedWidth(day2, day2 + DAY - 1), -1);
  });

  it('range: the points of the hub and the width said', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const day2 = oldMonthDay();
    const page = await series.number.range(day2, day2 + DAY - 1);
    assert.equal(page.reduced, HOUR);
    assert.equal(page.values.length, 24, 'one point an hour');
    const full = await series.number.range(fullDay(), fullDay() + DAY - 1);
    assert.equal(full.reduced, undefined);
    assert.deepEqual(full.values, sent.number.filter((v) => v.date >= fullDay() && v.date <= fullDay() + DAY - 1));
    assert.equal((await series.number.range(quarterDay(), quarterDay() + DAY - 1)).reduced, QUARTER);
  });

  it('reducedSpans: the reduced parts, their widths, in date order', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const spans = await series.number.reducedSpans(dates[0], now);
    assert.ok(spans.length >= 2, JSON.stringify(spans));
    assert.ok(spans.every((s) => s.form === 'buckets' && (s.width === HOUR || s.width === QUARTER)), JSON.stringify(spans));
    assert.ok(spans.some((s) => s.width === HOUR) && spans.some((s) => s.width === QUARTER));
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i].from >= spans[i - 1].from);
    assert.ok(spans[spans.length - 1].to < now - 3 * DAY + DAY, 'the last 3 days not reduced');
    const changes = await series.boolean.reducedSpans(dates[0], now);
    assert.ok(changes.length >= 1 && changes.every((s) => s.form === 'changes' && s.width === -1), JSON.stringify(changes));
  });

  it('read (auto) over the whole range: buckets equal to the sent values folded, values equal to the sent ones', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const got = await series.number.read(dates[0], now);
    assert.ok(got.reduced.length >= 2);
    // each span: its rows are the sent values folded at its width
    let rows = 0;
    for (const span of got.reduced) {
      const inSpan = got.rows.filter((r) => r.start + r.width > span.from && r.start <= span.to && r.width === span.width);
      sameRows(inSpan, fold(sent.number, span.width, Math.floor(span.from / span.width) * span.width,
        Math.floor(span.to / span.width) * span.width + span.width - 1), `span ${span.from}-${span.to}`);
      rows += inSpan.length;
    }
    assert.equal(rows, got.rows.length, 'every row in a span');
    // the values: outside the spans, as sent
    const inSpans = (d) => got.reduced.some((s) => d >= s.from && d <= s.to);
    const want = sent.number.filter((v) => !inSpans(v.date));
    assert.deepEqual(got.values, want);
    assert.ok(want.length >= (3 * DAY) / STEP - 1, `${want.length} values of full resolution`);
    // every value sent stands somewhere: counted by a row or given as a value
    assert.equal(got.rows.reduce((n, r) => n + r.count, 0) + got.values.length, sent.number.length);
  });

  it('read (buckets) at an hour over a reduced day and a full day; read (raw) the full days only', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    for (const day of [quarterDay(), fullDay(), oldMonthDay()]) {
      const got = await series.number.read(day, day + DAY - 1, { resolution: 'buckets', step: '1h' });
      assert.equal(got.values.length, 0);
      sameRows(got.rows, fold(sent.number, HOUR, day, day + DAY - 1), `day ${new Date(day).toISOString()}`);
    }
    // a step narrower than the store: the hub gives the width of the store
    const quarter = await series.number.read(oldMonthDay(), oldMonthDay() + DAY - 1, { resolution: 'buckets', step: '15m' });
    assert.ok(quarter.rows.every((r) => r.width === HOUR));
    const raw = await series.number.read(dates[0], now, { resolution: 'raw' });
    assert.deepEqual(raw.rows, []);
    assert.ok(raw.reduced.length >= 2);
    const inSpans = (d) => raw.reduced.some((s) => d >= s.from && d <= s.to);
    assert.deepEqual(raw.values, sent.number.filter((v) => !inSpans(v.date)));
  });

  it('booleans and texts: the changes at their dates, each one a value that was sent', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    for (const kind of ['boolean', 'text']) {
      const byDate = new Map(sent[kind].map((v) => [v.date, v.value]));
      const got = await series[kind].read(dates[0], now);
      assert.deepEqual(got.rows, []);
      assert.ok(got.reduced.length >= 1 && got.reduced.every((s) => s.form === 'changes'));
      const day2 = oldMonthDay();
      const reducedDay = got.values.filter((v) => v.date >= day2 && v.date < day2 + DAY);
      assert.ok(reducedDay.length > 0);
      // the sent changes of that day, all there (the first value of the day may be the change before it)
      const changes = sent[kind].filter((v, i) => v.date >= day2 && v.date < day2 + DAY && i > 0 && v.value !== sent[kind][i - 1].value);
      for (const c of changes) assert.ok(reducedDay.some((v) => v.date === c.date && v.value === c.value), `${kind}: change at ${c.date}`);
      for (let i = 1; i < reducedDay.length; i++) assert.notEqual(reducedDay[i].value, reducedDay[i - 1].value, `${kind}: two points alike`);
      for (const v of got.values) assert.equal(v.value, byDate.get(v.date), `${kind}: ${v.date} a value sent at that date`);
      // the full days: every value
      const full = got.values.filter((v) => v.date >= fullDay());
      assert.deepEqual(full, sent[kind].filter((v) => v.date >= fullDay()));
    }
    await assert.rejects(series.text.rows(dates[0], now), (e) => e.code === 'refused');
  });

  it('info: the rule followed and the segments of each width; B into a reduced day refused (code 6)', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const info = await series.number.info();
    assert.deepEqual([info.followed.reduced, info.followed.fullDays, info.followed.width1, info.followed.width2], [true, 3, QUARTER, HOUR]);
    const widths = info.segments.map((s) => s.width);
    assert.ok(widths.includes(QUARTER) && widths.includes(HOUR), JSON.stringify(info.segments));
    assert.equal((await series.boolean.info()).segments.some((s) => s.width === 'changes'), true);
    const day2 = oldMonthDay();
    const [late, recent] = await TimeSeries.addMany([
      { series: series.number, values: [{ date: day2 + 1234, value: 1 }] },
      { series: series.boolean, values: [{ date: now + 1000, value: true }] },
    ]);
    assert.deepEqual([late.code, late.reason, late.taken, late.refused], [6, 'reduced-day', 0, 1]);
    assert.ok(late.error && late.error.code === 'reduced-day');
    assert.deepEqual([recent.code, recent.taken], [0, 1]);
    assert.equal((await series.number.info()).lastRefusal, 6);
  });

  // todo: SpinalHub 982c8a4 does not refresh /etc/Status after a rewrite by the backup button and a restart (seen
  // 2026-12-24: elapsed_time and counters stay as the dump had them, for a fresh connection too), which is what the
  // before() of this file does; the counters are checked on a hub without a restart in timeseriesLongHub.test.js
  it('the counters of the hub: the reducer, its passes and segments', {
    timeout: 150000,
    todo: 'SpinalHub 982c8a4: /etc/Status not refreshed after a rewrite by the backup button and a restart',
  }, async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    // the hub refreshes its counters at its rounds: a change a second keeps them going
    const tick = new Model({ n: 0 });
    await new Promise((resolve, reject) => spinalCore.store(conn, tick, '/__users__/admin/tick', resolve, reject));
    let counters = null;
    for (const started = Date.now(); Date.now() - started < 130000; await sleep(1000)) {
      tick.n.set(tick.n.get() + 1);
      counters = await TimeSeries.hubCounters();
      if (counters && counters.reduce && counters.reduce.segments_made > 0 && counters.adds.refused_reduced > 0) break;
    }
    if (!counters) {
      // what /etc/Status holds, to say why
      const etc = await conn.load('/etc');
      let raw = 'no /etc/Status';
      for (let i = 0; i < etc.length; i++) {
        if (etc[i].name.get() === 'Status') {
          const st = await etc[i].load();
          raw = (st.counters ? String(st.counters.get()) : 'no counters attribute') +
            ` (elapsed_time ${st.elapsed_time && st.elapsed_time.get()}, Status files ${etc.length})`;
        }
      }
      assert.fail(`counters not written: ${raw.length} characters: ${raw.slice(0, 200)} ... ${raw.slice(raw.indexOf('"timeseries"'), raw.indexOf('"timeseries"') + 1500)}`);
    }
    assert.equal(counters.reduce.on, true);
    assert.ok(counters.reduce.passes > 0 && counters.reduce.segments_made > 0, JSON.stringify(counters.reduce));
    assert.ok(counters.adds.refused_reduced >= 1);
    assert.equal(counters.reduce.full_days, 3);
  });
});
