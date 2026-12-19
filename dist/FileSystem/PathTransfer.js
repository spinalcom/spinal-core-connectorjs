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
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (_) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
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
exports._fileSize = exports.pathFileRequest = exports.pathFileUrl = exports.savePathAs = exports.downloadPathBlob = exports.downloadPath = exports.uploadPath = exports.PathTransferError = void 0;
var FileSystem_1 = require("./FileSystem");
var getUrlPath_1 = require("../Utils/getUrlPath");
var waitTimeout_1 = require("../Utils/waitTimeout");
/** a download or an upload that stopped for good */
var PathTransferError = /** @class */ (function (_super) {
    __extends(PathTransferError, _super);
    function PathTransferError(message, status) {
        var _this = _super.call(this, message) || this;
        _this.status = status;
        // ES3 / ES5 target : instanceof works only with the prototype set back
        Object.setPrototypeOf(_this, PathTransferError.prototype);
        _this.name = 'PathTransferError';
        return _this;
    }
    return PathTransferError;
}(Error));
exports.PathTransferError = PathTransferError;
function statusOf(error) {
    var _a, _b;
    return (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.status;
}
/** what to do after a failed request */
function kindOf(error) {
    var status = statusOf(error);
    if (status === undefined)
        return 'retry';
    if (status === 401 || status === 403)
        return 'rejected';
    if (status === 404)
        return 'missing';
    // a request the hub (400) or a proxy (413, 414) will never take
    if (status === 400 || status === 413 || status === 414)
        return 'refused';
    return 'retry';
}
function describe(error) {
    var status = statusOf(error);
    if (status)
        return "HTTP ".concat(status);
    return (error === null || error === void 0 ? void 0 : error.code) || (error === null || error === void 0 ? void 0 : error.message) || String(error);
}
function backoff(failures) {
    var delay = Math.min(30000, 500 * Math.pow(2, Math.max(0, failures - 1)));
    return delay * (0.8 + Math.random() * 0.4);
}
function serverIdOf(path) {
    var id = typeof path === 'number' ? path : path._server_id;
    if (typeof id !== 'number' || id & 3) {
        throw new PathTransferError('the Path is not on the hub yet (no server id)');
    }
    return id;
}
/** AbortController for Node 14 (no global one) : what axios and the transfers here use of it */
var FallbackAbort = /** @class */ (function () {
    function FallbackAbort() {
        var _this = this;
        this.listeners = [];
        this.signal = {
            aborted: false,
            addEventListener: function (_type, listener) {
                _this.listeners.push(listener);
            },
            removeEventListener: function (_type, listener) {
                var i = _this.listeners.indexOf(listener);
                if (i >= 0)
                    _this.listeners.splice(i, 1);
            }
        };
    }
    FallbackAbort.prototype.abort = function () {
        if (this.signal.aborted)
            return;
        this.signal.aborted = true;
        this.listeners.slice().forEach(function (listener) { return listener(); });
    };
    return FallbackAbort;
}());
function newAbort() {
    return typeof AbortController !== 'undefined' ? new AbortController() : new FallbackAbort();
}
/** an AbortController aborted when nothing moved for FileSystem.transfer_stall_timeout ms, or by the caller */
var Watchdog = /** @class */ (function () {
    function Watchdog(signal) {
        var _this = this;
        this.signal = signal;
        this.controller = newAbort();
        this.stalled = false;
        this.timer = null;
        this.onAbort = function () { return _this.controller.abort(); };
        if (signal) {
            if (signal.aborted)
                this.controller.abort();
            else
                signal.addEventListener('abort', this.onAbort);
        }
        this.kick();
    }
    Watchdog.prototype.kick = function () {
        this.arm(FileSystem_1.FileSystem.transfer_stall_timeout);
    };
    /**
     * the whole body is handed to the network : the answer comes once the buffers on the way drained, which takes
     * long on a slow link with nothing to watch meanwhile. Waits ms for it (0 : forever)
     */
    Watchdog.prototype.waitAnswer = function (ms) {
        this.arm(ms);
    };
    Watchdog.prototype.arm = function (ms) {
        var _this = this;
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        if (ms <= 0)
            return;
        this.timer = setTimeout(function () {
            _this.stalled = true;
            _this.controller.abort();
        }, ms);
    };
    Watchdog.prototype.done = function () {
        if (this.timer)
            clearTimeout(this.timer);
        if (this.signal)
            this.signal.removeEventListener('abort', this.onAbort);
    };
    return Watchdog;
}());
function sizeOf(file) {
    if (file == null)
        return 0;
    if (typeof file.size === 'number')
        return file.size; // Blob, File
    if (typeof file.byteLength === 'number')
        return file.byteLength; // Buffer, ArrayBuffer, typed arrays
    if (typeof file.length === 'number')
        return file.length;
    return 0;
}
exports._fileSize = sizeOf;
var UPLOAD_CHUNK = 65536;
/**
 * A PUT in Node, written to the socket slice by slice as it takes them : onSent gets the bytes the socket took. axios
 * counts the bytes it buffered, the whole file at once : its progress jumped to the end at the start, and the stall
 * timeout stopped slow uploads that were going well.
 */
function nodePut(fs, url, headers, file, signal, onSent) {
    var secure = /^https:/.test(url);
    var lib = secure ? require('https') : require('http');
    var all = __assign(__assign({}, headers), { 'Content-Length': String(file.length) });
    if (fs._accessToken)
        all.authorization = fs._accessToken;
    return new Promise(function (resolve, reject) {
        var settled = false;
        var fail = function (error) {
            if (settled)
                return;
            settled = true;
            reject(error);
        };
        var req = lib.request(url, { method: 'PUT', headers: all, agent: secure ? FileSystem_1.FileSystem._httpsAgent : FileSystem_1.FileSystem._httpAgent }, function (res) {
            var chunks = [];
            res.on('data', function (chunk) {
                chunks.push(chunk);
            });
            res.on('error', fail);
            res.on('end', function () {
                var status = res.statusCode;
                if (status >= 200 && status < 300) {
                    if (!settled) {
                        settled = true;
                        resolve({ status: status, headers: res.headers });
                    }
                    return;
                }
                fail(Object.assign(new Error("HTTP ".concat(status)), {
                    response: { status: status, headers: res.headers, data: Buffer.concat(chunks).toString() }
                }));
            });
        });
        var onAbort = function () {
            req.destroy(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }));
        };
        if (signal.aborted)
            return onAbort();
        signal.addEventListener('abort', onAbort);
        req.on('error', fail);
        req.on('close', function () {
            signal.removeEventListener('abort', onAbort);
            fail(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
        });
        var at = 0;
        var pump = function () {
            while (at < file.length) {
                var end = Math.min(file.length, at + UPLOAD_CHUNK);
                var flowing = req.write(file.subarray(at, end));
                at = end;
                if (!flowing) {
                    req.once('drain', function () {
                        onSent(at);
                        pump();
                    });
                    return;
                }
            }
            onSent(at);
            req.end();
        };
        pump();
    });
}
/** the session of the FileSystem, once it has one : a closed FileSystem never gets one */
function openSession(fs) {
    return __awaiter(this, void 0, void 0, function () {
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, fs._hub.whenSessionOpen()];
                case 1:
                    _a.sent();
                    return [2 /*return*/, fs._session_num];
            }
        });
    });
}
var uploading = new WeakMap();
/**
 * Sends the file of a Path to the hub, once the hub gave the Path its id : the hub writes it next to its database
 * and sets path.remaining to 0. While the request goes, path.remaining counts down the bytes not sent yet (every
 * FileSystem.upload_progress_interval ms), the other programs that loaded the Path see it move.
 *
 * Interrupted (network, hub restarting, session lost), the file is sent again from the start, with a new session if
 * the hub lost the one of the upload. The hub keeps the file it had until an upload is complete. Given up after
 * FileSystem.transfer_retries failures in a row, or at once when the hub refuses it for good : path.upload_error says
 * why, path.upload() tries again.
 */
