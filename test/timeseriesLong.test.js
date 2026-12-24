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

// The long retention of the time series, stage 2 of SpinalHub (docs/feature-timeseries.md "Long retention, stage
// 2"), without a hub: the pure functions, the commands written (text, binary, JSON), and the calls of the TimeSeries
// model against a FileSystem whose commands are kept and answered here. The real hub: timeseriesLongHub.test.js.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, TimeSeries, TimeSeriesError, TimeSeriesNotSupportedError } = require('..');
const L = require('../dist/Models/TimeSeriesLong');
const { CommandWriter, batchTextSeries } = require('../dist/FileSystem/HubCommands');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

describe('long retention: what the hub answers, read here', () => {
  it('rows: 8 numbers a row, NaN kept', () => {
    assert.deepEqual(L.rowsOf([0, 900000, 3, 1, 5, 2, 4, 3, 900000, 900000, 1, NaN, NaN, NaN, NaN, NaN]), [
      { start: 0, width: 900000, count: 3, min: 1, max: 5, first: 2, last: 4, mean: 3 },
      { start: 900000, width: 900000, count: 1, min: NaN, max: NaN, first: NaN, last: NaN, mean: NaN },
    ]);
    assert.deepEqual(L.rowsOf([1, 2, 3]), [], 'a part of a row: nothing');
  });

  it('reduced parts: buckets, changes, and a form not known yet (kept with its width)', () => {
    assert.deepEqual(L.spansOf([[30, 40, -1], [10, 20, 900000], [50, 60, -2], [70, null, 0]]), [
      { from: 10, to: 20, width: 900000, form: 'buckets' },
      { from: 30, to: 40, width: -1, form: 'changes' },
      { from: 50, to: 60, width: -2, form: 'unknown' },
      { from: 70, to: NaN, width: 0, form: 'unknown' },
    ]);
    assert.deepEqual(L.spansOf(undefined), []);
    assert.deepEqual(L.spansOf([[1, 2]]), []);
  });

  it('the parts of a range outside the reduced ones', () => {
    const spans = L.spansOf([[100, 200, 900000], [300, 400, 3600000]]);
    assert.deepEqual(L.gapsOf(0, 1000, spans), [[0, 100], [200, 300], [400, 1000]]);
    assert.deepEqual(L.gapsOf(150, 350, spans), [[200, 300]]);
    assert.deepEqual(L.gapsOf(120, 180, spans), []);
    assert.deepEqual(L.gapsOf(0, 50, spans), [[0, 50]]);
    assert.deepEqual(L.gapsOf(0, 1000, []), [[0, 1000]]);
    assert.ok(L.inSpans(100, spans) && L.inSpans(200, spans) && !L.inSpans(201, spans) && !L.inSpans(99, spans));
  });

  it('widths, the rule checked as the hub checks it, its text both ways', () => {
    assert.equal(L.widthMs('15m'), 900000);
    assert.equal(L.widthMs('900s'), 900000);
    assert.equal(L.widthMs('1h'), 3600000);
    assert.equal(L.widthMs('500ms'), 500);
    assert.equal(L.widthMs(60000), 60000);
    for (const bad of ['7m', '25h', 'x', 0, -1, 1.5, 7 * 60000, '']) assert.throws(() => L.widthMs(bad), RangeError, String(bad));
    assert.deepEqual(L.checkRule({ fullDays: 7, width1: '1h', width2: 0 }), { fullDays: 7, width1: 3600000, width2: 0 });
    assert.throws(() => L.checkRule({ width1: '15m', width2: '20m' }), RangeError);
    assert.throws(() => L.checkRule({ width1: '1h', width2: '15m' }), /multiple of width1/);
    assert.throws(() => L.checkRule({ fullDays: 30, until1Days: 10 }), /at least fullDays/);
    assert.throws(() => L.checkRule({ fullDays: -1 }), RangeError);
    assert.throws(() => L.checkRule({ sealHours: 9000 }), RangeError);
    assert.throws(() => L.checkRule(null), RangeError);
    assert.equal(L.ruleText(L.checkRule({ fullDays: 7, width1: '1h', width2: 0 })), '7;3600000;;0;');
    assert.equal(L.ruleText({ sealHours: 6 }), ';;;;6');
    assert.equal(L.ruleText({}), '');
    assert.deepEqual(L.parseRuleText('7;3600000;;0;'), { fullDays: 7, width1: 3600000, width2: 0 });
    assert.deepEqual(L.parseRuleText(';;;;6'), { sealHours: 6 });
    assert.equal(L.parseRuleText(''), null);
    assert.ok(L.sameRule({ fullDays: 1, width1: 60000 }, L.parseRuleText('1;60000;;;')));
    assert.ok(!L.sameRule({ fullDays: 1 }, null));
    assert.ok(L.sameRule(null, L.parseRuleText('')));
  });

  it('the codes of the adds as reasons and errors', () => {
    const reasons = [0, 1, 2, 3, 4, 5, 6, 7].map(L.addReasonOf);
    assert.deepEqual(reasons, ['taken', 'unknown-series', 'malformed', 'wrong-kind', 'over-rate', 'over-disk-budget', 'reduced-day', 'refused']);
    assert.equal(L.addErrorOf(0), undefined);
    const e = L.addErrorOf(6, 12);
    assert.ok(e instanceof TimeSeriesError && e.code === 'reduced-day' && /series 12/.test(e.message) && /code 6/.test(e.message));
    const unsupported = new TimeSeriesNotSupportedError('TimeSeries.rows', '4.5.12');
    assert.ok(unsupported instanceof TimeSeriesError && unsupported instanceof Error);
    assert.equal(unsupported.code, 'unsupported');
    assert.match(unsupported.message, /^TimeSeries\.rows: the hub \(SpinalHub 4\.5\.12\) .*"timeseries-batch"/);
  });

  it('the info of a series, typed; a segment of approximate days when the hub says it', () => {
    const info = L.infoOf({
      kind: 'b', maxDay: -1, keptDays: -1, keepFull: false, rule: '7;;;;', count: 10, inMemory: 2, memoryBytes: 40,
      followed: { reduced: true, fullDays: 7, width1: 'changes', sealHours: 48 },
      added: 12, refused: 2, valuesPerSecond: 0.5, lastRefusal: 6,
      segments: [{ width: 0, segments: 1, values: 4 }, { width: 'changes', segments: 2, values: 4, approximateDays: { segments: 1, values: 3 } }],
    });
    assert.equal(info.kind, 'boolean');
    assert.equal(info.neverReduced, false);
    assert.deepEqual(info.followed, { reduced: true, fullDays: 7, width1: 'changes', sealHours: 48 });
    assert.deepEqual(info.segments[1], { width: 'changes', segments: 2, values: 4, approximateDays: { segments: 1, values: 3 } });
    assert.equal(info.segments[0].approximateDays, undefined);
    assert.deepEqual(L.ruleStateOf(info).rule, { fullDays: 7 });
  });
});

