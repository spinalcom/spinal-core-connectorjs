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

// The tests in a range of ports, for a machine shared with other programs:
//
//   SPINAL_TEST_PORTS=18800-18899 NODE_OPTIONS=--require=./test/ports.js node --test --test-concurrency=1 <test files>
//
// Every listen on port 0 (a free port: the hubs, the proxies, the servers of the tests) takes a free port of the
// range instead. One test file at a time: two processes could pick the same port between its check and its use.
// Without SPINAL_TEST_PORTS, nothing changes.

const net = require('net');

function range() {
  const match = /^(\d+)-(\d+)$/.exec(process.env.SPINAL_TEST_PORTS || '');
  if (!match) return null;
  const low = Number(match[1]);
  const high = Number(match[2]);
  return high >= low ? [low, high] : null;
}

const given = new Set();

function pick([low, high]) {
  const size = high - low + 1;
  if (given.size >= size) given.clear();
  for (;;) {
    const port = low + Math.floor(Math.random() * size);
    if (given.has(port)) continue;
    given.add(port);
    return port;
  }
}

const listen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  const ports = range();
  const first = args[0];
  const objectForm = first !== null && typeof first === 'object' && first.port === 0;
  if (!ports || !(first === 0 || objectForm)) return listen.apply(this, args);
  const server = this;
  const callback = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
  if (callback) server.once('listening', callback);
  const emit = server.emit;
  let tries = 0;
  const attempt = () => {
    const port = pick(ports);
    const rest = args.slice(1);
    listen.apply(server, objectForm ? [{ ...first, port }] : [port, ...rest]);
  };
  // a port taken: another one, the error never reaches the listeners of the test
  server.emit = function (event, error, ...more) {
    if (event === 'error' && error && error.code === 'EADDRINUSE' && tries++ < 500) {
      setImmediate(attempt);
      return true;
    }
    if (event === 'listening' || event === 'error') server.emit = emit;
    return emit.call(this, event, error, ...more);
  };
  attempt();
  return server;
};
