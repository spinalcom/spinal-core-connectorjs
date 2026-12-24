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
const getUrlPath_1 = require("../Utils/getUrlPath");
const waitTimeout_1 = require("../Utils/waitTimeout");
const FileSystem_1 = require("./FileSystem");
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
        // the hub numbers the requests (PowerBy feature request-ids): the number of the last request of the session
        this.hubNumbersRequests = false;
        this.requestSession = undefined;
        this.requestNumber = 0;
        const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port);
        this.hubUrl = url.slice(0, url.length - FileSystem_1.FileSystem.url_com.length);
        hubsUsed.add(this.hubUrl);
        if (isOpenSession(fs._session_num)) {
            this.state = 'connected';
            this.sessionsOpened = 1;
            // once the FileSystem holds this connection (it is built in its constructor)
            if (this.modelsLeft())
                queueMicrotask(() => {
                    if (!this.closed && !this.resyncing && !this.reopening)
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
    /** true while the hub does not answer : see defer */
    isDeferring() {
        return this.deferring;
    }
    /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
    hasUnsavedChanges() {
        if (this.closed)
            return false;
        return this.changesInFlight > 0 || (this.unanswered !== null && this.unanswered.written > 0);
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
    /** no request leaves anymore and the long poll never resolves */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        if (this.retryTimer)
            clearTimeout(this.retryTimer);
        if (this.probeTimer)
            clearTimeout(this.probeTimer);
        this.inFlight.forEach((controller) => controller.abort());
        this.setState('closed');
        HubConnection.handOver(this);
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
            if (other === closing || other.closed || other.hubUrl !== closing.hubUrl)
                continue;
            other.followModelsLeft();
            return;
        }
        modelsLeftBy = closing.hubUrl;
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
        if (!(this.loadBackWanted || modelsLeftBy === this.hubUrl) || FileSystem_1.FileSystem._models.count() === 0)
            return false;
        if (hubsUsed.size === 1)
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
        const written = changes ? changes.cre + changes.mod : '';
        // the hub follows the models this session creates or changes
        if (written.length > 0)
            this.followsModels = true;
        if (!this.unanswered && written.length === 0 && fs._data_to_send.length === 0 && this.pendingLoads.length === 0) {
            return;
        }
        // a session is being opened, the data leaves with it
        if (fs._session_num === OPENING_SESSION)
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
            : !opening && this.hubNumbersRequests
                ? { session, number: this.nextRequestNumber(session) }
                : undefined;
        if (numberedAgain)
            protectFrom = resent.protectFrom;
        const queued = alone ? resent.batch : fs._data_to_send;
        fs._data_to_send = fs._data_to_send.slice(queued.length);
        const batch = written + queued;
        let loads = opening || alone ? '' : this.pendingLoads;
        if (!opening && !alone)
            this.pendingLoads = '';
        if (numberedAgain && resent.loads) {
            // given back to pendingLoads when the first copy failed
            loads = resent.loads;
            if (this.pendingLoads.startsWith(loads))
                this.pendingLoads = this.pendingLoads.slice(loads.length);
        }
        const body = opening ? `${batch}E ` : `s ${session} ${batch}${loads}E `;
        if (opening)
            fs._session_num = OPENING_SESSION;
        if (FileSystem_1.FileSystem._disp)
            console.log('sent ->', body);
        const attempt = {
            batch,
            written: resent ? resent.written : written.length,
            registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
            timeout: resent ? resent.timeout : FileSystem_1.FileSystem.send_timeout > 0 ? Math.max(FileSystem_1.FileSystem.send_timeout, this.sendTimeout) : 0,
            tooLarge: resent !== null && resent.tooLarge,
            request,
            loads,
            protectFrom,
        };
        const carriesChanges = attempt.written > 0;
        if (carriesChanges)
            this.changesInFlight++;
        let responseText;
        try {
            responseText = await this.request('post', '', body, attempt.timeout, request && request.number, opening && FileSystem_1.FileSystem.stuck_request_timeout > 0 && opensOnly(written, queued) &&
                !(this.openingIdled && hasLoads(queued))
                ? FileSystem_1.FileSystem.stuck_request_timeout
                : 0);
        }
        catch (error) {
            if (opening && (error === null || error === void 0 ? void 0 : error.idle))
                this.openingIdled = true;
            if (carriesChanges)
                this.changesInFlight--;
            this.pendingLoads = loads + this.pendingLoads;
            if (opening)
                fs._session_num = NO_SESSION;
            this.onSendFailed(error, opening, session, attempt);
            return;
        }
        if (carriesChanges)
            this.changesInFlight--;
        this.onHubAnswered();
        this.applyResponse(responseText, protectFrom);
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
        if (this.modelsLeft())
            void this.resync(this.generation, 'left');
        else
            this.setState('connected');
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
            // the first long poll of a session confirms 0 (nothing received yet) to a hub that numbers its answers
            const ack = this.pollAck && this.pollAck.session === session ? this.pollAck.number : this.hubNumbersPolls ? '0' : undefined;
            try {
                this.lastPollNumber = undefined;
                const data = await this.request('get', `?s=${session}${ack === undefined ? '' : `&ack=${ack}`}`, undefined, FileSystem_1.FileSystem.poll_timeout, undefined, this.hubNumbersPolls && FileSystem_1.FileSystem.poll_idle_timeout > 0 ? FileSystem_1.FileSystem.poll_idle_timeout : 0);
                const number = this.lastPollNumber;
                if (number !== undefined && /^\d+$/.test(number)) {
                    this.hubNumbersPolls = true;
                    this.pollAck = { session, number };
                }
                this.onHubAnswered();
                return data;
            }
            catch (error) {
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
                        // time it marks it down: the session is often still there. A new one sent again the changes of the last
                        // seconds (undoing newer changes of other programs) and loaded back every model, for nothing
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
    }
    applyResponse(responseText, protectFrom) {
        // the models changed locally after the batch left : the answer brings
        // their state from before the change, they get their local state back
        const changed = protectFrom === undefined ? [] : this.changedSince(protectFrom);
        const states = changed.map(snapshot);
        this.fs.send_data_eval(responseText, () => {
            changed.forEach((model, i) => safely(() => restoreState(model, states[i]), 'restoring a local change'));
        });
        // the hub had the changes made before the batch left when it answered
        if (protectFrom !== undefined) {
            for (const [model, tick] of this.localChanges) {
                if (tick <= protectFrom)
                    this.localChanges.delete(model);
            }
        }
    }
    changedSince(tick) {
        const changed = [];
        for (const [model, at] of this.localChanges)
            if (at > tick)
                changed.push(model);
        return changed;
    }
    onSendFailed(error, opening, session, attempt) {
        const fs = this.fs;
        const kind = classify(error);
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
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
            return;
        }
        if (kind !== 'unreachable' && !FileSystem_1.FileSystem.auto_reconnect)
            return this.giveUp(4);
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
                const answer = await this.request('post', '', `U ${this.userid} ${this.password} S ${this.fs._num_inst} E `, FileSystem_1.FileSystem.send_timeout, undefined, 
                // run twice it only opens a second session: given up when its connection died without a reset
                FileSystem_1.FileSystem.stuck_request_timeout);
                this.onHubAnswered();
                this.fs.send_data_eval(answer);
                if (isOpenSession(this.fs._session_num))
                    break;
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
        this.replayRecentChanges();
        this.sessionOpened(changedMeanwhile);
        await this.resync(generation);
    }
    /**
     * A restarting hub drops the changes it received during its last seconds,
     * although it acknowledged them. Sends again the state of the models this
     * program changed shortly before the hub stopped answering : a write carries
     * the whole state of its model, and the memory has the changes the other
     * programs made until then. Only the changes of this program : sending again
     * a state it got from the hub could undo a change made since the restart.
     */
    replayRecentChanges() {
        if (FileSystem_1.FileSystem.replay_window <= 0)
            return;
        // from the last answer of the dropped session, however long the outage was
        const since = (this.droppedSessionAnsweredAt || Date.now()) - FileSystem_1.FileSystem.replay_window;
        let replayed = 0;
        for (const [model, at] of this.recentChanges) {
            if (at < since)
                continue;
            FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
            replayed++;
        }
        if (replayed > 0) {
            console.log(`[hub] sending again ${replayed} models changed shortly before the hub restarted`);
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
        if (modelsLeftBy === this.hubUrl)
            modelsLeftBy = undefined;
        this.setState('resyncing');
        const roots = collectRoots();
        // loaded back: the hub follows them for this session
        if (roots.length > 0 || FileSystem_1.FileSystem._type_callbacks.length > 0)
            this.followsModels = true;
        console.log(why === 'left'
            ? `[hub] loading back ${roots.length} models in memory that a closed connection to this hub had loaded, to follow their changes...`
            : `[hub] loading back ${roots.length} models to follow their changes again...`);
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
        if (generation !== this.generation || this.closed)
            return;
        // the subscriptions to every model of a type belong to the session too
        const types = {};
        for (const [type] of FileSystem_1.FileSystem._type_callbacks)
            types[type] = true;
        for (const type in types)
            this.pendingLoads += `R 0 ${type} `;
        if (this.pendingLoads.length > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        this.resyncing = false;
        this.localChanges.clear();
        this.lastResync = {
            at: Date.now(),
            durationMs: Date.now() - startedAt,
            reloaded: roots.length,
            missing: missing.length,
        };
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
            FileSystem_1.FileSystem._callbacks[nb] = (model, isError) => {
                delete FileSystem_1.FileSystem._callbacks[nb];
                resolve(!isError && model != null);
            };
            commands += `l ${nb} ${id} `;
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
        this.openingIdled = false;
        this.loginDelay = 0;
        this.sessionsOpened++;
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
    async request(method, query, body, timeout, requestNumber, idleAbort = 0) {
        var _a, _b;
        const fs = this.fs;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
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
            // the hub logs the old connectors (FileSystem.CONNECTOR)
            const inUrl = method === 'post' && FileSystem_1.FileSystem._connector_in_url();
            const params = [];
            if (inUrl)
                params.push(`connector=${encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR)}`);
            // the number of the request (request-ids), in the URL from another origin (no preflight)
            if (inUrl && requestNumber !== undefined)
                params.push(`request=${requestNumber}`);
            const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, params.length ? `${query}${query ? '&' : '?'}${params.join('&')}` : query);
            const config = {
                timeout,
                signal: controller === null || controller === void 0 ? void 0 : controller.signal,
                // the hub answers with javascript, never parse it as json
                responseType: 'text',
            };
            const post = (signal, progress) => fs._axiosInst.post(url, body, {
                ...config,
                signal,
                // no upload listener from another origin: it makes the request need a CORS preflight (XHR), which the hubs
                // before 4.2.14 refuse (the page could not connect at all) and which costs a round trip on the others
                ...(progress ? { ...(inUrl ? {} : { onUploadProgress: progress }), onDownloadProgress: progress } : {}),
                headers: {
                    'Content-Type': 'text/plain',
                    authorization: fs._accessToken,
                    ...(inUrl ? {} : { 'X-Spinal-Connector': FileSystem_1.FileSystem.CONNECTOR }),
                    ...(requestNumber !== undefined && !inUrl ? { 'X-Spinal-Request': String(requestNumber) } : {}),
                },
            });
            const response = method === 'post'
                ? requestNumber !== undefined && FileSystem_1.FileSystem.stuck_request_timeout > 0 && controller
                    ? await this.postWithCopies(post, controller)
                    : await post(controller === null || controller === void 0 ? void 0 : controller.signal, moved)
                : await fs._axiosInst.get(url, { ...config, ...(moved ? { onDownloadProgress: moved } : {}) });
            // the features of the hub, after its version in PowerBy ("SpinalHub v4.2.18 (request-ids)")
            const powerBy = (_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby;
            if (typeof powerBy === 'string')
                this.hubNumbersRequests = /[(,\s]request-ids[,)\s]/.test(powerBy);
            if (method === 'get') {
                const number = (_b = response.headers) === null || _b === void 0 ? void 0 : _b['x-spinal-poll'];
                this.lastPollNumber = number == null ? undefined : String(number);
            }
            return typeof response.data === 'string' ? response.data : '';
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
                if (this.closed)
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
/** the local state of a model, holding its sub models by reference */
function snapshot(model) {
    // Val, Str, Bool and the typed arrays
    if ('_data' in model) {
        const value = model.get();
        return { kind: 'value', value: ArrayBuffer.isView(value) ? value.slice() : value };
    }
    if (typeof model.set_or_push === 'function') {
        const items = [];
        for (let i = 0; i < model.length; i++)
            items.push(model[i]);
        return { kind: 'items', items };
    }
    if (model.data && 'value' in model.data) {
        return { kind: 'pointer', value: model.data.value, model: model.data.model };
    }
    const attributes = {};
    for (const name of model._attribute_names)
        attributes[name] = model[name];
    return { kind: 'attributes', attributes };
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
    for (const parent of model._parents || []) {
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
function classify(error) {
    var _a;
    const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    if (!status)
        return 'unreachable';
    const data = String(error.response.data);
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
/** the wait in ms a busy hub or proxy asks for (503 Retry-After in seconds), 0 when none (at most 5 minutes) */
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
        const data = String(error.response.data);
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
    const words = batch.split(' ');
    const callbacks = [];
    for (let i = 0; i < words.length;) {
        const word = words[i];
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
    const tmp = model._server_id;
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
        console.error(`[hub] error in ${what}`, error);
    }
}
function seconds(ms) {
    return `${(ms / 1000).toFixed(1)}s`;
}
//# sourceMappingURL=HubConnection.js.map