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

// A program started after the graph was stored: searches with find_nodes and loads what it found with load_ptrs,
// starting with nothing in memory. Prints what it got.
//
//   node graphSearchReader.js <port> <user id> <password> <find|rights|old> <json>

const { spinalCore, FileSystem } = require('..');
if (process.env.SPINAL_REQUEST_FORMAT) FileSystem.request_format = process.env.SPINAL_REQUEST_FORMAT;
if (process.env.SPINAL_ANSWER_FORMAT) FileSystem.answer_format = process.env.SPINAL_ANSWER_FORMAT;

const [port, user, password, mode, json] = process.argv.slice(2);
const args = JSON.parse(json);

const attempt = async (fn) => {
  try {
    return { ok: await fn() };
  } catch (error) {
    return { code: error.code, name: error.name, message: error.message };
  }
};

(async () => {
  const conn = spinalCore.connect(`http://${user}:${password}@127.0.0.1:${port}/`);
  const out = {};
  if (mode === 'find') {
    out.results = [];
    for (const [root, q] of args.queries) out.results.push(await attempt(() => conn.find_nodes(root, q)));
    const ids = out.results[args.load].ok.ids;
    out.inMemoryBefore = ids.filter((id) => FileSystem._models.get(id) !== undefined).length;
    const models = await conn.load_ptrs(ids.concat([4])); // 4: no such model
    out.names = models.map((m) => (m ? m.info.name.get() : null));
    out.again = (await conn.load_ptrs(ids.slice(0, 2))).map((m, i) => m === models[i]);
  } else if (mode === 'rights') {
    out.before = await attempt(() => conn.find_nodes(args.root, { types: 'geographicRoom' }));
    await conn.load_ptr(args.root);
    out.after = await attempt(() => conn.find_nodes(args.root, { types: 'geographicRoom' }));
    out.contextById = await attempt(() => conn.find_nodes(args.root, { context: args.context, types: 'geographicRoom' }));
    out.contextByGuid = await attempt(() => conn.find_nodes(args.root, { context: args.contextGuid, types: 'geographicRoom' }));
    out.badQuery = await attempt(() => conn.find_nodes(args.root, { limit: 0 }));
    out.unknownRoot = await attempt(() => conn.find_nodes(987654320, {}));
  } else if (mode === 'old') {
    out.find = await attempt(() => conn.find_nodes(args.root, {}));
    out.version = conn._hub_version;
  }
  console.log(JSON.stringify(out));
  process.exit(0);
})();
