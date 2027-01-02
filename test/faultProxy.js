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

// An HTTP proxy in front of a hub that answers, delays or loses the requests of each connection as a test says.

const http = require('http');
const { sleep } = require('./realHub');

/**
 * hub: a Hub started. proxy.powerBy: what the hub says it is, in place of what it is. proxy.rule({ who, method, size,
 * text, number, headers }) gives what becomes of a request: undefined, it passes;
 * 'reset', the network loses it; 'cut', the hub runs it and its answer is lost; 'half', the start of its answer comes, then
 * nothing; 'hang', nothing comes; { status, headers }, the proxy answers itself; { wait, then }, later;
 * { held }, it passes and its answer comes once what held(answer) promises is done
 */
async function faultProxy(hub) {
  const proxy = { rule: () => undefined, posts: [], open: new Set() };
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (part) => parts.push(part));
    req.on('error', () => undefined);
    req.on('end', async () => {
      const body = Buffer.concat(parts);
      const one = { who: req.headers['x-conn'], method: req.method, size: body.length, text: body.toString('latin1'), number: req.headers['x-spinal-request'], headers: req.headers, at: Date.now() };
      if (req.method === 'POST') proxy.posts.push(one);
      let does = proxy.rule(one);
      while (does && does.wait !== undefined) {
        await sleep(does.wait);
        does = does.then;
      }
      if (does === 'hang') return;
      if (does === 'reset') return req.socket.destroy();
      if (does && does.status) return res.writeHead(does.status, does.headers).end(does.body || 'the proxy says no');
      const forward = http.request({ host: '127.0.0.1', port: hub.port, method: req.method, path: req.url, headers: req.headers, agent: false }, (answer) => {
        const out = [];
        answer.on('data', (part) => out.push(part));
        answer.on('error', () => req.socket.destroy());
        answer.on('end', async () => {
          if (does && does.held) await does.held(Buffer.concat(out));
          if (does === 'cut') return req.socket.destroy();
          res.writeHead(answer.statusCode, proxy.powerBy === undefined ? answer.headers : { ...answer.headers, powerby: proxy.powerBy });
          const data = Buffer.concat(out);
          if (does === 'half') return void res.write(data.subarray(0, data.length >> 1));
          res.end(data);
        });
      });
      forward.on('error', () => res.headersSent || res.writeHead(502).end('bad gateway'));
      req.socket.on('close', () => req.method === 'GET' && forward.destroy());
      forward.end(body);
    });
  });
  server.on('connection', (socket) => (proxy.open.add(socket), socket.on('close', () => proxy.open.delete(socket))));
  server.keepAliveTimeout = 60000;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  proxy.port = server.address().port;
  /** the requests of this connection are known by that name */
  proxy.name = (conn, who) => {
    conn._axiosInst.interceptors.request.use((config) => (config.headers.set('x-conn', who), config));
    return conn;
  };
  proxy.close = () => {
    proxy.open.forEach((socket) => socket.destroy());
    return new Promise((resolve) => server.close(resolve));
  };
  return proxy;
}

module.exports = { faultProxy };
