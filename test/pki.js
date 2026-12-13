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

// Test authorities and certificates, made with the openssl command in a temporary folder at each run (no key in the
// repository) : as tests/Integration/tls.py of the hub (native TLS, 4.6.3).

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function openssl(...args) {
  execFileSync('openssl', args, { stdio: 'ignore' });
}

const hasOpenssl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch (error) {
    return false;
  }
})();

class Pki {
  /** an authority (ca) and another one (other_ca), EC P-256 keys */
  constructor(dir) {
    this.dir = dir;
    this.n = 0;
    for (const ca of ['ca', 'other_ca']) {
      openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
        '-keyout', this.p(`${ca}.key`), '-out', this.p(`${ca}.pem`), '-days', '30',
        '-subj', `/CN=Test ${ca}`, '-addext', 'basicConstraints=critical,CA:TRUE',
        '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
    }
    this.ca = this.p('ca.pem');
    this.otherCa = this.p('other_ca.pem');
    this.server = this.issue('localhost', { server: true });
  }

  p(name) {
    return path.join(this.dir, name);
  }

  /** { cert, key } paths of a new certificate of the authority `ca` ('ca' or 'other_ca') */
  issue(cn, { ca = 'ca', server = false, days = 10 } = {}) {
    this.n += 1;
    const base = this.p(`c${this.n}`);
    openssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
      '-keyout', `${base}.key`, '-out', `${base}.csr`, '-subj', `/CN=${cn}`);
    fs.writeFileSync(`${base}.ext`,
      'basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n' +
      (server ? 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' : 'extendedKeyUsage=clientAuth\n'));
    openssl('x509', '-req', '-in', `${base}.csr`, '-CA', this.p(`${ca}.pem`), '-CAkey', this.p(`${ca}.key`),
      '-CAcreateserial', '-out', `${base}.pem`, '-extfile', `${base}.ext`, '-days', String(days));
    fs.chmodSync(`${base}.key`, 0o600);
    return { cert: `${base}.pem`, key: `${base}.key` };
  }

  /** puts a certificate in place of another one, as a renewal does (written aside, renamed over) */
  static replace(from, to) {
    for (const kind of ['key', 'cert']) {
      const tmp = `${to[kind]}.new`;
      fs.copyFileSync(from[kind], tmp);
      fs.renameSync(tmp, to[kind]);
    }
  }
}

module.exports = { Pki, hasOpenssl };