describe('long retention: the commands', () => {
  const textOf = (writer, commands) => writer.body('S1', commands);

  it('B in binary (34): numbers, texts (kinds given by the model), an empty text', () => {
    const w = new CommandWriter('binary');
    batchTextSeries.set(5, new Set([16]));
    const body = Buffer.from(textOf(w, `B 5 12=1000:1.5,2000:NaN;16=1000:a%2Cb,2000:;20=3000:1 `));
    batchTextSeries.delete(5);
    const f64 = (v) => [...Buffer.from(new Float64Array([v]).buffer)];
    const str = (s) => [Buffer.byteLength(s), ...Buffer.from(s)];
    const expected = [34, 5, 3, 12, 0, 2, ...f64(1000), ...f64(1.5), ...f64(2000), ...f64(NaN), 16, 1, 2, ...f64(1000), ...str('a,b'),
      ...f64(2000), ...str(''), 20, 0, 1, ...f64(3000), ...f64(1)];
    // after the session (1, code s, "S1"), before E (4)
    assert.deepEqual([...body.subarray(5, body.length - 1)], expected);
    // with no kinds given: a series whose values are not all numbers goes as texts
    const guess = Buffer.from(textOf(new CommandWriter('binary'), `B 6 16=1000:on;12=1000:-Infinity `));
    assert.deepEqual([...guess.subarray(5, guess.length - 1)], [34, 6, 2, 16, 1, 1, ...f64(1000), ...str('on'), 12, 0, 1, ...f64(1000), ...f64(-Infinity)]);
    assert.equal(new CommandWriter('binary').body('S1', 'B 7 x=1:2 '), undefined, 'malformed: the request goes in text');
  });

  it('Q with a step in binary (35) and JSON, Q without in 25 as before', () => {
    const f64 = (v) => [...Buffer.from(new Float64Array([v]).buffer)];
    const rows = Buffer.from(textOf(new CommandWriter('binary'), 'Q 9 8 0,86400000,16,400,900000 '));
    assert.deepEqual([...rows.subarray(5, rows.length - 1)], [35, 9, 8, ...f64(0), ...f64(86400000), 16, ...[0x90, 0x03], ...f64(900000)]);
    const plain = Buffer.from(textOf(new CommandWriter('binary'), 'Q 9 8 0,10,1,0 '));
    assert.deepEqual([...plain.subarray(5, plain.length - 1)], [25, 9, 8, ...f64(0), ...f64(10), 1, 0]);
    const json = JSON.parse(textOf(new CommandWriter('json'), 'Q 9 8 0,10,16,4,0 B 10 8=1:2 '));
    assert.deepEqual(json.slice(2, 4), [['Q', 9, 8, '0,10,16,4,0'], ['B', 10, '8=1:2']]);
  });
});

