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

/**
 * The TLS of the requests to the hub in Node : the client certificate a hub with native TLS may ask for
 * (`--tls-client-cert optional|required`, SpinalHub 4.6.3) and the authorities its certificate is checked against.
 * PEM files, read again when they change (a short-lived certificate renewed while the program runs) : the agents are
 * built again, the next connections present the new certificate. Browsers present their own certificates : nothing
 * here runs there.
 */

import { FileSystem } from '../FileSystem/FileSystem';

/** PEM files (paths) for the HTTPS / WSS connections to the hub (Node) */
export interface IHubTlsOptions {
  /** the client certificate, then its intermediates */
  cert?: string;
  /** the private key of the client certificate */
  key?: string;
  /** the authorities the certificate of the hub is checked against, instead of the ones of the system */
  ca?: string;
  /** the passphrase of the key, if it has one */
  passphrase?: string;
}

interface Built {
  // the mtime and size of each file when read
  stamp: string;
  checkedAt: number;
  httpsAgent: any;
  // an undici Agent for the WebSocket (wss), built when first asked
  dispatcher?: any;
  // the contents read, for the dispatcher
  context: { cert?: Buffer; key?: Buffer; ca?: Buffer; passphrase?: string };
  // a stamp that failed to load (logged once)
  failedStamp?: string;
}

const AGENT_OPTIONS = {
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 64,
  maxFreeSockets: 16,
  // an idle connection is closed before the hub closes it (after 3 minutes)
  timeout: 60000,
};

const built = new Map<string, Built>();
let plainHttps: any;
let plainHttp: any;

function isNode(): boolean {
  return typeof process !== 'undefined' && !!process.versions && !!process.versions.node && typeof require === 'function';
}

function env(name: string): string | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined;
  const value = process.env[name];
  return value ? value : undefined;
}

/**
 * The TLS files of a connection : its own (spinalCore.connect), else FileSystem.tls, else SPINAL_TLS_CERT,
 * SPINAL_TLS_KEY, SPINAL_TLS_CA (and SPINAL_TLS_PASSPHRASE). Undefined when none is given.
 */
export function effectiveTls(own?: IHubTlsOptions, global?: IHubTlsOptions): IHubTlsOptions | undefined {
  const pick = own && (own.cert || own.key || own.ca) ? own : global && (global.cert || global.key || global.ca) ? global : undefined;
  if (pick) return pick;
  const fromEnv: IHubTlsOptions = {
    cert: env('SPINAL_TLS_CERT'),
    key: env('SPINAL_TLS_KEY'),
    ca: env('SPINAL_TLS_CA'),
    passphrase: env('SPINAL_TLS_PASSPHRASE'),
  };
  return fromEnv.cert || fromEnv.key || fromEnv.ca ? fromEnv : undefined;
}

function keyOf(tls: IHubTlsOptions): string {
  return `${tls.cert || ''}\n${tls.key || ''}\n${tls.ca || ''}`;
}

function stampOf(tls: IHubTlsOptions): string {
  const fs = require('fs');
  return [tls.cert, tls.key, tls.ca]
    .map((file) => {
      if (!file) return '-';
      const stat = fs.statSync(file);
      return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    })
    .join('|');
}

/** the reason a set of files can't be used, without their contents */
function reason(error: any): string {
  const code = error && error.code ? `${error.code} ` : '';
  const message = error && error.message ? String(error.message).split('\n')[0] : String(error);
  return `${code}${message}`.slice(0, 300);
}

function files(tls: IHubTlsOptions): string {
  return [tls.cert && `cert ${tls.cert}`, tls.key && `key ${tls.key}`, tls.ca && `ca ${tls.ca}`].filter(Boolean).join(', ');
}

function load(tls: IHubTlsOptions, stamp: string): Built {
  const fs = require('fs');
  const https = require('https');
  const nodeTls = require('tls');
  const context: Built['context'] = {};
  if (tls.cert) context.cert = fs.readFileSync(tls.cert);
  if (tls.key) context.key = fs.readFileSync(tls.key);
  if (tls.ca) context.ca = fs.readFileSync(tls.ca);
  if (tls.passphrase) context.passphrase = tls.passphrase;
  if (!!context.cert !== !!context.key) throw new Error('a client certificate needs its key (cert and key)');
  // a key of another certificate, a file that is not PEM : refused here, not at the first connection
  nodeTls.createSecureContext(context);
  return { stamp, checkedAt: Date.now(), httpsAgent: new https.Agent({ ...AGENT_OPTIONS, ...context }), context };
}

