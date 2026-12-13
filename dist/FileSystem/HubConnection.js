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
var __read = (this && this.__read) || function (o, n) {
    var m = typeof Symbol === "function" && o[Symbol.iterator];
    if (!m) return o;
    var i = m.call(o), r, ar = [], e;
    try {
        while ((n === void 0 || n-- > 0) && !(r = i.next()).done) ar.push(r.value);
    }
    catch (error) { e = { error: error }; }
    finally {
        try {
            if (r && !r.done && (m = i["return"])) m.call(i);
        }
        finally { if (e) throw e.error; }
    }
    return ar;
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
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
exports.HubConnection = void 0;
var getUrlPath_1 = require("../Utils/getUrlPath");
var waitTimeout_1 = require("../Utils/waitTimeout");
var FileSystem_1 = require("./FileSystem");
var HubAnswer_1 = require("./HubAnswer");
var ChangeOrder_1 = require("./ChangeOrder");
var ResyncCheck_1 = require("./ResyncCheck");
var HubSocket_1 = require("./HubSocket");
var hubTls_1 = require("../Utils/hubTls");
/** a model changed locally that waits for a next request */
var waitsToBeSent = function (model) { return FileSystem_1.FileSystem._objects_to_send.has(model.model_id); };
// values of FileSystem._session_num before the hub gave a session
var NO_SESSION = -2;
var OPENING_SESSION = -1;
// http errors in a row before the session is considered lost
var MAX_HTTP_ERRORS = 3;
// a long outage logs once every LOG_INTERVAL ms
var LOG_INTERVAL = 30000;
// the WebSocket : first and longest wait before opening it again after it closed, open for this long the waits start
// again from the first
var SOCKET_RETRY_FIRST = 1000;
var SOCKET_RETRY_MAX = 60000;
var SOCKET_STABLE = 60000;
// an upgrade refused (no WebSocket behind this url : a proxy without upgrade=websocket...) SOCKET_REFUSALS times in a
// row while the hub answers the long poll : not tried again before (a WebSocket can't tell a refusal from a network
// error)
var SOCKET_REFUSED_FOR = 3600000;
var SOCKET_REFUSALS = 3;
// --websocket-message-mb is 1 MB (1048576 bytes) at least : a socket lost with a larger request unanswered may have been
// closed for it ; the requests then go through the socket up to this size
var SOCKET_LARGE = 1000000;
// ms a long poll sent as the socket took over may wait for its empty answer (the hub gives it at its timeout, 30 s)
var POLL_TAKEOVER_GRACE = 3000;
// the states of a model kept by Tracked.known
var MAX_KNOWN = 64;
// a batch the hub did not answer, sent again before anything else : it is the start of fs._data_to_send,
// what waits for the hub
/** a request carrying changed models : written in text (written), or in binary / JSON (writer) */
var carriesChanges = function (u) { return u.written > 0 || (u.writer !== undefined && u.writer.size() > 0); };
/**
 * The life of the connection of a FileSystem to the hub : sending the queued
 * commands, the long poll of the changes, and what happens when the hub stops
 * answering or restarts.
 *
 * The hub keeps its sessions in memory : once restarted, it no longer knows
 * the session of the program. Instead of giving up, the connection then opens
 * a new session, sends what changed meanwhile, and loads back the models in
 * memory, keeping their instances, so that the hub sends their changes again.
 * While the hub does not answer, what could not be sent is kept and sent once
 * it answers again.
 *
 * Settings : FileSystem.auto_reconnect, poll_timeout, send_timeout,
 * reconnect_max_delay, resync_batch_size, replay_window.
 * @export
 * @class HubConnection
 */
var HubConnection = /** @class */ (function () {
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    function HubConnection(fs, userid, password) {
        this.fs = fs;
        this.userid = userid;
        this.password = password;
        /**
         * the hub said, in the answer opening the current session, that it answers in the format asked (binary or JSON,
         * SpinalHub 4.4.0) : a JavaScript answer is refused until the next session (checkJavaScriptAnswer)
         */
        this.answersAsAsked = false;
        this.state = 'connecting';
        this.since = Date.now();
        this.disconnections = 0;
        this.sessionsOpened = 0;
        this.lastError = null;
        this.lastResync = null;
        // current wait between two attempts, 0 while the hub answers
        this.retryDelay = 0;
        // no data is sent before this date
        this.retryAt = 0;
        this.retryTimer = null;
        // first failure of the current outage, 0 when there is none
        this.failingSince = 0;
        // when the program lost the hub, 0 while it has it
        this.lostAt = 0;
        this.lastFailureLog = 0;
        this.unanswered = null;
        // ms a request sending data waits for the answer, more than FileSystem.send_timeout once the hub answered
        // later than that
        this.sendTimeout = 0;
        this.sessionWaiters = [];
        // bumped by every new session, it stops the resync of an older one
        this.generation = 0;
        this.reopening = false;
        this.resyncing = false;
        this.closed = false;
        this.inFlight = new Set();
        // last answer of the hub, and the last one of the session it dropped
        this.answeredAt = 0;
        this.droppedSessionAnsweredAt = 0;
        // the models changed locally, oldest first, with the date of their change
        this.recentChanges = new Map();
        // the models changed locally while resyncing, with the tick of their change
        this.localChanges = new Map();
        this.tick = 0;
        // FileSystem.resync_hashes 'check', while resyncing: the models loaded back compared with what the hub had the same
        this.check = null;
        /** the order of the changes of the hub (4.4.0): pushes older than a local change not answered yet are kept aside */
        this.order = new ChangeOrder_1.ChangeOrder(waitsToBeSent);
        /** while resyncing: the changes up to this tick were taken by the hub (a request that left after them answered) */
        this.ackedTick = 0;
        // the hub refused a binary or JSON request (a hub before 4.4.0 after a restart...) : text until a new session
        this.commandsRefused = false;
        // the states the recently changed models had, see Tracked
        this.tracked = new Map();
        // after a restart, the local state of the models changed shortly before it, until the hub sends its own :
        // see settle
        this.held = new Map();
        this.settled = { replayed: 0, merged: 0, kept: 0 };
        // the loads of the resync : they end the next batch, after every change made
        // before it leaves, so that the state the hub answers with includes them
        this.pendingLoads = '';
        // while the hub does not answer, the changed models stay in
        // FileSystem._objects_to_send (only their last state will be sent) and what
        // the program asks waits here, to be sent after them
        this.deferring = false;
        this.deferred = '';
        // requests carrying changes that left and are not answered yet
        this.changesInFlight = 0;
        // the channel over a WebSocket (SpinalHub 4.6 alpha) : the socket opening or open, null : the long poll
        this.socket = null;
        // no socket before this date (an upgrade refused, a bug of the protocol : Infinity)
        this.socketOffUntil = 0;
        // another socket took this session (4409) : none for it
        this.socketOffSession = undefined;
        this.socketDelay = 0;
        this.socketTimer = null;
        // bytes of a request through the socket at most, lowered when the hub closed it for a larger one (1009)
        this.socketMax = Infinity;
        // the long poll waiting, and the one aborted because the socket took over (not a failure)
        this.pollController = null;
        this.pollTakenOver = null;
        // the socket closed while resyncing : loaded back again once it ends
        this.socketResyncAgain = false;
        this.socketsOpened = 0;
        this.socketsClosed = 0;
        this.socketUnavailableLogged = false;
        // upgrades failed in a row
        this.socketFailures = 0;
        var url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port);
        this.hubUrl = url.slice(0, url.length - FileSystem_1.FileSystem.url_com.length);
        if (isOpenSession(fs._session_num)) {
            this.state = 'connected';
            this.sessionsOpened = 1;
        }
    }
    HubConnection.prototype.getStatus = function () {
        return {
            state: this.state,
            since: this.since,
            hub: this.hubUrl,
            disconnections: this.disconnections,
            sessionsOpened: this.sessionsOpened,
            lastError: this.lastError,
            lastResync: this.lastResync,
            channel: this.socket !== null && this.socket.ready ? 'websocket' : 'long poll',
            websockets: { opened: this.socketsOpened, closed: this.socketsClosed }
        };
    };
    /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
    HubConnection.prototype.writesCommands = function () {
        return !this.commandsRefused && this.fs._hub_reads_commands() && isOpenSession(this.fs._session_num);
    };
    /** true while the hub does not answer : see defer */
    HubConnection.prototype.isDeferring = function () {
        return this.deferring;
    };
    /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
    HubConnection.prototype.hasUnsavedChanges = function () {
        if (this.closed)
            return false;
        return this.changesInFlight > 0 || (this.unanswered !== null && carriesChanges(this.unanswered));
    };
    /** the models loaded back after a new session are answered with their state on the hub */
    HubConnection.prototype.isResyncing = function () {
        return this.resyncing;
    };
    /**
     * the changed models can be written for the next request : it can leave now and nothing waits for an
     * answer before them (FileSystem._send_data_to_hub_func)
     */
    HubConnection.prototype.acceptsChanges = function () {
        return (!this.closed &&
            !this.deferring &&
            this.unanswered === null &&
            isOpenSession(this.fs._session_num) &&
            Date.now() >= this.retryAt);
    };
    /**
     * Keeps a command issued while the hub does not answer. It is sent after the
     * last state of the models changed meanwhile, so that a load answered by the
     * hub has the local changes made before it.
     */
    HubConnection.prototype.defer = function (data) {
        this.deferred += data;
    };
    /** close() was called */
    HubConnection.prototype.isClosed = function () {
        return this.closed;
    };
    /** resolves once a session is open (never for a closed connection) : the uploads and downloads of files wait for it */
    HubConnection.prototype.whenSessionOpen = function () {
        return this.sessionOpen();
    };
    /**
     * the hub refused a request of another kind (a file sent or read) with this session : it lost it, typically after a
     * restart. A new session is opened, as for the long poll.
     */
    HubConnection.prototype.rejectedByHub = function (session, error) {
        this.onSessionRejected(session, error);
    };
    /**
     * A JavaScript answer is run with eval : whatever the hub (or a man in the middle of a plain HTTP connection) writes
     * runs in the program. It is refused, not run, with FileSystem.strict_answers, or when the connector asked for binary
     * or JSON and the hub said, in the answer opening the session, that it answers them. Thrown like a hub that does
     * not answer : the request is tried again later, the program keeps running with what it has in memory.
     */
    HubConnection.prototype.checkJavaScriptAnswer = function (asks) {
        var why;
        if (FileSystem_1.FileSystem.strict_answers) {
            why = 'FileSystem.strict_answers (SPINAL_STRICT_ANSWERS=1) refuses every JavaScript answer';
        }
        else if (asks && this.answersAsAsked) {
            why = "the hub said it answers ".concat(FileSystem_1.FileSystem.answer_format, " when the session opened");
        }
        if (why === undefined)
            return;
        throw new Error("a JavaScript answer of the hub was refused, not run : ".concat(why));
    };
    /** the version of the hub, from the PowerBy header of an answer ("SpinalHub v4.3.0") */
    HubConnection.prototype.noteHubVersion = function (powerBy) {
        if (typeof powerBy !== 'string')
            return;
        var match = /(\d+)\.(\d+)\.(\d+)/.exec(powerBy);
        if (match) {
            this.fs._hub_version = [Number(match[1]), Number(match[2]), Number(match[3])];
            var features = /\(([^)]*)\)/.exec(powerBy.slice(match.index));
            this.fs._hub_features = features ? features[1].split(/[\s,]+/).filter(Boolean) : [];
        }
    };
    /** the answer to a load if different (H): the branches the hub has the same */
    HubConnection.prototype.resyncSame = function (cb, ids) {
        if (this.check)
            this.check.same(cb, ids);
    };
    /** the answer to a load if different (H): the chunks [list, start, count] the hub has the same (SpinalHub 4.5.0) */
    HubConnection.prototype.resyncSameChunks = function (cb, chunks) {
        if (this.check)
            this.check.sameChunks(cb, chunks);
    };
    /** a value pushed by the hub (another client changed it) */
    HubConnection.prototype.notePushed = function (id) {
        if (this.check)
            this.check.pushedValue(id);
    };
    /** no request leaves anymore and the long poll never resolves */
    HubConnection.prototype.close = function () {
        if (this.closed)
            return;
        this.closed = true;
        if (this.retryTimer)
            clearTimeout(this.retryTimer);
        if (this.socketTimer)
            clearTimeout(this.socketTimer);
        this.socketTimer = null;
        var socket = this.socket;
        this.socket = null;
        if (socket)
            socket.close(1000, 'closed');
        this.inFlight.forEach(function (controller) { return controller.abort(); });
        this.held.clear();
        this.tracked.clear();
        this.setState('closed');
    };
    /**
     * Sends the queued commands and the changes written for this request, and keeps them when the hub does
     * not take them.
     * @param {IFsData} [changes] the changed models, written by FileSystem._send_data_to_hub_func when
     * acceptsChanges() allowed it
     * @return {*}  {Promise<void>}
     * @memberof HubConnection
     */
    HubConnection.prototype.sendQueuedData = function (changes) {
        return __awaiter(this, void 0, void 0, function () {
            var fs, writer, written, wrote, protectFrom, session, opening, resent, alone, queued, loads, body, batch, socketBody, limit, contentType, attempt, carries, responseText, error_1;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        fs = this.fs;
                        if (this.closed)
                            return [2 /*return*/];
                        writer = changes ? changes.w : undefined;
                        written = changes && !writer ? changes.cre + changes.mod : '';
                        wrote = writer ? writer.size() > 0 : written.length > 0;
                        if (!this.unanswered && !wrote && fs._data_to_send.length === 0 && this.pendingLoads.length === 0) {
                            return [2 /*return*/];
                        }
                        // a session is being opened, the data leaves with it
                        if (fs._session_num === OPENING_SESSION)
                            return [2 /*return*/];
                        // the hub did not answer the last attempt, the data waits for the next one
                        if (Date.now() < this.retryAt)
                            return [2 /*return*/, this.scheduleRetry()];
                        protectFrom = this.resyncing ? this.tick : undefined;
                        FileSystem_1.FileSystem._sending_data = true;
                        session = fs._session_num;
                        opening = session === NO_SESSION;
                        resent = this.unanswered;
                        this.unanswered = null;
                        alone = resent !== null && resent.tooLarge;
                        queued = alone ? resent.batch : fs._data_to_send;
                        fs._data_to_send = fs._data_to_send.slice(queued.length);
                        // a session is opened in text (the version of the hub is not known yet)
                        if (writer && opening) {
                            written = writer.toText();
                            writer = undefined;
                        }
                        loads = opening || alone ? '' : this.pendingLoads;
                        if (!opening && !alone)
                            this.pendingLoads = '';
                        body = writer ? writer.body(String(session), queued + loads) : undefined;
                        if (writer && body === undefined) {
                            // a command of the program that is not well formed : the request goes in text
                            written = writer.toText();
                            writer = undefined;
                        }
                        batch = written + queued;
                        if (body === undefined)
                            body = opening ? "".concat(batch, "E ") : "s ".concat(session, " ").concat(batch).concat(loads, "E ");
                        if (!opening && this.socketCarries(writer)) {
                            socketBody = writer ? writer.body(null, queued + loads) : "".concat(batch).concat(loads, "E ");
                            limit = Math.min(this.socketMax, FileSystem_1.FileSystem.websocket_message_max);
                            if (socketBody !== undefined && byteSize(socketBody, limit) > limit)
                                socketBody = undefined;
                        }
                        contentType = !writer
                            ? 'text/plain'
                            : writer.format === 'binary'
                                ? 'application/x-spinal-commands'
                                : 'application/json';
                        if (opening)
                            fs._session_num = OPENING_SESSION;
                        if (FileSystem_1.FileSystem._disp)
                            console.log('sent ->', typeof body === 'string' ? hidePassword(body) : "".concat(body.length, " bytes of binary commands"));
                        attempt = {
                            batch: batch,
                            written: resent ? resent.written : written.length,
                            writer: writer,
                            registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
                            taken: (resent ? resent.taken : []).concat(changes && changes.taken ? changes.taken : []),
                            timeout: resent ? resent.timeout : FileSystem_1.FileSystem.send_timeout > 0 ? Math.max(FileSystem_1.FileSystem.send_timeout, this.sendTimeout) : 0,
                            tooLarge: alone
                        };
                        // the pushes of these models wait for this answer (4.4.0)
                        this.order.sending(attempt.taken);
                        carries = carriesChanges(attempt);
                        if (carries)
                            this.changesInFlight++;
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, this.request('post', '', body, attempt.timeout, contentType, undefined, socketBody)];
                    case 2:
                        responseText = _a.sent();
                        return [3 /*break*/, 4];
                    case 3:
                        error_1 = _a.sent();
                        if (carries)
                            this.changesInFlight--;
                        this.pendingLoads = loads + this.pendingLoads;
                        if (opening)
                            fs._session_num = NO_SESSION;
                        this.onSendFailed(error_1, opening, session, attempt);
                        return [2 /*return*/];
                    case 4:
                        if (carries)
                            this.changesInFlight--;
                        this.onHubAnswered();
                        this.applyResponse(responseText, protectFrom);
                        this.order.requestAnswered(attempt.taken, function (model, calls) {
                            return FileSystem_1.FileSystem._apply_from_hub(function () { return calls.forEach(function (_a) {
                                var _b;
                                var _c = __read(_a, 2), method = _c[0], args = _c[1];
                                return (_b = model)[method].apply(_b, __spreadArray([], __read(args), false));
                            }); });
                        });
                        if (!opening)
                            return [2 /*return*/];
                        if (!isOpenSession(fs._session_num)) {
                            fs._session_num = NO_SESSION;
                            fs._data_to_send = batch + fs._data_to_send;
                            this.noteFailure(new Error('no session in the answer'), 'cannot open a session with the hub');
                            this.backOff();
                            return [2 /*return*/];
                        }
                        if (this.lastError) {
                            console.log("[hub] connected to ".concat(this.hubUrl, ", ").concat(seconds(Date.now() - this.since), " after the first attempt"));
                        }
                        this.sessionOpened();
                        this.setState('connected');
                        return [2 /*return*/];
                }
            });
        });
    };
    /**
     * Resolves with the next push of the hub, retrying for as long as needed.
     * @return {*}  {Promise<string>}
     * @memberof HubConnection
     */
    HubConnection.prototype.pollChannel = function () {
        return __awaiter(this, void 0, void 0, function () {
            var httpErrors, _loop_1, this_1, state_1;
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        httpErrors = 0;
                        _loop_1 = function () {
                            var session, socket, push, protectSocket_1, protectFrom, controller, data, error_2, kind;
                            return __generator(this, function (_b) {
                                switch (_b.label) {
                                    case 0: return [4 /*yield*/, this_1.sessionOpen()];
                                    case 1:
                                        _b.sent();
                                        session = this_1.fs._session_num;
                                        socket = this_1.socket;
                                        if (!(socket !== null && socket.ready)) return [3 /*break*/, 3];
                                        return [4 /*yield*/, socket.nextPush()];
                                    case 2:
                                        push = _b.sent();
                                        if (push === null)
                                            return [2 /*return*/, "continue"];
                                        protectSocket_1 = this_1.resyncing ? this_1.ackedTick : undefined;
                                        this_1.onHubAnswered();
                                        return [2 /*return*/, { value: { data: (0, HubAnswer_1.readAnswer)(HubAnswer_1.BINARY_CONTENT_TYPE, push), afterEval: function () { return _this.protectLocal(protectSocket_1); } } }];
                                    case 3:
                                        protectFrom = this_1.resyncing ? this_1.ackedTick : undefined;
                                        controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
                                        this_1.pollController = controller || null;
                                        _b.label = 4;
                                    case 4:
                                        _b.trys.push([4, 6, 8, 9]);
                                        return [4 /*yield*/, this_1.request('get', session, undefined, FileSystem_1.FileSystem.poll_timeout, undefined, controller)];
                                    case 5:
                                        data = _b.sent();
                                        this_1.onHubAnswered();
                                        return [2 /*return*/, { value: { data: data, afterEval: function () { return _this.protectLocal(protectFrom); } } }];
                                    case 6:
                                        error_2 = _b.sent();
                                        // the WebSocket took over while this long poll waited : not a failure
                                        if (controller !== undefined && this_1.pollTakenOver === controller) {
                                            this_1.pollTakenOver = null;
                                            return [2 /*return*/, "continue"];
                                        }
                                        // the session was replaced while waiting, poll with the new one
                                        if (session !== this_1.fs._session_num)
                                            return [2 /*return*/, "continue"];
                                        kind = classify(error_2);
                                        if (kind === 'rejected' || (kind !== 'unreachable' && ++httpErrors >= MAX_HTTP_ERRORS)) {
                                            httpErrors = 0;
                                            this_1.onSessionRejected(session, error_2);
                                            return [2 /*return*/, "continue"];
                                        }
                                        this_1.onUnreachable(error_2);
                                        return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this_1.backOff())];
                                    case 7:
                                        _b.sent();
                                        return [3 /*break*/, 9];
                                    case 8:
                                        if (this_1.pollController === (controller || null))
                                            this_1.pollController = null;
                                        return [7 /*endfinally*/];
                                    case 9: return [2 /*return*/];
                                }
                            });
                        };
                        this_1 = this;
                        _a.label = 1;
                    case 1:
                        if (!true) return [3 /*break*/, 3];
                        return [5 /*yield**/, _loop_1()];
                    case 2:
                        state_1 = _a.sent();
                        if (typeof state_1 === "object")
                            return [2 /*return*/, state_1.value];
                        return [3 /*break*/, 1];
                    case 3: return [2 /*return*/];
                }
            });
        });
    };
    /** called by FileSystem.signal_change for every local change */
    HubConnection.prototype.onLocalChange = function (model) {
        var e_1, _a, e_2, _b;
        if (FileSystem_1.FileSystem.replay_window > 0) {
            // moved to the end : the map stays sorted by date
            this.recentChanges["delete"](model);
            this.recentChanges.set(model, Date.now());
            // counted from the last answer of the hub : while it does not answer, the
            // changes made just before it stopped are kept for the replay
            var keepFrom = this.answeredAt - FileSystem_1.FileSystem.replay_window;
            try {
                for (var _c = __values(this.recentChanges), _d = _c.next(); !_d.done; _d = _c.next()) {
                    var _e = __read(_d.value, 2), oldest = _e[0], at = _e[1];
                    if (at >= keepFrom)
                        break;
                    this.recentChanges["delete"](oldest);
                }
            }
            catch (e_1_1) { e_1 = { error: e_1_1 }; }
            finally {
                try {
                    if (_d && !_d.done && (_a = _c["return"])) _a.call(_c);
                }
                finally { if (e_1) throw e_1.error; }
            }
            try {
                for (var _f = __values(this.tracked), _g = _f.next(); !_g.done; _g = _f.next()) {
                    var _h = __read(_g.value, 2), oldest = _h[0], tracked = _h[1];
                    if (tracked.at >= keepFrom)
                        break;
                    this.tracked["delete"](oldest);
                    // still changed lately : moved to the end, with its base
                    if (this.recentChanges.has(oldest) || this.held.has(oldest)) {
                        tracked.at = Date.now();
                        this.tracked.set(oldest, tracked);
                    }
                }
            }
            catch (e_2_1) { e_2 = { error: e_2_1 }; }
            finally {
                try {
                    if (_g && !_g.done && (_b = _f["return"])) _b.call(_f);
                }
                finally { if (e_2) throw e_2.error; }
            }
        }
        if (this.resyncing)
            this.localChanges.set(model, ++this.tick);
        if (this.check)
            this.check.localChange(model);
    };
    /** called by FileSystem.before_change before a local change of a model of the hub */
    HubConnection.prototype.onBeforeChange = function (model) {
        var tracked = this.tracked.get(model);
        if (tracked !== undefined) {
            if (tracked.rebase)
                rebase(tracked, model);
            return;
        }
        if (!isOnHub(model) || !hasPlainState(model))
            return;
        var base = snapshot(model);
        var baseFingerprint = fingerprint(base);
        this.tracked.set(model, {
            at: Date.now(),
            base: base,
            baseFingerprint: baseFingerprint,
            rebase: false,
            known: new Set([baseFingerprint])
        });
    };
    /** called by FileSystem.signal_change for a change the hub sent */
    HubConnection.prototype.onRemoteChange = function (model) {
        // its state before an answer of the hub is applied, kept until settled
        if (this.held.has(model))
            return;
        var tracked = this.tracked.get(model);
        // taken when needed : a list the hub sends changes item by item
        if (tracked !== undefined)
            tracked.rebase = true;
    };
    /** called by FileSystem._get_chan_data once a changed model is written to the hub */
    HubConnection.prototype.onWritten = function (model) {
        var tracked = this.tracked.get(model);
        if (tracked !== undefined)
            addKnown(tracked, fingerprintOf(model));
    };
    /** models changed shortly before a restart of the hub wait for its state */
    HubConnection.prototype.isHolding = function () {
        return this.held.size > 0;
    };
    /**
     * called once an answer or a push of the hub is applied, with the server ids
     * of the models it sent : the held ones get the state of the hub, merged
     * with theirs (settle)
     */
    HubConnection.prototype.onHubModels = function (ids) {
        var e_3, _a;
        var _this = this;
        var _loop_2 = function (id) {
            var model = FileSystem_1.FileSystem._models.get(id);
            var mine = model === undefined ? undefined : this_2.held.get(model);
            if (mine === undefined)
                return "continue";
            this_2.held["delete"](model);
            safely(function () { return _this.settle(model, mine); }, 'merging a change with the state of the hub');
        };
        var this_2 = this;
        try {
            for (var ids_1 = __values(ids), ids_1_1 = ids_1.next(); !ids_1_1.done; ids_1_1 = ids_1.next()) {
                var id = ids_1_1.value;
                _loop_2(id);
            }
        }
        catch (e_3_1) { e_3 = { error: e_3_1 }; }
        finally {
            try {
                if (ids_1_1 && !ids_1_1.done && (_a = ids_1["return"])) _a.call(ids_1);
            }
            finally { if (e_3) throw e_3.error; }
        }
    };
    HubConnection.prototype.applyResponse = function (responseText, protectFrom) {
        var e_4, _a;
        // the models changed locally after the batch left : the answer brings
        // their state from before the change, they get their local state back
        var changed = protectFrom === undefined ? [] : this.changedSince(protectFrom);
        var states = changed.map(snapshot);
        this.fs.send_data_eval(responseText, function () {
            changed.forEach(function (model, i) {
                return safely(function () { return restoreState(model, states[i]); }, 'restoring a local change');
            });
        });
        // the hub had the changes made before the batch left when it answered
        if (protectFrom !== undefined) {
            this.ackedTick = Math.max(this.ackedTick, protectFrom);
            try {
                for (var _b = __values(this.localChanges), _c = _b.next(); !_c.done; _c = _b.next()) {
                    var _d = __read(_c.value, 2), model = _d[0], tick = _d[1];
                    if (tick <= protectFrom)
                        this.localChanges["delete"](model);
                }
            }
            catch (e_4_1) { e_4 = { error: e_4_1 }; }
            finally {
                try {
                    if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
                }
                finally { if (e_4) throw e_4.error; }
            }
        }
    };
    /** applied with a push: the models changed locally after tick get their local state back (undefined: none) */
    HubConnection.prototype.protectLocal = function (tick) {
        if (tick === undefined || !this.resyncing)
            return undefined;
        var changed = this.changedSince(tick);
        if (!changed.length)
            return undefined;
        var states = changed.map(snapshot);
        return function () { return changed.forEach(function (model, i) { return safely(function () { return restoreState(model, states[i]); }, 'restoring a local change'); }); };
    };
    HubConnection.prototype.changedSince = function (tick) {
        var e_5, _a;
        var changed = [];
        try {
            for (var _b = __values(this.localChanges), _c = _b.next(); !_c.done; _c = _b.next()) {
                var _d = __read(_c.value, 2), model = _d[0], at = _d[1];
                if (at > tick)
                    changed.push(model);
            }
        }
        catch (e_5_1) { e_5 = { error: e_5_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_5) throw e_5.error; }
        }
        return changed;
    };
    HubConnection.prototype.onSendFailed = function (error, opening, session, attempt) {
        var _a, _b;
        var fs = this.fs;
        var kind = classify(error);
        if (attempt.writer) {
            // sent again in text, as every batch the hub did not take
            this.noteHubVersion((_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers) === null || _b === void 0 ? void 0 : _b.powerby);
            var text = attempt.writer.toText();
            attempt.batch = text + attempt.batch;
            attempt.written = text.length;
            attempt.writer = undefined;
            if (kind === 'malformed') {
                // a hub that does not read binary or JSON (an older one after a restart), or a fault of the connector : the
                // batch goes again in text, and the next ones until a new session
                this.commandsRefused = true;
                console.log("[hub] the hub refused a ".concat(FileSystem_1.FileSystem.request_format, " request (").concat(describe(error), ") : sent again in text"));
                this.keepUnanswered(attempt);
                FileSystem_1.FileSystem._send_data_to_hub_debounced();
                return;
            }
        }
        if (opening) {
            fs._data_to_send = attempt.batch + fs._data_to_send;
            // typically the hub is not up yet
            this.noteFailure(error, kind === 'rejected'
                ? "the hub refused the credentials of user ".concat(this.userid)
                : 'cannot open a session with the hub');
            if (this.waitedTooLong())
                return this.giveUp(4);
            this.backOff();
            return;
        }
        if (session !== fs._session_num || (0, HubSocket_1.isSocketLost)(error)) {
            // the session of the batch was replaced, the batch leaves with the new one ; or the WebSocket closed before
            // its answer : sent again at once by POST, as a POST whose answer was lost (a value sent twice is harmless),
            // the resync brings what the hub has
            this.keepUnanswered(attempt);
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
            return;
        }
        if (kind !== 'unreachable' && !FileSystem_1.FileSystem.auto_reconnect)
            return this.giveUp(4);
        if (kind === 'malformed' || kind === 'hub_error') {
            // the hub answers but will never take this batch : sent again and again, it blocked every change after
            // it, and opened a new session every 3 attempts
            var what = kind === 'malformed' ? 'the hub refused a malformed request' : 'a command of a request failed on the hub';
            if (attempt.written > 0 && attempt.written < attempt.batch.length) {
                // the commands of the program (a load with a wrong id...) are dropped, the changes it made are sent again
                // alone : they are refused too if the fault is theirs
                this.dropCommands(attempt.batch.slice(attempt.written), error, what);
                this.keepUnanswered(__assign(__assign({}, attempt), { batch: attempt.batch.slice(0, attempt.written) }));
            }
            else {
                this.dropBatch(attempt, error, what);
            }
            this.onHubAnswered();
            return;
        }
        this.keepUnanswered(attempt);
        if (kind === 'rejected') {
            this.onSessionRejected(session, error);
            return;
        }
        if (kind === 'too_large') {
            // the hub did not get it : sent again alone, until the limit of the proxy is raised
            attempt.tooLarge = true;
            this.noteFailure(error, "a proxy refused a request of ".concat(kb(attempt.batch.length), " as too large (raise its limit, nginx client_max_body_size, or lower FileSystem.max_batch_size)"));
            this.backOff();
            return;
        }
        // no answer, a timeout, or an error of a proxy : the hub did not process the batch, or there is no way to
        // know : it is sent again. A load is answered again and a write carries the whole state of its model, so a
        // batch processed twice does no harm.
        // after a timeout the hub may still be running it : the next attempt waits longer, a batch slower than the
        // timeout was run again and again
        if (isTimeout(error) && attempt.timeout > 0) {
            attempt.timeout *= 2;
            this.sendTimeout = Math.max(this.sendTimeout, attempt.timeout);
        }
        this.onUnreachable(error);
        this.backOff();
    };
    /** the batch waits in front of what is queued */
    HubConnection.prototype.keepUnanswered = function (attempt) {
        this.fs._data_to_send = attempt.batch + this.fs._data_to_send;
        this.unanswered = attempt;
    };
    /**
     * The hub refused the batch, or a command of it failed : its changes are lost (sent again, it would be
     * refused again), its loads fail, and its new models are created again the next time a change refers to
     * them (their temporary id would mean nothing to the hub).
     */
    HubConnection.prototype.dropBatch = function (attempt, error, what) {
        var e_6, _a;
        console.error("[hub] ".concat(what, " (").concat(describe(error), ") : ").concat(kb(attempt.batch.length), " of commands dropped, the next ones are sent"));
        failLoads(attempt.batch);
        try {
            for (var _b = __values(attempt.registered), _c = _b.next(); !_c.done; _c = _b.next()) {
                var model = _c.value;
                forget(model);
            }
        }
        catch (e_6_1) { e_6 = { error: e_6_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_6) throw e_6.error; }
        }
    };
    /** dropBatch, for the commands of the program in a refused batch : the changes are sent again alone */
    HubConnection.prototype.dropCommands = function (commands, error, what) {
        console.error("[hub] ".concat(what, " (").concat(describe(error), ") : the commands of the program in it are dropped (").concat(kb(commands.length), "), its changes are sent again"));
        failLoads(commands);
    };
    HubConnection.prototype.onUnreachable = function (error) {
        this.noteFailure(error, "cannot reach the hub at ".concat(this.hubUrl));
        if (this.waitedTooLong())
            return this.giveUp(2);
        if (this.state === 'connected' || this.state === 'resyncing') {
            this.disconnections++;
            this.lostAt = this.lostAt || this.failingSince;
            this.setState('disconnected');
        }
    };
    HubConnection.prototype.onHubAnswered = function () {
        this.answeredAt = Date.now();
        this.retryDelay = 0;
        this.retryAt = 0;
        this.failingSince = 0;
        if (this.state === 'disconnected') {
            console.log("[hub] the hub answers again, ".concat(seconds(Date.now() - this.lostAt), " after it stopped answering, same session"));
            if (!this.resyncing)
                this.lostAt = 0;
            this.setState(this.resyncing ? 'resyncing' : 'connected');
        }
        // what was queued while the hub did not answer leaves now ; a new session
        // sends it once opened (sessionOpened)
        if (isOpenSession(this.fs._session_num))
            this.undefer();
        if (this.unanswered ||
            this.fs._data_to_send.length > 0 ||
            this.pendingLoads.length > 0 ||
            FileSystem_1.FileSystem._objects_to_send.size > 0 ||
            this.fs._has_waiting_shares()) {
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        }
        // the hub announces the WebSocket in its answers (PowerBy)
        this.maybeOpenSocket();
    };
    HubConnection.prototype.onSessionRejected = function (session, error) {
        if (this.closed || this.reopening || session !== this.fs._session_num)
            return;
        // the socket belonged to the session the hub dropped
        var socket = this.socket;
        this.socket = null;
        if (socket)
            socket.close(1000, 'session lost');
        this.lastError = { at: Date.now(), message: "the hub rejected the session: ".concat(describe(error)) };
        // a connection opened with a session id has no credentials to open another
        if (!FileSystem_1.FileSystem.auto_reconnect || this.userid == null || this.userid === '') {
            console.error("[hub] the hub no longer knows the session (".concat(describe(error), ")"));
            return this.giveUp(3);
        }
        console.warn("[hub] the hub no longer knows the session (".concat(describe(error), "), it probably restarted. Opening a new session, the program keeps running."));
        if (this.state === 'connected' || this.state === 'resyncing')
            this.disconnections++;
        this.lostAt = this.lostAt || Date.now();
        this.droppedSessionAnsweredAt = this.answeredAt;
        this.deferring = true;
        // holds the requests until the new session is open, and drops the ones of
        // the old session that are still waiting : their data is sent again
        this.fs._session_num = OPENING_SESSION;
        this.inFlight.forEach(function (controller) { return controller.abort(); });
        void this.reopenSession();
    };
    HubConnection.prototype.reopenSession = function () {
        return __awaiter(this, void 0, void 0, function () {
            var generation, answer, error_3, changedMeanwhile;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        this.reopening = true;
                        generation = ++this.generation;
                        this.setState('reconnecting');
                        _a.label = 1;
                    case 1:
                        if (!!this.closed) return [3 /*break*/, 7];
                        _a.label = 2;
                    case 2:
                        _a.trys.push([2, 4, , 5]);
                        return [4 /*yield*/, this.request('post', '', "U ".concat(this.userid, " ").concat(this.password, " S ").concat(this.fs._num_inst, " E "), FileSystem_1.FileSystem.send_timeout)];
                    case 3:
                        answer = _a.sent();
                        this.onHubAnswered();
                        this.fs.send_data_eval(answer);
                        if (isOpenSession(this.fs._session_num)) {
                            this.order.reset();
                            return [3 /*break*/, 7];
                        }
                        this.fs._session_num = OPENING_SESSION;
                        this.noteFailure(new Error('no session in the answer'), 'cannot open a new session');
                        return [3 /*break*/, 5];
                    case 4:
                        error_3 = _a.sent();
                        this.noteFailure(error_3, classify(error_3) === 'rejected'
                            ? "the hub refused the credentials of user ".concat(this.userid)
                            : 'cannot open a new session with the hub');
                        return [3 /*break*/, 5];
                    case 5: return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this.backOff())];
                    case 6:
                        _a.sent();
                        return [3 /*break*/, 1];
                    case 7:
                        this.reopening = false;
                        if (this.closed)
                            return [2 /*return*/];
                        console.log("[hub] new session opened, ".concat(seconds(Date.now() - this.lostAt), " after losing the hub"));
                        changedMeanwhile = FileSystem_1.FileSystem._objects_to_send.size;
                        this.holdRecentChanges();
                        this.sessionOpened(changedMeanwhile);
                        return [4 /*yield*/, this.resync(generation)];
                    case 8:
                        _a.sent();
                        return [2 /*return*/];
                }
            });
        });
    };
    /**
     * A restarting hub drops the changes it received during its last seconds,
     * although it acknowledged them ; and the other programs may have changed
     * the models since it restarted. Sending again blindly the state of the
     * models this program changed shortly before would undo their changes :
     * they are held instead until the hub sends its state, then settled (see
     * settle). The models changed while the hub did not answer are sent, as
     * they never reached it ; except the lists and the models with attributes,
     * merged with the state of the hub.
     */
    HubConnection.prototype.holdRecentChanges = function () {
        var e_7, _a, e_8, _b;
        var _this = this;
        if (FileSystem_1.FileSystem.replay_window <= 0)
            return;
        // from the last answer of the dropped session, however long the outage was
        var since = (this.droppedSessionAnsweredAt || Date.now()) - FileSystem_1.FileSystem.replay_window;
        var held = 0;
        var replayed = 0;
        var hold = function (model) {
            if (_this.held.has(model) || !isOnHub(model))
                return;
            var tracked = _this.tracked.get(model);
            // no state before the change (a model with a state of its own, a change made by a way that does not keep
            // it) : sent again, as before
            if (tracked === undefined) {
                if (!FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    replayed++;
                FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
                return;
            }
            // no local change since the hub sent its last one : the state of the hub
            if (tracked.rebase)
                rebase(tracked, model);
            _this.held.set(model, snapshot(model));
            FileSystem_1.FileSystem._objects_to_send["delete"](model.model_id);
            held++;
        };
        // the pushes and removes waiting as list operations merge on a hub that takes them (list-ops) : sent
        var listOps = FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('list-ops');
        try {
            for (var _c = __values(FileSystem_1.FileSystem._objects_to_send.values()), _d = _c.next(); !_d.done; _d = _c.next()) {
                var model = _d.value;
                var ops = model._merge_ops;
                if (listOps && Array.isArray(ops) && ops.length > 0)
                    continue;
                if (kindOf(model) === 'items' || kindOf(model) === 'attributes')
                    hold(model);
            }
        }
        catch (e_7_1) { e_7 = { error: e_7_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _c["return"])) _a.call(_c);
            }
            finally { if (e_7) throw e_7.error; }
        }
        try {
            for (var _e = __values(this.recentChanges), _f = _e.next(); !_f.done; _f = _e.next()) {
                var _g = __read(_f.value, 2), model = _g[0], at = _g[1];
                if (at >= since && !FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    hold(model);
            }
        }
        catch (e_8_1) { e_8 = { error: e_8_1 }; }
        finally {
            try {
                if (_f && !_f.done && (_b = _e["return"])) _b.call(_e);
            }
            finally { if (e_8) throw e_8.error; }
        }
        if (held > 0) {
            console.log("[hub] ".concat(held, " models changed shortly before the hub restarted wait for its state, to send again what it lost"));
        }
        if (replayed > 0)
            console.log("[hub] sending again ".concat(replayed, " models changed shortly before the hub restarted"));
    };
    /**
     * The hub sent its state of a held model :
     * - the same as the local one : nothing to do
     * - one this program had before (the state before its change, or one it
     *   wrote since) : the hub lost the change, the local state is sent again
     * - another one : another program changed the model since. A value keeps
     *   the state of the hub, the newer one. A list gets back the items this
     *   program added and loses the ones it removed, the items the other
     *   programs added stay ; the same for the attributes of a model.
     * A model changed again since it was held was sent with that change.
     */
    HubConnection.prototype.settle = function (model, mine) {
        if (this.localChanges.has(model))
            return;
        var theirs = snapshot(model);
        var theirFingerprint = fingerprint(theirs);
        var tracked = this.tracked.get(model);
        var settled = this.settledState(tracked, mine, theirs, theirFingerprint);
        // the state of the hub, the base of the next changes
        if (tracked !== undefined) {
            tracked.base = theirs;
            tracked.baseFingerprint = theirFingerprint;
            tracked.rebase = false;
            addKnown(tracked, theirFingerprint);
        }
        if (settled === undefined)
            return;
        // written whole : the list operations of set_or_push would miss the items it replaces
        if (settled.kind === 'items')
            model._merge_ops = null;
        restoreState(model, settled);
    };
    /** see settle : the state to send, undefined to keep the one of the hub */
    HubConnection.prototype.settledState = function (tracked, mine, theirs, theirFingerprint) {
        if (theirFingerprint === fingerprint(mine))
            return undefined;
        if (tracked === undefined || tracked.known.has(theirFingerprint)) {
            this.settled.replayed++;
            return mine;
        }
        var base = tracked.base;
        var merged;
        if (mine.kind === 'items' && theirs.kind === 'items' && base.kind === 'items') {
            merged = { kind: 'items', items: mergeItems(base.items, mine.items, theirs.items) };
        }
        else if (mine.kind === 'attributes' && theirs.kind === 'attributes' && base.kind === 'attributes') {
            merged = { kind: 'attributes', attributes: mergeAttributes(base.attributes, mine.attributes, theirs.attributes) };
        }
        if (merged === undefined || fingerprint(merged) === theirFingerprint) {
            this.settled.kept++;
            return undefined;
        }
        this.settled.merged++;
        return merged;
    };
    /** the held models the hub did not send : it lost them, they are sent again */
    HubConnection.prototype.releaseHeld = function () {
        var e_9, _a;
        var replayed = 0;
        try {
            for (var _b = __values(this.held.keys()), _c = _b.next(); !_c.done; _c = _b.next()) {
                var model = _c.value;
                if (!isOnHub(model))
                    continue;
                FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
                replayed++;
            }
        }
        catch (e_9_1) { e_9 = { error: e_9_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_9) throw e_9.error; }
        }
        this.held.clear();
        if (replayed > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        var _d = this.settled, lost = _d.replayed, merged = _d.merged, kept = _d.kept;
        this.settled = { replayed: 0, merged: 0, kept: 0 };
        if (replayed + lost + merged + kept > 0) {
            console.log("[hub] changes made shortly before the restart : ".concat(replayed + lost, " sent again (lost by the hub), ").concat(merged, " merged with the changes of other programs, ").concat(kept, " replaced by a newer change of another program"));
        }
    };
    /**
     * A new session knows none of the models in memory, the hub sends their
     * changes only to the sessions that loaded them. Loads them back : the hub
     * answers with their current state, applied to the instances already in
     * memory, and sends their changes again from then on.
     */
    HubConnection.prototype.resync = function (generation, after) {
        if (after === void 0) { after = 'session'; }
        return __awaiter(this, void 0, void 0, function () {
            var startedAt, socket, roots, mode, hashes, check, missing, loggedAt, _loop_3, this_3, i, state_2, checked, types, _a, _b, _c, type, type, log, gone;
            var e_10, _d;
            return __generator(this, function (_e) {
                switch (_e.label) {
                    case 0:
                        startedAt = Date.now();
                        socket = after === 'websocket';
                        this.resyncing = true;
                        this.ackedTick = 0;
                        this.setState('resyncing');
                        roots = collectRoots();
                        mode = socket ? (FileSystem_1.FileSystem.resync_hashes === 'check' ? 'check' : 'on') : FileSystem_1.FileSystem.resync_hashes;
                        hashes = mode !== 'off' && this.fs._hub_has_resync_hashes();
                        if (socket) {
                            console.log("[hub] the WebSocket closed: loading back ".concat(roots.length, " models ").concat(hashes ? '(what differs)' : 'in full', " in case a push was lost..."));
                        }
                        else {
                            console.log("[hub] loading back ".concat(roots.length, " models to follow their changes again..."));
                        }
                        check = mode !== 'off' ? new ResyncCheck_1.ResyncCheck(FileSystem_1.FileSystem.resync_hash_branch, mode, this.fs._hub_has('resync-chunks')) : null;
                        if (check && !hashes && !socket)
                            console.log("[hub] resync ".concat(mode === 'on' ? 'hashes' : 'check', ": the hub has no resync hashes, loads in full only"));
                        this.check = check && hashes ? check : null;
                        missing = [];
                        loggedAt = startedAt;
                        _loop_3 = function (i) {
                            var batch, found;
                            return __generator(this, function (_f) {
                                switch (_f.label) {
                                    case 0:
                                        // a newer session replaced this one, it runs its own resync
                                        if (generation !== this_3.generation || this_3.closed)
                                            return [2 /*return*/, { value: void 0 }];
                                        batch = roots.slice(i, i + FileSystem_1.FileSystem.resync_batch_size);
                                        return [4 /*yield*/, this_3.loadBack(batch)];
                                    case 1:
                                        found = _f.sent();
                                        found.forEach(function (ok, k) { return ok || missing.push(batch[k]); });
                                        if (Date.now() - loggedAt > 10000) {
                                            loggedAt = Date.now();
                                            console.log("[hub] loaded back ".concat(i + batch.length, "/").concat(roots.length, " models"));
                                        }
                                        return [2 /*return*/];
                                }
                            });
                        };
                        this_3 = this;
                        i = 0;
                        _e.label = 1;
                    case 1:
                        if (!(i < roots.length)) return [3 /*break*/, 4];
                        return [5 /*yield**/, _loop_3(i)];
                    case 2:
                        state_2 = _e.sent();
                        if (typeof state_2 === "object")
                            return [2 /*return*/, state_2.value];
                        _e.label = 3;
                    case 3:
                        i += FileSystem_1.FileSystem.resync_batch_size;
                        return [3 /*break*/, 1];
                    case 4:
                        if (generation !== this.generation || this.closed) {
                            if (this.check === check)
                                this.check = null;
                            return [2 /*return*/];
                        }
                        checked = this.check;
                        this.check = null;
                        if (!socket) {
                            types = {};
                            try {
                                for (_a = __values(FileSystem_1.FileSystem._type_callbacks), _b = _a.next(); !_b.done; _b = _a.next()) {
                                    _c = __read(_b.value, 1), type = _c[0];
                                    types[type] = true;
                                }
                            }
                            catch (e_10_1) { e_10 = { error: e_10_1 }; }
                            finally {
                                try {
                                    if (_b && !_b.done && (_d = _a["return"])) _d.call(_a);
                                }
                                finally { if (e_10) throw e_10.error; }
                            }
                            for (type in types)
                                this.pendingLoads += "R 0 ".concat(type, " ");
                            if (this.pendingLoads.length > 0)
                                FileSystem_1.FileSystem._send_data_to_hub_debounced();
                            this.releaseHeld();
                        }
                        this.resyncing = false;
                        this.localChanges.clear();
                        this.lastResync = __assign(__assign({ at: Date.now(), durationMs: Date.now() - startedAt, reloaded: roots.length, missing: missing.length }, (checked ? { check: checked.result } : {})), { after: after });
                        if (checked) {
                            log = checked.result.misses > 0 ? console.warn : console.log;
                            log("[hub] resync ".concat(checked.mode === 'on' ? 'hashes' : 'check', ": ").concat(checked.summary()));
                        }
                        if (this.state === 'resyncing')
                            this.setState('connected');
                        gone = missing.length
                            ? ", ".concat(missing.length, " no longer exist on the hub (").concat(missing.slice(0, 5).join(', ')).concat(missing.length > 5 ? ', ...' : '', ")")
                            : '';
                        if (socket) {
                            console.log("[hub] back in sync after the WebSocket closed: ".concat(roots.length, " models loaded back in ").concat(seconds(Date.now() - startedAt)).concat(gone));
                        }
                        else {
                            console.log("[hub] back in sync, ".concat(seconds(Date.now() - this.lostAt), " after losing the hub: ").concat(roots.length, " models loaded back in ").concat(seconds(Date.now() - startedAt)).concat(gone));
                            this.lostAt = 0;
                        }
                        // a WebSocket closed meanwhile : its last push may be lost too
                        if (this.socketResyncAgain)
                            void this.socketResync();
                        return [2 /*return*/];
                }
            });
        });
    };
    /** after a WebSocket closed : the models in memory are loaded back (what differs), its last push may be lost */
    HubConnection.prototype.socketResync = function () {
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (this.closed || this.reopening)
                            return [2 /*return*/];
                        if (this.resyncing) {
                            this.socketResyncAgain = true;
                            return [2 /*return*/];
                        }
                        this.socketResyncAgain = false;
                        return [4 /*yield*/, this.resync(this.generation, 'websocket')];
                    case 1:
                        _a.sent();
                        return [2 /*return*/];
                }
            });
        });
    };
    /** a socket can carry this request : open, binary or text commands (the hub reads no JSON in a message) */
    HubConnection.prototype.socketCarries = function (writer) {
        var socket = this.socket;
        return socket !== null && socket.ready && (writer === undefined || writer.format === 'binary');
    };
    /** the program may use a WebSocket with this hub : it announces one, nothing turned it off, answers in binary */
    HubConnection.prototype.socketWanted = function () {
        return (FileSystem_1.FileSystem.websocket &&
            this.fs._websocket !== false &&
            FileSystem_1.FileSystem.answer_format === 'binary' &&
            this.fs._hub_has('websocket'));
    };
    /** ws:// or wss:// : the url of the long poll, the connector and the loads in the query (no header in a browser) */
    HubConnection.prototype.socketUrl = function () {
        var params = ["connector=".concat(encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR))];
        if (!FileSystem_1.FileSystem.load_channel)
            params.push('loads=post');
        var url = (0, getUrlPath_1.getUrlPath)(this.fs._protocol, this.fs._url, this.fs._port, "?".concat(params.join('&')));
        if (!/^https?:/i.test(url)) {
            // a path on the origin of the page
            var base = typeof window !== 'undefined' && window.location ? window.location.href : undefined;
            url = new URL(url, base).href;
        }
        return url.replace(/^http/i, 'ws');
    };
    /**
     * Opens the WebSocket channel when the hub announces it and nothing holds it back : the long poll goes on until the
     * hub takes the session on the socket (tag 3).
     */
    HubConnection.prototype.maybeOpenSocket = function () {
        var _this = this;
        if (this.closed || this.socket !== null || this.socketTimer !== null || this.reopening)
            return;
        var session = this.fs._session_num;
        if (!isOpenSession(session) || !this.socketWanted())
            return;
        if (Date.now() < this.socketOffUntil || this.socketOffSession === session)
            return;
        var WebSocketClass = typeof globalThis !== 'undefined' ? globalThis.WebSocket : undefined;
        if (typeof WebSocketClass !== 'function') {
            if (!this.socketUnavailableLogged) {
                this.socketUnavailableLogged = true;
                console.log('[hub] the hub offers a WebSocket channel, this program has no WebSocket (Node before 22): long poll');
            }
            return;
        }
        var url;
        var dispatcher;
        try {
            url = this.socketUrl();
            // wss with a client certificate (Node) : a dispatcher of undici holding it
            if (/^wss:/i.test(url))
                dispatcher = (0, hubTls_1.hubWebSocketDispatcher)(this.fs._tls_files());
        }
        catch (error) {
            return;
        }
        if (dispatcher === null) {
            if (!this.socketUnavailableLogged) {
                this.socketUnavailableLogged = true;
                console.log('[hub] no WebSocket with a client certificate in this Node: long poll');
            }
            return;
        }
        var socket = new HubSocket_1.HubSocket(WebSocketClass, url, String(session), dispatcher, {
            ready: function () { return _this.onSocketReady(socket); },
            end: function (end) { return _this.onSocketEnd(socket, session, end); }
        });
        this.socket = socket;
        socket.open();
    };
    HubConnection.prototype.onSocketReady = function (socket) {
        var _this = this;
        if (socket !== this.socket)
            return;
        this.socketsOpened++;
        this.socketFailures = 0;
        console.log("[hub] channel over a WebSocket (".concat(socket.url.replace(/\?.*$/, ''), ")"));
        // the long poll waiting is answered (empty) by the hub ; one that left as the socket took over waits 30 s for its
        // empty answer : given up after a while, a push it would bring was written before the socket took over
        var controller = this.pollController;
        if (controller) {
            setTimeout(function () {
                if (_this.pollController === controller && _this.socket === socket && socket.ready) {
                    _this.pollTakenOver = controller;
                    controller.abort();
                }
            }, POLL_TAKEOVER_GRACE);
        }
        // the changes waiting leave through it
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
    };
    /**
     * The socket closed : the long poll takes over at once (pollChannel), the requests without an answer are sent again
     * by POST (sendQueuedData), the models are loaded back if a push may be lost, and the socket is opened again later.
     */
    HubConnection.prototype.onSocketEnd = function (socket, session, end) {
        if (socket !== this.socket)
            return;
        this.socket = null;
        if (this.closed)
            return;
        if (end.ready)
            this.socketsClosed++;
        var what = "".concat(end.code).concat(end.reason ? " ".concat(end.reason) : '');
        if (!end.opened) {
            // no 101 : the hub (or a proxy before it) refused the upgrade, or the network failed ; refused 3 times in a row
            // while the hub answers : given up for an hour (or until a new session), else tried again
            if (this.state === 'connected' && this.failingSince === 0 && ++this.socketFailures >= SOCKET_REFUSALS) {
                this.socketFailures = 0;
                this.socketOffUntil = Date.now() + SOCKET_REFUSED_FOR;
                console.warn("[hub] the hub announces a WebSocket channel but the upgrade failed ".concat(SOCKET_REFUSALS, " times (").concat(what, "): long poll"));
                return;
            }
            return this.retrySocket(socket, end);
        }
        switch (end.code) {
            case 4401:
                // the hub no longer knows the session : a new one, as on a 401
                this.onSessionRejected(session, { message: 'WebSocket closed: session_unknown', response: { status: 401, data: '' } });
                return;
            case 4409:
                // another socket of the session took over (another tab sharing it) : not fought for
                this.socketOffSession = session;
                console.warn('[hub] another WebSocket took the channel of this session over: long poll');
                return;
            case 4400:
                this.socketOffUntil = Infinity;
                console.error("[hub] the hub refused the session message of the WebSocket (".concat(what, "): long poll only"));
                if (end.ready)
                    void this.socketResync();
                return;
            case 1009:
            case 1006:
                // a message over --websocket-message-mb (1 MB at least, not announced) : 1009, often lost (1006) as the hub
                // closes while the message is still being sent. A large request without an answer : from now on the
                // requests over 1 MB go by POST (harmless if the network was the cause)
                if (end.code === 1009 || end.largest >= SOCKET_LARGE)
                    this.socketMax = Math.min(this.socketMax, SOCKET_LARGE);
                break;
        }
        if (end.ready) {
            console.warn("[hub] the WebSocket closed (".concat(what, "): long poll, loading back what changed"));
            void this.socketResync();
        }
        this.retrySocket(socket, end);
    };
    /** the socket is opened again after 1 s, 2 s, 4 s ... 60 s ; open for a minute, the waits start again from 1 s */
    HubConnection.prototype.retrySocket = function (socket, end) {
        var _this = this;
        var stable = end.ready && Date.now() - socket.readyAt >= SOCKET_STABLE;
        if (stable)
            this.socketDelay = 0;
        this.socketDelay = this.socketDelay ? Math.min(this.socketDelay * 2, SOCKET_RETRY_MAX) : SOCKET_RETRY_FIRST;
        var delay = this.socketDelay * (0.8 + Math.random() * 0.4);
        this.socketTimer = setTimeout(function () {
            _this.socketTimer = null;
            _this.maybeOpenSocket();
        }, delay);
    };
    /** resolves, for each id, with false when the hub does not know it anymore */
    HubConnection.prototype.loadBack = function (ids) {
        var _this = this;
        var commands = '';
        var loaded = ids.map(function (id) {
            return new Promise(function (resolve) {
                var nb = FileSystem_1.FileSystem._nb_callbacks++;
                var check = _this.check;
                FileSystem_1.FileSystem._callbacks[nb] = function (model, isError) {
                    delete FileSystem_1.FileSystem._callbacks[nb];
                    if (check)
                        safely(function () { return check.loaded(nb); }, 'checking the resync hashes');
                    resolve(!isError && model != null);
                };
                var model = check ? FileSystem_1.FileSystem._models.get(id) : undefined;
                commands += check && model ? check.command(nb, model) : "l ".concat(nb, " ").concat(id, " ");
            });
        });
        this.pendingLoads += commands;
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
        return Promise.all(loaded);
    };
    HubConnection.prototype.sessionOpen = function () {
        var _this = this;
        // parks the long poll for good
        if (this.closed)
            return new Promise(function () { return undefined; });
        if (isOpenSession(this.fs._session_num))
            return Promise.resolve();
        return new Promise(function (resolve) { return _this.sessionWaiters.push(resolve); });
    };
    HubConnection.prototype.sessionOpened = function (changedMeanwhile) {
        this.sessionsOpened++;
        // the hub may have been replaced (its version is read again from its answers)
        this.commandsRefused = false;
        // the hub may have been replaced : an upgrade it refused is tried again, once per session
        if (this.socketOffUntil !== Infinity)
            this.socketOffUntil = 0;
        this.socketOffSession = undefined;
        var waiters = this.sessionWaiters;
        this.sessionWaiters = [];
        waiters.forEach(function (resolve) { return resolve(); });
        // what was queued while no session was open leaves with this one
        this.undefer(changedMeanwhile);
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
        this.maybeOpenSocket();
    };
    /**
     * The hub answers again : queues the last state of the models changed
     * meanwhile, then what the program asked meanwhile.
     */
    HubConnection.prototype.undefer = function (changed) {
        if (changed === void 0) { changed = FileSystem_1.FileSystem._objects_to_send.size; }
        if (!this.deferring)
            return;
        this.deferring = false;
        if (changed > 0) {
            console.log("[hub] sending the last state of ".concat(changed, " models changed while the hub did not answer"));
        }
        // the changes are written when the request leaves, once the answer is applied : written here, before the
        // answer to the batch that created a model, a change to it had its temporary id
        this.fs._data_to_send += this.deferred;
        this.deferred = '';
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
    };
    /** with auto_reconnect off, the connection gives up after _timeout_reconnect */
    HubConnection.prototype.waitedTooLong = function () {
        return (!FileSystem_1.FileSystem.auto_reconnect &&
            this.failingSince > 0 &&
            Date.now() - this.failingSince > FileSystem_1.FileSystem._timeout_reconnect);
    };
    /**
     * The behaviour without reconnection : FileSystem.onConnectionError, whose
     * default handler exits the process in Node and asks to reload the page in
     * a browser.
     */
    HubConnection.prototype.giveUp = function (code) {
        this.close();
        FileSystem_1.FileSystem.onConnectionError(code);
    };
    /** grows the wait before the next attempt, returns it */
    HubConnection.prototype.backOff = function () {
        this.retryDelay = Math.min(Math.max(500, FileSystem_1.FileSystem.reconnect_max_delay), this.retryDelay ? this.retryDelay * 2 : 500);
        // spread the attempts of the programs reconnecting to the same hub
        var delay = this.retryDelay * (0.8 + Math.random() * 0.4);
        this.retryAt = Date.now() + delay;
        this.scheduleRetry();
        return delay;
    };
    HubConnection.prototype.scheduleRetry = function () {
        var _this = this;
        if (this.retryTimer || this.closed)
            return;
        this.retryTimer = setTimeout(function () {
            _this.retryTimer = null;
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        }, Math.max(0, this.retryAt - Date.now()));
    };
    /** records a failure, logs the first one of an outage then every LOG_INTERVAL */
    HubConnection.prototype.noteFailure = function (error, what) {
        // the requests close() aborts are no failure
        if (this.closed)
            return;
        this.deferring = true;
        var now = Date.now();
        this.lastError = { at: now, message: "".concat(what, ": ").concat(describe(error)) };
        var first = this.failingSince === 0;
        if (first)
            this.failingSince = now;
        if (!first && now - this.lastFailureLog < LOG_INTERVAL)
            return;
        this.lastFailureLog = now;
        var since = first ? '' : " for ".concat(seconds(now - this.failingSince));
        var next = FileSystem_1.FileSystem.auto_reconnect ? ', retrying. The program keeps running with what it has in memory.' : '';
        console.error("[hub] ".concat(what, " (").concat(describe(error), ")").concat(since).concat(next));
    };
    HubConnection.prototype.setState = function (state) {
        var _this = this;
        if (this.state === state)
            return;
        this.state = state;
        this.since = Date.now();
        var status = this.getStatus();
        safely(function () { return FileSystem_1.FileSystem.onConnectionStateChange(status, _this.fs); }, 'FileSystem.onConnectionStateChange');
    };
    /**
     * A POST of commands, or the long poll of a session (method get, the session in place of a body)
     */
    HubConnection.prototype.request = function (method, sessionOrQuery, body, timeout, contentType, pollController, socketBody) {
        var _a, _b;
        if (contentType === void 0) { contentType = 'text/plain'; }
        return __awaiter(this, void 0, void 0, function () {
            var fs, opening, socket, _c, _d, error_4, controller, poll, query, inUrl, format, asks, params, loadsInChannel, url, askHeaders, config, response, _e, answer;
            return __generator(this, function (_f) {
                switch (_f.label) {
                    case 0:
                        fs = this.fs;
                        opening = method === 'post' && fs._session_num === OPENING_SESSION;
                        if (!(socketBody !== undefined && method === 'post' && !opening)) return [3 /*break*/, 4];
                        socket = this.socket;
                        if (!(socket !== null && socket.ready)) return [3 /*break*/, 4];
                        _f.label = 1;
                    case 1:
                        _f.trys.push([1, 3, , 4]);
                        _c = HubAnswer_1.readAnswer;
                        _d = [HubAnswer_1.BINARY_CONTENT_TYPE];
                        return [4 /*yield*/, socket.request(socketBody, timeout)];
                    case 2: 
                    // the answers of the socket are binary
                    return [2 /*return*/, _c.apply(void 0, _d.concat([_f.sent()]))];
                    case 3:
                        error_4 = _f.sent();
                        // too large for the budget of the hub for a message : sent by POST now
                        if (!(error_4 && error_4.response && error_4.response.status === 413))
                            throw error_4;
                        return [3 /*break*/, 4];
                    case 4:
                        controller = pollController || (typeof AbortController !== 'undefined' ? new AbortController() : undefined);
                        if (controller)
                            this.inFlight.add(controller);
                        _f.label = 5;
                    case 5:
                        _f.trys.push([5, , 10, 11]);
                        poll = method === 'get' ? fs._session_transport(sessionOrQuery) : undefined;
                        query = poll ? poll.query : String(sessionOrQuery);
                        inUrl = FileSystem_1.FileSystem._connector_in_url();
                        format = FileSystem_1.FileSystem.answer_format;
                        asks = format === 'binary' || format === 'json';
                        params = [];
                        if (inUrl && method === 'post')
                            params.push("connector=".concat(encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR)));
                        if (inUrl && asks)
                            params.push("answer=".concat(format));
                        loadsInChannel = method === 'post' && fs._hub_loads_in_channel();
                        if (inUrl && loadsInChannel)
                            params.push('loads=channel');
                        url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, params.length ? "".concat(query).concat(query ? '&' : '?').concat(params.join('&')) : query);
                        askHeaders = asks && !inUrl ? { 'X-Spinal-Answer': format } : {};
                        config = {
                            timeout: timeout,
                            signal: controller === null || controller === void 0 ? void 0 : controller.signal,
                            // the hub answers with javascript (before 4.4.0), or the format asked : read as bytes, never parsed by axios
                            responseType: asks ? 'arraybuffer' : 'text'
                        };
                        if (!(method === 'post')) return [3 /*break*/, 7];
                        return [4 /*yield*/, fs._axiosInst.post(url, typeof body === 'string' ? body : exactBuffer(body), __assign(__assign({}, config), { headers: __assign(__assign(__assign({ 'Content-Type': contentType, authorization: fs._accessToken }, (inUrl ? {} : { 'X-Spinal-Connector': FileSystem_1.FileSystem.CONNECTOR })), (loadsInChannel && !inUrl ? { 'X-Spinal-Loads': 'channel' } : {})), askHeaders) }))];
                    case 6:
                        _e = _f.sent();
                        return [3 /*break*/, 9];
                    case 7: return [4 /*yield*/, fs._axiosInst.get(url, __assign(__assign({}, config), { headers: __assign(__assign({}, poll.headers), askHeaders) }))];
                    case 8:
                        _e = _f.sent();
                        _f.label = 9;
                    case 9:
                        response = _e;
                        this.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
                        // the answer opening a session says whether the hub answers in the format asked (SpinalHub 4.4.0)
                        if (opening)
                            this.answersAsAsked = asks && fs._hub_reads_commands();
                        answer = (0, HubAnswer_1.readAnswer)((_b = response.headers) === null || _b === void 0 ? void 0 : _b['content-type'], response.data);
                        if (typeof answer === 'string')
                            this.checkJavaScriptAnswer(asks);
                        return [2 /*return*/, answer];
                    case 10:
                        if (controller)
                            this.inFlight["delete"](controller);
                        return [7 /*endfinally*/];
                    case 11: return [2 /*return*/];
                }
            });
        });
    };
    return HubConnection;
}());
exports.HubConnection = HubConnection;
function kindOf(model) {
    // Val, Str, Bool and the typed arrays
    if ('_data' in model)
        return 'value';
    if (typeof model.set_or_push === 'function')
        return 'items';
    if (model.data && 'value' in model.data)
        return 'pointer';
    return 'attributes';
}
/** the local state of a model, holding its sub models by reference */
function snapshot(model) {
    var e_11, _a;
    switch (kindOf(model)) {
        case 'value': {
            var value = model.get();
            return { kind: 'value', value: ArrayBuffer.isView(value) ? value.slice() : value };
        }
        case 'items': {
            var items = [];
            for (var i = 0; i < model.length; i++)
                items.push(model[i]);
            return { kind: 'items', items: items };
        }
        case 'pointer':
            return { kind: 'pointer', value: model.data.value, model: model.data.model };
        default: {
            var attributes = {};
            try {
                for (var _b = __values(model._attribute_names), _c = _b.next(); !_c.done; _c = _b.next()) {
                    var name_1 = _c.value;
                    attributes[name_1] = model[name_1];
                }
            }
            catch (e_11_1) { e_11 = { error: e_11_1 }; }
            finally {
                try {
                    if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
                }
                finally { if (e_11) throw e_11.error; }
            }
            return { kind: 'attributes', attributes: attributes };
        }
    }
}
/**
 * a short string telling a state from another : the sub models by their
 * instance (model_id), the same before and after the hub gives them an id
 */
