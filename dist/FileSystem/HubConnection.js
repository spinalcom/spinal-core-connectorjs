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
/** a model changed locally that waits for a next request */
var waitsToBeSent = function (model) { return FileSystem_1.FileSystem._objects_to_send.has(model.model_id); };
// values of FileSystem._session_num before the hub gave a session
var NO_SESSION = -2;
var OPENING_SESSION = -1;
// http errors in a row before the hub is asked whether it still knows the session
var MAX_HTTP_ERRORS = 3;
// http errors for this long while the hub cannot be asked (a proxy answers its own errors to every request): the
// session is considered lost (a proxy that would hide the hub's refusal)
var MAX_HTTP_ERRORS_MS = 5 * 60000;
// a long outage logs once every LOG_INTERVAL ms
var LOG_INTERVAL = 30000;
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
        this.state = 'connecting';
        this.since = Date.now();
        this.disconnections = 0;
        this.sessionsOpened = 0;
        this.lastError = null;
        this.lastResync = null;
        // current wait between two attempts, 0 while the hub answers
        this.retryDelay = 0;
        /** the wait after the last refusal of the credentials (0: none since the last session opened) */
        this.loginDelay = 0;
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
        // an opening with loads was given up once for no byte (stuck_request_timeout): the next ones wait for their answer
        // (a hub that takes long to answer the loads was asked them again every 15 s, one more session each time)
        this.openingIdled = false;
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
        // an empty request asks whether the hub answers again (probeIfWaiting)
        this.probing = false;
        this.probeTimer = null;
        // requests carrying changes that left and are not answered yet
        this.changesInFlight = 0;
        // the hub numbers its long poll answers with changes (X-Spinal-Poll): the next long poll gives back the last number
        // received (ack=), and the hub sends again what an answer lost on the way carried (bug hunt 2026-12-19, H01-4)
        this.hubNumbersPolls = false;
        this.pollAck = null;
        // the number of the last request of the session (requestSession) to a hub that numbers them (request-ids)
        this.requestSession = undefined;
        this.requestNumber = 0;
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
            lastResync: this.lastResync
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
        if (this.probeTimer)
            clearTimeout(this.probeTimer);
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
            var fs, writer, written, wrote, protectFrom, session, opening, resent, numberedAgain, alone, request, queued, loads, body, batch, contentType, attempt, carries, responseText, error_1;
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
                        numberedAgain = !opening && resent !== null && resent.request !== undefined && resent.request.session === session;
                        alone = resent !== null && (resent.tooLarge || numberedAgain);
                        request = numberedAgain
                            ? resent.request
                            : !opening && this.fs._hub_has('request-ids')
                                ? { session: session, number: this.nextRequestNumber(session) }
                                : undefined;
                        if (numberedAgain)
                            protectFrom = resent.protectFrom;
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
                        if (numberedAgain && resent.loads) {
                            // given back to pendingLoads when the first copy failed
                            loads = resent.loads;
                            if (this.pendingLoads.startsWith(loads))
                                this.pendingLoads = this.pendingLoads.slice(loads.length);
                        }
                        body = writer ? writer.body(String(session), queued + loads) : undefined;
                        if (writer && body === undefined) {
                            // a command of the program that is not well formed : the request goes in text
                            written = writer.toText();
                            writer = undefined;
                        }
                        batch = written + queued;
                        if (body === undefined)
                            body = opening ? "".concat(batch, "E ") : "s ".concat(session, " ").concat(batch).concat(loads, "E ");
                        contentType = !writer
                            ? 'text/plain'
                            : writer.format === 'binary'
                                ? 'application/x-spinal-commands'
                                : 'application/json';
                        if (opening)
                            fs._session_num = OPENING_SESSION;
                        if (FileSystem_1.FileSystem._disp)
                            console.log('sent ->', typeof body === 'string' ? body : "".concat(body.length, " bytes of binary commands"));
                        attempt = {
                            batch: batch,
                            written: resent ? resent.written : written.length,
                            writer: writer,
                            registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
                            taken: (resent ? resent.taken : []).concat(changes && changes.taken ? changes.taken : []),
                            timeout: resent ? resent.timeout : FileSystem_1.FileSystem.send_timeout > 0 ? Math.max(FileSystem_1.FileSystem.send_timeout, this.sendTimeout) : 0,
                            tooLarge: resent !== null && resent.tooLarge,
                            request: request,
                            loads: loads,
                            protectFrom: protectFrom
                        };
                        // the pushes of these models wait for this answer (4.4.0)
                        this.order.sending(attempt.taken);
                        carries = carriesChanges(attempt);
                        if (carries)
                            this.changesInFlight++;
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, this.request('post', '', body, attempt.timeout, contentType, request && request.number, opening && FileSystem_1.FileSystem.stuck_request_timeout > 0 && opensOnly(written, queued) &&
                                !(this.openingIdled && hasLoads(queued))
                                ? FileSystem_1.FileSystem.stuck_request_timeout
                                : 0)];
                    case 2:
                        responseText = _a.sent();
                        return [3 /*break*/, 4];
                    case 3:
                        error_1 = _a.sent();
                        if (opening && (error_1 === null || error_1 === void 0 ? void 0 : error_1.idle))
                            this.openingIdled = true;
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
            var httpErrors, httpErrorsSince, _loop_1, this_1, state_1;
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        httpErrors = 0;
                        httpErrorsSince = 0;
                        _loop_1 = function () {
                            var session, protectFrom, data, number, error_2, kind, known;
                            return __generator(this, function (_b) {
                                switch (_b.label) {
                                    case 0: return [4 /*yield*/, this_1.sessionOpen()];
                                    case 1:
                                        _b.sent();
                                        session = this_1.fs._session_num;
                                        protectFrom = this_1.resyncing ? this_1.ackedTick : undefined;
                                        _b.label = 2;
                                    case 2:
                                        _b.trys.push([2, 4, , 11]);
                                        // the first long poll of a session confirms 0 (nothing received yet) to a hub that numbers its answers
                                        this_1.nextPollAck =
                                            this_1.pollAck && this_1.pollAck.session === session ? this_1.pollAck.number : this_1.hubNumbersPolls ? '0' : undefined;
                                        this_1.lastPollNumber = undefined;
                                        return [4 /*yield*/, this_1.request('get', session, undefined, FileSystem_1.FileSystem.poll_timeout, undefined, undefined, this_1.hubNumbersPolls && FileSystem_1.FileSystem.poll_idle_timeout > 0 ? FileSystem_1.FileSystem.poll_idle_timeout : 0)];
                                    case 3:
                                        data = _b.sent();
                                        number = this_1.lastPollNumber;
                                        if (number !== undefined && /^\d+$/.test(number)) {
                                            this_1.hubNumbersPolls = true;
                                            this_1.pollAck = { session: session, number: number };
                                        }
                                        this_1.onHubAnswered();
                                        return [2 /*return*/, { value: { data: data, afterEval: function () { return _this.protectLocal(protectFrom); } } }];
                                    case 4:
                                        error_2 = _b.sent();
                                        // the session was replaced while waiting, poll with the new one
                                        if (session !== this_1.fs._session_num)
                                            return [2 /*return*/, "continue"];
                                        kind = classify(error_2);
                                        if (kind === 'rejected') {
                                            httpErrors = 0;
                                            this_1.onSessionRejected(session, error_2);
                                            return [2 /*return*/, "continue"];
                                        }
                                        if (!(kind !== 'unreachable')) return [3 /*break*/, 8];
                                        httpErrorsSince = httpErrorsSince || Date.now();
                                        if (!(++httpErrors >= MAX_HTTP_ERRORS)) return [3 /*break*/, 7];
                                        httpErrors = 0;
                                        return [4 /*yield*/, this_1.sessionKnown(session)];
                                    case 5:
                                        known = _b.sent();
                                        if (session !== this_1.fs._session_num)
                                            return [2 /*return*/, "continue"];
                                        if (known === false || (known === undefined && Date.now() - httpErrorsSince > MAX_HTTP_ERRORS_MS)) {
                                            httpErrorsSince = 0;
                                            this_1.onSessionRejected(session, error_2);
                                            return [2 /*return*/, "continue"];
                                        }
                                        if (!known) return [3 /*break*/, 7];
                                        // the hub answered (sessionKnown): the long poll goes on
                                        httpErrorsSince = 0;
                                        return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this_1.backOff())];
                                    case 6:
                                        _b.sent();
                                        return [2 /*return*/, "continue"];
                                    case 7: return [3 /*break*/, 9];
                                    case 8:
                                        httpErrorsSince = 0;
                                        _b.label = 9;
                                    case 9:
                                        this_1.onUnreachable(error_2);
                                        return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this_1.backOff())];
                                    case 10:
                                        _b.sent();
                                        this_1.probeIfWaiting();
                                        return [3 /*break*/, 11];
                                    case 11: return [2 /*return*/];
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
    /**
     * the number of the next request of the session (request-ids). Counted from a random start for each session: two
     * programs on one session (connectWithSessionId with the session of another program, a page reloaded keeping its
     * session) both counted from 1, and the hub answered the request n of the second with the kept answer of the request
     * n of the first, running nothing (bug hunt 2026-12-19, round 5)
     */
    HubConnection.prototype.nextRequestNumber = function (session) {
        if (this.requestSession !== session) {
            this.requestSession = session;
            // below 2^52: a JavaScript number counts on, the hub reads up to 18 digits
            this.requestNumber = Math.floor(Math.random() * Math.pow(2, 44)) * 16;
        }
        return ++this.requestNumber;
    };
    /**
     * While the hub does not answer, the changes wait (deferring) for its next answer, the long poll's most of the time.
     * The hub holds a long poll up to 30 s: behind a NAT, firewall or load balancer that resets a connection idle for
     * less than that, every long poll was reset, the hub never answered one, and the changes of the program never left
     * (bug hunt 2026-12-19, H04-1); after a mere blip they waited for the next change pushed. When changes wait, an empty
     * request asks the hub whether it answers: then they leave at once.
     */
    HubConnection.prototype.probeIfWaiting = function () {
        var _this = this;
        if (this.probing || this.closed || !this.deferring)
            return;
        var fs = this.fs;
        var session = fs._session_num;
        if (!isOpenSession(session))
            return;
        if (FileSystem_1.FileSystem._objects_to_send.size === 0 && this.deferred.length === 0)
            return;
        if (Date.now() < this.retryAt) {
            // after the wait of the last failure
            if (!this.probeTimer) {
                this.probeTimer = setTimeout(function () {
                    _this.probeTimer = null;
                    _this.probeIfWaiting();
                }, this.retryAt - Date.now());
            }
            return;
        }
        this.probing = true;
        this.request('post', '', "s ".concat(session, " E "), Math.min(FileSystem_1.FileSystem.poll_timeout, 15000))
            .then(function () {
            if (session === fs._session_num)
                _this.onHubAnswered();
        })["catch"](function (error) {
            if (session !== fs._session_num || _this.closed)
                return;
            if (classify(error) === 'rejected')
                _this.onSessionRejected(session, error);
            // no answer: the next question waits, longer at each one (round-14 review: a question per local change while
            // the long polls went on and the POSTs failed, ~300 in 4 s with a change every 5 ms)
            else
                _this.backOff();
        })["finally"](function () {
            _this.probing = false;
        });
    };
    /** asks the hub with an empty request: true when it knows the session, false when it refuses it, undefined when it does not say */
    HubConnection.prototype.sessionKnown = function (session) {
        return __awaiter(this, void 0, void 0, function () {
            var error_3;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        _a.trys.push([0, 2, , 3]);
                        return [4 /*yield*/, this.request('post', '', "s ".concat(session, " E "), FileSystem_1.FileSystem.poll_timeout)];
                    case 1:
                        _a.sent();
                        this.onHubAnswered();
                        return [2 /*return*/, true];
                    case 2:
                        error_3 = _a.sent();
                        return [2 /*return*/, classify(error_3) === 'rejected' ? false : undefined];
                    case 3: return [2 /*return*/];
                }
            });
        });
    };
    /** called by FileSystem.signal_change for every local change */
    HubConnection.prototype.onLocalChange = function (model) {
        var e_1, _a, e_2, _b;
        if (this.deferring)
            this.probeIfWaiting();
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
        var e_6, _a;
        var _b, _c;
        var fs = this.fs;
        var kind = classify(error);
        if (attempt.writer) {
            // sent again in text, as every batch the hub did not take
            this.noteHubVersion((_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.headers) === null || _c === void 0 ? void 0 : _c.powerby);
            var text = '';
            try {
                text = attempt.writer.toText();
            }
            catch (readError) {
                // a batch that can't be read back (a fault of the connector): it threw out of here, and every change after
                // it waited for ever (bug hunt 2026-12-19, round 12). Dropped; its new models forget their temporary id
                console.error('[hub] a batch the hub refused cannot be sent again: its changes are dropped', readError);
                try {
                    for (var _d = __values(attempt.registered), _e = _d.next(); !_e.done; _e = _d.next()) {
                        var model = _e.value;
                        forget(model);
                    }
                }
                catch (e_6_1) { e_6 = { error: e_6_1 }; }
                finally {
                    try {
                        if (_e && !_e.done && (_a = _d["return"])) _a.call(_d);
                    }
                    finally { if (e_6) throw e_6.error; }
                }
                attempt.registered = [];
            }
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
            if (kind === 'rejected') {
                // a wrong password: tried again later, not at once (it does not become right by retrying)
                var delay = this.loginDelayNext();
                this.noteFailure(error, "the hub refused the credentials of user ".concat(this.userid, ", next try in ").concat(seconds(delay)));
                this.setState('refused');
                if (this.waitedTooLong())
                    return this.giveUp(4);
                this.backOff(delay);
                return;
            }
            this.noteFailure(error, 'cannot open a session with the hub');
            // refused before, now not reached: no longer a matter of credentials
            if (this.state === 'refused')
                this.setState('connecting');
            if (this.waitedTooLong())
                return this.giveUp(4);
            this.backOff(retryAfter(error));
            return;
        }
        if (session !== fs._session_num) {
            // the session of the batch was replaced, the batch leaves with the new one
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
        if (isRequestRunning(error)) {
            // the hub still runs the first copy of this numbered batch: asked again once it is done
            this.retryDelay = 0;
            this.backOff(retryAfter(error));
            return;
        }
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
        var e_7, _a;
        console.error("[hub] ".concat(what, " (").concat(describe(error), ") : ").concat(kb(attempt.batch.length), " of commands dropped, the next ones are sent"));
        failLoads(attempt.batch);
        try {
            for (var _b = __values(attempt.registered), _c = _b.next(); !_c.done; _c = _b.next()) {
                var model = _c.value;
                forget(model);
            }
        }
        catch (e_7_1) { e_7 = { error: e_7_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_7) throw e_7.error; }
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
    };
    HubConnection.prototype.onSessionRejected = function (session, error) {
        if (this.closed || this.reopening || session !== this.fs._session_num)
            return;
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
            var generation, answer, error_4, delay, changedMeanwhile;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        this.reopening = true;
                        generation = ++this.generation;
                        this.setState('reconnecting');
                        _a.label = 1;
                    case 1:
                        if (!!this.closed) return [3 /*break*/, 10];
                        _a.label = 2;
                    case 2:
                        _a.trys.push([2, 4, , 8]);
                        return [4 /*yield*/, this.request('post', '', "U ".concat(this.userid, " ").concat(this.password, " S ").concat(this.fs._num_inst, " E "), FileSystem_1.FileSystem.send_timeout, undefined, undefined, 
                            // run twice it only opens a second session: given up when its connection died without a reset
                            FileSystem_1.FileSystem.stuck_request_timeout)];
                    case 3:
                        answer = _a.sent();
                        this.onHubAnswered();
                        this.fs.send_data_eval(answer);
                        if (isOpenSession(this.fs._session_num)) {
                            this.order.reset();
                            return [3 /*break*/, 10];
                        }
                        this.fs._session_num = OPENING_SESSION;
                        this.noteFailure(new Error('no session in the answer'), 'cannot open a new session');
                        return [3 /*break*/, 8];
                    case 4:
                        error_4 = _a.sent();
                        if (!(classify(error_4) === 'rejected')) return [3 /*break*/, 6];
                        delay = this.loginDelayNext();
                        this.noteFailure(error_4, "the hub refused the credentials of user ".concat(this.userid, ", next try in ").concat(seconds(delay)));
                        this.setState('refused');
                        return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this.backOff(delay))];
                    case 5:
                        _a.sent();
                        return [3 /*break*/, 1];
                    case 6:
                        this.noteFailure(error_4, 'cannot open a new session with the hub');
                        if (this.state === 'refused')
                            this.setState('reconnecting');
                        return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this.backOff(retryAfter(error_4)))];
                    case 7:
                        _a.sent();
                        return [3 /*break*/, 1];
                    case 8: return [4 /*yield*/, (0, waitTimeout_1.waitTimeout)(this.backOff())];
                    case 9:
                        _a.sent();
                        return [3 /*break*/, 1];
                    case 10:
                        this.reopening = false;
                        if (this.closed)
                            return [2 /*return*/];
                        console.log("[hub] new session opened, ".concat(seconds(Date.now() - this.lostAt), " after losing the hub"));
                        changedMeanwhile = FileSystem_1.FileSystem._objects_to_send.size;
                        this.holdRecentChanges();
                        this.sessionOpened(changedMeanwhile);
                        return [4 /*yield*/, this.resync(generation)];
                    case 11:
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
        var e_8, _a, e_9, _b;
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
        catch (e_8_1) { e_8 = { error: e_8_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _c["return"])) _a.call(_c);
            }
            finally { if (e_8) throw e_8.error; }
        }
        try {
            for (var _e = __values(this.recentChanges), _f = _e.next(); !_f.done; _f = _e.next()) {
                var _g = __read(_f.value, 2), model = _g[0], at = _g[1];
                if (at >= since && !FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    hold(model);
            }
        }
        catch (e_9_1) { e_9 = { error: e_9_1 }; }
        finally {
            try {
                if (_f && !_f.done && (_b = _e["return"])) _b.call(_e);
            }
            finally { if (e_9) throw e_9.error; }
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
        var e_10, _a;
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
        catch (e_10_1) { e_10 = { error: e_10_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_10) throw e_10.error; }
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
    HubConnection.prototype.resync = function (generation) {
        return __awaiter(this, void 0, void 0, function () {
            var startedAt, roots, mode, check, missing, loggedAt, _loop_3, this_3, i, state_2, checked, types, _a, _b, _c, type, type, log, gone;
            var e_11, _d;
            return __generator(this, function (_e) {
                switch (_e.label) {
                    case 0:
                        startedAt = Date.now();
                        this.resyncing = true;
                        this.ackedTick = 0;
                        this.setState('resyncing');
                        roots = collectRoots();
                        console.log("[hub] loading back ".concat(roots.length, " models to follow their changes again..."));
                        mode = FileSystem_1.FileSystem.resync_hashes;
                        check = mode !== 'off' ? new ResyncCheck_1.ResyncCheck(FileSystem_1.FileSystem.resync_hash_branch, mode, this.fs._hub_has('resync-chunks')) : null;
                        if (check && !this.fs._hub_has_resync_hashes())
                            console.log("[hub] resync ".concat(mode === 'on' ? 'hashes' : 'check', ": the hub has no resync hashes, loads in full only"));
                        this.check = check && this.fs._hub_has_resync_hashes() ? check : null;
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
                        types = {};
                        try {
                            for (_a = __values(FileSystem_1.FileSystem._type_callbacks), _b = _a.next(); !_b.done; _b = _a.next()) {
                                _c = __read(_b.value, 1), type = _c[0];
                                types[type] = true;
                            }
                        }
                        catch (e_11_1) { e_11 = { error: e_11_1 }; }
                        finally {
                            try {
                                if (_b && !_b.done && (_d = _a["return"])) _d.call(_a);
                            }
                            finally { if (e_11) throw e_11.error; }
                        }
                        for (type in types)
                            this.pendingLoads += "R 0 ".concat(type, " ");
                        if (this.pendingLoads.length > 0)
                            FileSystem_1.FileSystem._send_data_to_hub_debounced();
                        this.releaseHeld();
                        this.resyncing = false;
                        this.localChanges.clear();
                        this.lastResync = __assign({ at: Date.now(), durationMs: Date.now() - startedAt, reloaded: roots.length, missing: missing.length }, (checked ? { check: checked.result } : {}));
                        if (checked) {
                            log = checked.result.misses > 0 ? console.warn : console.log;
                            log("[hub] resync ".concat(checked.mode === 'on' ? 'hashes' : 'check', ": ").concat(checked.summary()));
                        }
                        if (this.state === 'resyncing')
                            this.setState('connected');
                        gone = missing.length
                            ? ", ".concat(missing.length, " no longer exist on the hub (").concat(missing.slice(0, 5).join(', ')).concat(missing.length > 5 ? ', ...' : '', ")")
                            : '';
                        console.log("[hub] back in sync, ".concat(seconds(Date.now() - this.lostAt), " after losing the hub: ").concat(roots.length, " models loaded back in ").concat(seconds(Date.now() - startedAt)).concat(gone));
                        this.lostAt = 0;
                        return [2 /*return*/];
                }
            });
        });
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
        this.loginDelay = 0;
        this.openingIdled = false;
        this.sessionsOpened++;
        // the hub may have been replaced (its version is read again from its answers)
        this.commandsRefused = false;
        var waiters = this.sessionWaiters;
        this.sessionWaiters = [];
        waiters.forEach(function (resolve) { return resolve(); });
        // what was queued while no session was open leaves with this one
        this.undefer(changedMeanwhile);
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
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
    /** the wait after a refusal of the credentials: login_retry_delay, doubled at each one up to login_retry_max_delay */
    HubConnection.prototype.loginDelayNext = function () {
        var first = Math.max(500, FileSystem_1.FileSystem.login_retry_delay);
        this.loginDelay = Math.min(Math.max(first, FileSystem_1.FileSystem.login_retry_max_delay), this.loginDelay ? this.loginDelay * 2 : first);
        return this.loginDelay;
    };
    /** grows the wait before the next attempt (at least atLeast ms), returns it */
    HubConnection.prototype.backOff = function (atLeast) {
        if (atLeast === void 0) { atLeast = 0; }
        this.retryDelay = Math.min(Math.max(500, FileSystem_1.FileSystem.reconnect_max_delay), this.retryDelay ? this.retryDelay * 2 : 500);
        // spread the attempts of the programs reconnecting to the same hub
        var delay = Math.max(atLeast, this.retryDelay) * (0.8 + Math.random() * 0.4);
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
    HubConnection.prototype.request = function (method, sessionOrQuery, body, timeout, contentType, requestNumber, idleAbort) {
        var _a, _b, _c;
        if (contentType === void 0) { contentType = 'text/plain'; }
        if (idleAbort === void 0) { idleAbort = 0; }
        return __awaiter(this, void 0, void 0, function () {
            var fs, controller, movedAt, idle, moved, idleTimer, poll, query, inUrl_1, format, asks, params, loadsInChannel_1, url_1, askHeaders_1, config_1, post, response, _d, _e, number, error_5, timeout_1;
            return __generator(this, function (_f) {
                switch (_f.label) {
                    case 0:
                        fs = this.fs;
                        controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
                        if (controller)
                            this.inFlight.add(controller);
                        movedAt = Date.now();
                        idle = false;
                        moved = idleAbort > 0 && controller ? function () { return void (movedAt = Date.now()); } : undefined;
                        idleTimer = moved
                            ? setInterval(function () {
                                if (Date.now() - movedAt < idleAbort)
                                    return;
                                idle = true;
                                controller.abort();
                            }, Math.min(1000, Math.max(50, idleAbort / 4)))
                            : undefined;
                        _f.label = 1;
                    case 1:
                        _f.trys.push([1, 9, 10, 11]);
                        poll = method === 'get' ? fs._session_transport(sessionOrQuery) : undefined;
                        query = poll ? poll.query : String(sessionOrQuery);
                        inUrl_1 = FileSystem_1.FileSystem._connector_in_url();
                        format = FileSystem_1.FileSystem.answer_format;
                        asks = format === 'binary' || format === 'json';
                        params = [];
                        if (inUrl_1 && method === 'post')
                            params.push("connector=".concat(encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR)));
                        if (inUrl_1 && asks)
                            params.push("answer=".concat(format));
                        loadsInChannel_1 = method === 'post' && fs._hub_loads_in_channel();
                        if (inUrl_1 && loadsInChannel_1)
                            params.push('loads=channel');
                        // the number of the request (request-ids), in the URL from another origin (no preflight)
                        if (inUrl_1 && requestNumber !== undefined)
                            params.push("request=".concat(requestNumber));
                        // the last long poll answer received (H01-4): in the URL, a header would need a CORS preflight
                        if (method === 'get' && this.nextPollAck !== undefined)
                            params.push("ack=".concat(this.nextPollAck));
                        url_1 = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, params.length ? "".concat(query).concat(query ? '&' : '?').concat(params.join('&')) : query);
                        askHeaders_1 = asks && !inUrl_1 ? { 'X-Spinal-Answer': format } : {};
                        config_1 = {
                            timeout: timeout,
                            signal: controller === null || controller === void 0 ? void 0 : controller.signal,
                            // the hub answers with javascript (before 4.4.0), or the format asked : read as bytes, never parsed by axios
                            responseType: asks ? 'arraybuffer' : 'text'
                        };
                        post = function (signal, progress) {
                            return fs._axiosInst.post(url_1, typeof body === 'string' ? body : exactBuffer(body), __assign(__assign(__assign(__assign({}, config_1), { signal: signal }), (progress ? __assign(__assign({}, (inUrl_1 ? {} : { onUploadProgress: progress })), { onDownloadProgress: progress }) : {})), { headers: __assign(__assign(__assign(__assign({ 'Content-Type': contentType, authorization: fs._accessToken }, (inUrl_1 ? {} : { 'X-Spinal-Connector': FileSystem_1.FileSystem.CONNECTOR })), (loadsInChannel_1 && !inUrl_1 ? { 'X-Spinal-Loads': 'channel' } : {})), (requestNumber !== undefined && !inUrl_1 ? { 'X-Spinal-Request': String(requestNumber) } : {})), askHeaders_1) }));
                        };
                        if (!(method === 'post')) return [3 /*break*/, 6];
                        if (!(requestNumber !== undefined && FileSystem_1.FileSystem.stuck_request_timeout > 0 && controller)) return [3 /*break*/, 3];
                        return [4 /*yield*/, this.postWithCopies(post, controller)];
                    case 2:
                        _e = _f.sent();
                        return [3 /*break*/, 5];
                    case 3: return [4 /*yield*/, post(controller === null || controller === void 0 ? void 0 : controller.signal, moved)];
                    case 4:
                        _e = _f.sent();
                        _f.label = 5;
                    case 5:
                        _d = _e;
                        return [3 /*break*/, 8];
                    case 6: return [4 /*yield*/, fs._axiosInst.get(url_1, __assign(__assign(__assign({}, config_1), { headers: __assign(__assign({}, poll.headers), askHeaders_1) }), (moved ? { onDownloadProgress: moved } : {})))];
                    case 7:
                        _d = _f.sent();
                        _f.label = 8;
                    case 8:
                        response = _d;
                        this.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
                        if (method === 'get') {
                            number = (_b = response.headers) === null || _b === void 0 ? void 0 : _b['x-spinal-poll'];
                            this.lastPollNumber = number == null ? undefined : String(number);
                        }
                        return [2 /*return*/, (0, HubAnswer_1.readAnswer)((_c = response.headers) === null || _c === void 0 ? void 0 : _c['content-type'], response.data)];
                    case 9:
                        error_5 = _f.sent();
                        if (!idle)
                            throw error_5;
                        timeout_1 = new Error("no byte for ".concat(seconds(idleAbort)));
                        timeout_1.code = 'ECONNABORTED';
                        timeout_1.idle = true;
                        throw timeout_1;
                    case 10:
                        if (idleTimer)
                            clearInterval(idleTimer);
                        if (controller)
                            this.inFlight["delete"](controller);
                        return [7 /*endfinally*/];
                    case 11: return [2 /*return*/];
                }
            });
        });
    };
    /**
     * A numbered POST (request-ids) that moves no byte for FileSystem.stuck_request_timeout is sent again with its
     * number on a new connection, the first one kept (bug hunt 2026-12-19, H01-5): on a connection that died without a
     * reset (NAT, Wi-Fi switch, a gateway restarted) it waited send_timeout (10 min) and every later change behind it.
     * The hub answers the copy with the answer of the first run (it ran), runs it (it never came), or says the first
     * still runs (503 request_running: waited again). The first answer that comes is taken, the other request aborted.
     */
    HubConnection.prototype.postWithCopies = function (post, first) {
        var _this = this;
        return new Promise(function (resolve, reject) {
            var stuckAfter = FileSystem_1.FileSystem.stuck_request_timeout;
            var done = false;
            var firstMovedAt = Date.now();
            var copy = null;
            var finish = function (end) {
                if (done)
                    return;
                done = true;
                clearInterval(timer);
                end();
            };
            var sendCopy = function () {
                var controller = new AbortController();
                var current = { controller: controller, movedAt: Date.now() };
                copy = current;
                _this.inFlight.add(controller);
                post(controller.signal, function () { return (current.movedAt = Date.now()); })
                    .then(function (response) {
                    return finish(function () {
                        first.abort();
                        resolve(response);
                    });
                }, function (error) {
                    if (copy === current)
                        copy = null;
                    if (done || controller.signal.aborted)
                        return;
                    if (isRequestRunning(error)) {
                        // the hub runs the first copy: it is alive, waited again
                        firstMovedAt = Date.now();
                        return;
                    }
                    var kind = classify(error);
                    // the hub answered for good (the session is gone, the request refused): the first gets the same
                    if (kind === 'rejected' || kind === 'malformed' || kind === 'hub_error') {
                        finish(function () {
                            first.abort();
                            reject(error);
                        });
                        return;
                    }
                    // refused, reset, a proxy's 502: the next copy after stuck_request_timeout again, not at the next tick
                    // (a copy of the whole batch every second while the hub is unreachable)
                    firstMovedAt = Date.now();
                })["finally"](function () { return _this.inFlight["delete"](controller); });
            };
            var timer = setInterval(function () {
                if (done)
                    return;
                if (_this.closed)
                    return finish(function () { return reject(new Error('connection closed')); });
                var now = Date.now();
                if (copy !== null) {
                    // a copy stuck too is dropped, another one goes later
                    if (now - copy.movedAt < stuckAfter)
                        return;
                    copy.controller.abort();
                    copy = null;
                    firstMovedAt = now;
                    return;
                }
                if (now - firstMovedAt >= stuckAfter)
                    sendCopy();
            }, Math.max(100, Math.min(1000, stuckAfter / 4)));
            post(first.signal, function () { return (firstMovedAt = Date.now()); }).then(function (response) {
                return finish(function () {
                    if (copy)
                        copy.controller.abort();
                    resolve(response);
                });
            }, function (error) {
                return finish(function () {
                    if (copy)
                        copy.controller.abort();
                    reject(error);
                });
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
    var e_12, _a;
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
            catch (e_12_1) { e_12 = { error: e_12_1 }; }
            finally {
                try {
                    if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
                }
                finally { if (e_12) throw e_12.error; }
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
    var e_13, _a;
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
    catch (e_13_1) { e_13 = { error: e_13_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_13) throw e_13.error; }
    }
}
/**
 * the items of the hub (theirs), without the ones this program removed since
 * base, with the ones it added, each after the item before it in its list
 */
function mergeItems(base, mine, theirs) {
    var e_14, _a, e_15, _b;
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
    catch (e_14_1) { e_14 = { error: e_14_1 }; }
    finally {
        try {
            if (mine_1_1 && !mine_1_1.done && (_a = mine_1["return"])) _a.call(mine_1);
        }
        finally { if (e_14) throw e_14.error; }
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
    catch (e_15_1) { e_15 = { error: e_15_1 }; }
    finally {
        try {
            if (kept_1_1 && !kept_1_1.done && (_b = kept_1["return"])) _b.call(kept_1);
        }
        finally { if (e_15) throw e_15.error; }
    }
    return result;
}
/** the attributes of the hub (theirs), with the ones this program added, replaced or removed since base */
function mergeAttributes(base, mine, theirs) {
    var e_16, _a;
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
    catch (e_16_1) { e_16 = { error: e_16_1 }; }
    finally {
        try {
            if (names_1_1 && !names_1_1.done && (_a = names_1["return"])) _a.call(names_1);
        }
        finally { if (e_16) throw e_16.error; }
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
    var e_17, _a;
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
    catch (e_17_1) { e_17 = { error: e_17_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_17) throw e_17.error; }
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
/**
 * the request opening a session carries nothing but the opening and loads (no change, no other command of the program):
 * run twice it only opens a second session (the first one expires), so it may be given up and sent again when its
 * connection died without a reset (the opening has no number: it waited send_timeout, 10 min, bug hunt 2026-12-19
 * round 5 lead 1)
 */
function opensOnly(written, queued) {
    return written.length === 0 && /^(?:U \S+ \S+ )?(?:S \d+ )?(?:L \d+ \S+ |l \d+ \d+ )*$/.test(queued);
}
/** the opening carries loads: run again, the hub loads them again (bug hunt 2026-12-19, round 14) */
function hasLoads(queued) {
    return /(?:^| )[Ll] \d+ /.test(queued);
}
/** the hub still runs the first copy of a numbered batch sent again (503 request_running) */
function isRequestRunning(error) {
    var _a, _b;
    var headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    var value = headers && (typeof headers.get === 'function' ? headers.get('x-spinal-error') : headers['x-spinal-error']);
    return ((_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.status) === 503 && value === 'request_running';
}
/** the wait in ms a busy hub or proxy asks for (503 Retry-After in seconds), 0 when none (at most 5 minutes) */
function retryAfter(error) {
    var _a;
    var headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    var value = headers && (typeof headers.get === 'function' ? headers.get('retry-after') : headers['retry-after']);
    var s = Number(value);
    return Number.isFinite(s) && s > 0 ? Math.min(s, 300) * 1000 : 0;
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
    var e_18, _a;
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
    catch (e_18_1) { e_18 = { error: e_18_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_18) throw e_18.error; }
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