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

// Append to a list, remove from it, add to a value (SpinalHub 4.5.0, docs/feature-merge-ops.md), and the chunks of the
// resync hashes, in the connector (mergeOpsHub.test.js runs programs at once against a real hub).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { FileSystem, Model, Lst, Val, Str } = require('..');
const { CommandWriter, binaryToText } = require('../dist/FileSystem/HubCommands');
const { BranchWalk, murmur3_x86_128, hashHex } = require('../dist/FileSystem/ResyncHash');
const { requestText } = require('./requestText');

let next = 5000;
function known(model) {
  model._server_id = (next += 4);
  for (const name of model._attribute_names || []) known(model[name]);
  if (typeof model.set_or_push === 'function') for (let i = 0; i < model.length; i++) known(model[i]);
  return model;
}

/** what a list or a value writes in a batch: the text of the commands (as the hub reads them), and their text again */
function written(model, listOps = true, addOp = true) {
  const w = new CommandWriter('binary', listOps, addOp);
  const out = { cre: '', mod: '', w, later: [], registered: [] };
  model._get_fs_data(out);
  return { sent: requestText(Buffer.from(w.body('S', '')), 'application/x-spinal-commands'), again: w.toText() };
}

describe('merge ops, in the connector', () => {
  it('a push and a remove on a list the hub has go as A and X, sent again as the whole list', () => {
    const l = known(new Lst([new Str('a'), new Str('b'), new Str('c')]));
    const [a, b, c] = [l[0], l[1], l[2]];
    l._merge_ops = undefined;
    const d = known(new Str('d'));
    l.push(d);
    l.remove(b);
    const { sent, again } = written(l);
    assert.equal(sent, `s S A ${l._server_id} ${d._server_id} X ${l._server_id} ${b._server_id} E `);
    assert.equal(again, `C ${l._server_id} ${[a, c, d].map((m) => m._server_id).join(',')} `);
    assert.equal(l._merge_ops, undefined);
  });

  it('many items taken out and pushed at once: as one by one, in one signal, each push in its command, and without standing still', () => {
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
    for (let round = 0; round < 50; round++) {
      const items = Array.from({ length: rnd(12) }, (_none, i) => known(new Str(`i${i}`)));
      const l = known(new Lst(items));
      const same = known(new Lst(items));
      l._merge_ops = same._merge_ops = undefined;
      const removed = items.filter(() => rnd(2) === 0);
      const added = Array.from({ length: rnd(5) + 1 }, (_none, i) => known(new Str(`a${i}`)));
      let signals = 0;
      const signal = l._signal_change;
      l._signal_change = (...args) => (signals++, signal.apply(l, args));
      l._take_and_push(removed, added);
      for (const item of removed) same.remove_ref(item);
      for (const item of added) same.push(item);
      const state = (list) => [Array.from(list), list.length, list._merge_ops.map(({ op, item }) => [op, item])];
      assert.deepEqual(state(l), state(same));
      assert.equal(l[l.length], undefined);
      assert.equal(signals, 1);
      const parents = (item) => [].concat(item._par || []);
      assert.ok(removed.every((item) => !parents(item).includes(l)) && added.every((item) => parents(item).includes(l)));
      const text = (list) => written(list).sent.split(String(list._server_id)).join('L');
      // (the hub ignores a whole push when it does not have one of its items, lost with its last seconds)
      const alone = (sent) => sent.replace(/A L (\S+) /g, (_all, ids) => ids.split(',').map((id) => `A L ${id} `).join(''));
      const sent = text(l);
      assert.equal(sent, alone(text(same)));
      assert.equal(sent, alone(sent));
    }
    // (one by one, each remove moves the rest of the list)
    const items = Array.from({ length: 60000 }, () => known(new Val(1)));
    const l = known(new Lst(items));
    l._merge_ops = undefined;
    const at = Date.now();
    l._take_and_push(items.filter((_item, i) => i % 2), Array.from({ length: 30000 }, () => known(new Val(2))));
    written(l);
    assert.equal(l.length, 60000);
    assert.ok(Date.now() - at < 3000, `${Date.now() - at} ms`);
  });

  it('a new item pushed then removed is not sent; another change writes the whole list', () => {
    const l = known(new Lst([new Str('a')]));
    l._merge_ops = undefined;
    const x = known(new Str('x'));
    l.push(x);
    l.remove_ref(x);
    l.push(known(new Str('y')));
    assert.match(written(l).sent, new RegExp(`^s S A ${l._server_id} \\d+ E $`));
    l.splice(0, 1);
    l.push(known(new Str('z')));
    assert.match(written(l).sent, new RegExp(`^s S C ${l._server_id} [\\d,]+ E $`));
    // the next change goes as an op again
    l.push(known(new Str('w')));
    assert.match(written(l).sent, /^s S A /);
  });

  it('a push of an item the list held already, then its remove, go as they were made', () => {
    // (the remove takes out the first occurrence of the item, not the one pushed: dropping both as "push + remove =
    // nothing" left the hub with its order, a b a, while the list here is b a a)
    const l = known(new Lst([new Str('a'), new Str('b'), new Str('a')]));
    l._merge_ops = undefined;
    const a = l[0];
    l.push(a); // a b a a
    l.remove(a); // b a a
    assert.equal(written(l).sent, `s S A ${l._server_id} ${a._server_id} X ${l._server_id} ${a._server_id} E `);
    // an item the list did not hold: pushed then removed, nothing changed
    const m = known(new Lst([new Str('a'), new Str('b')]));
    m._merge_ops = undefined;
    const x = known(new Str('x'));
    m.push(x);
    m.remove(x);
    assert.equal(written(m).sent, 's S E ');
  });

  it('an item replaced while pushes wait writes the whole list (the new item reaches the hub)', () => {
    const l = known(new Lst([new Str('a'), new Str('b'), new Str('c')]));
    l._merge_ops = undefined;
    const d = known(new Str('d'));
    const x = known(new Str('x'));
    l.push(d);
    l.mod_attr('1', x); // a x c d
    const items = [l[0], x, l[2], d].map((m) => m._server_id).join(',');
    assert.equal(written(l).sent, `s S C ${l._server_id} ${items} E `);
    // and the other way: replaced first, then pushed
    const m = known(new Lst([new Str('a'), new Str('b')]));
    m._merge_ops = undefined;
    const y = known(new Str('y'));
    const e = known(new Str('e'));
    m.mod_attr('0', y);
    m.push(e);
    assert.equal(written(m).sent, `s S C ${m._server_id} ${[y, m[1], e].map((o) => o._server_id).join(',')} E `);
  });

  it('a hub without list-ops, a new list, a folder: the whole list', () => {
    const l = known(new Lst([new Str('a')]));
    l._merge_ops = undefined;
    l.push(known(new Str('b')));
    assert.match(written(l, false).sent, /^s S C /);
    const fresh = new Lst([new Str('a')]);
    assert.doesNotMatch(written(fresh).sent, / A /);
  });

  it('add on a Val goes as I, a set writes the value; a value of the hub keeps what was added since', () => {
    const v = known(new Val(10));
    v._added = undefined; // written once (a value set by the program is written whole the first time)
    v.add(2);
    v.add(0.5);
    const { sent, again } = written(v);
    assert.equal(sent, `s S I ${v._server_id} 2.5 E `);
    assert.equal(again, `C ${v._server_id} 12.5 `);
    v.add(1);
    v.set(4);
    assert.equal(written(v).sent, `s S C ${v._server_id} 4 E `);
    v.add(3); // not sent yet
    FileSystem._apply_from_hub(() => v.set(100)); // the value the hub has, with the adds of the others
    assert.equal(v.get(), 103);
    assert.equal(written(v, true, false).sent, `s S C ${v._server_id} 103 E `);
  });

  it('binaryToText without the whole values gives the ops themselves', () => {
    const w = new CommandWriter('binary', true, true);
    w.listOp('A', 12, [5, 9], [1, 5, 9]);
    w.add(13, -1.5, 3);
    const mod = w.body('S', '');
    assert.equal(requestText(Buffer.from(mod), 'application/x-spinal-commands'), 's S A 12 5,9 I 13 -1.5 E ');
    assert.equal(w.toText(), 'C 12 1,5,9 C 13 3 ');
    const j = new CommandWriter('json', true, true);
    j.listOp('X', 12, [5], [1, 9]);
    assert.equal(j.body('S', ''), '[1,["s","S"],["X",12,[5]],["E"]]');
    assert.equal(j.toText(), 'C 12 1,9 ');
  });
});

