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


// The changes of the lists as such (SpinalHub 4.6.15 alpha, 'list-delta') with programs each in its own process
// (listProgram.js) against a real hub. Every test ends on the same check: the list of every program is the one of the
// hub (what a program that loads it then gets). With a hub that does not follow the versions of the lists the same
// tests run, with whole lists:
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test
//   SPINAL_OLD_CONNECTOR=/path/to/an/older/connector: a program with that connector follows the same list
//   SPINALHUB_NO_LIST_DELTA=1: the hub is started with --no-list-delta (a wrapper named as the binary)

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { Hub, skip, skipBefore, sleep, freePort } = require('./realHub');

const oldConnector = process.env.SPINAL_OLD_CONNECTOR;
const hasOld = oldConnector && fs.existsSync(oldConnector);
/** the hub follows the versions of the lists (from the name of its binary; SPINALHUB_NO_LIST_DELTA=1: a hub started
 * with --no-list-delta) */
const follows = skip === false && skipBefore('4.6.15') === false && !process.env.SPINALHUB_NO_LIST_DELTA;
/** the hub appends to a list and removes from it (list-ops, 4.5.0): pushes at once are all kept */
const merges = skip === false && skipBefore('4.5.0') === false;

describe('list changes as such, with a real hub', { skip, timeout: 600000 }, () => {
  let dir, hub;
  const programs = [];

  /** a program of its own: ask(cmd, args) resolves with its answer */
  const program = async (options = {}, connector) => {
    const proc = spawn(process.execPath, [path.join(__dirname, 'listProgram.js'), hub.port, hub.password, JSON.stringify(options)], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, ...(connector ? { SPINAL_CONNECTOR: connector } : {}) },
    });
    const waiting = new Map();
    let next = 0;
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      let answer;
      try {
        answer = JSON.parse(line);
      } catch (error) {
        return; // a log line of the connector
      }
      const resolve = waiting.get(answer.id);
      waiting.delete(answer.id);
      if (resolve) resolve(answer);
    });
    const p = {
      proc,
      ask: (cmd, args = {}) =>
        new Promise((resolve, reject) => {
          const id = ++next;
          const timer = setTimeout(() => reject(new Error(`no answer to ${cmd}`)), 120000);
          waiting.set(id, (answer) => {
            clearTimeout(timer);
            if (answer.error) reject(new Error(answer.error));
            else resolve(answer);
          });
          proc.stdin.write(`${JSON.stringify({ id, cmd, ...args })}\n`);
        }),
      stop: () => {
        if (proc.exitCode === null) proc.kill('SIGKILL');
      },
    };
    programs.push(p);
    await p.ask('connect');
    return p;
  };
  const follower = async (name, options, connector) => {
    const p = await program(options, connector);
    p.features = (await p.ask('load', { path: `/__users__/admin/${name}` })).features;
    return p;
  };
  /** a list of the hub with those items, and the program that made it */
  const seed = async (name, count, options) => {
    const p = await program(options);
    await p.ask('create', { path: `/__users__/admin/${name}`, items: Array.from({ length: count }, (_, i) => `i${i}`) });
    await sleep(300);
    return p;
  };
  /** the list of the hub: what a program that loads it now gets */
  const truth = async (name) => {
    const p = await follower(name);
    const state = await p.ask('state');
    p.stop();
    programs.splice(programs.indexOf(p), 1);
    return state;
  };
  /** every program ends with the list of the hub (same items, same order) */
  const converged = async (name, followers, what) => {
    const start = Date.now();
    let states, hubState;
    for (;;) {
      states = await Promise.all(followers.map((p) => p.ask('state')));
      const same = states.every((s) => s.ids.join() === states[0].ids.join());
      if (same) {
        hubState = await truth(name);
        const again = await Promise.all(followers.map((p) => p.ask('state')));
        if (again.every((s) => s.ids.join() === hubState.ids.join())) return { states: again, hub: hubState };
      }
      if (Date.now() - start > 30000) break;
      await sleep(250);
    }
    hubState = hubState || (await truth(name));
    const show = (s) => `${s.ids.length} items [${s.texts.slice(0, 12).join(' ')}${s.texts.length > 12 ? ' …' : ''}]`;
    assert.fail(`${what}: the lists differ. hub ${show(hubState)}; ${states.map((s, i) => `program ${i}: ${show(s)}`).join('; ')}`);
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-list-delta-'));
    hub = new Hub(dir, await freePort(), await freePort());
    await hub.start();
  });

  after(async () => {
    for (const p of programs) p.stop();
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('followers get a push, an insert, a remove, a replaced item at their index, the writer the version', async () => {
    const writer = await seed('simple', 40);
    const followers = [await follower('simple'), await follower('simple')];
    assert.equal(followers[0].features.includes('list-delta'), follows, `features ${followers[0].features}`);
    const all = [writer, ...followers];
    await converged('simple', all, 'at the start');
    const before = await Promise.all(followers.map((p) => p.ask('state')));
    const steps = [
      [['push', 'p1']],
      [['insert', 20, 'in the middle']],
      [['splice', 5, 2]],
      [['unshift', 'first']],
      [['pop']],
      [['shift']],
      [['replace', 7, 'replaced']],
      [['removeAt', 3]],
      [['insertMany', 10, 5]],
      [['push', 'p2'], ['push', 'p3'], ['insert', 1, 'two'], ['removeAt', 0]],
      [['moveToEnd', 4]],
    ];
    for (const changes of steps) {
      await writer.ask('do', { changes });
      const { states, hub: hubState } = await converged('simple', all, JSON.stringify(changes));
      assert.equal(states[0].texts.join(), hubState.texts.join());
    }
    const end = await Promise.all(followers.map((p) => p.ask('state')));
    const final = await writer.ask('state');
    assert.equal(final.texts.includes('in the middle') && final.texts.includes('replaced') && final.texts.includes('p3'), true);
    if (follows) {
      for (let i = 0; i < followers.length; i++) {
        assert.ok(end[i].stats.splices - before[i].stats.splices >= steps.length, `changes applied at their index: ${JSON.stringify(end[i].stats)}`);
        assert.equal(end[i].stats.wholes, before[i].stats.wholes, `no whole list: ${JSON.stringify(end[i].stats)}`);
        assert.equal(end[i].stats.asked, 0, 'no list asked again');
        assert.equal(typeof end[i].version, 'number');
      }
      // the writer is told the version: it gets no list back, and stays in step for the changes of the others
      assert.equal(final.stats.asked, 0);
      assert.equal(final.stats.wholes, 0, `the writer got its own list back: ${JSON.stringify(final.stats)}`);
      assert.equal(typeof final.version, 'number');
      await followers[0].ask('do', { changes: [['insert', 2, 'by a follower']] });
      await converged('simple', all, 'a change by a follower');
      const after = await writer.ask('state');
      assert.equal(after.stats.splices, final.stats.splices + 1, 'the writer applied the change of the follower at its index');
      assert.equal(after.stats.wholes, 0);
    } else {
      for (const s of end) assert.equal(s.stats.splices, 0);
    }
  });

  it('several programs appending, inserting and removing at the same moment end with the same list', async () => {
    const first = await seed('race', 30);
    const others = [await follower('race'), await follower('race'), await follower('race')];
    const all = [first, ...others];
    await converged('race', all, 'at the start');
    const kinds = ['push', 'push', 'insert', 'insert', 'removeAt', 'splice', 'unshift', 'pop', 'replace', 'insertMany', 'shift', 'moveToEnd'];
    const made = await Promise.all(all.map((p, i) => p.ask('random', { ms: 6000, seed: 77 + i * 13, kinds, name: `w${i}` })));
    const { states, hub: hubState } = await converged('race', all, 'after the changes at once');
    console.log(`# ${made.reduce((n, m) => n + m.made, 0)} changes by 4 programs at once; ${hubState.ids.length} items; ` +
      states.map((s) => `${s.stats.splices} at an index / ${s.stats.wholes} whole / ${s.stats.asked} asked`).join(', '));
    // appends alone (the merge of 4.5.0): every item is kept
    const pushes = await Promise.all(all.map((p, i) => p.ask('random', { ms: 2500, seed: 5 + i, kinds: ['push'], name: `only${i}` })));
    const end = await converged('race', all, 'after the pushes at once');
    const kept = end.hub.texts.filter((t) => /^only\d-/.test(t)).length;
    if (merges) assert.equal(kept, pushes.reduce((n, m) => n + m.made, 0), 'a push was lost');
    else console.log(`# whole lists: ${kept} of ${pushes.reduce((n, m) => n + m.made, 0)} pushes at once kept`);
  });

  it('a list holding the same item twice stays the same everywhere', async () => {
    const writer = await seed('twice', 6);
    const other = await follower('twice');
    const all = [writer, other];
    for (const changes of [
      [['pushAgain', 0]],
      [['pushAgain', 2], ['insert', 3, 'x']],
      [['removeAt', 0]],
      [['pushAgain', 1], ['removeAt', 1]],
      [['splice', 0, 1]],
      [['pushAgain', 0], ['pushAgain', 0]],
      [['removeAt', 5]],
    ]) {
      await writer.ask('do', { changes });
      await converged('twice', all, JSON.stringify(changes));
    }
    await other.ask('do', { changes: [['pushAgain', 1], ['removeAt', 1], ['pop']] });
    const { hub: hubState } = await converged('twice', all, 'changed by the other');
    assert.ok(new Set(hubState.ids).size < hubState.ids.length, 'an item is still held twice');
  });

  it('a program with FileSystem.list_delta off, and one that sends its changes as before, follow the same list', async () => {
    const writer = await seed('off', 20);
    const off = await follower('off', { list_delta: false });
    const before = await follower('off', { send: false });
    const all = [writer, off, before];
    for (const p of all) {
      await p.ask('do', { changes: [['push', 'a'], ['insert', 3, 'b']] });
      await converged('off', all, 'a push and an insert');
      await p.ask('do', { changes: [['removeAt', 2], ['pop']] });
      await converged('off', all, 'removes');
    }
    const made = await Promise.all(all.map((p, i) => p.ask('random', { ms: 3000, seed: 3 + i, kinds: ['push', 'insert', 'removeAt', 'splice', 'unshift'], name: `o${i}` })));
    assert.ok(made.every((m) => m.made > 0));
    const { states } = await converged('off', all, 'changes at once');
    assert.equal(states[1].stats.splices + states[1].stats.wholes, 0, 'off: no version, no change at an index');
    if (follows) assert.ok(states[2].stats.splices > 0);
  });

  it('an older connector follows and changes the same list', { skip: hasOld ? false : 'set SPINAL_OLD_CONNECTOR to the folder of an older connector' }, async () => {
    const writer = await seed('mixed', 25);
    const old = await follower('mixed', {}, oldConnector);
    const other = await follower('mixed');
    const all = [writer, old, other];
    await converged('mixed', all, 'at the start');
    // each in turn
    for (const p of all) {
      await p.ask('do', { changes: [['push', 'a'], ['insert', 3, 'b'], ['removeAt', 1]] });
      await converged('mixed', all, 'push, insert, remove');
      await p.ask('do', { changes: [['unshift', 'c'], ['pop'], ['replace', 2, 'd']] });
      await converged('mixed', all, 'unshift, pop, replace');
    }
    // the new ones at once, the older one follows
    const kinds = ['push', 'insert', 'removeAt', 'splice', 'unshift', 'pop'];
    await Promise.all([writer, other].map((p, i) => p.ask('random', { ms: 4000, seed: 31 + i, kinds, name: `m${i}` })));
    const { states } = await converged('mixed', all, 'changes at once by the new ones');
    assert.equal(states[1].stats.splices, 0, 'the older connector gets whole lists');
    if (follows) assert.ok(states[2].stats.splices > 0, 'the new one changes at an index');
    // the three at once. An older connector may end on a list of before (a push older than its own change put back:
    // what the order of the changes fixed in 2.7.0): the new ones and the hub agree, and the next change brings the
    // older one the list again
    await Promise.all(all.map((p, i) => p.ask('random', { ms: 4000, seed: 51 + i, kinds, name: `n${i}` })));
    await converged('mixed', [writer, other], 'changes at once by the three');
    await writer.ask('do', { changes: [['push', 'last']] });
    await converged('mixed', all, 'a push after the changes at once');
    if (follows) {
      const before = await other.ask('state');
      await old.ask('do', { changes: [['insert', 5, 'by the older one']] });
      await converged('mixed', all, 'an insert by the older connector');
      const after = await other.ask('state');
      assert.equal(after.stats.splices, before.stats.splices + 1, 'the whole list of the older connector reaches the new one as one change at its index');
      assert.equal(after.stats.wholes, before.stats.wholes);
    }
  });

  it('after a restart of the hub the lists are loaded again, no change is applied on a version of before', async () => {
    const writer = await seed('restart', 15);
    const other = await follower('restart');
    const all = [writer, other];
    await writer.ask('do', { changes: [['push', 'before 1'], ['insert', 2, 'before 2'], ['push', 'before 3']] });
    await converged('restart', all, 'before the restart');
    const before = await other.ask('state');
    await sleep(3500); // saved
    await hub.stop();
    await hub.start();
    await sleep(1500);
    // the versions start again: the first change is the version 1 of a list the follower had at 3 or more
    await writer.ask('do', { changes: [['insert', 0, 'after 1']] });
    await converged('restart', all, 'first change after the restart');
    await other.ask('do', { changes: [['removeAt', 4], ['push', 'after 2']] });
    await converged('restart', all, 'a change by the other after the restart');
    await writer.ask('do', { changes: [['unshift', 'after 3']] });
    const { hub: hubState, states } = await converged('restart', all, 'after the restart');
    for (const text of ['before 1', 'before 2', 'before 3', 'after 1', 'after 2', 'after 3']) assert.ok(hubState.texts.includes(text), text);
    if (follows) assert.ok(states[1].stats.wholes > before.stats.wholes, 'the follower loaded the list again');
  });

  it('changes made while the hub is away reach it, and the others', async () => {
    const writer = await seed('away', 12);
    const other = await follower('away');
    const all = [writer, other];
    await converged('away', all, 'at the start');
    await sleep(3500);
    await hub.stop();
    await writer.ask('do', { changes: [['push', 'made away 1'], ['insert', 3, 'made away 2'], ['removeAt', 0]] });
    await sleep(1000);
    await writer.ask('do', { changes: [['unshift', 'made away 3']] });
    await hub.start();
    const { hub: hubState } = await converged('away', all, 'once the hub is back');
    for (const text of ['made away 1', 'made away 2', 'made away 3']) assert.ok(hubState.texts.includes(text), text);
    assert.equal(hubState.texts.includes('i0'), false, 'the item removed while the hub was away');
    await other.ask('do', { changes: [['insert', 1, 'then']] });
    await converged('away', all, 'a change after');
  });

  it('a change that never reached a program: the next one is not applied, the list is asked again', { skip: follows ? false : 'needs a hub with list-delta' }, async () => {
    const writer = await seed('missed', 30);
    const other = await follower('missed');
    const all = [writer, other];
    await writer.ask('do', { changes: [['push', 'seen']] });
    await converged('missed', all, 'a first push');
    await other.ask('lose', { count: 1 });
    await writer.ask('do', { changes: [['insert', 4, 'lost on the way']] });
    await sleep(1200);
    const behind = await other.ask('state');
    assert.equal(behind.texts.includes('lost on the way'), false);
    // made on a version the program is not at: at index 0 of a list one item shorter, it would go to the wrong place
    await writer.ask('do', { changes: [['insert', 0, 'the next one']] });
    const { states } = await converged('missed', all, 'after the change that was lost');
    assert.equal(states[1].stats.asked, 1, JSON.stringify(states[1].stats));
    assert.equal(states[1].stats.refused, 1);
    assert.equal(states[1].stats.wholes, behind.stats.wholes + 1);
    assert.deepEqual(states[1].texts.slice(0, 2), ['the next one', 'i0']);
    // in step again
    await writer.ask('do', { changes: [['removeAt', 1]] });
    const end = await converged('missed', all, 'a change after');
    assert.equal(end.states[1].stats.asked, 1);
    assert.equal(end.states[1].stats.splices, states[1].stats.splices + 1);
  });

  it('a program that sends JSON requests, one that sends text: the same', async () => {
    const writer = await seed('formats', 20, { request_format: 'json' });
    const text = await follower('formats', { request_format: 'text' });
    const other = await follower('formats');
    const all = [writer, text, other];
    await converged('formats', all, 'at the start');
    const before = await other.ask('state');
    for (const p of [writer, text, writer, text]) {
      await p.ask('do', { changes: [['push', 'a'], ['insert', 3, 'b']] });
      await converged('formats', all, 'a push and an insert');
      await p.ask('do', { changes: [['removeAt', 2], ['pop'], ['unshift', 'c']] });
      await converged('formats', all, 'removes and an unshift');
    }
    // (the whole lists of the text requests reach the others whole when what changed is spread over the list)
    const middle = await other.ask('state');
    for (let i = 0; i < 4; i++) {
      await writer.ask('do', { changes: [['push', 'a'], ['insert', 3, 'b'], ['removeAt', 2], ['pop'], ['unshift', 'c']] });
      await converged('formats', all, 'changes sent in JSON');
      await text.ask('do', { changes: [['insert', 5, 'd']] });
      await converged('formats', all, 'one insert sent as a whole list in text');
    }
    const end = await other.ask('state');
    const json = await writer.ask('state');
    if (follows) {
      assert.ok(before.stats.wholes >= 1);
      assert.equal(end.stats.wholes, middle.stats.wholes, 'changes at an index whatever the format of the writer');
      assert.ok(end.stats.splices >= middle.stats.splices + 4 * 4 + 4);
      assert.equal(end.stats.asked, 0);
      assert.equal(json.stats.asked, 0);
    }
  });

  it('one push to a long list costs a follower a few bytes, whatever the length', { skip: follows ? false : 'needs a hub with list-delta' }, async () => {
    const writer = await seed('long', 5000);
    const other = await follower('long');
    await converged('long', [writer, other], 'at the start');
    await writer.ask('do', { changes: [['push', 'warm']] });
    await converged('long', [writer, other], 'a first push');
    const before = await other.ask('state');
    const sentBefore = (await writer.ask('state')).traffic.sent;
    for (let i = 0; i < 5; i++) {
      await writer.ask('do', { changes: [['push', `p${i}`]] });
      await sleep(300);
    }
    await converged('long', [writer, other], 'five pushes');
    const end = await other.ask('state');
    const received = (end.traffic.received - before.traffic.received) / 5;
    const sent = ((await writer.ask('state')).traffic.sent - sentBefore) / 5;
    console.log(`# a push to a list of 5,000 items: ${Math.round(received)} bytes received by a follower, ${Math.round(sent)} sent by the writer`);
    assert.ok(received < 400, `${received} bytes per push`);
    assert.ok(sent < 400, `${sent} bytes per push`);
    assert.equal(end.stats.splices - before.stats.splices, 5);
  });
});
