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
exports.HubConnection = void 0;
exports.errorText = errorText;
exports.classify = classify;
exports.describe = describe;
const getUrlPath_1 = require("../Utils/getUrlPath");
const waitTimeout_1 = require("../Utils/waitTimeout");
const FileSystem_1 = require("./FileSystem");
const HubAnswer_1 = require("./HubAnswer");
const ChangeOrder_1 = require("./ChangeOrder");
const OwnChanges_1 = require("./OwnChanges");
const ResyncCheck_1 = require("./ResyncCheck");
/** a model changed locally that waits for a next request */
const waitsToBeSent = (model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id);
// values of FileSystem._session_num before the hub gave a session
const NO_SESSION = -2;
const OPENING_SESSION = -1;
/**
 * the models in memory are followed by no open connection since the last connection to the hub closed: the next
 * connection to it that opens a session loads them back (HubConnection.handOver)
 */
let modelsLeftBy;
/**
 * the hubs (their url) the program made a connection to. The table of the models in memory is one for the program, by
 * server id, whatever the hub: with several hubs, nothing is loaded back on its own (the ids of one hub sent to
 * another may name other models there), as before 2026-12-24
 */
const hubsUsed = new Set();
/**
 * the closed connections whose last request with changes has no answer yet (HubConnection.finish). Until it has, the
 * other connections to that hub send nothing
 */
