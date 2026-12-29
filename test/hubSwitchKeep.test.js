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

// What becomes of each change when the writer of a pair changes (SpinalHub 4.8.0), one case at a time: made and
// answered, made and never answered, answered and lost (the hub was killed before it reached the others), never made;
// alone, or with a newer change of another program on the hub that took over. The program is this process: its
// requests are held at the moment wanted, and an answer can be lost on its way.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Lst, Val, Ptr, TimeSeries } = require('..');
const { GraphNode, graph } = require('../graph');
const { HubPair, skip } = require('./hubPair');
const { sleep, until } = require('./realHub');

describe('each change through a change of writer', { skip, timeout: 900000 }, () => {
  let dir, pair, conn, root, top;
  // the requests of the program are held while closed; loseAnswers: the hub runs them, the program gets no answer
  const gate = { closed: false, loseAnswers: false, lost: 0, waiting: [] };
  const open = () => {
    gate.closed = false;
    gate.loseAnswers = false;
    gate.waiting.splice(0).forEach((resolve) => resolve());
  };
  const pass = async (config) => {
    while (gate.closed) await new Promise((resolve) => gate.waiting.push(resolve));
    return config;
  };
  const realExit = process.exit;
  const exits = [];
  const idle = () =>
    until(() => !FileSystem.hasPendingChanges() && !FileSystem._sending_data && conn._data_to_send.length === 0 && conn.getConnectionStatus().state === 'connected' &&
      graph._internals.queue.length === 0 && graph._internals.flying.length === 0, 60000);
  const flush = () => (FileSystem._have_model_changed_debounced.flush(), FileSystem._send_data_to_hub_debounced.flush());

  before(async () => {
    process.exit = (code) => void exits.push(code);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-keep-'));
    pair = new HubPair(path.join(dir, 'pair'), 3, ['--graph-native']);
    await pair.start();
    conn = spinalCore.connect(pair.addresses());
    conn._axiosInst.interceptors.request.use(pass);
    conn._axiosInst.interceptors.response.use((response) => {
      if (!gate.loseAnswers || response.config.method !== 'post') return response;
      gate.lost++;
      // nothing more leaves: the same request again would be answered
      gate.closed = true;
      return Promise.reject(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
    });
    const make = conn._make_axios;
    conn._make_axios = function (headers) {
      const instance = make.call(this, headers);
      instance.interceptors.request.use(pass);
      return instance;
    };
    root = new Model({ a: 0, b: 0, sum: 0, list: new Lst(), attrs: new Model({ first: 1 }), alone: new Lst([0, 0, 0, 0, 0, 0, 0]), stay: 'x' });
    await new Promise((resolve, reject) => spinalCore.store(conn, root, '/keep', resolve, reject));
    top = new GraphNode({ id: 'top', name: 'top' });
    await new Promise((resolve, reject) => spinalCore.store(conn, top, '/top', resolve, reject));
    assert.ok(await idle());
    // the receipts of the session are in the database
    await sleep(2500);
  });
  after(async () => {
    open();
    if (conn) conn.close();
    if (pair) await pair.stop();
    process.exit = realExit;
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(exits, [], 'the connection gave up');
  });

  /**
   * one change of writer: change() is made and sent. how: 'answered' (the hub had time to give it to the others),
   * 'unanswered' (the same, the answer lost), 'lost' (answered, the hub killed at once), 'neither' (the answer lost and
   * the hub killed at once). then(): another program, on the hub that took over, before this one is back. Gives what
   * the connection says of it. several: the change takes several requests, the last ones may not have left
   */
  async function through(how, change, then, several = false) {
    for (let turn = 0; ; turn++) {
      await pair.inStep();
      assert.ok(await idle(), JSON.stringify(conn.getConnectionStatus()));
      await sleep(1200);
      const writer = await pair.writer();
      const lost = gate.lost;
      gate.loseAnswers = how === 'unanswered' || how === 'neither';
      const undo = await change(turn);
      flush();
      if (gate.loseAnswers) assert.ok(await until(() => gate.lost > lost, 5000), 'the request did not leave');
      else assert.ok(await idle());
      if (how === 'lost' || how === 'neither') await writer.kill();
      gate.closed = true;
      if (how === 'answered' || how === 'unanswered') {
        await sleep(1500);
        await pair.killWriter();
      } else await pair.writer(writer);
      if (then) await then();
      const before = conn.getConnectionStatus();
      open();
      assert.ok(await until(() => conn.getConnectionStatus().switches > before.switches, 20000), 'the program did not move');
      assert.ok(await idle(), JSON.stringify(conn.getConnectionStatus()));
      await sleep(300);
      assert.ok(await idle());
      writer.start();
      const { lastSwitch } = conn.getConnectionStatus();
      const want = how === 'lost' || how === 'neither' ? 'lost' : 'made';
      if (lastSwitch[want] > 0 && (want === 'lost' || several || lastSwitch.lost === 0)) return { ...lastSwitch, turn };
      // (killed at once, and written before all the same: a round of the hub ran in between)
      assert.ok(want === 'lost' && turn < 6, `${how}: ${JSON.stringify(lastSwitch)}`);
      if (typeof undo === 'function') undo();
    }
  }
  const number = async (model) => Number((await pair.read([model._server_id])).get(model._server_id));
  const list = async () => {
    const items = await pair.items(root.list._server_id);
    const values = await pair.read(items);
    return items.map((id) => Number(values.get(id)));
  };
  let next = 100;
  const both = async (model, want, what) => {
    assert.equal(await number(model), want, `${what}: on the hub`);
    assert.ok(await until(() => model.get() === want, 5000), `${what}: ${model.get()} here, ${want} expected`);
  };

  it('a value answered and made: not sent again', async () => {
    const v = ++next;
    await through('answered', () => root.a.set(v));
    await both(root.a, v, 'a');
  });
  it('a value made, that another program put back to what it was before: stays as the other put it', async () => {
    const before = root.a.get();
    await through('answered', () => root.a.set(++next), () => pair.post(`C ${root.a._server_id} ${before} `));
    await both(root.a, before, 'a');
  });
  it('a value made and never answered, put back by another program: stays as the other put it', async () => {
    const before = root.a.get();
    await through('unanswered', () => root.a.set(++next), () => pair.post(`C ${root.a._server_id} ${before} `));
    await both(root.a, before, 'a');
  });
  it('a value answered and lost: sent again', async () => {
    await through('lost', () => root.a.set(++next));
    await both(root.a, next, 'a');
  });
  it('a value answered and lost, changed since by another program: the newer one stays', async () => {
    // (another value at each turn: put back to the one from before, it cannot be told from the change being lost)
    let theirs = 6;
    await through('lost', () => root.a.set(++next), () => pair.post(`C ${root.a._server_id} ${++theirs} `));
    await both(root.a, theirs, 'a');
  });
  it('an add made and never answered: once; answered and lost, or neither: made again, on what the others added', async () => {
    let want = root.sum.get();
    await through('unanswered', () => root.sum.add(1), () => pair.post(`C ${root.sum._server_id} ${want + 1 + 10} `));
    want += 11;
    await both(root.sum, want, 'unanswered');
    let turns = await through('lost', () => root.sum.add(1), async () => pair.post(`C ${root.sum._server_id} ${(await number(root.sum)) + 10} `));
    want += turns.turn * 11 + 11;
    await both(root.sum, want, 'lost');
    turns = await through('neither', () => root.sum.add(1));
    want += turns.turn + 1;
    await both(root.sum, want, 'neither');
  });
  it('add() never answered and lost, another program adds as much before this one is back: both count', async () => {
    // (another value at each turn: only this program added to it so far)
    const { turn } = await through('neither', (n) => root.alone[n].add(1), async () => {
      for (const value of root.alone) if (value.get() === 1 && (await number(value)) === 0) await pair.post(`I ${value._server_id} 1 `);
    });
    await both(root.alone[turn], 2, 'alone');
  });
  it('items pushed and taken out: once each, whatever became of the request; the ones of the others stay', async () => {
    const expected = [];
    root.list.push(new Val(1));
    root.list.push(new Val(2));
    expected.push(1, 2);
    assert.ok(await idle());
    let n = 10;
    for (const how of ['answered', 'unanswered', 'lost', 'neither']) {
      await through(how, () => {
        root.list.push(new Val(++n));
        expected.push(n);
      });
      assert.deepEqual(await list(), expected, `${how}, a push`);
      assert.deepEqual(root.list.get(), expected);
      // taken out here, put back by another program (another model of the same value would not be the same item)
      const item = root.list[root.list.length - 1];
      const removed = await through(how, () => {
        root.list.remove(item);
        // (the hub had time to write it: put back, and taken out once more)
        return () => root.list.push(item);
      }, how === 'unanswered' || how === 'answered' ? () => pair.post(`A ${root.list._server_id} ${item._server_id} `) : undefined);
      assert.ok(removed);
      expected.pop();
      if (how === 'unanswered' || how === 'answered') expected.push(item.get());
      assert.deepEqual((await list()).sort((a, b) => a - b), expected.slice().sort((a, b) => a - b), `${how}, a remove`);
    }
  });
  it('written by the hub without their receipt (it runs a request while it writes): a push and a remove once each', async () => {
    const [kept, dropped, gone] = [new Val(501), new Val(502), new Val(503)];
    root.add_attr('pool', new Lst([kept, dropped, gone]));
    root.list.push(gone);
    await through(
      'answered',
      async () => {
        // (a request before it, that the hub has with its receipt)
        root.a.set(next++);
        flush();
        assert.ok(await idle());
        root.list.push(kept);
        root.list.push(dropped);
        root.list.remove(gone);
      },
      async () => {
        // the receipt and the list of the ledger as they were before this request: they are for the next round
        const [before, last] = conn._hub.ledger.sent.slice(-2);
        assert.ok(last.receipt > 0 && before.marker > 0 && last.list > 0, JSON.stringify([before.marker, last.receipt, last.list]));
        await pair.post(`C ${last.receipt} 0 C ${last.list} ${before.marker} `);
        root.list.remove(dropped);
      },
      true
    );
    assert.equal(conn.getConnectionStatus().lastSwitch.lost, 1);
    const here = root.list.get();
    assert.deepEqual([kept, dropped, gone].map((item) => here.filter((v) => v === item.get()).length), [1, 0, 0], `in the program: ${here}`);
    assert.deepEqual(await list(), here, 'on the hub');
  });
  it('models created in the last second, linked by an attribute: made again with their content', async () => {
    for (const how of ['lost', 'neither', 'unanswered']) {
      let made;
      const status = await through(how, (turn) => {
        made = new Model({ v: ++next, name: `${how}${turn}` });
        root.attrs.add_attr(`${how}${turn}`, made);
      });
      if (how !== 'unanswered') assert.ok(status.created >= 3, JSON.stringify(status));
      assert.ok(made._server_id > 0 && made._server_id % 4 === 0);
      const attributes = (await pair.attributes([root.attrs._server_id])).get(root.attrs._server_id);
      assert.equal(attributes[`${how}${status.turn}`], made._server_id, how);
      assert.equal(attributes.first, root.attrs.first._server_id);
      await both(made.v, next, how);
      // followed again
      await pair.post(`C ${made.v._server_id} 5 `);
      await both(made.v, 5, `${how}, changed by another program`);
    }
  });
  it('attributes, one made and one lost: what another program took out of the first ones since stays out', async () => {
    for (let n = 0; ; n++) {
      const attrs = new Model({ first: 1 });
      root.attrs.add_attr(`both${n}`, attrs);
      flush();
      assert.ok(await idle());
      await sleep(1500);
      let theirs;
      const { turn, lost } = await through('lost', async () => {
        attrs.add_attr('one', new Val(1));
        flush();
        assert.ok(await idle());
        await sleep(1500);
        attrs.add_attr('two', new Val(2));
      }, async () => {
        await pair.post(`N 1 Val C 1 3 C ${attrs._server_id} first:${attrs.first._server_id},three:1 `);
      });
      const names = Object.keys((await pair.attributes([attrs._server_id])).get(attrs._server_id)).sort();
      // (written before the hub was killed the first times: another try)
      if (turn > 0) {
        assert.ok(n < 8, 'never at the first try');
        continue;
      }
      assert.deepEqual(names, ['first', 'three', 'two'], `${lost} lost`);
      assert.deepEqual([...attrs._attribute_names].sort(), names);
      break;
    }
  });
  it('a pointer that knows only the id of a model, both lost: it leads to the model made again', async () => {
    for (let n = 0; ; n++) {
      let target;
      let pointer;
      const status = await through('lost', async (turn) => {
        target = new Model({ v: ++next });
        root.attrs.add_attr(`target${n}_${turn}`, target);
        flush();
        await until(() => target._server_id > 0 && target._server_id % 4 === 0, 5000);
        target.was = target._server_id;
        pointer = new Ptr(target._server_id);
        assert.equal(pointer.data.model, undefined);
        root.attrs.add_attr(`pointer${n}_${turn}`, pointer);
      });
      assert.equal(Number((await pair.read([pointer._server_id])).get(pointer._server_id)), target._server_id);
      const loaded = await new Promise((resolve) => pointer.load(resolve));
      assert.equal(loaded.v.get(), target.v.get());
      if (status.created >= 3 && target._server_id !== target.was) break;
      assert.ok(n < 8, 'the two were never lost together');
    }
  });
  it('a value changed while the request that creates it is on its way, and once more, both lost: the last one', async () => {
    for (let n = 0; ; n++) {
      let made;
      const { lost } = await through('lost', async (turn) => {
        made = new Model({ v: 0 });
        root.attrs.add_attr(`early${n}_${turn}`, made);
        flush();
        made.v.set(1);
        // the creation reaches the database, the first change waits
        await sleep(0);
        gate.closed = true;
        await sleep(1500);
        open();
        assert.ok(await idle());
        made.v.set(2);
      });
      await both(made.v, 2, `${lost} lost`);
      if (lost > 1) break;
      assert.ok(n < 8, 'the two were never lost together');
    }
  });
  it('children of a node (K): each once, its promise answered; one taken out does not come back', async () => {
    const kids = async () => {
      const page = await graph.children(top, 'kids', { limit: 1000 });
      return page.nodes.map((node) => node.info.name.get()).sort();
    };
    const expected = [];
    for (const how of ['answered', 'unanswered', 'lost', 'neither']) {
      const answers = [];
      const { turn } = await through(how, (t) => {
        const kid = new GraphNode({ id: `${how}${t}`, name: `${how}${t}` });
        top[`_kid_${how}`] = kid;
        answers.push(top.addChildren('kids', [kid]).then((a) => a.status, (error) => `refused ${error.status}`));
        expected.push(`${how}${t}`);
      });
      for (const status of await Promise.all(answers)) assert.ok(status === 0 || status === 3, `${how}: ${status}`);
      assert.deepEqual(await kids(), expected.slice().sort(), `${how}, a child added (turn ${turn})`);
      const gone = expected.pop();
      const kid = top[`_kid_${how}`];
      let first = true;
      await through(how, () => {
        if (first) answers.push(top.removeChildren('kids', [kid]).then((a) => a.status, (error) => `refused ${error.status}`));
        else top.addChildren('kids', [new GraphNode({ id: `x${++next}`, name: `x${next}` })]), expected.push(`x${next}`);
        first = false;
      });
      assert.ok(!(await kids()).includes(gone), `${how}: a child taken out came back`);
      assert.deepEqual(await kids(), expected.slice().sort(), `${how}, a child taken out`);
    }
  });
  it('a command of the program that changes something (a share): lost, it is sent again', async () => {
    const sent = [];
    const id = conn._axiosInst.interceptors.request.use((config) => (sent.push(Buffer.from(config.data || '').toString('latin1')), config));
    await through('lost', () => {
      sent.length = 0;
      root.b.set(++next);
      conn.send(`C ${root.stay._server_id} y${next} `);
    });
    conn._axiosInst.interceptors.request.eject(id);
    assert.equal((await pair.read([root.stay._server_id])).get(root.stay._server_id), `y${next}`);
  });
  it('values of a time series (V), and many at once (B): each once, addMany is answered', async () => {
    const series = new TimeSeries(-1);
    const many = new TimeSeries(-1);
    root.attrs.add_attr('series', series);
    root.attrs.add_attr('many', many);
    assert.ok(await idle());
    await sleep(1500);
    const start = Date.now() - 3600000;
    const expected = [];
    let i = 0;
    for (const how of ['answered', 'unanswered', 'lost', 'neither']) {
      const results = [];
      await through(how, () => {
        const at = { date: start + 1000 * ++i, value: i };
        expected.push(at);
        series.add([at]).catch(() => undefined);
        results.push(TimeSeries.addMany([{ series: many, values: [at] }]));
      }, undefined, true);
      for (const result of results) assert.equal((await result)[0].error, undefined, how);
      for (const [name, ts] of [['V', series], ['B', many]]) {
        assert.deepEqual((await ts.range(0, Date.now())).values.map((v) => [v.date, v.value]), expected.map((v) => [v.date, v.value]), `${how}, ${name}`);
      }
    }
  });
  it('what was answered more than 2 s before a kill is on the hub that takes over, before the program is back', async () => {
    for (let round = 0; round < 3; round++) {
      await pair.inStep();
      assert.ok(await idle());
      // changes all along, the kill in the middle
      const answered = [];
      let stop = false;
      const work = (async () => {
        while (!stop) {
          root.b.set(++next);
          root.list.push(new Val(next));
          flush();
          await idle();
          answered.push([Date.now(), next]);
          await sleep(20);
        }
      })();
      await sleep(3500);
      const at = Date.now();
      gate.closed = true;
      stop = true;
      const { from } = await pair.killWriter();
      const had = answered.filter(([t]) => t < at - 2000).map(([, v]) => v);
      assert.ok(had.length > 10);
      const [value] = (await pair.read([root.b._server_id])).values();
      assert.ok(Number(value) >= had[had.length - 1], `${value}, ${had[had.length - 1]} was answered`);
      const items = new Set(await list());
      assert.deepEqual(had.filter((v) => !items.has(v)), []);
      open();
      await work;
      assert.ok(await idle());
      await sleep(500);
      assert.deepEqual([...answered.map(([, v]) => v)].filter((v) => !root.list.get().includes(v)), []);
      const after = await list();
      assert.equal(after.length, new Set(after).size);
      from.start();
    }
  });
});