function fingerprint(state) {
    switch (state.kind) {
        case 'value': {
            var value = state.value;
            if (ArrayBuffer.isView(value))
                return "a".concat(value.byteLength, ":").concat(hashBytes(value));
            var text = "".concat(typeof value, ":").concat(String(value));
            return text.length <= 64 ? text : "h".concat(text.length, ":").concat(hash(text));
        }
        case 'items':
            return "i".concat(state.items.length, ":").concat(hash(state.items.map(function (item) { return item === null || item === void 0 ? void 0 : item.model_id; }).join(',')));
        case 'pointer':
            return "p".concat(state.value);
        case 'attributes': {
            var names = Object.keys(state.attributes);
            return "o".concat(names.length, ":").concat(hash(names.map(function (name) { var _a; return "".concat(name, "=").concat((_a = state.attributes[name]) === null || _a === void 0 ? void 0 : _a.model_id); }).join(',')));
        }
    }
}
/** fingerprint(snapshot(model)), without copying a typed array */
function fingerprintOf(model) {
    if (kindOf(model) === 'value') {
        var value = model.get();
        if (ArrayBuffer.isView(value))
            return fingerprint({ kind: 'value', value: value });
    }
    return fingerprint(snapshot(model));
}
function hashBytes(view) {
    var bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    var a = 0x811c9dc5;
    var b = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < bytes.length; i++) {
        a = Math.imul(a ^ bytes[i], 0x01000193);
        b = Math.imul(b ^ bytes[i], 0x01000193) ^ (b >>> 15);
    }
    return "".concat((a >>> 0).toString(36), ".").concat((b >>> 0).toString(36));
}
/** 2 x 32 bits FNV-1a */
function hash(text) {
    var a = 0x811c9dc5;
    var b = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < text.length; i++) {
        var c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
    }
    return "".concat((a >>> 0).toString(36), ".").concat((b >>> 0).toString(36));
}
function rebase(tracked, model) {
    tracked.base = snapshot(model);
    tracked.baseFingerprint = fingerprint(tracked.base);
    tracked.rebase = false;
    addKnown(tracked, tracked.baseFingerprint);
}
function addKnown(tracked, known) {
    var e_12, _a;
    // the newest last
    tracked.known["delete"](known);
    tracked.known.add(known);
    if (tracked.known.size <= MAX_KNOWN)
        return;
    try {
        for (var _b = __values(tracked.known), _c = _b.next(); !_c.done; _c = _b.next()) {
            var oldest = _c.value;
            if (oldest === tracked.baseFingerprint)
                continue;
            tracked.known["delete"](oldest);
            return;
        }
    }
    catch (e_12_1) { e_12 = { error: e_12_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_12) throw e_12.error; }
    }
}
/**
 * the items of the hub (theirs), without the ones this program removed since
 * base, with the ones it added, each after the item before it in its list
 */
