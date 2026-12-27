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

// Random changes through the restarts of a hub and the changes of writer of a pair (restartFuzz.js), a few rounds of
// each family. FUZZ_ROUNDS=500 FUZZ_SEED=7 for a long run (one family: FUZZ_FAMILY=places); the seed is in the name of
// the test that fails.
//
//   SPINALHUB_BIN=/path/to/spinalhub npm test

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const path = require('path');
const { skip, skipBefore } = require('./realHub');
const { skip: noPair } = require('./hubPair');
const { FAMILIES } = require('./restartFuzz');

const rounds = Number(process.env.FUZZ_ROUNDS || 6);
const first = Number(process.env.FUZZ_SEED || Math.floor(Math.random() * 1e6));
const native = !skipBefore('4.7.0');

describe('random changes through restarts', { skip, concurrency: Number(process.env.FUZZ_JOBS || 2), timeout: 600000 + rounds * 60000 }, () => {
  let seed = first;
  for (const family of Object.keys(FAMILIES)) {
    if (process.env.FUZZ_FAMILY && process.env.FUZZ_FAMILY !== family) continue;
    const { nodes } = FAMILIES[family];
    for (const [what, options, not] of [
      // (what a hub without receipts cannot tell: the nodes of a graph, see restartFuzz.js)
      ['one hub', { hubs: 1, native }, nodes ? 'needs receipts' : skipBefore('4.4.0')],
      ['one hub, with receipts', { hubs: 1, native, receipts: true }, skipBefore('4.7.1')], // (no receipts on the ones before)
      ['a pair', { hubs: 3 }, noPair],
    ]) {
      const args = JSON.stringify({ family, rounds, seed: (seed += 1009), ...options });
      it(`${family}, ${what}: ${args}`, { skip: not }, async (t) => {
        const out = await new Promise((resolve) => {
          execFile(process.execPath, [path.join(__dirname, 'restartFuzz.js'), args], { maxBuffer: 1e8 }, (error, stdout, stderr) => resolve(`${stdout}${stderr}${error && error.killed ? 'killed' : ''}`));
        });
        const result = /^RESULT (.*)$/m.exec(out);
        assert.ok(result, out.slice(-3000));
        const { rounds: done, bad, torn } = JSON.parse(result[1]);
        if (torn > 0) t.diagnostic(`${torn} rounds where the hub kept a part of a request only`);
        assert.deepEqual({ done, bad }, { done: rounds, bad: 0 }, out.slice(0, 6000));
      });
    }
  }
});
