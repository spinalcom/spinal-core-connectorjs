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


// What a hostile hub (or a man in the middle of a plain HTTP connection) sends must not run code in the program,
// replace the members of a model, or get the hub login sent to another host. Without a hub ; runs the built dist.
//
//   npm test

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { FileSystem, Model, Lst, Str, ModelProcessManager, spinalCore } = require('..');
const { sendXhr } = require('../dist/Utils/sendXhr');

const fs = Object.create(FileSystem.prototype);
const apply = (...lines) =>
  fs.send_data_eval(`var FSo=FileSystem._objects,dUriC=decodeURIComponent;\n${lines.join('\n')}\n`);
after(() => FileSystem._objects_to_send.clear());
let lastId = 0x7e3a00000000;
const newId = () => (lastId += 16);

// the warnings of the connector, kept for the asserts and out of the output
function quiet(fn) {
  const warned = [];
  const warn = console.warn;
  console.warn = (...args) => warned.push(args.join(' '));
  try {
    fn();
  } finally {
    console.warn = warn;
  }
  return warned;
}

describe('a type name of the hub never runs (K02)', () => {
  it('a name written as code makes a Model, the code does not run', () => {
    globalThis.__spinal_k02 = false;
    const name = 'A/**/extends((globalThis.__spinal_k02=true,Object)){};class/**/Z';
    const id = newId();
    const warned = quiet(() => apply(`_w(${id},${JSON.stringify(name)});`));
    assert.equal(globalThis.__spinal_k02, false);
    const m = FileSystem._models.get(id);
    assert.ok(m instanceof Model);
    assert.equal(m.constructor.name, name);
    assert.equal(Object.prototype.hasOwnProperty.call(ModelProcessManager.spinal, name), false);
    assert.ok(warned.some((w) => /not a plain name/.test(w)));
    // the same type again : the same class, no new warning
    const id2 = newId();
    assert.deepEqual(quiet(() => apply(`_w(${id2},${JSON.stringify(name)});`)), []);
    assert.equal(FileSystem._models.get(id2).constructor, m.constructor);
  });

  it('a plain unknown name is registered in spinal, as before', () => {
    const id = newId();
    apply(`_w(${id},"SecurityTestUnknownType");`);
    const m = FileSystem._models.get(id);
    assert.ok(m instanceof Model);
    assert.equal(ModelProcessManager.spinal.SecurityTestUnknownType, m.constructor);
    assert.equal(m.constructor.name, 'SecurityTestUnknownType');
  });

  it('names of members of every object, or of what spinal holds, make a Model', () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'FileSystem', 'spinalCore', 'version', 'class']) {
      const id = newId();
      quiet(() => apply(`_w(${id},${JSON.stringify(name)});`));
      const m = FileSystem._models.get(id);
      assert.ok(m instanceof Model, name);
      assert.equal(m.constructor.name, name);
    }
    assert.equal(Object.getPrototypeOf(ModelProcessManager.spinal), Object.prototype);
    assert.equal(ModelProcessManager.spinal.FileSystem, FileSystem);
    assert.equal(typeof ModelProcessManager.spinal.version, 'string');
  });

  it('in the binary and JSON answers too (made to stop eval)', () => {
    const uv = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; o.push(b); } while (n); return o; };
    const str = (s) => { const b = Buffer.from(s, 'utf8'); return [...uv(b.length), ...b]; };
    globalThis.__spinal_k02 = false;
    const name = 'B/**/extends((globalThis.__spinal_k02=true,Object)){};class/**/Z';
    const idJson = newId();
    const idBin = 4000016;
    quiet(() => fs.send_data_eval({ format: 'json', data: { v: 1, m: [[idJson, name]] } }));
    quiet(() => fs.send_data_eval({ format: 'binary', data: new Uint8Array([1, 1, ...uv(idBin), 0, ...str(name)]) }));
    assert.equal(globalThis.__spinal_k02, false);
    assert.ok(FileSystem._models.get(idJson) instanceof Model);
    assert.ok(FileSystem._models.get(idBin) instanceof Model);
    assert.equal(FileSystem._models.get(idBin).constructor.name, name);
  });

  it('a registered type still makes its class', () => {
    const id = newId();
    apply(`_w(${id},"Lst");`);
    assert.ok(FileSystem._models.get(id) instanceof Lst);
  });

  it('every registered model is still made without an error', () => {
    for (const name of Object.keys(ModelProcessManager._def)) {
      const ctor = ModelProcessManager._def[name];
      if (!(ctor.prototype instanceof Model) && ctor !== Model) continue;
      // made with their data only (new TypedArray_Int32() fails before this change too)
      if (/^TypedArray/.test(name)) continue;
      assert.doesNotThrow(() => new ctor(), name);
    }
  });
});