function uploadPath(path, fs) {
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    var running = uploading.get(path);
    if (running)
        return running;
    // counted while it goes : the browser tab asks before closing (FileSystem.hasPendingChanges)
    FileSystem_1.FileSystem._uploads_in_flight++;
    var upload = runUpload(path, fs).then(function () {
        uploading["delete"](path);
        FileSystem_1.FileSystem._uploads_in_flight--;
    }, function (error) {
        uploading["delete"](path);
        FileSystem_1.FileSystem._uploads_in_flight--;
        throw error;
    });
    uploading.set(path, upload);
    return upload;
}
exports.uploadPath = uploadPath;
/**
 * remaining 0, on the hub too : written even when this side has 0 already (the 0 of the hub, pushed here, may lie
 * under a progress value written from here that reached the hub after it)
 */
function setUploaded(path) {
    if (!path.remaining)
        return;
    if (!path.remaining.set(0))
        path.remaining._signal_change();
}
/** the size of the file the hub has for the Path (a GET of its first byte), undefined : none, or no answer */
function hubFileSize(fs, id) {
    return __awaiter(this, void 0, void 0, function () {
        var watchdog, session, _a, query, headers, open_1, response, range, length_1, error_1;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    watchdog = new Watchdog();
                    _b.label = 1;
                case 1:
                    _b.trys.push([1, 4, 5, 6]);
                    return [4 /*yield*/, openSession(fs)];
                case 2:
                    session = _b.sent();
                    if (fs._hub.isClosed())
                        return [2 /*return*/, undefined];
                    _a = fs._session_transport(session, "u=".concat(id), 'file'), query = _a.query, headers = _a.headers;
                    headers.Range = 'bytes=0-0';
                    open_1 = FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
                    return [4 /*yield*/, open_1(fs, (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal)];
                case 3:
                    response = _b.sent();
                    range = /\/(\d+)$/.exec(response.header('content-range') || '');
                    length_1 = response.header('content-length');
                    response.cancel();
                    if ((response.status === 206 || response.status === 416) && range)
                        return [2 /*return*/, Number(range[1])];
                    // a hub without ranges : the whole file comes, its length says its size
                    if (response.status === 200 && length_1 !== undefined)
                        return [2 /*return*/, Number(length_1)];
                    return [2 /*return*/, undefined];
                case 4:
                    error_1 = _b.sent();
                    return [2 /*return*/, undefined];
                case 5:
                    watchdog.done();
                    return [7 /*endfinally*/];
                case 6: return [2 /*return*/];
            }
        });
    });
}
function runUpload(path, fs) {
    var _a;
    return __awaiter(this, void 0, void 0, function () {
        var file, id, total, contentType, failures, _loop_1, state_1;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    file = path.file;
                    if (file == null)
                        return [2 /*return*/];
                    id = serverIdOf(path);
                    total = sizeOf(file);
                    contentType = path.mimeType || 'application/octet-stream';
                    path.upload_error = undefined;
                    failures = 0;
                    _loop_1 = function () {
                        var session, _c, query, headers, watchdog, lastProgress, sentWhole, url, onSent_1, putHeaders, response, _d, error_2, kind, why, _e;
                        return __generator(this, function (_f) {
                            switch (_f.label) {
                                case 0: return [4 /*yield*/, openSession(fs)];
                                case 1:
                                    session = _f.sent();
                                    if (fs._hub.isClosed())
                                        return [2 /*return*/, { value: void 0 }];
                                    _c = fs._session_transport(session, "p=".concat(id), 'put'), query = _c.query, headers = _c.headers;
                                    watchdog = new Watchdog();
                                    lastProgress = 0;
                                    sentWhole = false;
                                    _f.label = 2;
                                case 2:
                                    _f.trys.push([2, 7, , 12]);
                                    url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query);
                                    onSent_1 = function (sent) {
                                        // the hub answers after the whole body, however long it takes : the watchdog stops a stalled upload
                                        if (sent >= total) {
                                            sentWhole = true;
                                            watchdog.waitAnswer(FileSystem_1.FileSystem.send_timeout);
                                        }
                                        else
                                            watchdog.kick();
                                        var now = Date.now();
                                        if (FileSystem_1.FileSystem.upload_progress_interval <= 0 || now - lastProgress < FileSystem_1.FileSystem.upload_progress_interval) {
                                            return;
                                        }
                                        lastProgress = now;
                                        var left = Math.max(0, total - sent);
                                        // 0 is set once the hub has the whole file
                                        if (left > 0 && path.remaining)
                                            path.remaining.set(left);
                                    };
                                    putHeaders = __assign(__assign({}, headers), { 'X-Content-Type': contentType });
                                    if (!(FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' && file instanceof Uint8Array)) return [3 /*break*/, 4];
                                    return [4 /*yield*/, nodePut(fs, url, putHeaders, file, watchdog.controller.signal, onSent_1)];
                                case 3:
                                    _d = _f.sent();
                                    return [3 /*break*/, 6];
                                case 4: return [4 /*yield*/, fs._axiosInst.put(url, file, {
                                        headers: putHeaders,
                                        signal: watchdog.controller.signal,
                                        timeout: 0,
                                        // in a browser, the progress of the request on the network
                                        onUploadProgress: function (event) { return onSent_1(event.loaded); }
                                    })];
                                case 5:
                                    _d = _f.sent();
                                    _f.label = 6;
                                case 6:
                                    response = _d;
                                    watchdog.done();
                                    fs._hub.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
                                    if (path.file === file)
                                        delete path.file;
                                    setUploaded(path);
                                    return [2 /*return*/, { value: void 0 }];
                                case 7:
                                    error_2 = _f.sent();
                                    watchdog.done();
                                    if (fs._hub.isClosed())
                                        return [2 /*return*/, { value: void 0 }];
                                    kind = kindOf(error_2);
                                    why = watchdog.stalled ? 'stalled' : describe(error_2);
                                    if (kind === 'missing' || kind === 'refused') {
                                        return [2 /*return*/, { value: giveUp(path, "the hub refused the file of Path ".concat(id, " (").concat(why, ")"), statusOf(error_2)) }];
                                    }
                                    // the hub restarted : the session of the upload is gone, the connection opens a new one
                                    if (kind === 'rejected')
                                        fs._hub.rejectedByHub(session, error_2);
                                    _e = sentWhole && total > 0;
                                    if (!_e) return [3 /*break*/, 9];
                                    return [4 /*yield*/, hubFileSize(fs, id)];
                                case 8:
                                    _e = (_f.sent()) === total;
                                    _f.label = 9;
                                case 9:
                                    // the whole file went and its answer did not come : the hub may have it all (it set remaining to 0 then).
                                    // Before, remaining went back to the size on the hub, and stayed there if the next attempts gave up (bug hunt
                                    // 2026-12-19, round 9). A file of this size there is this one (the hub keeps no part of a file)
                                    if (_e) {
                                        if (path.file === file)
                                            delete path.file;
                                        setUploaded(path);
                                        return [2 /*return*/, { value: void 0 }];
                                    }
                                    if (++failures > FileSystem_1.FileSystem.transfer_retries) {
                                        return [2 /*return*/, { value: giveUp(path, "could not send the file of Path ".concat(id, " after ").concat(failures, " attempts (").concat(why, ")"), statusOf(error_2)) }];
                                    }
                                    console.warn("[hub] sending the file of Path ".concat(id, " failed (").concat(why, "), sending it again"));
                                    if (path.remaining)
                                        path.remaining.set(total);
                                    if (!(kind !== 'rejected')) return [3 /*break*/, 11];
                                    return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(backoff(failures))];
                                case 10:
                                    _f.sent();
                                    _f.label = 11;
                                case 11: return [3 /*break*/, 12];
                                case 12: return [2 /*return*/];
                            }
                        });
                    };
                    _b.label = 1;
                case 1:
                    if (!true) return [3 /*break*/, 3];
                    return [5 /*yield**/, _loop_1()];
                case 2:
                    state_1 = _b.sent();
                    if (typeof state_1 === "object")
                        return [2 /*return*/, state_1.value];
                    return [3 /*break*/, 1];
                case 3: return [2 /*return*/];
            }
        });
    });
}
function giveUp(path, message, status) {
    path.upload_error = message;
    console.error("[hub] ".concat(message));
    throw new PathTransferError(message, status);
}
function openNode(fs, url, headers, signal) {
    return __awaiter(this, void 0, void 0, function () {
        var response, stream;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, fs._axiosInst.get(url, {
                        headers: headers,
                        signal: signal,
                        responseType: 'stream',
                        timeout: 0,
                        // a 416 is read, not thrown
                        validateStatus: function (status) { return (status >= 200 && status < 300) || status === 416; }
                    })];
                case 1:
                    response = _a.sent();
                    stream = response.data;
                    return [2 /*return*/, {
                            status: response.status,
                            header: function (name) {
                                var value = response.headers[name];
                                return value == null ? undefined : String(value);
                            },
                            read: function (onChunk) {
                                return new Promise(function (resolve, reject) {
                                    var finished = false;
                                    stream.on('data', function (chunk) { return onChunk(chunk); });
                                    stream.on('end', function () {
                                        finished = true;
                                        resolve();
                                    });
                                    stream.on('error', reject);
                                    // the hub or the network closed the connection before the end
                                    stream.on('aborted', function () { return reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' })); });
                                    stream.on('close', function () {
                                        if (!finished)
                                            reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
                                    });
                                });
                            },
                            cancel: function () { return stream.destroy(); }
                        }];
            }
        });
    });
}
function openBrowser(fs, url, headers, signal) {
    var _a;
    return __awaiter(this, void 0, void 0, function () {
        var all, response, e_1;
        var _this = this;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    all = __assign({}, headers);
                    if (fs._accessToken)
                        all.authorization = fs._accessToken;
                    return [4 /*yield*/, fetch(url, { headers: all, signal: signal, cache: 'no-store' })];
                case 1:
                    response = _b.sent();
                    if (!(!response.ok && response.status !== 416)) return [3 /*break*/, 6];
                    _b.label = 2;
                case 2:
                    _b.trys.push([2, 4, , 5]);
                    return [4 /*yield*/, ((_a = response.body) === null || _a === void 0 ? void 0 : _a.cancel())];
                case 3:
                    _b.sent();
                    return [3 /*break*/, 5];
                case 4:
                    e_1 = _b.sent();
                    return [3 /*break*/, 5];
                case 5: throw Object.assign(new Error("HTTP ".concat(response.status)), { status: response.status });
                case 6: return [2 /*return*/, {
                        status: response.status,
                        header: function (name) { var _a; return (_a = response.headers.get(name)) !== null && _a !== void 0 ? _a : undefined; },
                        read: function (onChunk) { return __awaiter(_this, void 0, void 0, function () {
                            var _a, _b, reader, _c, done, value;
                            return __generator(this, function (_d) {
                                switch (_d.label) {
                                    case 0:
                                        if (!!response.body) return [3 /*break*/, 2];
                                        _a = onChunk;
                                        _b = Uint8Array.bind;
                                        return [4 /*yield*/, response.arrayBuffer()];
                                    case 1:
                                        _a.apply(void 0, [new (_b.apply(Uint8Array, [void 0, _d.sent()]))()]);
                                        return [2 /*return*/];
                                    case 2:
                                        reader = response.body.getReader();
                                        _d.label = 3;
                                    case 3:
                                        if (!true) return [3 /*break*/, 5];
                                        return [4 /*yield*/, reader.read()];
                                    case 4:
                                        _c = _d.sent(), done = _c.done, value = _c.value;
                                        if (done)
                                            return [2 /*return*/];
                                        if (value)
                                            onChunk(value);
                                        return [3 /*break*/, 3];
                                    case 5: return [2 /*return*/];
                                }
                            });
                        }); },
                        cancel: function () {
                            var _a;
                            (_a = response.body) === null || _a === void 0 ? void 0 : _a.cancel()["catch"](function () { return undefined; });
                        }
                    }];
            }
        });
    });
}
function join(chunks, length) {
    var e_2, _a;
    if (typeof Buffer !== 'undefined' && FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node') {
        return Buffer.concat(chunks, length);
    }
    var out = new Uint8Array(length);
    var at = 0;
    try {
        for (var chunks_1 = __values(chunks), chunks_1_1 = chunks_1.next(); !chunks_1_1.done; chunks_1_1 = chunks_1.next()) {
            var chunk = chunks_1_1.value;
            out.set(chunk, at);
            at += chunk.length;
        }
    }
    catch (e_2_1) { e_2 = { error: e_2_1 }; }
    finally {
        try {
            if (chunks_1_1 && !chunks_1_1.done && (_a = chunks_1["return"])) _a.call(chunks_1);
        }
        finally { if (e_2) throw e_2.error; }
    }
    return out;
}
function fetchPath(path, options, fs) {
    var _a, _b, _c;
    return __awaiter(this, void 0, void 0, function () {
        var id, retries, open, chunks, received, total, etag, contentType, failures, restart, _loop_2, state_2;
        return __generator(this, function (_d) {
            switch (_d.label) {
                case 0:
                    id = serverIdOf(path);
                    retries = (_a = options.retries) !== null && _a !== void 0 ? _a : FileSystem_1.FileSystem.transfer_retries;
                    open = FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
                    chunks = [];
                    received = 0;
                    failures = 0;
                    restart = function () {
                        chunks = [];
                        received = 0;
                    };
                    _loop_2 = function () {
                        var session, _e, query, headers, resume, watchdog, response, size, range, length_2, error_3, kind, why, remaining;
                        return __generator(this, function (_f) {
                            switch (_f.label) {
                                case 0:
                                    if ((_b = options.signal) === null || _b === void 0 ? void 0 : _b.aborted)
                                        throw new PathTransferError('download stopped');
                                    return [4 /*yield*/, openSession(fs)];
                                case 1:
                                    session = _f.sent();
                                    if (fs._hub.isClosed())
                                        throw new PathTransferError('the connection to the hub is closed');
                                    _e = fs._session_transport(session, "u=".concat(id), 'file'), query = _e.query, headers = _e.headers;
                                    resume = received > 0 && etag !== undefined;
                                    if (resume) {
                                        headers.Range = "bytes=".concat(received, "-");
                                        headers['If-Range'] = etag;
                                    }
                                    else {
                                        restart();
                                    }
                                    watchdog = new Watchdog(options.signal);
                                    _f.label = 2;
                                case 2:
                                    _f.trys.push([2, 5, , 8]);
                                    return [4 /*yield*/, open(fs, (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal)];
                                case 3:
                                    response = _f.sent();
                                    watchdog.kick();
                                    if (response.status === 416) {
                                        // asked from the end of the file : it is complete only if it still has this size
                                        response.cancel();
                                        size = /\/(\d+)$/.exec(response.header('content-range') || '');
                                        watchdog.done();
                                        if (size && Number(size[1]) === received)
                                            return [2 /*return*/, "break"];
                                        restart();
                                        etag = undefined;
                                        return [2 /*return*/, "continue"];
                                    }
                                    if (response.status === 206) {
                                        range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.header('content-range') || '');
                                        if (!range || Number(range[1]) !== received) {
                                            // not the part asked for : the whole file again
                                            response.cancel();
                                            watchdog.done();
                                            restart();
                                            etag = undefined;
                                            return [2 /*return*/, "continue"];
                                        }
                                        total = Number(range[3]);
                                    }
                                    else {
                                        restart();
                                        length_2 = response.header('content-length');
                                        total = length_2 !== undefined && /^\d+$/.test(length_2) ? Number(length_2) : undefined;
                                        etag = response.header('etag') || undefined;
                                        contentType = response.header('content-type') || contentType;
                                    }
                                    fs._hub.noteHubVersion(response.header('powerby'));
                                    return [4 /*yield*/, response.read(function (chunk) {
                                            watchdog.kick();
                                            chunks.push(chunk);
                                            received += chunk.length;
                                            // data came : the next interruption starts a new count
                                            failures = 0;
                                            if (options.onProgress)
                                                options.onProgress(received, total);
                                        })];
                                case 4:
                                    _f.sent();
                                    watchdog.done();
                                    if (total === undefined || received === total)
                                        return [2 /*return*/, "break"];
                                    if (received > total) {
                                        restart();
                                        etag = undefined;
                                    }
                                    throw Object.assign(new Error("incomplete (".concat(received, " of ").concat(total, " bytes)")), { code: 'INCOMPLETE' });
                                case 5:
                                    error_3 = _f.sent();
                                    watchdog.done();
                                    if ((_c = options.signal) === null || _c === void 0 ? void 0 : _c.aborted)
                                        throw new PathTransferError('download stopped');
                                    if (fs._hub.isClosed())
                                        throw new PathTransferError('the connection to the hub is closed');
                                    kind = kindOf(error_3);
                                    why = watchdog.stalled ? 'stalled' : describe(error_3);
                                    if (kind === 'missing') {
                                        remaining = typeof path !== 'number' && path.remaining ? path.remaining.get() : 0;
                                        throw new PathTransferError(remaining > 0
                                            ? "the hub has no file for Path ".concat(id, " yet: its upload is not finished (").concat(remaining, " bytes left)")
                                            : "the hub has no file for Path ".concat(id), 404);
                                    }
                                    if (kind === 'refused')
                                        throw new PathTransferError("the hub refused the download of Path ".concat(id, " (").concat(why, ")"), statusOf(error_3));
                                    if (kind === 'rejected')
                                        fs._hub.rejectedByHub(session, error_3);
                                    if (++failures > retries) {
                                        throw new PathTransferError("could not download Path ".concat(id, " after ").concat(failures, " attempts (").concat(why, ")"), statusOf(error_3));
                                    }
                                    if (!(kind !== 'rejected')) return [3 /*break*/, 7];
                                    return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(backoff(failures))];
                                case 6:
                                    _f.sent();
                                    _f.label = 7;
                                case 7: return [3 /*break*/, 8];
                                case 8: return [2 /*return*/];
                            }
                        });
                    };
                    _d.label = 1;
                case 1:
                    if (!true) return [3 /*break*/, 3];
                    return [5 /*yield**/, _loop_2()];
                case 2:
                    state_2 = _d.sent();
                    if (state_2 === "break")
                        return [3 /*break*/, 3];
                    return [3 /*break*/, 1];
                case 3: return [2 /*return*/, { data: join(chunks, received), contentType: contentType }];
            }
        });
    });
}
/**
 * The file of a Path, from the hub : a Buffer in Node, a Uint8Array in a browser. An interrupted download resumes
 * where it stopped when the hub (4.3.0 and later) can send the rest of the same file, else starts again ; a session
 * the hub lost is opened again. Rejects with a PathTransferError when the hub has no file for the Path (its upload is
 * not finished), or after options.retries failures in a row.
 */
