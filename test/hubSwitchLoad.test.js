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

// Programs that work all the time go through the changes of writer of a pair (SpinalHub 4.8.0): two switches in a
// row, a kill -9 in the middle, a step-down. At the end the hub and every program have each change exactly once: the
// values of each program, the sum of what they added, the items pushed and the ones taken out, the models created and
// what was written in them, the children of a node (K), and the value two programs write in turns never goes back.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test
// SWITCH_KINDS: the cases to run, SWITCH_LOG: a folder where the output of the programs is kept

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { HubPair, skip } = require('./hubPair');
const { sleep } = require('./realHub');

const PROGRAMS = 3;

function program(number, options) {
  const proc = spawn(process.execPath, [path.join(__dirname, 'switchProgram.js'), String(number), JSON.stringify(options)], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const waiting = new Map();
  const log = [];
  let next = 0;
  const say = (line) => void log.push(`${new Date().toISOString().slice(11, 23)} ${line}`);
  readline.createInterface({ input: proc.stderr }).on('line', say);
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    let answer;
    try {
      answer = JSON.parse(line);
    } catch (error) {
      return say(line);
    }
    const resolve = waiting.get(answer.id);
    waiting.delete(answer.id);
    if (resolve) resolve(answer);
  });
  return {
    proc, log,
    ask: (cmd, args = {}) =>
      new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => reject(new Error(`program ${number}: no answer to ${cmd}`)), 120000);
        waiting.set(id, (answer) => {
          clearTimeout(timer);
          if (answer.error) reject(new Error(`program ${number}: ${answer.error}`));
          else resolve(answer);
        });
        proc.stdin.write(`${JSON.stringify({ id, cmd, ...args })}\n`);
      }),
    stop: () => void proc.kill('SIGKILL'),
  };
}

/** missing, too many and unexpected of a list of numbers against a set, short */
function differences(got, want) {
  const count = new Map();
  for (const n of got) count.set(n, (count.get(n) || 0) + 1);
  const wanted = new Set(want);
  return {
    missing: [...wanted].filter((n) => !count.has(n)).slice(0, 20),
    twice: [...count].filter(([, c]) => c > 1).map(([n]) => n).slice(0, 20),
    unexpected: [...count.keys()].filter((n) => !wanted.has(n)).slice(0, 20),
  };
}
const NONE = { missing: [], twice: [], unexpected: [] };

