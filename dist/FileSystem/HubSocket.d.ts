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
/** the code of the error of a request whose answer the socket will never bring : sent again by POST */
export declare const SOCKET_LOST = "SPINAL_SOCKET_LOST";
/** the socket closed before the answer of a request */
export declare function isSocketLost(error: any): boolean;
export declare class HubSocket {
    private readonly WebSocketClass;
    readonly url: string;
    private readonly session;
    private readonly dispatcher;
    private readonly events;
    /** the hub took the session : the pushes come here, requests may be sent */
    ready: boolean;
    /** when it became ready */
    readyAt: number;
    private ws;
    private opened;
    private ended;
    private readonly pending;
    private readonly pushes;
    private waiter;
    private readyTimer;
    private idleTimer;
    private lastFrameAt;
    private checking;
    /**
     * @param WebSocketClass the WebSocket of the browser or of Node (22 and later)
     * @param url ws:// or wss:// .../sceen/_?connector=...
     * @param session the session of the long poll, opened by a POST
     * @param dispatcher Node : the undici dispatcher with the client certificate (wss), undefined : the default one
     */
    constructor(WebSocketClass: any, url: string, session: string, dispatcher: any, events: {
        ready: () => void;
        end: (end: SocketEnd) => void;
    });
    open(): void;
    /**
     * Sends a request : resolves with its answer (a binary answer, possibly empty), rejects with its refusal (as an
     * HTTP error : response.status 400, 413 or 500) or with SOCKET_LOST when the socket closes first. A request not
     * answered within timeout ms (0 : no limit) closes the socket.
     */
    request(body: string | Uint8Array, timeout: number): Promise<Uint8Array>;
    /** the next push of the hub, in order ; null once the socket closed and every push it brought was taken */
    nextPush(): Promise<Uint8Array | null>;
    /** closes the socket now : its requests without an answer fail (SOCKET_LOST), the pushes taken stay to be read */
    close(code?: number, reason?: string): void;
    private frame;
    /**
     * A connection dead without a close (a NAT or a proxy that forgot it) brings nothing and never closes : after
     * FileSystem.websocket_idle_check ms without a frame, an empty request ; no answer within
     * websocket_check_timeout and the socket is closed.
     */
    private watchIdle;
    private finish;
}
