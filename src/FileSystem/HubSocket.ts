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

import { FileSystem } from './FileSystem';

/**
 * The channel of a session over a WebSocket (SpinalHub 4.6 alpha, `--websocket on`, docs/feature-websocket.md of the
 * hub) : one socket carries the pushes of the hub and the requests of the program, next to the long poll and the
 * POSTs, which take over whenever it closes (HubConnection).
 *
 * - opening : GET /sceen/_ upgraded, then the text frame `s <session>` ; the hub answers the frame tag 3 (ready)
 * - frames of the hub (binary, tag then payload) : 0 a push (a binary answer, as the long poll's), 1 the answer of
 *   the oldest request, 2 its refusal (`400 why`, `413 why`, `500 internal error`), 3 ready
 * - requests : the body of a POST without the session (the socket is bound to it), binary commands in a binary
 *   frame, text commands in a text frame ; answered in order
 */

/** how a socket ended */
export interface SocketEnd {
  /** the close code (1006 : no close frame, the connection dropped or the upgrade failed) */
  code: number;
  reason: string;
  /** the upgrade succeeded (101) */
  opened: boolean;
  /** the hub took the session (tag 3) */
  ready: boolean;
  /** the largest request without an answer when it closed (a 1009 : over the limit of the hub) */
  largest: number;
}

interface Pending {
  resolve: (answer: Uint8Array) => void;
  reject: (error: any) => void;
  size: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** the code of the error of a request whose answer the socket will never bring : sent again by POST */
export const SOCKET_LOST = 'SPINAL_SOCKET_LOST';

/** the socket closed before the answer of a request */
export function isSocketLost(error: any): boolean {
  return !!error && error.code === SOCKET_LOST;
}

// ms the upgrade and the session message may take before the socket is given up (no 101 within 10 s : refused)
const READY_TIMEOUT = 10000;

export class HubSocket {
  /** the hub took the session : the pushes come here, requests may be sent */
  ready = false;
  /** when it became ready */
  readyAt = 0;
  private ws: any = null;
  private opened = false;
  private ended = false;
  private readonly pending: Pending[] = [];
  private readonly pushes: Uint8Array[] = [];
  private waiter: ((push: Uint8Array | null) => void) | null = null;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setInterval> | undefined;
  private lastFrameAt = 0;
  private checking = false;

  /**
   * @param WebSocketClass the WebSocket of the browser or of Node (22 and later)
   * @param url ws:// or wss:// .../sceen/_?connector=...
   * @param session the session of the long poll, opened by a POST
   * @param dispatcher Node : the undici dispatcher with the client certificate (wss), undefined : the default one
   */
  constructor(
    private readonly WebSocketClass: any,
    readonly url: string,
    private readonly session: string,
    private readonly dispatcher: any,
    private readonly events: { ready: () => void; end: (end: SocketEnd) => void }
  ) {}

  open(): void {
    try {
      this.ws = this.dispatcher ? new this.WebSocketClass(this.url, { dispatcher: this.dispatcher }) : new this.WebSocketClass(this.url);
    } catch (error) {
      // a url the WebSocket refuses : as a refused upgrade
      setTimeout((): void => this.finish(1006, describeError(error)), 0);
      return;
    }
    const ws = this.ws;
    ws.binaryType = 'arraybuffer';
    this.readyTimer = setTimeout((): void => this.close(4000, this.opened ? 'no ready frame' : 'no upgrade'), READY_TIMEOUT);
    ws.onopen = (): void => {
      if (this.ended) return;
      this.opened = true;
      this.lastFrameAt = Date.now();
      ws.send(`s ${this.session}`);
    };
    ws.onmessage = (event: { data: any }): void => {
      if (!this.ended) this.frame(event.data);
    };
    // a close event follows
    ws.onerror = (): void => undefined;
    ws.onclose = (event: { code?: number; reason?: string }): void => {
      this.finish(event && typeof event.code === 'number' ? event.code : 1006, event && event.reason ? String(event.reason) : '');
    };
  }

  /**
   * Sends a request : resolves with its answer (a binary answer, possibly empty), rejects with its refusal (as an
   * HTTP error : response.status 400, 413 or 500) or with SOCKET_LOST when the socket closes first. A request not
   * answered within timeout ms (0 : no limit) closes the socket.
   */
  request(body: string | Uint8Array, timeout: number): Promise<Uint8Array> {
    if (!this.ready || this.ended) return Promise.reject(lostError('the WebSocket is not open'));
    const size = typeof body === 'string' ? body.length : body.length;
    return new Promise((resolve, reject) => {
      const entry: Pending = { resolve, reject, size, timer: undefined };
      if (timeout > 0) {
        entry.timer = setTimeout((): void => this.close(4000, `no answer within ${Math.round(timeout / 1000)} s`), timeout);
      }
      this.pending.push(entry);
      try {
        this.ws.send(body);
      } catch (error) {
        this.close(4000, `send failed: ${describeError(error)}`);
      }
    });
  }

