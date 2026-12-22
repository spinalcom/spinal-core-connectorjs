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
const C = require('..');
const { FileSystem } = C;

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
  it('a program that replaced the debounce of the requests by its own function keeps its delay', async () => {
    await counting(async (fs, sent) => {
      const own = FileSystem._send_data_to_hub_debounced;
      let calls = 0;
      FileSystem._send_data_to_hub_debounced = () => void calls++;
      try {
        void fs.load_ptr(0x7f4b00004000).catch(() => undefined);
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(calls, 2, 'planned by _send_chan and by send, nothing thrown after the task');
        assert.equal(sent.length, 0);
      } finally {
        FileSystem._send_data_to_hub_debounced = own;
        fs._data_to_send = '';
      }
    });
  });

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
      void fs.load_right(0x7f4b00002000).catch(() => undefined);
      await sleep(40);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].data.split(' l ').length + sent[0].data.split(' L ').length + sent[0].data.split(' r ').length, 54);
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
