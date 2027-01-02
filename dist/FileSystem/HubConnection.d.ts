import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { Model } from '../Models/Model';
import type { ListChange } from '../Models/Lst';
import type { IFsData } from '../interfaces/IFsData';
import { FileSystem } from './FileSystem';
import { type HubAnswer } from './HubAnswer';
import { ChangeOrder } from './ChangeOrder';
import { type Sent, type Wrote } from './HubLedger';
/** what a request added to a value: the value it gave here, whether the hub has its receipt, or some of its models only */
export interface Addition {
    added: number;
    value: number;
    made: boolean;
    inPart: boolean;
    /** the hub did not answer: it may have been killed while it ran that request */
    running?: boolean;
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
export declare class HubConnection {
    private readonly fs;
    private readonly userid?;
    private readonly password?;
    private readonly madeAt;
    private state;
    private since;
    private disconnections;
    private sessionsOpened;
    private lastError;
    private lastResync;
    private hubUrl;
    /** the hubs this connection may use (one, or the ones of a pair) */
    private readonly hubs;
    /** the hubs of the list are being asked which one writes: nothing else leaves meanwhile. Gives whether it moved */
    private searching;
    /** the hub that writes was looked for once (a program given several addresses: before its first request) */
    private located;
    private lookAxios;
    /** ends the questions on their way when the connection closes */
    private readonly looking;
    /** the program was told that it has two accounts on a hub that enforces rights (warnAccounts) */
    private rightsSaid;
    /** the last session a load by its path was asked in (looksLimited) */
    private pathsAskedIn;
    /** times the connection went on with another hub of the pair */
    private switches;
    private lastSwitch;
    /** the hub is asked now and then whether it still writes (watchHub), and when it last answered anything */
    private watchTimer;
    private seenAt;
    private missedLooks;
    /** what was sent to a hub that has a pair, for the one that may take over */
    private readonly ledger;
    /** the models written in part in this session: what they hold is made, they are not written (holdersWait) */
    private readonly partly;
    private partlyIn;
    private supplying;
    /** the models changed by the request that opened the session: it has no record there */
    private unrecorded;
    /** the last session, to have one of the same account on the hub that took over; the term it was opened in */
    private oldSession;
    private sessionTerm;
    private retryDelay;
    /** when the last new session was opened, and how many in a row were refused at once */
    private reopenedAt;
    private refusedAtOnce;
    /** sessions left in a row because the hub said request_late of a request still waited for (onLate) */
    private lateSessions;
    /** the models whose changes were dropped for it: dropped at once when it is said of them again, the others have tries of their own */
    private lateDropped;
    private lateAt;
    /** the requests with changes the hub took through this connection */
    private changesTaken;
    /** those a proxy refused in a row (403), none taken meanwhile; fresh: the ones that carried changes just made */
    private refusedInRow;
    /** nothing that changes passes: the changes just made are not tried before this date, those refused are (leftTurn) */
    private static freshAt;
    /** the wait after the last refusal of the credentials (0: none since the last session opened) */
    private loginDelay;
    private retryAt;
    private retryTimer;
    private failingSince;
    private lostAt;
    private lastFailureLog;
    private unanswered;
    /** the request with changes on its way */
    private sending;
    private sendTimeout;
    private sessionWaiters;
    private generation;
    private reopening;
    private openingIdled;
    private resyncing;
    private closed;
    private readonly inFlight;
    private answeredAt;
    private droppedSessionAnsweredAt;
    private readonly recentChanges;
    private forgotAt;
    private forgotBefore;
    private readonly localChanges;
    private tick;
    private check;
    /** the order of the changes of the hub (4.4.0): pushes older than a local change not answered yet are kept aside */
    readonly order: ChangeOrder;
    /** while resyncing: the changes up to this tick were taken by the hub (a request that left after them answered) */
    private ackedTick;
    /**
     * while resyncing: the tick the long poll on its way protects from, until its answer is applied (undefined: none).
     * The changes after it stay in localChanges even once answered: the hub may have written that answer before it took
     * them (the state of a load, the state the restarted hub had)
     */
    private pollFrom;
    /** the long poll on its way, with the tick it protects from (see pollChannel), null when none is */
    private pollOut;
    /**
     * the models in memory are loaded back through this connection once it can (see handOver): another connection to
     * the same hub, which followed some of them, closed
     */
    private loadBackWanted;
    /** the models whose changes were given up: they take the state of the hub back (readHeld) */
    private readonly toRead;
    /**
     * this connection may have made the hub follow models for its session: it sent a command other than the opening of
     * a session (U, S) through FileSystem.send, changed or created models, or loaded models back. Only such a connection
     * hands the models in memory over when it closes (handOver)
     */
    private followsModels;
    private commandsRefused;
    private readonly tracked;
    private readonly held;
    /** the models held at the last new session (settled since, or not yet): see leaveOutLists */
    private compared;
    /** the held models wait for what the pushes tell of them: see heldTold */
    private waitsTold;
    /** counts the comparisons (readHeld) */
    private turn;
    /** the state of the ones an answer changes, before it, while it is applied */
    private readonly before;
    /** what requests that may have run made, in their order, to be found in what the hub sends: see recognize */
    private remade;
    /**
     * what requests without an answer wrote in the lists and the models left out of them (leaveOutLists), until the state
     * of the hub is there (settle): several requests when the session was lost again before
     */
    private readonly leftOut;
    /** the hub did not restart since the requests compared now were sent: it knew their session when it said request_late */
    private sameRun;
    /** the lists they changed on their version, and the models they created */
    private leftDeltas;
    /** see applyHere */
    private restoring;
    /** the largest id this program knew when its session was dropped: see madeSince */
    private lastKnownId;
    /** the last id the hub gave to a model of this program in this session, 0: none yet */
    private lastCreatedId;
    /**
     * the requests carrying changes that left, whichever connection of the program sent them: what tells the changes of a
     * list the hub has from the ones it lost
     */
    private static batches;
    private settled;
    /** what was added in a request without an answer, when nothing told yet whether the hub ran it (settleAdds) */
    private readonly doubts;
    /** the requests without an answer known to have run (true) or not (HubConnection.batches) */
    private readonly fates;
    private pendingLoads;
    /**
     * the loads and the reads of the program a hub answered, whose data did not come: it comes by the long poll of the
     * session (load_channel), and not at all when that session is lost. Asked again in the next one (askAgain)
     */
    private readonly asked;
    private deferring;
    /** open, its requests fail and another connection sends in its place (waitsForOther), until the hub answers one */
    private steppedBack;
    /** the empty request that learns what the hub is, for a connection given its session (see learnHub), is on its way */
    private learning;
    /** the hub answered a request of this connection (it then said what it is, as far as it says it) */
    private hubSeen;
    private deferred;
    private probing;
    private probeTimer;
    private changesInFlight;
    private hubNumbersPolls;
    private pollAck;
    private nextPollAck;
    private lastPollNumber;
    private requestSession;
    private requestNumber;
    private readonly staleLists;
    private staleTimer;
    /** whole lists asked again since the start (a change of the hub that could not be applied) */
    listsAskedAgain: number;
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    constructor(fs: FileSystem, userid?: string | number, password?: string);
    getStatus(): IConnectionStatus;
    /** both talk to the same hub, or to hubs of the same pair */
    sameHub(other: HubConnection): boolean;
    /** the account of the connection, undefined when it was given a session */
    account(): string | undefined;
    /** another open connection to this hub, of another account */
    private otherAccount;
    /**
     * The models in memory are one table for the program: a second connection to a hub that enforces rights, with another
     * account, would be given what the first one loaded, and the other way round. The one made last is closed, whichever
     * the hub answered first, before anything it loads is in memory (FileSystem.several_accounts). What it asked fails
     * as refused. True: this one was closed
     */
    private refuseAccount;
    private closeRefused;
    /** the hub enforces rights since a restart or a change of its mode, two accounts share the models in memory: said once */
    private warnAccounts;
    /** what is sent is kept with a proof of what the hub did (HubLedger): the hub is one of a pair */
    keepsLedger(): boolean;
    /** the hub answers a creation of the ledger, no model of the program */
    receiptMade(tmp: number, id: number): boolean;
    /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
    writesCommands(): boolean;
    /**
     * the changes of the lists made here can be written as such (D): the hub follows the versions of the lists
     * (FileSystem._hub_list_delta) and takes binary or JSON commands
     */
    writesListChanges(): boolean;
    /**
     * A change of the list id sent by the hub could not be applied (the list is not at the version the change was made
     * on): the hub is asked for the whole list (Z), which comes through the long poll; asked again when it does not.
     * true: asked now; false: it is asked already (and has not come), or cannot be
     */
    listStale(id: number): boolean;
    /** the hub sent the list id whole */
    listWhole(id: number): void;
    private watchStaleLists;
    /**
     * The text of a batch written in binary or JSON, to send it in text. The changes of lists made on a version (D) are
     * not in it: sent again another way, in another session, they could be made twice or on another list. These lists
     * are written again, whole, as they are by then
     */
    private textOf;
    private writeListsAgain;
    /**
     * makes the list of the ledger, once per session (HubLedger). false: the hub did not answer, the request that needs
     * it waits too; a hub that answers and makes none: the request goes without
     */
    private supplyLedger;
    /** a model of a request, or of one before in this session, was too large for it: what it holds is made, not linked */
    private holdersWait;
    private makeList;
    /**
     * After the answer to a batch: a list it wrote whose version the answer did not give (a list of another type on the
     * hub, a list the hub has no more) is at none; its changes at an index the hub did not confirm go again, whole
     */
    private listsAnswered;
    /** after the answer to a batch: its commands K (the nodes of a graph) are answered, with or without a node_ack */
    private nodesAnswered;
    /** the commands K of a batch that is dropped: told to the graph entry point, once its new models forgot their id */
    private nodesDropped;
    /** true while the hub does not answer : see defer */
    isDeferring(): boolean;
    /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
    hasUnsavedChanges(): boolean;
    /** the models loaded back after a new session are answered with their state on the hub */
    isResyncing(): boolean;
    /**
     * the changed models can be written for the next request : it can leave now and nothing waits for an
     * answer before them (FileSystem._send_data_to_hub_func)
     */
    acceptsChanges(): boolean;
    /**
     * A program that loaded the graph entry point asks nothing and writes nothing before it knows what its hub is
     * (PowerBy: its version, whether it keeps the nodes of a graph): a load would be answered with models where nodes
     * are expected, a new node would be written in the wrong layout. The request that opens a session tells it. A
     * connection given an existing session id (spinalCore.connectWithSessionId: the pages opened after a sign-in)
     * opens none: true until the hub answered a request of it.
     */
    private hubUnknown;
    /**
     * Learns what the hub is with an empty request, sent alone, for a connection given its session (see hubUnknown):
     * what waits leaves right after its answer. One request more at the start of such a connection, and only for a
     * program that loaded the graph entry point.
     */
    learnHub(): void;
    /**
     * Keeps a command issued while the hub does not answer. It is sent after the
     * last state of the models changed meanwhile, so that a load answered by the
     * hub has the local changes made before it.
     */
    defer(data: string): void;
    /** close() was called */
    isClosed(): boolean;
    /** resolves once a session is open (never for a closed connection) : the uploads and downloads of files wait for it */
    whenSessionOpen(): Promise<void>;
    /**
     * the hub refused a request of another kind (a file sent or read) with this session : it lost it, typically after a
     * restart. A new session is opened, as for the long poll.
     */
    rejectedByHub(session: unknown, error: any): void;
    /** the version of the hub, from the PowerBy header of an answer ("SpinalHub v4.3.0") */
    noteHubVersion(powerBy: unknown): void;
    /** the same from an answer that refuses; not a 503 (or another failure): a hub that follows does not name everything */
    private noteHubOf;
    /** the answer to a load if different (H): the branches the hub has the same */
    resyncSame(cb: number, ids: number[]): void;
    /** the answer to a load if different (H): the chunks [list, start, count] the hub has the same (SpinalHub 4.5.0) */
    resyncSameChunks(cb: number, chunks: number[][]): void;
    /** a value pushed by the hub (another client changed it) */
    notePushed(id: number): void;
    /** no request leaves anymore and the long poll never resolves */
    close(): void;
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
    private leave;
    /**
     * A hub known not to number the requests (4.0.13): nobody can ask it what became of one. Each connection writes
     * the changes there, as whole states, the same twice; one that closes has nothing to give to the others
     */
    unnumbered(): boolean;
    /** the hub answers it: it can go on after another one */
    healthy(): boolean;
    /** the connection that goes on after this one: one the hub answers; waiting: else one that waits for the hub */
    private successor;
    /** closed, and another connection to the hub loads the models back: what this one received before is older */
    passedOn(): boolean;
    /** what this connection knew goes to another one, which follows the models in memory from now on */
    private passOn;
    /** the requests connections to this hub left, that nobody knows the end of */
    private leftHere;
    /** the hub is asked about a request a connection to it left: the others wait (ask ends in ASK_LIMIT or RUNNING_LIMIT, or with that request) */
    waitsForClosed(): boolean;
    /** a session is open: what connections to this hub left goes on. true: the hub is asked, the models are loaded back after */
    private takeLeft;
    /**
     * What became of a request this connection sent: its number again with a load of no model. The hub gives the answer of
     * the first run (its changes are there, once); or the one of this load: it never ran, and the number is used, so it
     * will not when it arrives late. Nothing of the program is in the question: no proxy has a reason to refuse it
     */
    private ask;
    /** who goes on with a request: this connection when it is still there (it sent what another one left) */
    private nextFor;
    /** nobody goes on for now: nobody waits (waitsForClosed asks again) */
    private waitLeft;
    /** the hub answered a request that was left, or the question about it (or that request, which came after the question) */
    private toldOf;
    /** the hub does not have a request that was left (lost), or it cannot be told (unknown) */
    private decided;
    /** a request without an answer changes nodes of a graph: made a second time, the hub refuses to link them, and the program went on with new nodes nobody else sees */
    private hasNodes;
    /**
     * What the hub has of the new nodes of these requests, by their static id (Unanswered.ran): asked in a session of its own,
     * the one that is open is not sent what it made. Without credentials, in this one (idsInOrder)
     */
    private readNodes;
    /** the request without an answer that goes again made nodes the hub has: without them */
    private ranBefore;
    /** the new nodes the hub has are the ones of here from now on, the commands it ran are made: only the rest is left in the request */
    private takeRan;
    /**
     * What a request that was left changed goes on through another connection. The hub may have run it (unknown): the state it
     * has tells it, for all but a model the request made (made again: the hub keeps the first one, that nothing holds, unless
     * it did put it in what holds it). restarted: that connection compares all it did lately with the hub (reopenSession);
     * recorded: its ledger tells what became of the request
     */
    private giveBack;
    /** what connections left is compared with the state of the hub (a connection loading its models back does it at the end) */
    private compareAgain;
    /** the pushes that tell the state of the held models, when it cannot be read */
    private waitTold;
    /** a request without an answer had run: the hub took its changes (request_late is counted from there again) */
    private hasRun;
    /** called before an answer or a push of the hub changes a model */
    beforeTold(model: Model): void;
    /**
     * called once it is applied: the state of the hub of the held models that wait for it is kept for later (readHeld). The
     * lists and the models with attributes stay as they are here meanwhile, with what is changed in them
     */
    heldTold(): void;
    /**
     * The hub does not send a session what it made: a model a request of here made, its answer lost, comes as an id only in
     * the list that holds it (a stand-in). Told from one of another program by its hash, in the order they were made. One
     * changed here since has another hash: taken by its place, when there are as many
     */
    private recognize;
    /**
     * The state the hub has of the models that wait for it. A session is given the state of a model once: this one follows
     * them already, they are read in a session of their own, that asks nothing else (the hub forgets it). It cannot be read
     * (no password, or not the right one anymore, READ_TRIES failed): the value another program set since came by the long
     * poll and is kept aside; without one, what a closed connection left is given up: written, it could go over a newer one
     */
    /** true: done. false: another request was left meanwhile, the comparison started for it does this one too */
    private readHeld;
    private readOrWait;
    /**
     * The request a proxy refused (403) changes the links of nodes: they leave in requests of their own, half of them at a
     * time (the result), down to the one that is refused. That one is tried every KEPT_WAIT, and given up as the other
     * changes: its promise rejects, its nodes are asked to the hub. What touches the same nodes waits after it
     */
    private nodesRefused;
    /** the changes of nodes a proxy refused wait for their turn (leftTurn) */
    private nodesWait;
    /** the changes of a request that was left, to be compared with the state of the hub, or written again */
    private takeChanges;
    /** what another connection left, or a 403 refuses for good, cannot be sent: said once, the program takes the state of the hub back */
    private giveUpLeft;
    /**
     * The models of the next request: only those connections left (has), when it is their turn, so many at most; or all the others
     */
    static leftTurn(): {
        now: boolean;
        most: number;
        tries: number;
        has: (model: Model) => boolean;
    } | undefined;
    /** a change left alone and was refused (403): counted when another one was taken since the time before, see Refusals */
    private refusedAlone;
    /** the proxy refuses every change, as far as is known */
    private allRefused;
    /** a request with changes was refused by a 403, the hub knows the session: when none passes, they are tried slowly, one for all */
    private changeRefused;
    /** the hub took a request with changes */
    private changeTaken;
    /** changes pass again, or may: those refused while all of them were are tried now */
    private changesPass;
    /** what a closed connection knew of the models in memory: their states before the last changes, what waits for the hub */
    private takeOver;
    /** the models in memory are all of this hub: they can be loaded back through this connection */
    private oneHub;
    /**
     * A connection closes (close(), or it gave up). The models it loaded stay in memory: FileSystem._models is one table
     * for the whole program, a load by pointer or by id (load_ptr, load_ptrs, File.load, spinalCore.load) of a model
     * in it gives it without asking the hub. The hub sends their changes to no session anymore: they would stay as they
     * were when it closed (/etc/Status frozen after a second connect, 2026-12-24). Another open connection to the same
     * hub loads them back now; with none, the next connection to this hub that opens a session does, as after a restart
     * of the hub. A connection to another hub does not: its server ids are not those of the models in memory.
     */
    private static handOver;
    /**
     * a command queued by FileSystem.send for this connection: any but the opening of a session (U, S) counts as one that
     * may make the hub follow models for it (when in doubt, counted: a load by path L, by id l, by type R, a list asked
     * whole Z, a right r, a search F, a share, the commands of the time series and of the graph nodes...)
     */
    noteSent(data: string): void;
    /** the models in memory are to be loaded back through this connection (handOver) */
    private modelsLeft;
    /** another connection to this hub closed (handOver): its models are loaded back through this one */
    private followModelsLeft;
    /**
     * Sends the queued commands and the changes written for this request, and keeps them when the hub does
     * not take them.
     * @param {IFsData} [changes] the changed models, written by FileSystem._send_data_to_hub_func when
     * acceptsChanges() allowed it
     * @return {*}  {Promise<void>}
     * @memberof HubConnection
     */
    sendQueuedData(changes?: IFsData): Promise<void>;
    /** the requests of other connections that are not answered: an older state may come through this one meanwhile */
    private sendingElsewhere;
    /**
     * A request that added to values is answered (not before its answer is applied, nor after a push kept aside): what the
     * hub has now is what tells later what it lost (OwnAdds), for each connection that follows these values. answered false:
     * it is dropped
     */
    private addsAnswered;
    /** the request that carried these models is answered: the values of the pushes kept aside for them are applied, or dropped */
    private answeredHere;
    private readonly applyAside;
    /** the pushes any connection to this hub kept aside for these models are applied. Gives the models that had one */
    private releaseAside;
    /** the other open connections of the program to this hub */
    private sameHubConnections;
    /** a change of the program the hub answered, with its number: the other connections to this hub are sent it back */
    tellAnswered(id: number, order: number, model?: Model): void;
    /** changes it sent wait to be sent again */
    carriesUnanswered(): boolean;
    /**
     * changes another connection to this hub sent wait to be sent again: the next ones go after them (_changes_takers). Not
     * for more than ASK_LIMIT when the hub answers this one: the other leaves them after CHECK_LIMIT, open as it is
     * (later when the hub said that it runs them, runsUntil)
     */
    waitsForOther(): boolean;
    /** open, but its requests fail: another one goes on with them, and writes until the hub answers a request of this one */
    private stepBack;
    /**
     * Resolves with the next push of the hub, retrying for as long as needed.
     * @return {*}  {Promise<string>}
     * @memberof HubConnection
     */
    pollChannel(): Promise<{
        data: HubAnswer;
        afterEval: () => (() => void) | undefined;
    }>;
    /**
     * the number of the next request of the session (request-ids). Counted from a random start for each session: two
     * programs on one session (connectWithSessionId with the session of another program, a page reloaded keeping its
     * session) both counted from 1, and the hub answered the request n of the second with the kept answer of the request
     * n of the first, running nothing (bug hunt 2026-12-19, round 5)
     */
    private nextRequestNumber;
    /**
     * While the hub does not answer, the changes wait (deferring) for its next answer, the long poll's most of the time.
     * The hub holds a long poll up to 30 s: behind a NAT, firewall or load balancer that resets a connection idle for
     * less than that, every long poll was reset, the hub never answered one, and the changes of the program never left
     * (bug hunt 2026-12-19, H04-1); after a mere blip they waited for the next change pushed. When changes wait, an empty
     * request asks the hub whether it answers: then they leave at once.
     */
    private probeIfWaiting;
    /** asks the hub with an empty request: true when it knows the session, false when it refuses it, undefined when it does not say */
    private sessionKnown;
    /** called by FileSystem.signal_change for every local change */
    onLocalChange(model: Model): void;
    /**
     * a change of a model that waits for the state of the hub. A value set, a pointer: the last word, sent as it is. A
     * list, the attributes of a model, an add(): the change waits too (waitsForHub), it is compared with that state with
     * the ones made before it. Sent at once, it went on a list that lacked what the hub had lost, and that list, with
     * the change, was one this program never had: what was lost could not be told from what another program took out
     */
    private changedWhileHeld;
    /** closed: no change is told to this connection anymore, the ones of a model that waits are looked for when it matters */
    private changedSinceClosed;
    private changesPlaces;
    /** a changed model that does not leave yet: it waits for the state of the hub (FileSystem._get_chan_data) */
    waitsForHub(model: Model): boolean;
    /**
     * called by a list before it changes, for a change made here: what is put in it and taken out of it
     */
    noteOwn(list: Model, change: ListChange): void;
    /**
     * the changes older than the replay window are forgotten, in one pass over the recent ones, at most every
     * FORGET_INTERVAL and only once the hub answered since the last pass (nothing got older than the window otherwise)
     */
    private forgetOldChanges;
    /** called by FileSystem.before_change before a local change of a model of the hub */
    onBeforeChange(model: Model): void;
    /** called by FileSystem.signal_change for a change the hub sent */
    onRemoteChange(model: Model): void;
    /** false when onRemoteChange has nothing to do, whatever the model: none is tracked, none is held */
    watchesRemoteChanges(): boolean;
    /** called by FileSystem._get_chan_data once a changed model is written to the hub. added: as an addition to its value */
    onWritten(model: Model, added?: number): void;
    /** the hub refused the changes at an index of a list: they are written again, whole */
    onListRefused(list: Model): void;
    /** models changed shortly before a restart of the hub wait for its state */
    isHolding(): boolean;
    /**
     * called once an answer or a push of the hub is applied, with the server ids
     * of the models it sent : the held ones get the state of the hub, merged
     * with theirs (settle)
     */
    onHubModels(ids: number[]): void;
    /**
     * The models with changes another connection of the program to this hub still has to send, or asks the hub about: these
     * changes belong to the program. The state a load through this connection gives (all are loaded back in the new session,
     * after a restart of the hub) is one without them, it is not applied: put over the models it was taken for the state of
     * here, and the changes were lost. What the hub has comes with their answer, or is compared with them (takeChanges).
     * textPush: a push of a hub that does not number them, a load or a change of another program
     */
    changedElsewhere(textPush: boolean): Set<Model> | undefined;
    /** keep: the models that stay as they are, whatever the answer says */
    private applyResponse;
    /**
     * An answer of the hub put its state over a model changed here since: the local change comes back. It is not a new
     * change: it waits to be sent already, or it was sent since. Noted a second time, an item pushed meanwhile was twice
     * in the list of the hub, and a value that add() changed was written whole, over what the other programs had added
     */
    private restoreLocal;
    /** puts a state of here back over the one of the hub: no change of another program (onRemoteChange) */
    private applyHere;
    /**
     * A number sent and answered since, the hub gave an older one over it: put back here, and the hub is asked for the one
     * it has now (0 added to it: it answers with its value). Sent again, it was written whole, over what the other
     * programs had added. false: a hub that does not add, or nothing of the kind: as before
     */
    private askForValue;
    private putBack;
    /** the local changes up to tick were answered: no answer of the hub can carry a state older than them anymore */
    private forgetAnswered;
    /** applied with a push: the models changed locally after tick get their local state back (undefined: none) */
    private protectLocal;
    private changedSince;
    private onSendFailed;
    /**
     * The receipt of a request the hub may have forgotten tells what became of it, in a new session: not while the hub still
     * runs it, its receipt is not there yet. Asked as in ask: not run until now, it never will
     */
    private receiptTells;
    /** a request that waits as it was (its receipt was to tell what became of it): in text for a new session, as the others */
    private unansweredInText;
    /**
     * The hub answers request_late to a request still waited for: it ran a later one of the session, and does not run this
     * one (again). It may have run it before, or not, and what it had to say of it is lost. As after a restart: a new session
     * reads everything again, and only what the hub does not have is made again. A connection without credentials keeps its
     * session, what it changed is compared with what the hub sends. false: neither can be done
     */
    private onLate;
    /**
     * A numbered request answered 403 (the hub says 401 of a session, a proxy says this one): the hub is asked whether it knows
     * the session. Not known, or a 403 again: nothing tells that it is this request, a new session is opened as soon as one
     * can be, and it goes again as it was. Known: what it changes leaves in requests of its own from now on, in the same
     * session, cut in two down to the change that is refused; a request that changes nothing is tried again, slower and slower
     */
    private onForbidden;
    /** the batch waits in front of what is queued */
    private keepUnanswered;
    /**
     * The hub refused the batch, or a command of it failed : its changes are lost (sent again, it would be
     * refused again), its loads fail, and its new models are created again the next time a change refers to
     * them (their temporary id would mean nothing to the hub).
     */
    private dropBatch;
    /** dropBatch, for the commands of the program in a refused batch : the changes are sent again alone */
    private dropCommands;
    private onUnreachable;
    /**
     * Asks the hubs of the list which one writes, again and again until one does (one search at a time). true: the
     * connection moved to another hub, with a new session on its way; false: the hub in use writes
     */
    private findWriter;
    private search;
    /** one question to every hub of the list, without credentials */
    private look;
    /** the requests go to another hub of the pair from now on; an open session is given for one of its own there */
    private moveTo;
    /**
     * With several hubs, the one in use is asked now and then whether it still writes when nothing came from it: a
     * machine that lost its power answers nothing and closes nothing, the long poll waited for its own timeout
     */
    private watchHub;
    private onHubAnswered;
    private onSessionRejected;
    /** the hub of the pair that took over gives a session for this one (feature session-resume), opened in an earlier term */
    private canResume;
    /** the session is over (or its hub does not write anymore): a new one is opened, what was not answered is kept */
    private loseSession;
    private reopenSession;
    /** a new session: the ones of the connections that left are gone too. told: the ledger tells what became of a request */
    private takeLeftHere;
    /** the commands that open a session: with the one of the hub before, else with the credentials */
    private opening;
    /**
     * Asks the hub that took over what it has of the requests of the ledger. answer: the one that gave the new session,
     * not applied yet. Undefined: it cannot be told (answers in JavaScript). Rejects when that hub is lost too
     */
    private readLedger;
    /**
     * No change of another program came lately for a value this one adds to, on one hub that was started again. Not with a
     * pair: the hub that took over was there meanwhile for the other programs, what one of them added as much was taken for
     * the addition of here, that this hub never had; and its receipts are told with the values
     */
    private addsAlone;
    /**
     * The request never answered has no receipt there, the list may name what it created all the same: ids this program
     * was never given, or it is the list of an earlier request
     */
    private idsOfUnanswered;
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
    private recover;
    /** the attributes that wait for the hub: their base is what the hub has of what was written in them */
    private rebaseOnMade;
    /** a request was answered: what it asked may still have to come (asked) */
    private noteAsked;
    private forgetAsked;
    /** what a session that is lost had to give, once: for the next one */
    private askedAgain;
    private askAgain;
    /** commands of the program sent again, after the changes; one that names a model created again waits for its new id */
    private sendAgain;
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
    private holdRecentChanges;
    /**
     * The batch the hub did not answer goes again in the new session, in text: the lists this program changed, and the
     * attributes of a model, are whole there, over what the other programs did in them since the hub restarted. The ones
     * compared with the state of the hub (before this batch comes back, or since) are left out: settle makes these
     * changes again. So are the values it adds to: only the whole value of here can be written in text, over what the other
     * programs added (settleAdds)
     */
    private leaveOutLists;
    private leaveOutOfText;
    /** an id the hub gave to a model this program created, in this session */
    noteCreated(id: number): void;
    /**
     * a model made by a hub that started after the last answer of the dropped session: not by a request of before. A hub counts
     * its ids from the second it started in (SpinalHub 4.2.19 and later: 2^21 ids a second since 2023-11-14, from 2^47). From
     * 4.5.15 on it starts further when it restarts soon, after the ids it kept for the run before: so above the ones this program
     * knew then, and not far below the ones it gives now. false too when it cannot be told: an older hub, whose ids are
     * addresses, or a clock far behind the one of here
     */
    private madeSince;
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
    private settle;
    /**
     * a list the request without an answer changed on its version, left out of its text: what it asked for is the list of
     * here, with what it put in it that was taken out since
     */
    private deltaAsked;
    /** what the requests without an answer wrote in model, in their order: the state of the hub is there, asked once */
    private takeAsked;
    /**
     * What the hub lacks of the numbers is added to them (settleAdds). Not when the program has several connections to this hub:
     * each of them compares the models with the hub after a restart, and each one would add it. The whole value is put back then
     */
    private countsAdds;
    /** what the hub answered since (ms) in the dropped session may be lost */
    private maybeLostSince;
    /**
     * A number this program added to lately: what the hub lacks of it is added to the value it has (OwnAdds.lacks), which
     * keeps what the other programs added. What a request without an answer added waits when that value does not tell
     * whether the hub ran it: what else it changed may (doubts, decided in releaseHeld). added: never left.
     * false: the hub lost a value written whole, it is for settledState
     */
    private settleAdds;
    /**
     * Before the request without an answer goes in the new session, when it added to a number: another program may have added
     * to it too, and it does not tell whether the hub ran the request. The values it set do, as long as nobody writes them
     * again. Read in a session of its own, that asks nothing else. Nothing tells: taken as not run, when others add to that
     * number (a hub that stops answers what it ran)
     */
    private readWhatRan;
    /**
     * The list the hub gives (theirs) is the one the changes that wait were made on: made on it, they give the one of here
     * (mine). Nobody else changed it: they leave as they are, at their places, and the list of here stays. Compared, an item
     * put at an index went to the end, and the next change at an index took another item. Gives what does it; undefined:
     * they were made on another list
     */
    private changesAsMade;
    /** what waits to be sent of a model is dropped: its whole state is compared with the one of the hub */
    private dropWaiting;
    /**
     * The items the hub lost are pushed again and the ones taken out are taken out again, when that is what changed: the
     * list written whole undid what the other programs changed in it since the hub sent it (after a restart they all
     * write again at once). false: other changes (an order, an insertion), the hub does not take the pushes and removes.
     * mine: the items of here when they are what is to be put back, undefined when others changed the list too (an item
     * added goes after theirs, whatever its place was)
     */
    private sendDifference;
    /** see settle : the state to send, undefined to keep the one of the hub */
    private settledState;
    /** the held models the hub did not send : it lost them, they are sent again */
    private releaseHeld;
    /**
     * A new session knows none of the models in memory, the hub sends their
     * changes only to the sessions that loaded them. Loads them back : the hub
     * answers with their current state, applied to the instances already in
     * memory, and sends their changes again from then on.
     */
    private resync;
    /**
     * An account with limited rights is given by its id a model it was led to in this session only: a folder by its path,
     * the target of a pointer once the pointer is loaded. The folders the program loaded are loaded again by their path,
     * then the models that were not given are asked again as long as some come. Gives the ones that never do
     */
    private loadThroughHolders;
    /** resolves, for each id, with false when the hub does not know it anymore */
    private loadBack;
    private sessionOpen;
    private sessionOpened;
    /**
     * The hub answers again : queues the last state of the models changed
     * meanwhile, then what the program asked meanwhile.
     */
    private undefer;
    /** with auto_reconnect off, the connection gives up after _timeout_reconnect */
    private waitedTooLong;
    /**
     * The behaviour without reconnection : FileSystem.onConnectionError, whose
     * default handler exits the process in Node and asks to reload the page in
     * a browser.
     */
    private giveUp;
    /** the wait after a refusal of the credentials: login_retry_delay, doubled at each one up to login_retry_max_delay */
    private loginDelayNext;
    /** grows the wait before the next attempt (at least atLeast ms), returns it */
    private backOff;
    private scheduleRetry;
    /** records a failure, logs the first one of an outage then every LOG_INTERVAL */
    private noteFailure;
    private setState;
    /**
     * A POST of commands, or the long poll of a session (method get, the session in place of a body)
     */
    private request;
    /**
     * A numbered POST (request-ids) that moves no byte for FileSystem.stuck_request_timeout is sent again with its
     * number on a new connection, the first one kept (bug hunt 2026-12-19, H01-5): on a connection that died without a
     * reset (NAT, Wi-Fi switch, a gateway restarted) it waited send_timeout (10 min) and every later change behind it.
     * The hub answers the copy with the answer of the first run (it ran), runs it (it never came), or says the first
     * still runs (503 request_running: waited again). The first answer that comes is taken, the other request aborted.
     */
    private postWithCopies;
}
/** the attributes of a model as written, for the hub that may take over (Wrote); undefined: not a model of attributes */
export declare function wroteAttributes(model: any): Wrote | undefined;
/**
 * A request of which the hub has a part of the new models: the round began while it made them, before what the request
 * changes. The hub writes the values and the list of the ledger at the end of a round: with this request when the list
 * names it (during), else before it came to them.
 */
export declare function brokenOff(sent: Pick<Sent, 'fresh' | 'created'>, parts: {
    there: Set<number>;
    during: Set<unknown>;
}): boolean;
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
export declare function lostOf(all: Addition[], theirs: number | undefined, here: number, cut: boolean, large?: boolean, alone?: boolean): number;
/**
 * the body of an error answer as text. With a binary or JSON answer asked (responseType arraybuffer) it comes as
 * bytes: a Buffer in Node, whose String() is its text, but an ArrayBuffer in a browser, whose String() is
 * "[object ArrayBuffer]": the 500 of the hub was taken for the error of a proxy (the batch sent again for ever
 * instead of dropped), and the reason of a 400 was not logged
 */
export declare function errorText(data: unknown): string;
export declare function classify(error: any): 'unreachable' | 'rejected' | 'malformed' | 'too_large' | 'hub_error' | 'http';
export declare function describe(error: any): string;
