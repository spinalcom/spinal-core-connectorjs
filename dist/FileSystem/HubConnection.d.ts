import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { Model } from '../Models/Model';
import type { IFsData } from '../interfaces/IFsData';
import { FileSystem } from './FileSystem';
import { type HubAnswer } from './HubAnswer';
import { ChangeOrder } from './ChangeOrder';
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
    /**
     * the hub said, in the answer opening the current session, that it answers in the format asked (binary or JSON,
     * SpinalHub 4.4.0) : a JavaScript answer is refused until the next session (checkJavaScriptAnswer)
     */
    private answersAsAsked;
    private state;
    private since;
    private disconnections;
    private sessionsOpened;
    private lastError;
    private lastResync;
    private readonly hubUrl;
    private retryDelay;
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
    private resyncing;
    private closed;
    private readonly inFlight;
    private answeredAt;
    private droppedSessionAnsweredAt;
    private readonly recentChanges;
    private readonly localChanges;
    private tick;
    private check;
    /** the order of the changes of the hub (4.4.0): pushes older than a local change not answered yet are kept aside */
    readonly order: ChangeOrder;
    /** while resyncing: the changes up to this tick were taken by the hub (a request that left after them answered) */
    private ackedTick;
    private commandsRefused;
    private readonly tracked;
    private readonly held;
    private settled;
    private pendingLoads;
    private deferring;
    private deferred;
    private changesInFlight;
    private socket;
    private socketOffUntil;
    private socketOffSession;
    private socketDelay;
    private socketTimer;
    private socketMax;
    private pollController;
    private pollTakenOver;
    private socketResyncAgain;
    private socketsOpened;
    private socketsClosed;
    private socketUnavailableLogged;
    private socketFailures;
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    constructor(fs: FileSystem, userid?: string | number, password?: string);
    getStatus(): IConnectionStatus;
    /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
    writesCommands(): boolean;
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
    /** close() was called */
    isClosed(): boolean;
    /** resolves once a session is open (never for a closed connection) : the uploads and downloads of files wait for it */
    whenSessionOpen(): Promise<void>;
    /**
     * the hub refused a request of another kind (a file sent or read) with this session : it lost it, typically after a
     * restart. A new session is opened, as for the long poll.
     */
    rejectedByHub(session: unknown, error: any): void;
    /**
     * A JavaScript answer is run with eval : whatever the hub (or a man in the middle of a plain HTTP connection) writes
     * runs in the program. It is refused, not run, with FileSystem.strict_answers, or when the connector asked for binary
     * or JSON and the hub said, in the answer opening the session, that it answers them. Thrown like a hub that does
     * not answer : the request is tried again later, the program keeps running with what it has in memory.
     */
    private checkJavaScriptAnswer;
    /** the version of the hub, from the PowerBy header of an answer ("SpinalHub v4.3.0") */
    noteHubVersion(powerBy: unknown): void;
    /** the answer to a load if different (H): the branches the hub has the same */
    resyncSame(cb: number, ids: number[]): void;
    /** the answer to a load if different (H): the chunks [list, start, count] the hub has the same (SpinalHub 4.5.0) */
    resyncSameChunks(cb: number, chunks: number[][]): void;
    /** a value pushed by the hub (another client changed it) */
    notePushed(id: number): void;
    /** no request leaves anymore and the long poll never resolves */
    close(): void;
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
    pollChannel(): Promise<{
        data: HubAnswer;
        afterEval: () => (() => void) | undefined;
    }>;
    /** called by FileSystem.signal_change for every local change */
    onLocalChange(model: Model): void;
    /** called by FileSystem.before_change before a local change of a model of the hub */
    onBeforeChange(model: Model): void;
    /** called by FileSystem.signal_change for a change the hub sent */
    onRemoteChange(model: Model): void;
    /** called by FileSystem._get_chan_data once a changed model is written to the hub */
    onWritten(model: Model): void;
    /** models changed shortly before a restart of the hub wait for its state */
    isHolding(): boolean;
    /**
     * called once an answer or a push of the hub is applied, with the server ids
     * of the models it sent : the held ones get the state of the hub, merged
     * with theirs (settle)
     */
    onHubModels(ids: number[]): void;
    private applyResponse;
    /** applied with a push: the models changed locally after tick get their local state back (undefined: none) */
    private protectLocal;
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
     * although it acknowledged them ; and the other programs may have changed
     * the models since it restarted. Sending again blindly the state of the
     * models this program changed shortly before would undo their changes :
     * they are held instead until the hub sends its state, then settled (see
     * settle). The models changed while the hub did not answer are sent, as
     * they never reached it ; except the lists and the models with attributes,
     * merged with the state of the hub.
     */
    private holdRecentChanges;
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
    private settle;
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
    /** after a WebSocket closed : the models in memory are loaded back (what differs), its last push may be lost */
    private socketResync;
    /** a socket can carry this request : open, binary or text commands (the hub reads no JSON in a message) */
    private socketCarries;
    /** the program may use a WebSocket with this hub : it announces one, nothing turned it off, answers in binary */
    private socketWanted;
    /** ws:// or wss:// : the url of the long poll, the connector and the loads in the query (no header in a browser) */
    private socketUrl;
    /**
     * Opens the WebSocket channel when the hub announces it and nothing holds it back : the long poll goes on until the
     * hub takes the session on the socket (tag 3).
     */
    private maybeOpenSocket;
    private onSocketReady;
    /**
     * The socket closed : the long poll takes over at once (pollChannel), the requests without an answer are sent again
     * by POST (sendQueuedData), the models are loaded back if a push may be lost, and the socket is opened again later.
     */
    private onSocketEnd;
    /** the socket is opened again after 1 s, 2 s, 4 s ... 60 s ; open for a minute, the waits start again from 1 s */
    private retrySocket;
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
    /** grows the wait before the next attempt, returns it */
    private backOff;
    private scheduleRetry;
    /** records a failure, logs the first one of an outage then every LOG_INTERVAL */
    private noteFailure;
    private setState;
    /**
     * A POST of commands, or the long poll of a session (method get, the session in place of a body)
     */
    private request;
}
