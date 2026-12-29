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

// What a connection keeps of its requests for the hub that takes over (FileSystem/HubLedger.ts): what became of each,
// told from the receipts and the list that hub has; how much is kept; with a real hub, that it keeps the receipts.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { HubLedger, REUSE, readAside } = require('../dist/FileSystem/HubLedger');
const { brokenOff, lostOf } = require('../dist/FileSystem/HubConnection');
const { spinalCore, FileSystem, Lst, Model } = require('..');
const { Hub, skipBefore, sleep, freePort } = require('./realHub');

describe('the ledger of a connection', () => {
  const realNow = Date.now;
  let now;
  let tmp;
  let ledger;
  const newTmp = () => (tmp += 4) + 1;
  const what = (options) => ({ created: [], bare: new Set(), taken: [], wrote: [], nodeOps: [], commands: '', batch: 0, ...options });
  const models = (...ids) => ids.map((id) => ({ _server_id: id }));
  /** a request that leaves; answered: the hub gave the id of its new receipt */
  let nextId;
  const send = (options, answered = true) => {
    const { sent, text } = ledger.sending(what(options), newTmp);
    if (answered) {
      // (its marker, then its receipt)
      if (sent.fresh) for (const name of /N (\d+) Val N (\d+) Val/.exec(text).slice(1)) ledger.made(Number(name), (nextId += 4));
      sent.answered = true;
      sent.at = now;
    }
    return { sent, text };
  };
  beforeEach(() => {
    now = 1e6;
    tmp = 0;
    nextId = 1000;
    Date.now = () => now;
    ledger = new HubLedger();
    ledger.supply(newTmp);
    ledger.made(tmp + 1, 400);
  });
  afterEach(() => (Date.now = realNow));

  it('a request never answered, made: its receipt holds its number, and its models get their ids', () => {
    send({});
    now += 1000;
    const { sent } = send({ created: models(101, 105) }, false);
    // the models, then the marker; another program made two models before the receipt
    const items = [500, 504, 508];
    const near = ledger.freshReceipts(sent, items);
    assert.ok(near.includes(520) && !near.includes(508));
    const { fates, ids } = ledger.fates({ receipts: new Map([[1004, 1], [512, 7], [520, sent.number]]), items, readable: true });
    assert.equal(fates.get(sent), 'made');
    assert.deepEqual(ids.get(sent), [500, 504]);
  });

  it('the list of a request never answered there without its receipt (the hub was killed in between): lost', () => {
    const { sent } = send({ created: models(101) }, false);
    const { fates, ids } = ledger.fates({ receipts: new Map([[512, 7]]), items: [500, 504], readable: true });
    assert.equal(fates.get(sent), 'lost');
    assert.equal(ids.size, 0);
  });

  it('the requests of a connection that closed: its list says nothing of the ones of another, and the other way round', () => {
    const { sent: mine } = send({});
    const other = new HubLedger();
    ledger = [ledger, (ledger = other)][0];
    other.supply(newTmp);
    other.made(tmp + 1, 800);
    const [marker, receipt] = [1500, 1504];
    const { sent: theirs, text } = other.sending(what({}), newTmp);
    /N (\d+) Val N (\d+) Val/.exec(text).slice(1).forEach((name, i) => other.made(Number(name), [marker, receipt][i]));
    theirs.answered = true;
    theirs.at = now;
    ledger.adopt(other);
    assert.deepEqual(ledger.sent, [mine, theirs]);
    // the list asked is the one of the last request
    assert.equal(ledger.asked(), 800);
    const fates = new Map([[mine, 'made'], [theirs, 'made']]);
    assert.equal(ledger.cutShort([marker], fates), false);
    mine.marker = 1600;
    assert.equal(ledger.cutShort([marker], fates), false, 'a request that writes another list');
    theirs.marker = 1700;
    assert.equal(ledger.cutShort([marker], fates), true);
  });

  it('the hub killed while it wrote a round: told by the receipts and what the list names', () => {
    // the ids grow: marker, receipt
    const [first, second, third] = [send({}), send({}), send({})].map(({ sent }) => sent);
    const told = (sents, items) => {
      const { fates } = ledger.fates({ receipts: new Map(sents.map((sent) => [sent.receipt, sent.number])), items, readable: true });
      return [ledger.cutShort(items, fates), [...ledger.during(items, fates)]];
    };
    assert.ok(first.marker < first.receipt && first.receipt < second.marker, 'the ids of the test');
    // whole: every one, or the last ones lost
    assert.deepEqual(told([first, second, third], [third.marker]), [false, []]);
    assert.deepEqual(told([first], [first.marker]), [false, []]);
    assert.deepEqual(told([], undefined), [false, []]);
    // the list written before what the receipts say, or not at all
    assert.deepEqual(told([first, second, third], [first.marker]), [true, []]);
    assert.deepEqual(told([first], undefined), [true, []]);
    // one missing before one that is there
    assert.equal(told([first, third], [third.marker])[0], true);
    // the last ones made while the round was written
    assert.deepEqual(told([first], [third.marker]), [false, [second, third]]);
    // never answered: ids this program does not know, after all it knows
    const { sent: last } = send({}, false);
    assert.deepEqual(told([first, second, third], [third.receipt + 40]), [false, [last]]);
    assert.deepEqual(told([first, second, third], [third.marker]), [false, []]);
  });

  it('what the hub lost of what was added to a value', () => {
    // value: what the program had after; what: made (its receipt there), lost, part (there without its receipt)
    const add = (added, value, what) => ({ added, value, made: what === 'made', inPart: what === 'part', running: what === 'running' });
    const last = (all) => all[all.length - 1].value;
    for (const [what, all, theirs, cut, lost] of [
      ['the receipts tell', [add(1, 11, 'made'), add(2, 13, 'lost'), add(3, 16, 'lost')], 11, false, 5],
      ['the value of here by chance: another program added as much', [add(1, 11, 'made'), add(2, 13, 'lost')], 13, false, 2],
      ['there in part, the value has it', [add(1, 11, 'made'), add(2, 13, 'part')], 13, false, 0],
      ['there in part, with what another program added', [add(1, 11, 'made'), add(2, 13, 'part')], 15, false, 0],
      ['there in part, the value from before', [add(1, 11, 'made'), add(2, 13, 'part')], 11, false, 2],
      ['cut: the receipt there, the value from before', [add(1, 11, 'made'), add(2, 13, 'made'), add(3, 16, 'made')], 11, true, 5],
      ['cut: some of its models there, the value from before with the additions of another program', [add(1, 11, 'made'), add(2, 13, 'part')], 14, true, 2],
      ['not cut: the receipt there, a value below (another program took off it)', [add(1, 11, 'made'), add(2, 13, 'made')], 5, false, 0],
      ['several blocks, the receipts there, the very value from before', [add(1, 11, 'made'), add(2, 13, 'made'), add(3, 16, 'made')], 11, 'large', 5],
      ['several blocks, a value below by itself', [add(1, 11, 'made'), add(2, 13, 'made')], 9, 'large', 0],
      ['cut, additions below 0, alone', [add(5, 15, 'made'), add(-3, 12, 'made')], 15, true, -3],
    ]) {
      assert.equal(lostOf(all, theirs, last(all), cut === true, cut === 'large'), lost, what);
    }
    // nobody else adds: the hub may have saved the value of the request it was running, and not the receipt
    for (const [what, all, theirs, lost] of [
      ['the value there, not its receipt', [add(1, 1, 'running')], 1, 0],
      ['the value there, the receipt of the one before neither', [add(1, 11, 'made'), add(2, 13, 'lost'), add(3, 16, 'running')], 16, 0],
      ['none there', [add(1, 11, 'made'), add(2, 13, 'running')], 11, 2],
      ['a value it did not give', [add(1, 11, 'made'), add(2, 13, 'running')], 14, 2],
      ['another program added in between', [add(1, 11, 'made'), add(2, 23, 'running')], 23, 2],
      ['answered: the receipts tell', [add(1, 11, 'made'), add(2, 13, 'lost')], 13, 2],
    ]) {
      assert.equal(lostOf(all, theirs, last(all), false, false, true), lost, what);
    }
    // the hub adds in decimal, the program in binary: 0.2 + 0.1 is 0.3 there, 0.30000000000000004 here
    const tenth = 0.2 + 0.1;
    for (const [what, all, theirs, cut, lost] of [
      ['decimals: the value there, not its receipt', [add(0.1, tenth, 'running')], 0.3, false, 0],
      ['decimals: the value there, the one before neither', [add(0.1, tenth, 'lost'), add(0.1, tenth + 0.1, 'running')], 0.4, false, 0],
      ['decimals: not there', [add(0.1, tenth, 'running')], 0.2, false, 0.1],
      ['decimals: there in part, the value has it', [add(0.1, tenth, 'part')], 0.3, false, 0],
      ['decimals, cut: the receipt there, and the value', [add(0.1, tenth, 'made')], 0.3, true, 0],
      ['decimals, cut: the receipt there, not the value', [add(0.1, tenth, 'made')], 0.2, true, 0.1],
      ['a small one added to a large one, not there', [add(1e-9, 1000 + 1e-9, 'running')], 1000, false, 1e-9],
      ['1 added to a very large one, not there', [add(1, 1e15 + 1, 'running')], 1e15, false, 1],
    ]) {
      assert.equal(lostOf(all, theirs, last(all), cut, false, !cut), lost, what);
    }
  });

  it('a part of the new models of a request there: what it added is there when the list names it only', () => {
    const sent = (fresh = true) => ({ fresh, created: [{ _server_id: 4 }, { _server_id: 8 }] });
    const large = sent();
    assert.equal(brokenOff(large, { there: new Set([4]), during: new Set() }), true, 'not named');
    assert.equal(brokenOff(large, { there: new Set([4]), during: new Set([large]) }), false, 'named: the values were written after it');
    assert.equal(brokenOff(large, { there: new Set([4, 8]), during: new Set() }), false, 'all there: the value tells');
    assert.equal(brokenOff(sent(false), { there: new Set([4]), during: new Set() }), false, 'a receipt used again: the list says nothing');
  });

  it('a request never answered, lost, after one whose list has the length of its own: lost, not made with other models', () => {
    for (const [before, created] of [[[500], []], [[500, 504, 508], [101, 105]], [[500, 504], [101]]]) {
      ledger = new HubLedger();
      ledger.supply(newTmp);
      ledger.made(tmp + 1, 400);
      const first = send({});
      // this one takes the receipt of the first again: the list ends with a model of the program
      now += REUSE + 1000;
      const second = send({ created: models(...before) });
      assert.equal(second.sent.fresh, false);
      now += 1000;
      const { sent } = send({ created: models(...created) }, false);
      assert.equal(sent.fresh, true);
      // values of the program, or receipts of other programs, all after the last one
      for (const value of [21.5, second.sent.number, sent.number + 1]) {
        const receipts = new Map([[first.sent.receipt, second.sent.number]]);
        for (const id of ledger.freshReceipts(sent, before)) receipts.set(id, value);
        assert.equal(ledger.fates({ receipts, items: before, readable: true }).fates.get(sent), 'lost', `${before.length} models before, ${created.length} here, value ${value}`);
      }
    }
  });

  it('a receipt serves again after several rounds of the hub only', () => {
    // (the hub writes a value as it is when it writes it: taken again at once, a receipt would be there without the
    // changes of its second request)
    assert.ok(REUSE >= 2000, `${REUSE} ms: the hub writes its database every 500 ms`);
    const first = send({});
    for (let i = 0; i < 4; i++) {
      now += REUSE / 5;
      assert.equal(send({}).sent.fresh, true, `${(i + 1) * REUSE / 5} ms after`);
    }
    now += REUSE / 5;
    const again = send({});
    assert.equal(again.sent.fresh, false);
    assert.equal(again.sent.receipt, first.sent.receipt);
  });

  it('nothing refers to a receipt: a round of the hub would write it with that, before the changes of its request', () => {
    // (and the garbage collector of the hub frees what was linked, then taken out)
    const linked = new Set();
    const receipts = new Set();
    for (let i = 0; i < 40; i++) {
      now += REUSE / 10;
      const { sent, text } = send({ created: models(...(i % 3 ? [101 + 4 * i] : [])) });
      if (sent.fresh) receipts.add(/N \d+ Val N (\d+) Val/.exec(text)[1]);
      receipts.add(String(sent.receipt));
      for (const [, ids] of text.matchAll(/C 400 (\S+)/g)) ids.split(',').forEach((id) => linked.add(id));
    }
    assert.ok(linked.size > 10);
    assert.deepEqual([...receipts].filter((id) => linked.has(id)), []);
  });

  it('two connections do not count the same numbers', () => {
    const other = new HubLedger();
    assert.notEqual(other.sending(what({}), newTmp).sent.number, send({}).sent.number);
  });

  it('a long run: what is kept and the values made on the hub stay few', () => {
    let made = 0;
    for (let i = 0; i < 20000; i++) {
      now += 100;
      const { sent } = send({ batch: i + 1, created: models(9), taken: models(12) });
      if (sent.fresh) made++;
      ledger.forget(now - 5000);
    }
    const window = REUSE / 100 + 2;
    assert.ok(ledger.sent.length <= window, `${ledger.sent.length} requests kept`);
    assert.ok(made <= window, `${made} values made on the hub`);
    assert.ok(ledger.receipts().length <= window);
    // the hub has the ones forgotten
    assert.equal(ledger.past, 20000 - ledger.sent.length);
    // one never answered is kept, and what follows it
    const { sent } = send({}, false);
    now += 60000;
    ledger.forget(now - 5000);
    assert.deepEqual(ledger.sent, [sent]);
  });
});