function downloadPath(path, options, fs) {
    if (options === void 0) { options = {}; }
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    return __awaiter(this, void 0, void 0, function () {
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, fetchPath(path, options, fs)];
                case 1: return [2 /*return*/, (_a.sent()).data];
            }
        });
    });
}
exports.downloadPath = downloadPath;
/** the file of a Path as a Blob (browser), typed as the hub serves it */
function downloadPathBlob(path, options, fs) {
    if (options === void 0) { options = {}; }
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    return __awaiter(this, void 0, void 0, function () {
        var _a, data, contentType;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0: return [4 /*yield*/, fetchPath(path, options, fs)];
                case 1:
                    _a = _b.sent(), data = _a.data, contentType = _a.contentType;
                    return [2 /*return*/, new Blob([data], contentType ? { type: contentType } : undefined)];
            }
        });
    });
}
exports.downloadPathBlob = downloadPathBlob;
/**
 * Saves the file of a Path in the downloads of the browser, under filename (the name of the File model holding the
 * Path, typically). Downloaded first (with the session header, resumed when interrupted), then handed to the
 * browser ; with options.direct, the browser downloads it itself, straight to the disk, for files too big to hold
 * in memory : the session then goes in the URL of the link.
 */
function savePathAs(path, filename, options, fs) {
    if (options === void 0) { options = {}; }
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    return __awaiter(this, void 0, void 0, function () {
        var id, name, session, withSession, blob, url;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    if (typeof document === 'undefined')
                        throw new PathTransferError('savePathAs needs a browser page');
                    id = serverIdOf(path);
                    name = filename || "file-".concat(id);
                    if (!options.direct) return [3 /*break*/, 2];
                    return [4 /*yield*/, openSession(fs)];
                case 1:
                    session = _a.sent();
                    withSession = fs._hub_reads_session_header() ? "&s=".concat(encodeURIComponent(String(session))) : '';
                    click((0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, "?u=".concat(id).concat(withSession)), name);
                    return [2 /*return*/];
                case 2: return [4 /*yield*/, downloadPathBlob(path, options, fs)];
                case 3:
                    blob = _a.sent();
                    url = URL.createObjectURL(blob);
                    try {
                        click(url, name);
                    }
                    finally {
                        // the browser took the file once the click is handled
                        setTimeout(function () { return URL.revokeObjectURL(url); }, 60000);
                    }
                    return [2 /*return*/];
            }
        });
    });
}
exports.savePathAs = savePathAs;
/**
 * The session to give with the file of a Path, null : none (not open yet, or a hub before 4.3.0, which takes any GET
 * with s= for a long poll and needs no session for a file)
 */