describe('an attribute name of the hub never replaces a member of the model (K03)', () => {
  function loaded(type, ...names) {
    const id = newId();
    const ids = names.map(() => newId());
    const lines = [`_w(${id},"${type}");`, ...ids.map((sid) => `_w(${sid},"Str");`)];
    ids.forEach((sid, i) => lines.push(`FSo[${sid}].set(dUriC('v${i}'));`));
    lines.push(`FSo[${id}].set_attr({`, ...names.map((n, i) => `${JSON.stringify(n)}:FSo[${ids[i]}],`), '});');
    const warned = quiet(() => apply(...lines));
    return { m: FileSystem._models.get(id), warned };
  }

  it('methods and fields of a Lst stay', () => {
    const { m, warned } = loaded('Lst', 'set_or_push', 'trim', 'destructor', 'mod_attr', 'length', 'toString', '_parents', '_server_id', 'model_id');
    assert.equal(typeof m.set_or_push, 'function');
    assert.equal(typeof m.trim, 'function');
    assert.equal(typeof m.destructor, 'function');
    assert.equal(typeof m.mod_attr, 'function');
    assert.equal(m.length, 0);
    assert.ok(Array.isArray(m._parents));
    assert.equal(typeof m.model_id, 'number');
    assert.deepEqual(m._attribute_names.slice(), []);
    assert.ok(warned.length > 0);
  });

  it('__proto__, constructor, prototype and the methods of Model stay, the other names apply', () => {
    const { m } = loaded('Model', '__proto__', 'constructor', 'prototype', 'set', 'add_attr', 'hasOwnProperty', 'name', 'value');
    assert.equal(Object.getPrototypeOf(m), Model.prototype);
    assert.equal(m.constructor, Model);
    assert.equal(typeof m.set, 'function');
    assert.equal(typeof m.add_attr, 'function');
    assert.deepEqual(m._attribute_names.slice(), ['name', 'value']);
    assert.equal(m.name.get(), 'v6');
    assert.equal(({}).set, undefined);
  });

  it('a map with an own "__proto__" key (binary, JSON answers) leaves the prototype', () => {
    const m = new Model();
    const attrs = JSON.parse('{"__proto__": 1, "_server_id": 2, "ok": 3}');
    quiet(() => m.set_attr(attrs));
    assert.equal(Object.getPrototypeOf(m), Model.prototype);
    assert.equal(m._server_id, undefined);
    assert.deepEqual(m._attribute_names.slice(), ['ok']);
  });

  it('the attributes of a JSON answer ("__proto__" an own key)', () => {
    const id = newId();
    const s1 = newId();
    const s2 = newId();
    const data = JSON.parse(
      `{"v":1,"m":[[${id},"Lst"],[${s1},"Str"],[${s2},"Str"],[${s1},null,"C","x"],[${s2},null,"C","y"],` +
        `[${id},null,"A",{"__proto__":${s1},"set_or_push":${s1},"_server_id":${s2},"ok":${s2}}]]}`
    );
    quiet(() => fs.send_data_eval({ format: 'json', data }));
    const m = FileSystem._models.get(id);
    assert.equal(Object.getPrototypeOf(m), Lst.prototype);
    assert.equal(typeof m.set_or_push, 'function');
    assert.equal(m._server_id, id);
    assert.deepEqual(m._attribute_names.slice(), ['ok']);
  });

  it('add_attr of the program throws for these names, as for a space', () => {
    const l = new Lst();
    assert.throws(() => l.add_attr('set_or_push', 1), /set_or_push/);
    assert.throws(() => new Model().add_attr('__proto__', 1), /__proto__/);
    assert.throws(() => new Model().add_attr('_parents', 1), /_parents/);
    assert.throws(() => new Model().add_attr('a b', 1), /no space/);
  });

  it('the attributes a model already has, and the fields its class declares, stay usable', () => {
    class WithField extends Model {
      constructor() {
        super();
        this.label = undefined; // a field declared by the class (useDefineForClassFields)
        this.add_attr({ label: 'x', count: 1 });
      }
    }
    const w = new WithField();
    assert.equal(w.label.get(), 'x');
    w.set_attr({ label: new Str('y'), count: w.count });
    assert.equal(w.label.get(), 'y');
    w.mod_attr('count', 2);
    assert.equal(w.count.get(), 2);
  });
});