const unfinished = new Set();
/** a closed connection waits that long for the answer of its last request, from a hub that does not number them (ms) */
const LAST_ANSWER_WAIT = 15000;
let severalHubsSaid = false;
// http errors in a row before the hub is asked whether it still knows the session
const MAX_HTTP_ERRORS = 3;
// http errors for this long while the hub cannot be asked (a proxy answers its own errors to every request): the
// session is considered lost (a proxy that would hide the hub's refusal)
const MAX_HTTP_ERRORS_MS = 5 * 60000;
// a long outage logs once every LOG_INTERVAL ms
const LOG_INTERVAL = 30000;
// the recent changes older than the replay window are forgotten at most every FORGET_INTERVAL ms
const FORGET_INTERVAL = 1000;
// the states of a model kept by Tracked.known
const MAX_KNOWN = 64;
// a batch the hub did not answer, sent again before anything else : it is the start of fs._data_to_send,
// what waits for the hub
/** a request carrying changed models : written in text (written), or in binary / JSON (writer) */
const carriesChanges = (u) => u.written > 0 || (u.writer !== undefined && u.writer.size() > 0);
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
class HubConnection {
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    constructor(fs, userid, password) {
        this.fs = fs;
        this.userid = userid;
        this.password = password;
        this.madeAt = Date.now();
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
        /** the request with changes on its way */
        this.sending = null;
        /** closed: its last request is being sent again (finish) */
        this.finishing = false;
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
        // the models changed locally, with the date of their last change (in no order, see onLocalChange)
        this.recentChanges = new Map();
        // forgetOldChanges: its last pass, and the date it forgot the changes before
        this.forgotAt = 0;
        this.forgotBefore = -Infinity;
        // the models changed locally while resyncing, with the tick of their change
        this.localChanges = new Map();
        this.tick = 0;
        // FileSystem.resync_hashes 'check', while resyncing: the models loaded back compared with what the hub had the same
        this.check = null;
        /** the order of the changes of the hub (4.4.0): pushes older than a local change not answered yet are kept aside */
        this.order = new ChangeOrder_1.ChangeOrder((model) => waitsToBeSent(model) && !this.waitsForHub(model));
        /** while resyncing: the changes up to this tick were taken by the hub (a request that left after them answered) */
        this.ackedTick = 0;
        /**
         * while resyncing: the tick the long poll on its way protects from, until its answer is applied (undefined: none).
         * The changes after it stay in localChanges even once answered: the hub may have written that answer before it took
         * them (the state of a load, the state the restarted hub had)
         */
        this.pollFrom = undefined;
        /** the long poll on its way, with the tick it protects from (see pollChannel), null when none is */
        this.pollOut = null;
        /**
         * the models in memory are loaded back through this connection once it can (see handOver): another connection to
         * the same hub, which followed some of them, closed
         */
        this.loadBackWanted = false;
        /**
         * this connection may have made the hub follow models for its session: it sent a command other than the opening of
         * a session (U, S) through FileSystem.send, changed or created models, or loaded models back. Only such a connection
         * hands the models in memory over when it closes (handOver)
         */
        this.followsModels = false;
        // the hub refused a binary or JSON request (a hub before 4.4.0 after a restart...) : text until a new session
        this.commandsRefused = false;
        // the states the recently changed models had, see Tracked
        this.tracked = new Map();
        // after a restart, the local state of the models changed shortly before it, until the hub sends its own :
        // see settle
        this.held = new Map();
        /** the models held at the last new session (settled since, or not yet): see leaveOutLists */
        this.compared = new WeakSet();
        this.settled = { replayed: 0, merged: 0, kept: 0 };
        // the loads of the resync : they end the next batch, after every change made
        // before it leaves, so that the state the hub answers with includes them
        this.pendingLoads = '';
        // while the hub does not answer, the changed models stay in
        // FileSystem._objects_to_send (only their last state will be sent) and what
        // the program asks waits here, to be sent after them
        this.deferring = false;
        this.deferred = '';
        /**
         * the loads of the program a hub answered, whose data did not come: it comes by the long poll of the session
         * (load_channel), and not at all when that session is lost. Asked again in the next one (askAgain)
         */
        this.asked = new Map();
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
        const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port);
        this.hubUrl = url.slice(0, url.length - FileSystem_1.FileSystem.url_com.length);
        hubsUsed.add(this.hubUrl);
        if (isOpenSession(fs._session_num)) {
            this.state = 'connected';
            this.sessionsOpened = 1;
            // once the FileSystem holds this connection (it is built in its constructor)
            if (this.modelsLeft() || this.waitsForClosed())
                queueMicrotask(() => {
                    if (this.closed || this.resyncing || this.reopening || this.takeClosed())
                        return;
                    if (this.modelsLeft())
                        void this.resync(this.generation, 'left');
                });
        }
    }
    getStatus() {
        return {
            state: this.state,
            since: this.since,
            hub: this.hubUrl,
            disconnections: this.disconnections,
            sessionsOpened: this.sessionsOpened,
            lastError: this.lastError,
            lastResync: this.lastResync,
        };
    }
    /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
    writesCommands() {
        return !this.commandsRefused && this.fs._hub_reads_commands() && isOpenSession(this.fs._session_num);
    }
    /** true while the hub does not answer : see defer */
    isDeferring() {
        return this.deferring;
    }
    /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
    hasUnsavedChanges() {
        if (this.closed)
            return false;
        if (this.waitsForClosed())
            return true;
        if (this.changesInFlight > 0 || (this.unanswered !== null && carriesChanges(this.unanswered)))
            return true;
        // (that never left, and wait for the state of the hub after a restart: no longer in FileSystem._objects_to_send)
        for (const held of this.held.values())
            if (held.unsaved === true)
                return true;
        return false;
    }
    /** the models loaded back after a new session are answered with their state on the hub */
    isResyncing() {
        return this.resyncing;
    }
    /**
     * the changed models can be written for the next request : it can leave now and nothing waits for an
     * answer before them (FileSystem._send_data_to_hub_func)
     */
    acceptsChanges() {
        return (!this.closed &&
            !this.deferring &&
            this.unanswered === null &&
            isOpenSession(this.fs._session_num) &&
            Date.now() >= this.retryAt);
    }
    /**
     * Keeps a command issued while the hub does not answer. It is sent after the
     * last state of the models changed meanwhile, so that a load answered by the
     * hub has the local changes made before it.
     */
    defer(data) {
        this.deferred += data;
    }
    /** close() was called */
    isClosed() {
        return this.closed;
    }
    /** resolves once a session is open (never for a closed connection) : the uploads and downloads of files wait for it */
    whenSessionOpen() {
        return this.sessionOpen();
    }
    /**
     * the hub refused a request of another kind (a file sent or read) with this session : it lost it, typically after a
     * restart. A new session is opened, as for the long poll.
     */
    rejectedByHub(session, error) {
        this.onSessionRejected(session, error);
    }
    /** the version of the hub, from the PowerBy header of an answer ("SpinalHub v4.3.0") */
    noteHubVersion(powerBy) {
        if (typeof powerBy !== 'string')
            return;
        const match = /(\d+)\.(\d+)\.(\d+)/.exec(powerBy);
        if (match) {
            this.fs._hub_version = [Number(match[1]), Number(match[2]), Number(match[3])];
            const features = /\(([^)]*)\)/.exec(powerBy.slice(match.index));
            this.fs._hub_features = features ? features[1].split(/[\s,]+/).filter(Boolean) : [];
        }
    }
    /** the answer to a load if different (H): the branches the hub has the same */
    resyncSame(cb, ids) {
        if (this.check)
            this.check.same(cb, ids);
    }
    /** the answer to a load if different (H): the chunks [list, start, count] the hub has the same (SpinalHub 4.5.0) */
    resyncSameChunks(cb, chunks) {
        if (this.check)
            this.check.sameChunks(cb, chunks);
    }
    /** a value pushed by the hub (another client changed it) */
    notePushed(id) {
        if (this.check)
            this.check.pushedValue(id);
    }
    /** no request leaves anymore and the long poll never resolves */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        if (this.retryTimer)
            clearTimeout(this.retryTimer);
        if (this.probeTimer)
            clearTimeout(this.probeTimer);
        // its last request with changes goes on when another connection to this hub is there to go on after it (leave)
        const last = this.sending;
        const goesOn = last !== null && this.sameHubConnections().length > 0;
        this.inFlight.forEach((controller) => {
            if (!goesOn || controller !== last.controller)
                controller.abort();
        });
        if (goesOn && last.request === undefined)
            void pause(LAST_ANSWER_WAIT).then(() => { var _a; return (_a = last.controller) === null || _a === void 0 ? void 0 : _a.abort(); });
        this.setState('closed');
        if (last !== null)
            this.unanswered = last;
        this.leave();
    }
    /**
     * This connection is closed. What it sent and the hub did not answer is not lost (review of 2026-12-27, F1: since one
     * connection writes for all those of a program to a hub, no other one had sent it):
     * - its last request goes on, or is sent again as it was, with its number: the hub answers with the answer of the
     *   first run if it ran it, else runs it now (finish). The other connections to this hub wait for that answer
     * - when it cannot be told so (its session is gone, a hub that does not number the requests), the changes of that
     *   request go through another connection, compared with the state of the hub (giveBack)
     * - the changes that wait for the state of the hub wait for it through another connection (takeOver)
     * With no other connection to this hub, nothing leaves and nothing is waited for: the next one made to it, if there
     * is one, does this (takeClosed).
     */
    leave() {
        if (this.unanswered !== null && carriesChanges(this.unanswered)) {
            unfinished.add(this);
            if (this.sending === null)
                void this.finish();
        }
        else
            this.unanswered = null;
        const others = this.sameHubConnections();
        // (nothing is kept for a hub the program left before)
        if (others.length === 0) {
            unfinished.forEach((other) => {
                if (other === this)
                    return;
                if (!other.sameHub(this))
                    return void (other.sameHubConnections().length === 0 && unfinished.delete(other));
                other.inFlight.forEach((controller) => controller.abort());
            });
        }
        if (!unfinished.has(this))
            this.passOn();
        else if (others.length === 0)
            HubConnection.handOver(this);
    }
    /** what this closed connection knew goes to another one, which follows the models in memory from now on */
    passOn() {
        const other = this.sameHubConnections()[0];
        if (other !== undefined)
            other.takeOver(this);
        HubConnection.handOver(this);
        // (alone, nothing is to leave)
        if (other !== undefined)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /** the last changes of a closed connection to this hub are not answered yet */
    waitsForClosed() {
        if (unfinished.size === 0)
            return false;
        for (const other of unfinished)
            if (other !== this && other.sameHub(this))
                return true;
        return false;
    }
    /**
     * a session is open: what closed connections to this hub left goes on. true: a last request is on its way, the models
     * in memory are loaded back after it (the ones it makes have no id yet)
     */
    takeClosed() {
        if (modelsLeftBy !== undefined && modelsLeftBy.sameHub(this) && !unfinished.has(modelsLeftBy))
            this.takeOver(modelsLeftBy);
        if (!this.waitsForClosed())
            return false;
        unfinished.forEach((other) => {
            if (other !== this && other.sameHub(this))
                void other.finish();
        });
        return this.waitsForClosed();
    }
    /** closed: its last request is sent again as it was until the hub answers it, while another connection is open */
    async finish() {
        const attempt = this.unanswered;
        if (this.finishing || attempt === null)
            return;
        this.finishing = true;
        try {
            for (let wait = 0;; wait = Math.min(Math.max(500, FileSystem_1.FileSystem.reconnect_max_delay), wait ? wait * 2 : 250)) {
                if (wait > 0)
                    await pause(wait);
                const other = this.sameHubConnections()[0];
                if (this.unanswered !== attempt || other === undefined)
                    return;
                // (the hub restarted, or another one took over: reopenSession tells what becomes of it)
                if (other.reopening)
                    continue;
                if (attempt.request === undefined || attempt.body === undefined)
                    return this.giveBack(other);
                try {
                    attempt.timeout = Math.max(attempt.timeout, FileSystem_1.FileSystem.send_timeout);
                    this.sending = attempt;
                    const answer = await this.request('post', '', attempt.body, attempt.timeout, attempt.contentType, attempt.request.number, 0, attempt)
                        .finally(() => (this.sending = null));
                    if (this.unanswered === attempt)
                        this.finished(attempt, answer);
                    return;
                }
                catch (error) {
                    if (this.unanswered !== attempt)
                        return;
                    const kind = classify(error);
                    if (kind === 'unreachable' || kind === 'http' || kind === 'too_large' || isRequestRunning(error))
                        continue;
                    const heir = this.sameHubConnections()[0];
                    if (heir === undefined)
                        return;
                    if (kind === 'rejected') {
                        // its session is gone: with the ones of the others when the hub restarted, which they are to know first
                        const session = heir.fs._session_num;
                        if (heir.reopening || !isOpenSession(session))
                            continue;
                        const known = await heir.sessionKnown(session);
                        if (known === false)
                            heir.onSessionRejected(session, error);
                        if (known !== true || heir.closed || heir.reopening)
                            continue;
                        if (this.unanswered !== attempt)
                            return;
                    }
                    return this.giveBack(heir);
                }
            }
        }
        finally {
            this.finishing = false;
        }
    }
    /** closed: the hub answered its last request */
    finished(attempt, answer) {
        this.unanswered = null;
        unfinished.delete(this);
        this.answeredAt = Date.now();
        this.applyResponse(answer, attempt.protectFrom);
        for (const other of this.sameHubConnections())
            other.answeredHere(attempt.taken);
        this.passOn();
    }
    /**
     * closed: what its last request changed goes through another connection. The hub may have run it: the state it has
     * tells it, for all but a model the request made (made again: the hub keeps the first one, that nothing holds, unless
     * it did put it in what holds it). restarted: that connection compares all it did lately with the hub (reopenSession)
     */
    giveBack(other, restarted = false) {
        const attempt = this.unanswered;
        this.unanswered = null;
        unfinished.delete(this);
        this.inFlight.forEach((controller) => controller.abort());
        if (attempt !== null) {
            for (const model of attempt.registered) {
                forget(model);
                // (written whole with its creation)
                FileSystem_1.FileSystem._objects_to_send.delete(model.model_id);
                if (kindOf(model) === 'items')
                    model._merge_ops = null;
                for (const hub of [this, other]) {
                    hub.tracked.delete(model);
                    hub.held.delete(model);
                    hub.recentChanges.delete(model);
                }
            }
            for (const hub of this.sameHubConnections())
                hub.order.notAnswered(attempt.taken);
            other.fs._data_to_send += attempt.batch.slice(attempt.writer !== undefined ? 0 : attempt.written);
        }
        other.takeOver(this);
        if (attempt !== null)
            other.takeChanges(attempt, restarted);
        this.passOn();
    }
    /** the changes of a request of a closed connection, to be compared with the state of the hub, or written again */
    takeChanges(attempt, restarted) {
        var _a;
        const compares = FileSystem_1.FileSystem.replay_window > 0 && this.oneHub();
        const only = new Set();
        for (const model of attempt.taken) {
            if (!isOnHub(model))
                continue;
            const tracked = compares ? this.tracked.get(model) : undefined;
            if (tracked === undefined) {
                writeWhole(model);
                continue;
            }
            (_a = tracked.own) === null || _a === void 0 ? void 0 : _a.lost(attempt.number);
            this.recentChanges.set(model, Date.now());
            only.add(model);
        }
        if (only.size > 0 && !restarted)
            this.holdRecentChanges(only, attempt.number - 1);
    }
    /** what a closed connection knew of the models in memory: their states before the last changes, what waits for the hub */
    takeOver(left) {
        left.tracked.forEach((theirs, model) => {
            let mine = this.tracked.get(model);
            if (mine === undefined)
                this.tracked.set(model, (mine = theirs));
            // (begun before this connection was made, which saw the last changes only)
            else if (theirs.at < this.madeAt)
                startEarlier(mine, theirs);
            else
                return;
            // (changed while no connection was open)
            if (Array.isArray(model._merge_ops)) {
                if (mine.own === undefined)
                    mine.own = new OwnChanges_1.OwnChanges();
                for (const { op, item } of model._merge_ops)
                    mine.own.note(item, op === 'X');
            }
        });
        left.recentChanges.forEach((at, model) => {
            if (!((this.recentChanges.get(model) || 0) >= at))
                this.recentChanges.set(model, at);
        });
        const compares = this.oneHub();
        left.held.forEach((held, model) => {
            left.changedSinceClosed(model, held);
            if (this.held.has(model) || !isOnHub(model))
                return;
            if (!compares)
                return writeWhole(model);
            if (FileSystem_1.FileSystem._objects_to_send.has(model.model_id)) {
                // changed while no connection was open: a value set is the last word, the rest is compared with that change
                const added = model._added;
                if (kindOf(model) === 'value' && !held.waits && typeof added !== 'number')
                    return;
                held.state = snapshot(model);
                held.added += added || 0;
                held.changed = false;
                held.unsaved = true;
                if (held.waits)
                    this.dropWaiting(model);
            }
            this.held.set(model, held);
            this.compared.add(model);
        });
        left.tracked.clear();
        left.recentChanges.clear();
        left.held.clear();
    }
    /** the models in memory are all of this hub: they can be loaded back through this connection */
    oneHub() {
        return hubsUsed.size === 1;
    }
    /**
     * A connection closes (close(), or it gave up). The models it loaded stay in memory: FileSystem._models is one table
     * for the whole program, a load by pointer or by id (load_ptr, File.load, spinalCore.load) of a model in it gives it
     * without asking the hub. The hub sends their changes to no session anymore: they would stay as they were when it
     * closed (/etc/Status frozen after a second connect, 2026-12-24). Another open connection to the same hub loads them
     * back now; with none, the next connection to this hub that opens a session does, as after a restart of the hub. A
     * connection to another hub does not: its server ids are not those of the models in memory.
     */
    static handOver(closing) {
        // a connection that asked nothing (a session opened and closed, a check of the credentials) followed nothing,
        // unless the models were handed to it
        if (!closing.followsModels && !closing.loadBackWanted)
            return;
        for (const other of FileSystem_1.FileSystem._open_hubs()) {
            if (other === closing || other.closed || !other.sameHub(closing))
                continue;
            other.followModelsLeft();
            return;
        }
        modelsLeftBy = closing;
    }
    /**
     * a command queued by FileSystem.send for this connection: any but the opening of a session (U, S) counts as one that
     * may make the hub follow models for it (when in doubt, counted: a load by path L, by id l, by type R, a list asked
     * whole Z, a right r, a search F, a share, the commands of the time series and of the graph nodes...)
     */
    noteSent(data) {
        if (!this.followsModels && !/^\s*[US] /.test(data))
            this.followsModels = true;
    }
    /** the models in memory are to be loaded back through this connection (handOver) */
    modelsLeft() {
        if (!(this.loadBackWanted || (modelsLeftBy !== undefined && modelsLeftBy.sameHub(this))) || FileSystem_1.FileSystem._models.count() === 0)
            return false;
        if (this.oneHub())
            return true;
        if (!severalHubsSaid) {
            severalHubsSaid = true;
            console.warn(`[hub] a connection to ${this.hubUrl} closed: the models it loaded are kept in memory, the hub does not send their changes anymore. Not loaded back on their own: this program used several hubs (${[...hubsUsed].join(', ')}), whose models share one table by server id. Load them again through an open connection.`);
        }
        return false;
    }
    /** another connection to this hub closed (handOver): its models are loaded back through this one */
    followModelsLeft() {
        this.loadBackWanted = true;
        if (!this.modelsLeft())
            return;
        // a session being opened loads them back once open; a resync on its way does it again once done (it may have
        // collected the models in memory before the other connection loaded its last ones)
        if (this.resyncing || this.reopening || !isOpenSession(this.fs._session_num))
            return;
        void this.resync(this.generation, 'left');
    }
    /**
     * Sends the queued commands and the changes written for this request, and keeps them when the hub does
     * not take them.
     * @param {IFsData} [changes] the changed models, written by FileSystem._send_data_to_hub_func when
     * acceptsChanges() allowed it
     * @return {*}  {Promise<void>}
     * @memberof HubConnection
     */
    async sendQueuedData(changes) {
        const fs = this.fs;
        if (this.closed)
            return;
        let writer = changes ? changes.w : undefined;
        let written = changes && !writer ? changes.cre + changes.mod : '';
        const wrote = writer ? writer.size() > 0 : written.length > 0;
        // the hub follows the models this session creates or changes
        if (wrote) {
            this.followsModels = true;
            if (changes.batch === undefined)
                changes.batch = ++HubConnection.batches;
        }
        if (!this.unanswered && !wrote && fs._data_to_send.length === 0 && this.pendingLoads.length === 0) {
            return;
        }
        // a session is being opened, the data leaves with it
        if (fs._session_num === OPENING_SESSION)
            return;
        // the last changes of a connection that closed go first (finish): a load would be answered without them
        if (isOpenSession(fs._session_num) && this.waitsForClosed())
            return;
        // the hub did not answer the last attempt, the data waits for the next one
        if (Date.now() < this.retryAt)
            return this.scheduleRetry();
        // while resyncing, the hub answers the loads with the state of the models
        // at the end of the batch : the changes made before it leaves are in it,
        // the ones made after are protected when the answer is applied
        let protectFrom = this.resyncing ? this.tick : undefined;
        // changes still waiting when a batch leaves while resyncing (the batch the hub did not answer before it restarted
        // goes first, and no change is written with it): they are not in it either. Without this, the loads of the
        // batch put the state of the hub over them, and the next batch sent that state as theirs: a change made while
        // the hub was away was lost, when a batch was on its way as the hub stopped
        if (protectFrom !== undefined && FileSystem_1.FileSystem._objects_to_send.size > 0) {
            for (const model of FileSystem_1.FileSystem._objects_to_send.values())
                this.localChanges.set(model, ++this.tick);
        }
        FileSystem_1.FileSystem._sending_data = true;
        const session = fs._session_num;
        // the first batch starts with the "U user password S n" opening the session
        const opening = session === NO_SESSION;
        // a batch the hub did not answer is the start of _data_to_send, alone if a proxy refused it as too large
        // (no change is written meanwhile, acceptsChanges) ; the changes go before the commands queued with send(),
        // a load sees the changes made before it
        const resent = this.unanswered;
        this.unanswered = null;
        // a numbered batch goes again alone, with its loads and its number: a hub that ran it answers with the answer of
        // the first run and runs nothing (the changes made since by other programs stay, its loads get their models)
        const numberedAgain = !opening && resent !== null && resent.request !== undefined && resent.request.session === session;
        const alone = resent !== null && (resent.tooLarge || numberedAgain);
        const request = numberedAgain
            ? resent.request
            : !opening && this.fs._hub_has('request-ids')
                ? { session, number: this.nextRequestNumber(session) }
                : undefined;
        if (numberedAgain)
            protectFrom = resent.protectFrom;
        let queued = alone ? resent.batch : fs._data_to_send;
        // (after a connection that closed before its last changes were answered: they go before the loads, sessionOpened)
        if (opening && !alone && this.waitsForClosed()) {
            const open = /^(?:U \S+ \S+ )?S \d+ /.exec(queued);
            if (open !== null)
                queued = open[0];
        }
        fs._data_to_send = fs._data_to_send.slice(queued.length);
        // a session is opened in text (the version of the hub is not known yet)
        if (writer && opening) {
            written = writer.toText();
            writer = undefined;
        }
        let loads = opening || alone ? '' : this.pendingLoads;
        if (!opening && !alone)
            this.pendingLoads = '';
        if (numberedAgain && resent.loads) {
            // given back to pendingLoads when the first copy failed
            loads = resent.loads;
            if (this.pendingLoads.startsWith(loads))
                this.pendingLoads = this.pendingLoads.slice(loads.length);
        }
        let body = writer ? writer.body(String(session), queued + loads) : undefined;
        if (writer && body === undefined) {
            // a command of the program that is not well formed : the request goes in text
            written = writer.toText();
            writer = undefined;
        }
        const batch = written + queued;
        if (body === undefined)
            body = opening ? `${batch}E ` : `s ${session} ${batch}${loads}E `;
        const contentType = !writer
            ? 'text/plain'
            : writer.format === 'binary'
                ? 'application/x-spinal-commands'
                : 'application/json';
        if (opening)
            fs._session_num = OPENING_SESSION;
        if (FileSystem_1.FileSystem._disp)
            console.log('sent ->', typeof body === 'string' ? body : `${body.length} bytes of binary commands`);
        const attempt = {
            batch,
            written: resent ? resent.written : written.length,
            writer,
            asWritten: resent ? resent.asWritten : undefined,
            registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
            taken: (resent ? resent.taken : []).concat(changes && changes.taken ? changes.taken : []),
            timeout: resent ? resent.timeout : FileSystem_1.FileSystem.send_timeout > 0 ? Math.max(FileSystem_1.FileSystem.send_timeout, this.sendTimeout) : 0,
            tooLarge: resent !== null && resent.tooLarge,
            request,
            loads,
            protectFrom,
            number: wrote ? changes.batch : resent !== null ? resent.number : 0,
            body,
            contentType,
        };
        // the pushes of these models wait for this answer (4.4.0)
        // (and in the pushes the hub sends to the other connections to it: they set the same models)
        const others = this.sameHubConnections();
        if (attempt.taken.length > 0 || !others.some((other) => other.changesInFlight > 0))
            this.order.sending(attempt.taken);
        if (attempt.taken.length > 0)
            for (const other of others)
                other.order.alsoSending(attempt.taken);
        const carries = carriesChanges(attempt);
        if (carries) {
            this.changesInFlight++;
            this.sending = attempt;
        }
        let responseText;
        try {
            responseText = await this.request('post', '', body, attempt.timeout, contentType, request && request.number, opening && FileSystem_1.FileSystem.stuck_request_timeout > 0 && opensOnly(written, queued) &&
                !(this.openingIdled && hasLoads(queued))
                ? FileSystem_1.FileSystem.stuck_request_timeout
                : 0, attempt);
        }
        catch (error) {
            if (opening && (error === null || error === void 0 ? void 0 : error.idle))
                this.openingIdled = true;
            if (carries) {
                this.changesInFlight--;
                this.sending = null;
                // closed meanwhile: see leave
                if (this.closed)
                    return void (this.unanswered === attempt && this.finish());
            }
            this.pendingLoads = loads + this.pendingLoads;
            if (opening)
                fs._session_num = NO_SESSION;
            this.onSendFailed(error, opening, session, attempt);
            return;
        }
        if (carries) {
            this.changesInFlight--;
            this.sending = null;
            if (this.closed)
                return this.unanswered === attempt ? this.finished(attempt, responseText) : undefined;
        }
        this.onHubAnswered();
        if (this.fs._hub_loads_in_channel())
            loadsOf(queued).forEach((command, cb) => this.asked.set(cb, command));
        this.applyResponse(responseText, protectFrom);
        this.forgetAsked();
        this.answeredHere(attempt.taken);
        if (attempt.taken.length > 0)
            for (const other of others)
                if (!other.closed)
                    other.answeredHere(attempt.taken);
        if (!opening)
            return;
        if (!isOpenSession(fs._session_num)) {
            fs._session_num = NO_SESSION;
            fs._data_to_send = batch + fs._data_to_send;
            this.noteFailure(new Error('no session in the answer'), 'cannot open a session with the hub');
            this.backOff();
            return;
        }
        if (this.lastError) {
            console.log(`[hub] connected to ${this.hubUrl}, ${seconds(Date.now() - this.since)} after the first attempt`);
        }
        this.sessionOpened();
        // models in memory a closed connection to this hub had loaded: followed again (handOver)
        if (!this.takeClosed() && this.modelsLeft())
            void this.resync(this.generation, 'left');
        else
            this.setState('connected');
    }
    /** the request that carried these models is answered: the values of the pushes kept aside for them are applied, or dropped */
    answeredHere(taken) {
        this.order.requestAnswered(taken, (model, calls) => FileSystem_1.FileSystem._apply_from_hub(() => calls.forEach(([method, args]) => model[method](...args))));
    }
    /** both talk to the same hub */
    sameHub(other) {
        return other.hubUrl === this.hubUrl;
    }
    /** the other open connections of the program to this hub */
    sameHubConnections() {
        return FileSystem_1.FileSystem._open_hubs().filter((other) => { var _a; return other !== this && !other.closed && ((_a = other.sameHub) === null || _a === void 0 ? void 0 : _a.call(other, this)); });
    }
    /** a change of the program the hub answered, with its number: the other connections to this hub are sent it back */
    tellAnswered(id, order, model) {
        for (const other of this.sameHubConnections())
            other.order.changeAnswered(id, order, model);
    }
    /** changes it sent wait to be sent again */
    carriesUnanswered() {
        return this.unanswered !== null && carriesChanges(this.unanswered);
    }
    /** changes another connection to this hub sent wait to be sent again: the next ones go after them (_changes_takers) */
    waitsForOther() {
        return this.waitsForClosed() || this.sameHubConnections().some((other) => other.carriesUnanswered() && other.state !== 'refused');
    }
    /**
     * Resolves with the next push of the hub, retrying for as long as needed.
     * @return {*}  {Promise<string>}
     * @memberof HubConnection
     */
    async pollChannel() {
        let httpErrors = 0;
        let httpErrorsSince = 0;
        while (true) {
            await this.sessionOpen();
            const session = this.fs._session_num;
            // while resyncing, a push may bring loaded models: the hub writes it after this poll left, so with the changes of
            // every request answered before; a local change made since may be newer than what it brings, kept
            const poll = { from: this.resyncing ? this.ackedTick : undefined };
            this.pollFrom = poll.from;
            this.pollOut = poll;
            try {
                // the first long poll of a session confirms 0 (nothing received yet) to a hub that numbers its answers
                this.nextPollAck =
                    this.pollAck && this.pollAck.session === session ? this.pollAck.number : this.hubNumbersPolls ? '0' : undefined;
                this.lastPollNumber = undefined;
                const data = await this.request('get', session, undefined, FileSystem_1.FileSystem.poll_timeout, undefined, undefined, this.hubNumbersPolls && FileSystem_1.FileSystem.poll_idle_timeout > 0 ? FileSystem_1.FileSystem.poll_idle_timeout : 0);
                const number = this.lastPollNumber;
                if (number !== undefined && /^\d+$/.test(number)) {
                    this.hubNumbersPolls = true;
                    this.pollAck = { session, number };
                }
                if (this.pollOut === poll)
                    this.pollOut = null;
                this.onHubAnswered();
                // (poll.from: set by a resync started on this session while it was on its way)
                return { data, afterEval: () => this.protectLocal(poll.from) };
            }
            catch (error) {
                if (this.pollOut === poll)
                    this.pollOut = null;
                // the session was replaced while waiting, poll with the new one
                if (session !== this.fs._session_num)
                    continue;
                const kind = classify(error);
                if (kind === 'rejected') {
                    httpErrors = 0;
                    this.onSessionRejected(session, error);
                    continue;
                }
                if (kind !== 'unreachable') {
                    httpErrorsSince = httpErrorsSince || Date.now();
                    if (++httpErrors >= MAX_HTTP_ERRORS) {
                        httpErrors = 0;
                        // a proxy in front of the hub answers its own 502 / 503 / 504 while the hub is slow, restarts, or for the
                        // time it marks it down: the session is often still there. A new one loaded back every model, for nothing
                        const known = await this.sessionKnown(session);
                        if (session !== this.fs._session_num)
                            continue;
                        if (known === false || (known === undefined && Date.now() - httpErrorsSince > MAX_HTTP_ERRORS_MS)) {
                            httpErrorsSince = 0;
                            this.onSessionRejected(session, error);
                            continue;
                        }
                        if (known) {
                            // the hub answered (sessionKnown): the long poll goes on
                            httpErrorsSince = 0;
                            await (0, waitTimeout_1.waitTimeout)(this.backOff());
                            continue;
                        }
                    }
                }
                else
                    httpErrorsSince = 0;
                this.onUnreachable(error);
                await (0, waitTimeout_1.waitTimeout)(this.backOff());
                this.probeIfWaiting();
            }
        }
    }
    /**
     * the number of the next request of the session (request-ids). Counted from a random start for each session: two
     * programs on one session (connectWithSessionId with the session of another program, a page reloaded keeping its
     * session) both counted from 1, and the hub answered the request n of the second with the kept answer of the request
     * n of the first, running nothing (bug hunt 2026-12-19, round 5)
     */
    nextRequestNumber(session) {
        if (this.requestSession !== session) {
            this.requestSession = session;
            // below 2^52: a JavaScript number counts on, the hub reads up to 18 digits
            this.requestNumber = Math.floor(Math.random() * 2 ** 44) * 16;
        }
        return ++this.requestNumber;
    }
    /**
     * While the hub does not answer, the changes wait (deferring) for its next answer, the long poll's most of the time.
     * The hub holds a long poll up to 30 s: behind a NAT, firewall or load balancer that resets a connection idle for
     * less than that, every long poll was reset, the hub never answered one, and the changes of the program never left
     * (bug hunt 2026-12-19, H04-1); after a mere blip they waited for the next change pushed. When changes wait, an empty
     * request asks the hub whether it answers: then they leave at once.
     */
    probeIfWaiting() {
        if (this.probing || this.closed || !this.deferring)
            return;
        const fs = this.fs;
        const session = fs._session_num;
        if (!isOpenSession(session))
            return;
        if (FileSystem_1.FileSystem._objects_to_send.size === 0 && this.deferred.length === 0)
            return;
        if (Date.now() < this.retryAt) {
            // after the wait of the last failure
            if (!this.probeTimer) {
                this.probeTimer = setTimeout(() => {
                    this.probeTimer = null;
                    this.probeIfWaiting();
                }, this.retryAt - Date.now());
            }
            return;
        }
        this.probing = true;
        this.request('post', '', `s ${session} E `, Math.min(FileSystem_1.FileSystem.poll_timeout, 15000))
            .then(() => {
            if (session === fs._session_num)
                this.onHubAnswered();
        })
            .catch((error) => {
            if (session !== fs._session_num || this.closed)
                return;
            if (classify(error) === 'rejected')
                this.onSessionRejected(session, error);
            // no answer: the next question waits, longer at each one (round-14 review: a question per local change while
            // the long polls went on and the POSTs failed, ~300 in 4 s with a change every 5 ms)
            else
                this.backOff();
        })
            .finally(() => {
            this.probing = false;
        });
    }
    /** asks the hub with an empty request: true when it knows the session, false when it refuses it, undefined when it does not say */
    async sessionKnown(session) {
        try {
            await this.request('post', '', `s ${session} E `, FileSystem_1.FileSystem.poll_timeout);
            this.onHubAnswered();
            return true;
        }
        catch (error) {
            return classify(error) === 'rejected' ? false : undefined;
        }
    }
    /** called by FileSystem.signal_change for every local change */
    onLocalChange(model) {
        if (this.deferring)
            this.probeIfWaiting();
        if (FileSystem_1.FileSystem.replay_window > 0) {
            // the date in place. The model was moved to the end at each change (delete then set) and the old ones dropped
            // from the start: a Map keeps the place of a deleted entry until it is rebuilt, so a program changing the same
            // models again within the window walked the deleted entries of the earlier changes at each change (100,000
            // values written again: 85 µs per set(), 8.5 s for the cycle)
            const now = Date.now();
            this.recentChanges.set(model, now);
            this.forgetOldChanges(now);
        }
        if (this.resyncing)
            this.localChanges.set(model, ++this.tick);
        if (this.held.size > 0)
            this.changedWhileHeld(model);
        if (this.check)
            this.check.localChange(model);
    }
    changedWhileHeld(model) {
        const held = this.held.get(model);
        if (held === undefined || !held.waits)
            return;
        held.changed = true;
        if (held.state.kind !== 'value')
            return;
        if (typeof model._added === 'number') {
            held.added += model._added;
            model._added = undefined;
        }
        else {
            // set: the last word, sent as it is
            held.waits = held.unsaved = false;
        }
    }
    /** closed: no change is told to this connection anymore, the ones of a model that waits are looked for when it matters */
    changedSinceClosed(model, held) {
        if (!held.waits || !FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
            return;
        // (all it has is what was added before it closed: held.added)
        if (kindOf(model) === 'value' && model._added === undefined && held.added !== 0)
            return;
        this.changedWhileHeld(model);
    }
    /**
     * called by a list before it changes, for a change made here: what is put in it and taken out of it
     */
    noteOwn(list, change) {
        if (puttingBack)
            return;
        const tracked = this.tracked.get(list);
        if (tracked === undefined)
            return;
        if (tracked.own === undefined)
            tracked.own = new OwnChanges_1.OwnChanges();
        const own = tracked.own;
        if (change.op === 'S') {
            for (let i = change.index; i < change.index + change.removed; i++) {
                const item = list[i];
                if (item)
                    own.note(item, true);
            }
            for (const item of change.items)
                own.note(item, false);
        }
        else
            own.note(change.item, change.op === 'X');
    }
    /** a changed model that does not leave yet: it waits for the state of the hub (FileSystem._get_chan_data) */
    waitsForHub(model) {
        if (this.held.size === 0)
            return false;
        const held = this.held.get(model);
        return held !== undefined && held.waits;
    }
    /** before an answer of the hub is applied: the state here of the models that wait for it */
    takeHeld() {
        this.held.forEach((held, model) => {
            if (!held.changed)
                return;
            held.changed = false;
            if (held.waits)
                held.state = snapshot(model);
        });
    }
    /**
     * the changes older than the replay window are forgotten, in one pass over the recent ones, at most every
     * FORGET_INTERVAL and only once the hub answered since the last pass (nothing got older than the window otherwise)
     */
    forgetOldChanges(now) {
        // counted from the last answer of the hub : while it does not answer, the
        // changes made just before it stopped are kept for the replay
        const keepFrom = this.answeredAt - FileSystem_1.FileSystem.replay_window;
        if (keepFrom <= this.forgotBefore || now - this.forgotAt < FORGET_INTERVAL)
            return;
        this.forgotAt = now;
        this.forgotBefore = keepFrom;
        for (const [model, at] of this.recentChanges) {
            if (at < keepFrom)
                this.recentChanges.delete(model);
        }
        for (const [model, tracked] of this.tracked) {
            if (tracked.at >= keepFrom)
                continue;
            // still changed lately : kept, with its base
            if (this.recentChanges.has(model) || this.held.has(model)) {
                tracked.at = now;
                if (tracked.own !== undefined && tracked.own.size() > MAX_OWN)
                    foldOwn(tracked, (own) => own.at < keepFrom);
            }
            else
                this.tracked.delete(model);
        }
    }
    /** called by FileSystem.before_change before a local change of a model of the hub */
    onBeforeChange(model) {
        const tracked = this.tracked.get(model);
        if (tracked !== undefined) {
            if (tracked.rebase)
                rebase(tracked, model);
            return;
        }
        // (one with a temporary id: the request that creates it is on its way, with this state)
        if (!(isOnHub(model) || isBeingCreated(model)) || !hasPlainState(model))
            return;
        this.tracked.set(model, track(model));
    }
    /** called by FileSystem.signal_change for a change the hub sent */
    onRemoteChange(model) {
        // its state before an answer of the hub is applied, kept until settled
        if (this.held.has(model))
            return;
        const tracked = this.tracked.get(model);
        // taken when needed : a list the hub sends changes item by item
        if (tracked !== undefined)
            tracked.rebase = tracked.foreign = true;
    }
    /** false when onRemoteChange has nothing to do, whatever the model: none is tracked, none is held */
    watchesRemoteChanges() {
        return this.tracked.size > 0 || this.held.size > 0;
    }
    /** called by FileSystem._get_chan_data once a changed model is written to the hub */
    onWritten(model) {
        var _a;
        const tracked = this.tracked.get(model);
        if (tracked !== undefined) {
            const written = fingerprintOf(model);
            addKnown(tracked, written);
            tracked.written = written;
            tracked.writtenAt = Date.now();
            // (the request being written: counted as it leaves, sendQueuedData)
            (_a = tracked.own) === null || _a === void 0 ? void 0 : _a.leave(tracked.writtenAt, HubConnection.batches + 1);
        }
        // changed again while it waits for the state of the hub (a model changed shortly before a restart): the state
        // it has now is the one to compare with the one of the hub, and to send again if the hub lost it. The one it
        // had when the session was opened stayed: the state of the hub, coming after the answer of this batch, was a
        // state this program wrote, so the older one was put back and sent, the last change lost here and on the hub
        const held = this.held.size > 0 ? this.held.get(model) : undefined;
        if (held !== undefined)
            held.state = snapshot(model);
    }
    /** models changed shortly before a restart of the hub wait for its state */
    isHolding() {
        return this.held.size > 0;
    }
    /**
     * called once an answer or a push of the hub is applied, with the server ids
     * of the models it sent : the held ones get the state of the hub, merged
     * with theirs (settle)
     */
    onHubModels(ids) {
        for (const id of ids) {
            const model = FileSystem_1.FileSystem._models.get(id);
            const held = model === undefined ? undefined : this.held.get(model);
            if (held === undefined)
                continue;
            this.held.delete(model);
            safely(() => this.settle(model, held), 'merging a change with the state of the hub');
        }
        if (FileSystem_1.FileSystem._objects_to_send.size > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    applyResponse(responseText, protectFrom) {
        // the models changed locally after the batch left : the answer brings
        // their state from before the change, they get their local state back
        const changed = protectFrom === undefined ? [] : this.changedSince(protectFrom);
        if (this.closed && protectFrom !== undefined) {
            this.held.forEach((held, model) => this.changedSinceClosed(model, held));
            // (the changes made since it closed all wait)
            FileSystem_1.FileSystem._objects_to_send.forEach((model) => isOnHub(model) && !this.localChanges.has(model) && changed.push(model));
        }
        const states = changed.map(snapshot);
        this.takeHeld();
        this.fs.send_data_eval(responseText, () => {
            changed.forEach((model, i) => safely(() => this.restoreLocal(model, states[i]), 'restoring a local change'));
        });
        // the hub had the changes made before the batch left when it answered
        if (protectFrom !== undefined) {
            this.ackedTick = Math.max(this.ackedTick, protectFrom);
            // not those the long poll on its way protects: its answer may have been written by the hub before this batch
            // reached it, with the state of before (the state of a load, the one the restarted hub had). Forgotten here,
            // that state was put over the change in the program while the hub kept the change (flaky-ts6.md, 2.10.2)
            this.forgetAnswered(this.pollFrom === undefined ? protectFrom : Math.min(protectFrom, this.pollFrom));
        }
    }
    /** an answer of the hub put its state over a model changed here since: the local change comes back */
    restoreLocal(model, state) {
        var _a, _b;
        const ops = model._merge_ops;
        if (state.kind === 'items' && Array.isArray(ops) && ops.length > 0 && FileSystem_1.FileSystem._objects_to_send.has(model.model_id)) {
            // the pushes and removes that wait to be sent, on the list of the hub. Made again as changes, an item was twice
            // in the list of the hub
            let items = Array.from(model);
            const known = this.tracked.get(model);
            // (a state of before what was sent since: with it, the ones that wait aside)
            if (known !== undefined && lacksSent(known, state.items, items)) {
                const waiting = new Set(ops.filter((change) => change.op === 'A').map((change) => change.item));
                items = mergeItems(known.base.items, known.own, state.items.filter((item) => !waiting.has(item)), items);
            }
            for (const { op, item, again } of ops) {
                const at = items.indexOf(item);
                if (op === 'A') {
                    if (at < 0 || again)
                        items.push(item);
                }
                else if (at >= 0)
                    items.splice(at, 1);
            }
            this.onBeforeChange(model);
            FileSystem_1.FileSystem._apply_from_hub(() => restoreState(model, { kind: 'items', items }));
            const tracked = this.tracked.get(model);
            if (tracked !== undefined)
                tracked.rebase = false;
            return;
        }
        // (what add() added and is not sent stays added to the value of the hub: Val._set)
        if (state.kind === 'value' && typeof model._added === 'number')
            return;
        const followed = this.tracked.get(model);
        if (state.kind === 'items' && !FileSystem_1.FileSystem._objects_to_send.has(model.model_id) && followed !== undefined && followed.base.kind === 'items' &&
            FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('list-ops')) {
            // sent and answered since, the hub has these changes: they are put on its list here, and nothing is sent. The
            // whole list undid what the others changed in it since
            const theirs = Array.from(model);
            const back = mergedList(followed, followed.base.items, state, theirs, isKnown(followed, itemsFingerprint(theirs, theirs.length)));
            this.onBeforeChange(model);
            FileSystem_1.FileSystem._apply_from_hub(() => restoreState(model, back));
            followed.rebase = false;
            return;
        }
        if (state.kind === 'items' && fingerprintOf(model) !== fingerprint(state)) {
            // sent already: the hub has the items, they are not pushed once more
            model._merge_ops = null;
            (_b = (_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.own) === null || _b === void 0 ? void 0 : _b.lostUnless(Array.from(model));
        }
        asPutBack(() => restoreState(model, state));
    }
    /** the local changes up to tick were answered: no answer of the hub can carry a state older than them anymore */
    forgetAnswered(tick) {
        for (const [model, at] of this.localChanges) {
            if (at <= tick)
                this.localChanges.delete(model);
        }
    }
    /** applied with a push: the models changed locally after tick get their local state back (undefined: none) */
    protectLocal(tick) {
        this.takeHeld();
        if (tick === undefined || !this.resyncing)
            return undefined;
        const changed = this.changedSince(tick);
        // the answer of this poll is protected: the changes the hub answered before it are forgotten (see applyResponse)
        if (this.pollFrom === tick) {
            this.pollFrom = undefined;
            this.forgetAnswered(this.ackedTick);
        }
        if (!changed.length)
            return undefined;
        const states = changed.map(snapshot);
        // a change of another program the hub numbered after the last change of this program it answered (4.4.0) is newer
        // than it: the value of the hub stays (the state of a load has no number: the local change is kept)
        const orders = changed.map((model) => this.order.answeredOrder(model._server_id));
        return () => changed.forEach((model, i) => {
            if (orders[i] !== undefined && this.order.answeredOrder(model._server_id) !== orders[i])
                return;
            safely(() => this.restoreLocal(model, states[i]), 'restoring a local change');
        });
    }
    changedSince(tick) {
        const changed = [];
        // (not the ones that wait for the state of the hub: settle)
        for (const [model, at] of this.localChanges)
            if (at > tick && !this.waitsForHub(model))
                changed.push(model);
        return changed;
    }
    onSendFailed(error, opening, session, attempt) {
        var _a, _b;
        const fs = this.fs;
        const kind = classify(error);
        if (attempt.writer) {
            // sent again in text, as every batch the hub did not take
            this.noteHubVersion((_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers) === null || _b === void 0 ? void 0 : _b.powerby);
            let text = '';
            try {
                text = attempt.writer.toText();
            }
            catch (readError) {
                // a batch that can't be read back (a fault of the connector): it threw out of here, and every change after
                // it waited for ever (bug hunt 2026-12-19, round 12). Dropped; its new models forget their temporary id
                console.error('[hub] a batch the hub refused cannot be sent again: its changes are dropped', readError);
                for (const model of attempt.registered)
                    forget(model);
                attempt.registered = [];
            }
            attempt.batch = text + attempt.batch;
            attempt.written = text.length;
            attempt.asWritten = attempt.writer;
            attempt.writer = undefined;
            if (kind === 'malformed') {
                // a hub that does not read binary or JSON (an older one after a restart), or a fault of the connector : the
                // batch goes again in text, and the next ones until a new session
                this.commandsRefused = true;
                console.log(`[hub] the hub refused a ${FileSystem_1.FileSystem.request_format} request (${describe(error)}) : sent again in text`);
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
                const delay = this.loginDelayNext();
                this.noteFailure(error, `the hub refused the credentials of user ${this.userid}, next try in ${seconds(delay)}`);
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
            this.leaveOutLists();
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
            return;
        }
        if (kind !== 'unreachable' && !FileSystem_1.FileSystem.auto_reconnect) {
            this.keepUnanswered(attempt);
            return this.giveUp(4);
        }
        if (kind === 'malformed' || kind === 'hub_error') {
            // the hub answers but will never take this batch : sent again and again, it blocked every change after
            // it, and opened a new session every 3 attempts
            const what = kind === 'malformed' ? 'the hub refused a malformed request' : 'a command of a request failed on the hub';
            if (attempt.written > 0 && attempt.written < attempt.batch.length) {
                // the commands of the program (a load with a wrong id...) are dropped, the changes it made are sent again
                // alone : they are refused too if the fault is theirs
                this.dropCommands(attempt.batch.slice(attempt.written), error, what);
                this.keepUnanswered({ ...attempt, batch: attempt.batch.slice(0, attempt.written) });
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
            this.noteFailure(error, `a proxy refused a request of ${kb(attempt.batch.length)} as too large (raise its limit, nginx client_max_body_size, or lower FileSystem.max_batch_size)`);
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
    }
    /** the batch waits in front of what is queued */
    keepUnanswered(attempt) {
        this.fs._data_to_send = attempt.batch + this.fs._data_to_send;
        this.unanswered = attempt;
    }
    /**
     * The hub refused the batch, or a command of it failed : its changes are lost (sent again, it would be
     * refused again), its loads fail, and its new models are created again the next time a change refers to
     * them (their temporary id would mean nothing to the hub).
     */
    dropBatch(attempt, error, what) {
        console.error(`[hub] ${what} (${describe(error)}) : ${kb(attempt.batch.length)} of commands dropped, the next ones are sent`);
        failLoads(attempt.batch);
        for (const model of attempt.registered)
            forget(model);
    }
    /** dropBatch, for the commands of the program in a refused batch : the changes are sent again alone */
    dropCommands(commands, error, what) {
        console.error(`[hub] ${what} (${describe(error)}) : the commands of the program in it are dropped (${kb(commands.length)}), its changes are sent again`);
        failLoads(commands);
    }
    onUnreachable(error) {
        this.noteFailure(error, `cannot reach the hub at ${this.hubUrl}`);
        if (this.waitedTooLong())
            return this.giveUp(2);
        if (this.state === 'connected' || this.state === 'resyncing') {
            this.disconnections++;
            this.lostAt = this.lostAt || this.failingSince;
            this.setState('disconnected');
        }
    }
    onHubAnswered() {
        this.answeredAt = Date.now();
        this.retryDelay = 0;
        this.retryAt = 0;
        this.failingSince = 0;
        if (this.state === 'disconnected') {
            console.log(`[hub] the hub answers again, ${seconds(Date.now() - this.lostAt)} after it stopped answering, same session`);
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
    }
    onSessionRejected(session, error) {
        if (this.closed || this.reopening || session !== this.fs._session_num)
            return;
        this.lastError = { at: Date.now(), message: `the hub rejected the session: ${describe(error)}` };
        // a connection opened with a session id has no credentials to open another
        if (!FileSystem_1.FileSystem.auto_reconnect || this.userid == null || this.userid === '') {
            console.error(`[hub] the hub no longer knows the session (${describe(error)})`);
            return this.giveUp(3);
        }
        console.warn(`[hub] the hub no longer knows the session (${describe(error)}), it probably restarted. Opening a new session, the program keeps running.`);
        if (this.state === 'connected' || this.state === 'resyncing')
            this.disconnections++;
        this.lostAt = this.lostAt || Date.now();
        this.droppedSessionAnsweredAt = this.answeredAt;
        this.deferring = true;
        // holds the requests until the new session is open, and drops the ones of
        // the old session that are still waiting : their data is sent again
        this.fs._session_num = OPENING_SESSION;
        this.inFlight.forEach((controller) => controller.abort());
        void this.reopenSession();
    }
    async reopenSession() {
        this.reopening = true;
        const generation = ++this.generation;
        this.setState('reconnecting');
        while (!this.closed) {
            try {
                const answer = await this.request('post', '', `U ${this.userid} ${this.password} S ${this.fs._num_inst} E `, FileSystem_1.FileSystem.send_timeout, undefined, undefined, 
                // run twice it only opens a second session: given up when its connection died without a reset
                FileSystem_1.FileSystem.stuck_request_timeout);
                this.onHubAnswered();
                this.fs.send_data_eval(answer);
                if (isOpenSession(this.fs._session_num)) {
                    this.order.reset();
                    // (the ones of a resync this restart cut short: they protect a change from the answers of the session that is
                    // lost. Kept, a change that hub had answered and lost was not compared with the state of the new one: settle)
                    this.localChanges.clear();
                    // (the session of the closed connections to this hub is gone too)
                    for (const other of Array.from(unfinished))
                        if (other.sameHub(this))
                            other.giveBack(this, true);
                    this.askAgain();
                    break;
                }
                this.fs._session_num = OPENING_SESSION;
                this.noteFailure(new Error('no session in the answer'), 'cannot open a new session');
            }
            catch (error) {
                if (classify(error) === 'rejected') {
                    // a wrong password (changed on the hub meanwhile): tried again later, not at once
                    const delay = this.loginDelayNext();
                    this.noteFailure(error, `the hub refused the credentials of user ${this.userid}, next try in ${seconds(delay)}`);
                    this.setState('refused');
                    await (0, waitTimeout_1.waitTimeout)(this.backOff(delay));
                    continue;
                }
                this.noteFailure(error, 'cannot open a new session with the hub');
                if (this.state === 'refused')
                    this.setState('reconnecting');
                await (0, waitTimeout_1.waitTimeout)(this.backOff(retryAfter(error)));
                continue;
            }
            await (0, waitTimeout_1.waitTimeout)(this.backOff());
        }
        this.reopening = false;
        if (this.closed)
            return;
        console.log(`[hub] new session opened, ${seconds(Date.now() - this.lostAt)} after losing the hub`);
        const changedMeanwhile = FileSystem_1.FileSystem._objects_to_send.size;
        this.holdRecentChanges();
        this.sessionOpened(changedMeanwhile);
        await this.resync(generation);
    }
    /**
     * A restarting hub drops the changes it received during its last seconds,
     * although it acknowledged them ; and the other programs may have changed
     * the models since it restarted. Sending again blindly the state of the
     * models this program changed shortly before would undo their changes :
     * they are held instead until the hub sends its state, then settled (see
     * settle). The models changed while the hub did not answer are sent, as
     * they never reached it ; except the lists and the models with attributes,
     * merged with the state of the hub, and the values add() changed: what was
     * answered before is lost with them. only: the models to hold, those of the
     * last request of a connection that closed (takeChanges), in place of those
     * changed lately; madeBatch: the last request the hub has.
     */
    holdRecentChanges(only, madeBatch = 0) {
        var _a;
        if (FileSystem_1.FileSystem.replay_window <= 0)
            return;
        // from the last answer of the dropped session, however long the outage was
        const since = (this.droppedSessionAnsweredAt || Date.now()) - FileSystem_1.FileSystem.replay_window;
        let held = 0;
        let replayed = 0;
        this.compared = new WeakSet();
        // the pushes, the removes and the add() leave as such: what is changed in a list or a value held waits with it
        const listOps = FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('list-ops');
        const adds = FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('add');
        const hold = (model) => {
            if (!isOnHub(model))
                return;
            const before = this.held.get(model);
            if (before !== undefined) {
                // since the restart before this one: with what was changed meanwhile, which never left
                if (before.waits) {
                    before.state = snapshot(model);
                    before.changed = false;
                    before.unsaved = before.unsaved || FileSystem_1.FileSystem._objects_to_send.has(model.model_id);
                    this.dropWaiting(model);
                    this.compared.add(model);
                }
                return;
            }
            const tracked = this.tracked.get(model);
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
            if (tracked.own !== undefined) {
                // (the request the hub did not answer goes again)
                if (this.unanswered !== null)
                    tracked.own.lost(this.unanswered.number);
                // what it has for sure: another program changed it since, when the hub does not have it as it was left
                foldOwn(tracked, (own) => (only !== undefined ? own.batch <= madeBatch : own.at < since));
            }
            const kind = kindOf(model);
            const waits = kind === 'items' ? listOps && !model.constructor._whole_lists_only : kind === 'value' && adds;
            this.held.set(model, { state: snapshot(model), waits, added: typeof model._added === 'number' ? model._added : 0, changed: false, unsaved: FileSystem_1.FileSystem._objects_to_send.has(model.model_id) });
            if (waits)
                this.dropWaiting(model);
            else
                FileSystem_1.FileSystem._objects_to_send.delete(model.model_id);
            if (waits)
                this.compared.add(model);
            held++;
        };
        for (const model of FileSystem_1.FileSystem._objects_to_send.values()) {
            const ops = model._merge_ops;
            // written in the last seconds, answered: lost with them. The ones that wait would leave alone
            const lost = only !== undefined ? only.has(model) : (((_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.writtenAt) || 0) >= since;
            // the pushes and removes waiting as list operations merge on a hub that takes them (list-ops) : sent
            if (listOps && Array.isArray(ops) && ops.length > 0 && !lost)
                continue;
            if (kindOf(model) === 'items' || kindOf(model) === 'attributes')
                hold(model);
            else if (adds && lost && typeof model._added === 'number')
                hold(model);
        }
        if (only !== undefined) {
            // (a value changed since is sent, as below)
            only.forEach((model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || hold(model));
        }
        else {
            for (const [model, at] of this.recentChanges) {
                if (at >= since && !FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    hold(model);
            }
        }
        this.leaveOutLists();
        if (held > 0) {
            console.log(`[hub] ${held} models changed shortly before the hub restarted wait for its state, to send again what it lost`);
        }
        if (replayed > 0)
            console.log(`[hub] sending again ${replayed} models changed shortly before the hub restarted`);
    }
    /**
     * The batch the hub did not answer goes again in the new session, in text: a list this program pushed in was written
     * whole there, over what the other programs did in it since the hub restarted. The lists compared with the state of
     * the hub (before this batch comes back, or since) are left out: settle makes the pushes and removes again
     */
    leaveOutLists() {
        const attempt = this.unanswered;
        if (attempt === null || attempt.asWritten === undefined)
            return;
        const wait = new Set(attempt.asWritten.pushedLists().filter((id) => {
            const list = FileSystem_1.FileSystem._models.get(id);
            return list !== undefined && this.compared.has(list);
        }));
        // (the batch is the start of what is queued)
        if (wait.size === 0 || !this.fs._data_to_send.startsWith(attempt.batch))
            return;
        const queued = this.fs._data_to_send.slice(attempt.batch.length);
        const text = attempt.asWritten.toText(wait);
        attempt.batch = text + attempt.batch.slice(attempt.written);
        this.fs._data_to_send = attempt.batch + queued;
        attempt.written = text.length;
    }
    /**
     * The hub sent its state of a held model :
     * - the same as the local one : nothing to do
     * - one this program had before (the state before its change, or one it
     *   wrote since) : the hub lost the change, the local state is sent again
     * - another one : another program changed the model since. A value keeps
     *   the state of the hub, the newer one. A list gets back the items this
     *   program added and loses the ones it removed, the items the other
     *   programs added stay ; the same for the attributes of a model.
     * A model changed again since it was held was sent with that change, or waits with it (Held.waits).
     */
    settle(model, held) {
        var _a;
        const { state: mine, waits, added } = held;
        if (waits) {
            // what waits is in mine
            this.dropWaiting(model);
            this.localChanges.delete(model);
        }
        else if (this.localChanges.has(model))
            return;
        const theirs = snapshot(model);
        const theirFingerprint = fingerprint(theirs);
        const tracked = this.tracked.get(model);
        const known = tracked === undefined || isKnown(tracked, theirFingerprint) || isOwnState(tracked, theirs);
        const settled = this.settledState(tracked, mine, theirs, theirFingerprint, known);
        // the state of the hub, the base of the next changes
        if (tracked !== undefined) {
            // (changes of another program are in it: a second restart may bring back a state of before them, a known one)
            if (!known)
                tracked.foreign = true;
            setBase(tracked, theirs.kind === 'items' || theirs.kind === 'attributes' ? theirs : NO_BASE, theirFingerprint);
            tracked.own = mine.kind === 'items' && theirs.kind === 'items' ? (_a = tracked.own) === null || _a === void 0 ? void 0 : _a.compared(mine.items, theirs.items, HubConnection.batches) : undefined;
        }
        if (settled === undefined) {
            if (waits && added !== 0)
                model.add(added);
            return;
        }
        // what the hub lost goes back at its place when nobody else changed the list; else at the end: for a place the list
        // went whole, over what the others sent as they came back (an item pushed is before theirs here, once merged)
        const placed = settled === mine && (tracked === null || tracked === void 0 ? void 0 : tracked.foreign) !== true;
        // what is put back is no change of this program: what it did is noted already (own), the rest is what the others did
        asPutBack(() => {
            if (waits && settled.kind === 'items' && this.sendDifference(model, settled.items, placed ? settled.items : undefined, theirs))
                return;
            // written whole : the list operations of set_or_push would miss the items it replaces
            if (settled.kind === 'items')
                model._merge_ops = null;
            restoreState(model, settled);
        });
    }
    /** what waits to be sent of a model is dropped: its whole state is compared with the one of the hub */
    dropWaiting(model) {
        FileSystem_1.FileSystem._objects_to_send.delete(model.model_id);
        if (kindOf(model) === 'items')
            model._merge_ops = undefined;
        else if (model._added !== undefined)
            model._added = undefined;
    }
    /**
     * The items the hub lost are pushed again and the ones taken out are taken out again, when that is what changed: the
     * list written whole undid what the other programs changed in it since the hub sent it (after a restart they all
     * write again at once). false: other changes (an order, an insertion).
     * mine: the items of here when they are what is to be put back, undefined when others changed the list too (an item
     * added goes after theirs, whatever its place was)
     */
    sendDifference(model, items, mine, theirs) {
        if (theirs.kind !== 'items')
            return false;
        const change = pushesAndRemoves(theirs.items, items, mine);
        if (change === undefined)
            return false;
        if (change.removed.length + change.added.length > 0)
            model._take_and_push(change.removed, change.added);
        return true;
    }
    /** see settle : the state to send, undefined to keep the one of the hub */
    settledState(tracked, mine, theirs, theirFingerprint, known) {
        if (theirFingerprint === fingerprint(mine))
            return undefined;
        // a value or a pointer: the hub has the last state written here, nothing of this program was lost. The state here
        // came from the hub since (sent by it, not written here): sent again, it would put an older state over the one of
        // the hub (a state of before the restart put back here, then sent again as a change the hub lost: flaky-ts6.md)
        if (tracked !== undefined && tracked.written === theirFingerprint && (mine.kind === 'value' || mine.kind === 'pointer')) {
            return undefined;
        }
        // (a list another program changed too: what the hub lost of the changes of that one is for it to make again. Put
        // back from here with the rest, an item it pushed was there twice, one it took out since came back)
        if (known && !(tracked !== undefined && tracked.foreign === true && mine.kind === 'items')) {
            this.settled.replayed++;
            return mine;
        }
        const base = tracked.base;
        let merged;
        if (mine.kind === 'items' && theirs.kind === 'items' && base.kind === 'items') {
            merged = mergedList(tracked, base.items, mine, theirs.items, known);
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
    }
    /** the held models the hub did not send : it lost them, they are sent again */
    releaseHeld() {
        // (another connection to this hub closed meanwhile: the models are loaded back once more, some wait for that)
        if (this.loadBackWanted && this.modelsLeft())
            return;
        let replayed = 0;
        this.held.forEach((held, model) => {
            var _a, _b;
            if (!isOnHub(model))
                return;
            // (whole: with what was changed before it was held)
            if (held.waits && held.state.kind === 'items')
                model._merge_ops = null;
            else if (held.waits && model._added !== undefined)
                model._added = null;
            (_b = (_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.own) === null || _b === void 0 ? void 0 : _b.lost();
            FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
            replayed++;
        });
        this.held.clear();
        if (replayed > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        const { replayed: lost, merged, kept } = this.settled;
        this.settled = { replayed: 0, merged: 0, kept: 0 };
        if (replayed + lost + merged + kept > 0) {
            console.log(`[hub] changes made shortly before the restart : ${replayed + lost} sent again (lost by the hub), ${merged} merged with the changes of other programs, ${kept} replaced by a newer change of another program`);
        }
    }
    /**
     * A new session knows none of the models in memory, the hub sends their
     * changes only to the sessions that loaded them. Loads them back : the hub
     * answers with their current state, applied to the instances already in
     * memory, and sends their changes again from then on.
     */
    async resync(generation, why = 'restart') {
        const startedAt = Date.now();
        this.resyncing = true;
        // every model in memory is loaded back: those a closed connection to this hub left too (handOver)
        this.loadBackWanted = false;
        if (modelsLeftBy !== undefined && modelsLeftBy.sameHub(this))
            modelsLeftBy = undefined;
        // a long poll on its way (a session already open: models left by a connection that closed) may bring the state of
        // the loads below: it protects every change made from now on, as the polls that leave while resyncing
        if (this.pollOut !== null && this.pollOut.from === undefined) {
            this.pollOut.from = 0;
            this.pollFrom = 0;
        }
        this.ackedTick = 0;
        this.setState('resyncing');
        const roots = collectRoots();
        // loaded back: the hub follows them for this session
        if (roots.length > 0 || FileSystem_1.FileSystem._type_callbacks.length > 0)
            this.followsModels = true;
        console.log(why === 'left'
            ? `[hub] loading back ${roots.length} models in memory that a closed connection to this hub had loaded, to follow their changes...`
            : `[hub] loading back ${roots.length} models to follow their changes again...`);
        const mode = FileSystem_1.FileSystem.resync_hashes;
        const check = mode !== 'off' ? new ResyncCheck_1.ResyncCheck(FileSystem_1.FileSystem.resync_hash_branch, mode, this.fs._hub_has('resync-chunks')) : null;
        if (check && !this.fs._hub_has_resync_hashes())
            console.log(`[hub] resync ${mode === 'on' ? 'hashes' : 'check'}: the hub has no resync hashes, loads in full only`);
        this.check = check && this.fs._hub_has_resync_hashes() ? check : null;
        const missing = [];
        let loggedAt = startedAt;
        for (let i = 0; i < roots.length; i += FileSystem_1.FileSystem.resync_batch_size) {
            // a newer session replaced this one, it runs its own resync
            if (generation !== this.generation || this.closed)
                return;
            const batch = roots.slice(i, i + FileSystem_1.FileSystem.resync_batch_size);
            const found = await this.loadBack(batch);
            found.forEach((ok, k) => ok || missing.push(batch[k]));
            if (Date.now() - loggedAt > 10000) {
                loggedAt = Date.now();
                console.log(`[hub] loaded back ${i + batch.length}/${roots.length} models`);
            }
        }
        if (generation !== this.generation || this.closed) {
            if (this.check === check)
                this.check = null;
            return;
        }
        const checked = this.check;
        this.check = null;
        // the subscriptions to every model of a type belong to the session too
        const types = {};
        for (const [type] of FileSystem_1.FileSystem._type_callbacks)
            types[type] = true;
        for (const type in types)
            this.pendingLoads += `R 0 ${type} `;
        if (this.pendingLoads.length > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        this.releaseHeld();
        this.resyncing = false;
        this.localChanges.clear();
        this.pollFrom = undefined;
        this.lastResync = {
            at: Date.now(),
            durationMs: Date.now() - startedAt,
            reloaded: roots.length,
            missing: missing.length,
            ...(checked ? { check: checked.result } : {}),
        };
        if (checked) {
            const log = checked.result.misses > 0 ? console.warn : console.log;
            log(`[hub] resync ${checked.mode === 'on' ? 'hashes' : 'check'}: ${checked.summary()}`);
        }
        if (this.state === 'resyncing')
            this.setState('connected');
        const gone = missing.length
            ? `, ${missing.length} no longer exist on the hub (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''})`
            : '';
        if (why === 'left') {
            console.log(`[hub] the models in memory follow the hub: ${roots.length} loaded back in ${seconds(Date.now() - startedAt)}${gone}`);
        }
        else {
            console.log(`[hub] back in sync, ${seconds(Date.now() - this.lostAt)} after losing the hub: ${roots.length} models loaded back in ${seconds(Date.now() - startedAt)}${gone}`);
            this.lostAt = 0;
        }
        // another connection to this hub closed meanwhile (handOver)
        if (!this.closed && this.modelsLeft())
            void this.resync(this.generation, 'left');
    }
    /** resolves, for each id, with false when the hub does not know it anymore */
    loadBack(ids) {
        let commands = '';
        const loaded = ids.map((id) => new Promise((resolve) => {
            const nb = FileSystem_1.FileSystem._nb_callbacks++;
            const check = this.check;
            FileSystem_1.FileSystem._callbacks[nb] = (model, isError) => {
                delete FileSystem_1.FileSystem._callbacks[nb];
                if (check)
                    safely(() => check.loaded(nb), 'checking the resync hashes');
                resolve(!isError && model != null);
            };
            const model = check ? FileSystem_1.FileSystem._models.get(id) : undefined;
            commands += check && model ? check.command(nb, model) : `l ${nb} ${id} `;
        }));
        this.pendingLoads += commands;
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
        return Promise.all(loaded);
    }
    sessionOpen() {
        // parks the long poll for good
        if (this.closed)
            return new Promise(() => undefined);
        if (isOpenSession(this.fs._session_num))
            return Promise.resolve();
        return new Promise((resolve) => this.sessionWaiters.push(resolve));
    }
    sessionOpened(changedMeanwhile) {
        this.loginDelay = 0;
        this.openingIdled = false;
        this.sessionsOpened++;
        // the hub may have been replaced (its version is read again from its answers)
        this.commandsRefused = false;
        const waiters = this.sessionWaiters;
        this.sessionWaiters = [];
        waiters.forEach((resolve) => resolve());
        // what was queued while no session was open leaves with this one
        this.undefer(changedMeanwhile);
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /**
     * The hub answers again : queues the last state of the models changed
     * meanwhile, then what the program asked meanwhile.
     */
    forgetAsked() {
        this.asked.forEach((_command, cb) => {
            if (typeof FileSystem_1.FileSystem._callbacks[cb] !== 'function')
                this.asked.delete(cb);
        });
    }
    /** what a session that is lost had to give, once: for the next one */
    askAgain() {
        this.forgetAsked();
        if (this.asked.size === 0)
            return;
        console.log(`[hub] ${this.asked.size} loads the hub had answered and not given yet are asked again`);
        this.deferred = Array.from(this.asked.values()).join('') + this.deferred;
        this.asked.clear();
    }
    undefer(changed = FileSystem_1.FileSystem._objects_to_send.size) {
        if (!this.deferring)
            return;
        this.deferring = false;
        if (changed > 0) {
            console.log(`[hub] sending the last state of ${changed} models changed while the hub did not answer`);
        }
        // the changes are written when the request leaves, once the answer is applied : written here, before the
        // answer to the batch that created a model, a change to it had its temporary id
        this.fs._data_to_send += this.deferred;
        this.deferred = '';
        FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /** with auto_reconnect off, the connection gives up after _timeout_reconnect */
    waitedTooLong() {
        return (!FileSystem_1.FileSystem.auto_reconnect &&
            this.failingSince > 0 &&
            Date.now() - this.failingSince > FileSystem_1.FileSystem._timeout_reconnect);
    }
    /**
     * The behaviour without reconnection : FileSystem.onConnectionError, whose
     * default handler exits the process in Node and asks to reload the page in
     * a browser.
     */
    giveUp(code) {
        this.close();
        FileSystem_1.FileSystem.onConnectionError(code);
    }
    /** the wait after a refusal of the credentials: login_retry_delay, doubled at each one up to login_retry_max_delay */
    loginDelayNext() {
        const first = Math.max(500, FileSystem_1.FileSystem.login_retry_delay);
        this.loginDelay = Math.min(Math.max(first, FileSystem_1.FileSystem.login_retry_max_delay), this.loginDelay ? this.loginDelay * 2 : first);
        return this.loginDelay;
    }
    /** grows the wait before the next attempt (at least atLeast ms), returns it */
    backOff(atLeast = 0) {
        this.retryDelay = Math.min(Math.max(500, FileSystem_1.FileSystem.reconnect_max_delay), this.retryDelay ? this.retryDelay * 2 : 500);
        // spread the attempts of the programs reconnecting to the same hub
        const delay = Math.max(atLeast, this.retryDelay) * (0.8 + Math.random() * 0.4);
        this.retryAt = Date.now() + delay;
        this.scheduleRetry();
        return delay;
    }
    scheduleRetry() {
        if (this.retryTimer || this.closed)
            return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        }, Math.max(0, this.retryAt - Date.now()));
    }
    /** records a failure, logs the first one of an outage then every LOG_INTERVAL */
    noteFailure(error, what) {
        // the requests close() aborts are no failure
        if (this.closed)
            return;
        this.deferring = true;
        const now = Date.now();
        this.lastError = { at: now, message: `${what}: ${describe(error)}` };
        const first = this.failingSince === 0;
        if (first)
            this.failingSince = now;
        if (!first && now - this.lastFailureLog < LOG_INTERVAL)
            return;
        this.lastFailureLog = now;
        const since = first ? '' : ` for ${seconds(now - this.failingSince)}`;
        const next = FileSystem_1.FileSystem.auto_reconnect ? ', retrying. The program keeps running with what it has in memory.' : '';
        console.error(`[hub] ${what} (${describe(error)})${since}${next}`);
    }
    setState(state) {
        if (this.state === state)
            return;
        this.state = state;
        this.since = Date.now();
        const status = this.getStatus();
        safely(() => FileSystem_1.FileSystem.onConnectionStateChange(status, this.fs), 'FileSystem.onConnectionStateChange');
    }
    /**
     * A POST of commands, or the long poll of a session (method get, the session in place of a body)
     */
    async request(method, sessionOrQuery, body, timeout, contentType = 'text/plain', requestNumber, idleAbort = 0, attempt) {
        var _a, _b, _c;
        const fs = this.fs;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
        if (attempt)
            attempt.controller = controller;
        if (controller)
            this.inFlight.add(controller);
        // idleAbort: given up when no byte moved for that long (a connection that died without a reset), as a timeout
        let movedAt = Date.now();
        let idle = false;
        const moved = idleAbort > 0 && controller ? () => void (movedAt = Date.now()) : undefined;
        const idleTimer = moved
            ? setInterval(() => {
                if (Date.now() - movedAt < idleAbort)
                    return;
                idle = true;
                controller.abort();
            }, Math.min(1000, Math.max(50, idleAbort / 4)))
            : undefined;
        try {
            // the long poll gives its session in the X-Spinal-Session header, or in the URL (s=) to the hubs before 4.3.0
            // and from a page on another origin (see FileSystem._session_transport)
            const poll = method === 'get' ? fs._session_transport(sessionOrQuery) : undefined;
            const query = poll ? poll.query : String(sessionOrQuery);
            // the hub logs the old connectors (FileSystem.CONNECTOR). A page on another origin gives it, and the format of
            // the answer, in the URL : a header would need a CORS preflight, which the hubs before 4.2.14 refuse
            const inUrl = FileSystem_1.FileSystem._connector_in_url();
            const format = FileSystem_1.FileSystem.answer_format;
            const asks = format === 'binary' || format === 'json';
            const params = [];
            if (inUrl && method === 'post')
                params.push(`connector=${encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR)}`);
            if (inUrl && asks)
                params.push(`answer=${format}`);
            // the data of the loads through the long poll (SpinalHub 4.4.0)
            const loadsInChannel = method === 'post' && fs._hub_loads_in_channel();
            if (inUrl && loadsInChannel)
                params.push('loads=channel');
            // the number of the request (request-ids), in the URL from another origin (no preflight)
            if (inUrl && requestNumber !== undefined)
                params.push(`request=${requestNumber}`);
            // the last long poll answer received (H01-4): in the URL, a header would need a CORS preflight
            if (method === 'get' && this.nextPollAck !== undefined)
                params.push(`ack=${this.nextPollAck}`);
            const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, params.length ? `${query}${query ? '&' : '?'}${params.join('&')}` : query);
            const askHeaders = asks && !inUrl ? { 'X-Spinal-Answer': format } : {};
            const config = {
                timeout,
                signal: controller === null || controller === void 0 ? void 0 : controller.signal,
                // the hub answers with javascript (before 4.4.0), or the format asked : read as bytes, never parsed by axios
                responseType: asks ? 'arraybuffer' : 'text',
            };
            const post = (signal, progress) => fs._axiosInst.post(url, typeof body === 'string' ? body : exactBuffer(body), {
                ...config,
                signal,
                // no upload listener from another origin: it makes the request need a CORS preflight (XHR), which the hubs
                // before 4.2.14 refuse (the page could not connect at all) and which costs a round trip on the others
                ...(progress ? { ...(inUrl ? {} : { onUploadProgress: progress }), onDownloadProgress: progress } : {}),
                headers: {
                    'Content-Type': contentType,
                    authorization: fs._accessToken,
                    ...(inUrl ? {} : { 'X-Spinal-Connector': FileSystem_1.FileSystem.CONNECTOR }),
                    ...(loadsInChannel && !inUrl ? { 'X-Spinal-Loads': 'channel' } : {}),
                    ...(requestNumber !== undefined && !inUrl ? { 'X-Spinal-Request': String(requestNumber) } : {}),
                    ...askHeaders,
                },
            });
            const response = method === 'post'
                ? requestNumber !== undefined && FileSystem_1.FileSystem.stuck_request_timeout > 0 && controller
                    ? await this.postWithCopies(post, controller)
                    : await post(controller === null || controller === void 0 ? void 0 : controller.signal, moved)
                : await fs._axiosInst.get(url, {
                    ...config,
                    headers: { ...poll.headers, ...askHeaders },
                    ...(moved ? { onDownloadProgress: moved } : {}),
                });
            this.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
            if (method === 'get') {
                const number = (_b = response.headers) === null || _b === void 0 ? void 0 : _b['x-spinal-poll'];
                this.lastPollNumber = number == null ? undefined : String(number);
            }
            return (0, HubAnswer_1.readAnswer)((_c = response.headers) === null || _c === void 0 ? void 0 : _c['content-type'], response.data);
        }
        catch (error) {
            if (!idle)
                throw error;
            const timeout = new Error(`no byte for ${seconds(idleAbort)}`);
            timeout.code = 'ECONNABORTED';
            timeout.idle = true;
            throw timeout;
        }
        finally {
            if (idleTimer)
                clearInterval(idleTimer);
            if (controller)
                this.inFlight.delete(controller);
        }
    }
    /**
     * A numbered POST (request-ids) that moves no byte for FileSystem.stuck_request_timeout is sent again with its
     * number on a new connection, the first one kept (bug hunt 2026-12-19, H01-5): on a connection that died without a
     * reset (NAT, Wi-Fi switch, a gateway restarted) it waited send_timeout (10 min) and every later change behind it.
     * The hub answers the copy with the answer of the first run (it ran), runs it (it never came), or says the first
     * still runs (503 request_running: waited again). The first answer that comes is taken, the other request aborted.
     */
    postWithCopies(post, first) {
        return new Promise((resolve, reject) => {
            const stuckAfter = FileSystem_1.FileSystem.stuck_request_timeout;
            let done = false;
            let firstMovedAt = Date.now();
            let copy = null;
            const finish = (end) => {
                if (done)
                    return;
                done = true;
                clearInterval(timer);
                end();
            };
            const sendCopy = () => {
                const controller = new AbortController();
                const current = { controller, movedAt: Date.now() };
                copy = current;
                this.inFlight.add(controller);
                post(controller.signal, () => (current.movedAt = Date.now()))
                    .then((response) => finish(() => {
                    first.abort();
                    resolve(response);
                }), (error) => {
                    if (copy === current)
                        copy = null;
                    if (done || controller.signal.aborted)
                        return;
                    if (isRequestRunning(error)) {
                        // the hub runs the first copy: it is alive, waited again
                        firstMovedAt = Date.now();
                        return;
                    }
                    const kind = classify(error);
                    // the hub answered for good (the session is gone, the request refused): the first gets the same
                    if (kind === 'rejected' || kind === 'malformed' || kind === 'hub_error') {
                        finish(() => {
                            first.abort();
                            reject(error);
                        });
                        return;
                    }
                    // refused, reset, a proxy's 502: the next copy after stuck_request_timeout again, not at the next tick
                    // (a copy of the whole batch every second while the hub is unreachable)
                    firstMovedAt = Date.now();
                })
                    .finally(() => this.inFlight.delete(controller));
            };
            const timer = setInterval(() => {
                if (done)
                    return;
                if (this.closed && this.sending === null)
                    return finish(() => reject(new Error('connection closed')));
                const now = Date.now();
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
            post(first.signal, () => (firstMovedAt = Date.now())).then((response) => finish(() => {
                if (copy)
                    copy.controller.abort();
                resolve(response);
            }), (error) => finish(() => {
                if (copy)
                    copy.controller.abort();
                reject(error);
            }));
        });
    }
}
exports.HubConnection = HubConnection;
/**
 * the requests carrying changes that left, whichever connection of the program sent them: what tells the changes of a
 * list the hub has from the ones it lost
 */
HubConnection.batches = 0;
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
    switch (kindOf(model)) {
        case 'value': {
            const value = model.get();
            return { kind: 'value', value: ArrayBuffer.isView(value) ? value.slice() : value };
        }
        case 'items': {
            const items = [];
            for (let i = 0; i < model.length; i++)
                items.push(model[i]);
            return { kind: 'items', items };
        }
        case 'pointer':
            return { kind: 'pointer', value: model.data.value, model: model.data.model };
        default: {
            const attributes = {};
            for (const name of model._attribute_names)
                attributes[name] = model[name];
            return { kind: 'attributes', attributes };
        }
    }
}
/**
 * a short string telling a state from another : the sub models by their
 * instance (model_id), the same before and after the hub gives them an id
 */
function fingerprint(state) {
    switch (state.kind) {
        case 'value':
            return valueFingerprint(state.value);
        case 'items':
            return itemsFingerprint(state.items, state.items.length);
        case 'pointer':
            return `p${state.value}`;
        case 'attributes': {
            // (sorted: the hub does not give them in the order they were made in)
            const names = Object.keys(state.attributes).sort();
            return `o${names.length}:${hash(names.map((name) => { var _a; return `${name}=${(_a = state.attributes[name]) === null || _a === void 0 ? void 0 : _a.model_id}`; }).join(','))}`;
        }
    }
}
/**
 * the fingerprint of the items of a list (an array of models, or the list itself): their number and a hash of their
 * model ids, in order. Without a text of the ids: joining then hashing the ids of a list of 20,000 items took 2.5 ms,
 * twice for each batch that changed the list (its state before the change, and the one written)
 */
function itemsFingerprint(items, length) {
    let a = 0x811c9dc5;
    let b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < length; i++) {
        const item = items[i];
        // (no item: a hole; an id past 2^32: its high part too)
        const id = item ? item.model_id : -1;
        const low = id | 0;
        a = Math.imul(a ^ low, 0x01000193);
        b = Math.imul(b ^ low, 0x01000193) ^ (b >>> 15);
        if (id !== low) {
            const high = Math.floor(id / 4294967296) | 0;
            a = Math.imul(a ^ high, 0x01000193) + 1;
            b = Math.imul(b ^ high, 0x01000193) ^ (b >>> 13);
        }
    }
    return `i${length}:${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
/** fingerprint(snapshot(model)), without copying a typed array */
function fingerprintOf(model) {
    const kind = kindOf(model);
    if (kind === 'value')
        return valueFingerprint(model.get());
    // (the items read in place, as snapshot copies them)
    if (kind === 'items')
        return itemsFingerprint(model, model.length);
    return fingerprint(snapshot(model));
}
function valueFingerprint(value) {
    // a number, a boolean: itself (not NaN, which equals nothing; 0 and -0 are the same state, as their texts were)
    if (typeof value === 'number' ? value === value : typeof value === 'boolean')
        return value;
    if (typeof value === 'string')
        return textFingerprint(value);
    if (ArrayBuffer.isView(value))
        return `a${value.byteLength}:${hashBytes(value)}`;
    const text = `${typeof value}:${String(value)}`;
    return text.length <= 64 ? text : `h${text.length}:${hash(text)}`;
}
/**
 * The state of a text: a number of 53 bits made of its length and of its two hashes (the ones of the long texts and
 * of the lists). Kept as texts, the states of a Str written at each cycle were compared one by one, text by text, at
 * each write (64 states: 2.7 -> 4.2 µs per write), and took 3.5 KB per model.
 */
function textFingerprint(text) {
    let a = 0x811c9dc5 ^ text.length;
    let b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
    }
    return (a >>> 0) * 2097152 + (b >>> 11);
}
function hashBytes(view) {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    let a = 0x811c9dc5;
    let b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < bytes.length; i++) {
        a = Math.imul(a ^ bytes[i], 0x01000193);
        b = Math.imul(b ^ bytes[i], 0x01000193) ^ (b >>> 15);
    }
    return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
/** 2 x 32 bits FNV-1a */
function hash(text) {
    let a = 0x811c9dc5;
    let b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
    }
    return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
function rebase(tracked, model) {
    if (mergesWithBase(model)) {
        const base = snapshot(model);
        setBase(tracked, base, fingerprint(base));
    }
    else
        setBase(tracked, NO_BASE, fingerprintOf(model));
}
// the base of a value or of a pointer: only its fingerprint is read (settledState merges lists and attributes)
const NO_BASE = Object.freeze({ kind: 'value', value: undefined });
function mergesWithBase(model) {
    const kind = kindOf(model);
    return kind === 'items' || kind === 'attributes';
}
/** the record of a model at its first change in the window: its state before the change */
function track(model) {
    if (mergesWithBase(model)) {
        const base = snapshot(model);
        return { at: Date.now(), base, baseFingerprint: fingerprint(base), rebase: false, known: undefined };
    }
    // (no copy of the value: a typed array was copied whole at its first change)
    return { at: Date.now(), base: NO_BASE, baseFingerprint: fingerprintOf(model), rebase: false, known: undefined };
}
/** base becomes the state the next changes start from; the one before stays a known state */
function setBase(tracked, base, baseFingerprint) {
    if (tracked.known === undefined && baseFingerprint !== tracked.baseFingerprint)
        tracked.known = [tracked.baseFingerprint];
    tracked.base = base;
    tracked.unplaced = undefined;
    tracked.baseFingerprint = baseFingerprint;
    tracked.rebase = false;
    addKnown(tracked, baseFingerprint);
}
function isKnown(tracked, state) {
    return tracked.known === undefined ? state === tracked.baseFingerprint : tracked.known.indexOf(state) >= 0;
}
/**
 * a list with a part only of what this program changed in it: its base, some of its pushes there and some of its removes
 * done, nothing else. The hub writes a list as it is when it comes to it, in the middle of a request too
 */
function isOwnState(tracked, theirs) {
    if (theirs.kind !== 'items' || tracked.base.kind !== 'items' || tracked.own === undefined || tracked.foreign === true)
        return false;
    const own = tracked.own;
    const base = tracked.base.items.filter((item) => own.last(item) === undefined);
    const rest = theirs.items.filter((item) => own.last(item) === undefined);
    if (base.length !== rest.length)
        return false;
    const { unplaced } = tracked;
    if (unplaced === undefined)
        return base.every((item, i) => item === rest[i]);
    // (the ones folded in the base are there, wherever; the others in their order)
    const there = new Set(rest);
    const placed = rest.filter((item) => !unplaced.has(item));
    return base.every((item) => there.has(item)) && base.filter((item) => !unplaced.has(item)).every((item, i) => item === placed[i]);
}
function addKnown(tracked, known) {
    const states = tracked.known;
    if (states === undefined) {
        if (known !== tracked.baseFingerprint)
            tracked.known = [tracked.baseFingerprint, known];
        return;
    }
    // the newest last. A few states: an array of their number, a new one at each (push makes room for 17 more at
    // the third state); once full (a value written at each cycle), the states are moved in place
    const at = states.indexOf(known);
    const last = states.length - 1;
    if (at === last)
        return;
    let from = at;
    if (at < 0) {
        if (states.length < MAX_KNOWN) {
            if (states.length < 16)
                tracked.known = states.concat([known]);
            else
                states.push(known);
            return;
        }
        // full: the oldest goes, the base is kept
        from = states[0] === tracked.baseFingerprint ? 1 : 0;
    }
    for (let i = from; i < last; i++)
        states[i] = states[i + 1];
    states[last] = known;
}
/**
 * the items of the hub (theirs), without the ones this program removed since
 * base, with the ones it added, each after the item before it in its list. own: what this program put in the list and
 * took out of it that the hub may have lost, whatever the base says
 */
function mergeItems(base, own, mine, theirs) {
    const inBase = new Set(base);
    const inMine = new Set(mine);
    const inTheirs = new Set(theirs);
    const kept = theirs.filter((item) => inMine.has(item) || !(inBase.has(item) || (own === null || own === void 0 ? void 0 : own.last(item)) === true));
    const keptSet = new Set(kept);
    // the items added by this program, by the item they follow (null : at the start)
    const added = new Map();
    let previous = null;
    for (const item of mine) {
        if (keptSet.has(item)) {
            previous = item;
            continue;
        }
        // removed by another program
        if (inTheirs.has(item) || (inBase.has(item) && (own === null || own === void 0 ? void 0 : own.last(item)) !== false))
            continue;
        const after = added.get(previous);
        if (after)
            after.push(item);
        else
            added.set(previous, [item]);
    }
    const result = [...(added.get(null) || [])];
    for (const item of kept) {
        result.push(item);
        const after = added.get(item);
        if (after) {
            result.push(...after);
            // an item twice in the list gets them once
            added.delete(item);
        }
    }
    return result;
}
/**
 * the list to have from the one of here (mine) and the one of the hub (theirs). known: theirs is a state this program
 * had; it is mine then, unless what differs is not all its own: with the order of the items
 */
function mergedList(tracked, base, mine, theirs, known) {
    if (known && tracked.foreign !== true)
        return mine;
    const items = mergeItems(base, tracked.own, mine.items, theirs);
    return known && sameItems(items, mine.items) ? mine : { kind: 'items', items };
}
/** a list of the hub without something this program sent since: an item it put in is not there, one it took out is */
function lacksSent(tracked, mine, theirs) {
    if (tracked.base.kind !== 'items' || tracked.own === undefined)
        return false;
    const { sent } = tracked.own;
    if (sent.size === 0)
        return false;
    const inMine = new Set(mine);
    const inTheirs = new Set(theirs);
    for (const [item, { out }] of sent)
        if (inTheirs.has(item) === out && inMine.has(item) !== out)
            return true;
    return false;
}
/** the same items, whatever their order */
function sameItems(a, b) {
    if (a.length !== b.length)
        return false;
    const items = new Set(a);
    return b.every((item) => items.has(item));
}
/** changes of a list by this program kept beside its base; past it, the ones the hub has for sure go in the base */
const MAX_OWN = 1024;
/** before: the record another connection had of the same model, begun before this one: its base comes first */
function startEarlier(tracked, before) {
    const states = (before.known || [before.baseFingerprint]).concat(tracked.known || [tracked.baseFingerprint]);
    tracked.at = before.at;
    if (before.foreign)
        tracked.foreign = true;
    if (!tracked.rebase && !before.rebase) {
        tracked.base = before.base;
        tracked.baseFingerprint = before.baseFingerprint;
        tracked.unplaced = before.unplaced;
    }
    tracked.known = [tracked.baseFingerprint];
    for (const state of states)
        addKnown(tracked, state);
    if (before.own !== undefined) {
        if (tracked.own === undefined)
            tracked.own = new OwnChanges_1.OwnChanges();
        tracked.own.follow(before.own);
    }
}
/** what this program changed in a list that the hub has for sure (sure) goes in the base */
function foldOwn(tracked, sure) {
    const own = tracked.own;
    if (own === undefined || tracked.base.kind !== 'items')
        return;
    const known = own.take(sure);
    if (known.size === 0)
        return;
    const items = new Set(tracked.base.items);
    const unplaced = tracked.unplaced || new Set();
    known.forEach(({ out }, item) => {
        if (out) {
            items.delete(item);
            unplaced.delete(item);
        }
        else {
            items.add(item);
            unplaced.add(item);
        }
    });
    tracked.base = { kind: 'items', items: Array.from(items) };
    tracked.unplaced = unplaced.size > 0 ? unplaced : undefined;
    if (own.size() === 0)
        tracked.own = undefined;
}
/**
 * What to take out of a list (theirs) and to push in it to have the items wanted; undefined when it takes more (an item
 * twice, another order, an item this program did not put after the ones of the hub in its own list, mine when given)
 */
function pushesAndRemoves(theirs, wanted, mine) {
    const inTheirs = new Set(theirs);
    const inWanted = new Set(wanted);
    if (inTheirs.size !== theirs.length || inWanted.size !== wanted.length)
        return undefined;
    const added = wanted.filter((item) => !inTheirs.has(item));
    const kept = theirs.filter((item) => inWanted.has(item));
    if (wanted.filter((item) => inTheirs.has(item)).some((item, i) => item !== kept[i]))
        return undefined;
    const addedSet = new Set(added);
    let seen = false;
    for (const item of mine || []) {
        if (addedSet.has(item))
            seen = true;
        else if (seen && inWanted.has(item))
            return undefined;
    }
    return { removed: theirs.filter((item) => !inWanted.has(item)), added };
}
/** the attributes of the hub (theirs), with the ones this program added, replaced or removed since base */
function mergeAttributes(base, mine, theirs) {
    const result = { ...theirs };
    const names = new Set([...Object.keys(base), ...Object.keys(mine)]);
    for (const name of names) {
        // not changed by this program, or changed by another one too
        if (mine[name] === base[name] || theirs[name] !== base[name])
            continue;
        if (mine[name] === undefined)
            delete result[name];
        else
            result[name] = mine[name];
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
    let proto = Object.getPrototypeOf(model);
    while (proto && !Object.prototype.hasOwnProperty.call(proto, '_get_fs_data'))
        proto = Object.getPrototypeOf(proto);
    return !!proto && !!proto.constructor && proto.constructor._constructorName === 'Model';
}
/** the request that creates it left and is not answered: it has a temporary id */
function isBeingCreated(model) {
    const id = model._server_id;
    return typeof id === 'number' && !!(id & 3) && FileSystem_1.FileSystem._tmp_objects[id] === model;
}
/** a model the hub gave an id */
function isOnHub(model) {
    const sid = model._server_id;
    return typeof sid === 'number' && FileSystem_1.FileSystem._models.get(sid) === model;
}
/**
 * runs fn, which puts a state back in a model (after a restart, over an answer of the hub): sent to the hub, and not
 * noted as changes of the program (HubConnection.noteOwn)
 */
function asPutBack(fn) {
    const before = puttingBack;
    puttingBack = true;
    try {
        fn();
    }
    finally {
        puttingBack = before;
    }
}
let puttingBack = false;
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
            state.items.forEach((item, i) => model.set_or_push(i, item));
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
    const roots = [];
    FileSystem_1.FileSystem.forEachModel((model) => {
        if (model == null)
            return;
        const sid = model._server_id;
        if (typeof sid !== 'number' || FileSystem_1.FileSystem._models.get(sid) !== model)
            return;
        if (!hasParentOnHub(model))
            roots.push(sid);
    });
    return roots;
}
function hasParentOnHub(model) {
    const par = model._par;
    for (const parent of Array.isArray(par) ? par : par !== undefined ? [par] : []) {
        if (parent &&
            typeof parent._server_id === 'number' &&
            FileSystem_1.FileSystem._models.get(parent._server_id) === parent) {
            return true;
        }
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
/**
 * the body of an error answer as text. With a binary or JSON answer asked (responseType arraybuffer) it comes as
 * bytes: a Buffer in Node, whose String() is its text, but an ArrayBuffer in a browser, whose String() is
 * "[object ArrayBuffer]": the 500 of the hub was taken for the error of a proxy (the batch sent again for ever
 * instead of dropped), and the reason of a 400 was not logged
 */
function errorText(data) {
    if (data == null)
        return '';
    if (typeof data === 'string')
        return data;
    try {
        const kind = Object.prototype.toString.call(data);
        if (kind === '[object ArrayBuffer]' || kind === '[object SharedArrayBuffer]') {
            return new TextDecoder().decode(new Uint8Array(data));
        }
        if (ArrayBuffer.isView(data)) {
            return new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        }
    }
    catch (error) {
        // no TextDecoder, bytes that are no text: as before
    }
    return String(data);
}
function classify(error) {
    var _a;
    const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    if (!status)
        return 'unreachable';
    const data = errorText(error.response.data);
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
    const headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    const value = headers && (typeof headers.get === 'function' ? headers.get('x-spinal-error') : headers['x-spinal-error']);
    return ((_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.status) === 503 && value === 'request_running';
}
/** the wait in ms a busy hub or proxy asks for (503 Retry-After in seconds), 0 when none (at most 5 minutes) */
function retryAfter(error) {
    var _a;
    const headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    const value = headers && (typeof headers.get === 'function' ? headers.get('retry-after') : headers['retry-after']);
    const s = Number(value);
    return Number.isFinite(s) && s > 0 ? Math.min(s, 300) * 1000 : 0;
}
function describe(error) {
    var _a;
    const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    if (status) {
        // the reason the hub gives for a malformed request, not the html page of a proxy
        const data = errorText(error.response.data);
        return status === 400 && data.length < 200 && !/</.test(data) ? `HTTP 400 ${data}` : `HTTP ${status}`;
    }
    if (isTimeout(error))
        return 'timeout';
    return (error === null || error === void 0 ? void 0 : error.code) || (error === null || error === void 0 ? void 0 : error.message) || String(error);
}
function isTimeout(error) {
    return !(error === null || error === void 0 ? void 0 : error.response) && ((error === null || error === void 0 ? void 0 : error.code) === 'ECONNABORTED' || (error === null || error === void 0 ? void 0 : error.code) === 'ETIMEDOUT');
}
function kb(length) {
    return `${(length / 1000).toFixed(1)} KB`;
}
// number of arguments of each command, in their order in the body
const ARGUMENTS = {
    C: 2, N: 2, L: 2, U: 2, R: 2, T: 2, l: 2, r: 2, h: 4, s: 1, S: 1, E: 0,
};
/** the loads of a batch the hub refused fail */
function failLoads(batch) {
    for (const nb of loadCallbacks(batch)) {
        const callback = FileSystem_1.FileSystem._callbacks[nb];
        if (typeof callback !== 'function')
            continue;
        delete FileSystem_1.FileSystem._callbacks[nb];
        safely(() => callback(undefined, true), 'a load callback');
    }
}
/** the callbacks of the loads of a batch : L n path, l n id, r id n */
function loadCallbacks(batch) {
    return Array.from(loadsOf(batch).keys());
}
/** the loads of a batch, by their callback */
function loadsOf(batch) {
    const words = batch.split(' ');
    const loads = new Map();
    for (let i = 0; i < words.length;) {
        const word = words[i];
        if (!Object.prototype.hasOwnProperty.call(ARGUMENTS, word)) {
            i++;
            continue;
        }
        const end = i + 1 + ARGUMENTS[word];
        if (word === 'L' || word === 'l' || word === 'r') {
            loads.set(Number(words[word === 'r' ? i + 2 : i + 1]), `${words.slice(i, end).join(' ')} `);
        }
        i = end;
    }
    return loads;
}
/** a model whose creation the hub refused : it gets a new temporary id, and an N, when written next */
function forget(model) {
    const tmp = model._server_id;
    if (tmp == null || !(tmp & 3) || FileSystem_1.FileSystem._tmp_objects[tmp] !== model)
        return;
    delete FileSystem_1.FileSystem._tmp_objects[tmp];
    delete FileSystem_1.FileSystem._ptr_to_update[tmp];
    delete FileSystem_1.FileSystem._files_to_upload[tmp];
    model._server_id = undefined;
}
/** a changed model leaves as it is, whatever waits of its changes */
function writeWhole(model) {
    if (kindOf(model) === 'items')
        model._merge_ops = null;
    else if (typeof model._added === 'number')
        model._added = null;
    FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
}
/** ms, without keeping a Node process alive */
function pause(ms) {
    return new Promise((resolve) => { var _a, _b; return (_b = (_a = setTimeout(resolve, ms)).unref) === null || _b === void 0 ? void 0 : _b.call(_a); });
}
function safely(fn, what) {
    try {
        fn();
    }
    catch (error) {
        console.error(`[hub] error in ${what}`, error);
    }
}
function seconds(ms) {
    return `${(ms / 1000).toFixed(1)}s`;
}
//# sourceMappingURL=HubConnection.js.map