async function run({ hubs, nodes = false, what }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinal-load-'));
  const pair = new HubPair(path.join(dir, 'pair'), hubs, nodes ? ['--graph-native'] : []);
  const programs = [];
  let passed = false;
  try {
    await pair.start();
    for (let i = 0; i < PROGRAMS; i++) programs.push(program(i, { hubs: process.env.SWITCH_CONNECTOR ? [pair.address(await pair.writer())] : pair.addresses(), nodes, connector: process.env.SWITCH_CONNECTOR }));
    await programs[0].ask('seed', { programs: PROGRAMS });
    for (const p of programs) await p.ask('open');
    for (const p of programs) await p.ask('start', { pause: 30 });
    await sleep(800);
    await what(pair);
    await sleep(800);
    await Promise.all(programs.map((p) => p.ask('stop')));
    await sleep(1500);
    const states = await Promise.all(programs.map((p) => p.ask('state')));
    const made = states.map((s) => s.did);
    const { ids } = states[0];
    // the hub, read by another program
    const values = await pair.read([...ids.own, ids.sum, ids.reg]);
    const listIds = await pair.items(ids.list);
    const list = [...(await pair.read(listIds)).values()].map(Number);
    assert.equal(list.length, new Set(listIds).size);
    // the models created: [id, v] of each, from the hub
    const parts = [];
    const objIds = await pair.items(ids.objs);
    const read = objIds.length ? await pair.attributes(objIds) : new Map();
    for (const id of objIds) parts.push(read.get(id));
    const hubValues = await pair.read(parts.flatMap((a) => [a.id, a.v]));
    const hubObjs = parts.map((a) => [Number(hubValues.get(a.id)), Number(hubValues.get(a.v)), a.v]);
    const reg = Math.max(...states.map((s) => s.sees.reg));
    const views = [['the hub', { own: ids.own.map((id) => Number(values.get(id))), sum: Number(values.get(ids.sum)), reg: Number(values.get(ids.reg)), list: listIds.length === list.length ? list : listIds, objs: hubObjs }]];
    states.forEach((s, i) => views.push([`program ${i}`, s.sees]));
    const items = made.flatMap((d) => d.items);
    const objs = new Map(made.flatMap((d) => d.objs));
    const problems = [];
    const check = (name, got, want) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${name}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
    };
    for (const [who, sees] of views) {
      check(`${who}: the values of each program`, sees.own, made.map((d) => d.own));
      check(`${who}: the sum`, sees.sum, made.reduce((n, d) => n + d.adds, 0));
      check(`${who}: the value written in turns`, sees.reg, reg);
      check(`${who}: the items`, differences(sees.list, items), NONE);
      if (sees.text) check(`${who}: the texts`, sees.text, made.map((d) => d.text));
      check(`${who}: the models created`, differences(sees.objs.map(([id]) => id), [...objs.keys()]), NONE);
      check(`${who}: the values of the models created`, sees.objs.filter(([id, v]) => objs.get(id) !== v).slice(0, 10), []);
    }
    states.forEach((s, i) => {
      check(`program ${i}: exits`, s.exits, []);
      check(`program ${i}: the password sent`, s.passwords, 1);
      check(`program ${i}: changes of the node refused`, s.did.kidsRefused, []);
    });
    // each turn writes one more: a value that goes back makes a turn done twice, or one skipped
    check('the turns', made.reduce((n, d) => n + d.turns, 0) >= reg, true);
    if (nodes) {
      const { kids } = await programs[0].ask('kids');
      check('the children of the node', differences(kids, made.flatMap((d) => d.kids)), NONE);
    }
    const summary = `switches ${states.map((s) => s.status.switches)}, last ${states.map((s) => JSON.stringify(s.status.lastSwitch && [s.status.lastSwitch.made, s.status.lastSwitch.lost, s.status.lastSwitch.unknown, s.status.lastSwitch.created]))}, ` +
      `changes ${made.map((d) => d.own)}, turns ${reg}, most requests in a second ${states.map((s) => s.peak)}`;
    console.log(`# ${summary}`);
    if (process.env.SWITCH_TRACE) console.log(`# the value written in turns, ms after the start: ${made[0].regWent.map(([at, v]) => `${v}@${at}`).join(' ')}`);
    if (process.env.SWITCH_TRACE) {
      for (const [i, s] of states.entries()) {
        const ask = s.sees.objs.filter(([id, v]) => objs.get(id) !== v).map(([, , sid]) => sid);
        if (s.sees.sum !== made.reduce((n, d) => n + d.adds, 0)) ask.push(ids.sum);
        for (const id of ask.slice(0, 3)) {
          for (let j = 0; j < PROGRAMS; j++) problems.push(`trace of ${id} (wrong in ${i}) in program ${j}:\n  ${(await programs[j].ask('trace', { sid: id })).lines.slice(-14).join('\n  ')}`);
        }
      }
    }
    if (problems.length > 0) assert.fail(`${problems.join('\n')}\n(${summary})`);
    passed = true;
  } finally {
    if (process.env.SWITCH_LOG && !passed) {
      const to = path.join(process.env.SWITCH_LOG, `${Date.now()}-${process.pid}`);
      fs.mkdirSync(to, { recursive: true });
      programs.forEach((p, i) => fs.writeFileSync(path.join(to, `program-${i}.log`), p.log.join('\n')));
      for (const hub of pair.hubs) fs.writeFileSync(path.join(to, `hub-${hub.name}.log`), hub.log().split('\n').filter((l) => !l.includes("default='")).join('\n'));
    }
    for (const p of programs) p.stop();
    await pair.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const cases = {
  none: ['no switch', { hubs: 2, what: () => sleep(5000) }],
  switches: ['two switches in a row, 3 hubs', { hubs: 3, what: async (pair) => (await pair.switch(), await pair.switch()) }],
  two: ['two switches in a row, 2 hubs', { hubs: 2, what: async (pair) => (await pair.switch(), await pair.switch()) }],
  kill: ['the writer killed, then a switch', {
    hubs: 3,
    what: async (pair) => {
      const { from } = await pair.killWriter();
      from.start();
      await pair.switch();
    },
  }],
  kills: ['two writers killed one after the other', {
    hubs: 3,
    what: async (pair) => {
      const { from } = await pair.killWriter();
      from.start();
      await pair.inStep();
      await pair.killWriter();
    },
  }],
  stepdown: ['a step-down', { hubs: 3, what: (pair) => pair.stepDown() }],
  nodes: ['a kill then a switch, with the children of a node (K)', {
    hubs: 3, nodes: true,
    what: async (pair) => {
      const { from } = await pair.killWriter();
      from.start();
      await pair.switch();
    },
  }],
};
const kinds = (process.env.SWITCH_KINDS || Object.keys(cases).slice(1).join()).split(',');

describe('programs at work through the changes of writer', { skip, timeout: 900000 }, () => {
  for (const kind of kinds) {
    const [name, options] = cases[kind];
    it(name, () => run(options));
  }
});