function mergeItems(base, mine, theirs) {
    var e_13, _a, e_14, _b;
    var inBase = new Set(base);
    var inMine = new Set(mine);
    var inTheirs = new Set(theirs);
    var kept = theirs.filter(function (item) { return !inBase.has(item) || inMine.has(item); });
    var keptSet = new Set(kept);
    // the items added by this program, by the item they follow (null : at the start)
    var added = new Map();
    var previous = null;
    try {
        for (var mine_1 = __values(mine), mine_1_1 = mine_1.next(); !mine_1_1.done; mine_1_1 = mine_1.next()) {
            var item = mine_1_1.value;
            if (keptSet.has(item)) {
                previous = item;
                continue;
            }
            // removed by another program
            if (inBase.has(item) || inTheirs.has(item))
                continue;
            var after = added.get(previous);
            if (after)
                after.push(item);
            else
                added.set(previous, [item]);
        }
    }
    catch (e_13_1) { e_13 = { error: e_13_1 }; }
    finally {
        try {
            if (mine_1_1 && !mine_1_1.done && (_a = mine_1["return"])) _a.call(mine_1);
        }
        finally { if (e_13) throw e_13.error; }
    }
    var result = __spreadArray([], __read((added.get(null) || [])), false);
    try {
        for (var kept_1 = __values(kept), kept_1_1 = kept_1.next(); !kept_1_1.done; kept_1_1 = kept_1.next()) {
            var item = kept_1_1.value;
            result.push(item);
            var after = added.get(item);
            if (after) {
                result.push.apply(result, __spreadArray([], __read(after), false));
                // an item twice in the list gets them once
                added["delete"](item);
            }
        }
    }
    catch (e_14_1) { e_14 = { error: e_14_1 }; }
    finally {
        try {
            if (kept_1_1 && !kept_1_1.done && (_b = kept_1["return"])) _b.call(kept_1);
        }
        finally { if (e_14) throw e_14.error; }
    }
    return result;
}
/** the attributes of the hub (theirs), with the ones this program added, replaced or removed since base */
function mergeAttributes(base, mine, theirs) {
    var e_15, _a;
    var result = __assign({}, theirs);
    var names = new Set(__spreadArray(__spreadArray([], __read(Object.keys(base)), false), __read(Object.keys(mine)), false));
    try {
        for (var names_1 = __values(names), names_1_1 = names_1.next(); !names_1_1.done; names_1_1 = names_1.next()) {
            var name_2 = names_1_1.value;
            // not changed by this program, or changed by another one too
            if (mine[name_2] === base[name_2] || theirs[name_2] !== base[name_2])
                continue;
            if (mine[name_2] === undefined)
                delete result[name_2];
            else
                result[name_2] = mine[name_2];
        }
    }
    catch (e_15_1) { e_15 = { error: e_15_1 }; }
    finally {
        try {
            if (names_1_1 && !names_1_1.done && (_a = names_1["return"])) _a.call(names_1);
        }
        finally { if (e_15) throw e_15.error; }
    }
    return result;
}
/**
 * the state of the model is its value, its items, its pointer or its attributes (not a state of its own, like
 * the one of a TimeSeries)
 */
