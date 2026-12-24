import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { Model } from '../Models/Model';
import type { IFsData } from '../interfaces/IFsData';
import { FileSystem } from './FileSystem';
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
    private state;
    private since;
    private disconnections;
    private sessionsOpened;
    private lastError;
    private lastResync;
    private readonly hubUrl;
    private retryDelay;
    /** the wait after the last refusal of the credentials (0: none since the last session opened) */
    private loginDelay;
    private retryAt;
    private retryTimer;
    private failingSince;
    private lostAt;
    private lastFailureLog;
    private unanswered;
    private sendTimeout;
    private sessionWaiters;
    private generation;
    private reopening;
    private openingIdled;
    private resyncing;
    /**
     * the models in memory are loaded back through this connection once it can (see handOver): another connection to
     * the same hub, which followed some of them, closed
     */
    private loadBackWanted;
    /**
     * this connection may have made the hub follow models for its session: it sent a command other than the opening of
     * a session (U, S) through FileSystem.send, changed or created models, or loaded models back. Only such a connection
     * hands the models in memory over when it closes (handOver)
     */
    private followsModels;
    private closed;
    private readonly inFlight;
    private answeredAt;
    private droppedSessionAnsweredAt;
    private readonly recentChanges;
    private forgotAt;
    private forgotBefore;
    private readonly localChanges;
    private tick;
    private pendingLoads;
    private deferring;
    private deferred;
    private probing;
    private probeTimer;
    private changesInFlight;
    private hubNumbersPolls;
    private pollAck;
    private lastPollNumber;
    private hubNumbersRequests;
    private requestSession;
    private requestNumber;
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    constructor(fs: FileSystem, userid?: string | number, password?: string);
    getStatus(): IConnectionStatus;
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
     * Keeps a command issued while the hub does not answer. It is sent after the
     * last state of the models changed meanwhile, so that a load answered by the
     * hub has the local changes made before it.
     */
    defer(data: string): void;
    /** no request leaves anymore and the long poll never resolves */
    close(): void;
    /**
     * A connection closes (close(), or it gave up). The models it loaded stay in memory: FileSystem._models is one table
     * for the whole program, a load by pointer or by id (load_ptr, File.load, spinalCore.load) of a model in it gives it
     * without asking the hub. The hub sends their changes to no session anymore: they would stay as they were when it
     * closed (/etc/Status frozen after a second connect, 2026-12-24). Another open connection to the same hub loads them
     * back now; with none, the next connection to this hub that opens a session does, as after a restart of the hub. A
     * connection to another hub does not: its server ids are not those of the models in memory.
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
    /**
     * Resolves with the next push of the hub, retrying for as long as needed.
     * @return {*}  {Promise<string>}
     * @memberof HubConnection
     */
    pollChannel(): Promise<string>;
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
    /**
     * the number of the next request of the session (request-ids). Counted from a random start for each session: two
     * programs on one session (connectWithSessionId with the session of another program, a page reloaded keeping its
     * session) both counted from 1, and the hub answered the request n of the second with the kept answer of the request
     * n of the first, running nothing (bug hunt 2026-12-19, round 5)
     */
    private nextRequestNumber;
    /** called by FileSystem.signal_change for every local change */
    onLocalChange(model: Model): void;
    /**
     * the changes older than the replay window are forgotten, in one pass over the recent ones, at most every
     * FORGET_INTERVAL and only once the hub answered since the last pass (nothing got older than the window otherwise)
     */
    private forgetOldChanges;
    private applyResponse;
    private changedSince;
    private onSendFailed;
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
    private onHubAnswered;
    private onSessionRejected;
    private reopenSession;
    /**
     * A restarting hub drops the changes it received during its last seconds,
     * although it acknowledged them. Sends again the state of the models this
     * program changed shortly before the hub stopped answering : a write carries
     * the whole state of its model, and the memory has the changes the other
     * programs made until then. Only the changes of this program : sending again
     * a state it got from the hub could undo a change made since the restart.
     */
    private replayRecentChanges;
    /**
     * A new session knows none of the models in memory, the hub sends their
     * changes only to the sessions that loaded them. Loads them back : the hub
     * answers with their current state, applied to the instances already in
     * memory, and sends their changes again from then on.
     */
    private resync;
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
