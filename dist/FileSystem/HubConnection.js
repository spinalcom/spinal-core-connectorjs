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
exports.wroteAttributes = wroteAttributes;
exports.brokenOff = brokenOff;
exports.lostOf = lostOf;
exports.errorText = errorText;
exports.classify = classify;
exports.describe = describe;
const getUrlPath_1 = require("../Utils/getUrlPath");
const waitTimeout_1 = require("../Utils/waitTimeout");
const ModelProcessManager_1 = require("../ModelProcessManager");
const FileSystem_1 = require("./FileSystem");
const HubCommands_1 = require("./HubCommands");
const HubAnswer_1 = require("./HubAnswer");
const ChangeOrder_1 = require("./ChangeOrder");
const OwnAdds_1 = require("./OwnAdds");
const OwnChanges_1 = require("./OwnChanges");
const ResyncCheck_1 = require("./ResyncCheck");
const ResyncHash_1 = require("./ResyncHash");
const HubRefusedError_1 = require("./HubRefusedError");
const HubList_1 = require("./HubList");
const HubLedger_1 = require("./HubLedger");
// values of FileSystem._session_num before the hub gave a session
/** a whole list asked again (Z) that did not come is asked again after that long, doubled each time */
const LIST_ASK_AGAIN = 5000;
/** ... that many times */
const LIST_ASK_TRIES = 6;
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
 * another may name other models there), as before 2026-12-24. The hubs of a pair are one hub: same models, same ids
 */
const hubsUsed = [];
const lefts = new Set();
/** the others wait for that question so long at most (ms), the check that the hub answers them included */
const ASK_LIMIT = 2000;
const CHECK_LIMIT = 500;
// ms, a round of the hub (500) and the way to here
const ROUND_LIMIT = 800;
/** ... or, for the models a connection that closed created: they would be there twice */
const RUNNING_LIMIT = 10000;
/** its answer is on its way most of the time: not asked before */
const ASK_AFTER = 100;
/** the hub keeps the answer of a numbered request 300 s: after that, not run and forgotten look the same */
const ANSWER_KEPT = 240000;
/** a clock that a change of the time of the machine does not move (it may stop while the machine sleeps) */
const steadyNow = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
/** the hub may have forgotten the answer of this request. When the two clocks do not agree, nobody knows: it may */
const isOld = ({ at, steadyAt }) => {
    const age = Date.now() - at;
    return !(age < ANSWER_KEPT && Math.abs(age - (steadyNow() - steadyAt)) < 5000);
};
/** the state of the hub is asked so many times (HubConnection.readHeld): about 6 s of errors */
const READ_TRIES = 5;
/** the load of no model that the question carries: its answer says that the request did not run, and will not */
const NEVER_RAN = 0x7fffffff;
/**
 * the changed models connections left, or a request was refused for, until the hub has them. They leave in requests of their own, so many at most in
 * one, not before a date (HubConnection.leftTurn), and are given up after APART_TRIES without an answer: about 30 s of
 * errors, or 3 requests without a byte for 2 s (they count for 3: the others wait meanwhile). by: the connection
 * they were changed through: still open, they are tried again as long as it takes, every KEPT_WAIT then. Refused alone by a
 * 403 (refusals), until REFUSED_TRIES
 */
const apart = new Map();
const APART_TRIES = 8;
const APART_WAIT = 5000;
const KEPT_WAIT = 30000;
/** a change refused alone by a 403 that many times, 5 min at least, is given up: what forbids it is no passing fault */
const REFUSED_TRIES = 10;
/**
 * requests with changes refused by a 403 in a row, none taken, and as many as cutting one in two down to one change takes:
 * one is tried for all from then on, every KEPT_WAIT
 */
