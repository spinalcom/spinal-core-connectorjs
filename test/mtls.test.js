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

// Client certificates (mTLS) against a hub with native TLS requiring one (SpinalHub with --tls-cert) :
//
//   SPINALHUB_TLS_BIN=/path/to/spinalhub_full_<version> npm test
//
// The certificates are made with openssl in a temporary folder at each run.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { spinalCore, FileSystem, Model, Path, SpinalUserManager } = require('..');
const { Hub, sleep, until, freePort } = require('./realHub');
const { Pki, hasOpenssl } = require('./pki');

const tlsHub = process.env.SPINALHUB_TLS_BIN;
const skip = !tlsHub || !fs.existsSync(tlsHub)
  ? 'set SPINALHUB_TLS_BIN to a spinalhub with native TLS (--tls-cert) to run these tests'
  : !hasOpenssl
    ? 'no openssl command to make the test certificates'
    : false;

/** another program : a POST to the hub over TLS with the client certificate `client` */
function tlsPost(port, ca, client, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: '127.0.0.1', port, method: 'POST', path: '/sceen/_', agent: false, ca: fs.readFileSync(ca),
        ...(client ? { cert: fs.readFileSync(client.cert), key: fs.readFileSync(client.key) } : {}),
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

describe('client certificates (mTLS) with a hub requiring one', { skip, timeout: 180000 }, () => {
  let dir, pki, hub, trust, live, organ, other;
  const conns = [];
  const realExit = process.exit;
  const url = () => `https://168:${hub.password}@127.0.0.1:${hub.port}/`;
  const connect = (settings) => {
    const conn = spinalCore.connect(url(), undefined, settings);
    conns.push(conn);
    return conn;
  };
  const change = async (client, commands) => {
    const answer = await tlsPost(hub.port, pki.ca, client, `U 168 ${hub.password} S 0 E `);
    const session = answer.match(/_session_num = '([^']+)'/)[1];
    return tlsPost(hub.port, pki.ca, client, `s ${session} ${commands}E `);
  };
  const store = (conn, model, name) =>
    new Promise((resolve, reject) => spinalCore.store(conn, model, `/__users__/admin/${name}`, resolve, reject));

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-mtls-'));
    pki = new Pki(fs.mkdtempSync(path.join(dir, 'pki-')));
    organ = pki.issue('organ-test');
    other = pki.issue('other-program');
    // the authorities the hub trusts, a file of its own (switched in the renewal test)
    trust = path.join(dir, 'trust.pem');
    fs.copyFileSync(pki.ca, trust);
    // the files of the organ renewed in place
    live = { cert: path.join(dir, 'live-cert.pem'), key: path.join(dir, 'live-key.pem') };
    Pki.replace(organ, live);
    hub = new Hub(path.join(dir, 'hub'), await freePort(), await freePort());
    hub.binary = tlsHub;
    hub.args = ['--tls-cert', pki.server.cert, '--tls-key', pki.server.key, '--tls-ca', trust,
      '--tls-client-cert', 'required', '--tls-watch', '1'];
    await hub.start();
    FileSystem.reconnect_max_delay = 500;
    FileSystem.tls_check_interval = 200;
    process.exit = () => undefined;
  });

  after(async () => {
    process.exit = realExit;
    for (const conn of conns) conn.close();
    FileSystem.tls = undefined;
    FileSystem.tls_check_interval = 1000;
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('with the client certificate : session, changes both ways, a file up and down', async () => {
    const conn = connect({ tls: { cert: organ.cert, key: organ.key, ca: pki.ca } });
    const m = new Model({ value: 1, text: 'start' });
    await store(conn, m, 'mtls');
    assert.equal(conn.getConnectionStatus().state, 'connected');
    m.value.set(42);
    assert.ok(await until(() => FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 10000));
    await sleep(300);
    const read = await change(other, `l 0 ${m.value._server_id} `);
    assert.match(read, /\.set\(42\)/);
    await change(other, `C ${m.text._server_id} pushed `);
    assert.ok(await until(() => m.text.get() === 'pushed', 10000), m.text.get());
    // a file : the PUT (Node, its own request) and the GET with the certificate
    const data = Buffer.from('mtls file '.repeat(5000));
    const p = new Path(data);
    await store(conn, p, 'mtls-file');
    assert.ok(await until(() => p.remaining.get() === 0 && p.file === undefined, 20000), p.upload_error);
    assert.deepEqual(Buffer.from(await p.download()), data);
    conn.close();
  });

  it('the account commands (SpinalUserManager) present FileSystem.tls', async () => {
    FileSystem.tls = { cert: organ.cert, key: organ.key, ca: pki.ca };
    try {
      const id = await SpinalUserManager.get_user_id(`https://127.0.0.1:${hub.port}/`, 'admin', hub.password);
      assert.ok(parseInt(id, 10) > 0, String(id));
    } finally {
      FileSystem.tls = undefined;
    }
    // without it the hub closes the connection : the command fails
    let failed = false;
    const answer = await SpinalUserManager.get_user_id(`https://127.0.0.1:${hub.port}/`, 'admin', hub.password, undefined, () => {
      failed = true;
    });
    assert.equal(answer, undefined);
    assert.ok(failed);
  });

  it('the environment : SPINAL_TLS_CERT, SPINAL_TLS_KEY, SPINAL_TLS_CA', async () => {
    Object.assign(process.env, { SPINAL_TLS_CERT: organ.cert, SPINAL_TLS_KEY: organ.key, SPINAL_TLS_CA: pki.ca });
    try {
      const conn = connect();
      const m = new Model({ v: 'env' });
      await store(conn, m, 'mtls-env');
      // (the connection before this one closed after following models: this one loads them again first, 'resyncing')
      assert.ok(await until(() => conn.getConnectionStatus().state === 'connected', 10000), conn.getConnectionStatus().state);
      conn.close();
    } finally {
      for (const name of ['SPINAL_TLS_CERT', 'SPINAL_TLS_KEY', 'SPINAL_TLS_CA']) delete process.env[name];
    }
  });

  for (const [title, files] of [
    ['without a client certificate', () => ({ ca: pki.ca })],
    ['with a certificate of another authority', () => ({ ...pki.issue('stranger', { ca: 'other_ca' }), ca: pki.ca })],
    ['with an expired certificate', () => ({ ...pki.issue('expired-organ', { days: -1 }), ca: pki.ca })],
  ]) {
    it(`${title} : no session, the connector keeps trying`, async () => {
      const logged = [];
      const error = console.error;
      console.error = (...args) => logged.push(args.join(' '));
      try {
        const conn = connect({ tls: files() });
        await sleep(3000);
        const status = conn.getConnectionStatus();
        assert.equal(status.state, 'connecting');
        assert.equal(status.sessionsOpened, 0);
        assert.ok(status.lastError && /cannot open a session/.test(status.lastError.message), JSON.stringify(status.lastError));
        conn.close();
      } finally {
        console.error = error;
      }
      // no key in the logs
      assert.ok(!logged.some((line) => /PRIVATE KEY/.test(line)));
    });
  }

  it('the TLS files can not be used (key of another certificate) : said, without their contents', async () => {
    const stranger = pki.issue('mismatch');
    const conn = connect({ tls: { cert: organ.cert, key: stranger.key, ca: pki.ca } });
    await sleep(1500);
    const status = conn.getConnectionStatus();
    assert.equal(status.sessionsOpened, 0);
    assert.ok(status.lastError && /TLS files .* cannot be used/.test(status.lastError.message), JSON.stringify(status.lastError));
    assert.ok(!/PRIVATE KEY|BEGIN/.test(status.lastError.message));
    conn.close();
  });

  it('a renewed certificate is used by the next connections, without a restart', async () => {
    const conn = connect({ tls: { cert: live.cert, key: live.key, ca: pki.ca } });
    const m = new Model({ value: 0, text: '' });
    await store(conn, m, 'mtls-renewal');
    const agentBefore = conn._https_agent();
    // the renewal : a certificate of the other authority, the key written before the certificate (a moment where they
    // do not match : the files read before are kept)
    const renewed = pki.issue('organ-renewed', { ca: 'other_ca' });
    Pki.replace(renewed, live);
    // the hub now trusts the other authority only : the old certificate opens no connection anymore
    const tmp = `${trust}.new`;
    fs.copyFileSync(pki.otherCa, tmp);
    fs.renameSync(tmp, trust);
    const otherRenewed = pki.issue('other-renewed', { ca: 'other_ca' });
    assert.ok(
      await until(() => {
        try {
          return conn._https_agent() !== agentBefore;
        } catch (error) {
          return false;
        }
      }, 5000),
      'the agent was not built again'
    );
    // the hub reads its files again (--tls-watch 1) : the old certificate is refused for a new connection
    let refused = false;
    for (let i = 0; i < 40 && !refused; i++) {
      try {
        await change(other, `l 0 ${m._server_id} `);
        await sleep(250);
      } catch (error) {
        refused = true;
      }
    }
    assert.ok(refused, 'the hub kept trusting the first authority');
    // the connector goes on : changes sent on new connections with the renewed certificate
    m.value.set(7);
    m.text.set('after renewal');
    assert.ok(await until(() => FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 15000));
    await sleep(300);
    const read = await change(otherRenewed, `l 0 ${m.value._server_id} l 1 ${m.text._server_id} `);
    assert.match(read, /\.set\(7\)/);
    assert.match(read, /after%20renewal|after renewal/);
    // and pushes keep coming
    await change(otherRenewed, `C ${m.text._server_id} pushed%20after `);
    assert.ok(await until(() => m.text.get() === 'pushed after', 40000), m.text.get());
    const status = conn.getConnectionStatus();
    assert.equal(status.sessionsOpened, 1);
    conn.close();
  });
});

