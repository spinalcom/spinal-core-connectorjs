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

// Stores the models loadThenWrite.test.js loads, in its own process (the test starts with nothing in memory).
//
//   node seedLoads.js <port> <password> <count>

const { spinalCore, FileSystem, Model } = require('..');

const [port, password, count] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
  for (let i = 0; i < Number(count); i++) {
    const model = new Model({ name: `lw${i}`, value: 0 });
    await new Promise((resolve, reject) =>
      spinalCore.store(conn, model, `/__users__/admin/lw${i}`, () => resolve(), reject)
    );
  }
  while (
    Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length ||
    FileSystem._objects_to_send.size || FileSystem._sending_data
  ) {
    await sleep(50);
  }
  await sleep(300);
  console.log('stored');
  process.exit(0);
})();