/**
 * the TLS of these files, read again when they changed (checked at most every FileSystem.tls_check_interval ms). A change that can't
 * be used (a key written before its certificate, a file being replaced) keeps the previous one, logged once. Throws
 * when the files can't be read and nothing was read before.
 */
function current(tls: IHubTlsOptions): Built {
  const key = keyOf(tls);
  const known = built.get(key);
  const now = Date.now();
  if (known && now - known.checkedAt < FileSystem.tls_check_interval) return known;
  let stamp: string;
  try {
    stamp = stampOf(tls);
  } catch (error) {
    if (known) {
      known.checkedAt = now;
      if (known.failedStamp !== 'missing') {
        known.failedStamp = 'missing';
        console.error(`[hub] the TLS files (${files(tls)}) cannot be read (${reason(error)}) : the ones read before are kept`);
      }
      return known;
    }
    throw new Error(`the TLS files (${files(tls)}) cannot be read: ${reason(error)}`);
  }
  if (known && known.stamp === stamp) {
    known.checkedAt = now;
    return known;
  }
  if (known && known.failedStamp === stamp) {
    known.checkedAt = now;
    return known;
  }
  try {
    const fresh = load(tls, stamp);
    built.set(key, fresh);
    if (known) console.log(`[hub] TLS files changed (${files(tls)}) : the next connections to the hub use them`);
    return fresh;
  } catch (error) {
    if (known) {
      known.checkedAt = now;
      known.failedStamp = stamp;
      console.error(`[hub] the TLS files (${files(tls)}) changed but cannot be used (${reason(error)}) : the ones read before are kept`);
      return known;
    }
    throw new Error(`the TLS files (${files(tls)}) cannot be used: ${reason(error)}`);
  }
}

/**
 * The https.Agent for a request to the hub (Node) : keep-alive, with the client certificate and the authorities of
 * these TLS files when given. Undefined in a browser.
 */
export function hubHttpsAgent(tls: IHubTlsOptions | undefined): any {
  if (!isNode()) return undefined;
  if (!tls) {
    if (!plainHttps) {
      const https = require('https');
      if (typeof https.Agent !== 'function') return undefined;
      plainHttps = new https.Agent(AGENT_OPTIONS);
    }
    return plainHttps;
  }
  return current(tls).httpsAgent;
}

/** the keep-alive http.Agent of the requests to the hub (Node), undefined in a browser */
export function hubHttpAgent(): any {
  if (!isNode()) return undefined;
  if (!plainHttp) {
    const http = require('http');
    if (typeof http.Agent !== 'function') return undefined;
    plainHttp = new http.Agent(AGENT_OPTIONS);
  }
  return plainHttp;
}

/**
 * The undici dispatcher of a WebSocket (wss) with these TLS files, Node 22 and later (its global WebSocket takes
 * { dispatcher }) : built with the class of the global dispatcher of undici, the fetch of Node, which Node does not
 * export. Undefined without TLS files (the default dispatcher), null when it can't be built (no WebSocket then : the
 * long poll carries the certificate).
 */
export function hubWebSocketDispatcher(tls: IHubTlsOptions | undefined): any {
  if (!tls || !isNode()) return undefined;
  const state = current(tls);
  if (state.dispatcher) return state.dispatcher;
  // the global WebSocket loads undici, which sets its global dispatcher
  if (typeof (globalThis as any).WebSocket !== 'function') return null;
  const global = (globalThis as any)[Symbol.for('undici.globalDispatcher.1')];
  const Agent = global && global.constructor;
  if (typeof Agent !== 'function') return null;
  try {
    state.dispatcher = new Agent({ connect: { ...state.context } });
  } catch (error) {
    return null;
  }
  return state.dispatcher;
}

/** forgets the agents built (tests) */
export function resetHubTls(): void {
  built.clear();
}
