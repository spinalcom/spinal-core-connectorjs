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
    private readonly tracked;
    private readonly held;
    private settled;
    private pendingLoads;
    private deferring;
    private deferred;
    /**
     * @param {FileSystem} fs
     * @param {(string | number)} [userid] with password, opens the new sessions
     * @param {string} [password]
     */
    constructor(fs: FileSystem, userid?: string | number, password?: string);
    getStatus(): IConnectionStatus;
    /** true while the hub does not answer : see defer */
    isDeferring(): boolean;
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
    private request;
}