describe('a redirect of the hub is not followed, but the upgrade to https of the same host, once (K05)', () => {
  const net = require('node:net');
  const https = require('node:https');
  const os = require('node:os');
  const path = require('node:path');
  const nodeFs = require('node:fs');
  const { execFileSync } = require('node:child_process');
  const { hubRedirectRefusal } = require('../dist/Utils/hubRedirect');
  const closers = [];
  after(() => closers.forEach((close) => close()));

  // a test certificate for 127.0.0.1, made with openssl, trusted by this process only
  let tls = null;
  try {
    const dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'spinal-redirect-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
      '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')],
      { stdio: 'ignore' });
    tls = { key: nodeFs.readFileSync(path.join(dir, 'key.pem')), cert: nodeFs.readFileSync(path.join(dir, 'cert.pem')) };
    nodeFs.rmSync(dir, { recursive: true, force: true });
    https.globalAgent.options.ca = [tls.cert];
    FileSystem._get_keep_alive_agents();
    FileSystem._httpsAgent.options.ca = [tls.cert];
  } catch (error) {
    tls = null;
  }
  const noTls = tls ? false : 'openssl is needed to make a test certificate';

  // http and https on the same port (the first byte of a TLS connection is 0x16), as a gateway upgrading to https
  const dual = (handler) =>
    new Promise((resolve) => {
      const sockets = new Set();
      const on = (secure) => (req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => handler(req, body, res, secure));
      };
      const plain = http.createServer(on(false));
      const secure = tls ? https.createServer(tls, on(true)) : null;
      const tcp = net.createServer((socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.once('data', (first) => {
          socket.pause();
          socket.unshift(first);
          (first[0] === 0x16 && secure ? secure : plain).emit('connection', socket);
          process.nextTick(() => socket.resume());
        });
      });
      closers.push(() => {
        sockets.forEach((s) => s.destroy());
        tcp.close();
      });
      tcp.listen(0, '127.0.0.1', () => resolve(tcp.address().port));
    });

  it('refuses every redirect but http to https on the same host, same port or 80 to 443', () => {
    const to = (u) => new URL(u);
    assert.equal(hubRedirectRefusal('http://h.test/x', to('https://h.test/x'), 'POST', 307), undefined);
    assert.equal(hubRedirectRefusal('http://h.test:80/x', to('https://h.test:443/x'), 'POST', 308), undefined);
    assert.equal(hubRedirectRefusal('http://h.test:8080/x', to('https://h.test:8080/x'), 'PUT', 307), undefined);
    assert.equal(hubRedirectRefusal('http://h.test/x', to('https://h.test/x'), 'GET', 301), undefined);
    assert.match(hubRedirectRefusal('http://h.test/x', to('https://other.test/x'), 'POST', 307), /another host/);
    assert.match(hubRedirectRefusal('https://h.test/x', to('http://h.test/x'), 'GET', 307), /http to https/);
    assert.match(hubRedirectRefusal('http://h.test/x', to('http://h.test:81/x'), 'GET', 307), /http to https/);
    assert.match(hubRedirectRefusal('http://h.test:8080/x', to('https://h.test/x'), 'POST', 307), /another port/);
    assert.match(hubRedirectRefusal('http://h.test/x', to('https://h.test:8443/x'), 'POST', 307), /another port/);
    // a 301 / 302 turns a POST into a GET without its body
    assert.match(hubRedirectRefusal('http://h.test/x', to('https://h.test/x'), 'POST', 302), /does not keep/);
  });

  it('the session opening ("U user password") is not sent again to another host on a 307 / 308', async () => {
    const got = [];
    const other = await listen((req, body, res) => {
      got.push(body);
      res.end('');
    });
    for (const status of [307, 308]) {
      const hub = await listen((req, body, res) => {
        res.writeHead(status, { Location: `http://127.0.0.1:${other}/sceen/_` });
        res.end('');
      });
      const conn = spinalCore.connect(`http://168:security_test_pw@127.0.0.1:${hub}/`);
      await new Promise((r) => setTimeout(r, 800));
      conn.close();
    }
    assert.deepEqual(got, []);
  });

  it('the session opens through a 307 to https on the same host and port', { skip: noTls }, async () => {
    const seen = [];
    const port = await dual((req, body, res, secure) => {
      seen.push(`${secure ? 'https' : 'http'} ${req.method}`);
      if (!secure) {
        res.writeHead(307, { Location: `https://127.0.0.1:${port}${req.url}` });
        return res.end('');
      }
      const m = /S (\d+) /.exec(body);
      res.writeHead(200, { 'Content-Type': 'application/text', PowerBy: 'SpinalHub v4.2.17' });
      if (req.method === 'GET') return setTimeout(() => res.end(''), 200);
      if (!m) return res.end('');
      res.end(`FileSystem._insts[${m[1]}]._session_num = 'upgraded${m[1]}';FileSystem._timeout_send_func();` +
        `FileSystem._insts[${m[1]}].make_channel();\n`);
    });
    const conn = spinalCore.connect(`http://168:security_test_pw@127.0.0.1:${port}/`);
    await new Promise((r) => setTimeout(r, 900));
    conn.close();
    assert.match(String(conn._session_num), /^upgraded/);
    assert.ok(seen.includes('https POST'));
  });

  it('an account command follows a 307 to https on the same host, with its body', { skip: noTls }, async () => {
    const got = [];
    const port = await dual((req, body, res, secure) => {
      if (!secure) {
        res.writeHead(307, { Location: `https://127.0.0.1:${port}${req.url}` });
        return res.end('');
      }
      got.push({ method: req.method, body });
      res.end('1');
    });
    const answer = await sendXhr(`http://127.0.0.1:${port}/`, '/api/x', 'POST', { 'Content-Type': 'application/json' }, '{"password":"pw"}');
    assert.equal(answer, '1');
    assert.deepEqual(got, [{ method: 'POST', body: '{"password":"pw"}' }]);
  });

  it('a 307 to another host is refused, nothing is sent there', { skip: noTls }, async () => {
    const got = [];
    const port = await dual((req, body, res, secure) => {
      if (!secure) {
        // localhost : the same machine under another host name
        res.writeHead(307, { Location: `https://localhost:${port}${req.url}` });
        return res.end('');
      }
      got.push(body);
      res.end('1');
    });
    await assert.rejects(
      sendXhr(`http://127.0.0.1:${port}/`, '/api/x', 'POST', { authorization: 'Bearer test', 'Content-Type': 'application/json' }, '{"password":"pw"}'),
      (status) => status === 307
    );
    await assert.rejects(sendXhr(`http://127.0.0.1:${port}/`, '/x', 'GET', { authorization: 'Bearer test' }), (s) => s === 307);
    assert.deepEqual(got, []);
  });

  it('https to http is refused, nothing is sent in clear', { skip: noTls }, async () => {
    const got = [];
    const port = await dual((req, body, res, secure) => {
      if (secure) {
        res.writeHead(307, { Location: `http://127.0.0.1:${port}${req.url}` });
        return res.end('');
      }
      got.push(body);
      res.end('1');
    });
    await assert.rejects(
      sendXhr(`https://127.0.0.1:${port}/`, '/api/x', 'POST', { 'Content-Type': 'application/json' }, '{"password":"pw"}'),
      (status) => status === 307
    );
    assert.deepEqual(got, []);
  });

  it('a second hop is refused, even on the same host', { skip: noTls }, async () => {
    const got = [];
    const port = await dual((req, body, res, secure) => {
      if (!secure) {
        res.writeHead(307, { Location: `https://127.0.0.1:${port}/hop1` });
        return res.end('');
      }
      if (req.url === '/hop1') {
        res.writeHead(307, { Location: `https://127.0.0.1:${port}/hop2` });
        return res.end('');
      }
      got.push(body);
      res.end('1');
    });
    await assert.rejects(
      sendXhr(`http://127.0.0.1:${port}/`, '/api/x', 'POST', { 'Content-Type': 'application/json' }, '{"password":"pw"}'),
      (status) => status === 307
    );
    assert.deepEqual(got, []);
  });

  it('sendXhr still reads a 200, and rejects other statuses with them', async () => {
    const hub = await listen((req, body, res) => {
      if (req.url === '/ok') return res.end(`answer ${req.method} ${body}`);
      res.writeHead(404);
      res.end('no');
    });
    assert.equal(await sendXhr(`http://127.0.0.1:${hub}/`, '/ok', 'POST', { 'Content-Type': 'application/json' }, '{"a":1}'), 'answer POST {"a":1}');
    await assert.rejects(sendXhr(`http://127.0.0.1:${hub}/`, '/missing', 'GET'), (s) => s === 404);
  });

  const listen = (handler) =>
    new Promise((resolve) => {
      const s = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => handler(req, body, res));
      });
      closers.push(() => {
        s.closeAllConnections?.();
        s.close();
      });
      s.listen(0, '127.0.0.1', () => resolve(s.address().port));
    });
});
describe('a JavaScript answer is not run when the hub said it answers in binary / JSON (K01)', () => {
  const servers = [];
  after(() => {
    servers.forEach((s) => s.close());
    FileSystem.strict_answers = false;
    FileSystem.answer_format = 'binary';
  });
  // a fake hub : its version in PowerBy, the session opened by JavaScript that also sets a flag
  const fakeHub = (version) =>
    new Promise((resolve) => {
      const s = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const headers = { 'Content-Type': 'application/text', PowerBy: `SpinalHub v${version}` };
          const m = /S (\d+) /.exec(body);
          if (req.method === 'GET') return setTimeout(() => { res.writeHead(200, headers); res.end(''); }, 300);
          res.writeHead(200, headers);
          if (!m) return res.end('');
          res.end(
            `globalThis.__spinal_k01 = true;FileSystem._insts[${m[1]}]._session_num = 'fakeSession${m[1]}';` +
              `FileSystem._timeout_send_func();FileSystem._insts[${m[1]}].make_channel();\n`
          );
        });
      });
      servers.push(s);
      s.listen(0, '127.0.0.1', () => resolve(s.address().port));
    });
  async function connect(version) {
    globalThis.__spinal_k01 = false;
    const port = await fakeHub(version);
    const errors = [];
    const { log, error } = console;
    console.log = console.error = (...a) => errors.push(a.join(' '));
    const conn = spinalCore.connect(`http://168:security_test_pw@127.0.0.1:${port}/`);
    await new Promise((r) => setTimeout(r, 700));
    Object.assign(console, { log, error });
    conn.close();
    return { ran: globalThis.__spinal_k01, session: conn._session_num, errors };
  }

  it('a hub before 4.4.0 still answers JavaScript (unchanged)', async () => {
    FileSystem.strict_answers = false; // the default, also when the tests run with SPINAL_STRICT_ANSWERS=1
    const r = await connect('4.2.14');
    assert.equal(r.ran, true);
    assert.match(String(r.session), /^fakeSession/);
  });

  it('a hub saying 4.4.0 or later, asked binary, answering JavaScript : refused, not run', async () => {
    FileSystem.strict_answers = false;
    const r = await connect('4.6.2');
    assert.equal(r.ran, false);
    assert.doesNotMatch(String(r.session), /^fakeSession/);
    assert.ok(r.errors.some((e) => /JavaScript answer of the hub was refused/.test(e)));
  });

  it('asked JavaScript (answer_format), a 4.4.0 hub may answer it', async () => {
    FileSystem.answer_format = 'javascript';
    FileSystem.strict_answers = false;
    try {
      const r = await connect('4.6.2');
      assert.equal(r.ran, true);
    } finally {
      FileSystem.answer_format = 'binary';
    }
  });

  it('strict_answers refuses every JavaScript answer, even of an older hub', async () => {
    FileSystem.strict_answers = true;
    try {
      const r = await connect('4.2.14');
      assert.equal(r.ran, false);
      assert.ok(r.errors.some((e) => /strict_answers/.test(e)));
    } finally {
      FileSystem.strict_answers = false;
    }
  });

  it('SPINAL_STRICT_ANSWERS=1 turns strict_answers on', () => {
    const { execFileSync } = require('node:child_process');
    const read = (env) =>
      execFileSync(process.execPath, ['-e', "process.stdout.write(String(require('.').FileSystem.strict_answers))"], {
        cwd: require('node:path').resolve(__dirname, '..'),
        env: { ...process.env, ...env },
      }).toString();
    assert.equal(read({ SPINAL_STRICT_ANSWERS: '1' }), 'true');
    assert.equal(read({ SPINAL_STRICT_ANSWERS: '' }), 'false');
  });
});
