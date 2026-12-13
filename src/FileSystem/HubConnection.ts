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

import type {
  ConnectionState,
  IConnectionStatus,
} from '../interfaces/IConnectionStatus';
import type { Model } from '../Models/Model';
import type { IFsData } from '../interfaces/IFsData';
import { getUrlPath } from '../Utils/getUrlPath';
import { waitTimeout } from '../Utils/waitTimeout';
import { FileSystem } from './FileSystem';
import type { CommandWriter } from './HubCommands';
import { BINARY_CONTENT_TYPE, readAnswer, type HubAnswer } from './HubAnswer';
import { ChangeOrder } from './ChangeOrder';
import { ResyncCheck } from './ResyncCheck';
import { HubSocket, isSocketLost, type SocketEnd } from './HubSocket';
import { hubWebSocketDispatcher } from '../Utils/hubTls';

/** a model changed locally that waits for a next request */
const waitsToBeSent = (model: Model): boolean => FileSystem._objects_to_send.has(model.model_id);

// values of FileSystem._session_num before the hub gave a session
const NO_SESSION = -2;
const OPENING_SESSION = -1;
// http errors in a row before the session is considered lost
const MAX_HTTP_ERRORS = 3;
// a long outage logs once every LOG_INTERVAL ms
const LOG_INTERVAL = 30000;
// the WebSocket : first and longest wait before opening it again after it closed, open for this long the waits start
// again from the first
const SOCKET_RETRY_FIRST = 1000;
const SOCKET_RETRY_MAX = 60000;
const SOCKET_STABLE = 60000;
// an upgrade refused (no WebSocket behind this url : a proxy without upgrade=websocket...) SOCKET_REFUSALS times in a
// row while the hub answers the long poll : not tried again before (a WebSocket can't tell a refusal from a network
// error)
const SOCKET_REFUSED_FOR = 3600000;
const SOCKET_REFUSALS = 3;
// --websocket-message-mb is 1 MB (1048576 bytes) at least : a socket lost with a larger request unanswered may have been
// closed for it ; the requests then go through the socket up to this size
const SOCKET_LARGE = 1000000;
// ms a long poll sent as the socket took over may wait for its empty answer (the hub gives it at its timeout, 30 s)
const POLL_TAKEOVER_GRACE = 3000;

type LocalState =
  | { kind: 'value'; value: any }
  | { kind: 'items'; items: Model[] }
  | { kind: 'pointer'; value: number; model: Model | undefined }
  | { kind: 'attributes'; attributes: { [name: string]: Model } };

// the states of a model of the hub this program changed lately
interface Tracked {
  // first change in the window, the entry goes once the model was not changed for replay_window
  at: number;
  // the state before the first change, or the last one the hub sent since
  base: LocalState;
  baseFingerprint: string;
  // the hub sent a change since : the base is taken again before the next local change
  rebase: boolean;
  // fingerprints of the base and of the states written to the hub since
  known: Set<string>;
}
// the states of a model kept by Tracked.known
const MAX_KNOWN = 64;

// a batch the hub did not answer, sent again before anything else : it is the start of fs._data_to_send,
// what waits for the hub
/** a request carrying changed models : written in text (written), or in binary / JSON (writer) */
const carriesChanges = (u: Unanswered): boolean => u.written > 0 || (u.writer !== undefined && u.writer.size() > 0);

interface Unanswered {
  // its commands, without the session and the end
  batch: string;
  // the start of the batch the connector wrote (the changed models), before the commands of the program
  // (send())
  written: number;
  // the models it gives a temporary id
  registered: Model[];
  // the changed models it carries (the order of the changes holds the pushes of these until it is answered)
  taken: Model[];
  // ms the next attempt waits for the answer
  timeout: number;
  // a proxy refused it as too large : sent alone
  tooLarge: boolean;
  // its changes in binary or JSON (before batch), until it is turned back into text to be sent again
  writer?: CommandWriter;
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
export class HubConnection {
  /**
   * the hub said, in the answer opening the current session, that it answers in the format asked (binary or JSON,
   * SpinalHub 4.4.0) : a JavaScript answer is refused until the next session (checkJavaScriptAnswer)
   */
  private answersAsAsked = false;
  private state: ConnectionState = 'connecting';
  private since = Date.now();
  private disconnections = 0;
  private sessionsOpened = 0;
  private lastError: IConnectionStatus['lastError'] = null;
  private lastResync: IConnectionStatus['lastResync'] = null;

  private readonly hubUrl: string;

  // current wait between two attempts, 0 while the hub answers
  private retryDelay = 0;
  // no data is sent before this date
  private retryAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  // first failure of the current outage, 0 when there is none
  private failingSince = 0;
  // when the program lost the hub, 0 while it has it
  private lostAt = 0;
  private lastFailureLog = 0;
  private unanswered: Unanswered | null = null;
  // ms a request sending data waits for the answer, more than FileSystem.send_timeout once the hub answered
  // later than that
  private sendTimeout = 0;
  private sessionWaiters: (() => void)[] = [];
  // bumped by every new session, it stops the resync of an older one
  private generation = 0;
  private reopening = false;
  private resyncing = false;
  private closed = false;
  private readonly inFlight = new Set<AbortController>();
  // last answer of the hub, and the last one of the session it dropped
  private answeredAt = 0;
  private droppedSessionAnsweredAt = 0;
  // the models changed locally, oldest first, with the date of their change
  private readonly recentChanges = new Map<Model, number>();
  // the models changed locally while resyncing, with the tick of their change
  private readonly localChanges = new Map<Model, number>();
  private tick = 0;
  // FileSystem.resync_hashes 'check', while resyncing: the models loaded back compared with what the hub had the same
  private check: ResyncCheck | null = null;
  /** the order of the changes of the hub (4.4.0): pushes older than a local change not answered yet are kept aside */
  readonly order = new ChangeOrder(waitsToBeSent);
  /** while resyncing: the changes up to this tick were taken by the hub (a request that left after them answered) */
  private ackedTick = 0;
  // the hub refused a binary or JSON request (a hub before 4.4.0 after a restart...) : text until a new session
  private commandsRefused = false;
  // the states the recently changed models had, see Tracked
  private readonly tracked = new Map<Model, Tracked>();
  // after a restart, the local state of the models changed shortly before it, until the hub sends its own :
  // see settle
  private readonly held = new Map<Model, LocalState>();
  private settled = { replayed: 0, merged: 0, kept: 0 };
  // the loads of the resync : they end the next batch, after every change made
  // before it leaves, so that the state the hub answers with includes them
  private pendingLoads = '';
  // while the hub does not answer, the changed models stay in
  // FileSystem._objects_to_send (only their last state will be sent) and what
  // the program asks waits here, to be sent after them
  private deferring = false;
  private deferred = '';
  // requests carrying changes that left and are not answered yet
  private changesInFlight = 0;
  // the channel over a WebSocket (SpinalHub 4.6 alpha) : the socket opening or open, null : the long poll
  private socket: HubSocket | null = null;
  // no socket before this date (an upgrade refused, a bug of the protocol : Infinity)
  private socketOffUntil = 0;
  // another socket took this session (4409) : none for it
  private socketOffSession: unknown = undefined;
  private socketDelay = 0;
  private socketTimer: ReturnType<typeof setTimeout> | null = null;
  // bytes of a request through the socket at most, lowered when the hub closed it for a larger one (1009)
  private socketMax = Infinity;
  // the long poll waiting, and the one aborted because the socket took over (not a failure)
  private pollController: AbortController | null = null;
  private pollTakenOver: AbortController | null = null;
  // the socket closed while resyncing : loaded back again once it ends
  private socketResyncAgain = false;
  private socketsOpened = 0;
  private socketsClosed = 0;
  private socketUnavailableLogged = false;
  // upgrades failed in a row
  private socketFailures = 0;