function hasPlainState(model) {
    if (kindOf(model) !== 'attributes')
        return true;
    var proto = Object.getPrototypeOf(model);
    while (proto && !Object.prototype.hasOwnProperty.call(proto, '_get_fs_data'))
        proto = Object.getPrototypeOf(proto);
    return !!proto && !!proto.constructor && proto.constructor._constructorName === 'Model';
}
/** a model the hub gave an id */
function isOnHub(model) {
    var sid = model._server_id;
    return typeof sid === 'number' && FileSystem_1.FileSystem._models.get(sid) === model;
}
/**
 * Puts a local state back, with the sub models it held. Done with the changes
 * signaled, so that it is sent to the hub again.
 */
function restoreState(model, state) {
    switch (state.kind) {
        case 'value':
            model.set(state.value);
            break;
        case 'items':
            state.items.forEach(function (item, i) { return model.set_or_push(i, item); });
            model.trim(state.items.length);
            break;
        case 'pointer':
            model.set(state.model != null ? state.model : state.value);
            break;
        case 'attributes':
            model.set_attr(state.attributes);
            break;
    }
}
/**
 * The models in memory no other model of the hub holds : the ones loaded by a
 * pointer or by a path. Loading them back sends everything they hold.
 */
function collectRoots() {
    var roots = [];
    FileSystem_1.FileSystem.forEachModel(function (model) {
        if (model == null)
            return;
        var sid = model._server_id;
        if (typeof sid !== 'number' || FileSystem_1.FileSystem._models.get(sid) !== model)
            return;
        if (!hasParentOnHub(model))
            roots.push(sid);
    });
    return roots;
}
function hasParentOnHub(model) {
    var e_16, _a;
    var par = model._par;
    try {
        for (var _b = __values(Array.isArray(par) ? par : par !== undefined ? [par] : []), _c = _b.next(); !_c.done; _c = _b.next()) {
            var parent_1 = _c.value;
            if (parent_1 &&
                typeof parent_1._server_id === 'number' &&
                FileSystem_1.FileSystem._models.get(parent_1._server_id) === parent_1) {
                return true;
            }
        }
    }
    catch (e_16_1) { e_16 = { error: e_16_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_16) throw e_16.error; }
    }
    return false;
}
function isOpenSession(session) {
    return session != null && session !== NO_SESSION && session !== OPENING_SESSION;
}
/**
 * - unreachable : no answer (refused, reset, timeout...)
 * - rejected    : the hub does not know the session or the credentials
 * - malformed   : the hub refused the request as malformed (400), it ran none of it
 * - too_large   : a proxy refused the request as too large (413)
 * - hub_error   : a command of the request failed on the hub (500), the ones before it ran
 * - http        : any other error status (a proxy that can't reach the hub...)
 */