describe('a hub with native TLS asking no client certificate', { skip, timeout: 120000 }, () => {
  let dir, pki, hub;
  const conns = [];
  const store = (conn, model, name) =>
    new Promise((resolve, reject) => spinalCore.store(conn, model, `/__users__/admin/${name}`, resolve, reject));

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinalhub-tls-'));
    pki = new Pki(fs.mkdtempSync(path.join(dir, 'pki-')));
    hub = new Hub(path.join(dir, 'hub'), await freePort(), await freePort());
    hub.binary = tlsHub;
    hub.args = ['--tls-cert', pki.server.cert, '--tls-key', pki.server.key];
    await hub.start();
    FileSystem.reconnect_max_delay = 500;
  });

  after(async () => {
    for (const conn of conns) conn.close();
    if (hub) await hub.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('https with the authority only : session, a change both ways, a file, an account command', async () => {
    const conn = spinalCore.connect(`https://168:${hub.password}@127.0.0.1:${hub.port}/`, undefined, { tls: { ca: pki.ca } });
    conns.push(conn);
    const m = new Model({ value: 1, text: 'start' });
    await store(conn, m, 'tls-off');
    assert.equal(conn.getConnectionStatus().state, 'connected');
    m.value.set(5);
    assert.ok(await until(() => FileSystem._objects_to_send.size === 0 && !FileSystem._sending_data, 10000));
    const data = Buffer.from('tls file '.repeat(3000));
    const p = new Path(data);
    await store(conn, p, 'tls-off-file');
    assert.ok(await until(() => p.remaining.get() === 0 && p.file === undefined, 20000), p.upload_error);
    assert.deepEqual(Buffer.from(await p.download()), data);
    FileSystem.tls = { ca: pki.ca };
    try {
      const id = await SpinalUserManager.get_user_id(`https://127.0.0.1:${hub.port}/`, 'admin', hub.password);
      assert.ok(parseInt(id, 10) > 0, String(id));
    } finally {
      FileSystem.tls = undefined;
    }
  });

  it('a hub certificate of an authority the program does not trust : no session', async () => {
    const conn = spinalCore.connect(`https://168:${hub.password}@127.0.0.1:${hub.port}/`, undefined, { tls: { ca: pki.otherCa } });
    conns.push(conn);
    const error = console.error;
    console.error = () => undefined;
    try {
      await sleep(2500);
      const status = conn.getConnectionStatus();
      assert.equal(status.sessionsOpened, 0);
      assert.ok(status.lastError && /cannot open a session/.test(status.lastError.message), JSON.stringify(status.lastError));
    } finally {
      console.error = error;
    }
    conn.close();
  });
});
