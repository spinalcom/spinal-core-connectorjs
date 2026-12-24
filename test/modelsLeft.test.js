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

// The models in memory when a connection closes, without a hub (2026-12-24, /etc/Status frozen after a second
// connect). FileSystem._models is one table for the program: a model loaded through a connection that closed was given
// by a later load_ptr without asking the hub, which followed it for no session. The connections to the same hub load
// them back; staleModels.test.js has the same with a real hub. Its own file: the program uses one hub until the last
// test (with several, nothing is loaded back on its own). Runs the built dist.

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Ptr } = require('..');
const HC = require('../dist/FileSystem/HubConnection');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PORT = 7003;

// applies answers of the hub, without one
const applier = Object.create(FileSystem.prototype);
const apply = (...lines) =>
  applier.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
let lastId = 0x7f4b00000000;
/** n Val the hub sent */
function hubVals(n) {
  const ids = Array.from({ length: n }, () => (lastId += 16));
  apply(...ids.map((id) => `_w(${id},"Val");`));
  return ids.map((id) => FileSystem._models.get(id));
}

const quietly = async (f) => {
  const [log, warn] = [console.log, console.warn];
  const warned = [];
  console.log = () => undefined;
  console.warn = (...args) => warned.push(args.join(' '));
  try {
    await f(warned);
  } finally {
    [console.log, console.warn] = [log, warn];
  }
};

/**
 * a connection to the hub at port that sends nothing (its session open when session is given), whose resyncs are
 * recorded; the hub answers every load back at once
 */
function connection(session, port = PORT) {
  const fs = Object.create(FileSystem.prototype);
  Object.assign(fs, { _protocol: 'http:', _url: '127.0.0.1', _port: port, _home_dir: '/', _data_to_send: '' });
  fs._session_num = session === undefined ? -2 : session;
  fs._hub_version = [4, 8, 0];
  fs._hub_features = [];
  fs._waiting_shares = [];
  fs._hub = new HC.HubConnection(fs, 'u', 'p');
  let k = 0;
  while (FileSystem._insts[k] !== undefined) k++;
  FileSystem._insts[k] = fs;
  fs._num_inst = k;
  fs.resyncs = [];
  const resync = fs._hub.resync.bind(fs._hub);
  fs._hub.resync = (generation, why) => {
    fs.resyncs.push(why);
    return resync(generation, why);
  };
  fs._hub.loadBack = (ids) => Promise.resolve(ids.map(() => true));
  return fs;
}
/** fs sends a command that makes the hub follow a model for its session (a load by id) */
const asks = (fs) => fs.send(`l 0 ${(lastId += 16)} `);
const close = (fs) => {
  fs._hub.close();
  delete FileSystem._insts[fs._num_inst];
};