/** the bytes of a view in their own ArrayBuffer : axios sends the whole buffer of a view */
function exactBuffer(view) {
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
}
function classify(error) {
    var _a;
    var status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    if (!status)
        return 'unreachable';
    var data = String(error.response.data);
    if (status === 401 || status === 403)
        return 'rejected';
    // the hub answers the long poll of an unknown session with a 500 wrapping a 401
    if (/401 Unauthorized/.test(data))
        return 'rejected';
    if (status === 400)
        return 'malformed';
    if (status === 413)
        return 'too_large';
    // the answer of the hub : a proxy that can't reach it answers its own 500
    if (status === 500 && /^An error occurred: 'internal error'/.test(data))
        return 'hub_error';
    return 'http';
}
/** bytes of a request : a text is ascii but for the strings of the program (at most 3 bytes per character) */
function byteSize(body, limit) {
    if (typeof body !== 'string')
        return body.length;
    if (body.length * 3 <= limit)
        return body.length;
    if (typeof TextEncoder !== 'undefined')
        return new TextEncoder().encode(body).length;
    return body.length * 3;
}
/** the batch opening a session starts with "U user password" : the password stays out of the logs */
function hidePassword(body) {
    return body.replace(/^U (\S+) \S+ /, 'U $1 *** ');
}
function describe(error) {
    var _a;
    var status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    if (status) {
        // the reason the hub gives for a malformed request, not the html page of a proxy
        var data = String(error.response.data);
        return status === 400 && data.length < 200 && !/</.test(data) ? "HTTP 400 ".concat(data) : "HTTP ".concat(status);
    }
    if (isTimeout(error))
        return 'timeout';
    return (error === null || error === void 0 ? void 0 : error.code) || (error === null || error === void 0 ? void 0 : error.message) || String(error);
}
function isTimeout(error) {
    return !(error === null || error === void 0 ? void 0 : error.response) && ((error === null || error === void 0 ? void 0 : error.code) === 'ECONNABORTED' || (error === null || error === void 0 ? void 0 : error.code) === 'ETIMEDOUT');
}
function kb(length) {
    return "".concat((length / 1000).toFixed(1), " KB");
}
// number of arguments of each command, in their order in the body
var ARGUMENTS = {
    C: 2, N: 2, L: 2, U: 2, R: 2, T: 2, l: 2, r: 2, h: 4, s: 1, S: 1, E: 0
};
/** the loads of a batch the hub refused fail */
function failLoads(batch) {
    var e_17, _a;
    var _loop_4 = function (nb) {
        var callback = FileSystem_1.FileSystem._callbacks[nb];
        if (typeof callback === 'function')
            safely(function () { return callback(undefined, true); }, 'a load callback');
    };
    try {
        for (var _b = __values(loadCallbacks(batch)), _c = _b.next(); !_c.done; _c = _b.next()) {
            var nb = _c.value;
            _loop_4(nb);
        }
    }
    catch (e_17_1) { e_17 = { error: e_17_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_17) throw e_17.error; }
    }
}
/** the callbacks of the loads of a batch : L n path, l n id, r id n */
function loadCallbacks(batch) {
    var words = batch.split(' ');
    var callbacks = [];
    for (var i = 0; i < words.length;) {
        var word = words[i];
        if (!Object.prototype.hasOwnProperty.call(ARGUMENTS, word)) {
            i++;
            continue;
        }
        if (word === 'L' || word === 'l')
            callbacks.push(Number(words[i + 1]));
        else if (word === 'r')
            callbacks.push(Number(words[i + 2]));
        i += 1 + ARGUMENTS[word];
    }
    return callbacks;
}
/** a model whose creation the hub refused : it gets a new temporary id, and an N, when written next */
function forget(model) {
    var tmp = model._server_id;
    if (tmp == null || !(tmp & 3) || FileSystem_1.FileSystem._tmp_objects[tmp] !== model)
        return;
    delete FileSystem_1.FileSystem._tmp_objects[tmp];
    delete FileSystem_1.FileSystem._ptr_to_update[tmp];
    delete FileSystem_1.FileSystem._files_to_upload[tmp];
    model._server_id = undefined;
}
function safely(fn, what) {
    try {
        fn();
    }
    catch (error) {
        console.error("[hub] error in ".concat(what), error);
    }
}
function seconds(ms) {
    return "".concat((ms / 1000).toFixed(1), "s");
}
//# sourceMappingURL=HubConnection.js.map