// a connection whose commands are kept and answered by `answer` (cmd) => [kind, ...] | undefined, its HTTP by `http`
function fakeHub(features, { answer = () => undefined, http = () => ({ status: 404, data: '' }), version = [4, 8, 0] } = {}) {
  const conn = Object.create(FileSystem.prototype);
  conn._hub_version = version;
  conn._hub_features = features;
  conn._protocol = 'http:';
  conn._url = '127.0.0.1';
  conn._port = 8888;
  conn._session_num = 'S7';
  conn.sent = [];
  conn.gets = [];
  conn._hub = { whenSessionOpen: async () => {}, isClosed: () => false, rejectedByHub() {} };
  conn._axiosInst = {
    get: async (url, opts) => {
      conn.gets.push({ url, headers: opts.headers });
      const r = http(url);
      return { status: r.status ?? 200, data: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? r) };
    },
  };
  conn.send = (cmd) => {
    conn.sent.push(cmd);
    const got = answer(cmd);
    if (got === undefined) return;
    const cb = Number(/^[QGB] (\d+) /.exec(cmd)[1]);
    setImmediate(() => {
      if (got.error) FileSystem._series_callbacks.get(cb)?.([], false, true);
      else FileSystem._ts_values(cb, !!got.more, got.values);
    });
  };
  return conn;
}

const STAGE2 = ['timeseries', 'timeseries-types', 'timeseries-decimals', 'timeseries-batch'];
const OLD = ['timeseries', 'timeseries-types', 'timeseries-decimals'];