describe('the ledger on a hub that collects its garbage', { skip: skipBefore('4.7.1') }, () => {
  it('the items of a list written in many requests are there when the list names them', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-ledger-'));
    const hub = new Hub(dir, await freePort(), await freePort());
    const { receipts, max_batch_size } = FileSystem;
    const { warn } = console;
    const warned = [];
    console.warn = (text) => warned.push(text);
    let conn;
    try {
      // a collection every second: what nothing holds is freed by the second one
      await hub.start({}, ['-g', '* * * * * *']);
      FileSystem.receipts = 'always';
      const address = `http://168:${hub.password}@127.0.0.1:${hub.port}/`;
      conn = spinalCore.connect(address);
      const root = new Model({ list: new Lst() });
      await new Promise((resolve, reject) => spinalCore.store(conn, root, '/ledger', resolve, reject));
      const idle = async () => {
        for (let quiet = 0; quiet < 10; quiet++) {
          await sleep(50);
          if (FileSystem.hasPendingChanges() || FileSystem._sending_data) quiet = 0;
        }
      };
      await idle();
      FileSystem.max_batch_size = 4000;
      conn._axiosInst.interceptors.request.use(async (config) => (config.method === 'post' ? sleep(150).then(() => config) : config));
      const before = conn._hub.constructor.batches;
      for (let n = 0; n < 4000; n++) root.list.push(new Model({ n }));
      await idle();
      assert.ok(conn._hub.constructor.batches - before > 25, `${conn._hub.constructor.batches - before} requests`);
      assert.equal(root.list.length, 4000);
      // (a program of its own reads what the hub has)
      const read = `const { spinalCore } = require(${JSON.stringify(path.join(__dirname, '..'))});
        spinalCore.load(spinalCore.connect(process.env.HUB), '/ledger', (root) => {
          process.stdout.write('ITEMS ' + root.list.length);
          process.exit(0);
        }, () => process.exit(1));`;
      const other = require('child_process').spawnSync(process.execPath, ['-e', read], { env: { ...process.env, HUB: address }, encoding: 'utf8', timeout: 30000 });
      assert.match(other.stdout, /ITEMS 4000$/);
      const { ledger } = conn._hub;
      assert.deepEqual([ledger.holds, ledger.emptied.length > 10], [[], true], 'the ledger still holds the models');
      // the next one uses the same lists, and the hub sends none of them back
      const { length } = ledger.emptied;
      for (let n = 0; n < 1000; n++) root.list.push(new Model({ n }));
      await idle();
      assert.equal(ledger.emptied.length, length);
      assert.deepEqual(warned, []);
    } finally {
      Object.assign(FileSystem, { receipts, max_batch_size });
      console.warn = warn;
      if (conn) conn.close();
      await hub.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('what is known to be on the hub is forgotten as the program goes on', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-ledger-'));
    const hub = new Hub(dir, await freePort(), await freePort());
    const { receipts, replay_window } = FileSystem;
    let conn;
    t.after(async () => {
      Object.assign(FileSystem, { receipts, replay_window });
      if (conn) conn.close();
      await hub.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    await hub.start();
    FileSystem.receipts = 'always';
    FileSystem.replay_window = 1000;
    conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
    const root = new Model({ v: 0 });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/ledger', resolve, reject));
    const { ledger } = conn._hub;
    let most = 0;
    let requests = 0;
    for (const end = Date.now() + 5000; Date.now() < end; requests++) {
      root.v.add(1);
      FileSystem._have_model_changed_debounced.flush();
      FileSystem._send_data_to_hub_debounced.flush();
      await sleep(20);
      while (FileSystem.hasPendingChanges() || FileSystem._sending_data) await sleep(1);
      const old = ledger.sent.filter((sent) => sent.answered && sent.at < Date.now() - 2500);
      most = Math.max(most, old.length);
    }
    assert.ok(requests > 50, `${requests} requests`);
    assert.equal(most, 0, 'requests answered long before that are still kept');
    assert.ok(ledger.past > 0);
  });

  it('the receipts that serve are there after several collections', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-ledger-'));
    const hub = new Hub(dir, await freePort(), await freePort());
    const { receipts } = FileSystem;
    let conn;
    try {
      // a collection every second
      await hub.start({}, ['-g', '* * * * * *']);
      FileSystem.receipts = 'always';
      conn = spinalCore.connect(`http://168:${hub.password}@127.0.0.1:${hub.port}/`);
      const root = new Model({ v: 0 });
      await new Promise((resolve, reject) => spinalCore.store(conn, root, '/ledger', resolve, reject));
      const { ledger } = conn._hub;
      let again = 0;
      for (const end = Date.now() + 12000; Date.now() < end; await sleep(100)) {
        root.v.add(1);
        if (ledger.sent.some((sent) => !sent.fresh)) again++;
      }
      while (FileSystem.hasPendingChanges() || FileSystem._sending_data) await sleep(50);
      assert.ok(again > 0, 'no receipt served again');
      const collections = fs.readFileSync(path.join(dir, 'hub.log'), 'utf8').match(/garbageCollector end/g) || [];
      assert.ok(collections.length >= 6, `${collections.length} collections`);
      const ask = (body) => conn._hub.request('post', '', body, 5000, undefined, undefined, 5000, true).then(readAside);
      const asked = ledger.sent.filter((sent) => sent.receipt !== undefined);
      const { session } = await ask(`U 168 ${hub.password} S 0 E `);
      const { values } = await ask(`s ${session} ${ledger.receipts().map((id) => `l ${id} ${id} `).join('')}E `);
      assert.ok(asked.length > 3, `${asked.length} requests`);
      assert.deepEqual(asked.filter((sent) => !(values.get(sent.receipt) >= sent.number)).map((sent) => sent.number), [], `receipts missing on the hub, of ${asked.length} requests`);
    } finally {
      FileSystem.receipts = receipts;
      if (conn) conn.close();
      await hub.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
