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

// A program of addRestart.test.js: adds 1 to the number of /adds from 'start' to 'stop' (read on its input), and counts in a
// value of its own: what tells whether a request that got no answer ran.
// node addProgram.js <port> <number of the program>

const { spinalCore, FileSystem, Model, Lst } = require('..');
const { sleep } = require('./realHub');

const say = (what) => process.stdout.write(`${JSON.stringify(what)}\n`);
console.log = console.warn = console.error = () => undefined;
const conn = spinalCore.connect(`http://168:${process.env.HUB_PASSWORD}@127.0.0.1:${process.argv[2]}/`);
const me = Number(process.argv[3]);
const adds = [];
let root, run, stop;

const idle = async () => {
  for (let calm = 0; calm < 5; await sleep(50)) {
    const busy = FileSystem.hasPendingChanges() || conn.getConnectionStatus().state !== 'connected' || conn._data_to_send.length > 0;
    calm = busy ? 0 : calm + 1;
  }
};
const does = {
  open: async () => {
    root = await new Promise((resolve) => spinalCore.load(conn, '/adds', resolve, () => resolve(undefined)));
    if (root === undefined) await new Promise((resolve, reject) => spinalCore.store(conn, (root = new Model({ sum: 0, own: new Lst([0, 0, 0]) })), '/adds', resolve, reject));
    await idle();
  },
  start: () => {
    stop = false;
    run = (async () => {
      while (!stop) {
        root.sum.add(1);
        adds.push(Date.now());
        root.own[me].set(adds.length);
        await sleep(10 + Math.random() * 30);
      }
    })();
  },
  stop: async () => {
    stop = true;
    await run;
    await idle();
  },
};
require('readline')
  .createInterface({ input: process.stdin })
  .on('line', async (line) => {
    await does[line]();
    say({ adds, id: root.sum._server_id });
  })
  .on('close', () => process.exit(0));