  /**
   * @param {FileSystem} fs
   * @param {(string | number)} [userid] with password, opens the new sessions
   * @param {string} [password]
   */
  constructor(
    private readonly fs: FileSystem,
    private readonly userid?: string | number,
    private readonly password?: string
  ) {
    const url = getUrlPath(fs._protocol, fs._url, fs._port);
    this.hubUrl = url.slice(0, url.length - FileSystem.url_com.length);
    if (isOpenSession(fs._session_num)) {
      this.state = 'connected';
      this.sessionsOpened = 1;
    }
  }

  getStatus(): IConnectionStatus {
    return {
      state: this.state,
      since: this.since,
      hub: this.hubUrl,
      disconnections: this.disconnections,
      sessionsOpened: this.sessionsOpened,
      lastError: this.lastError,
      lastResync: this.lastResync,
      channel: this.socket !== null && this.socket.ready ? 'websocket' : 'long poll',
      websockets: { opened: this.socketsOpened, closed: this.socketsClosed },
    };
  }

  /** the changes for this hub can be written in binary or JSON (FileSystem.request_format) */
  writesCommands(): boolean {
    return !this.commandsRefused && this.fs._hub_reads_commands() && isOpenSession(this.fs._session_num);
  }

  /** true while the hub does not answer : see defer */
  isDeferring(): boolean {
    return this.deferring;
  }

  /** changes left and not answered yet, or a batch of changes the hub did not answer waits to be sent again */
  hasUnsavedChanges(): boolean {
    if (this.closed) return false;
    return this.changesInFlight > 0 || (this.unanswered !== null && carriesChanges(this.unanswered));
  }

  /** the models loaded back after a new session are answered with their state on the hub */
  isResyncing(): boolean {
    return this.resyncing;
  }

  /**
   * the changed models can be written for the next request : it can leave now and nothing waits for an
   * answer before them (FileSystem._send_data_to_hub_func)
   */
  acceptsChanges(): boolean {
    return (
      !this.closed &&
      !this.deferring &&
      this.unanswered === null &&
      isOpenSession(this.fs._session_num) &&
      Date.now() >= this.retryAt
    );
  }

  /**
   * Keeps a command issued while the hub does not answer. It is sent after the
   * last state of the models changed meanwhile, so that a load answered by the
   * hub has the local changes made before it.
   */
  defer(data: string): void {
    this.deferred += data;
  }

  /** close() was called */
  isClosed(): boolean {
    return this.closed;
  }

  /** resolves once a session is open (never for a closed connection) : the uploads and downloads of files wait for it */
  whenSessionOpen(): Promise<void> {
    return this.sessionOpen();
  }

  /**
   * the hub refused a request of another kind (a file sent or read) with this session : it lost it, typically after a
   * restart. A new session is opened, as for the long poll.
   */
  rejectedByHub(session: unknown, error: any): void {
    this.onSessionRejected(session, error);
  }

  /**
   * A JavaScript answer is run with eval : whatever the hub (or a man in the middle of a plain HTTP connection) writes
   * runs in the program. It is refused, not run, with FileSystem.strict_answers, or when the connector asked for binary
   * or JSON and the hub said, in the answer opening the session, that it answers them. Thrown like a hub that does
   * not answer : the request is tried again later, the program keeps running with what it has in memory.
   */
  private checkJavaScriptAnswer(asks: boolean): void {
    let why: string | undefined;
    if (FileSystem.strict_answers) {
      why = 'FileSystem.strict_answers (SPINAL_STRICT_ANSWERS=1) refuses every JavaScript answer';
    } else if (asks && this.answersAsAsked) {
      why = `the hub said it answers ${FileSystem.answer_format} when the session opened`;
    }
    if (why === undefined) return;
    throw new Error(`a JavaScript answer of the hub was refused, not run : ${why}`);
  }

  /** the version of the hub, from the PowerBy header of an answer ("SpinalHub v4.3.0") */
  noteHubVersion(powerBy: unknown): void {
    if (typeof powerBy !== 'string') return;
    const match = /(\d+)\.(\d+)\.(\d+)/.exec(powerBy);
    if (match) {
      this.fs._hub_version = [Number(match[1]), Number(match[2]), Number(match[3])];
      const features = /\(([^)]*)\)/.exec(powerBy.slice(match.index));
      this.fs._hub_features = features ? features[1].split(/[\s,]+/).filter(Boolean) : [];
    }
  }

  /** the answer to a load if different (H): the branches the hub has the same */
  resyncSame(cb: number, ids: number[]): void {
    if (this.check) this.check.same(cb, ids);
  }

  /** the answer to a load if different (H): the chunks [list, start, count] the hub has the same (SpinalHub 4.5.0) */
  resyncSameChunks(cb: number, chunks: number[][]): void {
    if (this.check) this.check.sameChunks(cb, chunks);
  }

  /** a value pushed by the hub (another client changed it) */
  notePushed(id: number): void {
    if (this.check) this.check.pushedValue(id);
  }