describe('the models in memory when a connection closes', () => {
  const saved = [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced];
  const quiet = Object.assign(() => undefined, { cancel() {}, flush() {} });
  FileSystem._have_model_changed_debounced = quiet;
  FileSystem._send_data_to_hub_debounced = quiet;
  after(() => {
    [FileSystem._have_model_changed_debounced, FileSystem._send_data_to_hub_debounced] = saved;
    FileSystem._objects_to_send.clear();
  });

  it('another open connection to the hub loads them back at once', () =>
    quietly(async () => {
      hubVals(3);
      const a = connection('sa');
      asks(a);
      const b = connection('sb');
      await sleep(0);
      // the models are followed by a: nothing to load back
      assert.deepEqual([a.resyncs, b.resyncs], [[], []]);
      close(a);
      assert.deepEqual(b.resyncs, ['left']);
      await sleep(0);
      assert.equal(b._hub.getStatus().state, 'connected');
      assert.equal(b._hub.getStatus().lastResync.reloaded > 0, true);
      close(b);
      // b was the last one: the next one takes them (a connection given an open session, connectWithSessionId)
      const c = connection('sc');
      await sleep(0);
      assert.deepEqual(c.resyncs, ['left']);
      close(c);
      const d = connection('sd');
      await sleep(0);
      assert.deepEqual(d.resyncs, ['left']);
    }));

  it('with no other connection open, the next one loads them back once its session is open, once', () =>
    quietly(async () => {
      const d = [...Object.values(FileSystem._insts)].find((fs) => fs.resyncs && fs._session_num === 'sd');
      close(d);
      // a session being opened: once it is (the answer to its first request, sendQueuedData)
      const e = connection();
      assert.equal(e._hub.modelsLeft(), true);
      const f = connection('sf');
      await sleep(0);
      assert.deepEqual(f.resyncs, ['left'], 'one with a session open takes them first');
      assert.equal(e._hub.modelsLeft(), false, 'taken by f');
      close(f);
      // f closed: e loads them back once its session is open, also if it closes before and hands them over
      assert.equal(e._hub.loadBackWanted, true);
      assert.deepEqual(e.resyncs, []);
      close(e);
      const g = connection('sg');
      await sleep(0);
      assert.deepEqual(g.resyncs, ['left']);
      close(g);
      // nothing in memory: nothing to load back
    }));

  it('a connection that never opened a session and was handed nothing leaves nothing', () =>
    quietly(async () => {
      const h = connection('sh');
      await sleep(0);
      assert.deepEqual(h.resyncs, ['left'], 'g left them');
      const i = connection();
      close(i);
      const j = connection('sj');
      await sleep(0);
      assert.deepEqual(j.resyncs, [], 'h still follows them');
      close(j);
      assert.deepEqual(h.resyncs, ['left'], 'j asked nothing: nothing handed over');
      close(h);
    }));

  it('loaded back through a session already open: the long poll on its way protects the changes made since', () =>
    quietly(async () => {
      const k = connection('sk');
      await sleep(0);
      assert.deepEqual(k.resyncs, ['left'], 'h left them');
      await sleep(0);
      const l = connection('sl');
      const hub = l._hub;
      hub.loadBack = () => new Promise(() => undefined); // never answered here
      const [v, w] = hubVals(2);
      apply(`FSo[${v._server_id}].set(10);`, `FSo[${w._server_id}].set(20);`);
      let resolve;
      const answer = new Promise((r) => (resolve = r));
      hub.request = (method) => (method === 'get' ? answer : Promise.reject(new Error('no hub')));
      // the long poll of the session leaves (no resync)
      const polled = hub.pollChannel();
      await sleep(0);
      // k closes: its models are loaded back through l, the poll still on its way
      close(k);
      assert.deepEqual(l.resyncs, ['left']);
      assert.equal(hub.isResyncing(), true);
      // changed meanwhile, the batch carrying the change is answered
      v.set(11);
      FileSystem._objects_to_send.delete(v.model_id);
      hub.applyResponse(null, hub.tick);
      // the poll brings the state the hub wrote before the change (a load)
      resolve(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\nFSo[${v._server_id}].set(10);\nFSo[${w._server_id}].set(21);\n`);
      const { data, afterEval } = await polled;
      l.make_channel_eval(data, afterEval());
      assert.equal(v.get(), 11, 'the change made here, which the hub has');
      assert.equal(w.get(), 21, 'a model not changed here takes the state of the hub');
      hub.generation++;
      close(l);
    }));

  it('a second connection that only opens a session and closes hands nothing over: the first one stays as it is', () =>
    quietly(async () => {
      const m = connection('sm');
      await sleep(0);
      assert.deepEqual(m.resyncs, ['left'], 'l left them');
      const resynced = m._hub.getStatus().lastResync;
      const n = connection('sn');
      await sleep(0);
      close(n);
      await sleep(0);
      assert.deepEqual(m.resyncs, ['left']);
      assert.equal(m._hub.getStatus().state, 'connected');
      assert.equal(m._hub.getStatus().lastResync, resynced);
      // and nothing is left for the next one
      close(m);
      const o = connection('so');
      await sleep(0);
      assert.deepEqual(o.resyncs, ['left'], 'm left them (it had loaded them back)');
      const p = connection('sp');
      await sleep(0);
      close(p);
      const q = connection('sq');
      await sleep(0);
      assert.deepEqual(q.resyncs, [], 'p left nothing');
      close(q);
      assert.deepEqual(o.resyncs, ['left'], 'q asked nothing');
    }));

  it('a second connection that loaded something and closes: the models are loaded back through the first one', () =>
    quietly(async () => {
      const o = Object.values(FileSystem._insts).find((fs) => fs._session_num === 'so');
      const r = connection('sr');
      asks(r);
      close(r);
      assert.deepEqual(o.resyncs, ['left', 'left']);
      await sleep(0);
      assert.equal(o._hub.getStatus().state, 'connected');
    }));

  it('a load by pointer leaves through the first connection (FileSystem.get_inst): that one counts', () =>
    quietly(async () => {
      const o = Object.values(FileSystem._insts).find((fs) => fs._session_num === 'so');
      const t = connection('st');
      assert.equal(FileSystem.get_inst(), o, 'o is the first connection');
      const callbacks = new Set(Object.keys(FileSystem._callbacks));
      // a model not in memory, through a pointer: asked by o (never answered here)
      void new Ptr((lastId += 16)).load();
      assert.equal(t._hub.followsModels, false);
      assert.equal(o._hub.followsModels, true);
      close(t);
      assert.deepEqual(o.resyncs, ['left', 'left'], 't sent nothing: nothing handed over');
      for (const k of Object.keys(FileSystem._callbacks)) if (!callbacks.has(k)) delete FileSystem._callbacks[k];
      // o closes: the next connection takes them
      close(o);
    }));

  // last: the program uses a second hub from here on
  it('a program that used several hubs: nothing loaded back on its own, said once', () =>
    quietly(async (warned) => {
      const other = connection('so', PORT + 1);
      await sleep(0);
      assert.deepEqual(other.resyncs, [], 'the models in memory are not those of this hub');
      const m = connection('sm');
      await sleep(0);
      assert.deepEqual(m.resyncs, [], 'o left them, but the program used two hubs');
      assert.equal(warned.filter((line) => /several hubs/.test(line)).length, 1);
      close(m);
      close(other);
      const n = connection('sn');
      await sleep(0);
      assert.deepEqual(n.resyncs, []);
      assert.equal(warned.filter((line) => /several hubs/.test(line)).length, 1);
      close(n);
    }));
});
