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

// The long retention of the time series (SpinalHub stage 2) against a real hub: addMany (B) and its refusals, rows,
// the rule of a series, the counters, in the three request formats. On a hub without it (4.8.0 alpha before stage 2,
// 4.7.x, 4.5.x, 4.2.x): every new call gives TimeSeriesNotSupportedError at once, and what was there works as before.
// The reduced past: timeseriesReducedHub.test.js.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, TimeSeries, TimeSeriesError, TimeSeriesNotSupportedError } = require('..');
const { Hub, skip, until, freePort } = require('./realHub');

const DAY = 86400000;
// a hub of stage 2 with caps low enough to be met: 20 values a second a series (1,200 a minute), 30 days at most
const STAGE2_ARGS = ['--timeseries-max-values-per-s', '20', '--timeseries-max-full-days', '30'];
const realExit = process.exit;
const store = (conn, model, name) =>
  new Promise((resolve, reject) => spinalCore.store(conn, model, `/__users__/admin/${name}`, () => resolve(), reject));

/** the rows of values (date order) at a width, as the hub folds them */
function fold(values, width) {
  const rows = new Map();
  for (const { date, value } of values) {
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

const close = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

function sameRows(got, want, what) {
  assert.equal(got.length, want.length, `${what}: ${got.length} rows, ${want.length} wanted`);
  got.forEach((r, i) => {
    for (const k of ['start', 'width', 'count', 'min', 'max', 'first', 'last']) assert.equal(r[k], want[i][k], `${what} row ${i} ${k}`);
    assert.ok(close(r.mean, want[i].mean), `${what} row ${i} mean ${r.mean} / ${want[i].mean}`);
  });
}

describe('long retention of the time series, with a real hub', { skip, timeout: 240000 }, () => {
  let dir, hub, conn, stage2;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-tslong-'));
    hub = new Hub(dir, await freePort(), await freePort());
    try {
      await hub.start({}, STAGE2_ARGS);
    } catch (error) {
      // a hub that does not know the options of stage 2: as it is
      await hub.stop();
      hub = new Hub(fs.mkdtempSync(path.join(dir, 'old-')), await freePort(), await freePort());
      await hub.start();
    }
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    await store(conn, new Model({ hello: 1 }), 'hello');
    stage2 = conn._hub_has('timeseries-batch');
  });

  after(async () => {
    FileSystem.request_format = 'binary';
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a hub without the long retention: every new call refused at once, the reads and adds as before', async (t) => {
    if (stage2) return t.skip(`the hub names timeseries-batch (SpinalHub ${conn._hub_version.join('.')})`);
    const ts = new TimeSeries(-1);
    const withSeries = conn._hub_has('timeseries');
    if (withSeries) await store(conn, new Model({ ts }), 'old-series');
    const calls = [
      () => ts.rows(0, 10),
      () => ts.read(0, 10),
      () => ts.reducedWidth(0, 10),
      () => ts.reducedSpans(0, 10),
      () => ts.getRule(),
      () => ts.setRule({ fullDays: 1 }),
      () => ts.clearRule(),
      () => ts.info(),
      () => TimeSeries.addMany([{ series: ts, values: [{ date: 1, value: 1 }] }]),
      () => TimeSeries.hubCounters(),
    ];
    const started = Date.now();
    for (const call of calls) {
      await assert.rejects(call(), (e) => {
        assert.ok(e instanceof TimeSeriesNotSupportedError, String(e));
        assert.equal(e.code, 'unsupported');
        assert.match(e.message, new RegExp(`SpinalHub ${conn._hub_version.join('\\.')}\\).*timeseries-batch`));
        return true;
      });
    }
    assert.ok(Date.now() - started < 2000, `refused at once (${Date.now() - started} ms)`);
    assert.equal(TimeSeries.hasLongRetention(), false);
    if (!withSeries) return;
    // what was there: values added, read back, no "reduced"
    const d0 = Math.floor(Date.now() / DAY) * DAY - DAY;
    const values = Array.from({ length: 50 }, (_, i) => ({ date: d0 + i * 60000, value: i / 4 }));
    await ts.add(values);
    assert.ok(await until(() => ts.count === 50, 10000), `count ${ts.count}`);
    const page = await ts.range(0, Date.now());
    assert.deepEqual(page, { values, more: false });
    assert.equal((await ts.figures(0, Date.now(), ['count'])).count, 50);
  });

  it('addMany: numbers, booleans, texts in one command; read back; the counters of each series', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    assert.equal(TimeSeries.hasLongRetention(), true);
    const num = new TimeSeries(-1);
    const flag = new TimeSeries(-1, 'boolean');
    const text = new TimeSeries(-1, 'text');
    await store(conn, new Model({ num, flag, text }), 'many');
    const t0 = Math.floor(Date.now() / 60000) * 60000 - 3600000;
    const nums = Array.from({ length: 500 }, (_, i) => ({ date: t0 + i * 5000, value: Math.round(Math.sin(i / 9) * 1000) / 100 }));
    const flags = Array.from({ length: 300 }, (_, i) => ({ date: t0 + i * 7000, value: i % 5 < 2 }));
    const texts = ['on', 'off', 'défaut: 100% ? & \'x\'', 'a,b;c=d', ''].map((value, i) => ({ date: t0 + i * 1000, value }));
    await num.add([{ date: t0 - 1000, value: -1 }]); // waiting when addMany is called: goes first
    const results = await TimeSeries.addMany([
      { series: num, values: nums },
      { series: flag, values: flags },
      { series: text, values: texts },
    ]);
    assert.deepEqual(results.map((r) => [r.taken, r.refused, r.code, r.reason]), [
      [500, 0, 0, 'taken'], [300, 0, 0, 'taken'], [5, 0, 0, 'taken'],
    ]);
    assert.ok(await until(() => num.count === 501 && flag.count === 300 && text.count === 5, 10000), `${num.count} ${flag.count} ${text.count}`);
    assert.deepEqual((await num.range(t0, Date.now())).values, nums);
    assert.deepEqual((await flag.range(t0, Date.now())).values, flags);
    assert.deepEqual((await text.range(t0, Date.now())).values, texts);
    const page = await num.range(0, Date.now());
    assert.equal(page.reduced, undefined, 'nothing reduced: no flag');
    const info = await num.info();
    assert.equal(info.kind, 'number');
    assert.equal(info.added, 501);
    assert.equal(info.refused, 0);
    assert.equal(info.count, 501);
    assert.equal(info.lastRefusal, 0);
    assert.equal((await text.info()).kind, 'text');
    assert.equal(await num.reducedWidth(0, Date.now()), 0);
    assert.deepEqual(await num.reducedSpans(0, Date.now()), []);
  });

  it('addMany: the refusals of the hub per item (unknown series, over the rate), the others taken', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const fast = new TimeSeries(-1);
    const slow = new TimeSeries(-1);
    await store(conn, new Model({ fast, slow }), 'refusals');
    // a TimeSeries with an id the hub does not have: not a series
    const notSeries = new TimeSeries(-1);
    notSeries._server_id = 4 * 2 ** 40;
    const t0 = Date.now() - 600000;
    const many = Array.from({ length: 2000 }, (_, i) => ({ date: t0 + i * 100, value: i }));
    const results = await TimeSeries.addMany([
      { series: fast, values: many },
      { series: notSeries, values: [{ date: t0, value: 1 }] },
      { series: slow, values: many.slice(0, 10) },
    ]);
    assert.equal(results[0].reason, 'over-rate');
    assert.equal(results[0].code, 4);
    assert.equal(results[0].taken + results[0].refused, 2000);
    assert.ok(results[0].taken >= 1000 && results[0].taken <= 1200, `taken ${results[0].taken} (20 a second over a minute)`);
    assert.ok(results[0].error instanceof TimeSeriesError && results[0].error.code === 'over-rate');
    assert.deepEqual([results[1].code, results[1].reason, results[1].taken], [1, 'unknown-series', 0]);
    assert.deepEqual([results[2].code, results[2].taken], [0, 10]);
    const info = await fast.info();
    assert.equal(info.refused, results[0].refused);
    assert.equal(info.lastRefusal, 4);
    assert.ok(await until(() => fast.count === results[0].taken, 10000));
  });

  it('rows: the buckets the hub folds from the values, page after page, at the width asked', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const ts = new TimeSeries(-1);
    const flag = new TimeSeries(-1, 'boolean');
    const text = new TimeSeries(-1, 'text');
    await store(conn, new Model({ ts, flag, text }), 'rows');
    const d0 = Math.floor(Date.now() / DAY) * DAY - 2 * DAY;
    // two days at 5 minutes, 576 values (under the cap of the hub)
    const values = Array.from({ length: 576 }, (_, i) => ({ date: d0 + i * 300000 + 1234, value: Math.round(((i * 37) % 101) * 7) / 10 }));
    assert.equal((await TimeSeries.addMany([{ series: ts, values }]))[0].taken, 576);
    for (const width of [900000, 3600000, DAY]) {
      const rows = [];
      for await (const r of ts.rowsGen(d0, d0 + 2 * DAY - 1, { step: width })) rows.push(r);
      const want = fold(values, width);
      assert.equal(rows.length, want.length, `width ${width}`);
      rows.forEach((r, i) => {
        const w = want[i];
        for (const k of ['start', 'width', 'count', 'min', 'max', 'first', 'last']) assert.equal(r[k], w[k], `${width} row ${i} ${k}`);
        assert.ok(close(r.mean, w.mean), `${width} row ${i} mean ${r.mean} ${w.mean}`);
      });
    }
    // pages of at most 10 rows (a hub may give fewer): read from the end of the last row, every row once
    const paged = [];
    for (let from = d0, more = true; more; ) {
      const page = await ts.rows(from, d0 + 2 * DAY - 1, { step: '15m', limit: 10 });
      assert.ok(page.rows.length <= 10, `${page.rows.length} rows in a page of 10`);
      if (page.rows.length === 0) break;
      paged.push(...page.rows);
      more = page.more;
      from = page.rows[page.rows.length - 1].start + page.rows[page.rows.length - 1].width;
    }
    sameRows(paged, fold(values, 900000), 'pages of 10');
    // the 'buckets' read: the same rows, nothing reduced
    const read = await ts.read(d0, d0 + 2 * DAY - 1, { resolution: 'buckets', step: 3600000 });
    assert.equal(read.rows.length, 48);
    assert.deepEqual(read.reduced, []);
    // 'auto' on full resolution: the values, no rows
    const auto = await ts.read(d0, d0 + 2 * DAY - 1);
    assert.deepEqual(auto.values, values);
    assert.deepEqual(auto.rows, []);
    // booleans: 1 / 0; texts: none
    await TimeSeries.addMany([{ series: flag, values: [{ date: d0, value: true }, { date: d0 + 1000, value: false }, { date: d0 + 2000, value: true }] }]);
    const b = await flag.rows(d0, d0 + DAY);
    assert.deepEqual([b.rows[0].count, b.rows[0].min, b.rows[0].max, b.rows[0].first, b.rows[0].last], [3, 0, 1, 1, 1]);
    await assert.rejects(text.rows(d0, d0 + DAY), (e) => e instanceof TimeSeriesError && e.code === 'refused');
  });

  it('B and rows in the three request formats', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const d0 = Math.floor(Date.now() / DAY) * DAY - DAY;
    try {
      for (const format of ['text', 'json', 'binary']) {
        FileSystem.request_format = format;
        const ts = new TimeSeries(-1);
        const text = new TimeSeries(-1, 'text');
        await store(conn, new Model({ ts, text }), `formats-${format}`);
        const values = Array.from({ length: 40 }, (_, i) => ({ date: d0 + i * 60000 + 0.5, value: i === 7 ? NaN : i * 1.25 }));
        const texts = [{ date: d0, value: '12' }, { date: d0 + 1, value: 'NaN' }, { date: d0 + 2, value: '' }, { date: d0 + 3, value: 'é,;=:%' }];
        const r = await TimeSeries.addMany([{ series: ts, values }, { series: text, values: texts }]);
        assert.deepEqual(r.map((x) => [x.taken, x.code]), [[40, 0], [4, 0]], format);
        const back = (await ts.range(d0, d0 + DAY)).values;
        assert.equal(back.length, 40, format);
        back.forEach((v, i) => {
          assert.equal(v.date, values[i].date);
          assert.ok(Object.is(v.value, values[i].value) || (isNaN(v.value) && isNaN(values[i].value)), `${format} ${i}`);
        });
        assert.deepEqual((await text.range(d0, d0 + DAY)).values, texts, `${format}: texts that look like numbers stay texts`);
        const rows = (await ts.rows(d0, d0 + DAY, { step: '1h' })).rows;
        assert.deepEqual(rows.map((x) => x.count), [40], format);
      }
    } finally {
      FileSystem.request_format = 'binary';
    }
  });

  it('the rule of a series: set, read, refused past the limits of the hub, cleared; kept by the hub', async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    const ts = new TimeSeries(-1);
    await store(conn, new Model({ ts }), 'rule');
    const before = await ts.getRule();
    assert.equal(before.rule, null);
    assert.equal(before.neverReduced, false);
    assert.equal(before.followed.fullDays, 31);
    const fastSeries = await ts.setRule({ fullDays: 1, width1: '1m', width2: 0, sealHours: 6 });
    assert.deepEqual(fastSeries.rule, { fullDays: 1, width1: 60000, width2: 0, sealHours: 6 });
    assert.deepEqual([fastSeries.followed.fullDays, fastSeries.followed.width1, fastSeries.followed.width2, fastSeries.followed.sealHours], [1, 60000, 0, 6]);
    // past --timeseries-max-full-days 30: refused, the rule kept
    await assert.rejects(ts.setRule({ fullDays: 400 }), (e) => e instanceof TimeSeriesError && e.code === 'rule-refused');
    assert.deepEqual((await ts.getRule()).rule, { fullDays: 1, width1: 60000, width2: 0, sealHours: 6 });
    // a change of maxDay keeps it (the state of the series does not hold it)
    ts.setMaxDay(400);
    let info;
    for (const started = Date.now(); Date.now() - started < 10000; await new Promise((r) => setTimeout(r, 100))) {
      info = await ts.info();
      if (info.maxDay === 400) break;
    }
    assert.equal(info.maxDay, 400);
    assert.equal(info.keptDays, 400);
    assert.deepEqual((await ts.getRule()).rule, { fullDays: 1, width1: 60000, width2: 0, sealHours: 6 });
    assert.equal((await ts.setRule({ neverReduced: true })).neverReduced, true);
    assert.equal((await ts.getRule()).followed.reduced, false);
    const cleared = await ts.clearRule();
    assert.equal(cleared.rule, null);
    assert.equal(cleared.neverReduced, false);
    assert.equal(cleared.followed.fullDays, 31);
    await assert.rejects(ts.setRule({ width1: '7m' }), RangeError);
  });

  it('the counters of the hub: values added and refused, warnings', { timeout: 150000 }, async (t) => {
    if (!stage2) return t.skip('the hub has no long retention');
    // written by the hub once a minute
    // the hub refreshes its counters at its rounds: a change a second keeps them going
    const tick = new Model({ n: 0 });
    await store(conn, tick, 'tick');
    let counters = null;
    for (const started = Date.now(); Date.now() - started < 130000; await new Promise((r) => setTimeout(r, 1000))) {
      tick.n.set(tick.n.get() + 1);
      counters = await TimeSeries.hubCounters();
      if (counters && counters.adds && counters.adds.added > 0 && counters.adds.refused_rate > 0) break;
    }
    assert.ok(counters, 'counters written');
    assert.ok(counters.series >= 10, `series ${counters.series}`);
    assert.ok(counters.adds.added >= 1000, `added ${counters.adds.added}`);
    assert.ok(counters.adds.refused_rate > 0, `refused by rate ${counters.adds.refused_rate}`);
    assert.ok(Array.isArray(counters.warnings));
    assert.ok(Array.isArray(counters.adds.top));
    assert.equal(typeof counters.reduce.on, 'boolean');
  });
});
