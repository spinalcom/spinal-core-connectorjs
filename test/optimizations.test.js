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


// The optimizations of 2026-12 (plan of the review of 2026-12-22, lot 2), without a hub. Runs the built dist.

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const C = require('..');
const { FileSystem, ModelTable } = C;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
after(() => FileSystem._objects_to_send.clear());

function register(inst) {
  let k = 0;
  while (FileSystem._insts[k] !== undefined) k++;
  FileSystem._insts[k] = inst;
  return k;
}

/** runs f with a connection that counts its requests instead of sending them */
async function counting(f) {
  const sent = [];
  const fs = Object.create(FileSystem.prototype);
  fs._data_to_send = '';
  fs._hub = { acceptsChanges: () => false, isDeferring: () => false, isClosed: () => false };
  fs._send_data_to_hub_instance = () => {
    if (fs._data_to_send.length > 0) sent.push({ at: Date.now(), data: fs._data_to_send });
    fs._data_to_send = '';
    return Promise.resolve();
  };
  const k = register(fs);
  try {
    await f(fs, sent);
  } finally {
    FileSystem._send_data_to_hub_debounced.cancel();
    delete FileSystem._insts[k];
  }
}

describe('what the program asks the hub leaves after the current task', () => {
  it('a load leaves without waiting send_delay (20 ms per load, for a program loading one model after the other)', async () => {
    await counting(async (fs, sent) => {
      const started = Date.now();
      const id = 0x7f4b00000010;
      void fs.load_ptr(id).catch(() => undefined);
      assert.equal(sent.length, 0, 'not inside the call');
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(sent.length, 1);
      assert.match(sent[0].data, new RegExp(`^l \\d+ ${id} $`));
      assert.ok(sent[0].at - started < 15, `left after ${sent[0].at - started} ms`);
    });
  });

  it('the loads asked in the same task, awaits included, leave in one request', async () => {
    await counting(async (fs, sent) => {
      for (let i = 0; i < 50; i++) {
        void fs.load_ptr(0x7f4b00001000 + 16 * i).catch(() => undefined);
        await Promise.resolve();
      }
      void fs.load('/a').catch(() => undefined);
      void fs.load_ptrs([0x7f4b00002000, 0x7f4b00002010]);
      await sleep(40);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].data.split(' l ').length + sent[0].data.split(' L ').length, 54);
    });
  });

  it('a command that asks nothing (send) still waits send_delay, and send_asks_now false gives the loads the same wait', async () => {
    await counting(async (fs, sent) => {
      const started = Date.now();
      fs.send('E ');
      await sleep(5);
      assert.equal(sent.length, 0);
      await sleep(40);
      assert.equal(sent.length, 1);
      assert.ok(sent[0].at - started >= 19, `left after ${sent[0].at - started} ms`);
      FileSystem.send_asks_now = false;
      try {
        const again = Date.now();
        void fs.load_ptr(0x7f4b00003000).catch(() => undefined);
        await sleep(5);
        assert.equal(sent.length, 1);
        await sleep(40);
        assert.equal(sent.length, 2);
        assert.ok(sent[1].at - again >= 19);
      } finally {
        FileSystem.send_asks_now = true;
      }
    });
  });
});

describe('the table of the models, by id', () => {
  // ids as the hubs give them: counted by 4 from 2^47, addresses (multiples of 16), small ones, and ids that are no
  // multiple of 4 (none comes from a hub: they must still be kept apart)
  const ids = [];
  for (let k = 0; k < 2000; k++) ids.push(2 ** 47 + 4 * k);
  for (let k = 0; k < 2000; k++) ids.push(0x7f4a12340000 + 16 * k * 977);
  // around the end of a group of ids (2^32), and of the former ones (2^34)
  for (const edge of [2 ** 32, 2 ** 34, 2 ** 47 + 2 ** 32, 2 ** 47 + 2 ** 34, 3 * 2 ** 34]) {
    for (let d = -64; d <= 64; d += 4) ids.push(edge + d);
  }
  ids.push(4, 8, 12, 16, 2 ** 31, 2 ** 31 + 4, 2 ** 53 - 4, 2 ** 53 - 8, 2 ** 52);
  ids.push(2 ** 47 + 1, 2 ** 47 + 2, 2 ** 47 + 3, 2 ** 47 + 5, 17, 2 ** 32 + 6);

  it('keeps each id apart, whatever its step: set, get, has, delete, forEach, as an object', () => {
    const table = new ModelTable();
    const models = new Map();
    for (const id of ids) {
      if (models.has(id)) continue;
      const model = { id };
      models.set(id, model);
      table.set(id, model);
    }
    assert.equal(table.count(), models.size);
    for (const [id, model] of models) {
      assert.equal(table.get(id), model, String(id));
      assert.equal(table.get(String(id)), model);
      assert.equal(table.has(id), true);
    }
    for (const id of [2 ** 47 - 4, 2 ** 47 + 8000, 20, 2 ** 47 + 6, 0x7f4a12340000 + 8]) {
      assert.equal(table.get(id), undefined, String(id));
      assert.equal(table.has(id), false);
    }
    const seen = new Map();
    table.forEach((model, id) => seen.set(id, model));
    assert.equal(seen.size, models.size);
    for (const [id, model] of models) assert.equal(seen.get(id), model, String(id));
    const object = table.asObject();
    assert.equal(object[2 ** 47 + 4], models.get(2 ** 47 + 4));
    assert.equal(Object.keys(object).length, models.size);
    // every other one removed: the others stay
    let k = 0;
    for (const id of models.keys()) if (k++ % 2 === 0) assert.equal(table.delete(id), true);
    k = 0;
    for (const [id, model] of models) assert.equal(table.get(id), k++ % 2 === 0 ? undefined : model, String(id));
    assert.equal(table.count(), Math.floor(models.size / 2));
  });

  it('an id counted by 4 costs no more memory than an address (41 bytes per model against 29: its key was a fraction)', () => {
    const script = `
      const { ModelTable } = require(${JSON.stringify(require.resolve('..'))});
      const heap = () => { global.gc(); global.gc(); return process.memoryUsage().heapUsed; };
      const filler = {};
      const out = [];
      for (const step of [4, 16]) {
        const table = new ModelTable();
        const before = heap();
        for (let k = 0; k < 400000; k++) table.set(2 ** 47 + step * k, filler);
        out.push((heap() - before) / table.count());
        if (table.get(2 ** 47 + step * 1234) !== filler) throw new Error('lost');
      }
      console.log(JSON.stringify(out));`;
    const [by4, by16] = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', script], { encoding: 'utf8' }));
    assert.ok(by4 < by16 * 1.1, `${by4.toFixed(1)} bytes per id counted by 4, ${by16.toFixed(1)} per address`);
  });
});
