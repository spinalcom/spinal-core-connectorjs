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
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
exports.__esModule = true;
exports.resetHubTls = exports.hubWebSocketDispatcher = exports.hubHttpAgent = exports.hubHttpsAgent = exports.effectiveTls = void 0;
/**
 * The TLS of the requests to the hub in Node : the client certificate a hub with native TLS may ask for
 * (`--tls-client-cert optional|required`, SpinalHub 4.6.3) and the authorities its certificate is checked against.
 * PEM files, read again when they change (a short-lived certificate renewed while the program runs) : the agents are
 * built again, the next connections present the new certificate. Browsers present their own certificates : nothing
 * here runs there.
 */
var FileSystem_1 = require("../FileSystem/FileSystem");
var AGENT_OPTIONS = {
    keepAlive: true,
    keepAliveMsecs: 30000,
    maxSockets: 64,
    maxFreeSockets: 16,
    // an idle connection is closed before the hub closes it (after 3 minutes)
    timeout: 60000
};
var built = new Map();
var plainHttps;
var plainHttp;
function isNode() {
    return typeof process !== 'undefined' && !!process.versions && !!process.versions.node && typeof require === 'function';
}
function env(name) {
    if (typeof process === 'undefined' || !process.env)
        return undefined;
    var value = process.env[name];
    return value ? value : undefined;
}
/**
 * The TLS files of a connection : its own (spinalCore.connect), else FileSystem.tls, else SPINAL_TLS_CERT,
 * SPINAL_TLS_KEY, SPINAL_TLS_CA (and SPINAL_TLS_PASSPHRASE). Undefined when none is given.
 */
function effectiveTls(own, global) {
    var pick = own && (own.cert || own.key || own.ca) ? own : global && (global.cert || global.key || global.ca) ? global : undefined;
    if (pick)
        return pick;
    var fromEnv = {
        cert: env('SPINAL_TLS_CERT'),
        key: env('SPINAL_TLS_KEY'),
        ca: env('SPINAL_TLS_CA'),
        passphrase: env('SPINAL_TLS_PASSPHRASE')
    };
    return fromEnv.cert || fromEnv.key || fromEnv.ca ? fromEnv : undefined;
}
exports.effectiveTls = effectiveTls;
function keyOf(tls) {
    return "".concat(tls.cert || '', "\n").concat(tls.key || '', "\n").concat(tls.ca || '');
}
function stampOf(tls) {
    var fs = require('fs');
    return [tls.cert, tls.key, tls.ca]
        .map(function (file) {
        if (!file)
            return '-';
        var stat = fs.statSync(file);
        return "".concat(stat.mtimeMs, ":").concat(stat.size, ":").concat(stat.ino);
    })
        .join('|');
}
/** the reason a set of files can't be used, without their contents */
function reason(error) {
    var code = error && error.code ? "".concat(error.code, " ") : '';
    var message = error && error.message ? String(error.message).split('\n')[0] : String(error);
    return "".concat(code).concat(message).slice(0, 300);
}
function files(tls) {
    return [tls.cert && "cert ".concat(tls.cert), tls.key && "key ".concat(tls.key), tls.ca && "ca ".concat(tls.ca)].filter(Boolean).join(', ');
}
function load(tls, stamp) {
    var fs = require('fs');
    var https = require('https');
    var nodeTls = require('tls');
    var context = {};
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
    return { stamp: stamp, checkedAt: Date.now(), httpsAgent: new https.Agent(__assign(__assign({}, AGENT_OPTIONS), context)), context: context };
}
/**
 * the TLS of these files, read again when they changed (checked at most every FileSystem.tls_check_interval ms). A change that can't
 * be used (a key written before its certificate, a file being replaced) keeps the previous one, logged once. Throws
 * when the files can't be read and nothing was read before.
 */
function current(tls) {
    var key = keyOf(tls);
    var known = built.get(key);
    var now = Date.now();
    if (known && now - known.checkedAt < FileSystem_1.FileSystem.tls_check_interval)
        return known;
    var stamp;
    try {
        stamp = stampOf(tls);
    }
    catch (error) {
        if (known) {
            known.checkedAt = now;
            if (known.failedStamp !== 'missing') {
                known.failedStamp = 'missing';
                console.error("[hub] the TLS files (".concat(files(tls), ") cannot be read (").concat(reason(error), ") : the ones read before are kept"));
            }
            return known;
        }
        throw new Error("the TLS files (".concat(files(tls), ") cannot be read: ").concat(reason(error)));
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
        var fresh = load(tls, stamp);
        built.set(key, fresh);
        if (known)
            console.log("[hub] TLS files changed (".concat(files(tls), ") : the next connections to the hub use them"));
        return fresh;
    }
    catch (error) {
        if (known) {
            known.checkedAt = now;
            known.failedStamp = stamp;
            console.error("[hub] the TLS files (".concat(files(tls), ") changed but cannot be used (").concat(reason(error), ") : the ones read before are kept"));
            return known;
        }
        throw new Error("the TLS files (".concat(files(tls), ") cannot be used: ").concat(reason(error)));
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
            var https = require('https');
            if (typeof https.Agent !== 'function')
                return undefined;
            plainHttps = new https.Agent(AGENT_OPTIONS);
        }
        return plainHttps;
    }
    return current(tls).httpsAgent;
}
exports.hubHttpsAgent = hubHttpsAgent;
/** the keep-alive http.Agent of the requests to the hub (Node), undefined in a browser */
function hubHttpAgent() {
    if (!isNode())
        return undefined;
    if (!plainHttp) {
        var http = require('http');
        if (typeof http.Agent !== 'function')
            return undefined;
        plainHttp = new http.Agent(AGENT_OPTIONS);
    }
    return plainHttp;
}
exports.hubHttpAgent = hubHttpAgent;
/**
 * The undici dispatcher of a WebSocket (wss) with these TLS files, Node 22 and later (its global WebSocket takes
 * { dispatcher }) : built with the class of the global dispatcher of undici, the fetch of Node, which Node does not
 * export. Undefined without TLS files (the default dispatcher), null when it can't be built (no WebSocket then : the
 * long poll carries the certificate).
 */
function hubWebSocketDispatcher(tls) {
    if (!tls || !isNode())
        return undefined;
    var state = current(tls);
    if (state.dispatcher)
        return state.dispatcher;
    // the global WebSocket loads undici, which sets its global dispatcher
    if (typeof globalThis.WebSocket !== 'function')
        return null;
    var global = globalThis[Symbol["for"]('undici.globalDispatcher.1')];
    var Agent = global && global.constructor;
    if (typeof Agent !== 'function')
        return null;
    try {
        state.dispatcher = new Agent({ connect: __assign({}, state.context) });
    }
    catch (error) {
        return null;
    }
    return state.dispatcher;
}
exports.hubWebSocketDispatcher = hubWebSocketDispatcher;
/** forgets the agents built (tests) */
function resetHubTls() {
    built.clear();
}
exports.resetHubTls = resetHubTls;
//# sourceMappingURL=hubTls.js.map