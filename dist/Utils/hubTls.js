"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.effectiveTls = effectiveTls;
exports.hubHttpsAgent = hubHttpsAgent;
exports.hubHttpAgent = hubHttpAgent;
exports.resetHubTls = resetHubTls;
/**
 * The TLS of the requests to the hub in Node : the client certificate a hub with native TLS may ask for
 * (`--tls-client-cert optional|required`, SpinalHub with `--tls-cert`) and the authorities its certificate is
 * checked against.
 * PEM files, read again when they change (a short-lived certificate renewed while the program runs) : the agents are
 * built again, the next connections present the new certificate. Browsers present their own certificates : nothing
 * here runs there.
 */
const FileSystem_1 = require("../FileSystem/FileSystem");
const AGENT_OPTIONS = {
    keepAlive: true,
    keepAliveMsecs: 30000,
    maxSockets: 64,
    maxFreeSockets: 16,
    // an idle connection is closed before the hub closes it (after 3 minutes)
    timeout: 60000,
};
const built = new Map();
let plainHttps;
let plainHttp;
function isNode() {
    return typeof process !== 'undefined' && !!process.versions && !!process.versions.node && typeof require === 'function';
}
function env(name) {
    if (typeof process === 'undefined' || !process.env)
        return undefined;
    const value = process.env[name];
    return value ? value : undefined;
}
/**
 * The TLS files of a connection : its own (spinalCore.connect), else FileSystem.tls, else SPINAL_TLS_CERT,
 * SPINAL_TLS_KEY, SPINAL_TLS_CA (and SPINAL_TLS_PASSPHRASE). Undefined when none is given.
 */
function effectiveTls(own, global) {
    const pick = own && (own.cert || own.key || own.ca) ? own : global && (global.cert || global.key || global.ca) ? global : undefined;
    if (pick)
        return pick;
    const fromEnv = {
        cert: env('SPINAL_TLS_CERT'),
        key: env('SPINAL_TLS_KEY'),
        ca: env('SPINAL_TLS_CA'),
        passphrase: env('SPINAL_TLS_PASSPHRASE'),
    };
    return fromEnv.cert || fromEnv.key || fromEnv.ca ? fromEnv : undefined;
}
function keyOf(tls) {
    return `${tls.cert || ''}\n${tls.key || ''}\n${tls.ca || ''}`;
}
function stampOf(tls) {
    const fs = require('fs');
    return [tls.cert, tls.key, tls.ca]
        .map((file) => {
        if (!file)
            return '-';
        const stat = fs.statSync(file);
        return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    })
        .join('|');
}
/** the reason a set of files can't be used, without their contents */
function reason(error) {
    const code = error && error.code ? `${error.code} ` : '';
    const message = error && error.message ? String(error.message).split('\n')[0] : String(error);
    return `${code}${message}`.slice(0, 300);
}
function files(tls) {
    return [tls.cert && `cert ${tls.cert}`, tls.key && `key ${tls.key}`, tls.ca && `ca ${tls.ca}`].filter(Boolean).join(', ');
}
function load(tls, stamp) {
    const fs = require('fs');
    const https = require('https');
    const nodeTls = require('tls');
    const context = {};
    if (tls.cert)
        context.cert = fs.readFileSync(tls.cert);
    if (tls.key)
        context.key = fs.readFileSync(tls.key);
    if (tls.ca)
        context.ca = fs.readFileSync(tls.ca);
    if (tls.passphrase)
        context.passphrase = tls.passphrase;
    if (!!context.cert !== !!context.key)
        throw new Error('a client certificate needs its key (cert and key)');
    // a key of another certificate, a file that is not PEM : refused here, not at the first connection
    nodeTls.createSecureContext(context);
    return { stamp, checkedAt: Date.now(), httpsAgent: new https.Agent({ ...AGENT_OPTIONS, ...context }) };
}
/**
 * the TLS of these files, read again when they changed (checked at most every FileSystem.tls_check_interval ms). A change that can't
 * be used (a key written before its certificate, a file being replaced) keeps the previous one, logged once. Throws
 * when the files can't be read and nothing was read before.
 */
function current(tls) {
    const key = keyOf(tls);
    const known = built.get(key);
    const now = Date.now();
    if (known && now - known.checkedAt < FileSystem_1.FileSystem.tls_check_interval)
        return known;
    let stamp;
    try {
        stamp = stampOf(tls);
    }
    catch (error) {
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
        if (known)
            console.log(`[hub] TLS files changed (${files(tls)}) : the next connections to the hub use them`);
        return fresh;
    }
    catch (error) {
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
function hubHttpsAgent(tls) {
    if (!isNode())
        return undefined;
    if (!tls) {
        if (!plainHttps) {
            const https = require('https');
            if (typeof https.Agent !== 'function')
                return undefined;
            plainHttps = new https.Agent(AGENT_OPTIONS);
        }
        return plainHttps;
    }
    return current(tls).httpsAgent;
}
/** the keep-alive http.Agent of the requests to the hub (Node), undefined in a browser */
function hubHttpAgent() {
    if (!isNode())
        return undefined;
    if (!plainHttp) {
        const http = require('http');
        if (typeof http.Agent !== 'function')
            return undefined;
        plainHttp = new http.Agent(AGENT_OPTIONS);
    }
    return plainHttp;
}
/** forgets the agents built (tests) */
function resetHubTls() {
    built.clear();
}
//# sourceMappingURL=hubTls.js.map