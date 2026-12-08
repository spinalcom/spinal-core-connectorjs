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

// Prints the values of the models seedLoads.js stored, as a program started after the test reads them.
//
//   node readLoads.js <port> <password> <count>

const { spinalCore } = require('..');

const [port, password, count] = process.argv.slice(2);

(async () => {
  const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
  const values = [];
  for (let i = 0; i < Number(count); i++) values.push((await spinalCore.load(conn, `/__users__/admin/lw${i}`)).value.get());
  console.log(JSON.stringify(values));
  process.exit(0);
})();