  /** no request leaves anymore and the long poll never resolves */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.socketTimer) clearTimeout(this.socketTimer);
    this.socketTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) socket.close(1000, 'closed');
    this.inFlight.forEach((controller) => controller.abort());
    this.held.clear();
    this.tracked.clear();
    this.setState('closed');
  }

  /**
   * Sends the queued commands and the changes written for this request, and keeps them when the hub does
   * not take them.
   * @param {IFsData} [changes] the changed models, written by FileSystem._send_data_to_hub_func when
   * acceptsChanges() allowed it
   * @return {*}  {Promise<void>}
   * @memberof HubConnection
   */
  async sendQueuedData(changes?: IFsData): Promise<void> {
    const fs = this.fs;
    if (this.closed) return;
    let writer = changes ? changes.w : undefined;
    let written = changes && !writer ? changes.cre + changes.mod : '';
    const wrote = writer ? writer.size() > 0 : written.length > 0;
    if (!this.unanswered && !wrote && fs._data_to_send.length === 0 && this.pendingLoads.length === 0) {
      return;
    }
    // a session is being opened, the data leaves with it
    if (fs._session_num === OPENING_SESSION) return;
    // the hub did not answer the last attempt, the data waits for the next one
    if (Date.now() < this.retryAt) return this.scheduleRetry();

    // while resyncing, the hub answers the loads with the state of the models
    // at the end of the batch : the changes made before it leaves are in it,
    // the ones made after are protected when the answer is applied
    const protectFrom = this.resyncing ? this.tick : undefined;
    FileSystem._sending_data = true;
    const session = fs._session_num;
    // the first batch starts with the "U user password S n" opening the session
    const opening = session === NO_SESSION;
    // a batch the hub did not answer is the start of _data_to_send, alone if a proxy refused it as too large
    // (no change is written meanwhile, acceptsChanges) ; the changes go before the commands queued with send(),
    // a load sees the changes made before it
    const resent = this.unanswered;
    this.unanswered = null;
    const alone = resent !== null && resent.tooLarge;
    const queued = alone ? resent.batch : fs._data_to_send;
    fs._data_to_send = fs._data_to_send.slice(queued.length);
    // a session is opened in text (the version of the hub is not known yet)
    if (writer && opening) {
      written = writer.toText();
      writer = undefined;
    }
    const loads = opening || alone ? '' : this.pendingLoads;
    if (!opening && !alone) this.pendingLoads = '';
    let body = writer ? writer.body(String(session), queued + loads) : undefined;
    if (writer && body === undefined) {
      // a command of the program that is not well formed : the request goes in text
      written = writer.toText();
      writer = undefined;
    }
    const batch = written + queued;
    if (body === undefined) body = opening ? `${batch}E ` : `s ${session} ${batch}${loads}E `;
    // through the WebSocket : the same commands without the session (the socket is bound to it), binary or text ;
    // JSON and the requests too large for the socket go by POST
    let socketBody: string | Uint8Array | undefined;
    if (!opening && this.socketCarries(writer)) {
      socketBody = writer ? writer.body(null, queued + loads) : `${batch}${loads}E `;
      const limit = Math.min(this.socketMax, FileSystem.websocket_message_max);
      if (socketBody !== undefined && byteSize(socketBody, limit) > limit) socketBody = undefined;
    }
    const contentType = !writer
      ? 'text/plain'
      : writer.format === 'binary'
        ? 'application/x-spinal-commands'
        : 'application/json';
    if (opening) fs._session_num = OPENING_SESSION;
    if (FileSystem._disp) console.log('sent ->', typeof body === 'string' ? hidePassword(body) : `${body.length} bytes of binary commands`);
    const attempt: Unanswered = {
      batch,
      written: resent ? resent.written : written.length,
      writer,
      registered: (resent ? resent.registered : []).concat(changes ? changes.registered : []),
      taken: (resent ? resent.taken : []).concat(changes && changes.taken ? changes.taken : []),
      timeout: resent ? resent.timeout : FileSystem.send_timeout > 0 ? Math.max(FileSystem.send_timeout, this.sendTimeout) : 0,
      tooLarge: alone,
    };
    // the pushes of these models wait for this answer (4.4.0)
    this.order.sending(attempt.taken);

    const carries = carriesChanges(attempt);
    if (carries) this.changesInFlight++;
    let responseText: HubAnswer;
    try {
      responseText = await this.request('post', '', body, attempt.timeout, contentType, undefined, socketBody);
    } catch (error) {
      if (carries) this.changesInFlight--;
      this.pendingLoads = loads + this.pendingLoads;
      if (opening) fs._session_num = NO_SESSION;
      this.onSendFailed(error, opening, session, attempt);
      return;
    }

    if (carries) this.changesInFlight--;
    this.onHubAnswered();
    this.applyResponse(responseText, protectFrom);
    this.order.requestAnswered(attempt.taken, (model, calls) =>
      FileSystem._apply_from_hub(() => calls.forEach(([method, args]) => (model as any)[method](...args)))
    );
    if (!opening) return;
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
    this.setState('connected');
  }

  /**
   * Resolves with the next push of the hub, retrying for as long as needed.
   * @return {*}  {Promise<string>}
   * @memberof HubConnection
   */
  async pollChannel(): Promise<{ data: HubAnswer; afterEval: () => (() => void) | undefined }> {
    let httpErrors = 0;
    while (true) {
      await this.sessionOpen();
      const session = this.fs._session_num;
      const socket = this.socket;
      if (socket !== null && socket.ready) {
        // the pushes of the WebSocket, in order ; null : it closed, the long poll takes over at once
        const push = await socket.nextPush();
        if (push === null) continue;
        // written after the answers the socket brought before it : with their changes (see below)
        const protectSocket = this.resyncing ? this.ackedTick : undefined;
        this.onHubAnswered();
        return { data: readAnswer(BINARY_CONTENT_TYPE, push), afterEval: () => this.protectLocal(protectSocket) };
      }
      // while resyncing, a push may bring loaded models: the hub writes it after this poll left, so with the changes of
      // every request answered before; a local change made since may be newer than what it brings, kept
      const protectFrom = this.resyncing ? this.ackedTick : undefined;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
      this.pollController = controller || null;
      try {
        const data = await this.request('get', session, undefined, FileSystem.poll_timeout, undefined, controller);
        this.onHubAnswered();
        return { data, afterEval: () => this.protectLocal(protectFrom) };
      } catch (error) {
        // the WebSocket took over while this long poll waited : not a failure
        if (controller !== undefined && this.pollTakenOver === controller) {
          this.pollTakenOver = null;
          continue;
        }
        // the session was replaced while waiting, poll with the new one
        if (session !== this.fs._session_num) continue;
        const kind = classify(error);
        if (kind === 'rejected' || (kind !== 'unreachable' && ++httpErrors >= MAX_HTTP_ERRORS)) {
          httpErrors = 0;
          this.onSessionRejected(session, error);
          continue;
        }
        this.onUnreachable(error);
        await waitTimeout(this.backOff());
      } finally {
        if (this.pollController === (controller || null)) this.pollController = null;
      }
    }
  }

  /** called by FileSystem.signal_change for every local change */
  onLocalChange(model: Model): void {
    if (FileSystem.replay_window > 0) {
      // moved to the end : the map stays sorted by date
      this.recentChanges.delete(model);
      this.recentChanges.set(model, Date.now());
      // counted from the last answer of the hub : while it does not answer, the
      // changes made just before it stopped are kept for the replay
      const keepFrom = this.answeredAt - FileSystem.replay_window;
      for (const [oldest, at] of this.recentChanges) {
        if (at >= keepFrom) break;
        this.recentChanges.delete(oldest);
      }
      for (const [oldest, tracked] of this.tracked) {
        if (tracked.at >= keepFrom) break;
        this.tracked.delete(oldest);
        // still changed lately : moved to the end, with its base
        if (this.recentChanges.has(oldest) || this.held.has(oldest)) {
          tracked.at = Date.now();
          this.tracked.set(oldest, tracked);
        }
      }
    }
    if (this.resyncing) this.localChanges.set(model, ++this.tick);
    if (this.check) this.check.localChange(model);
  }

  /** called by FileSystem.before_change before a local change of a model of the hub */
  onBeforeChange(model: Model): void {
    const tracked = this.tracked.get(model);
    if (tracked !== undefined) {
      if (tracked.rebase) rebase(tracked, model);
      return;
    }
    if (!isOnHub(model) || !hasPlainState(model)) return;
    const base = snapshot(model);
    const baseFingerprint = fingerprint(base);
    this.tracked.set(model, {
      at: Date.now(),
      base,
      baseFingerprint,
      rebase: false,
      known: new Set([baseFingerprint]),
    });
  }

  /** called by FileSystem.signal_change for a change the hub sent */
  onRemoteChange(model: Model): void {
    // its state before an answer of the hub is applied, kept until settled
    if (this.held.has(model)) return;
    const tracked = this.tracked.get(model);
    // taken when needed : a list the hub sends changes item by item
    if (tracked !== undefined) tracked.rebase = true;
  }

  /** called by FileSystem._get_chan_data once a changed model is written to the hub */
  onWritten(model: Model): void {
    const tracked = this.tracked.get(model);
    if (tracked !== undefined) addKnown(tracked, fingerprintOf(model));
  }

  /** models changed shortly before a restart of the hub wait for its state */
  isHolding(): boolean {
    return this.held.size > 0;
  }

  /**
   * called once an answer or a push of the hub is applied, with the server ids
   * of the models it sent : the held ones get the state of the hub, merged
   * with theirs (settle)
   */
  onHubModels(ids: number[]): void {
    for (const id of ids) {
      const model = FileSystem._models.get(id);
      const mine = model === undefined ? undefined : this.held.get(model);
      if (mine === undefined) continue;
      this.held.delete(model);
      safely(() => this.settle(model, mine), 'merging a change with the state of the hub');
    }
  }

  private applyResponse(responseText: HubAnswer, protectFrom?: number): void {
    // the models changed locally after the batch left : the answer brings
    // their state from before the change, they get their local state back
    const changed = protectFrom === undefined ? [] : this.changedSince(protectFrom);
    const states = changed.map(snapshot);
    this.fs.send_data_eval(responseText, (): void => {
      changed.forEach((model, i) =>
        safely(() => restoreState(model, states[i]), 'restoring a local change')
      );
    });
    // the hub had the changes made before the batch left when it answered
    if (protectFrom !== undefined) {
      this.ackedTick = Math.max(this.ackedTick, protectFrom);
      for (const [model, tick] of this.localChanges) {
        if (tick <= protectFrom) this.localChanges.delete(model);
      }
    }
  }

  /** applied with a push: the models changed locally after tick get their local state back (undefined: none) */
  private protectLocal(tick: number | undefined): (() => void) | undefined {
    if (tick === undefined || !this.resyncing) return undefined;
    const changed = this.changedSince(tick);
    if (!changed.length) return undefined;
    const states = changed.map(snapshot);
    return (): void => changed.forEach((model, i) => safely(() => restoreState(model, states[i]), 'restoring a local change'));
  }

  private changedSince(tick: number): Model[] {
    const changed: Model[] = [];
    for (const [model, at] of this.localChanges) if (at > tick) changed.push(model);
    return changed;
  }

  private onSendFailed(error: any, opening: boolean, session: unknown, attempt: Unanswered): void {
    const fs = this.fs;
    const kind = classify(error);
    if (attempt.writer) {
      // sent again in text, as every batch the hub did not take
      this.noteHubVersion(error?.response?.headers?.powerby);
      const text = attempt.writer.toText();
      attempt.batch = text + attempt.batch;
      attempt.written = text.length;
      attempt.writer = undefined;
      if (kind === 'malformed') {
        // a hub that does not read binary or JSON (an older one after a restart), or a fault of the connector : the
        // batch goes again in text, and the next ones until a new session
        this.commandsRefused = true;
        console.log(`[hub] the hub refused a ${FileSystem.request_format} request (${describe(error)}) : sent again in text`);
        this.keepUnanswered(attempt);
        FileSystem._send_data_to_hub_debounced();
        return;
      }
    }
    if (opening) {
      fs._data_to_send = attempt.batch + fs._data_to_send;
      // typically the hub is not up yet
      this.noteFailure(
        error,
        kind === 'rejected'
          ? `the hub refused the credentials of user ${this.userid}`
          : 'cannot open a session with the hub'
      );
      if (this.waitedTooLong()) return this.giveUp(4);
      this.backOff();
      return;
    }
    if (session !== fs._session_num || isSocketLost(error)) {
      // the session of the batch was replaced, the batch leaves with the new one ; or the WebSocket closed before
      // its answer : sent again at once by POST, as a POST whose answer was lost (a value sent twice is harmless),
      // the resync brings what the hub has
      this.keepUnanswered(attempt);
      FileSystem._send_data_to_hub_debounced();
      return;
    }
    if (kind !== 'unreachable' && !FileSystem.auto_reconnect) return this.giveUp(4);
    if (kind === 'malformed' || kind === 'hub_error') {
      // the hub answers but will never take this batch : sent again and again, it blocked every change after
      // it, and opened a new session every 3 attempts
      const what = kind === 'malformed' ? 'the hub refused a malformed request' : 'a command of a request failed on the hub';
      if (attempt.written > 0 && attempt.written < attempt.batch.length) {
        // the commands of the program (a load with a wrong id...) are dropped, the changes it made are sent again
        // alone : they are refused too if the fault is theirs
        this.dropCommands(attempt.batch.slice(attempt.written), error, what);
        this.keepUnanswered({ ...attempt, batch: attempt.batch.slice(0, attempt.written) });
      } else {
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
      this.noteFailure(
        error,
        `a proxy refused a request of ${kb(attempt.batch.length)} as too large (raise its limit, nginx client_max_body_size, or lower FileSystem.max_batch_size)`
      );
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
  private keepUnanswered(attempt: Unanswered): void {
    this.fs._data_to_send = attempt.batch + this.fs._data_to_send;
    this.unanswered = attempt;
  }

  /**
   * The hub refused the batch, or a command of it failed : its changes are lost (sent again, it would be
   * refused again), its loads fail, and its new models are created again the next time a change refers to
   * them (their temporary id would mean nothing to the hub).
   */
  private dropBatch(attempt: Unanswered, error: any, what: string): void {
    console.error(
      `[hub] ${what} (${describe(error)}) : ${kb(attempt.batch.length)} of commands dropped, the next ones are sent`
    );
    failLoads(attempt.batch);
    for (const model of attempt.registered) forget(model);
  }

  /** dropBatch, for the commands of the program in a refused batch : the changes are sent again alone */
  private dropCommands(commands: string, error: any, what: string): void {
    console.error(
      `[hub] ${what} (${describe(error)}) : the commands of the program in it are dropped (${kb(commands.length)}), its changes are sent again`
    );
    failLoads(commands);
  }

  private onUnreachable(error: any): void {
    this.noteFailure(error, `cannot reach the hub at ${this.hubUrl}`);
    if (this.waitedTooLong()) return this.giveUp(2);
    if (this.state === 'connected' || this.state === 'resyncing') {
      this.disconnections++;
      this.lostAt = this.lostAt || this.failingSince;
      this.setState('disconnected');
    }
  }

  private onHubAnswered(): void {
    this.answeredAt = Date.now();
    this.retryDelay = 0;
    this.retryAt = 0;
    this.failingSince = 0;
    if (this.state === 'disconnected') {
      console.log(`[hub] the hub answers again, ${seconds(Date.now() - this.lostAt)} after it stopped answering, same session`);
      if (!this.resyncing) this.lostAt = 0;
      this.setState(this.resyncing ? 'resyncing' : 'connected');
    }
    // what was queued while the hub did not answer leaves now ; a new session
    // sends it once opened (sessionOpened)
    if (isOpenSession(this.fs._session_num)) this.undefer();
    if (
      this.unanswered ||
      this.fs._data_to_send.length > 0 ||
      this.pendingLoads.length > 0 ||
      FileSystem._objects_to_send.size > 0 ||
      this.fs._has_waiting_shares()
    ) {
      FileSystem._send_data_to_hub_debounced();
    }
    // the hub announces the WebSocket in its answers (PowerBy)
    this.maybeOpenSocket();
  }

  private onSessionRejected(session: unknown, error: any): void {
    if (this.closed || this.reopening || session !== this.fs._session_num) return;
    // the socket belonged to the session the hub dropped
    const socket = this.socket;
    this.socket = null;
    if (socket) socket.close(1000, 'session lost');
    this.lastError = { at: Date.now(), message: `the hub rejected the session: ${describe(error)}` };
    // a connection opened with a session id has no credentials to open another
    if (!FileSystem.auto_reconnect || this.userid == null || this.userid === '') {
      console.error(`[hub] the hub no longer knows the session (${describe(error)})`);
      return this.giveUp(3);
    }
    console.warn(
      `[hub] the hub no longer knows the session (${describe(error)}), it probably restarted. Opening a new session, the program keeps running.`
    );
    if (this.state === 'connected' || this.state === 'resyncing') this.disconnections++;
    this.lostAt = this.lostAt || Date.now();
    this.droppedSessionAnsweredAt = this.answeredAt;
    this.deferring = true;
    // holds the requests until the new session is open, and drops the ones of
    // the old session that are still waiting : their data is sent again
    this.fs._session_num = OPENING_SESSION;
    this.inFlight.forEach((controller) => controller.abort());
    void this.reopenSession();
  }

  private async reopenSession(): Promise<void> {
    this.reopening = true;
    const generation = ++this.generation;
    this.setState('reconnecting');
    while (!this.closed) {
      try {
        const answer = await this.request(
          'post',
          '',
          `U ${this.userid} ${this.password} S ${this.fs._num_inst} E `,
          FileSystem.send_timeout
        );
        this.onHubAnswered();
        this.fs.send_data_eval(answer);
        if (isOpenSession(this.fs._session_num)) {
          this.order.reset();
          break;
        }
        this.fs._session_num = OPENING_SESSION;
        this.noteFailure(new Error('no session in the answer'), 'cannot open a new session');
      } catch (error) {
        this.noteFailure(
          error,
          classify(error) === 'rejected'
            ? `the hub refused the credentials of user ${this.userid}`
            : 'cannot open a new session with the hub'
        );
      }
      await waitTimeout(this.backOff());
    }
    this.reopening = false;
    if (this.closed) return;
    console.log(`[hub] new session opened, ${seconds(Date.now() - this.lostAt)} after losing the hub`);
    const changedMeanwhile = FileSystem._objects_to_send.size;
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
   * merged with the state of the hub.
   */
  private holdRecentChanges(): void {
    if (FileSystem.replay_window <= 0) return;
    // from the last answer of the dropped session, however long the outage was
    const since = (this.droppedSessionAnsweredAt || Date.now()) - FileSystem.replay_window;
    let held = 0;
    let replayed = 0;
    const hold = (model: Model): void => {
      if (this.held.has(model) || !isOnHub(model)) return;
      const tracked = this.tracked.get(model);
      // no state before the change (a model with a state of its own, a change made by a way that does not keep
      // it) : sent again, as before
      if (tracked === undefined) {
        if (!FileSystem._objects_to_send.has(model.model_id)) replayed++;
        FileSystem._objects_to_send.set(model.model_id, model);
        return;
      }
      // no local change since the hub sent its last one : the state of the hub
      if (tracked.rebase) rebase(tracked, model);
      this.held.set(model, snapshot(model));
      FileSystem._objects_to_send.delete(model.model_id);
      held++;
    };
    // the pushes and removes waiting as list operations merge on a hub that takes them (list-ops) : sent
    const listOps = FileSystem.merge_ops && this.fs._hub_has('list-ops');
    for (const model of FileSystem._objects_to_send.values()) {
      const ops = (model as any)._merge_ops;
      if (listOps && Array.isArray(ops) && ops.length > 0) continue;
      if (kindOf(model) === 'items' || kindOf(model) === 'attributes') hold(model);
    }
    for (const [model, at] of this.recentChanges) {
      if (at >= since && !FileSystem._objects_to_send.has(model.model_id)) hold(model);
    }
    if (held > 0) {
      console.log(`[hub] ${held} models changed shortly before the hub restarted wait for its state, to send again what it lost`);
    }
    if (replayed > 0) console.log(`[hub] sending again ${replayed} models changed shortly before the hub restarted`);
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
   * A model changed again since it was held was sent with that change.
   */
  private settle(model: Model, mine: LocalState): void {
    if (this.localChanges.has(model)) return;
    const theirs = snapshot(model);
    const theirFingerprint = fingerprint(theirs);
    const tracked = this.tracked.get(model);
    const settled = this.settledState(tracked, mine, theirs, theirFingerprint);
    // the state of the hub, the base of the next changes
    if (tracked !== undefined) {
      tracked.base = theirs;
      tracked.baseFingerprint = theirFingerprint;
      tracked.rebase = false;
      addKnown(tracked, theirFingerprint);
    }
    if (settled === undefined) return;
    // written whole : the list operations of set_or_push would miss the items it replaces
    if (settled.kind === 'items') (model as any)._merge_ops = null;
    restoreState(model, settled);
  }

  /** see settle : the state to send, undefined to keep the one of the hub */
  private settledState(
    tracked: Tracked | undefined,
    mine: LocalState,
    theirs: LocalState,
    theirFingerprint: string
  ): LocalState | undefined {
    if (theirFingerprint === fingerprint(mine)) return undefined;
    if (tracked === undefined || tracked.known.has(theirFingerprint)) {
      this.settled.replayed++;
      return mine;
    }
    const base = tracked.base;
    let merged: LocalState | undefined;
    if (mine.kind === 'items' && theirs.kind === 'items' && base.kind === 'items') {
      merged = { kind: 'items', items: mergeItems(base.items, mine.items, theirs.items) };
    } else if (mine.kind === 'attributes' && theirs.kind === 'attributes' && base.kind === 'attributes') {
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
  private releaseHeld(): void {
    let replayed = 0;
    for (const model of this.held.keys()) {
      if (!isOnHub(model)) continue;
      FileSystem._objects_to_send.set(model.model_id, model);
      replayed++;
    }
    this.held.clear();
    if (replayed > 0) FileSystem._send_data_to_hub_debounced();
    const { replayed: lost, merged, kept } = this.settled;
    this.settled = { replayed: 0, merged: 0, kept: 0 };
    if (replayed + lost + merged + kept > 0) {
      console.log(
        `[hub] changes made shortly before the restart : ${replayed + lost} sent again (lost by the hub), ${merged} merged with the changes of other programs, ${kept} replaced by a newer change of another program`
      );
    }
  }

  /**
   * A new session knows none of the models in memory, the hub sends their
   * changes only to the sessions that loaded them. Loads them back : the hub
   * answers with their current state, applied to the instances already in
   * memory, and sends their changes again from then on.
   */
  private async resync(generation: number, after: 'session' | 'websocket' = 'session'): Promise<void> {
    const startedAt = Date.now();
    const socket = after === 'websocket';
    this.resyncing = true;
    this.ackedTick = 0;
    this.setState('resyncing');
    const roots = collectRoots();
    // after a WebSocket closed, the session is the same : only what differs is sent back when the hub has resync hashes
    // (its last push may be lost), in full otherwise
    const mode = socket ? (FileSystem.resync_hashes === 'check' ? 'check' : 'on') : FileSystem.resync_hashes;
    const hashes = mode !== 'off' && this.fs._hub_has_resync_hashes();
    if (socket) {
      console.log(`[hub] the WebSocket closed: loading back ${roots.length} models ${hashes ? '(what differs)' : 'in full'} in case a push was lost...`);
    } else {
      console.log(`[hub] loading back ${roots.length} models to follow their changes again...`);
    }
    const check = mode !== 'off' ? new ResyncCheck(FileSystem.resync_hash_branch, mode, this.fs._hub_has('resync-chunks')) : null;
    if (check && !hashes && !socket) console.log(`[hub] resync ${mode === 'on' ? 'hashes' : 'check'}: the hub has no resync hashes, loads in full only`);
    this.check = check && hashes ? check : null;

    const missing: number[] = [];
    let loggedAt = startedAt;
    for (let i = 0; i < roots.length; i += FileSystem.resync_batch_size) {
      // a newer session replaced this one, it runs its own resync
      if (generation !== this.generation || this.closed) return;
      const batch = roots.slice(i, i + FileSystem.resync_batch_size);
      const found = await this.loadBack(batch);
      found.forEach((ok, k) => ok || missing.push(batch[k]));
      if (Date.now() - loggedAt > 10000) {
        loggedAt = Date.now();
        console.log(`[hub] loaded back ${i + batch.length}/${roots.length} models`);
      }
    }
    if (generation !== this.generation || this.closed) {
      if (this.check === check) this.check = null;
      return;
    }
    const checked = this.check;
    this.check = null;

    if (!socket) {
      // the subscriptions to every model of a type belong to the session too
      const types: { [type: string]: boolean } = {};
      for (const [type] of FileSystem._type_callbacks) types[type] = true;
      for (const type in types) this.pendingLoads += `R 0 ${type} `;
      if (this.pendingLoads.length > 0) FileSystem._send_data_to_hub_debounced();
      this.releaseHeld();
    }

    this.resyncing = false;
    this.localChanges.clear();
    this.lastResync = {
      at: Date.now(),
      durationMs: Date.now() - startedAt,
      reloaded: roots.length,
      missing: missing.length,
      ...(checked ? { check: checked.result } : {}),
      after,
    };
    if (checked) {
      const log = checked.result.misses > 0 ? console.warn : console.log;
      log(`[hub] resync ${checked.mode === 'on' ? 'hashes' : 'check'}: ${checked.summary()}`);
    }
    if (this.state === 'resyncing') this.setState('connected');
    const gone = missing.length
      ? `, ${missing.length} no longer exist on the hub (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''})`
      : '';
    if (socket) {
      console.log(`[hub] back in sync after the WebSocket closed: ${roots.length} models loaded back in ${seconds(Date.now() - startedAt)}${gone}`);
    } else {
      console.log(
        `[hub] back in sync, ${seconds(Date.now() - this.lostAt)} after losing the hub: ${roots.length} models loaded back in ${seconds(Date.now() - startedAt)}${gone}`
      );
      this.lostAt = 0;
    }
    // a WebSocket closed meanwhile : its last push may be lost too
    if (this.socketResyncAgain) void this.socketResync();
  }

  /** after a WebSocket closed : the models in memory are loaded back (what differs), its last push may be lost */
  private async socketResync(): Promise<void> {
    if (this.closed || this.reopening) return;
    if (this.resyncing) {
      this.socketResyncAgain = true;
      return;
    }
    this.socketResyncAgain = false;
    await this.resync(this.generation, 'websocket');
  }

  /** a socket can carry this request : open, binary or text commands (the hub reads no JSON in a message) */
  private socketCarries(writer: CommandWriter | undefined): boolean {
    const socket = this.socket;
    return socket !== null && socket.ready && (writer === undefined || writer.format === 'binary');
  }

  /** the program may use a WebSocket with this hub : it announces one, nothing turned it off, answers in binary */
  private socketWanted(): boolean {
    return (
      FileSystem.websocket &&
      this.fs._websocket !== false &&
      FileSystem.answer_format === 'binary' &&
      this.fs._hub_has('websocket')
    );
  }

  /** ws:// or wss:// : the url of the long poll, the connector and the loads in the query (no header in a browser) */
  private socketUrl(): string {
    const params = [`connector=${encodeURIComponent(FileSystem.CONNECTOR)}`];
    if (!FileSystem.load_channel) params.push('loads=post');
    let url = getUrlPath(this.fs._protocol, this.fs._url, this.fs._port, `?${params.join('&')}`);
    if (!/^https?:/i.test(url)) {
      // a path on the origin of the page
      const base = typeof window !== 'undefined' && window.location ? window.location.href : undefined;
      url = new URL(url, base).href;
    }
    return url.replace(/^http/i, 'ws');
  }

  /**
   * Opens the WebSocket channel when the hub announces it and nothing holds it back : the long poll goes on until the
   * hub takes the session on the socket (tag 3).
   */
  private maybeOpenSocket(): void {
    if (this.closed || this.socket !== null || this.socketTimer !== null || this.reopening) return;
    const session = this.fs._session_num;
    if (!isOpenSession(session) || !this.socketWanted()) return;
    if (Date.now() < this.socketOffUntil || this.socketOffSession === session) return;
    const WebSocketClass = typeof globalThis !== 'undefined' ? (globalThis as any).WebSocket : undefined;
    if (typeof WebSocketClass !== 'function') {
      if (!this.socketUnavailableLogged) {
        this.socketUnavailableLogged = true;
        console.log('[hub] the hub offers a WebSocket channel, this program has no WebSocket (Node before 22): long poll');
      }
      return;
    }
    let url: string;
    let dispatcher: any;
    try {
      url = this.socketUrl();
      // wss with a client certificate (Node) : a dispatcher of undici holding it
      if (/^wss:/i.test(url)) dispatcher = hubWebSocketDispatcher(this.fs._tls_files());
    } catch (error) {
      return;
    }
    if (dispatcher === null) {
      if (!this.socketUnavailableLogged) {
        this.socketUnavailableLogged = true;
        console.log('[hub] no WebSocket with a client certificate in this Node: long poll');
      }
      return;
    }
    const socket: HubSocket = new HubSocket(WebSocketClass, url, String(session), dispatcher, {
      ready: (): void => this.onSocketReady(socket),
      end: (end: SocketEnd): void => this.onSocketEnd(socket, session, end),
    });
    this.socket = socket;
    socket.open();
  }

  private onSocketReady(socket: HubSocket): void {
    if (socket !== this.socket) return;
    this.socketsOpened++;
    this.socketFailures = 0;
    console.log(`[hub] channel over a WebSocket (${socket.url.replace(/\?.*$/, '')})`);
    // the long poll waiting is answered (empty) by the hub ; one that left as the socket took over waits 30 s for its
    // empty answer : given up after a while, a push it would bring was written before the socket took over
    const controller = this.pollController;
    if (controller) {
      setTimeout((): void => {
        if (this.pollController === controller && this.socket === socket && socket.ready) {
          this.pollTakenOver = controller;
          controller.abort();
        }
      }, POLL_TAKEOVER_GRACE);
    }
    // the changes waiting leave through it
    FileSystem._send_data_to_hub_debounced();
  }

  /**
   * The socket closed : the long poll takes over at once (pollChannel), the requests without an answer are sent again
   * by POST (sendQueuedData), the models are loaded back if a push may be lost, and the socket is opened again later.
   */
  private onSocketEnd(socket: HubSocket, session: unknown, end: SocketEnd): void {
    if (socket !== this.socket) return;
    this.socket = null;
    if (this.closed) return;
    if (end.ready) this.socketsClosed++;
    const what = `${end.code}${end.reason ? ` ${end.reason}` : ''}`;
    if (!end.opened) {
      // no 101 : the hub (or a proxy before it) refused the upgrade, or the network failed ; refused 3 times in a row
      // while the hub answers : given up for an hour (or until a new session), else tried again
      if (this.state === 'connected' && this.failingSince === 0 && ++this.socketFailures >= SOCKET_REFUSALS) {
        this.socketFailures = 0;
        this.socketOffUntil = Date.now() + SOCKET_REFUSED_FOR;
        console.warn(`[hub] the hub announces a WebSocket channel but the upgrade failed ${SOCKET_REFUSALS} times (${what}): long poll`);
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
        console.error(`[hub] the hub refused the session message of the WebSocket (${what}): long poll only`);
        if (end.ready) void this.socketResync();
        return;
      case 1009:
      case 1006:
        // a message over --websocket-message-mb (1 MB at least, not announced) : 1009, often lost (1006) as the hub
        // closes while the message is still being sent. A large request without an answer : from now on the
        // requests over 1 MB go by POST (harmless if the network was the cause)
        if (end.code === 1009 || end.largest >= SOCKET_LARGE) this.socketMax = Math.min(this.socketMax, SOCKET_LARGE);
        break;
    }
    if (end.ready) {
      console.warn(`[hub] the WebSocket closed (${what}): long poll, loading back what changed`);
      void this.socketResync();
    }
    this.retrySocket(socket, end);
  }

  /** the socket is opened again after 1 s, 2 s, 4 s ... 60 s ; open for a minute, the waits start again from 1 s */
  private retrySocket(socket: HubSocket, end: SocketEnd): void {
    const stable = end.ready && Date.now() - socket.readyAt >= SOCKET_STABLE;
    if (stable) this.socketDelay = 0;
    this.socketDelay = this.socketDelay ? Math.min(this.socketDelay * 2, SOCKET_RETRY_MAX) : SOCKET_RETRY_FIRST;
    const delay = this.socketDelay * (0.8 + Math.random() * 0.4);
    this.socketTimer = setTimeout((): void => {
      this.socketTimer = null;
      this.maybeOpenSocket();
    }, delay);
  }


  /** resolves, for each id, with false when the hub does not know it anymore */
  private loadBack(ids: number[]): Promise<boolean[]> {
    let commands = '';
    const loaded = ids.map(
      (id) =>
        new Promise<boolean>((resolve) => {
          const nb = FileSystem._nb_callbacks++;
          const check = this.check;
          FileSystem._callbacks[nb] = (model: Model, isError?: boolean | string): void => {
            delete FileSystem._callbacks[nb];
            if (check) safely(() => check.loaded(nb), 'checking the resync hashes');
            resolve(!isError && model != null);
          };
          const model = check ? FileSystem._models.get(id) : undefined;
          commands += check && model ? check.command(nb, model) : `l ${nb} ${id} `;
        })
    );
    this.pendingLoads += commands;
    FileSystem._send_data_to_hub_debounced();
    return Promise.all(loaded);
  }

  private sessionOpen(): Promise<void> {
    // parks the long poll for good
    if (this.closed) return new Promise((): void => undefined);
    if (isOpenSession(this.fs._session_num)) return Promise.resolve();
    return new Promise((resolve) => this.sessionWaiters.push(resolve));
  }

  private sessionOpened(changedMeanwhile?: number): void {
    this.sessionsOpened++;
    // the hub may have been replaced (its version is read again from its answers)
    this.commandsRefused = false;
    // the hub may have been replaced : an upgrade it refused is tried again, once per session
    if (this.socketOffUntil !== Infinity) this.socketOffUntil = 0;
    this.socketOffSession = undefined;
    const waiters = this.sessionWaiters;
    this.sessionWaiters = [];
    waiters.forEach((resolve) => resolve());
    // what was queued while no session was open leaves with this one
    this.undefer(changedMeanwhile);
    FileSystem._send_data_to_hub_debounced();
    this.maybeOpenSocket();
  }

  /**
   * The hub answers again : queues the last state of the models changed
   * meanwhile, then what the program asked meanwhile.
   */
  private undefer(changed: number = FileSystem._objects_to_send.size): void {
    if (!this.deferring) return;
    this.deferring = false;
    if (changed > 0) {
      console.log(`[hub] sending the last state of ${changed} models changed while the hub did not answer`);
    }
    // the changes are written when the request leaves, once the answer is applied : written here, before the
    // answer to the batch that created a model, a change to it had its temporary id
    this.fs._data_to_send += this.deferred;
    this.deferred = '';
    FileSystem._send_data_to_hub_debounced();
  }

  /** with auto_reconnect off, the connection gives up after _timeout_reconnect */
  private waitedTooLong(): boolean {
    return (
      !FileSystem.auto_reconnect &&
      this.failingSince > 0 &&
      Date.now() - this.failingSince > FileSystem._timeout_reconnect
    );
  }

  /**
   * The behaviour without reconnection : FileSystem.onConnectionError, whose
   * default handler exits the process in Node and asks to reload the page in
   * a browser.
   */
  private giveUp(code: number): void {
    this.close();
    FileSystem.onConnectionError(code);
  }

  /** grows the wait before the next attempt, returns it */
  private backOff(): number {
    this.retryDelay = Math.min(
      Math.max(500, FileSystem.reconnect_max_delay),
      this.retryDelay ? this.retryDelay * 2 : 500
    );
    // spread the attempts of the programs reconnecting to the same hub
    const delay = this.retryDelay * (0.8 + Math.random() * 0.4);
    this.retryAt = Date.now() + delay;
    this.scheduleRetry();
    return delay;
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.closed) return;
    this.retryTimer = setTimeout((): void => {
      this.retryTimer = null;
      FileSystem._send_data_to_hub_debounced();
    }, Math.max(0, this.retryAt - Date.now()));
  }

  /** records a failure, logs the first one of an outage then every LOG_INTERVAL */
  private noteFailure(error: any, what: string): void {
    // the requests close() aborts are no failure
    if (this.closed) return;
    this.deferring = true;
    const now = Date.now();
    this.lastError = { at: now, message: `${what}: ${describe(error)}` };
    const first = this.failingSince === 0;
    if (first) this.failingSince = now;
    if (!first && now - this.lastFailureLog < LOG_INTERVAL) return;
    this.lastFailureLog = now;
    const since = first ? '' : ` for ${seconds(now - this.failingSince)}`;
    const next = FileSystem.auto_reconnect ? ', retrying. The program keeps running with what it has in memory.' : '';
    console.error(`[hub] ${what} (${describe(error)})${since}${next}`);
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.since = Date.now();
    const status = this.getStatus();
    safely(() => FileSystem.onConnectionStateChange(status, this.fs), 'FileSystem.onConnectionStateChange');
  }

  /**
   * A POST of commands, or the long poll of a session (method get, the session in place of a body)
   */
  private async request(
    method: 'get' | 'post',
    sessionOrQuery: string | number,
    body: string | Uint8Array | undefined,
    timeout: number,
    contentType = 'text/plain',
    pollController?: AbortController,
    socketBody?: string | Uint8Array
  ): Promise<HubAnswer> {
    const fs = this.fs;
    // a request opening a session : the U and S commands (sendQueuedData, reopenSession)
    const opening = method === 'post' && fs._session_num === OPENING_SESSION;
    if (socketBody !== undefined && method === 'post' && !opening) {
      const socket = this.socket;
      if (socket !== null && socket.ready) {
        try {
          // the answers of the socket are binary
          return readAnswer(BINARY_CONTENT_TYPE, await socket.request(socketBody, timeout));
        } catch (error) {
          // too large for the budget of the hub for a message : sent by POST now
          if (!(error && (error as any).response && (error as any).response.status === 413)) throw error;
        }
      }
    }
    const controller = pollController || (typeof AbortController !== 'undefined' ? new AbortController() : undefined);
    if (controller) this.inFlight.add(controller);
    try {
      // the long poll gives its session in the X-Spinal-Session header, or in the URL (s=) to the hubs before 4.3.0
      // and from a page on another origin (see FileSystem._session_transport)
      const poll = method === 'get' ? fs._session_transport(sessionOrQuery) : undefined;
      const query = poll ? poll.query : String(sessionOrQuery);
      // the hub logs the old connectors (FileSystem.CONNECTOR). A page on another origin gives it, and the format of
      // the answer, in the URL : a header would need a CORS preflight, which the hubs before 4.2.14 refuse
      const inUrl = FileSystem._connector_in_url();
      const format = FileSystem.answer_format;
      const asks = format === 'binary' || format === 'json';
      const params: string[] = [];
      if (inUrl && method === 'post') params.push(`connector=${encodeURIComponent(FileSystem.CONNECTOR)}`);
      if (inUrl && asks) params.push(`answer=${format}`);
      // the data of the loads through the long poll (SpinalHub 4.4.0)
      const loadsInChannel = method === 'post' && fs._hub_loads_in_channel();
      if (inUrl && loadsInChannel) params.push('loads=channel');
      const url = getUrlPath(
        fs._protocol,
        fs._url,
        fs._port,
        params.length ? `${query}${query ? '&' : '?'}${params.join('&')}` : query
      );
      const askHeaders: { [name: string]: string } = asks && !inUrl ? { 'X-Spinal-Answer': format } : {};
      const config = {
        timeout,
        signal: controller?.signal,
        // the hub answers with javascript (before 4.4.0), or the format asked : read as bytes, never parsed by axios
        responseType: asks ? ('arraybuffer' as const) : ('text' as const),
      };
      const response =
        method === 'post'
          ? await fs._axiosInst.post<ArrayBuffer | string>(url, typeof body === 'string' ? body : exactBuffer(body), {
              ...config,
              headers: {
                'Content-Type': contentType,
                authorization: fs._accessToken,
                ...(inUrl ? {} : { 'X-Spinal-Connector': FileSystem.CONNECTOR }),
                ...(loadsInChannel && !inUrl ? { 'X-Spinal-Loads': 'channel' } : {}),
                ...askHeaders,
              },
            })
          : await fs._axiosInst.get<ArrayBuffer | string>(url, { ...config, headers: { ...poll.headers, ...askHeaders } });
      this.noteHubVersion(response.headers?.powerby);
      // the answer opening a session says whether the hub answers in the format asked (SpinalHub 4.4.0)
      if (opening) this.answersAsAsked = asks && fs._hub_reads_commands();
      const answer = readAnswer(response.headers?.['content-type'], response.data as any);
      if (typeof answer === 'string') this.checkJavaScriptAnswer(asks);
      return answer;
    } finally {
      if (controller) this.inFlight.delete(controller);
    }
  }
}

function kindOf(model: any): LocalState['kind'] {
  // Val, Str, Bool and the typed arrays
  if ('_data' in model) return 'value';
  if (typeof model.set_or_push === 'function') return 'items';
  if (model.data && 'value' in model.data) return 'pointer';
  return 'attributes';
}

/** the local state of a model, holding its sub models by reference */
function snapshot(model: any): LocalState {
  switch (kindOf(model)) {
    case 'value': {
      const value = model.get();
      return { kind: 'value', value: ArrayBuffer.isView(value) ? (value as any).slice() : value };
    }
    case 'items': {
      const items: Model[] = [];
      for (let i = 0; i < model.length; i++) items.push(model[i]);
      return { kind: 'items', items };
    }
    case 'pointer':
      return { kind: 'pointer', value: model.data.value, model: model.data.model };
    default: {
      const attributes: { [name: string]: Model } = {};
      for (const name of model._attribute_names) attributes[name] = model[name];
      return { kind: 'attributes', attributes };
    }
  }
}

/**
 * a short string telling a state from another : the sub models by their
 * instance (model_id), the same before and after the hub gives them an id
 */
function fingerprint(state: LocalState): string {
  switch (state.kind) {
    case 'value': {
      const value = state.value;
      if (ArrayBuffer.isView(value)) return `a${value.byteLength}:${hashBytes(value)}`;
      const text = `${typeof value}:${String(value)}`;
      return text.length <= 64 ? text : `h${text.length}:${hash(text)}`;
    }
    case 'items':
      return `i${state.items.length}:${hash(state.items.map((item) => item?.model_id).join(','))}`;
    case 'pointer':
      return `p${state.value}`;
    case 'attributes': {
      const names = Object.keys(state.attributes);
      return `o${names.length}:${hash(names.map((name) => `${name}=${state.attributes[name]?.model_id}`).join(','))}`;
    }
  }
}

/** fingerprint(snapshot(model)), without copying a typed array */
function fingerprintOf(model: any): string {
  if (kindOf(model) === 'value') {
    const value = model.get();
    if (ArrayBuffer.isView(value)) return fingerprint({ kind: 'value', value });
  }
  return fingerprint(snapshot(model));
}

function hashBytes(view: ArrayBufferView): string {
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
function hash(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

function rebase(tracked: Tracked, model: Model): void {
  tracked.base = snapshot(model);
  tracked.baseFingerprint = fingerprint(tracked.base);
  tracked.rebase = false;
  addKnown(tracked, tracked.baseFingerprint);
}

function addKnown(tracked: Tracked, known: string): void {
  // the newest last
  tracked.known.delete(known);
  tracked.known.add(known);
  if (tracked.known.size <= MAX_KNOWN) return;
  for (const oldest of tracked.known) {
    if (oldest === tracked.baseFingerprint) continue;
    tracked.known.delete(oldest);
    return;
  }
}

/**
 * the items of the hub (theirs), without the ones this program removed since
 * base, with the ones it added, each after the item before it in its list
 */
function mergeItems(base: Model[], mine: Model[], theirs: Model[]): Model[] {
  const inBase = new Set(base);
  const inMine = new Set(mine);
  const inTheirs = new Set(theirs);
  const kept = theirs.filter((item) => !inBase.has(item) || inMine.has(item));
  const keptSet = new Set(kept);
  // the items added by this program, by the item they follow (null : at the start)
  const added = new Map<Model | null, Model[]>();
  let previous: Model | null = null;
  for (const item of mine) {
    if (keptSet.has(item)) {
      previous = item;
      continue;
    }
    // removed by another program
    if (inBase.has(item) || inTheirs.has(item)) continue;
    const after = added.get(previous);
    if (after) after.push(item);
    else added.set(previous, [item]);
  }
  const result: Model[] = [...(added.get(null) || [])];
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

/** the attributes of the hub (theirs), with the ones this program added, replaced or removed since base */
function mergeAttributes(
  base: { [name: string]: Model },
  mine: { [name: string]: Model },
  theirs: { [name: string]: Model }
): { [name: string]: Model } {
  const result = { ...theirs };
  const names = new Set([...Object.keys(base), ...Object.keys(mine)]);
  for (const name of names) {
    // not changed by this program, or changed by another one too
    if (mine[name] === base[name] || theirs[name] !== base[name]) continue;
    if (mine[name] === undefined) delete result[name];
    else result[name] = mine[name];
  }
  return result;
}

/**
 * the state of the model is its value, its items, its pointer or its attributes (not a state of its own, like
 * the one of a TimeSeries)
 */
function hasPlainState(model: any): boolean {
  if (kindOf(model) !== 'attributes') return true;
  let proto = Object.getPrototypeOf(model);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, '_get_fs_data')) proto = Object.getPrototypeOf(proto);
  return !!proto && !!proto.constructor && proto.constructor._constructorName === 'Model';
}

/** a model the hub gave an id */
function isOnHub(model: Model): boolean {
  const sid = model._server_id;
  return typeof sid === 'number' && FileSystem._models.get(sid) === model;
}

/**
 * Puts a local state back, with the sub models it held. Done with the changes
 * signaled, so that it is sent to the hub again.
 */
function restoreState(model: any, state: LocalState): void {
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
function collectRoots(): number[] {
  const roots: number[] = [];
  FileSystem.forEachModel((model) => {
    if (model == null) return;
    const sid = model._server_id;
    if (typeof sid !== 'number' || FileSystem._models.get(sid) !== model) return;
    if (!hasParentOnHub(model)) roots.push(sid);
  });
  return roots;
}

function hasParentOnHub(model: Model): boolean {
  const par = model._par;
  for (const parent of Array.isArray(par) ? par : par !== undefined ? [par] : []) {
    if (
      parent &&
      typeof parent._server_id === 'number' &&
      FileSystem._models.get(parent._server_id) === parent
    ) {
      return true;
    }
  }
  return false;
}

function isOpenSession(session: unknown): boolean {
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
function exactBuffer(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

function classify(error: any): 'unreachable' | 'rejected' | 'malformed' | 'too_large' | 'hub_error' | 'http' {
  const status = error?.response?.status;
  if (!status) return 'unreachable';
  const data = String(error.response.data);
  if (status === 401 || status === 403) return 'rejected';
  // the hub answers the long poll of an unknown session with a 500 wrapping a 401
  if (/401 Unauthorized/.test(data)) return 'rejected';
  if (status === 400) return 'malformed';
  if (status === 413) return 'too_large';
  // the answer of the hub : a proxy that can't reach it answers its own 500
  if (status === 500 && /^An error occurred: 'internal error'/.test(data)) return 'hub_error';
  return 'http';
}

/** bytes of a request : a text is ascii but for the strings of the program (at most 3 bytes per character) */
function byteSize(body: string | Uint8Array, limit: number): number {
  if (typeof body !== 'string') return body.length;
  if (body.length * 3 <= limit) return body.length;
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(body).length;
  return body.length * 3;
}

/** the batch opening a session starts with "U user password" : the password stays out of the logs */
function hidePassword(body: string): string {
  return body.replace(/^U (\S+) \S+ /, 'U $1 *** ');
}

function describe(error: any): string {
  const status = error?.response?.status;
  if (status) {
    // the reason the hub gives for a malformed request, not the html page of a proxy
    const data = String(error.response.data);
    return status === 400 && data.length < 200 && !/</.test(data) ? `HTTP 400 ${data}` : `HTTP ${status}`;
  }
  if (isTimeout(error)) return 'timeout';
  return error?.code || error?.message || String(error);
}

function isTimeout(error: any): boolean {
  return !error?.response && (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT');
}

function kb(length: number): string {
  return `${(length / 1000).toFixed(1)} KB`;
}

// number of arguments of each command, in their order in the body
const ARGUMENTS: { [command: string]: number } = {
  C: 2, N: 2, L: 2, U: 2, R: 2, T: 2, l: 2, r: 2, h: 4, s: 1, S: 1, E: 0,
};

/** the loads of a batch the hub refused fail */
function failLoads(batch: string): void {
  for (const nb of loadCallbacks(batch)) {
    const callback = FileSystem._callbacks[nb];
    if (typeof callback === 'function') safely(() => callback(undefined, true), 'a load callback');
  }
}

/** the callbacks of the loads of a batch : L n path, l n id, r id n */
function loadCallbacks(batch: string): number[] {
  const words = batch.split(' ');
  const callbacks: number[] = [];
  for (let i = 0; i < words.length; ) {
    const word = words[i];
    if (!Object.prototype.hasOwnProperty.call(ARGUMENTS, word)) {
      i++;
      continue;
    }
    if (word === 'L' || word === 'l') callbacks.push(Number(words[i + 1]));
    else if (word === 'r') callbacks.push(Number(words[i + 2]));
    i += 1 + ARGUMENTS[word];
  }
  return callbacks;
}

/** a model whose creation the hub refused : it gets a new temporary id, and an N, when written next */
function forget(model: Model): void {
  const tmp = model._server_id;
  if (tmp == null || !(tmp & 3) || FileSystem._tmp_objects[tmp] !== model) return;
  delete FileSystem._tmp_objects[tmp];
  delete FileSystem._ptr_to_update[tmp];
  delete FileSystem._files_to_upload[tmp];
  model._server_id = undefined;
}

function safely(fn: () => void, what: string): void {
  try {
    fn();
  } catch (error) {
    console.error(`[hub] error in ${what}`, error);
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
