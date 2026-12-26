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
// told from the receipts and the list that hub has; how much is kept. No hub needed.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { HubLedger, REUSE } = require('../dist/FileSystem/HubLedger');

describe('the ledger of a connection', () => {
  const realNow = Date.now;
  let now;
  let tmp;
  let ledger;
  const newTmp = () => (tmp += 4) + 1;
  const what = (options) => ({ created: [], taken: [], wrote: [], nodeOps: [], commands: '', batch: 0, ...options });
  const models = (...ids) => ids.map((id) => ({ _server_id: id }));
  /** a request that leaves; answered: the hub gave the id of its new receipt */
  let nextId;
  const send = (options, answered = true) => {
    const { sent, text } = ledger.sending(what(options), newTmp);
    if (answered) {
      if (sent.fresh) ledger.made(Number(/N (\d+) Val/.exec(text)[1]), (nextId += 4));
      sent.answered = true;
      sent.at = now;
    }
    return { sent, text };
  };
  const inMemory = new Set();
  beforeEach(() => {
    now = 1e6;
    tmp = 0;
    nextId = 1000;
    Date.now = () => now;
    inMemory.clear();
    ledger = new HubLedger((id) => inMemory.has(id));
    ledger.supply(newTmp);
    ledger.made(tmp + 1, 400);
  });
  afterEach(() => (Date.now = realNow));

  it('a request never answered, made: its receipt holds its number, and its models get their ids', () => {
    send({});
    now += 1000;
    const { sent } = send({ created: models(101, 105) }, false);
    const items = [500, 504, 508];
    assert.equal(ledger.freshReceipt(sent, items), 508);
    const { fates, ids } = ledger.fates({ receipts: new Map([[1004, 1], [508, sent.number]]), items, readable: true });
    assert.equal(fates.get(sent), 'made');
    assert.deepEqual(ids.get(sent), [500, 504]);
  });

  it('a request never answered, lost, after one whose list has the length of its own: lost, not made with other models', () => {
    for (const [before, created] of [[[500], []], [[500, 504, 508], [101, 105]], [[500, 504], [101]]]) {
      ledger = new HubLedger((id) => inMemory.has(id));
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
      const receipts = new Map([[first.sent.receipt, second.sent.number]]);
      const items = before;
      // the last one is a number of the program, whatever its value: not in memory (dropped since), or there
      for (const value of [21.5, second.sent.number, sent.number + 1]) {
        const told = { receipts: new Map(receipts), items, readable: true };
        const fresh = ledger.freshReceipt(sent, items);
        if (fresh !== undefined) told.receipts.set(fresh, value);
        assert.equal(ledger.fates(told).fates.get(sent), 'lost', `${before.length} models before, ${created.length} here, value ${value}`);
      }
      inMemory.add(before[before.length - 1]);
      assert.equal(ledger.freshReceipt(sent, items), undefined);
      inMemory.clear();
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
