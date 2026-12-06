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

// A program of its own (its own FileSystem) for mergeOpsHub.test.js: loads a model, waits for a moment shared with the
// other writers, then pushes an item to a list or adds to a value, and exits once the hub has it.
//
//   node mergeWriter.js <port> <password> <path> <start ms> push <text> | add <n> <times> [whole]

const { spinalCore, FileSystem, Str } = require('..');

const [port, password, p, start, what, arg, times, whole] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (whole === 'whole') FileSystem.merge_ops = false;

(async () => {
  const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
  const root = await spinalCore.load(conn, p);
  await sleep(Math.max(0, Number(start) - Date.now()));
  if (what === 'push') root.items.push(new Str(arg));
  else for (let i = 0; i < Number(times); i++) {
    root.counter.add(Number(arg));
    await sleep(Math.random() * 20);
  }
  await sleep(300);
  while (
    Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length ||
    FileSystem._objects_to_send.size || FileSystem._sending_data
  ) {
    await sleep(50);
  }
  await sleep(1500);
  console.log(JSON.stringify({ items: root.items.length, counter: root.counter.get() }));
  process.exit(0);
})();