describe('resync chunks, in the connector', () => {
  const items = (n, size) => Array.from({ length: n }, (_, i) => new Model({ name: `n${i}`, v: new Lst(Array.from({ length: size }, (_, k) => new Val(k))) }));

  it('cuts a wide list in chunks of about minBranch models, with the hash of their record', () => {
    const root = known(new Lst(items(40, 2))); // 40 items of 5 models
    const w = new BranchWalk(32, true);
    w.walk(root);
    const chunks = w.branches.filter((b) => b.list !== undefined);
    assert.ok(chunks.length >= 5, JSON.stringify(chunks.map((c) => [c.start, c.count])));
    // consecutive, every item once
    let at = 0;
    for (const c of chunks) {
      assert.equal(c.start, at);
      at += c.count;
      assert.ok(c.end - c.index >= 32 || at === 40);
    }
    assert.equal(at, 40);
    const c = chunks[1];
    const rec = [0x4b];
    const u32 = (v) => rec.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
    u32(c.start);
    u32(c.count);
    for (let i = c.start; i < c.start + c.count; i++) {
      u32(root[i]._server_id);
      u32(0);
    }
    for (let i = c.start; i < c.start + c.count; i++) {
      const h = w.hashOf(w.indexOf.get(root[i]._server_id));
      for (let k = 0; k < 4; k++) u32(h[k]);
    }
    assert.equal(hashHex(c.hash), hashHex(murmur3_x86_128(Uint8Array.from(rec), rec.length)));
    // without chunks, the same branches as before
    const plain = new BranchWalk(32, false);
    plain.walk(root);
    assert.ok(plain.branches.every((b) => b.list === undefined));
  });

  it('no chunk for a small list, nor one item that is a branch by itself', () => {
    const small = known(new Lst(items(5, 2)));
    const w = new BranchWalk(32, true);
    w.walk(small);
    assert.equal(w.branches.filter((b) => b.list !== undefined).length, 0);
    const big = known(new Lst(items(3, 40)));
    const w2 = new BranchWalk(32, true);
    w2.walk(big);
    assert.equal(w2.branches.filter((b) => b.list !== undefined).length, 0);
    assert.equal(w2.branches.length, 7); // each item and its list of 40 values, and the root
  });
});