describe('long retention: the calls of TimeSeries', () => {
  let slot;
  const use = (conn) => {
    if (slot !== undefined) delete FileSystem._insts[slot];
    slot = 0;
    while (FileSystem._insts[slot] !== undefined) slot++;
    FileSystem._insts[slot] = conn;
    return conn;
  };
  const series = (kind = 'number', id = 8) => {
    const ts = new TimeSeries(-1, kind);
    ts._server_id = id;
    return ts;
  };
  let timeout;
  beforeEach(() => {
    timeout = TimeSeries.timeout;
  });
  afterEach(() => {
    if (slot !== undefined) delete FileSystem._insts[slot];
    slot = undefined;
    TimeSeries.timeout = timeout;
    TimeSeries.batch_adds = false;
    TimeSeries.on_add_refused = null;
  });

  it('an older hub: every new call gives TimeSeriesNotSupportedError, nothing sent; range as before', async () => {
    for (const [features, version] of [[OLD, [4, 8, 0]], [OLD, [4, 5, 12]], [[], [4, 2, 27]]]) {
      const conn = use(fakeHub(features, { version, answer: (c) => (c[0] === 'Q' ? { values: [1, 2] } : undefined) }));
      const ts = series();
      const calls = {
        rows: () => ts.rows(0, 10),
        rowsGen: () => ts.rowsGen(0, 10).next(),
        read: () => ts.read(0, 10),
        reducedWidth: () => ts.reducedWidth(0, 10),
        reducedSpans: () => ts.reducedSpans(0, 10),
        getRule: () => ts.getRule(),
        setRule: () => ts.setRule({ fullDays: 1 }),
        clearRule: () => ts.clearRule(),
        info: () => ts.info(),
        addMany: () => TimeSeries.addMany([{ series: ts, values: [{ date: 1, value: 1 }] }]),
        hubCounters: () => TimeSeries.hubCounters(),
      };
      for (const [name, call] of Object.entries(calls)) {
        await assert.rejects(call(), (e) => {
          assert.ok(e instanceof TimeSeriesNotSupportedError, `${name}: ${e}`);
          assert.equal(e.code, 'unsupported');
          assert.match(e.message, new RegExp(`SpinalHub ${version.join('\\.')}`));
          return true;
        });
      }
      assert.deepEqual(conn.sent, [], 'nothing sent');
      assert.deepEqual(conn.gets, []);
      assert.equal(TimeSeries.hasLongRetention(), false);
      assert.equal(FileSystem.get_inst(), conn);
      if (features.includes('timeseries')) {
        const page = await ts.range(0, 10);
        assert.deepEqual(page, { values: [{ date: 1, value: 2 }], more: false }, 'no reduced field');
        assert.equal(conn.sent.length, 1, 'no G r');
        assert.match(conn.sent[0], /^Q \d+ 8 0,10,0,0 $/);
      }
    }
  });

  it('a hub whose version is not known yet: waits for it, then decides', async () => {
    const conn = use(fakeHub(STAGE2, { answer: (c) => ({ values: [900000] }) }));
    conn._hub_version = null;
    conn._hub_features = [];
    setTimeout(() => {
      conn._hub_version = [4, 8, 0];
      conn._hub_features = STAGE2;
    }, 60);
    assert.equal(await series().reducedWidth(0, 1), 900000);
    conn._hub_version = null;
    conn._hub_features = [];
    TimeSeries.timeout = 100;
    await assert.rejects(series().reducedWidth(0, 1), (e) => e instanceof TimeSeriesNotSupportedError && /SpinalHub unknown/.test(e.message));
  });

  it('range says the reduced past (G r in the same request), and nothing when there is none', async () => {
    let width = 900000;
    const conn = use(fakeHub(STAGE2, { answer: (c) => (c[0] === 'Q' ? { values: [5, 1, 6, 2] } : { values: [width] }) }));
    const ts = series();
    const page = await ts.range(0, 10, { limit: 2 });
    assert.deepEqual(page, { values: [{ date: 5, value: 1 }, { date: 6, value: 2 }], more: false, reduced: 900000 });
    assert.match(conn.sent[0], /^Q \d+ 8 0,10,0,2 $/);
    assert.match(conn.sent[1], /^G \d+ 8 0,10,r $/);
    width = 0;
    assert.deepEqual(await ts.range(0, 10), { values: [{ date: 5, value: 1 }, { date: 6, value: 2 }], more: false });
    width = -1;
    assert.equal((await ts.range(0, 10)).reduced, -1);
    TimeSeries.say_reduced = false;
    try {
      conn.sent.length = 0;
      assert.equal((await ts.range(0, 10)).reduced, undefined);
      assert.equal(conn.sent.length, 1);
    } finally {
      TimeSeries.say_reduced = true;
    }
    // G refused: the page as before
    use(fakeHub(STAGE2, { answer: (c) => (c[0] === 'Q' ? { values: [5, 1] } : { error: true }) }));
    assert.deepEqual(await ts.range(0, 10), { values: [{ date: 5, value: 1 }], more: false });
  });

  it('rows: the command, the rows, page after page (an empty page with more asked again), texts refused', async () => {
    const pages = [
      { values: [0, 900000, 2, 1, 2, 1, 2, 1.5], more: true },
      { values: [], more: true },
      { values: [900000, 900000, 1, 3, 3, 3, 3, 3], more: false },
    ];
    const conn = use(fakeHub(STAGE2, { answer: () => pages.shift() }));
    const ts = series();
    const rows = [];
    for await (const r of ts.rowsGen(0, 2000000, { step: '15m' })) rows.push(r);
    assert.deepEqual(rows.map((r) => [r.start, r.count, r.mean]), [[0, 2, 1.5], [900000, 1, 3]]);
    assert.match(conn.sent[0], /^Q \d+ 8 0,2000000,16,25000,900000 $/);
    assert.match(conn.sent[1], /^Q \d+ 8 900000,2000000,16,25000,900000 $/, 'next page from the end of the last row');
    assert.match(conn.sent[2], /^Q \d+ 8 900000,2000000,16,25000,900000 $/, 'asked again');
    pages.push({ values: [0, 3600000, 4, 0, 1, 0, 1, 0.5], more: false });
    const page = await ts.rows(0, 1, { limit: 10 });
    assert.match(conn.sent[3], /^Q \d+ 8 0,1,16,10,0 $/, 'default step 0 (the hub: 15 minutes), the limit in rows');
    assert.deepEqual(page.rows[0], { start: 0, width: 3600000, count: 4, min: 0, max: 1, first: 0, last: 1, mean: 0.5 });
    await assert.rejects(series('text').rows(0, 1), (e) => e instanceof TimeSeriesError && e.code === 'refused');
    await assert.rejects(ts.rows(0, 1, { step: '7m' }), RangeError);
    pages.push({ error: true });
    await assert.rejects(ts.rows(0, 1), (e) => e instanceof TimeSeriesError && e.code === 'refused');
  });

  it('rowsGen and read give every row once whatever the page size the hub returns', async () => {
    // 40 rows of 15 minutes; the hub cuts its pages at 1, 3, 7 rows or at the limit / 4 (SpinalHub 982c8a4)
    const all = Array.from({ length: 40 }, (_, i) => [i * 900000, 900000, 1, i, i, i, i, i]);
    for (const cut of [(limit) => 1, () => 3, () => 7, (limit) => Math.max(1, Math.floor(limit / 4)), (limit) => limit]) {
      const asked = [];
      const conn = use(fakeHub(STAGE2, {
        http: () => ({ data: { figures: { r: 900000 }, reduced: [[0, 40 * 900000 - 1, 900000]] } }),
        answer: (c) => {
          if (c[0] !== 'Q') return { values: [900000] };
          const [from, to, flags, limit] = c.trim().split(' ')[3].split(',').map(Number);
          if (!(flags & 16)) return { values: [] };
          asked.push(limit);
          const rows = all.filter(([s, w]) => s + w > from && s <= to);
          const n = cut(limit);
          return { values: rows.slice(0, n).flat(), more: rows.length > n };
        },
      }));
      const got = [];
      for await (const r of series().rowsGen(0, 40 * 900000 - 1)) got.push(r.start);
      assert.deepEqual(got, all.map(([s]) => s), String(cut));
      const read = await series().read(0, 40 * 900000 - 1);
      assert.deepEqual(read.rows.map((r) => r.start), all.map(([s]) => s), String(cut));
      assert.ok(asked.every((l) => l === 25000), 'the limit as asked');
      const page = await series().rows(0, 40 * 900000 - 1, { limit: 10 });
      assert.ok(page.rows.length >= 1 && page.rows.length <= 10 && page.more);
      assert.equal(asked[asked.length - 1], 10);
      void conn;
    }
  });

  it('read: values where the hub has them, buckets where it reduced, the parts said', async () => {
    // reduced: [0, 2 days) as 15 min buckets, then values
    const q = [];
    const conn = use(fakeHub(STAGE2, {
      http: (url) => ({ data: { figures: { r: 900000 }, reduced: [[1000, 2 * DAY - 60000, 900000]] } }),
      answer: (c) => {
        q.push(c);
        if (/,16,/.test(c)) return { values: [0, 900000, 3, 1, 3, 1, 3, 2, 900000, 900000, 1, 5, 5, 5, 5, 5], more: false };
        if (c[0] === 'Q') {
          // the points of the last bucket (dated at the end of the span) and the values after, in the range asked
          const [from, to] = c.trim().split(' ')[3].split(',').map(Number);
          const all = [[2 * DAY - 60000, 9], [2 * DAY + 1000, 7], [2 * DAY + 2000, 8]];
          return { values: all.filter(([d]) => d >= from && d <= to).flat(), more: false };
        }
        return { values: [900000] };
      },
    }));
    const ts = series();
    const got = await ts.read(0, 3 * DAY);
    assert.deepEqual(got.reduced, [{ from: 1000, to: 2 * DAY - 60000, width: 900000, form: 'buckets' }]);
    assert.deepEqual(got.rows.map((r) => r.start), [0, 900000]);
    assert.deepEqual(got.values, [{ date: 2 * DAY + 1000, value: 7 }, { date: 2 * DAY + 2000, value: 8 }], 'the point of a bucket left out');
    assert.match(conn.gets[0].url, /^http:\/\/127\.0\.0\.1:8888\/ts\/8\?start=0&end=259200000&figures=r$/);
    assert.deepEqual(conn.gets[0].headers, { 'X-Spinal-Session': 'S7' });
    assert.ok(q.some((c) => /^Q \d+ 8 1000,172740000,16,25000,900000 $/.test(c)), 'rows of the span at its width');
    assert.ok(q.some((c) => /^Q \d+ 8 172740000,259200000,0,0 $/.test(c)), 'values after the span');
    assert.ok(!q.some((c) => /^G /.test(c)), 'no G r for the pages of read');
    // raw: the values only
    const raw = await ts.read(0, 3 * DAY, { resolution: 'raw' });
    assert.deepEqual(raw.rows, []);
    assert.equal(raw.values.length, 2);
    // buckets: rows over the whole range
    q.length = 0;
    const b = await ts.read(0, 3 * DAY, { resolution: 'buckets', step: '1h' });
    assert.equal(b.values.length, 0);
    assert.equal(b.rows.length, 2);
    assert.ok(/^Q \d+ 8 0,259200000,16,25000,3600000 $/.test(q[0]));
    await assert.rejects(ts.read(0, 1, { resolution: 'x' }), RangeError);
  });

  it('read of booleans: the changes are values, nothing left out in auto, all in raw', async () => {
    use(fakeHub(STAGE2, {
      http: () => ({ data: { figures: { r: -1 }, reduced: [[0, 1000, -1]] } }),
      answer: (c) => (c[0] === 'Q' ? { values: [0, 1, 500, 0, 2000, 1] } : undefined),
    }));
    const ts = series('boolean');
    const got = await ts.read(0, 3000);
    assert.deepEqual(got.values.map((v) => v.value), [true, false, true]);
    assert.equal(got.reduced[0].form, 'changes');
    const raw = await ts.read(0, 3000, { resolution: 'raw' });
    assert.deepEqual(raw.values.map((v) => v.date), [2000]);
  });

  it('read: a reduced part of a form not known here: said, its points not given as values', async () => {
    use(fakeHub(STAGE2, {
      http: () => ({ data: { figures: { r: -5 }, reduced: [[0, 1000, -5]] } }),
      answer: (c) => (c[0] === 'Q' ? { values: [0, 1, 500, 2, 2000, 3] } : undefined),
    }));
    const got = await series().read(0, 3000);
    assert.deepEqual(got.reduced, [{ from: 0, to: 1000, width: -5, form: 'unknown' }]);
    assert.deepEqual(got.rows, []);
    assert.deepEqual(got.values, [{ date: 2000, value: 3 }]);
  });

  it('a session refused (401) on an HTTP read: a TimeSeriesError, the connection told', async () => {
    let told = 0;
    const conn = use(fakeHub(STAGE2, { http: () => ({ status: 401, data: '' }) }));
    conn._hub.rejectedByHub = () => told++;
    await assert.rejects(series().info(), (e) => e instanceof TimeSeriesError && e.code === 'refused' && /401/.test(e.message));
    assert.equal(told, 1);
    use(fakeHub(STAGE2, { http: () => ({ status: 400, data: 'Time series not found.' }) }));
    await assert.rejects(series().reducedSpans(), (e) => e.code === 'refused' && /400/.test(e.message));
  });

  it('setRule: the fifth word, the answer of the hub read back; refused said; clearRule', async () => {
    let rule = '';
    let keepFull = false;
    const conn = use(fakeHub(STAGE2, {
      answer: (c) => (c[0] === 'G' ? { values: [-1] } : undefined),
      http: () => ({ data: { kind: 'n', maxDay: -1, keptDays: -1, keepFull, rule, followed: { reduced: true, fullDays: 1, width1: 60000, until1Days: 365, width2: 3600000, sealHours: 48 }, count: 0, inMemory: 0, memoryBytes: 0, added: 0, refused: 0, valuesPerSecond: 0, lastRefusal: 0, segments: [] } }),
    }));
    const ts = series();
    conn.send = ((send) => (cmd) => {
      // the hub takes "1;60000;;;" and the never reduced flag, refuses the rest
      if (cmd.startsWith('C ')) {
        const words = cmd.trim().split(' ')[2].split(',');
        if (words[4] === '1;60000;;;') rule = '1;60000;;;';
        if (words[4] === 'default') rule = '';
        if (words[3] !== '') keepFull = words[3] === '1';
      }
      send(cmd);
    })(conn.send);
    const state = await ts.setRule({ fullDays: 1, width1: '1m' });
    assert.equal(conn.sent[0], 'C 8 -1,,,,1;60000;;; ');
    assert.match(conn.sent[1], /^G \d+ 8 0,0,R $/, 'after the change, in its request');
    assert.deepEqual(state.rule, { fullDays: 1, width1: 60000 });
    assert.equal(conn.gets[0].url, 'http://127.0.0.1:8888/ts/8?info=1');
    await assert.rejects(ts.setRule({ fullDays: 400 }), (e) => e instanceof TimeSeriesError && e.code === 'rule-refused' && /"1;60000;;;"/.test(e.message));
    assert.equal(conn.sent[2], 'C 8 -1,,,,400;;;; ');
    assert.equal((await ts.setRule({ neverReduced: true })).neverReduced, true);
    assert.equal(conn.sent[4], 'C 8 -1,,,1, ', 'only the fourth word');
    const cleared = await ts.clearRule();
    assert.equal(conn.sent[6], 'C 8 -1,,,0,default ');
    assert.equal(cleared.rule, null);
    assert.equal(cleared.neverReduced, false);
    await assert.rejects(ts.setRule({ width1: '7m' }), RangeError, 'checked before anything is sent');
    assert.equal(conn.sent.length, 8);
  });

  it('addMany: one B, the values of each item, the results per item, what was waiting sent first', async () => {
    const conn = use(fakeHub(STAGE2, {
      answer: (c) => {
        if (c[0] !== 'B') return undefined;
        const items = c.trim().split(' ')[2].split(';');
        const out = [];
        for (const item of items) {
          const [id, values] = item.split('=');
          const n = values.split(',').length;
          // series 12: the texts are taken; 16: 1 value into a reduced day; 20: wrong kind
          if (id === '16') out.push(16, n - 1, 1, 6);
          else if (id === '20') out.push(20, 0, n, 3);
          else out.push(Number(id), n, 0, 0);
        }
        return { values: out };
      },
    }));
    const a = series('number', 8);
    const t = series('text', 12);
    const b = series('boolean', 16);
    const w = series('number', 20);
    void a.add([{ date: 1, value: 0.5 }]);
    const results = await TimeSeries.addMany([
      { series: a, values: [{ date: 2, value: 1.25 }, { date: NaN, value: 3 }] },
      { series: t, values: [{ date: 2, value: 'a,b;c=d' }] },
      { series: b, values: [{ date: 2, value: true }, { date: 3, value: NaN }] },
      { series: w, values: [{ date: 2, value: 1 }] },
      { series: a, values: [] },
    ]);
    assert.match(conn.sent[0], /^V 8 1:0.5 $/, 'the value waiting first');
    assert.match(conn.sent[1], /^B \d+ 8=2:1.25;12=2:a%2Cb%3Bc%3Dd;16=2:1,3:NaN;20=2:1 $/);
    assert.equal(conn.sent.length, 2);
    assert.deepEqual(results.map((r) => [r.taken, r.refused, r.code, r.reason]), [
      [1, 0, 0, 'taken'], [1, 0, 0, 'taken'], [1, 1, 6, 'reduced-day'], [0, 1, 3, 'wrong-kind'], [0, 0, 0, 'taken'],
    ]);
    assert.ok(results[2].error instanceof TimeSeriesError && results[2].error.code === 'reduced-day');
    assert.equal(results[0].error, undefined);
    assert.equal(results[1].series, t);
    assert.equal(batchTextSeries.size, 0, 'the kinds of the command forgotten with its answer');
    await assert.rejects(TimeSeries.addMany([{ series: {}, values: [] }]), TypeError);
  });

  it('addMany: chunks of 20,000 values one after the other, results summed; no answer: timeout with the results so far', async () => {
    let answered = 0;
    const conn = use(fakeHub(STAGE2, {
      answer: (c) => {
        if (c[0] !== 'B') return undefined;
        if (conn.sent.filter((x) => x[0] === 'B').length > 1) assert.equal(answered, conn.sent.filter((x) => x[0] === 'B').length - 1, 'one at a time');
        answered++;
        const out = [];
        for (const item of c.trim().split(' ')[2].split(';')) {
          const [id, values] = item.split('=');
          out.push(Number(id), values.split(',').length, 0, 0);
        }
        return { values: out };
      },
    }));
    const big = series('number', 8);
    const small = series('number', 12);
    const values = Array.from({ length: 30000 }, (_, i) => ({ date: i, value: i }));
    const results = await TimeSeries.addMany([{ series: big, values }, { series: small, values: values.slice(0, 15000) }]);
    const bs = conn.sent.filter((x) => x[0] === 'B');
    assert.equal(bs.length, 3);
    assert.deepEqual(bs.map((x) => x.split(';').map((p) => p.split(',').length)), [[20000], [10000, 10000], [5000]]);
    assert.deepEqual(results.map((r) => r.taken), [30000, 15000]);
    // no answer
    use(fakeHub(STAGE2));
    await assert.rejects(TimeSeries.addMany([{ series: big, values: values.slice(0, 2) }], { timeout: 50 }), (e) => {
      assert.ok(e instanceof TimeSeriesError && e.code === 'timeout');
      assert.deepEqual(e.results.map((r) => r.taken), [0]);
      return true;
    });
    assert.equal(batchTextSeries.size, 0);
  });

  it('batch_adds (opt-in): the adds of several series in one B; the refusals to on_add_refused', async () => {
    const conn = use(fakeHub(STAGE2, {
      answer: (c) => (c[0] === 'B' ? { values: [8, 1, 0, 0, 12, 0, 1, 4] } : undefined),
    }));
    const refused = [];
    TimeSeries.on_add_refused = (r) => refused.push(r);
    TimeSeries.batch_adds = true;
    const a = series('number', 8);
    const t = series('text', 12);
    await Promise.all([a.insert(1.5, 10), t.insert('x y', 10)]);
    await sleep(20);
    assert.deepEqual(conn.sent.filter((c) => c[0] !== 'B'), []);
    assert.match(conn.sent[0], /^B \d+ 8=10:1.5;12=10:x%20y $/);
    assert.equal(refused.length, 1);
    assert.equal(refused[0].series, t);
    assert.equal(refused[0].reason, 'over-rate');
    // off, or on a hub without B: V and W as before
    TimeSeries.batch_adds = false;
    await a.insert(2, 11);
    assert.match(conn.sent[1], /^V 8 11:2 $/);
    TimeSeries.batch_adds = true;
    const old = use(fakeHub(OLD));
    await t.insert('z', 12);
    assert.deepEqual(old.sent, ['W 12 12:z ']);
  });

  it('hubCounters: the time series of the counters of /etc/Status, null until written', async () => {
    let counters = '';
    const status = { counters: { get: () => counters } };
    const conn = use(fakeHub(STAGE2));
    let loads = 0;
    conn.load = async (path) => {
      loads++;
      assert.equal(path, '/etc');
      return Object.assign([{ name: { get: () => 'users' } }, { name: { get: () => 'Status' }, load: async () => status }], {});
    };
    assert.equal(await TimeSeries.hubCounters(), null);
    counters = JSON.stringify({ rounds: 1, timeseries: { series: 3, adds: { added: 10, refused: 2, refused_rate: 1, refused_disk: 0, refused_reduced: 1, values_per_s: 0.5, memory_values: 4, memory_bytes: 64, top: [[8, 0.5]] }, warnings: ['a series over 100 values a second'] } });
    const got = await TimeSeries.hubCounters();
    assert.equal(got.series, 3);
    assert.equal(got.adds.refused_reduced, 1);
    assert.deepEqual(got.warnings, ['a series over 100 values a second']);
    assert.equal(loads, 1, '/etc/Status loaded once');
  });
});
