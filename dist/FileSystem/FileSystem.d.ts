import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { IFsData } from '../interfaces/IFsData';
import type { IOptionFileSystemWithSessionId, IOptionFileSystemWithUser } from '../interfaces/IOptionFilesystem';
import type { SpinalLoadCallBack } from '../interfaces/SpinalLoadCallBack';
import type { Model } from '../Models/Model';
import { Directory } from './Models/Directory';
import type { Path } from './Models/Path';
import type { RightsItem } from './Models/RightsItem';
import { HubConnection } from './HubConnection';
import { ModelTable } from './ModelTable';
import { type AnswerFormat, type HubAnswer } from './HubAnswer';
import { type RequestFormat } from './HubCommands';
import { AxiosInstance } from 'axios';
import { type IHubTlsOptions } from '../Utils/hubTls';
/**
 * intance of the connection to an server
 * @export
 * @class FileSystem
 */
export declare class FileSystem {
    static _constructorName: string;
    /**
     *  set to true to get warning for creating unknown Model type
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static debug: boolean;
    /**
     * if true, print the IO with the server
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static _disp: boolean;
    /**
     * @private
     * @static
     * @type {NewAlertMsg}
     * @memberof FileSystem
     */
    private static popup;
    /**
     * @private
     * @static
     * @type {number}
     * @memberof FileSystem
     */
    private static _cur_tmp_server_id;
    /**
     * if true, eval server response.
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static _sig_server: boolean;
    /**
     * @deprecated
     * @readonly
     * @static
     * @type {(string | number)}
     * @memberof FileSystem
     */
    static readonly _userid: string | number;
    /**
     * with auto_reconnect off, ms without an answer of the hub before giving up
     * @static
     * @type {number}
     * @default 30000
     * @memberof FileSystem
     */
    static _timeout_reconnect: number;
    /**
     * when the hub restarts or stops answering, keep the connection : retry, and
     * open a new session when the hub forgot the previous one. When false, the
     * connection gives up (see onConnectionError) like before.
     * @static
     * @type {boolean}
     * @default true
     * @memberof FileSystem
     */
    static auto_reconnect: boolean;
    /**
     * ms a long poll may stay unanswered before the hub is considered
     * unreachable, the hub answers them every 30s
     * @static
     * @type {number}
     * @default 120000
     * @memberof FileSystem
     */
    static poll_timeout: number;
    /**
     * the format the hub answers with (SpinalHub 4.4.0 and later; an older hub answers JavaScript, run as before) :
     * binary (the default, the smallest and fastest to apply), json (to read the answers while debugging, in the
     * network tab of a browser), javascript (the answers of the hubs before 4.4.0, run with eval)
     * @static
     * @type {AnswerFormat}
     * @default 'binary'
     * @memberof FileSystem
     */
    static answer_format: AnswerFormat;
    /**
     * Refuses every answer of the hub in JavaScript (the answers of the hubs before 4.4.0, run with eval) : only the
     * binary and JSON answers of SpinalHub 4.4.0 and later are applied. A hub (or a man in the middle of a plain HTTP
     * connection) can then no longer make the program run code. Off by default : most hubs still answer JavaScript.
     * In Node, the environment variable SPINAL_STRICT_ANSWERS=1 turns it on.
     *
     * Off, a JavaScript answer is still refused when the connector asked for binary or JSON (answer_format) and the
     * hub said, in the answer opening the session, that it answers them (SpinalHub 4.4.0 and later).
     * @static
     * @type {boolean}
     * @default false (true with SPINAL_STRICT_ANSWERS=1)
     * @memberof FileSystem
     */
    static strict_answers: boolean;
    /**
     * the format of the requests to the hubs that read it (SpinalHub 4.4.0 and later; text to the others) : binary
     * (the default, the smallest and fastest to write), json (readable in the network tab while debugging), text
     * @static
     * @type {RequestFormat}
     * @default 'binary'
     * @memberof FileSystem
     */
    static request_format: RequestFormat;
    /**
     * the data of the loads comes through the long poll, in chunks, each callback after its whole subtree (SpinalHub
     * 4.4.0 and later): a request is answered at once whatever it loads, the next ones do not wait behind a big load.
     * false: in the answer of the request, as with the older hubs
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static load_channel: boolean;
    /**
     * ms a request sending data may stay unanswered, 0 to wait forever
     * @static
     * @type {number}
     * @default 600000
     * @memberof FileSystem
     */
    static send_timeout: number;
    /**
     * failed attempts in a row before the upload or the download of the file of a Path gives up (an attempt that
     * moved data starts a new count for a download)
     * @static
     * @type {number}
     * @default 8
     * @memberof FileSystem
     */
    static transfer_retries: number;
    /**
     * ms an upload or a download of a file may go without moving a byte before it is stopped and tried again, 0 to
     * wait forever
     * @static
     * @type {number}
     * @default 60000
     * @memberof FileSystem
     */
    static transfer_stall_timeout: number;
    /**
     * while the file of a Path is sent, path.remaining is updated at most every upload_progress_interval ms (each
     * update is a change sent to the hub), 0 to set it only once the upload is done
     * @static
     * @type {number}
     * @default 1000
     * @memberof FileSystem
     */
    static upload_progress_interval: number;
    /**
     * longest wait, in ms, between two attempts to reach the hub
     * @static
     * @type {number}
     * @default 10000
     * @memberof FileSystem
     */
    static reconnect_max_delay: number;
    /**
     * number of models loaded back per request once a new session is open
     * @static
     * @type {number}
     * @default 1000
     * @memberof FileSystem
     */
    static resync_batch_size: number;
    /**
     * the resync hashes (SpinalHub 4.4.0, docs/feature-resync-hashes.md). 'check': the models are loaded back in full
     * as with 'off', each with the hashes of its branches; the hub says which branches it has the same, and once the
     * load is applied the connector checks those were unchanged, then logs what loading only the others would have
     * saved and any miss (getStatus().lastResync.check). 'on': the hub does not send the branches it has the same, it
     * only follows them (it sends their later changes); a hub without the hashes loads in full. In Node, the
     * environment variable SPINAL_RESYNC_HASHES sets it.
     * @static
     * @type {('off' | 'check' | 'on')}
     * @default 'off'
     * @memberof FileSystem
     */
    static resync_hashes: 'off' | 'check' | 'on';
    /**
     * the resync hashes: a hash is sent for the root and for every model holding at least this many models
     * @static
     * @type {number}
     * @default 32
     * @memberof FileSystem
     */
    static resync_hash_branch: number;
    /**
     * ms : the models a program changed during the last replay_window before the
     * hub restarted are sent again where the hub lost the change (a restarting
     * hub drops the changes it acknowledged during its last seconds), merged with
     * the changes the other programs made since. 0 disables it.
     * @static
     * @type {number}
     * @default 10000
     * @memberof FileSystem
     */
    static replay_window: number;
    /**
     * in a browser, the tab asks before it closes (or reloads, or leaves the page) while a change is not saved
     * on the hub yet : a changed model not sent, a batch of changes not answered, a file being uploaded. The
     * browser shows its own message. false : never ask
     * @static
     * @type {boolean}
     * @default true
     * @memberof FileSystem
     */
    static confirm_close: boolean;
    /**
     * Node : the client certificate (and its key) the connections to the hub present, and the authorities the
     * certificate of the hub is checked against, as PEM files : for a hub with native TLS asking for one
     * (`--tls-client-cert optional|required`). Used by every connection that has none of its own (spinalCore.connect
     * options) and by the account commands (auth, createSession, SpinalUserManager). Undefined : SPINAL_TLS_CERT,
     * SPINAL_TLS_KEY, SPINAL_TLS_CA (and SPINAL_TLS_PASSPHRASE) from the environment, if set. The files are read
     * again when they change (see tls_check_interval). Browsers present their own certificates : not used there.
     * @static
     * @type {(IHubTlsOptions | undefined)}
     */
    static tls: IHubTlsOptions | undefined;
    /**
     * ms between two checks of the TLS files (their date) : a renewed certificate is used by the next connections
     * @static
     * @default 1000
     */
    static tls_check_interval: number;
    /**
     * the channel of the session over a WebSocket, when the hub announces it (PowerBy `websocket`, SpinalHub 4.6
     * alpha with `--websocket on`) and the program has a WebSocket (browsers, Node 22 and later) : the pushes and the
     * requests sending changes go through it, the long poll takes over whenever it closes. false (or
     * SPINAL_WEBSOCKET=0 in the environment, Node) : the long poll only, as before.
     * @static
     * @default true
     */
    static websocket: boolean;
    /**
     * bytes a request sent through the WebSocket may have at most : a bigger one goes by POST. Under the
     * `--websocket-message-mb` of the hub (16 MB by default ; a bigger message closes the socket)
     * @static
     * @default 15000000
     */
    static websocket_message_max: number;
    /**
     * ms without any frame of the hub on the WebSocket before the connector checks it with an empty request : no
     * answer within websocket_check_timeout and the socket is closed, the long poll takes over (a connection
     * dead without a close : a NAT or a proxy that forgot it)
     * @static
     * @default 60000
     */
    static websocket_idle_check: number;
    static websocket_check_timeout: number;
    static _uploads_in_flight: number;
    private static _close_watched;
    /**
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static is_cordova: boolean;
    /**
     * data are sent after a timeout (and are concatened before)
     * @static
     * @type Map<number, Model>
     * @memberof FileSystem
     */
    static _objects_to_send: Map<number, Model>;
    /**
     * functions to be called after an answer
     * @static
     * @type {number}
     * @memberof FileSystem
     */
    static _nb_callbacks: number;
    /**
     * @static
     * @type {{ [id: number]: SpinalLoadCallBack<Model> }}
     * @memberof FileSystem
     */
    static _callbacks: {
        [id: number]: SpinalLoadCallBack<Model>;
    };
    /** the range / figures commands of time series waiting for their answer (SpinalHub docs/feature-timeseries.md) */
    static _series_callbacks: Map<number, (values: any[], more: boolean, error: boolean) => void>;
    /** the answer to a range of a time series (also called by the JavaScript answers) */
    static _ts_values(cb: number, more: boolean, values: (number | string)[]): void;
    /** the answer to the figures of a time series (also called by the JavaScript answers) */
    static _ts_figures(cb: number, values: number[]): void;
    /** the answer to a range of a text series: (date or ms, text) flat (also called by the JavaScript answers) */
    static _ts_texts(cb: number, more: boolean, values: (number | string)[]): void;
    /**
     * @static
     * @type {[string, SpinalLoadCallBack<Model>][]}
     * @memberof FileSystem
     */
    static _type_callbacks: [string, SpinalLoadCallBack<Model>][];
    /**
     * number of instances of FileSystem
     * @private
     * @static
     * @type {number}
     * @memberof FileSystem
     */
    private static _nb_insts;
    /**
     * @private
     * @static
     * @type {{ [idInstance: number]: FileSystem }}
     * @memberof FileSystem
     */
    private static _insts;
    /**
     * ref to Path waiting to be registered before sending data
     * @static
     * @type {{ [key: number]: Path }}
     * @memberof FileSystem
     */
    static _files_to_upload: {
        [key: number]: Path;
    };
    /**
     * Ptr objects that need an update, associated with FileSystem_tmp_objects
     * @static
     * @type {{ [key: number]: Model }}
     * @memberof FileSystem
     */
    static _ptr_to_update: {
        [key: number]: Model;
    };
    /**
     * objects waiting for a real _server_id
     * @static
     * @type {{ [key: number]: Model }}
     * @memberof FileSystem
     */
    static _tmp_objects: {
        [key: number]: Model;
    };
    /**
     * _server_id -> model, for the code of the connector. Holds more than 2^23
     * models, which an object or a Map can't
     * @static
     * @type {ModelTable}
     * @memberof FileSystem
     */
    static _models: ModelTable;
    /**
     * _server_id -> object : FileSystem._models seen as an object, for the
     * programs and the answers of the hub. Object.keys and for...in on it can't
     * go past 2^23 models, use FileSystem.forEachModel
     * @static
     * @type {{ [key: number]: Model }}
     * @memberof FileSystem
     */
    static _objects: {
        [key: number]: Model;
    };
    /**
     * @private
     * @type {string}
     * @memberof FileSystem
     */
    _url: string;
    /**
     * @private
     * @type {(string | number)}
     * @memberof FileSystem
     */
    _port: string | number;
    /**
     * @type {string}
     * @memberof FileSystem
     */
    _home_dir: string;
    /**
     * @private
     * @type {string}
     * @memberof FileSystem
     */
    _accessToken: string;
    /**
     * @static
     * @type {string}
     * @memberof FileSystem
     */
    static url_com: string;
    /**
     * @static
     * @type {string}
     * @memberof FileSystem
     */
    static url_upload: string;
    /**
     * conector type : Browser or Node
     * @static
     * @type {('Node' | 'Browser')}
     * @memberof FileSystem
     */
    static CONNECTOR_TYPE: 'Node' | 'Browser';
    _protocol: string;
    _data_to_send: string;
    private _waiting_shares;
    _session_num: number;
    /** the version of the hub [major, minor, patch], from the PowerBy header of its answers, null until known */
    _hub_version: number[] | null;
    /** the features the hub names in PowerBy, in parentheses after its version ("SpinalHub v4.4.0 (resync-hashes)") */
    _hub_features: string[];
    _num_inst: number;
    static _in_mk_chan_eval: boolean;
    _axiosInst: AxiosInstance;
    /** the TLS files of this connection (spinalCore.connect options), else FileSystem.tls / the environment */
    _tls: IHubTlsOptions | undefined;
    /** false : no WebSocket for this connection (spinalCore.connect options), whatever FileSystem.websocket */
    _websocket: boolean | undefined;
    /**
     * the connection to the hub : sending, long poll, reconnection
     * @type {HubConnection}
     * @memberof FileSystem
     */
    _hub: HubConnection;
    static _sending_data: boolean;
    static _XMLHttpRequest: any;
    /**
     * debounce from set
     * @static
     * @memberof FileSystem
     */
    static _have_model_changed_debounced: import("lodash").DebouncedFunc<typeof FileSystem._model_changed_func>;
    /**
     * debounce from send
     * @static
     * @memberof FileSystem
     */
    static _send_data_to_hub_debounced: import("lodash").DebouncedFunc<typeof FileSystem._send_data_to_hub_func>;
    /**
     * number of changed models a request sends at most ; the size (max_batch_size) usually comes first
     * @static
     * @default Infinity
     * @memberof FileSystem
     */
    static send_model_limit: number;
    /**
     * A local push / remove on a list, and an add on a Val, go to the hub as such (SpinalHub 4.5.0, docs/feature-merge-ops.md):
     * two programs appending to the same list at once keep both items, two adding 1 to a value give 2. Off: the
     * whole list or value is written, as before (the last writer wins). Only with binary or JSON requests, and hubs
     * naming 'list-ops' / 'add'.
     * @static
     * @default true
     */
    static merge_ops: boolean;
    /**
     * length (in characters, the commands are ascii) a request sending data aims at. Once reached, the
     * changed models left wait for the next request, and so do the new models of a container : created first,
     * the container is written once they all have their id. A bigger request takes longer to send, to run and
     * to answer, and a proxy may refuse it (nginx accepts 1 MB by default) ; a single value or list bigger
     * than that is sent whole.
     * @static
     * @default 1000000
     * @memberof FileSystem
     */
    static max_batch_size: number;
    /**
     * the connector, given to the hub with each request sending data : the hub (4.2.14 and later) logs the ones
     * older than it expects. In the X-Spinal-Connector header, or in the URL (connector parameter) when the hub is
     * on another origin than the page (see _connector_in_url)
     * @static
     * @memberof FileSystem
     */
    static readonly CONNECTOR: string;
    /**
     * the page is not on the origin of the hub (a cordova app, an absolute url_com) : a header would need a CORS
     * preflight, which the hubs before 4.2.14 refuse, the connector goes in the URL
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    /**
     * the hub knows the X-Spinal-Session header (4.3.0 and later) : the session stays out of the URLs, and out of the
     * logs of the proxies
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    /** the hub runs binary and JSON requests (SpinalHub 4.4.0, from PowerBy) */
    _hub_reads_commands(): boolean;
    /** the hub sends the data of the loads through the long poll when asked (SpinalHub 4.4.0) */
    _hub_loads_in_channel(): boolean;
    /** the hub answers the load if different (H) with the branches it has the same */
    _hub_has_resync_hashes(): boolean;
    /**
     * the hub names this feature in PowerBy: 'resync-chunks' (H with chunks of lists), 'list-ops' (A and X: append to a
     * list, remove from it), 'add' (I: add to a value), SpinalHub 4.5.0
     */
    _hub_has(feature: string): boolean;
    _hub_reads_session_header(): boolean;
    /**
     * How a request of /sceen/_ gives its session : the X-Spinal-Session header, and the s= parameter for the hubs
     * before 4.3.0 (or a hub whose version is not known yet). A page on another origin than the hub gives it in the URL
     * only : a header would need a CORS preflight, which the hubs before 4.2.14 refuse.
     *
     * The file of a Path (kind 'file', GET ?u=) never gets s= from a hub before 4.3.0 : they take any GET with s= for a
     * long poll, which answered the channel instead of the file and took the pushes of the session. They check no
     * session on files anyway.
     * @param {(number | string)} session
     * @param {string} [params] the other parameters of the URL (u=12, p=12)
     * @param {('poll' | 'put' | 'file')} [kind]
     * @return {*}  {{ query: string; headers: { [name: string]: string } }}
     * @memberof FileSystem
     */
    _session_transport(session: number | string, params?: string, kind?: 'poll' | 'put' | 'file'): {
        query: string;
        headers: {
            [name: string]: string;
        };
    };
    static _connector_in_url(): boolean;
    /**
     * max time (ms) send_data_eval waits for a referenced server_id to
     * materialise before giving up, so a never-arriving object can neither leak
     * its polling timer nor hang the awaiting callback forever.
     * @static
     * @memberof FileSystem
     */
    static _callback_wait_timeout: number;
    /**
     * keep-alive agents (Node only) so the TCP connection to the hub is reused
     * across the debounced write POSTs and the long-poll GETs instead of paying
     * a new handshake each time.
     * @static
     */
    static _httpAgent: any;
    static _httpsAgent: any;
    /**
     * Creates an instance of FileSystem.
     * @param {IOptionFileSystemWithSessionId} {
     *     protocol,
     *     url,
     *     port,
     *     home_dir,
     *     sessionId,
     *     accessToken,
     *   }
     * @memberof FileSystem
     */
    constructor({ protocol, url, port, home_dir, sessionId, accessToken, }: IOptionFileSystemWithSessionId);
    /**
     * Creates an instance of FileSystem.
     * @param {IOptionFileSystemWithUser} {
     *     protocol,
     *     url,
     *     port,
     *     userid,
     *     password,
     *     home_dir,
     *     accessToken,
     *   }
     * @memberof FileSystem
     */
    constructor({ protocol, url, port, userid, password, home_dir, accessToken, }: IOptionFileSystemWithUser);
    /**
     * the https.Agent of the requests of this connection (Node) : keep-alive, with the client certificate and the
     * authorities of its TLS files (read again when they change). Throws when its TLS files can't be read.
     */
    _https_agent(): any;
    /** the TLS files of this connection : its own, else FileSystem.tls, else the environment */
    _tls_files(): IHubTlsOptions | undefined;
    /**
     * Build (once) the Node http/https keep-alive agents. In the browser axios
     * ignores these, so we return nothing there.
     * @private
     * @static
     * @return {{ httpAgent?: any; httpsAgent?: any }}
     * @memberof FileSystem
     */
    private static _get_keep_alive_agents;
    /**
     * the state of the connection to the hub
     * @return {*}  {IConnectionStatus}
     * @memberof FileSystem
     */
    getConnectionStatus(): IConnectionStatus;
    /**
     * stops the connection : no request leaves anymore
     * @memberof FileSystem
     */
    close(): void;
    /**
     * true while a change is not saved on the hub yet : a changed model not sent, a batch of changes the hub
     * has not answered (it waits to be sent again while the hub does not answer), a file being uploaded.
     * False when no connection is open : nothing can be sent anymore
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    static hasPendingChanges(): boolean;
    /** in a browser, once : the tab asks before closing while changes are not saved (confirm_close) */
    private static _watch_close;
    /**
     * the beforeunload handler : asks the browser to confirm while changes are not saved, and sends what
     * waits for the debounce right away, so that it may be saved while the browser asks
     * @static
     * @param {{ preventDefault?: () => void; returnValue?: any }} event
     * @return {*}  {boolean} true when the browser is asked to confirm
     * @memberof FileSystem
     */
    static _on_before_unload(event: {
        preventDefault?: () => void;
        returnValue?: any;
    }): boolean;
    /**
     * load object in $path and call $callback with the corresponding model ref
     * @param {string} path
     * @return {*}  {Promise<Directory>}
     * @memberof FileSystem
     */
    load(path: string): Promise<Directory>;
    /**
     * load object in $path and call $callback with the corresponding model ref
     * @template T
     * @param {string} path
     * @param {SpinalLoadCallBack<T>} callback
     * @memberof FileSystem
     */
    load(path: string, callback: SpinalLoadCallBack<Directory>): void;
    /**
     * load all the objects of $type
     * @template T
     * @param {string} type
     * @param {SpinalLoadCallBack<T>} callback
     * @memberof FileSystem
     */
    load_type<T extends Model>(type: string, callback: SpinalLoadCallBack<T>): void;
    private load_or_make_dirProm;
    /**
     * make dir if not already present in the server. Call callback
     * as in the @load proc -- when done (i.e. when loaded or created)
     * @param {string} dir
     * @return {*}  {Promise<Directory>}
     * @memberof FileSystem
     */
    load_or_make_dir(dir: string): Promise<Directory>;
    /**
     * make dir if not already present in the server. Call callback
     * as in the @load proc -- when done (i.e. when loaded or created)
     * @param {string} dir
     * @param {SpinalLoadCallBack<Directory>} callback
     * @memberof FileSystem
     */
    load_or_make_dir(dir: string, callback: SpinalLoadCallBack<Directory>): void;
    /**
     * load an object using is pointer and call $callback with the corresponding ref
     * @template T
     * @param {number} ptr
     * @return {*}  {Promise<T>}
     * @memberof FileSystem
     */
    load_ptr<T extends Model>(ptr: number): Promise<T>;
    /**
     * load an object using is pointer and call $callback with the corresponding ref
     * @template T
     * @param {number} ptr
     * @param {SpinalLoadCallBack<T>} callback
     * @memberof FileSystem
     */
    load_ptr<T extends Model>(ptr: number, callback: SpinalLoadCallBack<T>): void;
    load_right(ptr: number): Promise<RightsItem>;
    load_right(ptr: number, callback: SpinalLoadCallBack<RightsItem>): void;
    /**
     * @param {(Model | number)} ptr
     * @param {string} file_name
     * @param {number} share_type
     * @param {string} targetName
     * @memberof FileSystem
     */
    share_model(ptr: Model | number, file_name: string, share_type: number, targetName: string): void;
    /**
     * the shares of models that had no id : the batch creates them (if its changes didn't), the h commands go
     * after it, with the commands queued
     * @private
     * @param {IFsData} [changes] the changes written for the batch
     * @return {*}  {(IFsData | undefined)} the changes, with the models created for the shares
     * @memberof FileSystem
     */
    _has_waiting_shares(): boolean;
    private _write_waiting_shares;
    /**
     * explicitly send a command
     * @private
     * @param {string} data
     * @memberof FileSystem
     */
    send(data: string): void;
    /**
     * debounced function to send data to the server
     * @private
     * @static
     * @return {*}
     * @memberof FileSystem
     */
    private static _send_data_to_hub_func;
    /**
     * send the data to the server
     * @private
     * @param {IFsData} [changes] the changed models written for this request
     * @return {*}
     * @memberof FileSystem
     */
    private _send_data_to_hub_instance;
    /**
     * apply an answer of the hub to the models
     * @param {string} responseText
     * @param {() => void} [afterEval] called once the models are updated,
     * before the load callbacks run
     * @memberof FileSystem
     */
    send_data_eval(responseText: HubAnswer, afterEval?: () => void): void;
    /** a push of the hub; it may carry the data and the callbacks of loads (load_channel) */
    private make_channel_eval;
    private static _describe_answer;
    /**
     * apply an answer of the hub : its operations (binary or JSON, SpinalHub 4.4.0), or the javascript of the older
     * hubs, evaluated. A model the hub sends again, to a new session after it restarted, keeps its instance : the
     * graph, the caches and the binds of the program reference it.
     * @private
     * @memberof FileSystem
     */
    private _eval_hub_answer;
    private static _is_instance_of;
    /** an error in a callback of the program must not stop the connection */
    private static _safely;
    private make_channel_loop;
    private _send_make_channel;
    private static _send_after_push_planned;
    /**
     * after the callbacks of a push, on the next tick (the code after `await load()` runs in a microtask): the
     * changes waiting are sent now, as _send_data_to_hub_func does after the answer of a request
     * @private
     * @static
     * @memberof FileSystem
     */
    static _plan_send_after_push(): void;
    static _model_changed_func(): Promise<void>;
    /**
     * send a request for a "push" channel.
     * Called in the server response
     * @private
     * @memberof FileSystem
     * @deprecated
     */
    private make_channel;
    /**
     * to be redefined to change the handling of a connection that gave up :
     * called only when the connection cannot be kept anymore (auto_reconnect off,
     * or no credentials to open a new session), the default handler exits the
     * process in Node. An outage the connection recovers from goes to
     * onConnectionStateChange.
     * @static
     * @memberof FileSystem
     */
    static onConnectionError: (error_code: number) => void;
    /**
     * to be redefined to follow the connection to the hub : called on every
     * change of state (connecting, connected, disconnected, reconnecting,
     * resyncing, closed). The default handler shows the popup in a browser and
     * does nothing in Node, the connection logs its events itself.
     * @static
     * @memberof FileSystem
     */
    static onConnectionStateChange: (status: IConnectionStatus, fs: FileSystem) => void;
    private static _onConnectionStateChange;
    /**
     * default callback on make_channel error after the timeout disconnected reached
     * This method can be surcharged.
     * error_code :
     * - 0 = Error resolved
     * - 1 = 1st disconnection
     * - 2 = disconnection timeout
     * - 3 = Server went down Reinit everything
     * - 4 = Server down on connection
     * @private
     * @static
     * @param {number} error_code
     * @memberof FileSystem
     */
    private static _onConnectionError;
    /**
     * get the first running inst
     * @static
     * @return {*}  {FileSystem}
     * @memberof FileSystem
     */
    static get_inst(): FileSystem;
    /**
     * calls callback for every model of the hub in memory, with its server id.
     * Unlike a walk of FileSystem._objects, works with more than 2^23 models
     * @static
     * @param {(model: Model, serverId: number) => void} callback
     * @memberof FileSystem
     */
    static forEachModel(callback: (model: Model, serverId: number) => void): void;
    /**
     * @static
     * @param {IFsData} out
     * @param {Model} obj
     * @memberof FileSystem
     */
    static set_server_id_if_necessary(out: IFsData, obj: Model): void;
    /** the length of the changes written in a batch (bytes of the binary or JSON commands, or text) */
    static _written_size(out: IFsData): number;
    /**
     * set_server_id_if_necessary, when the batch has room left for a new model (out.budget) : false otherwise,
     * nothing is written and the container of obj waits for a next batch (out.later)
     * @static
     * @param {IFsData} out
     * @param {Model} obj
     * @return {*}  {boolean} obj has an id
     * @memberof FileSystem
     */
    static _register(out: IFsData, obj: Model): boolean;
    /** runs fn as an answer of the hub: the changes it makes are not sent back */
    static _apply_from_hub(fn: () => void): void;
    /**
     * send changes of m to instances.
     * @static
     * @param {Model} m
     * @memberof FileSystem
     */
    static signal_change(m: Model): void;
    /**
     * called by the models before a local change : the connection keeps the
     * state the model had, to tell after a restart of the hub whether the hub
     * lost the change or another program changed the model since
     * @static
     * @param {Model} m
     * @memberof FileSystem
     */
    static before_change(m: Model): void;
    /**
     * @static
     * @param {number} tmp_id
     * @param {number} res
     * @return {*}  {void}
     * @memberof FileSystem
     */
    static _tmp_id_to_real(tmp_id: number, res: number): Promise<void>;
    /** the classes made for the model types the hub names and the program did not register (see _unknown_type_class) */
    private static _unknown_types;
    /** the JavaScript words a type name registered in spinal can't be */
    private static readonly _reserved_words;
    /**
     * a type name that is a plain JavaScript identifier (not a reserved word, not a member of every object, at most 128
     * characters) : the class made for it is registered in spinal, as before
     */
    static _plain_type_name(name: string): boolean;
    /** a class of model (or a process) : a function whose prototype has add_attr / onchange */
    private static _is_model_class;
    /**
     * the class of the type a hub names : one the program registered (register_models, or a model class in spinal),
     * else the one made for it before, undefined if none. Only own entries : a name like "constructor" or
     * "toString" finds nothing.
     */
    static _model_class(name: string): any;
    /**
     * The class of a type the hub names and the program did not register : a Model whose class is named after it.
     * Never made from the text of the hub (no eval / new Function) : the name of a hub can't run code. A plain name is
     * registered in spinal as before ; any other (a hub sending "A/ ** /extends(...)") is kept aside, with a warning.
     */
    private static _unknown_type_class;
    private static _create_model_by_name;
    /**
     * @deprecated
     * @static
     * @param {*} _child
     * @param {*} _parent
     * @return {*}  {*}
     * @memberof FileSystem
     */
    static extend(_child: any, _parent: any): any;
    /**
     * @private
     * @static
     * @return {*}  {number}
     * @memberof FileSystem
     */
    private static _get_new_tmp_server_id;
    /**
     * send changes. They are written when the request leaves (_send_data_to_hub_func), the changed models
     * stay in _objects_to_send until then : a model changed a thousand times meanwhile is sent once, with its
     * last state
     * @private
     * @static
     * @memberof FileSystem
     */
    static _send_chan(): void;
    /**
     * true while the connection of an instance is not closed
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    private static _hubs_open;
    /**
     * true when the connection of every instance waits for the hub
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    private static _hubs_deferring;
    /**
     * writes the changed models, until the batch reaches budget
     * @private
     * @static
     * @param {number} budget
     * @return {*}  {IFsData}
     * @memberof FileSystem
     */
    private static _get_chan_data;
    /**
     * @private
     * @static
     * @memberof FileSystem
     * @deprecated
     * do not remove used in eval
     */
    private static _timeout_send_func;
    /**
     * @static
     * @return {*}  {*}
     * @memberof FileSystem
     */
    static _my_xml_http_request(): any;
}
