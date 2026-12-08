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

// Time series kept by the hub (SpinalHub docs/feature-timeseries.md) through the TimeSeries model, against a real hub:
//
//   SPINALHUB_BIN=/path/to/spinalhub (4.5.0 with timeseries) [SPINAL_REQUEST_FORMAT=text|json|binary] npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, TimeSeries } = require('..');
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
const { Hub, skip, sleep, until, freePort } = require('./realHub');

const DAY = 86400000;
const realExit = process.exit;
describe('time series, with a real hub', { skip, timeout: 120000 }, () => {
  let dir, hub, conn;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-timeseries-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
    process.exit = () => undefined;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
  });

  after(async () => {
    if (conn) conn.close();
    process.exit = realExit;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('adds values, reads ranges, figures and days, and the state follows', async () => {
    const ts = new TimeSeries(-1);
    const root = new Model({ name: 'series', store: ts });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/ts', () => resolve(), reject));
    let bound = 0;
    ts.bind(() => bound++, false);
    const d0 = Math.floor(Date.now() / DAY) * DAY - 2 * DAY;
    const values = [];
    for (let i = 0; i < 3000; i++) values.push({ date: d0 + i * 60000, value: Math.round(Math.sin(i / 50) * 1000) / 10 });
    await ts.add(values.slice(0, 1500));
    await ts.add(values.slice(1500));
    await ts.insert(NaN, d0 + 30); // a NaN value is kept
    assert.ok(await until(() => ts.count === 3001, 10000), `state count ${ts.count}`);
    assert.ok(bound > 0, 'a bind on the node sees the values added');
    assert.equal(ts.lastDate, values[2999].date);
    assert.equal(ts.lastValue, values[2999].value);

    // pages of 1000, start excluded for the next ones
    const all = [];
    let page = await ts.range(0, Date.now() + DAY, { limit: 1000 });
    all.push(...page.values);
    while (page.more) {
      page = await ts.range(all[all.length - 1].date, Date.now() + DAY, { limit: 1000, startExcluded: true });
      all.push(...page.values);
    }
    assert.equal(all.length, 3001);
    assert.ok(Number.isNaN(all[1].value) && all[1].date === d0 + 30);
    const gen = [];
    for await (const v of ts.rangeGen(d0 + 40, d0 + 120000, true)) gen.push(v);
    assert.deepEqual(gen.map((v) => v.date), [d0 + 30, d0 + 60000, d0 + 120000], 'the last value before start');

    // figures as 1.x SpinalServiceTimeseries computes them
    const sub = values.filter((v) => v.date >= d0 + DAY && v.date <= d0 + DAY + 3600000);
    let integral = 0;
    for (let i = 1; i < sub.length; i++) integral += ((sub[i - 1].value + sub[i].value) / 2) * (sub[i].date - sub[i - 1].date);
    const full = sub[sub.length - 1].date - sub[0].date;
    let mean = 0;
    for (let i = 1; i < sub.length; i++) mean += (((sub[i - 1].value + sub[i].value) / 2) * (sub[i].date - sub[i - 1].date)) / full;
    const f = await ts.figures(d0 + DAY, d0 + DAY + 3600000, ['mean', 'integral', 'max', 'min', 'sum', 'count']);
    assert.equal(f.count, sub.length);
    assert.equal(f.sum, sub.reduce((a, b) => a + b.value, 0));
    assert.equal(f.max, sub.reduce((a, b) => (a < b.value ? b.value : a), sub[0].value));
    assert.equal(f.min, sub.reduce((a, b) => (a > b.value ? b.value : a), sub[0].value));
    assert.ok(Math.abs(f.integral - integral) <= 1e-9 * Math.abs(integral));
    assert.ok(Math.abs(f.mean - mean) <= 1e-9 * Math.max(1, Math.abs(mean)));

    // the days with values
    const days = await ts.days(0, Date.now() + DAY);
    assert.deepEqual(days, [
      { day: d0, count: 1441 },
      { day: d0 + DAY, count: 1440 },
      { day: d0 + 2 * DAY, count: 120 },
    ]);

    // the retention: 0 keeps nothing
    ts.setMaxDay(0);
    assert.ok(await until(() => ts.count === 0, 10000), `state count after maxDay 0: ${ts.count}`);
    assert.equal((await ts.range(0, Date.now() + DAY)).values.length, 0);
  });

  it('keeps texts and booleans, and the time each value held', async () => {
    const texts = new TimeSeries(-1, 'text');
    const flags = new TimeSeries(-1, 'boolean');
    await new Promise((resolve, reject) =>
      spinalCore.store(conn, new Model({ texts, flags }), '/__users__/admin/kinds', () => resolve(), reject)
    );
    const t0 = Date.now() - 100000;
    const words = ['heat', 'cool, fan 2', 'heat', 'défaut: 100% ? & \'x\''];
    await texts.add(words.map((value, i) => ({ date: t0 + [0, 10000, 15000, 20000][i], value })));
    assert.ok(await until(() => texts.count === 4, 10000), `text count ${texts.count}`);
    assert.equal(texts.lastValue, words[3]);
    assert.equal(texts.kind, 'text');
    const page = await texts.range(t0, Date.now());
    assert.deepEqual(page.values.map((v) => v.value), words);
    assert.deepEqual(await texts.durations(t0, t0 + 20000), [
      { value: 'cool, fan 2', duration: 5000 },
      { value: 'heat', duration: 15000 },
    ]);
    assert.deepEqual(await texts.figures(t0, Date.now(), ['count']), { count: 4 });
    await assert.rejects(texts.figures(t0, Date.now(), ['mean']));

    await flags.add([
      { date: t0, value: true },
      { date: t0 + 10000, value: false },
      { date: t0 + 40000, value: true },
    ]);
    assert.ok(await until(() => flags.count === 3, 10000), `boolean count ${flags.count}`);
    assert.equal(flags.lastValue, true);
    assert.deepEqual((await flags.range(t0, Date.now())).values.map((v) => v.value), [true, false, true]);
    assert.deepEqual(await flags.durations(t0, t0 + 60000), [
      { value: false, duration: 30000 },
      { value: true, duration: 30000 },
    ]);
    assert.equal((await flags.figures(t0, t0 + 40000, ['sum'])).sum, 2);
  });

  it('rounds the numbers added once the series has decimals', async () => {
    const ts = new TimeSeries(30);
    await new Promise((resolve, reject) =>
      spinalCore.store(conn, new Model({ rounded: ts }), '/__users__/admin/rounded', () => resolve(), reject)
    );
    assert.throws(() => ts.setDecimals(10), RangeError);
    assert.throws(() => ts.setDecimals(1.5), RangeError);
    const t0 = Date.now() - 10000;
    await ts.insert(21.346, t0);
    assert.ok(await until(() => ts.count === 1, 10000), `count ${ts.count}`);
    assert.ok(TimeSeries.hasDecimals(), 'the hub names timeseries-decimals');
    ts.setDecimals(2);
    // the change goes first, then the values (in the order of the requests)
    await sleep(300);
    await ts.add([
      { date: t0 + 1000, value: 21.346 },
      { date: t0 + 2000, value: -0.004 },
    ]);
    assert.ok(await until(() => ts.count === 3, 10000), `count ${ts.count}`);
    const values = (await ts.range(t0, Date.now())).values.map((v) => v.value);
    assert.deepEqual(values, [21.346, 21.35, 0], 'the value already there stays');
    assert.equal(ts.decimals, 2, 'the state of the hub keeps them');
    assert.equal(ts.deep_copy().decimals, 2);
    ts.setMaxDay(31);
    await sleep(300);
    assert.ok(await until(() => ts.maxDay === 31, 10000));
    assert.equal(ts.decimals, 2, 'a change of maxDay keeps the decimals');
    ts.setDecimals(-1);
    await sleep(300);
    await ts.insert(3.14159, t0 + 3000);
    assert.ok(await until(() => ts.count === 4, 10000));
    assert.equal((await ts.range(t0 + 3000, Date.now())).values[0].value, 3.14159);
    assert.equal(ts.decimals, -1);
  });
});