  /** the next push of the hub, in order ; null once the socket closed and every push it brought was taken */
  nextPush(): Promise<Uint8Array | null> {
    if (this.pushes.length > 0) return Promise.resolve(this.pushes.shift() as Uint8Array);
    if (this.ended) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  /** closes the socket now : its requests without an answer fail (SOCKET_LOST), the pushes taken stay to be read */
  close(code: number = 1000, reason: string = ''): void {
    const ws = this.ws;
    this.finish(code, reason);
    if (!ws) return;
    try {
      ws.close(code, reason.slice(0, 120));
    } catch (error) {
      try {
        ws.close();
      } catch (e) {
        // closed already
      }
    }
  }

  private frame(data: any): void {
    // every frame of the hub is binary
    if (typeof data === 'string') return;
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length === 0) return;
    this.lastFrameAt = Date.now();
    const payload = bytes.subarray(1);
    switch (bytes[0]) {
      case 3:
        if (this.ready) return;
        this.ready = true;
        this.readyAt = Date.now();
        clearTimeout(this.readyTimer);
        this.watchIdle();
        this.events.ready();
        return;
      case 0:
        if (this.waiter) {
          const waiter = this.waiter;
          this.waiter = null;
          waiter(payload);
        } else {
          this.pushes.push(payload);
        }
        return;
      case 1:
      case 2: {
        const entry = this.pending.shift();
        if (!entry) return;
        if (entry.timer) clearTimeout(entry.timer);
        if (bytes[0] === 1) entry.resolve(payload);
        else entry.reject(refusal(utf8(payload)));
        return;
      }
      default:
        return;
    }
  }

  /**
   * A connection dead without a close (a NAT or a proxy that forgot it) brings nothing and never closes : after
   * FileSystem.websocket_idle_check ms without a frame, an empty request ; no answer within
   * websocket_check_timeout and the socket is closed.
   */
  private watchIdle(): void {
    const every = Math.max(1000, Math.min(30000, FileSystem.websocket_idle_check / 2));
    this.idleTimer = setInterval((): void => {
      if (this.ended || this.checking || FileSystem.websocket_idle_check <= 0) return;
      if (Date.now() - this.lastFrameAt < FileSystem.websocket_idle_check) return;
      this.checking = true;
      this.request('E ', FileSystem.websocket_check_timeout).then(
        (): void => {
          this.checking = false;
        },
        (): void => {
          this.checking = false;
        }
      );
    }, every);
    // the socket keeps a Node process running, not this timer
    if (this.idleTimer && typeof (this.idleTimer as any).unref === 'function') (this.idleTimer as any).unref();
  }

  private finish(code: number, reason: string): void {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.readyTimer);
    if (this.idleTimer) clearInterval(this.idleTimer);
    let largest = 0;
    const pending = this.pending.splice(0, this.pending.length);
    for (const entry of pending) {
      if (entry.timer) clearTimeout(entry.timer);
      largest = Math.max(largest, entry.size);
      entry.reject(lostError(`the WebSocket closed (${code}${reason ? ` ${reason}` : ''}) before the answer`));
    }
    if (this.waiter) {
      const waiter = this.waiter;
      this.waiter = null;
      waiter(null);
    }
    const ws = this.ws;
    if (ws) {
      ws.onmessage = null;
      ws.onopen = null;
    }
    const wasReady = this.ready;
    this.ready = false;
    this.events.end({ code, reason, opened: this.opened, ready: wasReady, largest });
  }
}

function lostError(message: string): Error {
  return Object.assign(new Error(message), { code: SOCKET_LOST });
}

/** a frame tag 2 as the error of a POST : what HubConnection classifies (malformed, too_large, hub_error) */
function refusal(text: string): Error {
  const match = /^(\d{3})\s*([\s\S]*)$/.exec(text);
  const status = match ? Number(match[1]) : 500;
  const why = match ? match[2] : text;
  // the 500 of a command that failed on the hub, as the hub answers it to a POST
  const data = status === 500 ? "An error occurred: 'internal error'" : why;
  return Object.assign(new Error(`HTTP ${status} ${why}`.trim()), { response: { status, data, headers: {} } });
}

function utf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
  let text = '';
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return text;
}

function describeError(error: any): string {
  return (error && (error.message || error.code)) || String(error);
}
