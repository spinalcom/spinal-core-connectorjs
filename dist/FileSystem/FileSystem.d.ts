import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { IFsData } from '../interfaces/IFsData';
import type { IOptionFileSystemWithSessionId, IOptionFileSystemWithUser } from '../interfaces/IOptionFilesystem';
import type { SpinalLoadCallBack } from '../interfaces/SpinalLoadCallBack';
import type { Model } from '../Models/Model';
import type { ListChange } from '../Models/Lst';
import { Directory } from './Models/Directory';
import type { Path } from './Models/Path';
import type { RightsItem } from './Models/RightsItem';
import { HubConnection } from './HubConnection';
import { ModelTable } from './ModelTable';
import { type AnswerFormat, type HubAnswer } from './HubAnswer';
import { type RequestFormat } from './HubCommands';
import { AxiosInstance } from 'axios';
import { type IDebounced } from '../Utils/debounced';
export type { IDebounced };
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
     * ms without a byte either way after which a request sending data to a hub that numbers the requests
     * (request-ids) is sent again with its number on a new connection, the first one kept: a connection that died
     * without a reset (NAT, Wi-Fi switch) held every later change for send_timeout. The hub answers the copy with the
     * answer of the first run, or runs it if the first never came, or says the first still runs. 0: never
     * @static
     * @type {number}
     * @default 15000
     * @memberof FileSystem
     */
    static stuck_request_timeout: number;
    /**
     * ms after which a long poll that moved no byte is given up and sent again, with a hub that numbers its long poll
     * answers (it answers within 30 s, and sends again what the client did not confirm): on a connection that died without
     * a reset it waited poll_timeout (2 min), no push came meanwhile (bug hunt 2026-12-19, round 7). 0: never
     * @static
     * @type {number}
     * @default 45000
     * @memberof FileSystem
     */
    static poll_idle_timeout: number;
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
     * wait, in ms, before trying again after the hub refused the credentials (a wrong password does not become right
     * by retrying at once: the hub may be fixed meanwhile). Doubles at each refusal up to login_retry_max_delay
     * @static
     * @type {number}
     * @default 30000
     * @memberof FileSystem
     */
    static login_retry_delay: number;
    /**
     * longest wait, in ms, between two attempts after the hub refused the credentials
     * @static
     * @type {number}
     * @default 900000 (15 minutes)
     * @memberof FileSystem
     */
    static login_retry_max_delay: number;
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
     * ms without a new change after which the changed models are sent: the changes of a burst leave together
     * @static
     * @type {number}
     * @default 250
     * @memberof FileSystem
     */
    static change_delay: number;
    /**
     * ms a change waits at most before it is sent, while changes keep coming less than change_delay apart (without
     * it a program changing a model more often than every change_delay, and loading nothing, sent nothing until it
     * paused, and lost it all when it stopped first). 0: no limit, as before
     * @static
     * @type {number}
     * @default 1000
     * @memberof FileSystem
     */
    static change_max_delay: number;
    /**
     * ms without a new command (a load, changes to send) after which the request leaves: the commands of a burst
     * leave in one request
     * @static
     * @type {number}
     * @default 20
     * @memberof FileSystem
     */
    static send_delay: number;
    /**
     * ms a command waits at most before its request leaves, while commands keep coming less than send_delay apart.
     * 0: no limit, as before
     * @static
     * @type {number}
     * @default 100
     * @memberof FileSystem
     */
    static send_max_delay: number;
    /**
     * a load leaves once the current task of the program ended (the ones asked in the same task still leave in one
     * request). false: they wait send_delay, as the changes do (as before 2.7.8)
     * @static
     * @type {boolean}
     * @memberof FileSystem
     */
    static send_asks_now: boolean;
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
        [key: number]: Model | Model[];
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
     * Stand-ins of models an answer of the hub referred to (an attribute, a list item) that are not in memory: the
     * hub thought the session had them (an answer with their creation lost on the way, bug hunt 2026-12-19, H03-1).
     * The reference used to become an empty new Model, which the next write of the list or of the object sent to the
     * hub as a new model in place of the real one (another program's item replaced by an empty one). A stand-in keeps
     * the id of the real model: the list or object written refers to it; the stand-in itself is never written. Dropped
     * once the hub sends the model (its creation).
     */
    static _stand_ins: Map<number, Model>;
    static _stand_in(server_id: number): Model;
    /** the model a stand-in stands for is here (created by the hub, or its id came): it takes its place in what holds it */
    static _stand_in_ends(server_id: number, model: Model): void;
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
    static _have_model_changed_debounced: IDebounced<typeof FileSystem._model_changed_func>;
    /**
     * debounce from send
     * @static
     * @memberof FileSystem
     */
    static _send_data_to_hub_debounced: IDebounced<typeof FileSystem._send_data_to_hub_func>;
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
    /** the loads by pointer the hub has not answered yet, by id, with the callbacks waiting for each */
    private _loads_in_flight?;
    /**
     * asks the hub for the model of a pointer, once: a model asked again before the hub answered waits for the same
     * answer (each load_ptr sent its own command, the hub answered each)
     */
    private _load_ptr_once;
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
    /**
     * writer: the connection to the same hub that writes the changes, when it is another one (_changes_takers): it
     * creates the models, and the shares leave once they are
     */
    private _write_waiting_shares;
    /**
     * explicitly send a command
     * @private
     * @param {string} data
     * @param {boolean} [asks=false] the command asks the hub for something the program waits for (a load): the
     * request leaves after the current task instead of send_delay later
     * @memberof FileSystem
     */
    send(data: string, asks?: boolean): void;
    private static _sends_after_task;
    /**
     * the request planned by _send_data_to_hub_debounced leaves once the current task of the program ended: what it
     * asks and changes in this task still leaves in one request, and a load no longer waits send_delay (20 ms each,
     * for a program that loads one model after the other). Not when send_asks_now is false.
     * @static
     * @memberof FileSystem
     */
    static _send_after_task(): void;
    /**
     * The connections that write the changes of the next request: one per hub. The models in memory are one table for
     * the program: with two connections to one hub, each wrote the same request, and the hub did it twice (a push, an
     * add(), the creation of a model). One that waits to send its changes again keeps the turn: the ones of the others
     * would come before. On a hub that does not number the requests they all write (HubConnection.unnumbered).
     * others: the ones that could have, with the one that writes in their place
     */
    private static _changes_takers;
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
    /** an answer in JavaScript without the values it gives these models (they stay what other models refer to) */
    private static _without;
    private static readonly _dropped;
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
     * resyncing, refused, closed). refused : the hub refuses the credentials
     * (wrong password...), not a network problem. The default handler shows the popup in a browser and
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
     * - 5 = the server refuses the login (user or password), tried again
     *       (only from the default onConnectionStateChange, never given to
     *       onConnectionError)
     * @private
     * @static
     * @param {number} error_code
     * @memberof FileSystem
     */
    private static _onConnectionError;
    /** the connections of the FileSystems not closed (HubConnection.handOver) */
    static _open_hubs(): HubConnection[];
    /**
     * get the first running inst
     * @static
     * @return {*}  {FileSystem}
     * @memberof FileSystem
     */
    static get_inst(): FileSystem;
    /** a connection not closed (one that gave up is still among the instances), to the hub of fs when it is given; the hub answers it, if there is one */
    static _open_inst(fs?: FileSystem): FileSystem | undefined;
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
    /** new models nested in one another written by one call (see set_server_id_if_necessary) */
    static max_write_depth: number;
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
    /** false while an answer of the hub is applied and no connection follows a model: see _eval_hub_answer */
    private static _hubs_watch;
    private static _any_hub_watches;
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
    private static _fallback_classes;
    /** a plain model of the type name, for a registered class that can't be built without arguments */
    private static _fallback_model;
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
    /** every connection waits for what became of the last request of one that closed, which plans the next one (HubConnection.ask) */
    private static _hubs_wait;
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
    /** what a batch holds so far (see _out_rollback) */
    private static _out_mark;
    /** takes back what was written in a batch since mark: its new models forget their temporary id */
    private static _out_rollback;
    /** called by a list before a change made here, after before_change: see HubConnection.noteOwn */
    static _list_change(list: Model, change: ListChange): void;
    /** a changed model a connection keeps until the hub gave its state (HubConnection.waitsForHub) */
    static _waits_for_hub(model: Model): boolean;
    /** changed models can leave now (the ones that wait for the state of the hub leave once it came) */
    private static _some_to_send;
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
/**
 * the statements of the JavaScript of an answer of the hub (bug hunt 2026-12-19, round 14): one starts a line with
 * FSo[, _w(, _c., var or FileSystem.; the lines of a set_attr and the tmp. lines of a list go with the one before.
 * plain(i): the text from statement i, after the declaration of FSo and dUriC; statementAt: the statement of a line
 * of that text
 */
export declare class AnswerStatements {
    private readonly text;
    private static readonly START;
    private readonly starts;
    private readonly lines;
    private readonly head;
    constructor(text: string);
    count(): number;
    plain(start: number): string;
    /** the statement at line (from 1) of plain(start); -1 for the declaration */
    statementAt(line: number, start: number): number;
}