const ALL_REFUSED = 3;
/** the same for the changes of the nodes of a graph, by command (Unanswered.nodeOps) */
const nodesRefusals = new WeakMap();
/** new sessions in a row because the hub said request_late, before what it says it of is dropped */
const LATE_TRIES = 3;
/** ... in a row: less than that long (ms) after the one before */
const LATE_WITHIN = 60000;
let severalHubsSaid = false;
// http errors in a row before the hub is asked whether it still knows the session
const MAX_HTTP_ERRORS = 3;
// http errors for this long while the hub cannot be asked (a proxy answers its own errors to every request): the
// session is considered lost (a proxy that would hide the hub's refusal)
const MAX_HTTP_ERRORS_MS = 5 * 60000;
/** the hub names it while the mode of its rights refuses something ('rights': it knows them, and may only observe) */
const RIGHTS_ENFORCED = 'rights-enforced';
// a long outage logs once every LOG_INTERVAL ms
const LOG_INTERVAL = 30000;
// how long the first question to the hubs of a list waits for them, and between two rounds of questions (HubList):
// doubled at each round up to SEARCH_MAX, then up to reconnect_max_delay once none writes for SEARCH_LONG
const SEARCH_FIRST = 250;
const SEARCH_MAX = 2000;
const SEARCH_LONG = 60000;
// what a hub killed lost was answered less than that long before (ms): it writes its database every 500 ms
const LOST_AT_MOST = 3000;
// answered longer than that before (ms): the hub has it, whatever its receipt says (freed by the garbage collector of
// the hub, in a program that changed nothing since)
const SURELY_WRITTEN = 60000;
// the hub writes its changes in blocks of 500 models, the new models (the receipts too) before the changed ones: from
// that many in the last requests on, it may have been killed between two blocks, with receipts of changes it lost
const SEVERAL_BLOCKS = 400;
// the values read to tell whether a request ran, at most (readWhatRan)
const READ_AT_MOST = 20;
// the new nodes asked at a time (readNodes)
const READ_NODES = 2000;
// a new session refused within that long (ms) after it was opened, twice in a row: the next one waits, longer each time
const REFUSED_AT_ONCE = 1000;
// the recent changes older than the replay window are forgotten at most every FORGET_INTERVAL ms
const FORGET_INTERVAL = 1000;
// the states of a model kept by Tracked.known
const MAX_KNOWN = 64;
// a batch the hub did not answer, sent again before anything else : it is the start of fs._data_to_send,
// what waits for the hub
/** a request carrying changed models : written in text (written), or in binary / JSON (writer) */
const carriesChanges = (u) => u.written > 0 || (u.writer !== undefined && u.writer.size() > 0);
/** the attributes requests wrote, the last one of each name */
function attributesOf(asked) {
    const all = asked.map(({ state }) => state).filter((state) => state.kind === 'attributes');
    return all.length === 0 ? undefined : { kind: 'attributes', attributes: Object.assign({}, ...all.map((state) => state.attributes)) };
}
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
        /** the hubs of the list are being asked which one writes: nothing else leaves meanwhile. Gives whether it moved */
        this.searching = null;
        /** the hub that writes was looked for once (a program given several addresses: before its first request) */
        this.located = false;
        /** ends the questions on their way when the connection closes */
        this.looking = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
        /** the program was told that it has two accounts on a hub that enforces rights (warnAccounts) */
        this.rightsSaid = false;
        /** times the connection went on with another hub of the pair */
        this.switches = 0;
        this.lastSwitch = null;
        /** the hub is asked now and then whether it still writes (watchHub), and when it last answered anything */
        this.watchTimer = null;
        this.seenAt = Date.now();
        this.missedLooks = 0;
        /** what was sent to a hub that has a pair, for the one that may take over */
        this.ledger = new HubLedger_1.HubLedger();
        /** the models written in part in this session: what they hold is made, they are not written (holdersWait) */
        this.partly = new Set();
        this.supplying = null;
        this.sessionTerm = 0;
        // current wait between two attempts, 0 while the hub answers
        this.retryDelay = 0;
        /** when the last new session was opened, and how many in a row were refused at once */
        this.reopenedAt = -REFUSED_AT_ONCE;
        this.refusedAtOnce = 0;
        /** sessions left in a row because the hub said request_late of a request still waited for (onLate) */
        this.lateSessions = 0;
        /** the models whose changes were dropped for it: dropped at once when it is said of them again, the others have tries of their own */
        this.lateDropped = new WeakSet();
        this.lateAt = 0;
        /** the requests with changes the hub took through this connection */
        this.changesTaken = 0;
        /** those a proxy refused in a row (403), none taken meanwhile; fresh: the ones that carried changes just made */
        this.refusedInRow = { all: 0, fresh: 0, most: ALL_REFUSED };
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
        this.order = new ChangeOrder_1.ChangeOrder(
        // (a model changed locally that waits for a next request; one held waits for what the hub gives)
        (model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id) && !this.waitsForHub(model));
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
        /** the models whose changes were given up: they take the state of the hub back (readHeld) */
        this.toRead = new Set();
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
        /** the held models wait for what the pushes tell of them: see heldTold */
        this.waitsTold = false;
        /** counts the comparisons (readHeld) */
        this.turn = 0;
        /** the state of the ones an answer changes, before it, while it is applied */
        this.before = new Map();
        /** what requests that may have run made, in their order, to be found in what the hub sends: see recognize */
        this.remade = [];
        /**
         * what requests without an answer wrote in the lists and the models left out of them (leaveOutLists), until the state
         * of the hub is there (settle): several requests when the session was lost again before
         */
        this.leftOut = new Map();
        /** the hub did not restart since the requests compared now were sent: it knew their session when it said request_late */
        this.sameRun = false;
        /** the lists they changed on their version, and the models they created */
        this.leftDeltas = [];
        /** see applyHere */
        this.restoring = false;
        /** the largest id this program knew when its session was dropped: see madeSince */
        this.lastKnownId = 0;
        /** the last id the hub gave to a model of this program in this session, 0: none yet */
        this.lastCreatedId = 0;
        this.settled = { replayed: 0, merged: 0, kept: 0 };
        /** what was added in a request without an answer, when nothing told yet whether the hub ran it (settleAdds) */
        this.doubts = new Map();
        /** the requests without an answer known to have run (true) or not (HubConnection.batches) */
        this.fates = new Map();
        // the loads of the resync : they end the next batch, after every change made
        // before it leaves, so that the state the hub answers with includes them
        this.pendingLoads = '';
        /**
         * the loads and the reads of the program a hub answered, whose data did not come: it comes by the long poll of the
         * session (load_channel), and not at all when that session is lost. Asked again in the next one (askAgain)
         */
        this.asked = new Map();
        // while the hub does not answer, the changed models stay in
        // FileSystem._objects_to_send (only their last state will be sent) and what
        // the program asks waits here, to be sent after them
        this.deferring = false;
        /** open, its requests fail and another connection sends in its place (waitsForOther), until the hub answers one */
        this.steppedBack = false;
        /** the empty request that learns what the hub is, for a connection given its session (see learnHub), is on its way */
        this.learning = false;
        /** the hub answered a request of this connection (it then said what it is, as far as it says it) */
        this.hubSeen = false;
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
        // the lists a change of the hub could not be applied to (list-delta), asked again whole: when, in which session
        this.staleLists = new Map();
        /** whole lists asked again since the start (a change of the hub that could not be applied) */
        this.listsAskedAgain = 0;
        this.applyAside = (model, calls) => FileSystem_1.FileSystem._apply_from_hub(() => calls.forEach(([method, args]) => {
            // (a change of a list kept aside that does not apply to the list as it is now: the whole list is asked)
            if (model[method](...args.map(standsFor)) === false && method === '_list_splice')
                this.listStale(model._server_id);
        }));
        const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port);
        this.hubUrl = url.slice(0, url.length - FileSystem_1.FileSystem.url_com.length);
        this.hubs = fs._hub_list || new HubList_1.HubList({ protocol: fs._protocol, url: fs._url, port: String(fs._port) }, [], false);
        if (!hubsUsed.some((other) => other.sameHub(this)))
            hubsUsed.push(this);
        if (isOpenSession(fs._session_num)) {
            this.state = 'connected';
            this.sessionsOpened = 1;
            // once the FileSystem holds this connection (it is built in its constructor)
            if (this.modelsLeft() || this.leftHere().length > 0)
                queueMicrotask(() => {
                    if (this.closed || this.resyncing || this.reopening || this.takeLeft())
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
            hubs: this.hubs.all().map(HubList_1.addressText),
            term: this.hubs.term,
            switches: this.switches,
            lastSwitch: this.lastSwitch,
        };
    }
    /** both talk to the same hub, or to hubs of the same pair */
    sameHub(other) {
        return other === this || other.hubUrl === this.hubUrl || (this.hubs.follows && this.hubs.all().some((address) => other.hubs.has(address)));
    }
    /** the account of the connection, undefined when it was given a session */
    account() {
        return this.userid == null || this.userid === '' ? undefined : String(this.userid);
    }
    /** another open connection to this hub, of another account */
    otherAccount() {
        const mine = this.account();
        if (mine === undefined || FileSystem_1.FileSystem.several_accounts === 'allow')
            return undefined;
        return FileSystem_1.FileSystem._open_hubs().find((other) => {
            const theirs = other === this || other.closed || other.account === undefined ? undefined : other.account();
            return theirs !== undefined && theirs !== mine && other.sameHub(this);
        });
    }
    /**
     * The models in memory are one table for the program: a second connection to a hub that enforces rights, with another
     * account, would be given what the first one loaded, and the other way round. The one made last is closed, whichever
     * the hub answered first, before anything it loads is in memory (FileSystem.several_accounts). What it asked fails
     * as refused. True: this one was closed
     */
    refuseAccount(asked) {
        if (!this.fs._hub_has(RIGHTS_ENFORCED))
            return false;
        const other = this.otherAccount();
        if (other === undefined)
            return false;
        if (other.fs._num_inst > this.fs._num_inst) {
            other.closeRefused('');
            return this.refuseAccount(asked);
        }
        this.closeRefused(asked);
        return true;
    }
    closeRefused(asked) {
        const message = 'this program has a connection to the same hub with another account. The models in memory are shared by the connections of a program, and this hub enforces rights: what one account may read would be given to the other. Connection closed. Use one account per program, or set FileSystem.several_accounts to allow when both may read the same things';
        this.lastError = { at: Date.now(), message };
        console.error(`[hub] ${this.hubUrl}: ${message}`);
        const waiting = asked + this.fs._data_to_send + this.deferred;
        // (it loaded nothing: no model to hand over)
        this.followsModels = false;
        this.fs.close();
        failLoads(waiting, HubRefusedError_1.HUB_REFUSED);
    }
    /** the hub enforces rights since a restart or a change of its mode, two accounts share the models in memory: said once */
    warnAccounts() {
        if (this.rightsSaid || this.closed || this.sessionsOpened === 0 || !this.fs._hub_has(RIGHTS_ENFORCED))
            return;
        const other = this.otherAccount();
        if (other === undefined || other.sessionsOpened === 0)
            return;
        this.rightsSaid = other.rightsSaid = true;
        console.warn(`[hub] ${this.hubUrl} enforces rights now, and this program is connected to it with two accounts that share the models in memory: what one may read is given to the other. Use one account per program: the second connection is refused at the next start`);
    }
    /** what is sent is kept with a proof of what the hub did (HubLedger): the hub is one of a pair */
    keepsLedger() {
        if (FileSystem_1.FileSystem.answer_format === 'javascript' || !(FileSystem_1.FileSystem.replay_window > 0))
            return false;
        return this.hubs.paired || (FileSystem_1.FileSystem.receipts === 'always' && this.fs._hub_reads_commands() && this.fs._hub_keeps_session_models());
    }
    /** the hub answers a creation of the ledger, no model of the program */
    receiptMade(tmp, id) {
        return this.ledger.made(tmp, id);
    }
    /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
    writesCommands() {
        return !this.commandsRefused && this.fs._hub_reads_commands() && isOpenSession(this.fs._session_num);
    }
    /**
     * the changes of the lists made here can be written as such (D): the hub follows the versions of the lists
     * (FileSystem._hub_list_delta) and takes binary or JSON commands
     */
    writesListChanges() {
        return FileSystem_1.FileSystem._list_delta_send && this.writesCommands();
    }
    /**
     * A change of the list id sent by the hub could not be applied (the list is not at the version the change was made
     * on): the hub is asked for the whole list (Z), which comes through the long poll; asked again when it does not.
     * true: asked now; false: it is asked already (and has not come), or cannot be
     */
    listStale(id) {
        const session = this.fs._session_num;
        if (this.closed || !isOpenSession(session))
            return false;
        const known = this.staleLists.get(id);
        if (known !== undefined && known.session === session)
            return false;
        this.staleLists.set(id, { session, at: Date.now(), wait: LIST_ASK_AGAIN, tries: 1 });
        this.listsAskedAgain++;
        this.fs.send(`Z ${id} `, true);
        this.watchStaleLists();
        return true;
    }
    /** the hub sent the list id whole */
    listWhole(id) {
        if (this.staleLists.size > 0)
            this.staleLists.delete(id);
    }
    watchStaleLists() {
        var _a, _b;
        if (this.staleTimer !== undefined || this.staleLists.size === 0 || this.closed)
            return;
        this.staleTimer = setTimeout(() => {
            this.staleTimer = undefined;
            const session = this.fs._session_num;
            const now = Date.now();
            for (const [id, entry] of this.staleLists) {
                // (a new session loads its models again; a list that never comes is one the hub has no more)
                if (entry.session !== session || entry.tries >= LIST_ASK_TRIES)
                    this.staleLists.delete(id);
                else if (now - entry.at >= entry.wait && !this.deferring) {
                    entry.at = now;
                    entry.wait *= 2;
                    entry.tries++;
                    this.fs.send(`Z ${id} `, true);
                    // (a node of a graph counts the whole nodes that are to come)
                    if (FileSystem_1.FileSystem._graph !== undefined)
                        FileSystem_1.FileSystem._graph.askedAgain(this.fs, id);
                }
            }
            this.watchStaleLists();
        }, 1000);
        (_b = (_a = this.staleTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
    /**
     * The text of a batch written in binary or JSON, to send it in text. The changes of lists made on a version (D) are
     * not in it: sent again another way, in another session, they could be made twice or on another list. These lists
     * are written again, whole, as they are by then
     */
    textOf(writer) {
        const text = writer.toText();
        this.writeListsAgain(writer.changedLists);
        return text;
    }
    writeListsAgain(lists) {
        for (const list of lists) {
            list._merge_ops = null;
            list._mb = undefined;
            if (list._lv !== undefined && list._lv < 0)
                list._lv = undefined;
            FileSystem_1.FileSystem._objects_to_send.set(list.model_id, list);
        }
        lists.length = 0;
    }
    /**
     * makes the list of the ledger, once per session (HubLedger). false: the hub did not answer, the request that needs
     * it waits too; a hub that answers and makes none: the request goes without
     */
    supplyLedger(session) {
        if (this.supplying === null)
            this.supplying = this.makeList(session).finally(() => (this.supplying = null));
        return this.supplying;
    }
    /** a model of a request, or of one before in this session, was too large for it: what it holds is made, not linked */
    holdersWait(changes) {
        if (this.partlyIn !== this.fs._session_num)
            this.partly.clear();
        this.partlyIn = this.fs._session_num;
        if (changes) {
            for (const model of changes.taken)
                this.partly.delete(model);
            for (const model of changes.later)
                this.partly.add(model);
        }
        return this.partly.size > 0;
    }
    async makeList(session) {
        const text = this.ledger.supply(() => FileSystem_1.FileSystem._get_new_tmp_server_id());
        if (text === '')
            return true;
        try {
            const read = (0, HubLedger_1.readAside)(await this.request('post', '', `s ${session} ${text}E `, FileSystem_1.FileSystem.send_timeout, undefined, undefined, FileSystem_1.FileSystem.stuck_request_timeout, true));
            // (the session was replaced meanwhile: they are of the one before)
            if (read === undefined || session !== this.fs._session_num)
                return true;
            read.ids.forEach((id, tmp) => this.ledger.made(tmp, id));
            return true;
        }
        catch (error) {
            const kind = classify(error);
            if (kind === 'malformed' || kind === 'hub_error')
                return true;
            if (session === this.fs._session_num && !this.closed) {
                if (kind === 'rejected')
                    this.onSessionRejected(session, error);
                else {
                    this.onUnreachable(error);
                    this.backOff();
                }
            }
            return false;
        }
    }
    /**
     * After the answer to a batch: a list it wrote whose version the answer did not give (a list of another type on the
     * hub, a list the hub has no more) is at none; its changes at an index the hub did not confirm go again, whole
     */
    listsAnswered(writer) {
        if (writer === undefined || (writer.changedLists.length === 0 && writer.wholeLists.length === 0))
            return;
        for (const lists of [writer.changedLists, writer.wholeLists]) {
            for (const list of lists) {
                if (list._list_ack(undefined, writer.listEpoch)) {
                    this.onListRefused(list);
                    FileSystem_1.FileSystem._objects_to_send.set(list.model_id, list);
                }
            }
        }
        if (FileSystem_1.FileSystem._objects_to_send.size > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /** after the answer to a batch: its commands K (the nodes of a graph) are answered, with or without a node_ack */
    nodesAnswered(attempt) {
        const ops = attempt.nodeOps;
        const graph = FileSystem_1.FileSystem._graph;
        if (ops === undefined || ops.length === 0 || graph === undefined)
            return;
        attempt.nodeOps = undefined;
        safely(() => graph.answered(this.fs, ops), 'the answer to the changes of nodes');
    }
    /** the commands K of a batch that is dropped: told to the graph entry point, once its new models forgot their id */
    nodesDropped(attempt) {
        const ops = attempt.nodeOps;
        const graph = FileSystem_1.FileSystem._graph;
        if (ops === undefined || ops.length === 0 || graph === undefined)
            return;
        attempt.nodeOps = undefined;
        safely(() => graph.dropped(ops), 'dropping the changes of nodes');
    }
    /** true while the hub does not answer : see defer */
    isDeferring() {
        return this.deferring;
    }
    /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
    hasUnsavedChanges() {
        if (this.closed)
            return false;
        if (this.leftHere().length > 0)
            return true;
        if (this.changesInFlight > 0 || (this.unanswered !== null && carriesChanges(this.unanswered)))
            return true;
        // (that never left, and wait for the state of the hub after a restart: no longer in FileSystem._objects_to_send)
        for (const held of this.held.values())
            if (held.unsaved === true)
                return true;
        return this.doubts.size > 0;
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
            !(this.steppedBack && this.successor() !== undefined) &&
            this.searching === null &&
            this.unanswered === null &&
            isOpenSession(this.fs._session_num) &&
            Date.now() >= this.retryAt &&
            !this.hubUnknown());
    }
    /**
     * A program that loaded the graph entry point asks nothing and writes nothing before it knows what its hub is
     * (PowerBy: its version, whether it keeps the nodes of a graph): a load would be answered with models where nodes
     * are expected, a new node would be written in the wrong layout. The request that opens a session tells it. A
     * connection given an existing session id (spinalCore.connectWithSessionId: the pages opened after a sign-in)
     * opens none: true until the hub answered a request of it.
     */
    hubUnknown() {
        return (FileSystem_1.FileSystem._graph !== undefined &&
            this.fs._hub_version === null &&
            !this.hubSeen &&
            isOpenSession(this.fs._session_num));
    }
    /**
     * Learns what the hub is with an empty request, sent alone, for a connection given its session (see hubUnknown):
     * what waits leaves right after its answer. One request more at the start of such a connection, and only for a
     * program that loaded the graph entry point.
     */
    learnHub() {
        if (this.learning || this.closed || !this.hubUnknown())
            return;
        const fs = this.fs;
        const session = fs._session_num;
        this.learning = true;
        this.request('post', '', `s ${session} E `, Math.min(FileSystem_1.FileSystem.poll_timeout, 15000))
            .then(() => {
            this.hubSeen = true;
            if (session === fs._session_num)
                this.onHubAnswered();
        })
            .catch((error) => {
            if (session !== fs._session_num || this.closed)
                return;
            // (a session the hub does not know: a new one is opened, and its opening tells what the hub is)
            if (classify(error) === 'rejected')
                this.onSessionRejected(session, error);
            else
                this.backOff();
        })
            .finally(() => {
            this.learning = false;
            if (!this.closed)
                FileSystem_1.FileSystem._send_data_to_hub_debounced();
        });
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
            this.warnAccounts();
        }
    }
    /** the same from an answer that refuses; not a 503 (or another failure): a hub that follows does not name everything */
    noteHubOf(response) {
        if (response && response.status < 500)
            this.noteHubVersion((0, HubList_1.headerOf)(response, 'powerby'));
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
        var _a;
        if (this.closed)
            return;
        this.closed = true;
        if (this.retryTimer)
            clearTimeout(this.retryTimer);
        if (this.probeTimer)
            clearTimeout(this.probeTimer);
        if (this.staleTimer)
            clearTimeout(this.staleTimer);
        if (this.watchTimer)
            clearInterval(this.watchTimer);
        this.watchTimer = null;
        this.staleTimer = undefined;
        this.staleLists.clear();
        const last = this.sending;
        this.inFlight.forEach((controller) => {
            if (last === null || controller !== last.controller)
                controller.abort();
        });
        (_a = this.looking) === null || _a === void 0 ? void 0 : _a.abort();
        this.asked.clear();
        this.setState('closed');
        HubConnection.freshAt = 0;
        // (what was refused of it is tried once more now, then given up)
        apart.forEach((entry) => entry.by === this && (entry.at = 0));
        this.leave();
    }
    /**
     * This connection goes: closed, given up; or its credentials are refused, or its requests fail (waitsForOther), while
     * another one is there. The rules:
     * 1. here is the only place where it gives away what it holds, nothing waits for it after
     * 2. its last request is never sent again: the hub is asked what became of it (ask)
     * 3. the other connections wait for that question only, ASK_LIMIT at most (RUNNING_LIMIT when it closed and created models; as
     *    long as the hub says that it runs the request, waitsForClosed)
     * 4. what the hub does not have is compared with its state as after a restart, never written over what others changed
     * 5. a connection the hub answers goes on after it (successor); with none, nobody waits: the first that is one does
     * 6. what it left leaves in requests of its own (apart): refused, it is given up and stops nobody
     */
    leave() {
        var _a, _b, _c, _d;
        if (this.unnumbered()) {
            if (!this.closed)
                return;
            (_b = (_a = this.sending) === null || _a === void 0 ? void 0 : _a.controller) === null || _b === void 0 ? void 0 : _b.abort();
            for (const map of [this.tracked, this.held, this.recentChanges])
                map.clear();
            return HubConnection.handOver(this);
        }
        const next = this.successor(true);
        if (!this.closed && next === undefined)
            return;
        const attempt = this.sending || this.unanswered;
        if (!this.closed && attempt === null && this.held.size === 0)
            return;
        if (!this.closed && this.unanswered !== null)
            this.fs._data_to_send = this.fs._data_to_send.slice(this.unanswered.batch.length);
        this.unanswered = null;
        // (nothing is kept for a hub the program left before)
        lefts.forEach((left) => {
            if (!left.by.sameHub(this) && left.by.successor(true) === undefined)
                lefts.delete(left);
        });
        if (attempt === null || !carriesChanges(attempt)) {
            (_c = attempt === null || attempt === void 0 ? void 0 : attempt.controller) === null || _c === void 0 ? void 0 : _c.abort();
            return this.passOn();
        }
        const left = { by: this, attempt, asking: false };
        lefts.add(left);
        if (next === undefined)
            (_d = attempt.controller) === null || _d === void 0 ? void 0 : _d.abort();
        if (next === undefined)
            HubConnection.handOver(this);
        else
            void this.ask(left);
    }
    /**
     * A hub known not to number the requests (4.0.13): nobody can ask it what became of one. Each connection writes
     * the changes there, as whole states, the same twice; one that closes has nothing to give to the others
     */
    unnumbered() {
        return this.fs._hub_version !== null && !this.fs._hub_has('request-ids');
    }
    /** the hub answers it: it can go on after another one */
    healthy() {
        return !this.closed && this.state !== 'refused' && !this.reopening && !this.deferring && !this.steppedBack && this.searching === null && isOpenSession(this.fs._session_num);
    }
    /** the connection that goes on after this one: one the hub answers; waiting: else one that waits for the hub */
    successor(waiting = false) {
        const others = this.sameHubConnections();
        return others.find((other) => { var _a; return (_a = other.healthy) === null || _a === void 0 ? void 0 : _a.call(other); }) || (waiting ? others.find((other) => other.state !== 'refused') : undefined);
    }
    /** closed, and another connection to the hub loads the models back: what this one received before is older */
    passedOn() {
        return this.closed && this.successor(true) !== undefined;
    }
    /** what this connection knew goes to another one, which follows the models in memory from now on */
    passOn() {
        const next = this.successor(true);
        // (it did not come back: the hub may have restarted, a new session reads what became of the answered ones, readLedger)
        const reads = next !== undefined && this.deferring && this.ledger.sent.length > 0 && !next.reopening && next.searching === null;
        if (next !== undefined)
            next.takeOver(this);
        if (reads)
            next.loseSession();
        // (open, its session follows its models)
        if (this.closed || this.state === 'refused')
            HubConnection.handOver(this);
        // (alone, nothing is to leave)
        if (next !== undefined)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /** the requests connections to this hub left, that nobody knows the end of */
    leftHere() {
        return lefts.size === 0 ? [] : Array.from(lefts).filter((left) => left.by.sameHub(this));
    }
    /** the hub is asked about a request a connection to it left: the others wait (ask ends in ASK_LIMIT or RUNNING_LIMIT, or with that request) */
    waitsForClosed() {
        let waits = false;
        for (const left of this.leftHere()) {
            if (!left.asking && this.healthy())
                void left.by.ask(left);
            waits = waits || left.asking;
        }
        return waits;
    }
    /** a session is open: what connections to this hub left goes on. true: the hub is asked, the models are loaded back after */
    takeLeft() {
        if (modelsLeftBy !== undefined && modelsLeftBy.sameHub(this) && !this.leftHere().some(({ by }) => by === modelsLeftBy))
            this.takeOver(modelsLeftBy);
        for (const other of this.sameHubConnections())
            if (other.state === 'refused')
                other.leave();
        return this.waitsForClosed();
    }
    /**
     * What became of a request this connection sent: its number again with a load of no model. The hub gives the answer of
     * the first run (its changes are there, once); or the one of this load: it never ran, and the number is used, so it
     * will not when it arrives late. Nothing of the program is in the question: no proxy has a reason to refuse it
     */
    async ask(left) {
        var _a, _b;
        const { attempt } = left;
        const startedAt = Date.now();
        const numbered = attempt.request !== undefined;
        // (closed, what it created would be there twice if nobody can tell: asked for longer)
        let limit = startedAt + (this.closed && attempt.registered.length > 0 ? RUNNING_LIMIT : ASK_LIMIT) - CHECK_LIMIT;
        left.asking = true;
        // (it waited, and never left)
        if (attempt.at === undefined)
            return this.decided(left, 'lost');
        while (this.sending === attempt && lefts.has(left) && Date.now() < (numbered ? startedAt + ASK_AFTER : limit))
            await pause(10);
        // (a proxy answered it: the hub never had it, only whether it knows the session is asked)
        const never = numbered && ((_a = attempt.refused) === null || _a === void 0 ? void 0 : _a.kind) === 'refused' && attempt.reached !== true;
        for (let wait = 50, i = 0; numbered && !never && Date.now() < limit; wait *= 2, i++) {
            if (!lefts.has(left))
                return;
            const next = this.nextFor(left, true);
            if (next === undefined)
                break;
            const question = {};
            // (no answer by its own way: time is left for the other one, the hub may still run that request)
            const most = i === 0 && this.successor() !== undefined ? ASK_LIMIT - 2 * CHECK_LIMIT : ASK_LIMIT - CHECK_LIMIT;
            const timer = setTimeout(() => { var _a; return (_a = question.controller) === null || _a === void 0 ? void 0 : _a.abort(); }, Math.min(most, limit - Date.now()));
            try {
                // (by the way of this one first, whose requests are followed here, then of the one that goes on: a proxy may stop
                // one of them. The other one first: with a hub that answers in text, changes were lost at ordinary network faults)
                const by = i % 2 === 0 ? this : (_b = (this.healthy() ? undefined : this.successor())) !== null && _b !== void 0 ? _b : next;
                const answer = await by.request('post', '', `s ${attempt.request.session} l ${NEVER_RAN} 0 E `, 0, undefined, attempt.request.number, 0, true, question);
                this.toldOf(left, answer);
                // (it answers this one again: no wait for the next answer of its long poll, up to 30 s)
                return by.closed ? undefined : by.onHubAnswered();
            }
            catch (error) {
                const kind = classify(error);
                // (it ends, or the hub does: made again meanwhile, its changes would be there twice. Time for a try by each way)
                if (isRequestRunning(error))
                    limit = Math.max(limit, Date.now() + 2 * ASK_LIMIT);
                else if (kind !== 'unreachable' && kind !== 'http')
                    break;
            }
            finally {
                clearTimeout(timer);
            }
            await pause(Math.min(wait, 400, Math.max(0, limit - Date.now())));
        }
        if (!lefts.has(left))
            return;
        // no answer, or refused: of this request only, or the hub answers nobody
        const next = this.nextFor(left);
        if (next === undefined)
            return this.waitLeft(left);
        const session = next.fs._session_num;
        const known = (attempt.fresh && next === this) || (await next.sessionKnown(session, CHECK_LIMIT));
        if (!lefts.has(left))
            return;
        if (known === true && never)
            return this.decided(left, 'lost');
        if (known === true && (attempt.sent === undefined || !next.keepsLedger()))
            return this.decided(left, 'unknown');
        this.waitLeft(left);
        // (its receipt tells: read with a new session, as after a restart, readLedger)
        if (known === true)
            return next.loseSession();
        if (known === false)
            return next.onSessionRejected(session, new Error('asked for a connection that closed'));
        next.onUnreachable(new Error('no answer'));
        next.backOff();
        next.probeIfWaiting();
    }
    /** who goes on with a request: this connection when it is still there (it sent what another one left) */
    nextFor(left, waiting = false) {
        return left.by.healthy() || (waiting && !left.by.closed && left.by.state !== 'refused') ? left.by : left.by.successor(waiting);
    }
    /** nobody goes on for now: nobody waits (waitsForClosed asks again) */
    waitLeft(left) {
        var _a;
        (_a = left.attempt.controller) === null || _a === void 0 ? void 0 : _a.abort();
        left.waited = true;
        left.asking = false;
    }
    /** the hub answered a request that was left, or the question about it (or that request, which came after the question) */
    toldOf(left, answer) {
        var _a;
        if (!lefts.has(left))
            return;
        const { attempt } = left;
        if (isNeverRan(answer))
            return this.decided(left, isOld(attempt) ? 'unknown' : 'lost');
        lefts.delete(left);
        (_a = attempt.controller) === null || _a === void 0 ? void 0 : _a.abort();
        left.by.changeTaken(attempt);
        this.answeredAt = Date.now();
        if (attempt.sent !== undefined) {
            attempt.sent.answered = true;
            attempt.sent.at = this.answeredAt;
        }
        this.applyResponse(answer, attempt.protectFrom);
        this.listsAnswered(attempt.writer || attempt.asWritten);
        this.nodesAnswered(attempt);
        this.addsAnswered(attempt);
        this.answeredHere(attempt.taken);
        for (const other of this.sameHubConnections())
            other.answeredHere(attempt.taken);
        for (const model of attempt.taken)
            apart.delete(model);
        if (this.closed)
            this.passOn();
        else
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /** the hub does not have a request that was left (lost), or it cannot be told (unknown) */
    decided(left, fate) {
        const next = this.nextFor(left);
        if (next === undefined)
            return this.waitLeft(left);
        if (fate === 'lost' || !next.hasNodes(left.attempt))
            return this.giveBack(left, next, fate);
        // (the others wait meanwhile)
        left.asking = true;
        void next.readNodes([left.attempt]).then(() => {
            if (!lefts.has(left))
                return;
            left.asking = false;
            const now = this.nextFor(left);
            if (now === undefined)
                return this.waitLeft(left);
            this.giveBack(left, now, fate);
        });
    }
    /** a request without an answer changes nodes of a graph: made a second time, the hub refuses to link them, and the program went on with new nodes nobody else sees */
    hasNodes(attempt) {
        return (attempt.nodeOps || []).length > 0 && attempt.reached === true && attempt.ran === undefined && this.fs._hub_graph_nodes();
    }
    /**
     * What the hub has of the new nodes of these requests, by their static id (Unanswered.ran): asked in a session of its own,
     * the one that is open is not sent what it made. Without credentials, in this one (idsInOrder)
     */
    async readNodes(attempts) {
        const some = attempts.filter((attempt) => this.hasNodes(attempt));
        if (some.length === 0)
            return;
        const graph = FileSystem_1.FileSystem._graph;
        const ask = async (session, commands) => (0, HubLedger_1.readAside)(await this.request('post', '', `s ${session} ${commands}E `, 0, undefined, undefined, ASK_LIMIT, 'nodes'));
        try {
            const own = this.account() === undefined;
            const opened = own ? undefined : (0, HubLedger_1.readAside)(await this.request('post', '', `U ${this.userid} ${this.password} S 0 E `, 0, undefined, undefined, ASK_LIMIT, true));
            const session = own ? String(this.fs._session_num) : opened === null || opened === void 0 ? void 0 : opened.session;
            if (session === undefined || session.startsWith('-'))
                return;
            for (const attempt of some) {
                const ids = new Map();
                const nodes = new Map();
                const created = graph.created(attempt.registered);
                const registered = placesOf(attempt.registered);
                for (let i = 0; i < created.length; i += READ_NODES) {
                    const part = created.slice(i, i + READ_NODES);
                    const told = await ask(session, `J ${NEVER_RAN} 0 ${part.map(({ staticId }) => (0, HubCommands_1.encodeName)(staticId)).join(',')} `);
                    // (one the program has already is another node)
                    const all = part.map((_none, n) => ((told === null || told === void 0 ? void 0 : told.found[n]) || []).filter((id) => FileSystem_1.FileSystem._models.get(id) === undefined));
                    if (!all.some((some) => some.length > 0))
                        continue;
                    const load = async (list) => {
                        if (list.length === 0)
                            return undefined;
                        const read = await ask(session, list.map((id) => `l ${NEVER_RAN} ${id} `).join(''));
                        read === null || read === void 0 ? void 0 : read.nodes.forEach((node, id) => nodes.set(id, node));
                        return read;
                    };
                    // (before anything else: a session is given the state of a model once)
                    const read = own ? undefined : await load(all.reduce((ids, some) => ids.concat(some), []));
                    const mine = await madeNodes(part, all, attempt, ids, (commands) => ask(session, commands), own ? undefined : nodes);
                    const found = part.map(({ node }) => mine.get(node) || 0);
                    if (!found.some((id) => id > 0))
                        continue;
                    if (own) {
                        await idsInOrder(part.map(({ node }) => node), found, attempt.registered, ids, (commands) => ask(session, commands));
                        for (const { node, info, element } of part) {
                            if (ids.has(node))
                                nodes.set(ids.get(node), { info: ids.get(info) || 0, element: ids.get(element) || 0, contexts: [], parents: [], relations: [], partial: true });
                        }
                        continue;
                    }
                    const more = await load(part.filter(({ element }) => registered.has(element)).map(({ node }) => { var _a; return (_a = nodes.get(mine.get(node))) === null || _a === void 0 ? void 0 : _a.element; }).filter((id) => id > 0));
                    part.forEach(({ node, info, element }, n) => {
                        const there = nodes.get(found[n]);
                        if (there === undefined)
                            return;
                        ids.set(node, found[n]);
                        sameIds(info, there.info, read, registered, ids);
                        if (more !== undefined)
                            sameIds(element, there.element, more, registered, ids);
                    });
                }
                if (own) {
                    const asked = graph.relations(attempt.nodeOps, ids).filter(({ home }) => home % 4 === 0);
                    for (let i = 0; i < asked.length; i += READ_NODES) {
                        const part = asked.slice(i, i + READ_NODES);
                        const read = await ask(session, part.map(({ home, name }, n) => `M ${n + 1} ${home} ${(0, HubCommands_1.encodeName)(name)},0,100000,0 `).join(''));
                        read === null || read === void 0 ? void 0 : read.nodes.forEach((node, id) => {
                            for (const relation of node.relations)
                                relation.name = part[Number(relation.name) - 1].name;
                            const known = nodes.get(id);
                            nodes.set(id, known === undefined ? node : { ...known, relations: known.relations.concat(node.relations) });
                        });
                    }
                }
                else {
                    const homes = graph.homes(attempt.nodeOps).filter((id) => !nodes.has(id));
                    for (let i = 0; i < homes.length; i += READ_NODES) {
                        const read = await ask(session, homes.slice(i, i + READ_NODES).map((id) => `l ${NEVER_RAN} ${id} `).join(''));
                        read === null || read === void 0 ? void 0 : read.nodes.forEach((node, id) => nodes.set(id, node));
                    }
                }
                const real = new Map(Array.from(ids, ([model, id]) => [model._server_id, id]));
                const made = graph.shown(attempt.nodeOps, nodes, ids);
                if (ids.size > 0 || made.length > 0)
                    attempt.ran = { ids, made, all: attempt.nodeOps, real };
            }
        }
        catch (error) {
            console.warn(`[hub] what became of the new nodes of the last request could not be read (${describe(error)})`);
        }
    }
    /** the request without an answer that goes again made nodes the hub has: without them */
    ranBefore() {
        const attempt = this.unanswered;
        if (attempt === null || attempt.ran === undefined || attempt.ran.taken)
            return;
        this.takeRan(attempt);
        const text = textAfter(attempt.batch.slice(0, attempt.written), attempt.ran);
        const queued = this.fs._data_to_send.slice(attempt.batch.length);
        attempt.batch = text + attempt.batch.slice(attempt.written);
        attempt.written = text.length;
        this.fs._data_to_send = attempt.batch + queued;
    }
    /** the new nodes the hub has are the ones of here from now on, the commands it ran are made: only the rest is left in the request */
    takeRan(attempt) {
        const { ids, made } = attempt.ran;
        attempt.ran.taken = true;
        FileSystem_1.FileSystem._apply_from_hub(() => ids.forEach((id, model) => {
            const tmp = model._server_id;
            if (FileSystem_1.FileSystem._tmp_objects[tmp] === model)
                void FileSystem_1.FileSystem._tmp_id_to_real(tmp, id);
        }));
        attempt.registered = attempt.registered.filter((model) => !ids.has(model));
        attempt.taken = attempt.taken.filter((model) => !ids.has(model));
        attempt.nodeOps = attempt.nodeOps.filter((op) => made.indexOf(op) < 0);
        safely(() => FileSystem_1.FileSystem._graph.moved(this.fs, made, [], new Map()), 'taking the nodes the hub made');
    }
    /**
     * What a request that was left changed goes on through another connection. The hub may have run it (unknown): the state it
     * has tells it, for all but a model the request made (made again: the hub keeps the first one, that nothing holds, unless
     * it did put it in what holds it). restarted: that connection compares all it did lately with the hub (reopenSession);
     * recorded: its ledger tells what became of the request
     */
    giveBack(left, next, fate, restarted = false, recorded = false) {
        var _a, _b;
        const { attempt } = left;
        lefts.delete(left);
        (_a = attempt.controller) === null || _a === void 0 ? void 0 : _a.abort();
        if (((_b = attempt.refused) === null || _b === void 0 ? void 0 : _b.kind) === 'refused' && !restarted)
            this.changeRefused(attempt.fresh === true, attempt.taken.length + (attempt.nodeOps || []).length);
        // (what the program asked with it, for a connection that is still open: a closed one asks nothing anymore)
        if (!this.closed && !recorded) {
            this.fs._data_to_send = (attempt.sent !== undefined ? attempt.sent.commands : attempt.batch.slice(attempt.written)) + this.fs._data_to_send;
        }
        const ran = recorded || fate === 'lost' ? undefined : attempt.ran;
        if (ran !== undefined)
            next.takeRan(attempt);
        if (!recorded) {
            if (fate === 'unknown' && !restarted)
                next.remade.push(madeBy(attempt));
            const again = new Map();
            for (const model of attempt.registered) {
                const id = uncreate(model);
                if (id !== undefined)
                    again.set(model, id);
                for (const hub of [this, next]) {
                    hub.tracked.delete(model);
                    hub.held.delete(model);
                    hub.recentChanges.delete(model);
                }
            }
            if (FileSystem_1.FileSystem._graph !== undefined && ((attempt.nodeOps || []).length > 0 || again.size > 0)) {
                const refused = this.nodesRefused(attempt, restarted);
                const ops = attempt.nodeOps || [];
                safely(() => FileSystem_1.FileSystem._graph.moved(next.fs, [], ops, again, refused), 'making the changes of nodes again');
                if (refused !== undefined)
                    next.nodesWait();
            }
            if (attempt.sent !== undefined)
                for (const hub of [this, next])
                    hub.ledger.dropped(attempt.sent);
        }
        if (next !== this)
            next.takeOver(this);
        if (!recorded)
            next.takeChanges(left, fate, restarted);
        // (what one of them holds is made again: written with it)
        ran === null || ran === void 0 ? void 0 : ran.ids.forEach((_id, model) => childrenOf(model).some((child) => attempt.registered.indexOf(child) >= 0) && writeWhole(model));
        if (next !== this)
            this.passOn();
        else
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        if (!restarted)
            void next.compareAgain();
    }
    /** what connections left is compared with the state of the hub (a connection loading its models back does it at the end) */
    async compareAgain() {
        if (this.resyncing)
            return;
        const generation = this.generation;
        if (!(await this.readHeld()))
            return;
        if (generation === this.generation && !this.closed && !this.resyncing)
            this.releaseHeld();
    }
    /** the pushes that tell the state of the held models, when it cannot be read */
    async waitTold(waiting) {
        const lists = waiting().filter((model) => kindOf(model) === 'items');
        // (asked: the hub gives a list whole to the session that wrote it too)
        if (this.fs._hub_list_delta())
            for (const model of lists)
                this.listStale(model._server_id);
        else
            return pause(ROUND_LIMIT);
        for (const until = Date.now() + 3 * ROUND_LIMIT; Date.now() < until;) {
            await pause(50);
            if (Date.now() > until - 2 * ROUND_LIMIT && lists.every((model) => { var _a; return ((_a = this.held.get(model)) === null || _a === void 0 ? void 0 : _a.theirs) !== undefined || !this.held.has(model); }))
                return;
        }
    }
    /** a request without an answer had run: the hub took its changes (request_late is counted from there again) */
    hasRun(batch) {
        this.fates.set(batch, true);
        this.lateSessions = 0;
    }
    /** called before an answer or a push of the hub changes a model */
    beforeTold(model) {
        if (this.waitsTold && this.held.has(model) && !this.before.has(model))
            this.before.set(model, snapshot(model));
    }
    /**
     * called once it is applied: the state of the hub of the held models that wait for it is kept for later (readHeld). The
     * lists and the models with attributes stay as they are here meanwhile, with what is changed in them
     */
    heldTold() {
        this.before.forEach((mine, model) => {
            const held = this.held.get(model);
            if (held === undefined)
                return;
            held.theirs = snapshot(model);
            if (mine.kind !== 'items' && mine.kind !== 'attributes')
                return;
            FileSystem_1.FileSystem._apply_from_hub(() => asPutBack(() => restoreState(model, mine)));
            // (no longer the list of the hub at a version: the next change of it comes whole)
            if (model._lv !== undefined)
                model._lv = undefined;
        });
        this.before.clear();
    }
    /**
     * The hub does not send a session what it made: a model a request of here made, its answer lost, comes as an id only in
     * the list that holds it (a stand-in). Told from one of another program by its hash, in the order they were made. One
     * changed here since has another hash: taken by its place, when there are as many
     */
    async recognize(models) {
        if (this.remade.length === 0)
            return;
        const pairs = [];
        for (const model of models) {
            const { theirs, state } = this.held.get(model);
            if (theirs === undefined || theirs.kind !== state.kind)
                continue;
            const stands = childrenIn(theirs).filter((item) => (item === null || item === void 0 ? void 0 : item._hub_stand_in) === true).sort((a, b) => a._server_id - b._server_id);
            if (stands.length === 0)
                continue;
            for (const by of this.remade) {
                const owns = childrenIn(state).filter((item) => item !== undefined && item._server_id == null && by.made.indexOf(item) >= 0).sort((a, b) => by.made.indexOf(a) - by.made.indexOf(b));
                const same = owns.length === stands.length;
                for (const [n, own] of Array.from(owns.entries()))
                    for (const stand of same ? [stands[n]] : stands.slice(0, 20))
                        pairs.push({ own, stand, id: stand._server_id, by });
            }
        }
        if (pairs.length === 0)
            return;
        const hashes = this.fs._hub_has_resync_hashes();
        if (hashes) {
            let text = '';
            pairs.forEach(({ own, id, by }, n) => {
                const family = familyOf(own, by.made);
                const before = family.map((model) => model._server_id);
                family.forEach((model) => (model._server_id = id + 4 * (by.made.indexOf(model) - by.made.indexOf(own))));
                try {
                    const walk = new ResyncHash_1.BranchWalk(Infinity);
                    text += `H ${n + 1} ${id} check,${id}:${(0, ResyncHash_1.hashHex)(walk.hashOf(walk.walk(own)))} `;
                }
                finally {
                    family.forEach((model, i) => (model._server_id = before[i]));
                }
            });
            try {
                const same = sameLoads(await this.request('post', '', `s ${this.fs._session_num} ${text}E `, 0, undefined, undefined, ASK_LIMIT, true));
                same.forEach((n) => pairs[n - 1] && (pairs[n - 1].sure = true));
            }
            catch (error) {
                return console.warn(`[hub] the new models of the last request could not be compared with the ones of the hub (${describe(error)})`);
            }
        }
        for (const { own, stand, id, by, sure } of pairs) {
            const family = familyOf(own, by.made);
            // (it ran: what it added to values is there)
            if (sure)
                this.hasRun(by.batch);
            if (!sure && hashes && !family.some((model) => by.changed.has(model) || FileSystem_1.FileSystem._objects_to_send.has(model.model_id)))
                continue;
            if (own._server_id != null || FileSystem_1.FileSystem._models.get(id) !== undefined || (!sure && pairs.some((other) => other.own === own && other.stand !== stand)))
                continue;
            for (const model of family) {
                const real = id + 4 * (by.made.indexOf(model) - by.made.indexOf(own));
                model._server_id = real;
                FileSystem_1.FileSystem._models.set(real, model);
                FileSystem_1.FileSystem._stand_in_ends(real, model);
                if (!sure)
                    writeWhole(model);
            }
            for (const held of Array.from(this.held.values()))
                if (held.theirs !== undefined)
                    held.theirs = withInstead(held.theirs, stand, own);
        }
    }
    /**
     * The state the hub has of the models that wait for it. A session is given the state of a model once: this one follows
     * them already, they are read in a session of their own, that asks nothing else (the hub forgets it). It cannot be read
     * (no password, or not the right one anymore, READ_TRIES failed): the value another program set since came by the long
     * poll and is kept aside; without one, what a closed connection left is given up: written, it could go over a newer one
     */
    /** true: done. false: another request was left meanwhile, the comparison started for it does this one too */
    async readHeld() {
        const generation = this.generation;
        const turn = ++this.turn;
        this.waitsTold = this.account() === undefined;
        try {
            return await this.readOrWait(() => generation !== this.generation || this.closed || (this.waitsTold && turn !== this.turn));
        }
        finally {
            if (generation === this.generation && turn === this.turn)
                this.waitsTold = false;
        }
    }
    async readOrWait(ended) {
        var _a, _b;
        const waiting = () => Array.from(this.held).filter(([model, held]) => held.sent !== true && isOnHub(model)).map(([model]) => model);
        for (let i = 0; i < READ_TRIES && this.oneHub() && this.account() !== undefined;) {
            const ids = Array.from(this.toRead).concat(waiting().map((model) => model._server_id));
            if (ids.length === 0)
                return true;
            try {
                const opened = await this.request('post', '', `U ${this.userid} ${this.password} S 0 E `, 0, undefined, undefined, ASK_LIMIT, 'text');
                const session = /_session_num\s*=\s*'?([\w-]+)/.exec(String(opened));
                if (session === null || session[1].startsWith('-'))
                    break;
                const from = this.tick;
                const answer = await this.request('post', '', `s ${session[1]} ${ids.map((id) => `l ${NEVER_RAN} ${id} `).join('')}E `, 0, undefined, undefined, ASK_LIMIT, true);
                if (ended())
                    return false;
                // (told meanwhile through the session of here: that state is the newer one)
                const told = ids.filter((id) => !this.toRead.delete(id)).map((id) => FileSystem_1.FileSystem._models.get(id)).filter((model) => model !== undefined && !this.waitsForHub(model));
                this.applyResponse(answer, from, told);
                return true;
            }
            catch (error) {
                if (ended())
                    return false;
                if (classify(error) === 'rejected')
                    break;
                // (the hub answers nothing at all: waited for, as everything else)
                await pause(this.healthy() ? 200 * 2 ** i++ : 1000);
            }
        }
        // (the push of a change just made may be on its way: the hub sends them every 500 ms)
        this.waitsTold = true;
        if (waiting().length > 0)
            await this.waitTold(waiting);
        if (ended())
            return false;
        // (a push that came since is newer than the one kept aside)
        const untold = waiting().filter((model) => this.held.get(model).theirs === undefined);
        for (const model of untold)
            (_a = this.held.get(model).asides) === null || _a === void 0 ? void 0 : _a.forEach((back) => back());
        // (older, but it tells that the request ran: the value this program wrote)
        const ran = (model) => {
            var _a;
            const value = this.order.asideValue(model._server_id);
            return value !== undefined && value === ((_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.written);
        };
        if (this.remade.length === 1 && waiting().some((model) => kindOf(model) === 'value' && this.order.keepsAside(model) && ran(model)))
            this.hasRun(this.remade[0].batch);
        untold.forEach((model) => this.beforeTold(model));
        const aside = this.releaseAside(untold, true);
        for (const model of untold)
            if (!aside.has(model))
                this.before.delete(model);
        this.heldTold();
        await this.recognize(waiting());
        if (ended())
            return false;
        for (const model of waiting()) {
            const held = this.held.get(model);
            const value = kindOf(model) !== 'items' && kindOf(model) !== 'attributes';
            // (a value set since: the last word)
            if (held.theirs === undefined || (value && held.sent === true))
                continue;
            if (!value) {
                held.state = snapshot(model);
                // (nobody else changed it: written whole as it is here, each item at its place, releaseHeld)
                if (!othersChanged(held.theirs, held.state, (_b = this.tracked.get(model)) === null || _b === void 0 ? void 0 : _b.base))
                    continue;
            }
            this.held.delete(model);
            FileSystem_1.FileSystem._apply_from_hub(() => asPutBack(() => restoreState(model, held.theirs)));
            this.settle(model, held.state, held.added);
        }
        const lost = waiting().filter((model) => { var _a; return (_a = apart.get(model)) === null || _a === void 0 ? void 0 : _a.by.closed; });
        if (lost.length > 0)
            this.giveUpLeft(undefined, lost, 'its state cannot be read', false);
        this.toRead.clear();
        return true;
    }
    /**
     * The request a proxy refused (403) changes the links of nodes: they leave in requests of their own, half of them at a
     * time (the result), down to the one that is refused. That one is tried every KEPT_WAIT, and given up as the other
     * changes: its promise rejects, its nodes are asked to the hub. What touches the same nodes waits after it
     */
    nodesRefused(attempt, restarted) {
        var _a;
        const ops = FileSystem_1.FileSystem._graph.asked(attempt.nodeOps || []);
        if (ops.length === 0 || restarted || attempt.left === undefined || attempt.refused === undefined)
            return undefined;
        const { kind, error } = attempt.refused;
        const before = nodesRefusals.get(ops[0]);
        const slow = Date.now() + KEPT_WAIT;
        if (kind !== 'refused' && kind !== 'too_large') {
            // (no answer, another error: of any request)
            const tries = ((_a = before === null || before === void 0 ? void 0 : before.tries) !== null && _a !== void 0 ? _a : 0) + 1;
            nodesRefusals.set(ops[0], { count: 0, taken: new Map(), ...before, tries });
            return { at: Math.min(slow, Date.now() + 500 * 2 ** Math.min(20, tries)), most: ops.length };
        }
        if (ops.length > 1 || attempt.fresh || attempt.taken.some(isOnHub))
            return { at: this.allRefused() ? slow : 0, most: Math.max(1, Math.floor(ops.length / 2)) };
        if (kind === 'too_large')
            return { at: slow, most: 1 };
        const refusals = this.refusedAlone(before);
        nodesRefusals.set(ops[0], refusals);
        if (refusals.count >= REFUSED_TRIES) {
            console.error(`[hub] ${this.hubUrl}: a change of the nodes of a graph is LOST, the hub did not take it (${describe(error)}, ${REFUSED_TRIES} times)`);
            this.nodesDropped(attempt);
            return undefined;
        }
        if (refusals.count === 1 && !((before === null || before === void 0 ? void 0 : before.count) > 0))
            console.error(`[hub] the hub does not take a change of the nodes of a graph (${describe(error)}), tried again every ${seconds(KEPT_WAIT)}. Given up after ${REFUSED_TRIES} times if the others pass`);
        return { at: slow, most: 1, alone: true };
    }
    /** the changes of nodes a proxy refused wait for their turn (leftTurn) */
    nodesWait() {
        var _a, _b;
        const graph = FileSystem_1.FileSystem._graph;
        apart.set(graph.parked, {
            tries: 0,
            by: this,
            get most() {
                return 1;
            },
            set most(_) {
                graph.parkedMore();
            },
            get at() {
                return graph.parkedAt();
            },
            set at(at) {
                graph.parkedWait(at);
            },
        });
        const wait = graph.parkedAt() - Date.now();
        if (wait > 0 && wait < Infinity)
            (_b = (_a = setTimeout(() => FileSystem_1.FileSystem._send_data_to_hub_debounced(), wait + 1)).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
    /** the changes of a request that was left, to be compared with the state of the hub, or written again */
    takeChanges(left, fate, restarted) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
        const { attempt } = left;
        const compares = FileSystem_1.FileSystem.replay_window > 0 && this.oneHub();
        const tries = attempt.left === undefined ? 0 : attempt.left + (left.waited ? 0 : ((_a = attempt.refused) === null || _a === void 0 ? void 0 : _a.error.idle) ? 3 : 1);
        let taken = attempt.taken.filter(isOnHub);
        // refused as it is (too large, a proxy that filters): half of it at a time, down to the model that is refused
        // (a 403 that took the session too, as far as is known: nothing says that it is these changes)
        const forbidden = ((_b = attempt.refused) === null || _b === void 0 ? void 0 : _b.kind) === 'refused' && !restarted;
        const refused = attempt.left !== undefined && attempt.refused !== undefined && (forbidden || ['unreachable', 'http', 'refused'].indexOf(attempt.refused.kind) < 0);
        let most = refused ? Math.floor(taken.length / 2) : Infinity;
        // (alone: without the commands of the program, nor the changes of nodes)
        if (refused && (attempt.fresh || (attempt.nodeOps || []).length > 0))
            most = Math.max(Math.min(1, taken.length), most);
        const enough = refused ? most === 0 : tries >= APART_TRIES;
        const open = (model) => { var _a; return !(((_a = apart.get(model)) === null || _a === void 0 ? void 0 : _a.by) || left.by).closed; };
        const refusals = new Map();
        for (const model of taken)
            refusals.set(model, enough && forbidden ? left.by.refusedAlone((_c = apart.get(model)) === null || _c === void 0 ? void 0 : _c.refusals) : (_d = apart.get(model)) === null || _d === void 0 ? void 0 : _d.refusals);
        const kept = new Set(taken.filter((model) => { var _a, _b; return open(model) && !(((_b = (_a = refusals.get(model)) === null || _a === void 0 ? void 0 : _a.count) !== null && _b !== void 0 ? _b : 0) >= REFUSED_TRIES); }));
        if (enough) {
            const lost = taken.filter((model) => !kept.has(model));
            const own = lost.filter(open);
            const closed = lost.filter((model) => !open(model));
            if (closed.length > 0)
                this.giveUpLeft(attempt, closed);
            if (own.length > 0)
                this.giveUpLeft(attempt, own, `${describe(attempt.refused.error)}, ${REFUSED_TRIES} times`, this.oneHub(), 'changes');
            if (kept.size === 0)
                return;
            taken = taken.filter((model) => kept.has(model));
            most = 1;
            if (!taken.every((model) => { var _a; return (_a = apart.get(model)) === null || _a === void 0 ? void 0 : _a.said; }))
                console.error(`[hub] the hub does not take the changes of ${taken.length} models (${attempt.refused === undefined ? 'no answer' : describe(attempt.refused.error)}), tried again every ${seconds(KEPT_WAIT)}${forbidden ? `. Given up after ${REFUSED_TRIES} times if the others pass` : ''}`);
        }
        const wait = enough || (forbidden && left.by.allRefused()) ? KEPT_WAIT : refused || tries === 0 ? 0 : Math.min(APART_WAIT, 500 * 2 ** tries);
        const at = Date.now() + wait;
        if (wait > 0)
            (_f = (_e = setTimeout(() => FileSystem_1.FileSystem._send_data_to_hub_debounced(), wait)).unref) === null || _f === void 0 ? void 0 : _f.call(_e);
        // (what add() added, the pushes and the removes are made again: the hub did not run them)
        const ops = new Map();
        if (fate === 'lost')
            for (const wrote of attempt.ops || [])
                ops.set(wrote.model, wrote);
        if (fate === 'lost')
            this.fates.set(attempt.number, false);
        const only = new Set();
        const old = [];
        const noOps = [];
        // (it did not run, the session goes on and no push waits for these: nobody changed them since, the hub is not asked
        // what it has, in one more session at each try)
        const hubs = [this, ...this.sameHubConnections()];
        const same = (model) => forbidden && fate === 'lost' && left.by === this && !hubs.some((hub) => hub.order.keepsAside(model));
        for (const model of taken) {
            if (left.by !== this || attempt.left !== undefined)
                apart.set(model, { tries: refused ? attempt.left : tries, at, most, by: ((_g = apart.get(model)) === null || _g === void 0 ? void 0 : _g.by) || left.by, said: enough || ((_h = apart.get(model)) === null || _h === void 0 ? void 0 : _h.said), refusals: refusals.get(model) });
            const op = this.held.has(model) ? undefined : ops.get(model);
            if (op !== undefined && (op.ops !== undefined ? !(model._merge_ops === null || hasPlaces(model._merge_ops || [])) : model._added !== null)) {
                if (op.ops === undefined) {
                    model._added = (model._added || 0) + op.added;
                    for (const hub of [this, ...this.sameHubConnections()])
                        (_k = (_j = hub.tracked.get(model)) === null || _j === void 0 ? void 0 : _j.adds) === null || _k === void 0 ? void 0 : _k.drop(attempt.number);
                }
                else
                    sendOpsAgain(model, op.ops);
                (_m = (_l = this.tracked.get(model)) === null || _l === void 0 ? void 0 : _l.own) === null || _m === void 0 ? void 0 : _m.lost(attempt.number);
                FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
                continue;
            }
            noOps.push(model);
            const tracked = compares ? this.tracked.get(model) : undefined;
            if (tracked === undefined || same(model)) {
                (_o = tracked === null || tracked === void 0 ? void 0 : tracked.own) === null || _o === void 0 ? void 0 : _o.lost(attempt.number);
                if (compares || forbidden || Date.now() - attempt.at <= RUNNING_LIMIT)
                    writeWhole(model);
                else
                    old.push(model);
                continue;
            }
            (_p = tracked.own) === null || _p === void 0 ? void 0 : _p.lost(attempt.number);
            this.recentChanges.set(model, Date.now());
            only.add(model);
        }
        if (only.size > 0 && !restarted)
            this.holdRecentChanges(only, attempt.number - 1);
        // (not saved until that comparison is done)
        for (const model of only)
            if (this.held.has(model))
                this.held.get(model).unsaved = true;
        // (the pushes kept aside for these: the state of the hub has them. For the others they wait for the next request)
        for (const hub of [this, ...this.sameHubConnections()])
            hub.order.notAnswered(noOps).forEach((back, model) => {
                const held = this.held.get(model);
                if (held !== undefined)
                    (held.asides || (held.asides = [])).push(back);
            });
        if (old.length > 0)
            this.giveUpLeft(attempt, old, 'too old to be written over what the hub has');
    }
    /** what another connection left, or a 403 refuses for good, cannot be sent: said once, the program takes the state of the hub back */
    giveUpLeft(attempt, taken, why = attempt.refused && describe(attempt.refused.error), back = this.oneHub(), what = 'the last changes of a connection that closed') {
        const names = taken.slice(0, 5).map((model) => `${ModelProcessManager_1.ModelProcessManager.get_object_class(model)} ${model._server_id}`).join(', ');
        console.error(`[hub] ${this.hubUrl}: ${what} are LOST, the hub did not take them (${why || 'no answer'}): ${taken.length} models (${names}${taken.length > 5 ? ', ...' : ''})${back ? '. The program takes the state of the hub back' : ''}`);
        for (const model of taken) {
            apart.delete(model);
            if (back)
                this.toRead.add(model._server_id);
            this.dropWaiting(model);
            // (localChanges: the state of here put back over an answer on its way, and sent again)
            for (const map of [this.tracked, this.held, this.recentChanges, this.localChanges])
                map.delete(model);
        }
        if (!back)
            this.releaseAside(taken);
    }
    /**
     * The models of the next request: only those connections left (has), when it is their turn, so many at most; or all the others
     */
    static leftTurn() {
        const now = Date.now();
        // (nothing that changes passes: what is just made waits too)
        const shut = HubConnection.freshAt > now && hubsUsed.length === 1;
        if (apart.size === 0 && !shut)
            return undefined;
        const turn = { now: false, most: Infinity, tries: 0, has: (model) => shut || apart.has(model) };
        apart.forEach(({ at, most, tries }, model) => {
            if (at > now || !FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || FileSystem_1.FileSystem._waits_for_hub(model))
                return;
            turn.now = true;
            turn.most = Math.min(turn.most, most);
            turn.tries = Math.max(turn.tries, tries);
        });
        return turn;
    }
    /** a change left alone and was refused (403): counted when another one was taken since the time before, see Refusals */
    refusedAlone(before) {
        var _a;
        // (several connections behind a proxy that refuses every change: one after the other, nothing passes either)
        const then = before === null || before === void 0 ? void 0 : before.taken.get(this);
        const counts = before === undefined || before.count === 0 || (then !== undefined && then !== this.changesTaken);
        return { count: ((_a = before === null || before === void 0 ? void 0 : before.count) !== null && _a !== void 0 ? _a : 0) + (counts ? 1 : 0), taken: new Map(before === null || before === void 0 ? void 0 : before.taken).set(this, this.changesTaken) };
    }
    /** the proxy refuses every change, as far as is known */
    allRefused() {
        return this.refusedInRow.all >= this.refusedInRow.most;
    }
    /** a request with changes was refused by a 403, the hub knows the session: when none passes, they are tried slowly, one for all */
    changeRefused(fresh, changes) {
        var _a, _b;
        this.refusedInRow.all++;
        this.refusedInRow.most = Math.max(this.refusedInRow.most, ALL_REFUSED + Math.ceil(Math.log2(changes + 1)));
        if (fresh)
            this.refusedInRow.fresh++;
        if (!this.allRefused() || !this.oneHub())
            return;
        apart.forEach((entry) => (entry.at = Math.max(entry.at, Date.now() + KEPT_WAIT)));
        if (!fresh)
            return;
        const wait = Math.min(KEPT_WAIT, 250 * 2 ** Math.min(20, this.refusedInRow.fresh));
        HubConnection.freshAt = Date.now() + wait;
        (_b = (_a = setTimeout(() => FileSystem_1.FileSystem._send_data_to_hub_debounced(), wait + 1)).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
    /** the hub took a request with changes */
    changeTaken(attempt) {
        this.changesTaken++;
        // (cut small while none passed: larger again)
        if (attempt.left !== undefined)
            apart.forEach((entry) => entry.refusals === undefined && (entry.most *= 2));
        this.changesPass();
    }
    /** changes pass again, or may: those refused while all of them were are tried now */
    changesPass() {
        if (this.allRefused()) {
            HubConnection.freshAt = 0;
            apart.forEach((entry) => entry.by.sameHub(this) && (entry.at = 0));
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        }
        this.refusedInRow = { all: 0, fresh: 0, most: ALL_REFUSED };
    }
    /** what a closed connection knew of the models in memory: their states before the last changes, what waits for the hub */
    takeOver(left) {
        this.ledger.adopt(left.ledger);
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
            if (Array.isArray(model._merge_ops) && !hasPlaces(model._merge_ops)) {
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
            if (held.sent === true || this.held.has(model) || !isOnHub(model))
                return;
            apart.set(model, { tries: 0, at: 0, most: Infinity, by: left });
            if (!compares)
                return writeWhole(model);
            if (FileSystem_1.FileSystem._objects_to_send.has(model.model_id)) {
                // changed while no connection was open: compared with that change
                held.state = snapshot(model);
                held.unsaved = true;
                this.dropWaiting(model);
            }
            this.held.set(model, held);
            this.compared.add(model);
        });
        left.doubts.forEach((some, model) => this.doubts.set(model, (this.doubts.get(model) || []).concat(some)));
        left.fates.forEach((ran, batch) => this.fates.set(batch, ran));
        left.doubts.clear();
        left.tracked.clear();
        left.recentChanges.clear();
        left.held.clear();
        left.ledger.reset();
    }
    /** the models in memory are all of this hub: they can be loaded back through this connection */
    oneHub() {
        return hubsUsed.every((other) => other.sameHub(this));
    }
    /**
     * A connection closes (close(), or it gave up). The models it loaded stay in memory: FileSystem._models is one table
     * for the whole program, a load by pointer or by id (load_ptr, load_ptrs, File.load, spinalCore.load) of a model
     * in it gives it without asking the hub. The hub sends their changes to no session anymore: they would stay as they
     * were when it closed (/etc/Status frozen after a second connect, 2026-12-24). Another open connection to the same
     * hub loads them back now; with none, the next connection to this hub that opens a session does, as after a restart
     * of the hub. A connection to another hub does not: its server ids are not those of the models in memory.
     */
    static handOver(closing) {
        // a connection that asked nothing (a session opened and closed, a check of the credentials) followed nothing,
        // unless the models were handed to it, or what another one had changed
        if (!closing.followsModels && !closing.loadBackWanted && closing.held.size === 0)
            return;
        const next = closing.successor(true);
        if (next !== undefined)
            return next.followModelsLeft();
        if (!closing.closed)
            return;
        // (closed before it was open: with what the one before it left)
        if (modelsLeftBy !== undefined && modelsLeftBy !== closing && modelsLeftBy.sameHub(closing))
            closing.takeOver(modelsLeftBy);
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
            console.warn(`[hub] a connection to ${this.hubUrl} closed: the models it loaded are kept in memory, the hub does not send their changes anymore. Not loaded back on their own: this program used several hubs (${hubsUsed.map((hub) => hub.hubUrl).join(', ')}), whose models share one table by server id. Load them again through an open connection.`);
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
        var _a, _b, _c, _d, _e, _f;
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
        // the last changes of a connection that closed go first (leave): a load would be answered without them
        if (isOpenSession(fs._session_num) && this.waitsForClosed())
            return;
        // which hub writes is being asked: what waits leaves once it is known
        if (this.searching !== null)
            return;
        if (this.hubs.givenSeveral && !this.located)
            return void this.findWriter();
        // the hub did not answer the last attempt, the data waits for the next one
        const wait = ((_b = (_a = this.unanswered) === null || _a === void 0 ? void 0 : _a.request) === null || _b === void 0 ? void 0 : _b.session) === fs._session_num ? ((_c = this.unanswered.notBefore) !== null && _c !== void 0 ? _c : 0) - steadyNow() : 0;
        if (wait > 0)
            this.retryAt = Math.max(this.retryAt, Date.now() + wait);
        if (Date.now() < this.retryAt)
            return this.scheduleRetry();
        // what the hub is comes first, for a connection given its session
        if (this.hubUnknown())
            return this.learnHub();
        // the hub may have forgotten that it ran it: its pushes and its add() would be made twice. In text, with whole lists
        // and values, nothing is (the same number: a hub that knows it still answers it)
        const waits = this.unanswered;
        if ((waits === null || waits === void 0 ? void 0 : waits.writer) !== undefined && ((_d = waits.request) === null || _d === void 0 ? void 0 : _d.session) === fs._session_num && isOld(waits)) {
            if (waits.sent !== undefined && this.account() !== undefined)
                return this.receiptTells(waits);
            if (waits.sent !== undefined)
                this.ledger.dropped(waits.sent);
            this.unansweredInText();
        }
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
        // (its commands as they were are for the session it was sent in)
        if (((_e = this.unanswered) === null || _e === void 0 ? void 0 : _e.writer) !== undefined && this.unanswered.sent === undefined && ((_f = this.unanswered.request) === null || _f === void 0 ? void 0 : _f.session) !== session) {
            this.unansweredInText();
            this.leaveOutLists();
        }
        const resent = this.unanswered;
        this.unanswered = null;
        // a numbered batch goes again alone, with its loads and its number: a hub that ran it answers with the answer of
        // the first run and runs nothing (the changes made since by other programs stay, its loads get their models)
        const numberedAgain = !opening && resent !== null && resent.request !== undefined && resent.request.session === session;
        const alone = resent !== null && (resent.tooLarge || numberedAgain || resent.sent !== undefined || resent.left !== undefined);
        if (resent !== null && resent.lists !== undefined)
            this.writeListsAgain(resent.lists);
        const request = numberedAgain
            ? resent.request
            : !opening && this.fs._hub_has('request-ids')
                ? { session, number: this.nextRequestNumber(session) }
                : undefined;
        if (numberedAgain)
            protectFrom = resent.protectFrom;
        // (what another connection left goes alone: refused, it holds nothing else)
        const left = wrote ? changes.left : resent !== null ? resent.left : undefined;
        let queued = alone ? resent.batch : left !== undefined && resent === null ? '' : fs._data_to_send;
        // The first session of a program that loaded the graph entry point is opened alone. What the hub is comes with
        // the answer (PowerBy: graph-node), and the requests ask for the nodes of a graph from then on: a load sent with
        // the opening would be answered before, its nodes as models with their info only, their links unknown until
        // their next change. What was queued with the opening leaves right after it (sessionOpened)
        // (and the one of a program given several hubs: what it asks and changes leaves once the hub is known to be one of
        // a pair, with its receipt, HubLedger)
        // (and the one of a second account: it may not share the models in memory, see refuseAccount)
        // (and after a connection that closed before its last changes were answered: they go before the loads)
        const first = opening && fs._hub_version === null;
        if (opening && !alone && ((first && (FileSystem_1.FileSystem._graph !== undefined || this.hubs.givenSeveral || FileSystem_1.FileSystem.receipts === 'always' || this.otherAccount() !== undefined)) || this.leftHere().length > 0)) {
            const open = /^(?:U \S+ \S+ )?S \d+ /.exec(queued);
            if (open !== null)
                queued = open[0];
        }
        fs._data_to_send = fs._data_to_send.slice(queued.length);
        // a session is opened in text (the version of the hub is not known yet)
        if (writer && opening) {
            written = this.textOf(writer);
            writer = undefined;
        }
        let loads = opening || alone || left !== undefined ? '' : this.pendingLoads;
        if (!opening && !alone && left === undefined)
            this.pendingLoads = '';
        if (numberedAgain && resent.loads) {
            // given back to pendingLoads when the first copy failed
            loads = resent.loads;
            if (this.pendingLoads.startsWith(loads))
                this.pendingLoads = this.pendingLoads.slice(loads.length);
        }
        // the receipt of what this request changes, after everything it carries (HubLedger)
        let sent = resent !== null ? resent.sent : undefined;
        const waited = sent !== undefined && sent.never ? sent : undefined;
        // (the same request again, not its text)
        if (resent !== null && resent.writer !== undefined)
            writer = resent.writer;
        // (of the changes several connections take, one keeps them)
        if (waited !== undefined || (!opening && !alone && this.keepsLedger() && (!wrote || changes.keeper === this))) {
            const commands = queued;
            if (waited !== undefined || wrote || (0, HubLedger_1.changesSomething)(commands)) {
                const what = waited || {
                    created: changes ? changes.registered.slice() : [],
                    taken: changes && changes.taken ? changes.taken : [],
                    bare: new Set(),
                    wrote: (changes && changes.wrote) || [],
                    nodeOps: (changes && changes.nodeOps) || [],
                    commands,
                    batch: wrote ? changes.batch : HubConnection.batches,
                    partial: this.holdersWait(changes),
                };
                const supplied = this.ledger.ready() || (await this.supplyLedger(session));
                if (!supplied || session !== fs._session_num || this.closed) {
                    // it waits as it is: for this hub, or for the one that takes over (recover)
                    this.pendingLoads = loads + this.pendingLoads;
                    this.keepUnanswered(waited !== undefined ? resent : {
                        batch: written + queued,
                        written: written.length,
                        writer,
                        registered: changes ? changes.registered : [],
                        taken: what.taken,
                        timeout: FileSystem_1.FileSystem.send_timeout,
                        tooLarge: false,
                        nodeOps: changes && changes.nodeOps,
                        sent: this.ledger.waiting(what),
                        number: what.batch,
                    });
                    if (this.closed)
                        return this.leave();
                    FileSystem_1.FileSystem._send_data_to_hub_debounced();
                    return;
                }
                if (waited !== undefined)
                    this.ledger.dropped(waited);
                const { created, taken, wrote: lists, nodeOps, batch, partial } = what;
                const record = this.ledger.sending({ created, bare: new Set(created.filter(isEmpty)), taken, wrote: lists, nodeOps, batch, commands: what.commands, partial }, () => FileSystem_1.FileSystem._get_new_tmp_server_id());
                sent = record.sent;
                queued += record.text;
            }
        }
        let body = writer ? writer.body(String(session), queued + loads) : undefined;
        if (writer && body === undefined) {
            // a command of the program that is not well formed : the request goes in text
            written = this.textOf(writer);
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
        if (/(^|\s)L \d/.test(queued))
            this.pathsAskedIn = session;
        if (opening)
            fs._session_num = OPENING_SESSION;
        if (FileSystem_1.FileSystem._disp)
            console.log('sent ->', typeof body === 'string' ? body : `${body.length} bytes of binary commands`);
        const attempt = {
            batch,
            written: resent ? resent.written : written.length,
            writer,
            asWritten: resent ? resent.asWritten : undefined,
            leftOut: resent ? resent.leftOut : undefined,
            registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
            taken: (resent ? resent.taken : []).concat(changes && changes.taken ? changes.taken : []),
            timeout: resent ? resent.timeout : FileSystem_1.FileSystem.send_timeout > 0 ? Math.max(FileSystem_1.FileSystem.send_timeout, this.sendTimeout) : 0,
            tooLarge: resent !== null && resent.tooLarge,
            number: wrote ? changes.batch : resent !== null ? resent.number : 0,
            request,
            loads,
            protectFrom,
            sent,
            nodeOps: (resent && resent.nodeOps) || (changes && changes.nodeOps)
                ? ((resent && resent.nodeOps) || []).concat((changes && changes.nodeOps) || [])
                : undefined,
            at: resent !== null && resent.at !== undefined ? resent.at : Date.now(),
            steadyAt: resent !== null && resent.at !== undefined ? resent.steadyAt : steadyNow(),
            ops: (resent && resent.ops) || (changes && changes.ops),
            reached: resent !== null ? resent.reached : undefined,
            addsOut: resent !== null ? resent.addsOut : undefined,
            deltas: resent !== null ? resent.deltas : undefined,
            rejected: resent !== null ? resent.rejected : undefined,
            late: resent !== null ? resent.late : undefined,
            left,
        };
        // the pushes of these models wait for this answer (4.4.0)
        // (and in the pushes the hub sends to the other connections to it: they set the same models)
        const others = this.sameHubConnections();
        this.order.sending(attempt.taken);
        this.sendingElsewhere();
        if (attempt.taken.length > 0)
            for (const other of others)
                other.order.alsoSending(attempt.taken);
        const carries = carriesChanges(attempt);
        if (carries) {
            this.changesInFlight++;
            this.sending = attempt;
        }
        const leftAt = Date.now();
        let responseText;
        try {
            responseText = await this.request('post', '', body, attempt.timeout, contentType, request && request.number, opening && FileSystem_1.FileSystem.stuck_request_timeout > 0 && opensOnly(written, queued) &&
                !(this.openingIdled && hasLoads(queued))
                ? FileSystem_1.FileSystem.stuck_request_timeout
                : left !== undefined
                    ? ASK_LIMIT
                    : 0, false, attempt);
        }
        catch (error) {
            if (opening && (error === null || error === void 0 ? void 0 : error.idle))
                this.openingIdled = true;
            // (a copy of it may have come: postWithCopies)
            if (!neverCame(error) || Date.now() - leftAt >= (FileSystem_1.FileSystem.stuck_request_timeout || Infinity))
                attempt.reached = true;
            if (carries) {
                this.changesInFlight--;
                this.sending = null;
                // closed meanwhile: the hub is asked (leave)
                if (this.closed)
                    return;
            }
            this.pendingLoads = loads + this.pendingLoads;
            if (opening)
                fs._session_num = NO_SESSION;
            const kind = classify(error);
            if (carries && left !== undefined && kind !== 'malformed' && kind !== 'hub_error') {
                // what another connection left: it waits for its turn again, or is given up
                attempt.refused = { kind: kind === 'rejected' && error.response.status === 403 ? 'refused' : kind === 'rejected' ? 'http' : kind, error };
                const one = { by: this, attempt, asking: false };
                lefts.add(one);
                return void this.ask(one);
            }
            this.onSendFailed(error, opening, session, attempt);
            return;
        }
        if (carries) {
            this.changesInFlight--;
            this.sending = null;
            this.lateSessions = 0;
            for (const model of attempt.taken)
                this.lateDropped.delete(model);
            this.changeTaken(attempt);
            if (this.closed) {
                const one = this.leftHere().find((other) => other.attempt === attempt);
                return one === undefined ? undefined : this.toldOf(one, responseText);
            }
        }
        for (const model of attempt.taken)
            apart.delete(model);
        if (left !== undefined)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
        if (opening && this.refuseAccount(queued))
            return;
        if (opening)
            this.sendingElsewhere();
        this.onHubAnswered();
        // (the changes the opening carried: the hub was not known to have a pair)
        if (opening && carries)
            this.unrecorded = { at: this.answeredAt, models: attempt.taken };
        if (sent !== undefined) {
            sent.answered = true;
            sent.at = this.answeredAt;
            this.ledger.forget(this.answeredAt - FileSystem_1.FileSystem.replay_window);
        }
        this.noteAsked(queued);
        this.applyResponse(responseText, protectFrom);
        this.forgetAsked();
        this.listsAnswered(attempt.writer);
        this.nodesAnswered(attempt);
        this.addsAnswered(attempt);
        this.answeredHere(attempt.taken);
        if (attempt.taken.length > 0)
            for (const other of this.sameHubConnections())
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
        this.watchHub();
        this.sessionOpened();
        // models in memory a closed connection to this hub had loaded: followed again (handOver)
        if (!this.takeLeft() && this.modelsLeft())
            void this.resync(this.generation, 'left');
        else
            this.setState('connected');
    }
    /** the requests of other connections that are not answered: an older state may come through this one meanwhile */
    sendingElsewhere() {
        const sent = [...this.sameHubConnections().map((other) => other.sending || other.unanswered), ...this.leftHere().map((left) => left.attempt)];
        for (const attempt of sent)
            if (attempt && attempt.taken.length > 0)
                this.order.alsoSending(attempt.taken);
    }
    /**
     * A request that added to values is answered (not before its answer is applied, nor after a push kept aside): what the
     * hub has now is what tells later what it lost (OwnAdds), for each connection that follows these values. answered false:
     * it is dropped
     */
    addsAnswered(attempt, answered = true) {
        var _a, _b;
        for (const { model, added } of attempt.ops || []) {
            if (added === undefined)
                continue;
            const waiting = model._added;
            // (this one may be closed: what it noted goes to another one later, takeOver)
            for (const hub of new Set([...FileSystem_1.FileSystem._open_hubs(), this])) {
                const adds = (_b = (_a = hub.tracked) === null || _a === void 0 ? void 0 : _a.get(model)) === null || _b === void 0 ? void 0 : _b.adds;
                if (adds === undefined || hub.held.has(model))
                    continue;
                // (its text wrote the whole value; or it was set since: that value of the hub is not known)
                if (!answered || attempt.writer === undefined || waiting === null)
                    adds.drop(attempt.number);
                else
                    adds.answered(attempt.number, model.get() - (waiting || 0), this.answeredAt);
            }
        }
    }
    /** the request that carried these models is answered: the values of the pushes kept aside for them are applied, or dropped */
    answeredHere(taken) {
        this.order.requestAnswered(taken, this.applyAside);
    }
    /** the pushes any connection to this hub kept aside for these models are applied. Gives the models that had one */
    releaseAside(models, held = false) {
        const told = new Set();
        for (const hub of [...this.sameHubConnections(), this])
            hub.order.release(models, (model, calls) => (told.add(model), hub.applyAside(model, calls)), held);
        return told;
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
    /**
     * changes another connection to this hub sent wait to be sent again: the next ones go after them (_changes_takers). Not
     * for more than ASK_LIMIT when the hub answers this one: the other leaves them after CHECK_LIMIT, open as it is
     * (later when the hub said that it runs them, runsUntil)
     */
    waitsForOther() {
        var _a;
        if (this.unnumbered())
            return false;
        if (this.waitsForClosed())
            return true;
        const others = this.sameHubConnections().filter((other) => other.carriesUnanswered() && other.state !== 'refused');
        for (const other of others) {
            const attempt = other.unanswered;
            if (attempt.watched)
                continue;
            attempt.watched = true;
            void pause(Math.max(0, (attempt.at || Date.now()) + CHECK_LIMIT - Date.now(), ((_a = attempt.runsUntil) !== null && _a !== void 0 ? _a : 0) - steadyNow())).then(() => {
                var _a;
                attempt.watched = false;
                if (other.unanswered !== attempt || other.closed)
                    return;
                if (steadyNow() < ((_a = attempt.runsUntil) !== null && _a !== void 0 ? _a : 0))
                    return FileSystem_1.FileSystem._send_data_to_hub_debounced();
                if (!other.reopening && !other.resyncing && other.searching === null && other.successor() !== undefined)
                    other.stepBack();
                FileSystem_1.FileSystem._send_data_to_hub_debounced();
            });
        }
        return others.length > 0;
    }
    /** open, but its requests fail: another one goes on with them, and writes until the hub answers a request of this one */
    stepBack() {
        this.steppedBack = true;
        this.leave();
        const again = async () => {
            for (let wait = APART_WAIT; this.steppedBack && !this.closed; wait = Math.min(KEPT_WAIT, wait * 2)) {
                await pause(wait);
                if (this.steppedBack && !this.closed && isOpenSession(this.fs._session_num))
                    await this.sessionKnown(this.fs._session_num, ASK_LIMIT);
            }
        };
        void again();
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
            if (this.hubs.givenSeveral && !this.located)
                await this.findWriter();
            const session = this.fs._session_num;
            if (!isOpenSession(session))
                continue;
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
                    if (++httpErrors >= MAX_HTTP_ERRORS && !this.hubs.several) {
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
                const wait = this.backOff();
                // (which hub writes is being asked: a new session with another one, or the same one asked again after the wait)
                if (this.searching !== null && (await this.searching))
                    continue;
                await (0, waitTimeout_1.waitTimeout)(wait);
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
        if (this.probing || this.closed || !this.deferring || this.searching !== null)
            return;
        const fs = this.fs;
        const session = fs._session_num;
        if (!isOpenSession(session))
            return;
        if (FileSystem_1.FileSystem._objects_to_send.size === 0 && this.deferred.length === 0 && this.leftHere().length === 0)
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
            if (this.leftHere().length > 0)
                this.probeIfWaiting();
        });
    }
    /** asks the hub with an empty request: true when it knows the session, false when it refuses it, undefined when it does not say */
    async sessionKnown(session, timeout = FileSystem_1.FileSystem.poll_timeout) {
        try {
            await this.request('post', '', `s ${session} E `, timeout);
            this.onHubAnswered();
            return true;
        }
        catch (error) {
            return classify(error) === 'rejected' ? false : undefined;
        }
    }
    /** called by FileSystem.signal_change for every local change */
    onLocalChange(model) {
        if (this.closed)
            return;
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
        if (this.resyncing || this.toRead.size > 0)
            this.localChanges.set(model, ++this.tick);
        if (this.held.size > 0 || this.resyncing)
            this.changedWhileHeld(model);
        // (set since: the last word)
        if (this.doubts.size > 0 && model._added === null)
            this.doubts.delete(model);
        if (this.check)
            this.check.localChange(model);
    }
    /**
     * a change of a model that waits for the state of the hub. A value set, a pointer: the last word, sent as it is. A
     * list, the attributes of a model, an add(): the change waits too (waitsForHub), it is compared with that state with
     * the ones made before it. Sent at once, it went on a list that lacked what the hub had lost, and that list, with
     * the change, was one this program never had: what was lost could not be told from what another program took out
     */
    changedWhileHeld(model) {
        const held = this.held.get(model);
        if (held === undefined) {
            // an insertion in a list the hub did not give yet in this session: the version it is made on is not known, so
            // it would be written whole, over what the other programs put in it meanwhile
            if (this.state !== 'refused' && this.changesPlaces(model))
                this.held.set(model, { state: snapshot(model), added: 0 });
            return;
        }
        if (held.state.kind === 'items' || held.state.kind === 'attributes')
            return;
        if (typeof model._added === 'number') {
            // (added to a value that left: an operation of its own)
            if (held.sent === true)
                return void this.held.delete(model);
            held.added += model._added;
            model._added = undefined;
        }
        else {
            held.state = snapshot(model);
            held.added = 0;
            held.sent = true;
            held.unsaved = false;
        }
    }
    /** closed: no change is told to this connection anymore, the ones of a model that waits are looked for when it matters */
    changedSinceClosed(model, held) {
        if (!FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
            return;
        // (all it has is what was added before it closed: held.added)
        if (kindOf(model) === 'value' && model._added === undefined && held.added !== 0)
            return;
        this.changedWhileHeld(model);
    }
    changesPlaces(model) {
        if (!FileSystem_1.FileSystem.merge_ops || !this.fs._hub_has('list-delta') || kindOf(model) !== 'items' || !isOnHub(model))
            return false;
        if (model.constructor._whole_lists_only || !(model._merge_ops === null || hasPlaces(model._merge_ops)))
            return false;
        return model._le !== this.fs._list_epoch() && this.tracked.has(model);
    }
    /** a changed model that does not leave yet: it waits for the state of the hub (FileSystem._get_chan_data) */
    waitsForHub(model) {
        const held = this.closed ? undefined : this.held.get(model);
        return held !== undefined && held.sent !== true;
    }
    /**
     * called by a list before it changes, for a change made here: what is put in it and taken out of it
     */
    noteOwn(list, change) {
        if (puttingBack || this.closed)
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
            // still changed lately : kept, with its base. Or a proxy refuses its change, or all of them (one try every KEPT_WAIT,
            // longer than the window): forgotten, its next change started from a state the hub never had, and the one the hub
            // has was taken for a change of another program, put over the one of here
            const refused = apart.has(model) || (this.refusedInRow.all > 0 && FileSystem_1.FileSystem._objects_to_send.has(model.model_id));
            if (this.recentChanges.has(model) || this.held.has(model) || refused) {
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
        if (tracked === undefined)
            return;
        tracked.rebase = true;
        // (a list: when its base is taken, rebase. A load gives the one this program wrote too)
        if (tracked.base.kind !== 'items')
            tracked.foreign = true;
        const { adds } = tracked;
        const told = adds !== undefined && !adds.waits() && model._added !== null ? model.get() - (model._added || 0) : undefined;
        if (this.restoring)
            return told === undefined ? undefined : adds.putBack(told);
        if (tracked.base.kind === 'value' && tracked.others !== true && !isKnown(tracked, fingerprintOf(model)))
            tracked.others = true;
        // (the answer to an addition: see addsAnswered)
        if (told !== undefined)
            adds.moved(told, isKnown(tracked, told));
    }
    /** false when onRemoteChange has nothing to do, whatever the model: none is tracked, none is held */
    watchesRemoteChanges() {
        return this.tracked.size > 0 || this.held.size > 0;
    }
    /** called by FileSystem._get_chan_data once a changed model is written to the hub. added: as an addition to its value */
    onWritten(model, added) {
        var _a;
        const tracked = this.tracked.get(model);
        if (tracked !== undefined) {
            if (added === undefined || !this.countsAdds())
                tracked.adds = undefined;
            else {
                if (tracked.adds === undefined)
                    tracked.adds = new OwnAdds_1.OwnAdds(model.get() - added, tracked.writtenAt);
                tracked.adds.leave(added, HubConnection.batches + 1, Date.now());
            }
            const written = fingerprintOf(model);
            tracked.changed = written !== (tracked.known === undefined ? tracked.baseFingerprint : tracked.known[tracked.known.length - 1]);
            addKnown(tracked, written);
            tracked.written = written;
            tracked.writtenAt = Date.now();
            // (the request being written: counted as it leaves, sendQueuedData)
            (_a = tracked.own) === null || _a === void 0 ? void 0 : _a.leave(tracked.writtenAt, HubConnection.batches + 1);
        }
        // (the hub has what leaves now)
        const held = this.held.size > 0 ? this.held.get(model) : undefined;
        if ((held === null || held === void 0 ? void 0 : held.theirs) !== undefined)
            held.theirs = snapshot(model);
    }
    /** the hub refused the changes at an index of a list: they are written again, whole */
    onListRefused(list) {
        var _a, _b, _c;
        for (const hub of [this, ...this.sameHubConnections()])
            (_c = (_b = (_a = hub.tracked) === null || _a === void 0 ? void 0 : _a.get(list)) === null || _b === void 0 ? void 0 : _b.own) === null || _c === void 0 ? void 0 : _c.lost(HubConnection.batches);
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
            if (held === undefined || this.waitsTold)
                continue;
            // (changed here since it waits, and still here: the hub has the same state, see restoreLocal)
            const mine = this.localChanges.has(model) ? snapshot(model) : held.state;
            this.held.delete(model);
            if (held.sent === true && FileSystem_1.FileSystem._objects_to_send.has(model.model_id)) {
                // set again, and not sent yet: it is newer than any state of the hub
                safely(() => this.putBack(model, held.state), 'restoring a local change');
                continue;
            }
            safely(() => this.settle(model, mine, held.added), 'merging a change with the state of the hub');
        }
        if (FileSystem_1.FileSystem._objects_to_send.size > 0)
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
    }
    /**
     * The models with changes another connection of the program to this hub still has to send, or asks the hub about: these
     * changes belong to the program. The state a load through this connection gives (all are loaded back in the new session,
     * after a restart of the hub) is one without them, it is not applied: put over the models it was taken for the state of
     * here, and the changes were lost. What the hub has comes with their answer, or is compared with them (takeChanges).
     * textPush: a push of a hub that does not number them, a load or a change of another program
     */
    changedElsewhere(textPush) {
        if (textPush && !this.resyncing)
            return undefined;
        const attempts = this.leftHere().map((left) => left.attempt);
        for (const other of this.sameHubConnections()) {
            const attempt = other.unanswered || (this.resyncing || !isOpenSession(other.fs._session_num) ? other.sending : null);
            if (attempt)
                attempts.push(attempt);
            // (what its receipts tell of: answered, it makes again what the hub lost of it)
            if (this.resyncing)
                attempts.push(...other.ledger.sent);
        }
        if (attempts.length === 0)
            return undefined;
        // (held here: the state of the hub is what they wait for, settle)
        return new Set(attempts.flatMap(({ taken }) => taken.filter((model) => !this.held.has(model))));
    }
    /** keep: the models that stay as they are, whatever the answer says */
    applyResponse(responseText, protectFrom, keep = []) {
        // the models changed locally after the batch left : the answer brings
        // their state from before the change, they get their local state back
        const changed = protectFrom === undefined ? [] : this.changedSince(protectFrom);
        if (this.closed && protectFrom !== undefined) {
            this.held.forEach((held, model) => this.changedSinceClosed(model, held));
            // (the changes made since it closed all wait)
            FileSystem_1.FileSystem._objects_to_send.forEach((model) => isOnHub(model) && !this.localChanges.has(model) && changed.push(model));
        }
        const states = changed.map(snapshot);
        const kept = keep.map(snapshot);
        this.fs.send_data_eval(responseText, () => {
            FileSystem_1.FileSystem._apply_from_hub(() => asPutBack(() => keep.forEach((model, i) => restoreState(model, kept[i]))));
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
    /**
     * An answer of the hub put its state over a model changed here since: the local change comes back. It is not a new
     * change: it waits to be sent already, or it was sent since. Noted a second time, an item pushed meanwhile was twice
     * in the list of the hub, and a value that add() changed was written whole, over what the other programs had added
     */
    restoreLocal(model, state) {
        var _a, _b, _c;
        const held = this.held.get(model);
        // (a value set since: the hub may have written this state before that change reached it)
        if (held !== undefined && held.sent === true)
            this.held.delete(model);
        else if (held !== undefined) {
            // it waits for the state of the hub, and nothing of what changed since left: the hub gave that state, compared
            // before the one of here is put back over it (the same state: the hub gave another model, or see onHubModels)
            if (fingerprintOf(model) === fingerprint(state))
                return;
            this.held.delete(model);
            return this.settle(model, state, held.added);
        }
        // sent and answered since: the state of the hub may be older than the change, or have it and a newer one of
        // another program. The hub is asked for the model again (Z, any model the session follows): it has the change by
        // now. A hub that cannot be asked gets the state of here again, as before
        const askAgain = !FileSystem_1.FileSystem._objects_to_send.has(model.model_id);
        if (askAgain && !this.fs._hub_has('list-delta')) {
            // the hub has these changes: nothing is sent. The whole list undid what the others changed in it since
            if (state.kind === 'items' && FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('list-ops') && ((_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.base.kind) === 'items') {
                return this.putBack(model, state);
            }
            if (state.kind === 'items' && fingerprintOf(model) !== fingerprint(state)) {
                // (written whole: the hub has the items, pushed once more they were twice in the list, 4.5.0 to 4.6.14)
                model._merge_ops = null;
                (_c = (_b = this.tracked.get(model)) === null || _b === void 0 ? void 0 : _b.own) === null || _c === void 0 ? void 0 : _c.lostUnless(Array.from(model));
            }
            if (this.askForValue(model, state))
                return;
            return asPutBack(() => restoreState(model, state));
        }
        const theirs = askAgain ? fingerprintOf(model) : undefined;
        this.putBack(model, state);
        if (askAgain && isOnHub(model) && theirs !== fingerprintOf(model))
            this.fs.send(`Z ${model._server_id} `, true);
    }
    /** puts a state of here back over the one of the hub: no change of another program (onRemoteChange) */
    applyHere(put) {
        this.restoring = true;
        try {
            FileSystem_1.FileSystem._apply_from_hub(put);
        }
        finally {
            this.restoring = false;
        }
    }
    /**
     * A number sent and answered since, the hub gave an older one over it: put back here, and the hub is asked for the one
     * it has now (0 added to it: it answers with its value). Sent again, it was written whole, over what the other
     * programs had added. false: a hub that does not add, or nothing of the kind: as before
     */
    askForValue(model, state) {
        if (state.kind !== 'value' || typeof state.value !== 'number' || !isOnHub(model))
            return false;
        if (FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || !this.fs._hub_has('add'))
            return false;
        if (fingerprintOf(model) === fingerprint(state))
            return true;
        this.onBeforeChange(model);
        this.applyHere(() => restoreState(model, state));
        const tracked = this.tracked.get(model);
        if (tracked !== undefined)
            tracked.rebase = false;
        this.fs.send(`I ${model._server_id} 0 `, true);
        return true;
    }
    putBack(model, state) {
        // (what add() added and is not sent stays added to the value of the hub: Val._set)
        if (state.kind === 'value' && typeof model._added === 'number')
            return;
        let back = state;
        if (state.kind === 'items') {
            const ops = model._merge_ops;
            let theirs = Array.from(model);
            const tracked = this.tracked.get(model);
            const known = tracked !== undefined && tracked.base.kind === 'items' && isKnown(tracked, itemsFingerprint(theirs, theirs.length));
            if (known && tracked.foreign !== true) {
                // an older state of this list, that only this program changed: an item moved since is in both, elsewhere
            }
            else if (Array.isArray(ops) && !hasPlaces(ops)) {
                // (a state of before what was sent since: with it, the ones that wait aside)
                if (tracked !== undefined && lacksSent(tracked, state.items, theirs)) {
                    const waiting = new Set(ops.filter((op) => op.op === 'A').map((op) => op.item));
                    theirs = mergeItems(tracked.base.items, tracked.own, state.items.filter((item) => !waiting.has(item)), theirs);
                }
                // the pushes and removes that wait, on the list of the hub
                for (const op of ops) {
                    const at = theirs.indexOf(op.item);
                    if (op.op === 'X') {
                        if (at >= 0)
                            theirs.splice(at, 1);
                    }
                    else if (at < 0 || op.again)
                        theirs.push(op.item);
                }
                back = { kind: 'items', items: theirs };
            }
            else if (tracked !== undefined && tracked.base.kind === 'items') {
                // sent since, or to be written whole: with the items of the other programs the hub gave
                back = mergedList(tracked, tracked.base.items, state, theirs, known);
            }
        }
        // the state of the hub is the one the next changes are made on
        this.onBeforeChange(model);
        this.applyHere(() => restoreState(model, back));
        const tracked = this.tracked.get(model);
        if (tracked !== undefined)
            tracked.rebase = false;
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
        for (const [model, at] of this.localChanges)
            if (at > tick)
                changed.push(model);
        return changed;
    }
    onSendFailed(error, opening, session, attempt) {
        var _a;
        const fs = this.fs;
        let kind = classify(error);
        // (a 400 of a proxy on the way of this one: the way of another one is tried before the changes are dropped, stepBack)
        if (kind === 'malformed' && (0, HubList_1.headerOf)(error.response, 'powerby') === undefined && !opening && !this.unnumbered() && this.successor() !== undefined)
            kind = 'http';
        const late = !opening && isRequestLate(error);
        if (late && steadyNow() - this.lateAt > LATE_WITHIN) {
            this.lateSessions = 0;
            this.lateDropped = new WeakSet();
        }
        const dropped = attempt.taken.length > 0 && attempt.taken.every((model) => this.lateDropped.has(model));
        const reads = late && !dropped && Math.max(this.lateSessions, attempt.late || 0) < LATE_TRIES;
        if (reads)
            kind = 'http';
        // a request with a number goes again as it was to the same hub, which knows it; one with a receipt too, or it is
        // dropped once another one took over (recover). Its text would write whole the lists and the values it changed by a
        // push or an add(), over what the other programs did in them since
        const again = kind === 'unreachable' || kind === 'http' || kind === 'rejected' || (kind === 'too_large' && attempt.sent === undefined);
        if (attempt.writer && !(again && (attempt.sent !== undefined || attempt.request !== undefined))) {
            // sent again in text, as every batch the hub did not take
            this.noteHubOf(error === null || error === void 0 ? void 0 : error.response);
            let text = '';
            try {
                if (attempt.sent === undefined)
                    text = this.textOf(attempt.writer);
                else {
                    // (what becomes of these lists is told by the hub that takes over, if one does)
                    text = attempt.writer.toText();
                    attempt.lists = attempt.writer.changedLists.slice();
                }
            }
            catch (readError) {
                // a batch that can't be read back (a fault of the connector): it threw out of here, and every change after
                // it waited for ever (bug hunt 2026-12-19, round 12). Dropped; its new models forget their temporary id
                console.error('[hub] a batch the hub refused cannot be sent again: its changes are dropped', readError);
                for (const model of attempt.registered)
                    forget(model);
                attempt.registered = [];
                this.nodesDropped(attempt);
                if (attempt.sent !== undefined)
                    this.ledger.dropped(attempt.sent);
                attempt.sent = undefined;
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
                this.leave();
                if (this.waitedTooLong())
                    return this.giveUp(4);
                this.backOff(delay);
                return;
            }
            this.noteFailure(error, (0, HubList_1.notWriter)(error) ? 'the hub does not write now' : 'cannot open a session with the hub');
            if (this.hubs.several)
                void this.findWriter();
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
        if (reads && this.onLate(attempt))
            return;
        if (late)
            kind = 'hub_error';
        if (kind === 'malformed' || kind === 'hub_error') {
            // the hub answers but will never take this batch : sent again and again, it blocked every change after
            // it, and opened a new session every 3 attempts
            const what = kind === 'malformed' ? 'the hub refused a malformed request' : 'a command of a request failed on the hub';
            if (attempt.written > 0 && attempt.written < attempt.batch.length) {
                // the commands of the program (a load with a wrong id...) are dropped, the changes it made are sent again
                // alone : they are refused too if the fault is theirs
                this.dropCommands(attempt.batch.slice(attempt.written), error, what);
                // (its receipt was one of them: written again with the next request)
                if (attempt.sent !== undefined)
                    this.ledger.dropped(attempt.sent);
                this.keepUnanswered({ ...attempt, batch: attempt.batch.slice(0, attempt.written), sent: undefined });
            }
            else {
                this.dropBatch(attempt, error, what);
                if (late) {
                    for (const model of attempt.taken)
                        this.lateDropped.add(model);
                    this.lateSessions = 0;
                }
            }
            this.onHubAnswered();
            return;
        }
        if (kind === 'rejected')
            attempt.rejected = (attempt.rejected || 0) + 1;
        // the request is refused, not the session (the hub answers 401, once): what it changes leaves in requests of its
        // own from now on, whoever sends it. A new session for each try, and this connection wrote nothing else for ever
        if (kind === 'rejected' && error.response.status === 403 && attempt.request !== undefined)
            return void this.onForbidden(attempt, session, error);
        if (!this.unnumbered() && carriesChanges(attempt) && (kind === 'too_large' || attempt.rejected > 1 || (kind === 'rejected' && error.response.status === 403))) {
            for (const model of attempt.taken)
                if (!apart.has(model))
                    apart.set(model, { tries: 0, at: 0, most: Infinity, by: this });
            if (attempt.rejected > 1) {
                attempt.left = 0;
                attempt.refused = { kind: 'refused', error };
                const left = { by: this, attempt, asking: false };
                lefts.add(left);
                return void this.ask(left);
            }
        }
        this.keepUnanswered(attempt);
        if (isRequestRunning(error)) {
            // the hub still runs the first copy of this numbered batch: asked again once it is done
            // (nothing holds a first copy anymore: at the pace of the copies, postWithCopies)
            if (isOld(attempt))
                attempt.notBefore = steadyNow() + FileSystem_1.FileSystem.stuck_request_timeout;
            attempt.runsUntil = Math.max(steadyNow(), (_a = attempt.notBefore) !== null && _a !== void 0 ? _a : 0) + ASK_LIMIT;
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
            this.noteFailure(error, `a proxy refused a request of ${kb(attempt.batch.length + (attempt.writer ? attempt.writer.size() : 0))} as too large (raise its limit, nginx client_max_body_size, or lower FileSystem.max_batch_size)`);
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
    /**
     * The receipt of a request the hub may have forgotten tells what became of it, in a new session: not while the hub still
     * runs it, its receipt is not there yet. Asked as in ask: not run until now, it never will
     */
    async receiptTells(waits) {
        const still = () => { var _a; return !this.closed && this.unanswered === waits && ((_a = waits.request) === null || _a === void 0 ? void 0 : _a.session) === this.fs._session_num; };
        waits.notBefore = steadyNow() + ASK_LIMIT;
        try {
            await this.request('post', '', `s ${waits.request.session} l ${NEVER_RAN} 0 E `, 0, undefined, waits.request.number, ASK_LIMIT, true);
        }
        catch (error) {
            const kind = classify(error);
            if (still() && (kind === 'unreachable' || kind === 'http')) {
                if (isRequestRunning(error)) {
                    this.retryDelay = 0;
                    waits.runsUntil = steadyNow() + 3 * ASK_LIMIT;
                }
                else
                    this.onUnreachable(error);
                return void this.backOff(retryAfter(error));
            }
        }
        if (still())
            this.loseSession();
    }
    /** a request that waits as it was (its receipt was to tell what became of it): in text for a new session, as the others */
    unansweredInText() {
        const attempt = this.unanswered;
        if (attempt === null || attempt.writer === undefined)
            return;
        this.fs._data_to_send = this.fs._data_to_send.slice(attempt.batch.length);
        const deltas = attempt.writer.changedLists.length > 0 ? new Set(attempt.writer.changedLists) : undefined;
        const text = this.textOf(attempt.writer);
        this.keepUnanswered({ ...attempt, batch: text + attempt.batch, written: text.length, asWritten: attempt.writer, writer: undefined, sent: undefined, deltas });
    }
    /**
     * The hub answers request_late to a request still waited for: it ran a later one of the session, and does not run this
     * one (again). It may have run it before, or not, and what it had to say of it is lost. As after a restart: a new session
     * reads everything again, and only what the hub does not have is made again. A connection without credentials keeps its
     * session, what it changed is compared with what the hub sends. false: neither can be done
     */
    onLate(attempt) {
        const reopens = this.account() !== undefined || this.canResume(this.fs._session_num);
        if (!reopens && !carriesChanges(attempt))
            return false;
        this.lateAt = steadyNow();
        this.lateSessions++;
        attempt.late = (attempt.late || 0) + 1;
        console.warn(`[hub] a request came too late to the hub (request_late), it may have run it or not. ${reopens ? 'Opening a new session' : 'Its changes are compared with the hub'}, the program keeps running.`);
        if (reopens) {
            this.lastError = { at: Date.now(), message: 'the hub answered request_late' };
            this.keepUnanswered(attempt);
            this.loseSession(true);
            return true;
        }
        const left = { by: this, attempt, asking: false };
        lefts.add(left);
        this.decided(left, 'unknown');
        this.onHubAnswered();
        return true;
    }
    /**
     * A numbered request answered 403 (the hub says 401 of a session, a proxy says this one): the hub is asked whether it knows
     * the session. Not known, or a 403 again: nothing tells that it is this request, a new session is opened as soon as one
     * can be, and it goes again as it was. Known: what it changes leaves in requests of its own from now on, in the same
     * session, cut in two down to the change that is refused; a request that changes nothing is tried again, slower and slower
     */
    async onForbidden(attempt, session, error) {
        // (not sent again meanwhile)
        attempt.notBefore = steadyNow() + 2 * ASK_LIMIT;
        this.keepUnanswered(attempt);
        const known = await this.sessionKnown(session, ASK_LIMIT);
        attempt.notBefore = undefined;
        if (this.closed || this.unanswered !== attempt || session !== this.fs._session_num)
            return;
        if (known === false)
            return this.onSessionRejected(session, error);
        if (known === undefined || !carriesChanges(attempt)) {
            if (known === undefined)
                this.onUnreachable(error);
            else {
                this.noteFailure(error, 'a proxy refuses a request');
                attempt.notBefore = steadyNow() + Math.min(KEPT_WAIT, 250 * 2 ** Math.min(20, attempt.rejected));
            }
            this.retryAt = 0;
            return void (known === undefined ? this.backOff() : FileSystem_1.FileSystem._send_data_to_hub_debounced());
        }
        this.retryAt = 0;
        this.fs._data_to_send = this.fs._data_to_send.slice(attempt.batch.length);
        this.unanswered = null;
        for (const model of attempt.taken)
            if (isOnHub(model) && !apart.has(model))
                apart.set(model, { tries: 0, at: 0, most: Infinity, by: this });
        attempt.left = 0;
        attempt.fresh = true;
        attempt.refused = { kind: 'refused', error };
        const left = { by: this, attempt, asking: false };
        lefts.add(left);
        void this.ask(left);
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
        this.nodesDropped(attempt);
        this.addsAnswered(attempt, false);
        if (attempt.sent !== undefined)
            this.ledger.dropped(attempt.sent);
        if (attempt.lists !== undefined)
            this.writeListsAgain(attempt.lists);
    }
    /** dropBatch, for the commands of the program in a refused batch : the changes are sent again alone */
    dropCommands(commands, error, what) {
        console.error(`[hub] ${what} (${describe(error)}) : the commands of the program in it are dropped (${kb(commands.length)}), its changes are sent again`);
        failLoads(commands);
    }
    onUnreachable(error) {
        this.noteFailure(error, (0, HubList_1.notWriter)(error) ? `the hub at ${this.hubUrl} does not write now` : `cannot reach the hub at ${this.hubUrl}`);
        if (this.waitedTooLong())
            return this.giveUp(2);
        if (this.state === 'connected' || this.state === 'resyncing') {
            this.disconnections++;
            this.lostAt = this.lostAt || this.failingSince;
            this.setState('disconnected');
        }
        if (this.hubs.several)
            void this.findWriter();
    }
    /**
     * Asks the hubs of the list which one writes, again and again until one does (one search at a time). true: the
     * connection moved to another hub, with a new session on its way; false: the hub in use writes
     */
    findWriter() {
        if (this.searching !== null)
            return this.searching;
        if (this.closed)
            return Promise.resolve(false);
        this.searching = this.search().finally(() => {
            this.searching = null;
            if (this.closed)
                return;
            FileSystem_1.FileSystem._send_data_to_hub_debounced();
            this.probeIfWaiting();
        });
        return this.searching;
    }
    async search() {
        const startedAt = Date.now();
        let wait = 0;
        while (!this.closed) {
            const found = await this.look();
            if (this.closed)
                break;
            if (found !== undefined) {
                this.seenAt = Date.now();
                const moved = found !== this.hubs.current && (0, HubList_1.addressText)(found) !== (0, HubList_1.addressText)(this.hubs.current);
                if (moved)
                    this.moveTo(found);
                this.located = true;
                return moved;
            }
            this.noteFailure(new Error(`${this.hubs.all().length} asked`), 'none of the hubs writes now');
            if (this.waitedTooLong()) {
                this.giveUp(2);
                break;
            }
            const long = Date.now() - startedAt > SEARCH_LONG;
            wait = Math.min(long ? Math.max(SEARCH_MAX, FileSystem_1.FileSystem.reconnect_max_delay) : SEARCH_MAX, wait ? wait * 2 : SEARCH_FIRST);
            // spread the questions of the programs that lost the same hub
            await (0, waitTimeout_1.waitTimeout)(wait * (0.7 + Math.random() * 0.6));
        }
        return false;
    }
    /** one question to every hub of the list, without credentials */
    look(only) {
        var _a, _b;
        if (this.lookAxios === undefined)
            this.lookAxios = this.fs._make_axios({});
        if (only !== undefined) {
            return this.hubs
                .look(this.lookAxios, only, FileSystem_1.FileSystem.url_com, FileSystem_1.FileSystem.hub_look_timeout, (_a = this.looking) === null || _a === void 0 ? void 0 : _a.signal)
                .then((look) => (look.kind === 'none' || look.kind === 'other' ? undefined : only));
        }
        return this.hubs.writer(this.lookAxios, FileSystem_1.FileSystem.url_com, FileSystem_1.FileSystem.hub_look_timeout, FileSystem_1.FileSystem.hub_apart_delay, (_b = this.looking) === null || _b === void 0 ? void 0 : _b.signal);
    }
    /** the requests go to another hub of the pair from now on; an open session is given for one of its own there */
    moveTo(address) {
        const from = this.hubUrl;
        this.hubs.current = address;
        this.fs._move_to(address);
        this.hubUrl = (0, HubList_1.addressText)(address);
        this.retryDelay = 0;
        this.retryAt = 0;
        this.missedLooks = 0;
        const session = this.fs._session_num;
        // (a session given by the program is the one of the hub that writes, whatever the first address)
        if (this.sessionsOpened === 0 || !this.located) {
            console.log(`[hub] the hub that writes is ${this.hubUrl}`);
            return;
        }
        this.switches++;
        console.warn(`[hub] ${this.hubUrl} writes now in place of ${from}${this.hubs.term ? ` (term ${this.hubs.term})` : ''}: going on there, the program keeps running`);
        if (isOpenSession(session))
            this.loseSession();
    }
    /**
     * With several hubs, the one in use is asked now and then whether it still writes when nothing came from it: a
     * machine that lost its power answers nothing and closes nothing, the long poll waited for its own timeout
     */
    watchHub() {
        var _a, _b;
        if (this.watchTimer !== null || !(FileSystem_1.FileSystem.hub_watch_interval > 0))
            return;
        this.watchTimer = setInterval(() => {
            if (!this.hubs.several || this.searching !== null || !isOpenSession(this.fs._session_num))
                return;
            if (Date.now() - this.seenAt < FileSystem_1.FileSystem.hub_watch_interval)
                return;
            const asked = this.hubs.current;
            void this.look(asked).then((found) => {
                if (this.closed || asked !== this.hubs.current || this.searching !== null)
                    return;
                if (found !== undefined) {
                    this.missedLooks = 0;
                    this.seenAt = Date.now();
                }
                else if (++this.missedLooks >= 2) {
                    this.missedLooks = 0;
                    this.onUnreachable(new Error('it does not answer'));
                }
            });
        }, Math.max(100, FileSystem_1.FileSystem.hub_watch_interval));
        (_b = (_a = this.watchTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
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
        this.waitsForClosed();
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
        // a connection opened with a session id has no credentials to open another (but the hub that took over from the
        // one of the session gives one for it)
        if (!FileSystem_1.FileSystem.auto_reconnect || (this.account() === undefined && !this.canResume(session))) {
            console.error(`[hub] the hub no longer knows the session (${describe(error)})`);
            return this.giveUp(3);
        }
        console.warn(`[hub] the hub no longer knows the session (${describe(error)}), it probably restarted${this.fs._hub_has('rights') ? ' (or closed it: the rights or the password of the account changed)' : ''}. Opening a new session, the program keeps running.`);
        this.loseSession();
    }
    /** the hub of the pair that took over gives a session for this one (feature session-resume), opened in an earlier term */
    canResume(session) {
        // (without credentials there is nothing else to try: asked even when no hub said yet that it can)
        return isOpenSession(session) && this.hubs.term > this.sessionTerm && (this.fs._hub_has('session-resume') || this.account() === undefined);
    }
    /** the session is over (or its hub does not write anymore): a new one is opened, what was not answered is kept */
    loseSession(sameRun = false) {
        this.sameRun = sameRun;
        // (what was asked before it restarted may be lost)
        if (!sameRun)
            for (const asked of Array.from(this.leftOut.values()))
                for (const one of asked)
                    one.sameRun = false;
        if (!sameRun)
            for (const one of this.leftDeltas)
                one.sameRun = false;
        const session = this.fs._session_num;
        if (this.canResume(session))
            this.oldSession = String(session);
        else if (this.account() === undefined) {
            console.error('[hub] the session of this connection is over, and it has no credentials to open another one');
            return this.giveUp(3);
        }
        if (this.state === 'connected' || this.state === 'resyncing')
            this.disconnections++;
        this.lostAt = this.lostAt || Date.now();
        this.droppedSessionAnsweredAt = this.answeredAt;
        this.lastKnownId = this.lastCreatedId = 0;
        FileSystem_1.FileSystem._models.forEach((_, id) => (this.lastKnownId = Math.max(this.lastKnownId, id)));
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
        this.waitsTold = false;
        this.setState('reconnecting');
        let recovered = false;
        // (the hub gives a session and what is sent with it is refused at once, by a proxy: new ones were opened without a
        // wait. Once only: a hub that restarts again)
        this.refusedAtOnce = steadyNow() - this.reopenedAt < REFUSED_AT_ONCE ? this.refusedAtOnce + 1 : 0;
        if (this.refusedAtOnce > 1) {
            await (0, waitTimeout_1.waitTimeout)(Math.min(Math.max(500, FileSystem_1.FileSystem.reconnect_max_delay), 500 * 2 ** (this.refusedAtOnce - 2)) * (0.8 + Math.random() * 0.4));
        }
        while (!this.closed) {
            if (this.searching !== null)
                await this.searching;
            if (this.closed)
                break;
            try {
                const answer = await this.request('post', '', this.opening(this.fs._num_inst), FileSystem_1.FileSystem.send_timeout, undefined, undefined, 
                // run twice it only opens a second session: given up when its connection died without a reset
                FileSystem_1.FileSystem.stuck_request_timeout);
                // what the hub that took over has of what the other was sent, before anything else is sent to it
                const plan = await this.readLedger(answer);
                if (plan === undefined) {
                    await this.readWhatRan(generation);
                    await this.readNodes([this.unanswered].concat(this.leftHere().map(({ attempt }) => attempt)).filter(Boolean));
                }
                if (this.closed)
                    break;
                this.onHubAnswered();
                this.fs.send_data_eval(answer);
                if (isOpenSession(this.fs._session_num)) {
                    this.reopenedAt = steadyNow();
                    this.order.reset();
                    this.sendingElsewhere();
                    // a session lost while the models were loaded back: its changes wait to be sent, or are held for the state
                    // of the hub like the others. Left here, they were taken as made since: what this hub lost was not sent
                    // again, and an old state could be (settle, protectLocal)
                    this.localChanges.clear();
                    this.changesPass();
                    this.takeLeftHere(plan !== undefined);
                    if (plan !== undefined)
                        recovered = safely(() => this.recover(plan), 'going on with the hub that took over');
                    else {
                        this.unansweredInText();
                        this.ranBefore();
                        this.askAgain();
                    }
                    this.ledger.reset();
                    this.unrecorded = undefined;
                    this.oldSession = undefined;
                    this.sessionTerm = this.hubs.term;
                    break;
                }
                this.fs._session_num = OPENING_SESSION;
                this.noteFailure(new Error('no session in the answer'), 'cannot open a new session');
            }
            catch (error) {
                if (classify(error) === 'rejected' && this.oldSession !== undefined) {
                    // the session is not one of the hub before (closed, too old, of an account that changed): the credentials
                    this.oldSession = undefined;
                    if (this.account() === undefined) {
                        console.error(`[hub] the hub that took over does not know the session (${describe(error)}), and this connection has no credentials`);
                        this.reopening = false;
                        return this.giveUp(3);
                    }
                    continue;
                }
                if (classify(error) === 'rejected') {
                    // a wrong password (changed on the hub meanwhile): tried again later, not at once
                    const delay = this.loginDelayNext();
                    this.noteFailure(error, `the hub refused the credentials of user ${this.userid}, next try in ${seconds(delay)}`);
                    this.setState('refused');
                    this.leave();
                    await (0, waitTimeout_1.waitTimeout)(this.backOff(delay));
                    continue;
                }
                this.noteFailure(error, (0, HubList_1.notWriter)(error) ? 'the hub does not write now' : 'cannot open a new session with the hub');
                if (this.state === 'refused')
                    this.setState('reconnecting');
                const wait = this.backOff(this.hubs.several ? 0 : retryAfter(error));
                if (this.hubs.several && (await this.findWriter()))
                    continue;
                await (0, waitTimeout_1.waitTimeout)(wait);
                continue;
            }
            await (0, waitTimeout_1.waitTimeout)(this.backOff());
        }
        this.reopening = false;
        if (this.closed)
            return;
        console.log(`[hub] new session opened, ${seconds(Date.now() - this.lostAt)} after losing the hub`);
        this.watchHub();
        const changedMeanwhile = FileSystem_1.FileSystem._objects_to_send.size;
        if (!recovered)
            this.holdRecentChanges();
        this.sessionOpened(changedMeanwhile);
        await this.resync(generation);
    }
    /** a new session: the ones of the connections that left are gone too. told: the ledger tells what became of a request */
    takeLeftHere(told) {
        if (modelsLeftBy !== undefined && modelsLeftBy.sameHub(this))
            this.takeOver(modelsLeftBy);
        for (const left of this.leftHere()) {
            const { sent } = left.attempt;
            left.by.giveBack(left, this, 'unknown', true, told && sent !== undefined && this.ledger.sent.indexOf(sent) >= 0);
        }
    }
    /** the commands that open a session: with the one of the hub before, else with the credentials */
    opening(inst) {
        return this.oldSession !== undefined ? `s ${this.oldSession} S ${inst} E ` : `U ${this.userid} ${this.password} S ${inst} E `;
    }
    /**
     * Asks the hub that took over what it has of the requests of the ledger. answer: the one that gave the new session,
     * not applied yet. Undefined: it cannot be told (answers in JavaScript). Rejects when that hub is lost too
     */
    async readLedger(answer) {
        if (this.keepsLedger())
            for (const { by } of this.leftHere())
                this.ledger.adopt(by.ledger);
        const opened = this.keepsLedger() ? (0, HubLedger_1.readAside)(answer) : undefined;
        if (opened === undefined || opened.session === undefined)
            return undefined;
        // nothing left: nothing to ask
        if (this.ledger.sent.every((sent) => sent.never))
            return this.ledger.fates({ receipts: new Map(), readable: true });
        const ask = async (session, commands) => (0, HubLedger_1.readAside)(await this.request('post', '', `s ${session} ${commands}E `, FileSystem_1.FileSystem.send_timeout, undefined, undefined, FileSystem_1.FileSystem.stuck_request_timeout, true));
        const load = (ids) => ids.map((id) => `l ${id} ${id} `).join('');
        // (the list, and a value to see: read or made by a session of its own, dropped after. This one would follow the
        // models of the list, and not be sent them again when it loads them)
        const aside = async (commands) => {
            const other = (0, HubLedger_1.readAside)(await this.request('post', '', this.opening(0), FileSystem_1.FileSystem.send_timeout, undefined, undefined, FileSystem_1.FileSystem.stuck_request_timeout, true));
            return other && other.session !== undefined ? ask(other.session, commands) : undefined;
        };
        const receipts = this.ledger.receipts();
        const values = receipts.length > 0 ? await ask(opened.session, load(receipts)) : undefined;
        const told = { receipts: new Map(values ? values.values : []), readable: false };
        const unanswered = this.ledger.asksList();
        const list = this.ledger.asked();
        const read = list !== undefined ? await aside(load([list])) : undefined;
        const items = read && read.lists.get(list);
        if (unanswered !== undefined) {
            told.items = items;
            const near = this.ledger.freshReceipts(unanswered, told.items);
            const more = near.length > 0 ? await aside(load(near)) : undefined;
            if (more !== undefined)
                more.values.forEach((value, id) => told.receipts.set(id, value));
        }
        told.readable = told.receipts.size > 0 || told.items !== undefined;
        if (!told.readable) {
            // nothing is there: all lost (a session younger than a round of the hub), or not given to this account (its
            // rights are limited: it does not read what another session made). A value made by another session tells
            const made = await aside('N 1 Val ');
            const id = made && made.ids.get(1);
            const seen = id !== undefined ? await ask(opened.session, load([id])) : undefined;
            told.readable = seen !== undefined && seen.values.has(id);
        }
        const plan = this.ledger.fates(told);
        // (an account with limited rights is given none of the models an earlier session made: they would all look lost)
        if (!told.readable)
            return plan;
        this.idsOfUnanswered(plan, told.items);
        const parts = { cut: false, during: new Set(), compared: false, there: new Set(), absent: new Set(), empty: new Set(), values: new Map() };
        const idsOfCreated = (sent) => (plan.ids.get(sent) || sent.created.map((model) => model._server_id)).filter((id) => id > 0 && id % 4 === 0);
        const look = async (ids) => {
            for (let i = 0; i < ids.length; i += 2000) {
                const some = ids.slice(i, i + 2000);
                const read = await aside(some.map((id, n) => `l ${n + 1} ${id} `).join(''));
                if (read === undefined)
                    return;
                some.forEach((id, n) => {
                    const got = read.loads.get(n + 1);
                    if (got === undefined)
                        return;
                    (got > 0 ? parts.there : parts.absent).add(id);
                    if (got > 0 && !read.filled.has(id))
                        parts.empty.add(id);
                    if (typeof read.values.get(id) === 'number')
                        parts.values.set(id, read.values.get(id));
                });
            }
        };
        const requests = this.ledger.sent;
        const cut = read !== undefined && this.ledger.cutShort(items, plan.fates);
        const during = cut ? new Set() : this.ledger.during(items, plan.fates);
        const compared = cut || this.ledger.inSeveralBlocks(SEVERAL_BLOCKS);
        if (compared)
            await look([].concat(...requests.map(idsOfCreated)));
        else {
            // a round takes the changes made while it is written, for the models it did not come to yet: the requests without
            // their receipt may be there in part (several of them when another program writes much)
            const lost = requests.filter((sent) => !sent.never && plan.fates.get(sent) === 'lost');
            if (lost.length === 0)
                return plan;
            await look([].concat(...lost.map(idsOfCreated)));
            // (nor without a model of theirs: killed while it ran the one it did not answer, the hub may have saved a value it
            // added to and not its receipt. A value other programs changed lately tells nothing: lostOf)
            const adds = lost.some(({ wrote, answered }) => !answered && wrote.some(({ model, added }) => added !== undefined && this.addsAlone(model)));
            if (parts.there.size === 0 && during.size === 0 && !adds)
                return plan;
        }
        const addedTo = new Set();
        for (const { wrote } of requests)
            for (const { model, added } of wrote)
                if (added !== undefined && isOnHub(model))
                    addedTo.add(model._server_id);
        await look(Array.from(addedTo).filter((id) => !parts.values.has(id)));
        Object.assign(parts, { cut, during, compared });
        plan.parts = parts;
        return plan;
    }
    /**
     * No change of another program came lately for a value this one adds to, on one hub that was started again. Not with a
     * pair: the hub that took over was there meanwhile for the other programs, what one of them added as much was taken for
     * the addition of here, that this hub never had; and its receipts are told with the values
     */
    addsAlone(model) {
        if (this.hubs.paired || this.hubs.several)
            return false;
        const tracked = this.tracked.get(model);
        return isOnHub(model) && tracked !== undefined && tracked.foreign !== true;
    }
    /**
     * The request never answered has no receipt there, the list may name what it created all the same: ids this program
     * was never given, or it is the list of an earlier request
     */
    idsOfUnanswered(plan, items) {
        const sent = this.ledger.sent.find((one) => !one.answered && !one.never);
        if (sent === undefined || items === undefined || plan.fates.get(sent) !== 'lost' || sent.created.length === 0)
            return;
        if (items.length !== sent.created.length + (sent.fresh ? 1 : 0))
            return;
        const given = new Set();
        for (const { answered, created } of this.ledger.sent)
            if (answered)
                for (const model of created)
                    given.add(model._server_id);
        const ids = items.slice(0, sent.created.length);
        if (ids.every((id) => id > 0 && !given.has(id) && FileSystem_1.FileSystem._models.get(id) === undefined))
            plan.ids.set(sent, ids);
    }
    /**
     * Another hub took over. What it has of what this program sent is known (readLedger): the changes it has are left
     * as they are there, whatever they became since; the ones it lost, answered or not, are made again:
     * - the models it does not have are created again (new ids), by what holds them
     * - what was added to a value is added, what was pushed in a list or taken out of it is
     * - a value, a list or attributes written whole wait for the state of the hub and are sent only if nobody else
     *   changed them since (settle)
     * - the changes of nodes (K), the commands of the program that change something, in their order
     * A hub killed while it wrote its changes (Plan.parts) has receipts of changes it lost, and changes without their
     * receipt: the models it does not have are created again, the others are not, and what the last requests changed is
     * compared with its state, whatever the receipts say.
     * Cannot be told ('unknown', an account with limited rights): the changes answered are compared as after a restart,
     * the ones not answered are made again.
     */
    recover(plan) {
        var _a, _b;
        // (what a connection left is asked about by each one that opens its session: the first one told goes on with it)
        this.ledger.sent = this.ledger.sent.filter((sent) => !sent.recovered);
        for (const sent of this.ledger.sent)
            sent.recovered = true;
        const fs = this.fs;
        const count = { made: 0, lost: 0, unknown: 0 };
        const nodesMade = [];
        const nodesLost = [];
        const again = new Map();
        const written = new Map();
        const kept = [];
        const missing = new Map();
        const commands = [];
        // the batch that waits to be sent again is one of them: not sent as it was
        const unanswered = this.unanswered;
        if (unanswered !== null && unanswered.sent !== undefined) {
            fs._data_to_send = fs._data_to_send.slice(unanswered.batch.length);
            this.unanswered = null;
        }
        const known = new Set();
        const { parts } = plan;
        let inPart = plan.parts !== undefined && plan.parts.cut;
        // killed between two blocks for sure: a request whose receipt it has is there in part, or HubLedger.cutShort
        let cut = parts !== undefined && parts.cut;
        // what was added to a value, in order. Not compared whole: the value of here can be an older one for a moment, when
        // the long poll brings what an earlier request made
        const additions = new Map();
        const addsTo = (sent, isMade, isInPart = false) => {
            const values = new Set();
            for (const { model, added, value } of sent.wrote) {
                if (added === undefined)
                    continue;
                values.add(model);
                const all = additions.get(model) || [];
                all.push({ added, value, made: isMade, inPart: isInPart, running: !sent.answered });
                additions.set(model, all);
            }
            return values;
        };
        const createAgain = (model) => {
            const id = uncreate(model);
            if (id === undefined)
                return;
            again.set(model, id);
            if (id !== 0)
                missing.set(id, model);
            this.tracked.delete(model);
            this.held.delete(model);
            this.recentChanges.delete(model);
        };
        const absent = [];
        // the last request the hub has: it has the ones before it too
        let madeBatch = this.ledger.past;
        for (const sent of this.ledger.sent) {
            let fate = plan.fates.get(sent) || 'unknown';
            // (cannot be told, but answered several rounds of the hub before it stopped: in its database)
            if (fate === 'unknown' && sent.answered && sent.at < this.droppedSessionAnsweredAt - LOST_AT_MOST)
                fate = 'made';
            if (fate === 'lost' && sent.answered && sent.at < this.droppedSessionAnsweredAt - SURELY_WRITTEN)
                fate = 'made';
            const made = fate === 'made';
            count[fate]++;
            commands.push(...(0, HubLedger_1.commandsToSend)(sent.commands, made || (fate === 'unknown' && sent.answered), sent.answered));
            if (made) {
                if (!sent.answered) {
                    nodesMade.push(...sent.nodeOps);
                    const ids = plan.ids.get(sent);
                    if (ids !== undefined) {
                        FileSystem_1.FileSystem._apply_from_hub(() => sent.created.forEach((model, i) => {
                            const tmp = model._server_id;
                            if (FileSystem_1.FileSystem._tmp_objects[tmp] === model)
                                void FileSystem_1.FileSystem._tmp_id_to_real(tmp, ids[i]);
                        }));
                    }
                }
                if (parts === undefined) {
                    madeBatch = Math.max(madeBatch, sent.batch);
                    kept.push(sent);
                    continue;
                }
                for (const model of sent.created) {
                    if (!parts.absent.has(model._server_id))
                        continue;
                    inPart = cut = true;
                    absent.push(model);
                }
                const added = addsTo(sent, true);
                // (a round that is whole has all of it)
                if (!parts.compared) {
                    madeBatch = Math.max(madeBatch, sent.batch);
                    kept.push(sent);
                    continue;
                }
                // (one without a state to compare with would be written as it is here: only when the hub lost it for sure)
                for (const model of sent.taken)
                    if (isOnHub(model) && !added.has(model) && (parts.cut || this.tracked.has(model)))
                        known.add(model);
                continue;
            }
            if (fate === 'unknown' && sent.answered) {
                for (const model of sent.taken)
                    if (isOnHub(model))
                        known.add(model);
                continue;
            }
            nodesLost.push(...sent.nodeOps);
            for (const model of sent.taken)
                (_b = (_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.own) === null || _b === void 0 ? void 0 : _b.lost(sent.batch);
            const some = parts !== undefined && (parts.during.has(sent) || (plan.ids.get(sent) || sent.created.map((model) => model._server_id)).some((id) => parts.there.has(id)));
            const added = parts !== undefined ? addsTo(sent, false, some && !brokenOff(sent, parts)) : undefined;
            if (parts !== undefined && (parts.compared || some)) {
                const ids = plan.ids.get(sent);
                if (ids !== undefined) {
                    FileSystem_1.FileSystem._apply_from_hub(() => sent.created.forEach((model, i) => {
                        const tmp = model._server_id;
                        if (parts.there.has(ids[i]) && FileSystem_1.FileSystem._tmp_objects[tmp] === model)
                            void FileSystem_1.FileSystem._tmp_id_to_real(tmp, ids[i]);
                    }));
                }
                if (some)
                    inPart = true;
                for (const model of sent.created)
                    if (!parts.there.has(model._server_id))
                        absent.push(model);
                for (const model of sent.taken)
                    if (!added.has(model))
                        written.set(model, { added: 0, ops: [], whole: true });
                continue;
            }
            sent.created.forEach(createAgain);
            const told = new Map();
            for (const wrote of sent.wrote)
                told.set(wrote.model, wrote);
            for (const model of sent.taken) {
                if (added !== undefined && added.has(model))
                    continue;
                let entry = written.get(model);
                if (entry === undefined)
                    written.set(model, (entry = { added: 0, ops: [], whole: false }));
                const wrote = told.get(model);
                if (wrote !== undefined && wrote.added !== undefined)
                    entry.added += wrote.added;
                else if (wrote !== undefined && wrote.ops !== undefined && !wrote.ops.some((op) => op.op === 'S'))
                    entry.ops.push(...wrote.ops);
                else
                    entry.whole = true;
            }
        }
        absent.forEach(createAgain);
        additions.forEach((all, model) => {
            if (known.has(model) || written.has(model) || !isOnHub(model))
                return;
            const lost = lostOf(all, parts.values.get(model._server_id), model.get() - (model._added || 0), cut, parts !== undefined && parts.compared, this.addsAlone(model));
            if (lost !== 0)
                written.set(model, { added: lost, ops: [], whole: false });
        });
        // the ones it has since before what the same request put in them
        if (parts !== undefined) {
            for (const sent of this.ledger.sent) {
                for (const model of sent.created) {
                    // (created with nothing: empty is no loss, what another program put in it since is not for this one to write)
                    if (!isOnHub(model) || !parts.empty.has(model._server_id) || sent.bare.has(model) || isEmpty(model))
                        continue;
                    const all = additions.get(model);
                    // (the value it was created with, then what was added: told above)
                    if (all !== undefined && all[0].value === all[0].added)
                        continue;
                    inPart = true;
                    written.delete(model);
                    const tracked = this.tracked.get(model);
                    if (tracked !== undefined && all === undefined) {
                        // changed since: compared, empty is a state it had
                        const empty = emptyState(model);
                        if (empty !== undefined)
                            addKnown(tracked, fingerprint(empty));
                        known.add(model);
                        continue;
                    }
                    if (kindOf(model) === 'items')
                        model._merge_ops = null;
                    else if (all !== undefined)
                        model._added = null;
                    FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
                }
            }
        }
        // what the hub has and holds one of them, written again
        for (const model of absent) {
            for (const holder of [].concat(model._parents || [])) {
                if (!isOnHub(holder))
                    continue;
                if (this.tracked.has(holder))
                    known.add(holder);
                else {
                    if (kindOf(holder) === 'items')
                        holder._merge_ops = null;
                    FileSystem_1.FileSystem._objects_to_send.set(holder.model_id, holder);
                }
            }
        }
        // a pointer that only knows the id of a model created again
        if (missing.size > 0) {
            for (const sent of this.ledger.sent) {
                for (const model of [...sent.created, ...sent.taken]) {
                    if (kindOf(model) !== 'pointer' || model.data.model != null || !missing.has(model.data.value))
                        continue;
                    model.data = { model: missing.get(model.data.value), value: undefined };
                }
            }
        }
        written.forEach((entry, model) => {
            if (!isOnHub(model))
                return;
            if (!entry.whole && entry.ops.length === 0 && entry.added !== 0 && model._added !== null) {
                model._added = (model._added || 0) + entry.added;
                FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
            }
            else if (!entry.whole && entry.ops.length > 0 && model._merge_ops !== null && !hasPlaces(model._merge_ops) && !this.tracked.has(model)) {
                // (one that is followed is compared: the hub may have written the list with a request whose receipt it lost. Made
                // again, a push was there twice, and one taken out since cancelled the remove: the item stayed)
                model._merge_ops = entry.ops.concat(model._merge_ops || []);
                model._mb = undefined;
                FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
            }
            else
                known.add(model);
        });
        if (this.unrecorded !== undefined && this.unrecorded.at >= this.droppedSessionAnsweredAt - LOST_AT_MOST) {
            for (const model of this.unrecorded.models)
                if (isOnHub(model))
                    known.add(model);
        }
        // (what was added is told above)
        for (const [model, tracked] of this.tracked) {
            if (tracked.adds === undefined)
                continue;
            if (known.has(model))
                tracked.adds.drop();
            else
                tracked.adds = tracked.adds.restarted(model.get() - (model._added || 0));
        }
        this.rebaseOnMade(kept, known);
        // (the ones of the requests that cannot be told too, as after a restart)
        this.holdRecentChanges(known, madeBatch);
        // (lost for sure: not saved until that comparison is done)
        written.forEach((_, model) => {
            const held = this.held.get(model);
            if (held !== undefined)
                held.unsaved = true;
        });
        if (FileSystem_1.FileSystem._graph !== undefined && (nodesMade.length > 0 || nodesLost.length > 0 || again.size > 0)) {
            FileSystem_1.FileSystem._graph.moved(fs, nodesMade, nodesLost, again);
        }
        commands.push(...this.askedAgain());
        this.sendAgain(commands, missing);
        if (this.hubs.paired)
            this.lastSwitch = { at: Date.now(), hub: this.hubUrl, made: count.made, lost: count.lost, unknown: count.unknown, created: again.size };
        if (this.ledger.sent.length > 0) {
            console.log(`[hub] of the last ${this.ledger.sent.length} requests that changed something, the hub has ${count.made}` +
                (count.lost ? `, ${count.lost} were lost and are made again` : '') +
                (again.size ? ` (${again.size} models created again)` : ''));
        }
        if (inPart) {
            console.warn('[hub] the hub was killed while it wrote its changes: what the last requests changed is compared with its state');
        }
        if (count.unknown > 0) {
            console.warn(`[hub] what became of ${count.unknown} requests cannot be told (an account whose rights are limited does not read what an earlier session made): compared with the state of the hub, a change made just before may be made twice or be missing`);
        }
    }
    /** the attributes that wait for the hub: their base is what the hub has of what was written in them */
    rebaseOnMade(made, models) {
        for (const sent of made) {
            for (const { model, attributes } of sent.wrote) {
                if (attributes === undefined)
                    continue;
                const tracked = this.tracked.get(model);
                if (tracked === undefined || tracked.base.kind !== 'attributes')
                    continue;
                if (models.has(model) || FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    tracked.base = { kind: 'attributes', attributes };
            }
        }
    }
    /** a request was answered: what it asked may still have to come (asked) */
    noteAsked(commands) {
        if (commands.length === 0 || !this.fs._hub_loads_in_channel())
            return;
        for (const command of (0, HubLedger_1.commandsOf)(commands)) {
            const cb = callbackOf(command);
            if (cb !== undefined && isAwaited(cb))
                this.asked.set(cb, command);
        }
    }
    forgetAsked() {
        this.asked.forEach((_command, cb) => {
            if (!isAwaited(cb))
                this.asked.delete(cb);
        });
    }
    /** what a session that is lost had to give, once: for the next one */
    askedAgain() {
        this.forgetAsked();
        const commands = Array.from(this.asked.values());
        this.asked.clear();
        if (commands.length > 0)
            console.log(`[hub] ${commands.length} loads the hub had answered and not given yet are asked again`);
        return commands;
    }
    askAgain() {
        this.deferred = this.askedAgain().map((command) => (0, HubLedger_1.withIds)(command, (id) => id)).join('') + this.deferred;
    }
    /** commands of the program sent again, after the changes; one that names a model created again waits for its new id */
    sendAgain(commands, missing) {
        let text = '';
        for (const command of commands) {
            const waits = (0, HubLedger_1.idsOf)(command).filter((id) => missing.has(id));
            if (waits.length === 0) {
                text += (0, HubLedger_1.withIds)(command, (id) => id);
                continue;
            }
            const startedAt = Date.now();
            const look = () => {
                if (this.closed)
                    return;
                const idNow = (id) => {
                    const model = missing.get(id);
                    return model === undefined ? id : model._server_id;
                };
                if (waits.every((id) => idNow(id) > 0 && idNow(id) % 4 === 0))
                    return this.fs.send((0, HubLedger_1.withIds)(command, idNow), true);
                if (Date.now() - startedAt > FileSystem_1.FileSystem._callback_wait_timeout) {
                    console.error(`[hub] a command (${command[0]}) of a model the hub lost is dropped: the model was not created again`);
                    failLoads(command.join(' '));
                    return;
                }
                setTimeout(look, 50);
            };
            setTimeout(look, 50);
        }
        this.deferred = text + this.deferred;
    }
    /**
     * A restarting hub drops the changes it received during its last seconds,
     * although it acknowledged them ; and the other programs may have changed
     * the models since it restarted. Sending again blindly the state of the
     * models this program changed shortly before would undo their changes :
     * they are held instead until the hub sends its state, then settled (see
     * settle). The models changed while the hub did not answer are sent, as
     * they never reached it ; except the lists and the models with attributes,
     * merged with the state of the hub. only: the models to hold, when it is known which changes the hub lost
     * (recover), in place of those changed lately; madeBatch: the last request the hub has
     */
    holdRecentChanges(only, madeBatch = 0) {
        if (FileSystem_1.FileSystem.replay_window <= 0)
            return;
        // from the last answer of the dropped session, however long the outage was
        const since = (this.droppedSessionAnsweredAt || Date.now()) - FileSystem_1.FileSystem.replay_window;
        let held = 0;
        let replayed = 0;
        this.compared = new WeakSet();
        // what this program put in a list or took out of it, that the hub has for sure (another program changed it since,
        // when the hub does not have it as it was left)
        const sure = only !== undefined
            ? (own) => own.batch <= madeBatch || own.at < this.droppedSessionAnsweredAt - SURELY_WRITTEN
            : (own) => own.at < since;
        const hold = (model) => {
            var _a, _b;
            if (!isOnHub(model))
                return;
            const waits = this.held.get(model);
            if (waits !== undefined && waits.sent === true)
                this.held.delete(model);
            else if (waits !== undefined) {
                // since the restart before this one: with what was changed meanwhile, which never left
                waits.state = snapshot(model);
                waits.unsaved = waits.unsaved === true || FileSystem_1.FileSystem._objects_to_send.has(model.model_id);
                this.dropWaiting(model);
                this.compared.add(model);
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
            (_a = tracked.adds) === null || _a === void 0 ? void 0 : _a.held(this.maybeLostSince());
            if (tracked.own !== undefined) {
                // (the request the hub did not answer goes again)
                if (this.unanswered !== null)
                    tracked.own.lost(this.unanswered.number);
                foldOwn(tracked, sure);
            }
            this.held.set(model, { state: snapshot(model), added: typeof model._added === 'number' ? model._added : 0, unsaved: FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || ((_b = tracked.adds) === null || _b === void 0 ? void 0 : _b.waits()) === true });
            this.dropWaiting(model);
            this.compared.add(model);
            held++;
        };
        // (of the last seconds, answered: it may be lost with what waits)
        const wroteLately = (model) => { var _a; return (((_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.writtenAt) || 0) >= since; };
        // the pushes and removes waiting as list operations merge on a hub that takes them (list-ops) : sent
        const listOps = FileSystem_1.FileSystem.merge_ops && this.fs._hub_has('list-ops');
        for (const model of FileSystem_1.FileSystem._objects_to_send.values()) {
            const ops = model._merge_ops;
            const lost = only !== undefined ? only.has(model) : wroteLately(model);
            // (not the changes at an index, list-delta: made on a version of before the restart, they are merged here)
            if (listOps && Array.isArray(ops) && ops.length > 0 && !hasPlaces(ops) && !lost)
                continue;
            if (kindOf(model) === 'items' || kindOf(model) === 'attributes')
                hold(model);
            // what was added before what waits is lost with the rest
            else if (lost && typeof model._added === 'number')
                hold(model);
        }
        if (only !== undefined) {
            // (a value changed since is sent, as below)
            only.forEach((model) => {
                if (!FileSystem_1.FileSystem._objects_to_send.has(model.model_id))
                    hold(model);
            });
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
     * The batch the hub did not answer goes again in the new session, in text: the lists this program changed, and the
     * attributes of a model, are whole there, over what the other programs did in them since the hub restarted. The ones
     * compared with the state of the hub (before this batch comes back, or since) are left out: settle makes these
     * changes again. So are the values it adds to: only the whole value of here can be written in text, over what the other
     * programs added (settleAdds)
     */
    leaveOutLists() {
        var _a;
        this.leaveOutOfText();
        // (the ones of a request before wait too: the next one got no answer either before the hub sent its lists. Forgotten,
        // what both created was there twice)
        Array.from(this.leftOut.keys()).forEach((model) => this.held.has(model) || this.leftOut.delete(model));
        const attempt = this.unanswered;
        if (attempt === null)
            return;
        const batch = attempt.number;
        (_a = attempt.leftOut) === null || _a === void 0 ? void 0 : _a.forEach((left, model) => {
            const others = (this.leftOut.get(model) || []).filter((one) => one.batch !== batch);
            this.leftOut.set(model, others.concat({ ...left, batch, sameRun: this.sameRun }));
        });
        if (attempt.deltas === undefined)
            return;
        this.leftDeltas = this.leftDeltas.filter((one) => one.batch !== batch && Array.from(one.lists).some((model) => this.held.has(model)));
        this.leftDeltas.push({ batch, sameRun: this.sameRun, lists: new Set(attempt.deltas), created: new Set(attempt.registered), ops: attempt.ops || [] });
    }
    leaveOutOfText() {
        var _a, _b, _c, _d, _e;
        const attempt = this.unanswered;
        // (the batch is the start of what is queued)
        if (attempt === null || attempt.written === 0 || !this.fs._data_to_send.startsWith(attempt.batch))
            return;
        const left = (id) => {
            const model = FileSystem_1.FileSystem._models.get(id);
            return model !== undefined && this.compared.has(model) && (kindOf(model) === 'items' || kindOf(model) === 'attributes');
        };
        const wait = new Set((_a = attempt.asWritten) === null || _a === void 0 ? void 0 : _a.writtenLists().filter(left));
        for (const id of ((_b = attempt.asWritten) === null || _b === void 0 ? void 0 : _b.addedValues()) || []) {
            const model = FileSystem_1.FileSystem._models.get(id);
            // (set since: that value leaves after it)
            if (model !== undefined && this.countsAdds() && (this.compared.has(model) || model._added === null))
                ((_c = attempt.addsOut) !== null && _c !== void 0 ? _c : (attempt.addsOut = new Set())).add(id);
        }
        (_d = attempt.addsOut) === null || _d === void 0 ? void 0 : _d.forEach((id) => wait.add(id));
        // (the hub did not restart: a value it has from this request may have been changed by another program since, compared too)
        const value = (id) => {
            const model = FileSystem_1.FileSystem._models.get(id);
            return model !== undefined && this.compared.has(model) && kindOf(model) === 'value';
        };
        if (attempt.asWritten !== undefined && wait.size === 0 && !attempt.late)
            return;
        let text = attempt.asWritten !== undefined ? textAfter(attempt.asWritten.toText(wait), attempt.ran) : (0, HubCommands_1.textWithout)(attempt.batch.slice(0, attempt.written), left);
        if (attempt.late)
            text = (0, HubCommands_1.textWithout)(text, value);
        (_e = attempt.leftOut) !== null && _e !== void 0 ? _e : (attempt.leftOut = new Map());
        (0, HubCommands_1.wholesIn)(attempt.batch.slice(0, attempt.written), left).forEach((value, id) => {
            const model = FileSystem_1.FileSystem._models.get(id);
            const created = new Set();
            const named = (sid) => {
                const made = FileSystem_1.FileSystem._tmp_objects[Number(sid)];
                if (made !== undefined)
                    created.add(made);
                return made || FileSystem_1.FileSystem._models.get(Number(sid));
            };
            const parts = value === '' ? [] : value.split(',');
            if (kindOf(model) === 'items')
                attempt.leftOut.set(model, { state: { kind: 'items', items: parts.map(named) }, created });
            else {
                const attributes = {};
                for (const part of parts)
                    attributes[part.slice(0, part.lastIndexOf(':'))] = named(part.slice(part.lastIndexOf(':') + 1));
                attempt.leftOut.set(model, { state: { kind: 'attributes', attributes }, created });
            }
        });
        const queued = this.fs._data_to_send.slice(attempt.batch.length);
        attempt.batch = text + attempt.batch.slice(attempt.written);
        this.fs._data_to_send = attempt.batch + queued;
        attempt.written = text.length;
    }
    /** an id the hub gave to a model this program created, in this session */
    noteCreated(id) {
        this.lastCreatedId = id;
    }
    /**
     * a model made by a hub that started after the last answer of the dropped session: not by a request of before. A hub counts
     * its ids from the second it started in (SpinalHub 4.2.19 and later: 2^21 ids a second since 2023-11-14, from 2^47). From
     * 4.5.15 on it starts further when it restarts soon, after the ids it kept for the run before: so above the ones this program
     * knew then, and not far below the ones it gives now. false too when it cannot be told: an older hub, whose ids are
     * addresses, or a clock far behind the one of here
     */
    madeSince(model) {
        const id = model._server_id;
        if (id < COUNTED_IDS || id < this.lastKnownId + IDS_A_SECOND || id < this.lastCreatedId - IDS_A_SECOND)
            return false;
        if (this.droppedSessionAnsweredAt === 0)
            return false;
        return Math.floor((id - COUNTED_IDS) / IDS_A_SECOND) + 1700000000 > Math.floor(this.droppedSessionAnsweredAt / 1000);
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
     * A model changed again since it was held did not leave (changedWhileHeld): mine is its state with that change.
     * added: what was added to a value since, and never left
     */
    settle(model, mine, added = 0) {
        var _a, _b;
        const theirs = snapshot(model);
        const asMade = this.changesAsMade(model, theirs, mine);
        // what waits is in mine
        if (asMade === undefined)
            this.dropWaiting(model);
        const theirFingerprint = fingerprint(theirs);
        const tracked = this.tracked.get(model);
        // the request the hub did not answer may have run: what it created is there under ids this program never got
        const asked = this.takeAsked(model, mine, tracked !== undefined);
        let seen = theirs;
        for (const one of asked) {
            const before = seen;
            seen = withOwn(before, one, tracked, mine, (made) => !one.sameRun && this.madeSince(made), (value) => this.tracked.get(value));
            if (seen !== before)
                this.hasRun(one.batch);
        }
        const last = asked[asked.length - 1];
        const seenFingerprint = seen === theirs ? theirFingerprint : fingerprint(seen);
        const known = tracked === undefined || isOwn(tracked, seen, seenFingerprint);
        if (last !== undefined && tracked !== undefined && lastWritten(tracked, theirFingerprint))
            this.hasRun(last.batch);
        if ((tracked === null || tracked === void 0 ? void 0 : tracked.adds) !== undefined && this.settleAdds(model, tracked, theirFingerprint, known, added))
            return;
        // (nothing else to send: the models of here still go in the place of the ones it created)
        const ranState = seen === theirs ? undefined : seenFingerprint === fingerprint(mine) ? mine : seen;
        const settled = asMade !== undefined
            ? undefined
            : ((_a = this.settledState(tracked, mine, seen, seenFingerprint, known, attributesOf(asked))) !== null && _a !== void 0 ? _a : ranState);
        // the state of the hub, the base of the next changes
        if (tracked !== undefined) {
            // (changes of another program are in it: a second restart may bring back a state of before them, a known one)
            if (!known)
                tracked.foreign = tracked.others = true;
            setBase(tracked, theirs.kind === 'items' || theirs.kind === 'attributes' ? theirs : NO_BASE, theirFingerprint);
            tracked.own = mine.kind === 'items' && theirs.kind === 'items' ? (_b = tracked.own) === null || _b === void 0 ? void 0 : _b.compared(mine.items, theirs.items, HubConnection.batches) : undefined;
        }
        if (asMade !== undefined)
            return asMade();
        if (settled === undefined) {
            if (added !== 0)
                model.add(added);
            return;
        }
        // what the hub lost goes back at its place when nobody else changed the list; else at the end: for a place the list
        // went whole, over what the others sent as they came back (an item pushed is before theirs here, once merged)
        const placed = settled === mine && (tracked === null || tracked === void 0 ? void 0 : tracked.foreign) !== true;
        // what is put back is no change of this program: what it did is noted already (own), the rest is what the others did
        // or an item that only moved. Noted as its own, it was made again over them at the next restart
        asPutBack(() => {
            if (settled.kind === 'items' && this.sendDifference(model, settled.items, placed ? settled.items : undefined, theirs))
                return;
            // written whole : the list operations of set_or_push would miss the items it replaces
            if (settled.kind === 'items')
                model._merge_ops = null;
            restoreState(model, settled);
        });
    }
    /**
     * a list the request without an answer changed on its version, left out of its text: what it asked for is the list of
     * here, with what it put in it that was taken out since
     */
    deltaAsked(model, mine) {
        if (mine.kind !== 'items')
            return [];
        return this.leftDeltas.filter(({ lists }) => lists.has(model)).map(({ batch, sameRun, created, ops }) => {
            const items = new Set(mine.items);
            for (const wrote of ops) {
                if (wrote.model !== model)
                    continue;
                for (const { op, item, items: some } of wrote.ops || [])
                    if (op !== 'X')
                        for (const put of some || [item])
                            if (created.has(put))
                                items.add(put);
            }
            return { batch, sameRun, state: { kind: 'items', items: Array.from(items) }, created };
        });
    }
    /** what the requests without an answer wrote in model, in their order: the state of the hub is there, asked once */
    takeAsked(model, mine, deltas) {
        const asked = this.leftOut.get(model) || [];
        const more = deltas ? this.deltaAsked(model, mine).filter(({ batch }) => !asked.some((one) => one.batch === batch)) : [];
        this.leftOut.delete(model);
        for (const { lists } of this.leftDeltas)
            lists.delete(model);
        return asked.concat(more).sort((a, b) => a.batch - b.batch);
    }
    /**
     * What the hub lacks of the numbers is added to them (settleAdds). Not when the program has several connections to this hub:
     * each of them compares the models with the hub after a restart, and each one would add it. The whole value is put back then
     */
    countsAdds() {
        return this.sameHubConnections().length === 0;
    }
    /** what the hub answered since (ms) in the dropped session may be lost */
    maybeLostSince() {
        return (this.droppedSessionAnsweredAt || Date.now()) - LOST_AT_MOST;
    }
    /**
     * A number this program added to lately: what the hub lacks of it is added to the value it has (OwnAdds.lacks), which
     * keeps what the other programs added. What a request without an answer added waits when that value does not tell
     * whether the hub ran it: what else it changed may (doubts, decided in releaseHeld). added: never left.
     * false: the hub lost a value written whole, it is for settledState
     */
    settleAdds(model, tracked, theirs, known, added) {
        // (the whole value goes back: nothing of what was noted is to be made again)
        if (!this.countsAdds())
            tracked.adds = undefined;
        if (tracked.adds === undefined || typeof theirs !== 'number' || typeof model.get() !== 'number')
            return false;
        const lacks = tracked.adds.lacks(theirs, this.maybeLostSince(), known, (batch) => this.fates.get(batch) === false);
        if (lacks === undefined)
            return false;
        for (const batch of lacks.ran)
            this.hasRun(batch);
        if (lacks.doubts.length > 0)
            this.doubts.set(model, (this.doubts.get(model) || []).concat(lacks.doubts));
        if (!known)
            tracked.foreign = true;
        setBase(tracked, NO_BASE, theirs);
        tracked.adds = tracked.adds.restarted(theirs);
        if (lacks.missing !== 0)
            this.settled.replayed++;
        else if (!known)
            this.settled.kept++;
        if (lacks.missing + added !== 0)
            model.add(lacks.missing + added);
        return true;
    }
    /**
     * Before the request without an answer goes in the new session, when it added to a number: another program may have added
     * to it too, and it does not tell whether the hub ran the request. The values it set do, as long as nobody writes them
     * again. Read in a session of its own, that asks nothing else. Nothing tells: taken as not run, when others add to that
     * number (a hub that stops answers what it ran)
     */
    async readWhatRan(generation) {
        const attempt = this.unanswered;
        if (attempt === null || attempt.writer === undefined || this.account() === undefined)
            return;
        if (!attempt.reached)
            return void this.fates.set(attempt.number, false);
        if (!attempt.taken.some((model) => { var _a, _b; return (_b = (_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.adds) === null || _b === void 0 ? void 0 : _b.waits(); }))
            return;
        const set = new Map();
        for (const model of attempt.taken) {
            const tracked = this.tracked.get(model);
            if (!isOnHub(model) || kindOf(model) !== 'value' || tracked === undefined || tracked.adds !== undefined)
                continue;
            if (lastWritten(tracked, tracked.written) && set.size < READ_AT_MOST)
                set.set(String(model._server_id), tracked);
        }
        if (set.size === 0)
            return;
        try {
            const opened = await this.request('post', '', `U ${this.userid} ${this.password} S 0 E `, 0, undefined, undefined, ASK_LIMIT, 'text');
            const session = /_session_num\s*=\s*'?([\w-]+)/.exec(String(opened));
            if (session === null || session[1].startsWith('-'))
                return;
            const loads = Array.from(set.keys()).map((id) => `l ${NEVER_RAN} ${id} `).join('');
            const answer = await this.request('post', '', `s ${session[1]} ${loads}E `, 0, undefined, undefined, ASK_LIMIT, 'text');
            if (generation !== this.generation)
                return;
            for (const [, id, text, value] of Array.from(String(answer).matchAll(/FSo\[(\d+)\]\.set\((?:dUriC\('([^']*)'\)|([^)']*))\)/g))) {
                const tracked = set.get(id);
                if (tracked === undefined)
                    continue;
                const theirs = text !== undefined ? valueFingerprint(decodeURIComponent(text)) : typeof tracked.written === 'boolean' ? Number(value) !== 0 : Number(value);
                if (theirs === tracked.written)
                    return void this.hasRun(attempt.number);
                if (isKnown(tracked, theirs))
                    this.fates.set(attempt.number, false);
            }
        }
        catch (error) {
            console.warn(`[hub] what became of the last request could not be read (${describe(error)})`);
        }
    }
    /**
     * The list the hub gives (theirs) is the one the changes that wait were made on: made on it, they give the one of here
     * (mine). Nobody else changed it: they leave as they are, at their places, and the list of here stays. Compared, an item
     * put at an index went to the end, and the next change at an index took another item. Gives what does it; undefined:
     * they were made on another list
     */
    changesAsMade(list, theirs, mine) {
        const ops = list._merge_ops;
        const version = list._lv;
        if (theirs.kind !== 'items' || mine.kind !== 'items' || !hasPlaces(ops))
            return undefined;
        if (version === undefined || version < 0 || list._le !== this.fs._list_epoch() || !gives(theirs.items, ops, mine.items))
            return undefined;
        return () => {
            FileSystem_1.FileSystem._apply_from_hub(() => restoreState(list, mine));
            list._mb = version;
            const tracked = this.tracked.get(list);
            if (tracked !== undefined)
                tracked.rebase = false;
            FileSystem_1.FileSystem._objects_to_send.set(list.model_id, list);
        };
    }
    /** what waits to be sent of a model is dropped: its whole state is compared with the one of the hub */
    dropWaiting(model) {
        FileSystem_1.FileSystem._objects_to_send.delete(model.model_id);
        const kind = kindOf(model);
        if (kind === 'items')
            model._merge_ops = model._mb = undefined;
        else if (kind === 'value' && model._added !== undefined)
            model._added = undefined;
    }
    /**
     * The items the hub lost are pushed again and the ones taken out are taken out again, when that is what changed: the
     * list written whole undid what the other programs changed in it since the hub sent it (after a restart they all
     * write again at once). false: other changes (an order, an insertion), the hub does not take the pushes and removes.
     * mine: the items of here when they are what is to be put back, undefined when others changed the list too (an item
     * added goes after theirs, whatever its place was)
     */
    sendDifference(model, items, mine, theirs) {
        if (!FileSystem_1.FileSystem.merge_ops || !this.fs._hub_has('list-ops') || theirs.kind !== 'items')
            return false;
        // (changes that wait already are for another state)
        if (FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || model.constructor._whole_lists_only)
            return false;
        const change = pushesAndRemoves(theirs.items, items, mine);
        if (change === undefined)
            return false;
        model._merge_ops = undefined;
        if (change.removed.length + change.added.length > 0)
            model._take_and_push(change.removed, change.added);
        return true;
    }
    /** see settle : the state to send, undefined to keep the one of the hub */
    settledState(tracked, mine, theirs, theirFingerprint, known, asked) {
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
            merged = { kind: 'attributes', attributes: mergeAttributes(base.attributes, mine.attributes, theirs.attributes, (asked === null || asked === void 0 ? void 0 : asked.kind) === 'attributes' ? asked.attributes : undefined) };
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
            if (!isOnHub(model) || held.sent === true)
                return;
            // (whole: with what was changed before it was held)
            if (kindOf(model) === 'items')
                model._merge_ops = null;
            // (an add() made before it leaves took the place of it)
            else if (typeof model.add === 'function')
                model._added = null;
            (_b = (_a = this.tracked.get(model)) === null || _a === void 0 ? void 0 : _a.own) === null || _b === void 0 ? void 0 : _b.lost();
            FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
            replayed++;
        });
        this.held.clear();
        this.before.clear();
        this.remade = [];
        this.leftOut.clear();
        this.leftDeltas = [];
        this.doubts.forEach((some, model) => {
            const added = some.reduce((total, one) => (this.fates.get(one.batch) === true ? total : total + one.added), 0);
            if (added !== 0 && isOnHub(model))
                safely(() => model.add(added), 'adding again what the hub did not answer');
        });
        this.doubts.clear();
        this.fates.clear();
        // (what the hub has already of what connections left. Not what is on its way, or waits in another connection: refused
        // again, it was taken for a change just made, of this connection, and tried for ever)
        const hubs = [this, ...this.sameHubConnections()];
        const away = new Set();
        for (const attempt of [...hubs.map((hub) => hub.sending || hub.unanswered), ...this.leftHere().map((left) => left.attempt)])
            attempt === null || attempt === void 0 ? void 0 : attempt.taken.forEach((model) => away.add(model));
        apart.forEach((_, model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id) || away.has(model) || hubs.some((hub) => hub.held.has(model)) || apart.delete(model));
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
        this.ackedTick = 0;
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
        if (missing.length > 0 && this.fs._hub_has('rights') && looksLimited(roots, missing, this.pathsAskedIn === this.fs._session_num)) {
            const still = await this.loadThroughHolders(missing);
            if (generation !== this.generation || this.closed)
                return;
            missing.length = 0;
            missing.push(...still);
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
        if (why === 'left' && (this.held.size > 0 || this.toRead.size > 0)) {
            await this.readHeld();
            if (generation !== this.generation || this.closed)
                return;
        }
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
    /**
     * An account with limited rights is given by its id a model it was led to in this session only: a folder by its path,
     * the target of a pointer once the pointer is loaded. The folders the program loaded are loaded again by their path,
     * then the models that were not given are asked again as long as some come. Gives the ones that never do
     */
    async loadThroughHolders(ids) {
        await Promise.all(this.fs._loaded_paths().map((path) => new Promise((resolve) => this.fs.load(path, () => resolve()))));
        let left = ids;
        for (;;) {
            const found = await this.loadBack(left);
            const still = left.filter((_id, i) => !found[i]);
            if (still.length === 0 || still.length === left.length)
                return still;
            left = still;
        }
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
        // a hub that opens a session writes
        this.located = true;
        this.sessionTerm = this.hubs.term;
        if (this.keepsLedger())
            void this.supplyLedger(this.fs._session_num);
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
    async request(method, sessionOrQuery, body, timeout, contentType = 'text/plain', requestNumber, idleAbort = 0, 
    // read aside (HubLedger.readAside): whole models in the answer itself; 'text': the answer in JavaScript
    // 'nodes': aside, the nodes of a graph with their links
    aside = false, attempt) {
        var _a, _b, _c, _d;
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
            const asks = aside !== 'text' && (format === 'binary' || format === 'json');
            const params = [];
            if (inUrl && method === 'post')
                params.push(`connector=${encodeURIComponent(FileSystem_1.FileSystem.CONNECTOR)}`);
            if (inUrl && asks)
                params.push(`answer=${format}`);
            // the data of the loads through the long poll (SpinalHub 4.4.0)
            const loadsInChannel = method === 'post' && !aside && fs._hub_loads_in_channel();
            if (inUrl && loadsInChannel)
                params.push('loads=channel');
            // the number of the request (request-ids), in the URL from another origin (no preflight)
            if (inUrl && requestNumber !== undefined)
                params.push(`request=${requestNumber}`);
            // the last long poll answer received (H01-4): in the URL, a header would need a CORS preflight
            if (method === 'get' && this.nextPollAck !== undefined)
                params.push(`ack=${this.nextPollAck}`);
            // the changes of the lists as such, with their versions (list-delta, SpinalHub 4.6.15 alpha)
            // and the nodes of a graph as models of the hub (SpinalHub 4.7.0 alpha), once the graph entry point is loaded:
            // a list of words
            const lists = aside ? (aside === 'nodes' ? aside : '') : [fs._hub_list_delta() ? 'delta' : '', fs._hub_graph_nodes() ? 'nodes' : ''].filter(Boolean).join(',');
            const listDelta = lists.length > 0;
            if (inUrl && listDelta)
                params.push(`lists=${lists}`);
            const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, params.length ? `${query}${query ? '&' : '?'}${params.join('&')}` : query);
            const askHeaders = asks && !inUrl ? { 'X-Spinal-Answer': format } : {};
            if (listDelta && !inUrl)
                askHeaders['X-Spinal-Lists'] = lists;
            // (a hub that wrote for an earlier term then refuses the request: its changes would be lost)
            if (this.hubs.paired && !inUrl)
                askHeaders['X-Spinal-Term'] = String(this.hubs.term);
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
                ? requestNumber !== undefined && idleAbort === 0 && !aside && FileSystem_1.FileSystem.stuck_request_timeout > 0 && controller
                    ? await this.postWithCopies(post, controller, attempt)
                    : await post(controller === null || controller === void 0 ? void 0 : controller.signal, moved)
                : await fs._axiosInst.get(url, {
                    ...config,
                    headers: { ...poll.headers, ...askHeaders },
                    ...(moved ? { onDownloadProgress: moved } : {}),
                });
            this.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
            if (method === 'post')
                this.steppedBack = false;
            this.seenAt = Date.now();
            this.hubs.learn(response, true);
            // (the same for one that answers a session given by the program)
            if (isOpenSession(fs._session_num))
                this.located = true;
            // (a session the program gave: opened in the term of the first hub that takes it)
            if (this.sessionTerm === 0 && isOpenSession(fs._session_num))
                this.sessionTerm = this.hubs.term;
            (_b = fs._loads_refused) === null || _b === void 0 ? void 0 : _b.call(fs, (0, HubList_1.headerOf)(response, 'x-spinal-refused'));
            // (the changes a hub refuses are to be told here too, once a hub refuses some: step R5 of the rights)
            if (method === 'get') {
                const number = (_c = response.headers) === null || _c === void 0 ? void 0 : _c['x-spinal-poll'];
                this.lastPollNumber = number == null ? undefined : String(number);
            }
            return (0, HubAnswer_1.readAnswer)((_d = response.headers) === null || _d === void 0 ? void 0 : _d['content-type'], response.data);
        }
        catch (error) {
            if (error === null || error === void 0 ? void 0 : error.response) {
                this.hubs.learn(error.response, false);
                this.noteHubOf(error.response);
            }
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
    postWithCopies(post, first, attempt) {
        return new Promise((resolve, reject) => {
            const stuckAfter = FileSystem_1.FileSystem.stuck_request_timeout;
            let done = false;
            let firstMovedAt = Date.now();
            let copy = null;
            // the hub said so of the last copy
            let runs = false;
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
                runs = false;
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
                        runs = true;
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
                if (now - firstMovedAt < stuckAfter)
                    return;
                if ((attempt === null || attempt === void 0 ? void 0 : attempt.writer) === undefined || !isOld(attempt))
                    return sendCopy();
                // no copy of it anymore: it goes again in text (sendQueuedData)
                if (runs)
                    attempt.runsUntil = steadyNow() + ASK_LIMIT;
                finish(() => {
                    first.abort();
                    reject(new Error('no answer'));
                });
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
/** nothing that changes passes: the changes just made are not tried before this date, those refused are (leftTurn) */
HubConnection.freshAt = 0;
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
            // (sorted: the hub gives them in another order than the one they were made in)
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
        const state = fingerprint(base);
        if (base.kind === 'items' && !isOwn(tracked, base, state))
            tracked.foreign = true;
        setBase(tracked, base, state);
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
/** a state this program had, or with a part only of what it changed: nothing of another program in it */
function isOwn(tracked, state, stateFingerprint) {
    return isKnown(tracked, stateFingerprint) || isOwnState(tracked, state);
}
/** state is the last one this program wrote, it had another one before, and nobody else changed it: the hub ran that request */
function lastWritten(tracked, state) {
    const { known, written } = tracked;
    const others = tracked.base.kind === 'value' ? tracked.others : tracked.foreign;
    return written !== undefined && state === written && others !== true && tracked.changed === true && known !== undefined && known[known.length - 1] === written;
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
    // (the states it had not seen yet, rebase: changes of others in them)
    if (before.foreign || (before.rebase && !tracked.rebase && !isOwn(before, tracked.base, tracked.baseFingerprint)))
        tracked.foreign = true;
    if (!tracked.rebase && !before.rebase) {
        tracked.base = before.base;
        tracked.baseFingerprint = before.baseFingerprint;
        tracked.unplaced = before.unplaced;
    }
    tracked.known = [tracked.baseFingerprint];
    for (const state of states)
        addKnown(tracked, state);
    if (before.others)
        tracked.others = true;
    if (before.adds !== undefined) {
        if (tracked.adds !== undefined)
            tracked.adds.follow(before.adds);
        // (nothing written since)
        else if (tracked.written === undefined)
            tracked.adds = before.adds;
    }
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
/** the changes of a list, made on theirs, give mine */
function gives(theirs, ops, mine) {
    const items = theirs.slice();
    for (const op of ops) {
        if (op.op === 'A')
            items.push(op.item);
        else if (op.op === 'S') {
            if (op.index + op.removed > items.length)
                return false;
            items.splice(op.index, op.removed, ...op.items);
        }
        else {
            const at = items.indexOf(op.item);
            if (at < 0)
                return false;
            items.splice(at, 1);
        }
    }
    return items.length === mine.length && items.every((item, i) => item === mine[i]);
}
/** see madeSince */
const COUNTED_IDS = 2 ** 47;
const IDS_A_SECOND = 2 ** 21;
/**
 * the state of the hub (theirs), the models of here in the place of the ones the request without an answer (asked) created
 * there, when it ran; theirs itself when there is none. In a list: one of the same type with the same texts and values, each
 * once, so that the equal item another program pushed too stays. One without any text or value (a pointer alone) is left: it
 * may be of another program
 */
function withOwn(theirs, asked, tracked, mine, madeSince, changes) {
    const { state, created } = asked;
    if (created.size === 0)
        return theirs;
    if (theirs.kind === 'attributes' && state.kind === 'attributes') {
        let attributes;
        for (const name of Object.keys(state.attributes)) {
            const own = state.attributes[name];
            const there = theirs.attributes[name];
            if (!created.has(own) || there === undefined || there === own || madeSince(there) || !(sameValues(there, own, changes) >= 0))
                continue;
            attributes !== null && attributes !== void 0 ? attributes : (attributes = { ...theirs.attributes });
            attributes[name] = own;
        }
        return attributes === undefined ? theirs : { kind: 'attributes', attributes };
    }
    if (theirs.kind !== 'items' || state.kind !== 'items')
        return theirs;
    const here = new Set(theirs.items);
    const lost = state.items.filter((item) => created.has(item) && !here.has(item));
    if (lost.length === 0)
        return theirs;
    // the ones of the hub this program did not have
    const had = new Set(state.items);
    if (mine.kind === 'items')
        mine.items.forEach((item) => had.add(item));
    if ((tracked === null || tracked === void 0 ? void 0 : tracked.base.kind) === 'items')
        tracked.base.items.forEach((item) => had.add(item));
    const items = theirs.items.slice();
    const free = [];
    items.forEach((item, i) => !had.has(item) && !madeSince(item) && free.push(i));
    let found = false;
    for (const own of lost) {
        const at = free.findIndex((i) => sameValues(items[i], own, changes) > 0);
        if (at < 0)
            continue;
        items[free[at]] = own;
        free.splice(at, 1);
        found = true;
    }
    return found ? { kind: 'items', items } : theirs;
}
/**
 * how many texts and values two models of the same type have the same; NaN: they are not the same. The one of here may have
 * changed since (its older values, and the items its lists got): the one there has nothing this one never had
 */
function sameValues(there, here, changes, depth = 0) {
    if (there === undefined || here === undefined || there.constructor !== here.constructor)
        return NaN;
    const kind = kindOf(here);
    if (kind === 'value') {
        const state = fingerprintOf(there);
        const changed = changes(here);
        return state === fingerprintOf(here) || (changed !== undefined && isKnown(changed, state)) ? 1 : NaN;
    }
    // (where a pointer goes: to a model created too, its id is not the same)
    if (kind === 'pointer' || depth > 8)
        return 0;
    let same = 0;
    if (kind === 'items') {
        if (there.length > here.length)
            return NaN;
        for (let i = 0; i < there.length && same === same; i++)
            same += sameValues(there[i], here[i], changes, depth + 1);
        return same;
    }
    for (const name of there._attribute_names)
        same += sameValues(there[name], here[name], changes, depth + 1);
    return same;
}
/** the attributes of the hub (theirs), with the ones this program added, replaced or removed since base */
function mergeAttributes(base, mine, theirs, asked) {
    const result = { ...theirs };
    const names = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(asked || {})]);
    for (const name of names) {
        // changed by the request the hub did not answer, and as it wrote it there: it ran, what is here is newer
        if (asked !== undefined && asked[name] !== base[name] && theirs[name] === asked[name]) {
            if (mine[name] === undefined)
                delete result[name];
            else
                result[name] = mine[name];
            continue;
        }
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
/** changes of a list made at an index (not only pushes and removes) */
function hasPlaces(ops) {
    if (!Array.isArray(ops))
        return false;
    // asked at each change of a list that waits: only the ones made since are read (they are added at the end)
    let read = placesRead.get(ops);
    if (read === undefined)
        placesRead.set(ops, (read = { to: 0, found: false }));
    for (; !read.found && read.to < ops.length; read.to++)
        read.found = ops[read.to].op === 'S';
    return read.found;
}
const placesRead = new WeakMap();
/** the attributes of a model as written, for the hub that may take over (Wrote); undefined: not a model of attributes */
function wroteAttributes(model) {
    if (model._attribute_names.length === 0 || !hasPlainState(model) || kindOf(model) !== 'attributes')
        return undefined;
    const state = snapshot(model);
    return state.kind === 'attributes' ? { model, attributes: state.attributes } : undefined;
}
/** a model the hub made and nothing more */
function emptyState(model) {
    switch (kindOf(model)) {
        case 'items':
            return { kind: 'items', items: [] };
        case 'attributes':
            return { kind: 'attributes', attributes: {} };
        case 'value':
            return { kind: 'value', value: typeof model.get() === 'string' ? '' : typeof model.get() === 'boolean' ? false : 0 };
        default:
            return undefined;
    }
}
/** nothing to write in a new model */
function isEmpty(model) {
    const kind = kindOf(model);
    if (kind === 'items')
        return model.length === 0;
    return kind === 'value' && !model.get();
}
/**
 * A request of which the hub has a part of the new models: the round began while it made them, before what the request
 * changes. The hub writes the values and the list of the ledger at the end of a round: with this request when the list
 * names it (during), else before it came to them.
 */
function brokenOff(sent, parts) {
    return sent.fresh && !parts.during.has(sent) && sent.created.some((model) => !parts.there.has(model._server_id));
}
/**
 * What was added to a value and the hub does not have: by the receipts. Not by the value alone: with another program
 * that adds as much, it is one of here by chance. It tells for
 * - a request there in part without its receipt, made while the round was written (inPart): taken as there, unless the
 *   value is below what it gave;
 * - a hub killed between two blocks (cut), before the values: it can have receipts without the value, what gave more
 *   than it has is not there. With additions below 0 too, only when nobody else adds: the value is the one after one of them.
 * Without that proof, after requests in several blocks (large): the hub can have been killed among the last models, the
 * list of the ledger there and the value not. It is then the very one of here before the additions that are missing.
 * No receipt proves nothing for the request the hub was running when only this program adds (alone): the hub saves a
 * value meanwhile, the receipt is for the next round. The very value it gave: it is there, with the ones before. Not
 * for the requests answered: another program that added as much since the restart was taken for them (fuzz, others).
 */
function lostOf(all, theirs, here, cut, large = false, alone = false) {
    const sum = (some) => some.reduce((total, { added }) => total + added, 0);
    const grows = all.every(({ added }) => added > 0);
    const last = all[all.length - 1];
    const follows = (0, OwnAdds_1.isSum)(here, last.value, last.added) && all.every(({ value, added }, i) => i === 0 || (0, OwnAdds_1.isSum)(value - added, all[i - 1].value, added));
    if (cut && !grows && follows) {
        for (let i = all.length - 1; i >= 0; i--)
            if ((0, OwnAdds_1.isSum)(theirs, all[i].value, all[i].added))
                return sum(all.slice(i + 1));
        if ((0, OwnAdds_1.isSum)(theirs, all[0].value - all[0].added, all[0].added))
            return sum(all);
    }
    if (alone && !cut && follows) {
        for (let i = all.length - 1; i >= 0 && !all[i].made; i--)
            if (all[i].running && (0, OwnAdds_1.isSum)(theirs, all[i].value, all[i].added))
                return sum(all.slice(i + 1));
    }
    const before = large && grows ? all.findIndex(({ added, value }) => (0, OwnAdds_1.isSum)(theirs, value - added, added)) : -1;
    return sum(all.filter(({ made, inPart, value, added }, i) => {
        const there = (0, OwnAdds_1.isSum)(theirs, value, added);
        if (made)
            return grows && !there && theirs < value && (cut || (before >= 0 && i >= before));
        return !(inPart && !cut && (there || (grows && theirs >= value)));
    }));
}
/** a model the hub does not have: created again by what holds it. Gives the id it had, 0 a temporary one; undefined: no id */
function uncreate(model) {
    const id = model._server_id;
    if (id == null)
        return undefined;
    if (id & 3)
        forget(model);
    else if (FileSystem_1.FileSystem._models.get(id) === model) {
        FileSystem_1.FileSystem._models.delete(id);
        model._server_id = undefined;
    }
    else
        return undefined;
    if (kindOf(model) === 'items') {
        model._merge_ops = null;
        model._lv = model._mb = undefined;
    }
    // (written whole with its creation, not before)
    FileSystem_1.FileSystem._objects_to_send.delete(model.model_id);
    return id & 3 ? 0 : id;
}
/** a model written for the hub, that did not answer with its id yet */
function isBeingCreated(model) {
    const sid = model._server_id;
    return typeof sid === 'number' && (sid & 3) !== 0 && FileSystem_1.FileSystem._tmp_objects[sid] === model;
}
/** own, made by a request, is the model id of the hub, with what it holds: the ids of these */
function sameIds(own, id, read, registered, ids, depth = 0) {
    if (own === undefined || !(id > 0) || ids.has(own) || !registered.has(own) || FileSystem_1.FileSystem._models.get(id) !== undefined || depth > 8)
        return;
    const kind = kindOf(own);
    const items = kind === 'items' ? read.lists.get(id) || [] : [];
    // (a list changed since: made again)
    if (kind === 'items' && (items.length !== own.length || FileSystem_1.FileSystem._objects_to_send.has(own.model_id)))
        return;
    ids.set(own, id);
    items.forEach((item, i) => sameIds(own[i], item, read, registered, ids, depth + 1));
    const attributes = kind === 'attributes' ? read.attributes.get(id) || {} : {};
    for (const name of Object.keys(attributes))
        sameIds(own[name], attributes[name], read, registered, ids, depth + 1);
}
/** the place of each */
function placesOf(models) {
    return new Map(models.map((model, i) => [model, i]));
}
/** own and what it holds of made */
function familyIn(own, made, family = new Set()) {
    if (made.has(own) && !family.has(own)) {
        family.add(own);
        for (const child of childrenOf(own))
            familyIn(child, made, family);
    }
    return Array.from(family);
}
/**
 * Of the nodes the hub has with the static ids of these new ones (all), the one the request made. Another program may have a
 * node with the same static id: taken, its texts were written over by the ones of here, and its links were the ones of both.
 * The request's own is in the relation it was put in, with the same info under the id it was given (or changed here since).
 * One it put nowhere, or of two there: the one with the same info, none when several have it
 */
async function madeNodes(created, all, attempt, before, ask, nodes) {
    var _a;
    const out = new Map();
    const at = placesOf(attempt.registered);
    let text = '';
    const infos = new Map();
    const changed = new Set();
    created.forEach(({ node, info }, n) => {
        if (info === undefined || !at.has(info))
            return;
        const family = familyIn(info, at);
        if (family.some((model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id)))
            changed.add(node);
        const temporary = family.map((model) => model._server_id);
        for (const id of all[n].slice(-20)) {
            family.forEach((model) => (model._server_id = id + 4 * (at.get(model) - at.get(node))));
            try {
                const walk = new ResyncHash_1.BranchWalk(Infinity);
                text += `H ${NEVER_RAN} ${info._server_id} check,${info._server_id}:${(0, ResyncHash_1.hashHex)(walk.hashOf(walk.walk(info)))} `;
                infos.set(id, info._server_id);
            }
            finally {
                family.forEach((model, i) => (model._server_id = temporary[i]));
            }
        }
    });
    const same = text === '' ? undefined : (_a = (await ask(text))) === null || _a === void 0 ? void 0 : _a.same;
    const equal = (some) => {
        const these = some.filter((id) => same === null || same === void 0 ? void 0 : same.has(infos.get(id)));
        return these.length === 1 ? these[0] : 0;
    };
    const byNode = new Map(created.map(({ node }, n) => [node, all[n]]));
    let links = FileSystem_1.FileSystem._graph.links(attempt.nodeOps).filter(({ child }) => byNode.has(child));
    const linked = new Set(links.map(({ child }) => child));
    created.forEach(({ node }, n) => linked.has(node) || out.set(node, equal(all[n])));
    // (a node in a new one: once that one is known)
    for (;;) {
        const ready = [];
        const later = [];
        for (const link of links)
            (typeof link.home === 'number' || out.get(link.home) > 0 || before.get(link.home) > 0 ? ready : later).push(link);
        if (ready.length === 0)
            break;
        links = later;
        for (let i = 0; i < ready.length; i += READ_NODES) {
            const part = ready.slice(i, i + READ_NODES).map(({ child, home, name }) => ({ child, home: typeof home === 'number' ? home : out.get(home) || before.get(home), name }));
            // (the nodes that were read tell their parents, the session that made them is told the children only)
            const key = (home, name) => `${home} ${(0, HubCommands_1.encodeName)(name)}`;
            const asked = nodes !== undefined ? [] : Array.from(new Set(part.map(({ home, name }) => key(home, name))));
            const read = asked.length === 0 ? undefined : await ask(asked.map((one, n) => `M ${n + 1} ${one},0,100000,0 `).join(''));
            const children = new Map();
            read === null || read === void 0 ? void 0 : read.nodes.forEach(({ relations }) => relations.forEach((relation) => children.set(asked[Number(relation.name) - 1], new Set(relation.children))));
            for (const { child, home, name } of part) {
                if (out.get(child) > 0)
                    continue;
                const there = byNode.get(child).filter((id) => { var _a, _b; return nodes !== undefined ? (_a = nodes.get(id)) === null || _a === void 0 ? void 0 : _a.parents.some((link) => link.id === home && link.relation === name) : (_b = children.get(key(home, name))) === null || _b === void 0 ? void 0 : _b.has(id); });
                if (there.length > 0)
                    out.set(child, there.length === 1 && changed.has(child) ? there[0] : equal(there));
            }
        }
    }
    return out;
}
/** the models a model with items or attributes holds */
function childrenOf(model) {
    const kind = kindOf(model);
    return kind === 'items' ? Array.from({ length: model.length }, (_none, i) => model[i]) : kind === 'attributes' ? model._attribute_names.map((name) => model[name]) : [];
}
/**
 * The same as sameIds, in the session that made the nodes, which is not sent what they hold. The hub gives the ids in the
 * order of the request, 4 apart when nobody else made a model meanwhile: what is between two models whose ids are
 * sure is sure. Sure: the nodes, by their static id, and the models the hub has with the same hash under the id expected
 */
async function idsInOrder(nodes, found, registered, ids, ask) {
    var _a;
    const sure = new Map();
    const places = placesOf(registered);
    const given = new Map(nodes.map((node, n) => [node, found[n]]));
    const wanted = new Set();
    const take = (model, depth = 0) => {
        if (model === undefined || wanted.has(model) || !places.has(model) || depth > 8)
            return;
        wanted.add(model);
        for (const child of childrenOf(model))
            take(child, depth + 1);
    };
    nodes.forEach((node, n) => {
        if (found[n] > 0)
            sure.set(places.get(node), found[n]);
    });
    for (const { node, info, element } of FileSystem_1.FileSystem._graph.created(nodes)) {
        if (!(given.get(node) > 0))
            continue;
        wanted.add(node);
        take(info);
        take(element);
    }
    const starts = Array.from(sure.keys()).sort((a, b) => a - b);
    let from = starts[0];
    const expected = registered.map((_none, i) => {
        if (sure.has(i))
            from = i;
        return sure.get(from) + 4 * (i - from);
    });
    const temporary = registered.map((model) => model._server_id);
    let text = '';
    registered.forEach((model, i) => (model._server_id = expected[i]));
    try {
        const walk = new ResyncHash_1.BranchWalk(Infinity);
        for (const model of Array.from(wanted)) {
            if (given.has(model))
                continue;
            text += `H ${NEVER_RAN} ${model._server_id} check,${model._server_id}:${(0, ResyncHash_1.hashHex)(walk.hashOf(walk.walk(model)))} `;
        }
    }
    finally {
        registered.forEach((model, i) => (model._server_id = temporary[i]));
    }
    const same = text === '' ? undefined : (_a = (await ask(text))) === null || _a === void 0 ? void 0 : _a.same;
    registered.forEach((model, i) => (same === null || same === void 0 ? void 0 : same.has(expected[i])) && !sure.has(i) && sure.set(i, expected[i]));
    const points = Array.from(sure.keys()).sort((a, b) => a - b);
    points.forEach((at, n) => {
        const next = points[n + 1];
        const last = next !== undefined && sure.get(next) - sure.get(at) === 4 * (next - at) ? next : at + 1;
        for (let i = at; i < last; i++)
            if (wanted.has(registered[i]))
                ids.set(registered[i], sure.get(at) + 4 * (i - at));
    });
}
/** the text of a request without what the hub ran of its nodes, the temporary ids it has put in the others */
function textAfter(text, ran) {
    if (ran === undefined)
        return text;
    const { real, made, all } = ran;
    const now = (id) => { var _a; return String((_a = real.get(Number(id))) !== null && _a !== void 0 ? _a : id); };
    let n = 0;
    let out = '';
    for (const command of (0, HubLedger_1.commandsOf)(text)) {
        const [letter, id, what] = command;
        if (letter === 'K') {
            if (made.indexOf(all[n++]) >= 0)
                continue;
            const words = what.split(',');
            const from = 'axrmCD'.indexOf(words[0]) >= 0 ? 2 : 1;
            out += `K ${now(id)} ${words.map((word, i) => (i < from ? word : now(word))).join(',')} `;
            continue;
        }
        const model = letter === 'C' ? FileSystem_1.FileSystem._models.get(Number(now(id))) || FileSystem_1.FileSystem._tmp_objects[Number(id)] : undefined;
        const kind = model === undefined ? 'value' : kindOf(model);
        let value = what;
        if (kind === 'items' || kind === 'pointer')
            value = what.split(',').map(now).join(',');
        else if (kind === 'attributes')
            value = what.split(',').map((part) => part.slice(0, part.lastIndexOf(':') + 1) + now(part.slice(part.lastIndexOf(':') + 1))).join(',');
        // (made with what it holds, but for what was made again)
        if ('CNT'.indexOf(letter) >= 0 && real.has(Number(id)) && !(kind !== 'value' && value.split(',').some((part) => Number(part.slice(part.lastIndexOf(':') + 1)) % 4 > 0)))
            continue;
        out += letter === 'C' ? `C ${now(id)} ${value} ` : `${command.join(' ')} `;
    }
    return out;
}
/** a model the hub gave an id */
function isOnHub(model) {
    const sid = model._server_id;
    return typeof sid === 'number' && FileSystem_1.FileSystem._models.get(sid) === model;
}
/** what an answer kept aside names, a stand-in then: the model, when the answer that gave its id came since */
function standsFor(named) {
    var _a;
    if (Array.isArray(named))
        return named.map(standsFor);
    if (named === null || typeof named !== 'object')
        return named;
    if (named._hub_stand_in === true)
        return (_a = FileSystem_1.FileSystem._models.get(named._server_id)) !== null && _a !== void 0 ? _a : named;
    if (Object.getPrototypeOf(named) !== Object.prototype)
        return named;
    return Object.fromEntries(Object.entries(named).map(([name, value]) => [name, standsFor(value)]));
}
/**
 * The pushes and removes of a list that the hub did not run go before the ones that wait. In the program too: its list may
 * have been loaded back without them meanwhile
 */
function sendOpsAgain(list, lost) {
    const waiting = list._merge_ops || [];
    const here = new Set(Array.from(list));
    const last = new Map(lost.concat(waiting).map(({ op, item }) => [item, op]));
    if (!hasPlaces(lost) && lost.some(({ item }) => here.has(item) !== (last.get(item) === 'A'))) {
        const after = new Set(waiting.filter(({ op }) => op === 'A').map(({ item }) => item));
        const items = Array.from(list).filter((item) => last.get(item) !== 'X' && !after.has(item));
        for (const [item, op] of last)
            if (op === 'A' && !items.includes(item))
                items.push(item);
        FileSystem_1.FileSystem._apply_from_hub(() => asPutBack(() => restoreState(list, { kind: 'items', items })));
    }
    list._merge_ops = lost.concat(waiting);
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
/** the request did not come to a hub that runs it: no connection, a hub that does not write, or does not know its session */
function neverCame(error) {
    return (0, HubList_1.notWriter)(error) === 'before' || classify(error) === 'rejected' || ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'].includes(error === null || error === void 0 ? void 0 : error.code);
}
/** the hub still runs the first copy of a numbered batch sent again (503 request_running) */
function isRequestRunning(error) {
    var _a, _b;
    const headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    const value = headers && (typeof headers.get === 'function' ? headers.get('x-spinal-error') : headers['x-spinal-error']);
    return ((_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.status) === 503 && value === 'request_running';
}
/** the hub ran a later request of the session, and will not run this one (500 request_late, hubs after 4.2.30, 4.5.15) */
function isRequestLate(error) {
    var _a, _b;
    const headers = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.headers;
    const value = headers && (typeof headers.get === 'function' ? headers.get('x-spinal-error') : headers['x-spinal-error']);
    return ((_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.status) === 500 && value === 'request_late';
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
    C: 2, N: 2, L: 2, U: 2, R: 2, T: 2, l: 2, r: 2, h: 4, s: 1, S: 1, E: 0, K: 2, M: 3, J: 3,
};
/** the number of the callback a command that only reads waits with (HubLedger.commandsOf); undefined: another command */
function callbackOf(command) {
    switch (command[0]) {
        case 'L':
        case 'l':
        case 'Q':
        case 'G':
        case 'F':
        case 'M':
        case 'J':
            return Number(command[1]);
        case 'r':
            return Number(command[2]);
        default:
            return undefined;
    }
}
/**
 * The account of the session looks like one with limited rights: a model refused by its id is answered as one that is no
 * more, but a folder is given by its id to an account that reads everything only. led: a path was loaded in this
 * session, which opens its folders to a limited account too: one folder missing is enough then
 */
function looksLimited(ids, missing, led) {
    const gone = new Set(missing);
    const folders = ids.filter((id) => { var _a; return ((_a = FileSystem_1.FileSystem._models.get(id)) === null || _a === void 0 ? void 0 : _a.constructor._constructorName) === 'Directory'; });
    return led ? folders.length === 0 || folders.some((id) => gone.has(id)) : folders.every((id) => gone.has(id));
}
function isAwaited(cb) {
    return typeof FileSystem_1.FileSystem._callbacks[cb] === 'function' || FileSystem_1.FileSystem._series_callbacks.has(cb) || FileSystem_1.FileSystem._find_callbacks.has(cb);
}
/** the loads of a batch the hub refused fail */
function failLoads(batch, error = true) {
    for (const nb of loadCallbacks(batch)) {
        const callback = FileSystem_1.FileSystem._callbacks[nb];
        if (typeof callback !== 'function')
            continue;
        delete FileSystem_1.FileSystem._callbacks[nb];
        safely(() => callback(undefined, error), 'a load callback');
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
        // (M, J: the children of a node of a graph, the nodes of static ids)
        if (word === 'L' || word === 'l' || word === 'M' || word === 'J')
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
/** a changed model leaves as it is, whatever waits of its changes */
function writeWhole(model) {
    if (kindOf(model) === 'items')
        model._merge_ops = null;
    // (an add() made before it leaves would take the place of it)
    else if (typeof model.add === 'function')
        model._added = null;
    FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
}
function madeBy(attempt) {
    return { batch: attempt.number, made: attempt.registered.slice(), changed: new Set(attempt.registered.filter((model) => FileSystem_1.FileSystem._objects_to_send.has(model.model_id))) };
}
/** the items or the attributes of a state */
function childrenIn(state) {
    return state.kind === 'items' ? state.items.slice() : state.kind === 'attributes' ? Object.keys(state.attributes).map((name) => state.attributes[name]) : [];
}
/** own and what it holds of made */
function familyOf(own, made, family = []) {
    if (own === undefined || own === null || family.indexOf(own) >= 0 || made.indexOf(own) < 0)
        return family;
    family.push(own);
    for (const child of childrenIn(snapshot(own)))
        familyOf(child, made, family);
    return family;
}
function withInstead(state, one, other) {
    if (state.kind === 'items')
        return { kind: 'items', items: state.items.map((item) => (item === one ? other : item)) };
    if (state.kind !== 'attributes')
        return state;
    const attributes = { ...state.attributes };
    for (const name of Object.keys(attributes))
        if (attributes[name] === one)
            attributes[name] = other;
    return { kind: 'attributes', attributes };
}
/** theirs has an item or an attribute this program did not put there, or lacks one of base it has still */
function othersChanged(theirs, mine, base) {
    if (base === undefined || base.kind !== theirs.kind || mine.kind !== theirs.kind)
        return true;
    const there = new Set(childrenIn(theirs));
    const here = new Set(childrenIn(mine));
    const before = new Set(childrenIn(base));
    return Array.from(there).some((item) => !here.has(item) && !before.has(item)) || Array.from(before).some((item) => here.has(item) && !there.has(item));
}
/** the loads (H) whose model the hub has the same */
function sameLoads(answer) {
    const out = [];
    const target = {
        create: () => undefined,
        model: () => undefined,
        callback: () => undefined,
        tmpId: () => undefined,
        session: () => undefined,
        poll: () => undefined,
        same: (cb, ids) => void (ids.length > 0 && out.push(cb)),
    };
    if (answer === null || typeof answer === 'string')
        return out;
    if (answer.format === 'binary')
        (0, HubAnswer_1.applyBinary)(answer.data, target);
    else
        (0, HubAnswer_1.applyJson)(answer.data, target);
    return out;
}
/** ms, without keeping a Node process alive */
function pause(ms) {
    return new Promise((resolve) => { var _a, _b; return (_b = (_a = setTimeout(resolve, ms)).unref) === null || _b === void 0 ? void 0 : _b.call(_a); });
}
/** the whole answer to the load of no model of HubConnection.ask, in each format */
function isNeverRan(answer) {
    if (answer === null)
        return false;
    if (typeof answer === 'string')
        return new RegExp(`_c\\.push\\(\\[${NEVER_RAN},0,true\\]\\);\\s*$`).test(answer);
    if (answer.format === 'json')
        return JSON.stringify(answer.data.c) === `[[${NEVER_RAN},0,1]]`;
    // (version, the operation c, the number in 7 bits at a time, the model 0, the error)
    return [1, 11, 0xff, 0xff, 0xff, 0xff, 7, 0, 1].every((byte, i, all) => answer.data.length === all.length && answer.data[i] === byte);
}
function safely(fn, what) {
    try {
        fn();
        return true;
    }
    catch (error) {
        console.error(`[hub] error in ${what}`, error);
        return false;
    }
}
function seconds(ms) {
    return `${(ms / 1000).toFixed(1)}s`;
}
//# sourceMappingURL=HubConnection.js.map