function fileSession(fs) {
    if (!fs._hub_reads_session_header())
        return null;
    var s = fs._session_num;
    if (typeof s === 'number' ? !(s > 0) : !s)
        return null;
    return String(s);
}
/**
 * The URL of the file of a Path, for what cannot send a header : an img src, an iframe, a link, a library reading an
 * image by its URL. Holds the session (s=) once it is open, for the hubs that read it there (4.3.0 and later) ;
 * computed when called : call it again after a reconnection (the session changes). Code that fetches the file itself
 * should rather use pathFileRequest (the session in a header stays out of the logs of the proxies) or downloadPath.
 */
function pathFileUrl(path, fs) {
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    var s = fileSession(fs);
    return (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, "?u=".concat(serverIdOf(path)).concat(s ? "&s=".concat(encodeURIComponent(s)) : ''));
}
exports.pathFileUrl = pathFileUrl;
/**
 * The URL and headers to fetch the file of a Path with (axios, fetch, http.get) : the session in the X-Spinal-Session
 * header once it is open, for the hubs that read it (4.3.0 and later). downloadPath also resumes and retries.
 */
function pathFileRequest(path, fs) {
    if (fs === void 0) { fs = FileSystem_1.FileSystem.get_inst(); }
    var s = fileSession(fs);
    return {
        url: (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, "?u=".concat(serverIdOf(path))),
        headers: s ? { 'X-Spinal-Session': s } : {}
    };
}
exports.pathFileRequest = pathFileRequest;
function click(href, filename) {
    var a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}
//# sourceMappingURL=PathTransfer.js.map