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
var __values = (this && this.__values) || function(o) {
    var s = typeof Symbol === "function" && Symbol.iterator, m = s && o[s], i = 0;
    if (m) return m.call(o);
    if (o && typeof o.length === "number") return {
        next: function () {
            if (o && i >= o.length) o = void 0;
            return { value: o && o[i++], done: !o };
        }
    };
    throw new TypeError(s ? "Object is not iterable." : "Symbol.iterator is not defined.");
};
exports.__esModule = true;
exports.HubSocket = exports.isSocketLost = exports.SOCKET_LOST = void 0;
var FileSystem_1 = require("./FileSystem");
/** the code of the error of a request whose answer the socket will never bring : sent again by POST */
exports.SOCKET_LOST = 'SPINAL_SOCKET_LOST';
/** the socket closed before the answer of a request */
function isSocketLost(error) {
    return !!error && error.code === exports.SOCKET_LOST;
}
exports.isSocketLost = isSocketLost;
// ms the upgrade and the session message may take before the socket is given up (no 101 within 10 s : refused)
var READY_TIMEOUT = 10000;
var HubSocket = /** @class */ (function () {
    /**
     * @param WebSocketClass the WebSocket of the browser or of Node (22 and later)
     * @param url ws:// or wss:// .../sceen/_?connector=...
     * @param session the session of the long poll, opened by a POST
     * @param dispatcher Node : the undici dispatcher with the client certificate (wss), undefined : the default one
     */
    function HubSocket(WebSocketClass, url, session, dispatcher, events) {
        this.WebSocketClass = WebSocketClass;
        this.url = url;
        this.session = session;
        this.dispatcher = dispatcher;
        this.events = events;
        /** the hub took the session : the pushes come here, requests may be sent */
        this.ready = false;
        /** when it became ready */
        this.readyAt = 0;
        this.ws = null;
        this.opened = false;
        this.ended = false;
        this.pending = [];
        this.pushes = [];
        this.waiter = null;
        this.lastFrameAt = 0;
        this.checking = false;
    }
    HubSocket.prototype.open = function () {
        var _this = this;
        try {
            this.ws = this.dispatcher ? new this.WebSocketClass(this.url, { dispatcher: this.dispatcher }) : new this.WebSocketClass(this.url);
        }
        catch (error) {
            // a url the WebSocket refuses : as a refused upgrade
            setTimeout(function () { return _this.finish(1006, describeError(error)); }, 0);
            return;
        }
        var ws = this.ws;
        ws.binaryType = 'arraybuffer';
        this.readyTimer = setTimeout(function () { return _this.close(4000, _this.opened ? 'no ready frame' : 'no upgrade'); }, READY_TIMEOUT);
        ws.onopen = function () {
            if (_this.ended)
                return;
            _this.opened = true;
            _this.lastFrameAt = Date.now();
            ws.send("s ".concat(_this.session));
        };
        ws.onmessage = function (event) {
            if (!_this.ended)
                _this.frame(event.data);
        };
        // a close event follows
        ws.onerror = function () { return undefined; };
        ws.onclose = function (event) {
            _this.finish(event && typeof event.code === 'number' ? event.code : 1006, event && event.reason ? String(event.reason) : '');
        };
    };
    /**
     * Sends a request : resolves with its answer (a binary answer, possibly empty), rejects with its refusal (as an
     * HTTP error : response.status 400, 413 or 500) or with SOCKET_LOST when the socket closes first. A request not
     * answered within timeout ms (0 : no limit) closes the socket.
     */
    HubSocket.prototype.request = function (body, timeout) {
        var _this = this;
        if (!this.ready || this.ended)
            return Promise.reject(lostError('the WebSocket is not open'));
        var size = typeof body === 'string' ? body.length : body.length;
        return new Promise(function (resolve, reject) {
            var entry = { resolve: resolve, reject: reject, size: size, timer: undefined };
            if (timeout > 0) {
                entry.timer = setTimeout(function () { return _this.close(4000, "no answer within ".concat(Math.round(timeout / 1000), " s")); }, timeout);
            }
            _this.pending.push(entry);
            try {
                _this.ws.send(body);
            }
            catch (error) {
                _this.close(4000, "send failed: ".concat(describeError(error)));
            }
        });
    };
    /** the next push of the hub, in order ; null once the socket closed and every push it brought was taken */
    HubSocket.prototype.nextPush = function () {
        var _this = this;
        if (this.pushes.length > 0)
            return Promise.resolve(this.pushes.shift());
        if (this.ended)
            return Promise.resolve(null);
        return new Promise(function (resolve) {
            _this.waiter = resolve;
        });
    };
    /** closes the socket now : its requests without an answer fail (SOCKET_LOST), the pushes taken stay to be read */
    HubSocket.prototype.close = function (code, reason) {
        if (code === void 0) { code = 1000; }
        if (reason === void 0) { reason = ''; }
        var ws = this.ws;
        this.finish(code, reason);
        if (!ws)
            return;
        try {
            ws.close(code, reason.slice(0, 120));
        }
        catch (error) {
            try {
                ws.close();
            }
            catch (e) {
                // closed already
            }
        }
    };
    HubSocket.prototype.frame = function (data) {
        // every frame of the hub is binary
        if (typeof data === 'string')
            return;
        var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        if (bytes.length === 0)
            return;
        this.lastFrameAt = Date.now();
        var payload = bytes.subarray(1);
        switch (bytes[0]) {
            case 3:
                if (this.ready)
                    return;
                this.ready = true;
                this.readyAt = Date.now();
                clearTimeout(this.readyTimer);
                this.watchIdle();
                this.events.ready();
                return;
            case 0:
                if (this.waiter) {
                    var waiter = this.waiter;
                    this.waiter = null;
                    waiter(payload);
                }
                else {
                    this.pushes.push(payload);
                }
                return;
            case 1:
            case 2: {
                var entry = this.pending.shift();
                if (!entry)
                    return;
                if (entry.timer)
                    clearTimeout(entry.timer);
                if (bytes[0] === 1)
                    entry.resolve(payload);
                else
                    entry.reject(refusal(utf8(payload)));
                return;
            }
            default:
                return;
        }
    };
    /**
     * A connection dead without a close (a NAT or a proxy that forgot it) brings nothing and never closes : after
     * FileSystem.websocket_idle_check ms without a frame, an empty request ; no answer within
     * websocket_check_timeout and the socket is closed.
     */
    HubSocket.prototype.watchIdle = function () {
        var _this = this;
        var every = Math.max(1000, Math.min(30000, FileSystem_1.FileSystem.websocket_idle_check / 2));
        this.idleTimer = setInterval(function () {
            if (_this.ended || _this.checking || FileSystem_1.FileSystem.websocket_idle_check <= 0)
                return;
            if (Date.now() - _this.lastFrameAt < FileSystem_1.FileSystem.websocket_idle_check)
                return;
            _this.checking = true;
            _this.request('E ', FileSystem_1.FileSystem.websocket_check_timeout).then(function () {
                _this.checking = false;
            }, function () {
                _this.checking = false;
            });
        }, every);
        // the socket keeps a Node process running, not this timer
        if (this.idleTimer && typeof this.idleTimer.unref === 'function')
            this.idleTimer.unref();
    };
    HubSocket.prototype.finish = function (code, reason) {
        var e_1, _a;
        if (this.ended)
            return;
        this.ended = true;
        clearTimeout(this.readyTimer);
        if (this.idleTimer)
            clearInterval(this.idleTimer);
        var largest = 0;
        var pending = this.pending.splice(0, this.pending.length);
        try {
            for (var pending_1 = __values(pending), pending_1_1 = pending_1.next(); !pending_1_1.done; pending_1_1 = pending_1.next()) {
                var entry = pending_1_1.value;
                if (entry.timer)
                    clearTimeout(entry.timer);
                largest = Math.max(largest, entry.size);
                entry.reject(lostError("the WebSocket closed (".concat(code).concat(reason ? " ".concat(reason) : '', ") before the answer")));
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (pending_1_1 && !pending_1_1.done && (_a = pending_1["return"])) _a.call(pending_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
        if (this.waiter) {
            var waiter = this.waiter;
            this.waiter = null;
            waiter(null);
        }
        var ws = this.ws;
        if (ws) {
            ws.onmessage = null;
            ws.onopen = null;
        }
        var wasReady = this.ready;
        this.ready = false;
        this.events.end({ code: code, reason: reason, opened: this.opened, ready: wasReady, largest: largest });
    };
    return HubSocket;
}());
exports.HubSocket = HubSocket;
function lostError(message) {
    return Object.assign(new Error(message), { code: exports.SOCKET_LOST });
}
/** a frame tag 2 as the error of a POST : what HubConnection classifies (malformed, too_large, hub_error) */
function refusal(text) {
    var match = /^(\d{3})\s*([\s\S]*)$/.exec(text);
    var status = match ? Number(match[1]) : 500;
    var why = match ? match[2] : text;
    // the 500 of a command that failed on the hub, as the hub answers it to a POST
    var data = status === 500 ? "An error occurred: 'internal error'" : why;
    return Object.assign(new Error("HTTP ".concat(status, " ").concat(why).trim()), { response: { status: status, data: data, headers: {} } });
}
function utf8(bytes) {
    if (typeof TextDecoder !== 'undefined')
        return new TextDecoder().decode(bytes);
    var text = '';
    for (var i = 0; i < bytes.length; i++)
        text += String.fromCharCode(bytes[i]);
    return text;
}
function describeError(error) {
    return (error && (error.message || error.code)) || String(error);
}
//# sourceMappingURL=HubSocket.js.map