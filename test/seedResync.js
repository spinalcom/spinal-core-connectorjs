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

// Stores the graph of resyncCheck.test.js (every kind of model, numbers JavaScript writes in odd ways), prints the ids
// it needs. Run in its own process: the test starts with nothing in memory.
//
//   node seedResync.js <port> <password>

const { spinalCore, FileSystem, Model, Lst, Ptr, Val, Str, Bool, TypedArray_Float64, Directory } = require('..');

const [port, password] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
  const numbers = [0, -0, 0.1, 0.3, 1e21, 1e-7, 123456789012345680000, NaN, Infinity, -Infinity, 2 ** 53 + 2, -1.5e-300, 856.9];
  const target = new Model({ label: 'target' });
  const nodes = Array.from({ length: 300 }, (_, i) =>
    new Model({ name: `node ${i} é 😀 "q" %`, value: i / 7, flags: new Lst([new Bool(i % 2 === 0), new Bool(false)]) })
  );
  const dir = new Directory();
  dir.add_file('a file', new Model({ x: 1 }));
  dir.add_file('another', new Lst([new Str('in a file')]));
  const root = new Model({
    vals: new Lst(numbers.map((n) => new Val(n))),
    s: new Str(''),
    b: new Bool(true),
    nodes: new Lst(nodes),
    ptr: new Ptr(target),
    arr: new TypedArray_Float64([3], [1.5, 2, 1e-300]),
    dir,
  });
  root.add_attr('shared', nodes[3]); // a model reached twice
  await new Promise((resolve, reject) => spinalCore.store(conn, root, '/__users__/admin/resync', () => resolve(), reject));
  while (
    Object.keys(FileSystem._tmp_objects).length || conn._data_to_send.length ||
    FileSystem._objects_to_send.size || FileSystem._sending_data
  ) {
    await sleep(50);
  }
  await sleep(300);
  console.log(JSON.stringify({ name5: nodes[5].name._server_id, value7: nodes[7].value._server_id, name10: nodes[10].name._server_id, s: root.s._server_id }));
  process.exit(0);
})();
