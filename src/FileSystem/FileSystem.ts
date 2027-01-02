/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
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

import type { IConnectionStatus } from '../interfaces/IConnectionStatus';
import type { IFsData } from '../interfaces/IFsData';
import type {
  IOptionFileSystem,
  IOptionFileSystemWithSessionId,
  IOptionFileSystemWithUser,
} from '../interfaces/IOptionFilesystem';
import type { SpinalLoadCallBack } from '../interfaces/SpinalLoadCallBack';
import { ModelProcessManager } from '../ModelProcessManager';
import type { Model } from '../Models/Model';
import type { ListChange } from '../Models/Lst';
import { ModelArrays } from '../Models/ModelArrays';
import { NewAlertMsg } from '../Utils/DomHelper/NewAlertMsg';
import { connectorVersion } from '../Utils/connectorVersion';
import { getUrlPath } from '../Utils/getUrlPath';
import { Directory } from './Models/Directory';
import type { Path } from './Models/Path';
import type { RightsItem } from './Models/RightsItem';
import { HubConnection } from './HubConnection';
import { DROPPED } from './ChangeOrder';
import { ModelTable } from './ModelTable';
import { uploadPath } from './PathTransfer';
import { applyBinary, applyJson, type AnswerFormat, type AnswerTarget, type HubAnswer } from './HubAnswer';
import { CommandWriter, type RequestFormat } from './HubCommands';

import axios, { AxiosInstance } from 'axios';
import { SpinalEventEmitter } from '../Utils/SpinalEventEmitter';
import { debounced, type IDebounced } from '../Utils/debounced';

export type { IDebounced };

enum EventConnectorJS {
  SEND_RESPONSE_END = 'spinalhub:send:response:end',
  SUBCRIBE_RESPONSE_END = 'spinalhub:subscribe:response:end',
}

/**
 * intance of the connection to an server
 * @export
 * @class FileSystem
 */
export class FileSystem {
  static _constructorName: string = 'FileSystem';
  // when object are saved, their _server_id is assigned to a tmp value
  /**
   *  set to true to get warning for creating unknown Model type
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  public static debug: boolean = false;
  /**
   * if true, print the IO with the server
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  public static _disp: boolean = false;
  /**
   * @private
   * @static
   * @type {NewAlertMsg}
   * @memberof FileSystem
   */
  private static popup: NewAlertMsg = undefined;
  /**
   * @private
   * @static
   * @type {number}
   * @memberof FileSystem
   */
  private static _cur_tmp_server_id: number = 0;
  /**
   * if true, eval server response.
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  public static _sig_server: boolean = true; // if changes has to be sent

  /**
   * @deprecated
   * @readonly
   * @static
   * @type {(string | number)}
   * @memberof FileSystem
   */
  public static readonly _userid: string | number = 644;

  /**
   * with auto_reconnect off, ms without an answer of the hub before giving up
   * @static
   * @type {number}
   * @default 30000
   * @memberof FileSystem
   */
  public static _timeout_reconnect: number = 30000;
  /**
   * when the hub restarts or stops answering, keep the connection : retry, and
   * open a new session when the hub forgot the previous one. When false, the
   * connection gives up (see onConnectionError) like before.
   * @static
   * @type {boolean}
   * @default true
   * @memberof FileSystem
   */
  public static auto_reconnect: boolean = true;
  /**
   * ms a long poll may stay unanswered before the hub is considered
   * unreachable, the hub answers them every 30s
   * @static
   * @type {number}
   * @default 120000
   * @memberof FileSystem
   */
  public static poll_timeout: number = 120000;
  /**
   * the format the hub answers with (SpinalHub 4.4.0 and later; an older hub answers JavaScript, run as before) :
   * binary (the default, the smallest and fastest to apply), json (to read the answers while debugging, in the
   * network tab of a browser), javascript (the answers of the hubs before 4.4.0, run with eval)
   * @static
   * @type {AnswerFormat}
   * @default 'binary'
   * @memberof FileSystem
   */
  public static answer_format: AnswerFormat = 'binary';
  /**
   * the format of the requests to the hubs that read it (SpinalHub 4.4.0 and later; text to the others) : binary
   * (the default, the smallest and fastest to write), json (readable in the network tab while debugging), text
   * @static
   * @type {RequestFormat}
   * @default 'binary'
   * @memberof FileSystem
   */
  public static request_format: RequestFormat = 'binary';
  /**
   * the data of the loads comes through the long poll, in chunks, each callback after its whole subtree (SpinalHub
   * 4.4.0 and later): a request is answered at once whatever it loads, the next ones do not wait behind a big load.
   * false: in the answer of the request, as with the older hubs
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  public static load_channel: boolean = true;
  /**
   * ms a request sending data may stay unanswered, 0 to wait forever
   * @static
   * @type {number}
   * @default 600000
   * @memberof FileSystem
   */
  public static send_timeout: number = 600000;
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
  public static stuck_request_timeout: number = 15000;
  /**
   * ms after which a long poll that moved no byte is given up and sent again, with a hub that numbers its long poll
   * answers (it answers within 30 s, and sends again what the client did not confirm): on a connection that died without
   * a reset it waited poll_timeout (2 min), no push came meanwhile (bug hunt 2026-12-19, round 7). 0: never
   * @static
   * @type {number}
   * @default 45000
   * @memberof FileSystem
   */
  public static poll_idle_timeout: number = 45000;
  /**
   * failed attempts in a row before the upload or the download of the file of a Path gives up (an attempt that
   * moved data starts a new count for a download)
   * @static
   * @type {number}
   * @default 8
   * @memberof FileSystem
   */
  public static transfer_retries: number = 8;
  /**
   * ms an upload or a download of a file may go without moving a byte before it is stopped and tried again, 0 to
   * wait forever
   * @static
   * @type {number}
   * @default 60000
   * @memberof FileSystem
   */
  public static transfer_stall_timeout: number = 60000;
  /**
   * while the file of a Path is sent, path.remaining is updated at most every upload_progress_interval ms (each
   * update is a change sent to the hub), 0 to set it only once the upload is done
   * @static
   * @type {number}
   * @default 1000
   * @memberof FileSystem
   */
  public static upload_progress_interval: number = 1000;
  /**
   * longest wait, in ms, between two attempts to reach the hub
   * @static
   * @type {number}
   * @default 10000
   * @memberof FileSystem
   */
  public static reconnect_max_delay: number = 10000;
  /**
   * wait, in ms, before trying again after the hub refused the credentials (a wrong password does not become right
   * by retrying at once: the hub may be fixed meanwhile). Doubles at each refusal up to login_retry_max_delay
   * @static
   * @type {number}
   * @default 30000
   * @memberof FileSystem
   */
  public static login_retry_delay: number = 30000;
  /**
   * longest wait, in ms, between two attempts after the hub refused the credentials
   * @static
   * @type {number}
   * @default 900000 (15 minutes)
   * @memberof FileSystem
   */
  public static login_retry_max_delay: number = 900000;
  /**
   * number of models loaded back per request once a new session is open
   * @static
   * @type {number}
   * @default 1000
   * @memberof FileSystem
   */
  public static resync_batch_size: number = 1000;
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
  public static resync_hashes: 'off' | 'check' | 'on' = readResyncHashes();
  /**
   * the resync hashes: a hash is sent for the root and for every model holding at least this many models
   * @static
   * @type {number}
   * @default 32
   * @memberof FileSystem
   */
  public static resync_hash_branch: number = 32;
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
  public static replay_window: number = 10000;
  /**
   * ms without a new change after which the changed models are sent: the changes of a burst leave together
   * @static
   * @type {number}
   * @default 250
   * @memberof FileSystem
   */
  public static change_delay: number = 250;
  /**
   * ms a change waits at most before it is sent, while changes keep coming less than change_delay apart (without
   * it a program changing a model more often than every change_delay, and loading nothing, sent nothing until it
   * paused, and lost it all when it stopped first). 0: no limit, as before
   * @static
   * @type {number}
   * @default 1000
   * @memberof FileSystem
   */
  public static change_max_delay: number = 1000;
  /**
   * ms without a new command (a load, changes to send) after which the request leaves: the commands of a burst
   * leave in one request
   * @static
   * @type {number}
   * @default 20
   * @memberof FileSystem
   */
  public static send_delay: number = 20;
  /**
   * ms a command waits at most before its request leaves, while commands keep coming less than send_delay apart.
   * 0: no limit, as before
   * @static
   * @type {number}
   * @default 100
   * @memberof FileSystem
   */
  public static send_max_delay: number = 100;
  /**
   * a load leaves once the current task of the program ended (the ones asked in the same task still leave in one
   * request). false: they wait send_delay, as the changes do (as before 2.7.8)
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  static send_asks_now: boolean = true;

  /**
   * in a browser, the tab asks before it closes (or reloads, or leaves the page) while a change is not saved
   * on the hub yet : a changed model not sent, a batch of changes not answered, a file being uploaded. The
   * browser shows its own message. false : never ask
   * @static
   * @type {boolean}
   * @default true
   * @memberof FileSystem
   */
  public static confirm_close: boolean = true;
  // files sent to the hub (PUT) and not answered yet
  static _uploads_in_flight: number = 0;
  private static _close_watched: boolean = false;
  /**
   * @static
   * @type {boolean}
   * @memberof FileSystem
   */
  public static is_cordova: boolean =
    typeof document !== 'undefined'
      ? document.URL.indexOf('http://') == -1 &&
        document.URL.indexOf('https://') == -1
      : false;

  /**
   * data are sent after a timeout (and are concatened before)
   * @static
   * @type Map<number, Model>
   * @memberof FileSystem
   */
  public static _objects_to_send = new Map<number, Model>();

  /**
   * functions to be called after an answer
   * @static
   * @type {number}
   * @memberof FileSystem
   */
  public static _nb_callbacks: number = 0;
  /**
   * @static
   * @type {{ [id: number]: SpinalLoadCallBack<Model> }}
   * @memberof FileSystem
   */
  public static _callbacks: { [id: number]: SpinalLoadCallBack<Model> } = {};
  /**
   * @static
   * @type {[string, SpinalLoadCallBack<Model>][]}
   * @memberof FileSystem
   */
  public static _type_callbacks: [string, SpinalLoadCallBack<Model>][] = []; // list of callbacks associated to a type: [ [ "type", function ], ... ]

  /**
   * number of instances of FileSystem
   * @private
   * @static
   * @type {number}
   * @memberof FileSystem
   */
  private static _nb_insts: number = 0;
  /**
   * @private
   * @static
   * @type {{ [idInstance: number]: FileSystem }}
   * @memberof FileSystem
   */
  private static _insts: { [idInstance: number]: FileSystem } = {};

  /**
   * ref to Path waiting to be registered before sending data
   * @static
   * @type {{ [key: number]: Path }}
   * @memberof FileSystem
   */
  public static _files_to_upload: { [key: number]: Path } = {};
  /**
   * Ptr objects that need an update, associated with FileSystem_tmp_objects
   * @static
   * @type {{ [key: number]: Model }}
   * @memberof FileSystem
   */
  // the pointers written with the temporary id of their model, per id : one or several (bug hunt 2026-12-19, round 12)
  public static _ptr_to_update: { [key: number]: Model | Model[] } = {};
  /**
   * objects waiting for a real _server_id
   * @static
   * @type {{ [key: number]: Model }}
   * @memberof FileSystem
   */
  public static _tmp_objects: { [key: number]: Model } = {};
  /**
   * _server_id -> model, for the code of the connector. Holds more than 2^23
   * models, which an object or a Map can't
   * @static
   * @type {ModelTable}
   * @memberof FileSystem
   */
  public static _models: ModelTable = new ModelTable();
  /**
   * Stand-ins of models an answer of the hub referred to (an attribute, a list item) that are not in memory: the
   * hub thought the session had them (an answer with their creation lost on the way, bug hunt 2026-12-19, H03-1).
   * The reference used to become an empty new Model, which the next write of the list or of the object sent to the
   * hub as a new model in place of the real one (another program's item replaced by an empty one). A stand-in keeps
   * the id of the real model: the list or object written refers to it; the stand-in itself is never written. Dropped
   * once the hub sends the model (its creation).
   */
  static _stand_ins = new Map<number, Model>();
  static _stand_in(server_id: number): Model {
    let model = FileSystem._stand_ins.get(server_id);
    if (model === undefined) {
      model = new ModelProcessManager._def['Model']() as Model;
      model._server_id = server_id;
      (model as any)._hub_stand_in = true;
      FileSystem._stand_ins.set(server_id, model);
      console.warn(`[hub] an answer of the hub refers to model ${server_id}, not in memory: a stand-in keeps its place, never written`);
    }
    return model;
  }
  /** the model a stand-in stands for is here (created by the hub, or its id came): it takes its place in what holds it */
  static _stand_in_ends(server_id: number, model: Model): void {
    const stand = FileSystem._stand_ins.get(server_id);
    if (stand === undefined) return;
    FileSystem._stand_ins.delete(server_id);
    FileSystem._apply_from_hub(() => {
      for (const parent of Array.from(stand._parents) as any[]) {
        const names: string[] = typeof parent.length === 'number' ? Object.keys(Array.from(parent)) : Array.from(parent._attribute_names || []);
        // (no change of the list: what waits to be pushed stays)
        const ops = parent._merge_ops;
        for (const name of names) if (parent[name] === stand) parent.mod_attr(name, model);
        if (ops !== undefined || parent._merge_ops !== undefined) parent._merge_ops = ops;
      }
    });
  }
  /**
   * _server_id -> object : FileSystem._models seen as an object, for the
   * programs and the answers of the hub. Object.keys and for...in on it can't
   * go past 2^23 models, use FileSystem.forEachModel
   * @static
   * @type {{ [key: number]: Model }}
   * @memberof FileSystem
   */
  public static _objects: { [key: number]: Model } = FileSystem._models.asObject();

  /**
   * @private
   * @type {string}
   * @memberof FileSystem
   */
  _url: string = '127.0.0.1';
  /**
   * @private
   * @type {(string | number)}
   * @memberof FileSystem
   */
  _port: string | number = '8888';
  /**
   * @type {string}
   * @memberof FileSystem
   */
  public _home_dir: string;
  /**
   * @private
   * @type {string}
   * @memberof FileSystem
   */
  _accessToken: string = null;

  /**
   * @static
   * @type {string}
   * @memberof FileSystem
   */
  public static url_com: string = '/sceen/_';
  /**
   * @static
   * @type {string}
   * @memberof FileSystem
   */
  public static url_upload: string = '/sceen/upload';

  /**
   * conector type : Browser or Node
   * @static
   * @type {('Node' | 'Browser')}
   * @memberof FileSystem
   */
  public static CONNECTOR_TYPE: 'Node' | 'Browser' =
    typeof globalThis.global != 'undefined' ? 'Node' : 'Browser';

  _protocol: string; // 'http:' | 'https:';
  // default values
  public _data_to_send: string = '';
  // share_model of models without an id yet : written with the batch that creates them (_write_waiting_shares)
  private _waiting_shares: { model: Model; share_type: number; targetName: string; file_name: string }[] = [];
  public _session_num: number = -2;
  /** the version of the hub [major, minor, patch], from the PowerBy header of its answers, null until known */
  public _hub_version: number[] | null = null;
  /** the features the hub names in PowerBy, in parentheses after its version ("SpinalHub v4.4.0 (resync-hashes)") */
  public _hub_features: string[] = [];
  public _num_inst: number;
  static _in_mk_chan_eval = false;
  _axiosInst: AxiosInstance;
  /**
   * the connection to the hub : sending, long poll, reconnection
   * @type {HubConnection}
   * @memberof FileSystem
   */
  _hub: HubConnection;
  static _sending_data: boolean = false;
  static _XMLHttpRequest: any;
  /**
   * debounce from set
   * @static
   * @memberof FileSystem
   */
  static _have_model_changed_debounced: IDebounced<typeof FileSystem._model_changed_func> = debounced(
    FileSystem._model_changed_func,
    (): number => FileSystem.change_delay,
    (): number => FileSystem.change_max_delay
  );
  /**
   * debounce from send
   * @static
   * @memberof FileSystem
   */
  static _send_data_to_hub_debounced: IDebounced<typeof FileSystem._send_data_to_hub_func> = debounced(
    FileSystem._send_data_to_hub_func,
    (): number => FileSystem.send_delay,
    (): number => FileSystem.send_max_delay
  );
  /**
   * number of changed models a request sends at most ; the size (max_batch_size) usually comes first
   * @static
   * @default Infinity
   * @memberof FileSystem
   */
  static send_model_limit = Infinity;

  /**
   * A local push / remove on a list, and an add on a Val, go to the hub as such (SpinalHub 4.5.0, docs/feature-merge-ops.md):
   * two programs appending to the same list at once keep both items, two adding 1 to a value give 2. Off: the
   * whole list or value is written, as before (the last writer wins). Only with binary or JSON requests, and hubs
   * naming 'list-ops' / 'add'.
   * @static
   * @default true
   */
  static merge_ops = true;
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
  static max_batch_size = 1000000;

  /**
   * the connector, given to the hub with each request sending data : the hub (4.2.14 and later) logs the ones
   * older than it expects. In the X-Spinal-Connector header, or in the URL (connector parameter) when the hub is
   * on another origin than the page (see _connector_in_url)
   * @static
   * @memberof FileSystem
   */
  static readonly CONNECTOR: string = `spinal-core-connectorjs/${connectorVersion()}`;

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
  _hub_reads_commands(): boolean {
    const v = this._hub_version;
    return v !== null && (v[0] > 4 || (v[0] === 4 && v[1] >= 4));
  }

  /** the hub sends the data of the loads through the long poll when asked (SpinalHub 4.4.0) */
  _hub_loads_in_channel(): boolean {
    return FileSystem.load_channel && this._hub_reads_commands();
  }

  /** the hub answers the load if different (H) with the branches it has the same */
  _hub_has_resync_hashes(): boolean {
    return this._hub_features.includes('resync-hashes');
  }

  /**
   * the hub names this feature in PowerBy: 'resync-chunks' (H with chunks of lists), 'list-ops' (A and X: append to a
   * list, remove from it), 'add' (I: add to a value), SpinalHub 4.5.0
   */
  _hub_has(feature: string): boolean {
    return this._hub_features.includes(feature);
  }

  _hub_reads_session_header(): boolean {
    const v = this._hub_version;
    return v !== null && (v[0] > 4 || (v[0] === 4 && v[1] >= 3));
  }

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
  _session_transport(
    session: number | string,
    params: string = '',
    kind: 'poll' | 'put' | 'file' = 'poll'
  ): { query: string; headers: { [name: string]: string } } {
    const inUrl = FileSystem._connector_in_url();
    const readsHeader = this._hub_reads_session_header();
    const headers: { [name: string]: string } = inUrl ? {} : { 'X-Spinal-Session': String(session) };
    const sInUrl = kind === 'file' ? inUrl && readsHeader : inUrl || !readsHeader;
    const parts: string[] = [];
    if (params) parts.push(params);
    if (sInUrl) parts.push(`s=${encodeURIComponent(String(session))}`);
    return { query: parts.length ? `?${parts.join('&')}` : '', headers };
  }

  static _connector_in_url(): boolean {
    return FileSystem.CONNECTOR_TYPE === 'Browser' && (FileSystem.is_cordova || !/^\/(?!\/)/.test(FileSystem.url_com));
  }

  /**
   * max time (ms) send_data_eval waits for a referenced server_id to
   * materialise before giving up, so a never-arriving object can neither leak
   * its polling timer nor hang the awaiting callback forever.
   * @static
   * @memberof FileSystem
   */
  static _callback_wait_timeout = 30000;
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
  public constructor({
    protocol,
    url,
    port,
    home_dir,
    sessionId,
    accessToken,
  }: IOptionFileSystemWithSessionId);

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
  public constructor({
    protocol,
    url,
    port,
    userid,
    password,
    home_dir,
    accessToken,
  }: IOptionFileSystemWithUser);

  public constructor({
    protocol,
    url,
    port,
    home_dir,
    userid,
    password,
    sessionId,
    accessToken,
  }: IOptionFileSystem) {
    this._protocol = protocol ? protocol : 'http:';
    this._url = url;
    this._port = port;
    this._home_dir = home_dir;
    if (typeof accessToken === 'string') {
      let _accessToken = accessToken.startsWith('Bearer ')
        ? accessToken
        : `Bearer ${accessToken}`;
      this._accessToken = _accessToken;
    }
    this._num_inst = FileSystem._nb_insts++;
    // register this in FileSystem instances
    FileSystem._insts[this._num_inst] = this;
    FileSystem._watch_close();
    // first, we need a session id fom the server

    if (!sessionId) {
      if (userid != null) {
        this.send(`U ${userid} ${password} `);
      }
      this.send(`S ${this._num_inst} `);
    } else {
      FileSystem._insts[this._num_inst]._session_num = sessionId;
    }

    this._axiosInst = axios.create({
      headers: {
        authorization: this._accessToken,
      },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      ...FileSystem._get_keep_alive_agents(),
    });
    // the credentials open a new session when the hub restarts
    this._hub = new HubConnection(this, userid, password);

    this.make_channel_loop();
  }

  /**
   * Build (once) the Node http/https keep-alive agents. In the browser axios
   * ignores these, so we return nothing there.
   * @private
   * @static
   * @return {{ httpAgent?: any; httpsAgent?: any }}
   * @memberof FileSystem
   */
  private static _get_keep_alive_agents(): {
    httpAgent?: any;
    httpsAgent?: any;
  } {
    if (FileSystem.CONNECTOR_TYPE !== 'Node') return {};
    if (!FileSystem._httpAgent) {
      // the long-poll holds one socket for ~30s, so keep the pool generous to
      // avoid head-of-line blocking between the channel GET and write POSTs.
      const agentOpts = {
        keepAlive: true,
        keepAliveMsecs: 30000,
        maxSockets: 64,
        maxFreeSockets: 16,
        // an idle connection is closed before the hub closes it (after 3 minutes) : a request sent on it as
        // the hub closes it gets no answer (socket hang up)
        timeout: 60000,
      };
      const http = require('http');
      const https = require('https');
      // empty in a bundle for the browser (the "browser" field of package.json),
      // where a page may define window.global
      if (typeof http.Agent !== 'function') return {};
      FileSystem._httpAgent = new http.Agent(agentOpts);
      FileSystem._httpsAgent = new https.Agent(agentOpts);
    }
    return {
      httpAgent: FileSystem._httpAgent,
      httpsAgent: FileSystem._httpsAgent,
    };
  }

  /**
   * the state of the connection to the hub
   * @return {*}  {IConnectionStatus}
   * @memberof FileSystem
   */
  public getConnectionStatus(): IConnectionStatus {
    return this._hub.getStatus();
  }

  /**
   * stops the connection : no request leaves anymore
   * @memberof FileSystem
   */
  public close(): void {
    this._hub.close();
    delete FileSystem._insts[this._num_inst];
  }

  /**
   * true while a change is not saved on the hub yet : a changed model not sent, a batch of changes the hub
   * has not answered (it waits to be sent again while the hub does not answer), a file being uploaded.
   * False when no connection is open : nothing can be sent anymore
   * @static
   * @return {*}  {boolean}
   * @memberof FileSystem
   */
  public static hasPendingChanges(): boolean {
    let open = false;
    for (const k in FileSystem._insts) {
      open = true;
      const hub = FileSystem._insts[k]._hub;
      if (hub && hub.hasUnsavedChanges()) return true;
    }
    if (!open) return false;
    return (
      FileSystem._objects_to_send.size > 0 ||
      FileSystem._uploads_in_flight > 0 ||
      Object.keys(FileSystem._files_to_upload).length > 0
    );
  }

  /** in a browser, once : the tab asks before closing while changes are not saved (confirm_close) */
  private static _watch_close(): void {
    if (FileSystem._close_watched || FileSystem.CONNECTOR_TYPE !== 'Browser') return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    FileSystem._close_watched = true;
    window.addEventListener('beforeunload', FileSystem._on_before_unload);
  }

  /**
   * the beforeunload handler : asks the browser to confirm while changes are not saved, and sends what
   * waits for the debounce right away, so that it may be saved while the browser asks
   * @static
   * @param {{ preventDefault?: () => void; returnValue?: any }} event
   * @return {*}  {boolean} true when the browser is asked to confirm
   * @memberof FileSystem
   */
  static _on_before_unload(event: { preventDefault?: () => void; returnValue?: any }): boolean {
    if (!FileSystem.confirm_close || !FileSystem.hasPendingChanges()) return false;
    FileSystem._have_model_changed_debounced.flush();
    FileSystem._send_data_to_hub_debounced.flush();
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    // older browsers ask only when it is set ; every browser shows its own message
    if (event) event.returnValue = '';
    return true;
  }

  /**
   * load object in $path and call $callback with the corresponding model ref
   * @param {string} path
   * @return {*}  {Promise<Directory>}
   * @memberof FileSystem
   */
  public load(path: string): Promise<Directory>;
  /**
   * load object in $path and call $callback with the corresponding model ref
   * @template T
   * @param {string} path
   * @param {SpinalLoadCallBack<T>} callback
   * @memberof FileSystem
   */
  public load(path: string, callback: SpinalLoadCallBack<Directory>): void;
  public load(
    path: string,
    callback?: SpinalLoadCallBack<Directory>
  ): Promise<Directory> {
    if (typeof callback === 'undefined') {
      return new Promise((resolve, reject): void => {
        FileSystem._send_chan();
        this.send(`L ${FileSystem._nb_callbacks} ${encodeURI(path)} `, true);
        FileSystem._callbacks[FileSystem._nb_callbacks] = (
          model: Directory,
          isError: boolean
        ): void => {
          if (!model || isError) reject(new Error('Error Load'));
          resolve(model);
        };
        FileSystem._nb_callbacks++;
      });
    }
    FileSystem._send_chan();
    this.send(`L ${FileSystem._nb_callbacks} ${encodeURI(path)} `, true);
    FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
    FileSystem._nb_callbacks++;
  }

  /**
   * load all the objects of $type
   * @template T
   * @param {string} type
   * @param {SpinalLoadCallBack<T>} callback
   * @memberof FileSystem
   */
  public load_type<T extends Model>(
    type: string,
    callback: SpinalLoadCallBack<T>
  ): void {
    FileSystem._send_chan();
    this.send(`R 0 ${type} `, true);
    FileSystem._type_callbacks.push([type, callback]);
  }

  private async load_or_make_dirProm(dir: string): Promise<Directory> {
    try {
      const res: Directory = await this.load(dir);
      return res;
    } catch (error) {
      if (dir === '/') throw error;
      const lst = dir
        .split('/')
        .reduce((acc: string[], v: string): string[] => {
          if (v.length) acc.push(v);
          return acc;
        }, []);
      const nir = lst.pop();
      const oir = '/' + lst.join('/');
      try {
        const n_res = await this.load_or_make_dirProm(oir);
        const n_dir = new Directory();
        n_res.add_file(nir, n_dir);
        return n_dir;
      } catch (error) {
        throw error;
      }
    }
  }

  /**
   * make dir if not already present in the server. Call callback
   * as in the @load proc -- when done (i.e. when loaded or created)
   * @param {string} dir
   * @return {*}  {Promise<Directory>}
   * @memberof FileSystem
   */
  public load_or_make_dir(dir: string): Promise<Directory>;
  /**
   * make dir if not already present in the server. Call callback
   * as in the @load proc -- when done (i.e. when loaded or created)
   * @param {string} dir
   * @param {SpinalLoadCallBack<Directory>} callback
   * @memberof FileSystem
   */
  public load_or_make_dir(
    dir: string,
    callback: SpinalLoadCallBack<Directory>
  ): void;
  public load_or_make_dir(
    dir: string,
    callback?: SpinalLoadCallBack<Directory>
  ): Promise<Directory> {
    if (typeof callback === 'undefined') return this.load_or_make_dirProm(dir);
    this.load(dir, (res: Directory, err): void => {
      if (err) {
        if (dir === '/') {
          return callback(null, err);
        } else {
          const lst = dir
            .split('/')
            .reduce((acc: string[], v: string): string[] => {
              if (v.length) acc.push(v);
              return acc;
            }, []);
          const nir = lst.pop();
          const oir = '/' + lst.join('/');
          this.load_or_make_dir(oir, (n_res: Directory, n_err): void => {
            if (n_err) {
              return callback(null, n_err);
            } else {
              const n_dir = new Directory();
              n_res.add_file(nir, n_dir);
              return callback(n_dir, n_err);
            }
          });
        }
      } else {
        return callback(res, err);
      }
    });
  }

  /**
   * load an object using is pointer and call $callback with the corresponding ref
   * @template T
   * @param {number} ptr
   * @return {*}  {Promise<T>}
   * @memberof FileSystem
   */
  public load_ptr<T extends Model>(ptr: number): Promise<T>;
  /**
   * load an object using is pointer and call $callback with the corresponding ref
   * @template T
   * @param {number} ptr
   * @param {SpinalLoadCallBack<T>} callback
   * @memberof FileSystem
   */
  public load_ptr<T extends Model>(
    ptr: number,
    callback: SpinalLoadCallBack<T>
  ): void;
  public load_ptr<T extends Model>(
    ptr: number,
    callback?: SpinalLoadCallBack<T>
  ): Promise<T> {
    if (typeof callback === 'undefined') {
      if (!ptr) return Promise.reject('Error Load ptr');
      const loaded = FileSystem._models.get(ptr);
      if (typeof loaded !== 'undefined') {
        return Promise.resolve(<T>loaded);
      }
      return new Promise((resolve, reject): void => {
        this._load_ptr_once(ptr, (model: T, isError?: boolean | string): void => {
          if (!model || isError) reject(new Error('Error Load ptr'));
          resolve(model);
        });
      });
    }
    if (!ptr) soon((): void => callback(undefined));
    else if (typeof FileSystem._models.get(ptr) !== 'undefined') {
      soon((): void => callback(<T>FileSystem._models.get(ptr)));
    } else this._load_ptr_once(ptr, callback);
  }

  /** the loads by pointer the hub has not answered yet, by id, with the callbacks waiting for each */
  private _loads_in_flight?: Map<number, SpinalLoadCallBack<any>[]>;

  /**
   * asks the hub for the model of a pointer, once: a model asked again before the hub answered waits for the same
   * answer (each load_ptr sent its own command, the hub answered each)
   */
  private _load_ptr_once(ptr: number, callback: SpinalLoadCallBack<any>): void {
    if (this._loads_in_flight === undefined) this._loads_in_flight = new Map();
    const loads = this._loads_in_flight;
    const waiting = loads.get(ptr);
    if (waiting !== undefined) {
      waiting.push(callback);
      return;
    }
    const callbacks = [callback];
    loads.set(ptr, callbacks);
    const nb = FileSystem._nb_callbacks++;
    FileSystem._callbacks[nb] = (model: Model, isError?: boolean | string): void => {
      // before the callbacks: one of them may ask for the model again (the hub did not give it)
      loads.delete(ptr);
      if (callbacks.length === 1) return callback(model, isError);
      // an error of one of them does not keep the others waiting
      for (const waiter of callbacks) FileSystem._safely((): void => waiter(model, isError));
    };
    FileSystem._send_chan();
    this.send(`l ${nb} ${ptr} `, true);
  }

  public load_right(ptr: number): Promise<RightsItem>;
  public load_right(
    ptr: number,
    callback: SpinalLoadCallBack<RightsItem>
  ): void;
  public load_right(
    ptr: number,
    callback?: SpinalLoadCallBack<RightsItem>
  ): Promise<RightsItem> {
    if (typeof callback === 'undefined') {
      return new Promise((resolve, reject): void => {
        FileSystem._send_chan();
        this.send(`r ${ptr} ${FileSystem._nb_callbacks} `, true);
        FileSystem._callbacks[FileSystem._nb_callbacks] = (
          model: RightsItem
        ): void => {
          if (!model) reject(new Error('Error load_right'));
          resolve(model);
        };
        FileSystem._nb_callbacks++;
      });
    }
    FileSystem._send_chan();
    this.send(`r ${ptr} ${FileSystem._nb_callbacks} `, true);
    FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
    FileSystem._nb_callbacks++;
  }

  /**
   * @param {(Model | number)} ptr
   * @param {string} file_name
   * @param {number} share_type
   * @param {string} targetName
   * @memberof FileSystem
   */
  public share_model(
    ptr: Model | number,
    file_name: string,
    share_type: number,
    targetName: string
  ): void {
    // the changes are written when the request leaves : a model just attached has no id yet
    if (typeof ptr !== 'number' && ptr._server_id == null) {
      this._waiting_shares.push({ model: ptr, share_type, targetName, file_name });
      FileSystem._send_data_to_hub_debounced();
      return;
    }
    FileSystem._send_chan();
    this.send(share_command(typeof ptr === 'number' ? ptr : ptr._server_id, share_type, targetName, file_name));
  }

  /**
   * the shares of models that had no id : the batch creates them (if its changes didn't), the h commands go
   * after it, with the commands queued
   * @private
   * @param {IFsData} [changes] the changes written for the batch
   * @return {*}  {(IFsData | undefined)} the changes, with the models created for the shares
   * @memberof FileSystem
   */
  _has_waiting_shares(): boolean {
    return this._waiting_shares.length > 0;
  }

  /**
   * writer: the connection to the same hub that writes the changes, when it is another one (_changes_takers): it
   * creates the models, and the shares leave once they are
   */
  private _write_waiting_shares(changes?: IFsData, writer: FileSystem = this): IFsData | undefined {
    if (this._waiting_shares.length === 0) return changes;
    const out = changes || { cre: '', mod: '', later: [], taken: [], registered: [] };
    if (writer !== this && this._waiting_shares.some(({ model }) => !(model._server_id > 0 && model._server_id % 4 === 0))) {
      for (const { model } of this._waiting_shares) FileSystem.set_server_id_if_necessary(out, model);
      return out;
    }
    for (const share of this._waiting_shares) {
      FileSystem.set_server_id_if_necessary(out, share.model);
      this._data_to_send += share_command(share.model._server_id, share.share_type, share.targetName, share.file_name);
      this._hub?.noteSent?.('share');
    }
    this._waiting_shares = [];
    return out;
  }

  /**
   * explicitly send a command
   * @private
   * @param {string} data
   * @param {boolean} [asks=false] the command asks the hub for something the program waits for (a load): the
   * request leaves after the current task instead of send_delay later
   * @memberof FileSystem
   */
  send(data: string, asks: boolean = false): void {
    // the connection that sends it may make the hub follow models for its session (HubConnection.handOver)
    this._hub?.noteSent?.(data);
    // while the hub does not answer, what is asked waits behind the last state
    // of the models changed meanwhile (see HubConnection.defer)
    if (this._hub && this._hub.isDeferring()) this._hub.defer(data);
    else this._data_to_send += data;
    FileSystem._send_data_to_hub_debounced();
    if (asks) FileSystem._send_after_task();
  }

  private static _sends_after_task = false;

  /**
   * the request planned by _send_data_to_hub_debounced leaves once the current task of the program ended: what it
   * asks and changes in this task still leaves in one request, and a load no longer waits send_delay (20 ms each,
   * for a program that loads one model after the other). Not when send_asks_now is false.
   * @static
   * @memberof FileSystem
   */
  static _send_after_task(): void {
    if (FileSystem._sends_after_task || !FileSystem.send_asks_now) return;
    FileSystem._sends_after_task = true;
    soon((): void => {
      FileSystem._sends_after_task = false;
      // a program that put its own function in place of the debounce (no flush) keeps its delay
      const planned = FileSystem._send_data_to_hub_debounced;
      if (planned && typeof planned.flush === 'function') planned.flush();
    });
  }

  /**
   * The connections that write the changes of the next request: one per hub. The models in memory are one table for
   * the program: with two connections to one hub, each wrote the same request, and the hub did it twice (a push, an
   * add(), the creation of a model). One that waits to send its changes again keeps the turn: the ones of the others
   * would come before. On a hub that does not number the requests they all write (HubConnection.unnumbered).
   * others: the ones that could have, with the one that writes in their place
   */
  private static _changes_takers(): { takers: FileSystem[]; others: { inst: FileSystem; taker: FileSystem }[] } {
    const takers: FileSystem[] = [];
    const others: { inst: FileSystem; taker: FileSystem }[] = [];
    for (const k in FileSystem._insts) {
      const inst = FileSystem._insts[k];
      const hub = inst._hub;
      if (!hub || !hub.acceptsChanges() || hub.waitsForOther?.()) continue;
      const taker = hub.unnumbered?.() ? undefined : takers.find(({ _hub }) => _hub.sameHub?.(hub));
      if (taker === undefined) takers.push(inst);
      else others.push({ inst, taker });
    }
    return { takers, others };
  }

  /**
   * debounced function to send data to the server
   * @private
   * @static
   * @return {*}
   * @memberof FileSystem
   */
  private static async _send_data_to_hub_func() {
    if (FileSystem._sending_data === true) {
      FileSystem._send_data_to_hub_debounced();
      return;
    }
    // the changed models are written now, no request sending data is in flight : the models the previous one
    // created have their real id. Written when they were queued, a change to such a model carried its
    // temporary id, unknown to the hub outside the request that created it : the hub dropped it
    const { takers, others } = FileSystem._changes_takers();
    const resyncing = takers.some((inst) => inst._hub.isResyncing());
    // while resyncing, the loads are answered with the state of the models : every change made before goes
    // in the batch
    // binary or JSON when every hub taking the batch reads it : the batch is written once for all of them
    const format = FileSystem.request_format;
    const writer =
      format !== 'text' && takers.length > 0 && takers.every((inst) => inst._hub.writesCommands())
        ? new CommandWriter(
            format,
            FileSystem.merge_ops && takers.every((inst) => inst._hub_has('list-ops')),
            FileSystem.merge_ops && takers.every((inst) => inst._hub_has('add'))
          )
        : undefined;
    let changes =
      takers.length > 0 && FileSystem._objects_to_send.size > 0
        ? FileSystem._get_chan_data(resyncing ? Infinity : FileSystem.max_batch_size, writer)
        : undefined;
    for (const inst of takers) changes = inst._write_waiting_shares(changes);
    for (const { inst, taker } of others) if (inst._has_waiting_shares()) changes = inst._write_waiting_shares(changes, taker);
    const map_prom: Promise<void>[] = [];
    // a load sees the changes made before it: the commands of a connection go once the hub answered the changes
    // another one to the same hub writes in its place
    const after: FileSystem[] = [];
    const writers: { hub: HubConnection; sent: Promise<void> }[] = [];
    for (const k in FileSystem._insts) {
      const inst = FileSystem._insts[k];
      const writes = takers.indexOf(inst) >= 0;
      if (!writes && inst._hub && !inst._hub.carriesUnanswered?.()) {
        after.push(inst);
        continue;
      }
      const sent = inst._send_data_to_hub_instance(writes ? changes : undefined);
      map_prom.push(sent);
      if (inst._hub && (!writes || changes !== undefined)) writers.push({ hub: inst._hub, sent });
    }
    for (const inst of after) {
      const before = writers.filter(({ hub }) => hub.sameHub?.(inst._hub) && !hub.unnumbered?.()).map(({ sent }) => sent);
      map_prom.push(before.length > 0 ? Promise.all(before).then(() => inst._send_data_to_hub_instance()) : inst._send_data_to_hub_instance());
    }
    try {
      await Promise.all(map_prom);
    } catch (error) {
      console.log(error);
      FileSystem._sending_data = false;
      return FileSystem.onConnectionError(4);
    }
    FileSystem._sending_data = false;
    // a closed connection takes nothing anymore : without the check, a change left at close() was tried again every
    // few ms for ever (and kept a Node process alive)
    if ((FileSystem._some_to_send() || others.some(({ inst }) => inst._has_waiting_shares())) && !FileSystem._hubs_deferring() && FileSystem._hubs_open() && !FileSystem._hubs_wait()) {
      this._send_chan();
    } else {
      SpinalEventEmitter.getInstance().emit(EventConnectorJS.SEND_RESPONSE_END);
    }
  }

  /**
   * send the data to the server
   * @private
   * @param {IFsData} [changes] the changed models written for this request
   * @return {*}
   * @memberof FileSystem
   */
  private _send_data_to_hub_instance(changes?: IFsData): Promise<void> {
    return this._hub.sendQueuedData(changes);
  }

  /**
   * apply an answer of the hub to the models
   * @param {string} responseText
   * @param {() => void} [afterEval] called once the models are updated,
   * before the load callbacks run
   * @memberof FileSystem
   */
  send_data_eval(responseText: HubAnswer, afterEval?: () => void): void {
    if (FileSystem._disp) console.log('resp ->', FileSystem._describe_answer(responseText));
    this._eval_hub_answer(responseText, true, afterEval, false);
  }

  /** a push of the hub; it may carry the data and the callbacks of loads (load_channel) */
  private make_channel_eval(responseText: HubAnswer, afterEval?: () => void): void {
    if (FileSystem._disp) console.log('chan ->', FileSystem._describe_answer(responseText));
    this._eval_hub_answer(responseText, true, afterEval, true);
  }

  /** an answer in JavaScript without the values it gives these models (they stay what other models refer to) */
  private static _without(answer: string, kept: Set<Model>): string {
    return answer.replace(/^((?:var )?tmp ?= ?)?FSo\[(\d+)\](?=[.;])/gm, (text, tmp, id) =>
      kept.has(FileSystem._models.get(Number(id))) ? `${tmp || ''}FileSystem._dropped` : text
    );
  }
  private static readonly _dropped = DROPPED;

  private static _describe_answer(answer: HubAnswer): any {
    if (answer === null || typeof answer === 'string') return answer;
    return answer.format === 'json' ? JSON.stringify(answer.data) : `[binary answer, ${answer.data.length} bytes]`;
  }

  /**
   * apply an answer of the hub : its operations (binary or JSON, SpinalHub 4.4.0), or the javascript of the older
   * hubs, evaluated. A model the hub sends again, to a new session after it restarted, keeps its instance : the
   * graph, the caches and the binds of the program reference it.
   * @private
   * @memberof FileSystem
   */
  private _eval_hub_answer(
    responseText: HubAnswer,
    withCallbacks: boolean,
    afterEval?: () => void,
    fromPush: boolean = false
  ): void {
    if (!responseText) return;
    // the order of the changes (SpinalHub 4.4.0): a push older than a local change not answered yet is kept aside
    const order = this._hub ? this._hub.order : undefined;
    // the models that keep their state: with changes another connection to the hub still has to send
    const kept = this._hub?.changedElsewhere?.(fromPush && typeof responseText === 'string');
    const _c: [nbCb: number, servId: number, error: boolean][] = []; // callbacks
    let setSince: Set<Model> | undefined; // the values of its own changes it gives, changed here again
    const created: { cb: SpinalLoadCallBack<Model>; _obj: Model }[] = [];
    const fresh: Model[] = []; // the models this answer creates
    // the models it sends, for the connection settling the changes held through a restart of the hub
    const sent: number[] | undefined = this._hub && this._hub.isHolding?.() ? [] : undefined;
    const _w = (sid: number, className: string): void => {
      if (sent !== undefined) sent.push(sid);
      const known = FileSystem._models.get(sid);
      if (known !== undefined && FileSystem._is_instance_of(known, className)) {
        return;
      }
      const _obj = FileSystem._create_model_by_name(className);
      if (sid != null && _obj != null) {
        _obj._server_id = sid;
        FileSystem._models.set(sid, _obj);
        FileSystem._stand_in_ends(sid, _obj);
        fresh.push(_obj);
        for (const [type, cb] of FileSystem._type_callbacks) {
          const mod_R: typeof Model =
            ModelProcessManager.spinal[type] || ModelProcessManager._def[type];
          if (mod_R && _obj instanceof mod_R) {
            created.push({ cb, _obj });
          }
        }
      }
    };
    FileSystem._sig_server = false;
    // no connection follows a model (none changed here lately, none waiting for the state of the hub): the models of
    // the answer are not shown to each of them (see signal_change). Nothing starts being followed while it is applied
    FileSystem._hubs_watch = FileSystem._any_hub_watches();
    try {
      if (typeof responseText === 'string') {
        if (kept !== undefined) responseText = FileSystem._without(responseText, kept);
        // FSo[id] of a model not in memory: a stand-in (see _stand_in)
        FileSystem._models.missing = FileSystem._stand_in;
        // a statement of the hub that throws (a model whose set throws, a method a model of another kind lacks) no
        // longer stops the rest of the answer (later values, temporary ids, callbacks: bug hunt 2026-12-19, round 14):
        // the line of the statement that threw is read from the stack of the error (V8: Node, Chrome, Edge; Firefox),
        // the statements after it are run; the first error is thrown after them, as for the binary and JSON answers.
        // No line in the stack (another engine, not an Error): the rest is not run, as before. Nothing is added to an
        // answer that runs through (a try per statement cost +45 % time and twice the memory on 400,000 statements)
        const __errs: unknown[] = [];
        const limit = (Error as any).stackTraceLimit;
        try {
          // the frame of the eval under the frames of the program's code
          if (typeof limit === 'number' && limit < 200) (Error as any).stackTraceLimit = 200;
          let statements: AnswerStatements | undefined;
          let start = 0;
          for (;;) {
            try {
              eval(statements === undefined ? responseText : statements.plain(start));
              break;
            } catch (error) {
              __errs.push(error);
              const line = evalLine(error);
              if (statements === undefined) statements = new AnswerStatements(responseText);
              const at = line === undefined ? -1 : statements.statementAt(line, start);
              if (at < start || at + 1 >= statements.count() || __errs.length >= 10000) break;
              start = at + 1;
            }
          }
        } finally {
          if (typeof limit === 'number') (Error as any).stackTraceLimit = limit;
          FileSystem._models.missing = undefined;
        }
        if (__errs.length > 1) console.error(`[hub] ${__errs.length - 1} more statements of the answer failed`);
        if (__errs.length > 0) throw __errs[0];
      } else {
        const target: AnswerTarget = {
          create: _w,
          // what an attribute or a list item refers to: a stand-in when not in memory (see _stand_in)
          model: (id) => FileSystem._models.get(id) ?? FileSystem._stand_in(id),
          callback: (cb, id, error) => {
            _c.push([cb, id, error]);
          },
          tmpId: (tmp, id) => {
            this._hub?.noteCreated?.(id);
            void FileSystem._tmp_id_to_real(tmp, id);
          },
          session: (inst, session) => {
            const fs: any = FileSystem._insts[inst];
            if (fs) fs._session_num = session;
            (FileSystem as any)._timeout_send_func();
          },
          poll: () => undefined,
          same: (cb, ids) => {
            if (this._hub) this._hub.resyncSame?.(cb, ids);
          },
          sameChunks: (cb, chunks) => {
            if (this._hub) this._hub.resyncSameChunks?.(cb, chunks);
          },
          seq: (id, n) => {
            if (fromPush && this._hub) this._hub.notePushed?.(id);
            if (order === undefined) return;
            if (fromPush) {
              order.pushed(id, n, FileSystem._models.get(id));
              // (a change, not a load: the order tells)
              kept?.delete(FileSystem._models.get(id));
            }
            else {
              const model = FileSystem._models.get(id);
              order.changeAnswered(id, n, model);
              // (set since the request left: that value leaves with the next one. An addition waits beside it, Val._set)
              if (model !== undefined && '_data' in model && typeof (model as any)._added !== 'number' && FileSystem._objects_to_send.has(model.model_id)) {
                (setSince ??= new Set()).add(model);
              }
              this._hub.tellAnswered?.(id, n, model);
            }
          },
          values: (id) => {
            const m = FileSystem._models.get(id);
            if ((kept !== undefined && kept.has(m)) || setSince?.has(m)) return DROPPED;
            const to = order === undefined ? m : order.values(id, m);
            if (sent !== undefined && m !== undefined && to === m) this._hub.beforeTold?.(m);
            return to;
          },
        };
        const missing =
          responseText.format === 'binary' ? applyBinary(responseText.data, target) : applyJson(responseText.data, target);
        if (missing > 0) console.warn(`[hub] an answer of the hub changed ${missing} models not in memory (skipped)`);
      }
    } catch (error) {
      console.error('[hub] error while applying an answer of the hub', error);
    } finally {
      // otherwise no local change would be sent anymore
      FileSystem._sig_server = true;
      FileSystem._hubs_watch = true;
      if (order !== undefined) order.endPush();
    }
    // before the callbacks : the program holds none of their arrays yet
    for (let i = 0; i < fresh.length; i++) ModelArrays.compact(fresh[i]);
    if (sent !== undefined) FileSystem._safely(() => this._hub.heldTold?.());
    if (afterEval) FileSystem._safely(afterEval);
    if (sent !== undefined && sent.length > 0) FileSystem._safely(() => this._hub.onHubModels?.(sent));
    for (const { cb, _obj } of created) FileSystem._safely(() => cb(_obj));
    if (!withCallbacks) return;
    // a load answered through the long poll: what its callback changes leaves at once, as after the answer of a
    // request (otherwise it waited for _have_model_changed_debounced, 250 ms per load then write)
    if (fromPush && _c.length > 0) FileSystem._plan_send_after_push();
    for (const [nbCb, servId, error] of _c) {
      const callback = FileSystem._callbacks[nbCb];
      if (typeof callback !== 'function') continue;
      // answered: forgotten (every load left its callback here for the life of the program)
      delete FileSystem._callbacks[nbCb];
      if (servId != 0 && typeof FileSystem._models.get(servId) === 'undefined') {
        // the model comes with a push of the channel not applied yet ; give
        // up after a while, so that the awaiting load does not hang forever
        const startedAt = Date.now();
        const interval = setInterval((): void => {
          if (typeof FileSystem._models.get(servId) !== 'undefined') {
            clearInterval(interval);
            FileSystem._safely(() => callback(FileSystem._models.get(servId), error));
            if (fromPush) FileSystem._plan_send_after_push();
          } else if (Date.now() - startedAt > FileSystem._callback_wait_timeout) {
            clearInterval(interval);
            FileSystem._safely(() => callback(undefined, true));
          }
        }, 200);
      } else {
        FileSystem._safely(() => callback(FileSystem._models.get(servId), error));
      }
    }
  }

  private static _is_instance_of(model: Model, className: string): boolean {
    const ctor =
      ModelProcessManager._def[className] || ModelProcessManager.spinal[className];
    if (ctor !== undefined && model.constructor === ctor) return true;
    return ModelProcessManager.get_object_class(model) === className;
  }

  /** an error in a callback of the program must not stop the connection */
  private static _safely(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      console.error('[hub] error in a callback', error);
    }
  }

  private async make_channel_loop(): Promise<void> {
    if (this._session_num <= 0) {
      // wait for the end of the 1st response from the server
      await SpinalEventEmitter.getInstance().waitEvt(
        EventConnectorJS.SEND_RESPONSE_END
      );
    }
    while (true) {
      const { data, afterEval } = await this._send_make_channel();
      // a timed-out channel poll yields no data ; skip the eval and re-open the
      // channel instead of eval(undefined)-ing on every reconnect cycle.
      if (!data) continue;
      FileSystem._in_mk_chan_eval = true;
      if (FileSystem._sending_data === true) {
        await SpinalEventEmitter.getInstance().waitEvt(
          EventConnectorJS.SEND_RESPONSE_END
        );
      }
      // (closed while it waited: another connection follows the models, and has newer states of them)
      if (this._hub.passedOn?.() !== true) this.make_channel_eval(data, afterEval());
      FileSystem._in_mk_chan_eval = false;
      SpinalEventEmitter.getInstance().emit(
        EventConnectorJS.SUBCRIBE_RESPONSE_END
      );
    }
  }

  private _send_make_channel(): Promise<{ data: HubAnswer; afterEval: () => (() => void) | undefined }> {
    return this._hub.pollChannel();
  }

  private static _send_after_push_planned: boolean = false;

  /**
   * after the callbacks of a push, on the next tick (the code after `await load()` runs in a microtask): the
   * changes waiting are sent now, as _send_data_to_hub_func does after the answer of a request
   * @private
   * @static
   * @memberof FileSystem
   */
  static _plan_send_after_push(): void {
    if (FileSystem._send_after_push_planned) return;
    FileSystem._send_after_push_planned = true;
    setTimeout((): void => {
      FileSystem._send_after_push_planned = false;
      if (
        FileSystem._objects_to_send.size === 0 ||
        FileSystem._in_mk_chan_eval ||
        FileSystem._hubs_deferring() ||
        !FileSystem._hubs_open()
      )
        return;
      FileSystem._have_model_changed_debounced.cancel();
      FileSystem._send_chan();
    }, 0);
  }

  static async _model_changed_func(): Promise<void> {
    if (FileSystem._in_mk_chan_eval === true) {
      await SpinalEventEmitter.getInstance().waitEvt(
        EventConnectorJS.SUBCRIBE_RESPONSE_END
      );
    }
    FileSystem._send_chan();
  }

  /**
   * send a request for a "push" channel.
   * Called in the server response
   * @private
   * @memberof FileSystem
   * @deprecated
   */
  private make_channel(): void {
    // Called in the server response
    // leave empty
  }

  /**
   * to be redefined to change the handling of a connection that gave up :
   * called only when the connection cannot be kept anymore (auto_reconnect off,
   * or no credentials to open a new session), the default handler exits the
   * process in Node. An outage the connection recovers from goes to
   * onConnectionStateChange.
   * @static
   * @memberof FileSystem
   */
  public static onConnectionError: (error_code: number) => void =
    FileSystem._onConnectionError;

  /**
   * to be redefined to follow the connection to the hub : called on every
   * change of state (connecting, connected, disconnected, reconnecting,
   * resyncing, refused, closed). refused : the hub refuses the credentials
   * (wrong password...), not a network problem. The default handler shows the popup in a browser and
   * does nothing in Node, the connection logs its events itself.
   * @static
   * @memberof FileSystem
   */
  public static onConnectionStateChange: (
    status: IConnectionStatus,
    fs: FileSystem
  ) => void = FileSystem._onConnectionStateChange;

  private static _onConnectionStateChange(status: IConnectionStatus): void {
    if (FileSystem.CONNECTOR_TYPE !== 'Browser' && !FileSystem.is_cordova) return;
    if (status.state === 'disconnected' || status.state === 'reconnecting') {
      FileSystem._onConnectionError(1);
    } else if (status.state === 'refused') {
      FileSystem._onConnectionError(5);
    } else if (status.state === 'connected' || status.state === 'resyncing') {
      FileSystem._onConnectionError(0);
    }
  }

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
  private static _onConnectionError(error_code: number): void {
    let msg = '';
    if (error_code === 0) {
      // Error resolved
      if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
        if (FileSystem.popup) FileSystem.popup.hide();
      } else {
        console.log('Reconnected to the server.');
      }
    } else if (error_code === 1) {
      // 1st disconnection
      if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
        msg = 'Disconnected from the server, trying to reconnect...';
      } else {
        console.error('Disconnected from the server, trying to reconnect...');
      }
    } else if (error_code === 5) {
      // a wrong password is not a lost connection
      if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
        msg = 'The server refused the login (user or password), trying again...';
      } else {
        console.error('The server refused the login (user or password), trying again...');
      }
    } else if (error_code === 2 || error_code === 3 || error_code === 4) {
      if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
        msg = 'Disconnected from the server, please refresh the window.';
      } else if (FileSystem.CONNECTOR_TYPE === 'Node') {
        console.error('Disconnected from the server.');
        // a failure: code 1 (it was 0, a container that restarts on failure took it for a normal end and left the
        // program stopped; pm2 restarts on either)
        process.exit(1);
      } else {
        console.error('Disconnected from the server.');
      }
    }
    if (msg !== '') {
      if (typeof FileSystem.popup === 'undefined') {
        FileSystem.popup = new NewAlertMsg({
          parent: document.getElementsByTagName('BODY')[0],
          msg: msg,
          btn: [
            {
              txt: 'reload page',
              click: window.location.reload.bind(window.location),
              backgroundColor: '#ff5b57',
            },
            {
              txt: 'close',
              backgroundColor: '#348fe2',
              click: function () {
                return FileSystem.popup.hide();
              },
            },
          ],
        });
      } else {
        FileSystem.popup.show();
      }
      if (error_code === 2 || error_code === 3 || error_code === 4) {
        FileSystem.popup.show_btn();
      } else {
        FileSystem.popup.hide_btn();
      }
      FileSystem.popup.setMsg(msg);
    }
  }

  /** the connections of the FileSystems not closed (HubConnection.handOver) */
  static _open_hubs(): HubConnection[] {
    const hubs: HubConnection[] = [];
    for (const k in FileSystem._insts) {
      const hub = FileSystem._insts[k]._hub;
      if (hub) hubs.push(hub);
    }
    return hubs;
  }

  /**
   * get the first running inst
   * @static
   * @return {*}  {FileSystem}
   * @memberof FileSystem
   */
  static get_inst(): FileSystem {
    for (const k in FileSystem._insts) {
      return FileSystem._insts[k];
    }
  }

  /** a connection not closed (one that gave up is still among the instances), to the hub of fs when it is given; the hub answers it, if there is one */
  static _open_inst(fs?: FileSystem): FileSystem | undefined {
    const open = Object.values(FileSystem._insts).filter(({ _hub }) => _hub && !_hub.isClosed() && (fs === undefined || _hub.sameHub?.(fs._hub)));
    return open.find(({ _hub }) => _hub.healthy?.()) || open[0];
  }

  /**
   * calls callback for every model of the hub in memory, with its server id.
   * Unlike a walk of FileSystem._objects, works with more than 2^23 models
   * @static
   * @param {(model: Model, serverId: number) => void} callback
   * @memberof FileSystem
   */
  public static forEachModel(
    callback: (model: Model, serverId: number) => void
  ): void {
    FileSystem._models.forEach(callback);
  }

  /**
   * @static
   * @param {IFsData} out
   * @param {Model} obj
   * @memberof FileSystem
   */
  static set_server_id_if_necessary(out: IFsData, obj: Model): void {
    if (obj._server_id == null) {
      // registering
      obj._server_id = FileSystem._get_new_tmp_server_id();
      FileSystem._tmp_objects[obj._server_id] = obj;
      if (out.registered) out.registered.push(obj);
      // new object
      let ncl = ModelProcessManager.get_object_class(obj);
      if (obj._underlying_fs_type != null) {
        if (out.w) out.w.setType(obj._server_id, ncl);
        else out.mod += `T ${obj._server_id} ${ncl} `;
        ncl = obj._underlying_fs_type();
      }
      if (out.w) out.w.create(obj._server_id, ncl);
      else out.cre += `N ${obj._server_id} ${ncl} `;
      // data. Past max_write_depth new models nested in one another, written after, from the top (_get_chan_data):
      // a chain of new models some thousand deep overflowed the stack, and the change was dropped (bug hunt
      // 2026-12-19, round 12)
      if (out.deferred !== undefined && (out.depth || 0) >= FileSystem.max_write_depth) {
        out.deferred.push(obj);
      } else {
        out.depth = (out.depth || 0) + 1;
        try {
          obj._get_fs_data(out);
        } finally {
          out.depth--;
        }
      }
    }
  }

  /** new models nested in one another written by one call (see set_server_id_if_necessary) */
  static max_write_depth = 200;

  /** the length of the changes written in a batch (bytes of the binary or JSON commands, or text) */
  static _written_size(out: IFsData): number {
    return out.w ? out.w.size() : out.cre.length + out.mod.length;
  }

  /**
   * set_server_id_if_necessary, when the batch has room left for a new model (out.budget) : false otherwise,
   * nothing is written and the container of obj waits for a next batch (out.later)
   * @static
   * @param {IFsData} out
   * @param {Model} obj
   * @return {*}  {boolean} obj has an id
   * @memberof FileSystem
   */
  static _register(out: IFsData, obj: Model): boolean {
    if (obj._server_id != null) return true;
    if (out.budget !== undefined && FileSystem._written_size(out) >= out.budget) return false;
    FileSystem.set_server_id_if_necessary(out, obj);
    return true;
  }

  /** runs fn as an answer of the hub: the changes it makes are not sent back */
  static _apply_from_hub(fn: () => void): void {
    const before = FileSystem._sig_server;
    FileSystem._sig_server = false;
    try {
      fn();
    } catch (error) {
      console.error('[hub] error while applying a value of the hub kept aside', error);
    } finally {
      FileSystem._sig_server = before;
    }
  }

  /**
   * send changes of m to instances.
   * @static
   * @param {Model} m
   * @memberof FileSystem
   */
  /** false while an answer of the hub is applied and no connection follows a model: see _eval_hub_answer */
  private static _hubs_watch: boolean = true;

  private static _any_hub_watches(): boolean {
    for (const k in FileSystem._insts) {
      const hub = FileSystem._insts[k]._hub;
      // (a connection that does not say is taken as following some)
      if (hub && (hub.watchesRemoteChanges === undefined || hub.watchesRemoteChanges())) return true;
    }
    return false;
  }

  static signal_change(m: Model): void {
    if (FileSystem._sig_server) {
      for (const k in FileSystem._insts) {
        const hub = FileSystem._insts[k]._hub;
        if (hub) hub.onLocalChange(m);
      }
      FileSystem._objects_to_send.set(m.model_id, m);
      this._have_model_changed_debounced();
    } else if (FileSystem.replay_window > 0 && FileSystem._hubs_watch) {
      // a change the hub sent
      for (const k in FileSystem._insts) {
        const hub = FileSystem._insts[k]._hub;
        if (hub) hub.onRemoteChange?.(m);
      }
    }
  }

  /**
   * called by the models before a local change : the connection keeps the
   * state the model had, to tell after a restart of the hub whether the hub
   * lost the change or another program changed the model since
   * @static
   * @param {Model} m
   * @memberof FileSystem
   */
  static before_change(m: Model): void {
    if (!FileSystem._sig_server || m._server_id == null || FileSystem.replay_window <= 0) return;
    for (const k in FileSystem._insts) {
      const hub = FileSystem._insts[k]._hub;
      if (hub) hub.onBeforeChange?.(m);
    }
  }

  /**
   * @static
   * @param {number} tmp_id
   * @param {number} res
   * @return {*}  {void}
   * @memberof FileSystem
   */
  static async _tmp_id_to_real(tmp_id: number, res: number): Promise<void> {
    const tmp = FileSystem._tmp_objects[tmp_id];
    // (created by two hubs: the program has it with the id of the first that answered)
    if (tmp === undefined) return;
    FileSystem._models.set(res, tmp);
    tmp._server_id = res;
    delete FileSystem._tmp_objects[tmp_id];
    FileSystem._stand_in_ends(res, tmp);

    const ptr = FileSystem._ptr_to_update[tmp_id];
    if (ptr != null) {
      delete FileSystem._ptr_to_update[tmp_id];
      // every pointer to the model : two of them written in one batch kept the temporary id in the first one
      // (bug hunt 2026-12-19, round 12)
      for (const p of Array.isArray(ptr) ? ptr : [ptr]) {
        // not a pointer set to another model meanwhile
        if (p.data.model == null || p.data.model === tmp) p.data.value = res;
      }
    }
    FileSystem.signal_change(tmp);
    if (FileSystem._files_to_upload[tmp_id] != null && tmp.file != null) {
      const p = FileSystem._files_to_upload[tmp_id];
      delete FileSystem._files_to_upload[tmp_id];
      // sent through interruptions ; a failure is logged and kept in p.upload_error
      uploadPath(p, FileSystem._open_inst() || FileSystem.get_inst()).catch((): void => undefined);
    }
  }

  private static _fallback_classes: Map<string, any> = new Map();

  /** a plain model of the type name, for a registered class that can't be built without arguments */
  private static _fallback_model(name: string, error: unknown): any {
    let ctor = FileSystem._fallback_classes.get(name);
    if (ctor === undefined) {
      console.error(
        `[hub] the class registered for the type "${name}" throws when built without arguments : its models are loaded as plain models of that type`,
        error
      );
      ctor = class extends (ModelProcessManager._def['Model'] as any) {};
      // its type, for the writes and FileSystem._is_instance_of
      ctor._constructorName = name;
      Object.defineProperty(ctor, 'name', { value: name });
      FileSystem._fallback_classes.set(name, ctor);
    }
    return new ctor();
  }

  private static _create_model_by_name(name: string): any {
    if (typeof name !== 'string') {
      return name; // for old spinalcore version
    }
    if (typeof ModelProcessManager._def[name] !== 'undefined') {
      try {
        return new ModelProcessManager._def[name]();
      } catch (error) {
        // a class registered for the type that throws when built without arguments: the exception stopped the
        // whole answer (every model after it, the callbacks of its loads, which never came) ; the model is kept as
        // a plain model of that type instead (bug hunt 2026-12-19, round 12)
        return FileSystem._fallback_model(name, error);
      }
    }
    if (typeof ModelProcessManager.spinal[name] === 'undefined') {
      if (FileSystem.debug === true) {
        console.warn(`Got Model type \"${name}\" from hub but not registered.`);
      }
      ModelProcessManager.spinal[name] = new Function(
        `return class ${name} extends ModelProcessManager._def[\"Model\"] {}`
      )();
      // its type: _constructorName was the one of Model (inherited), so get_object_class gave "Model": a type
      // registered later did not match the instance, the next answer sending the model again (after a restart of
      // the hub) built a new one in its place (the program's references and binds on the old one) ; deep_copy,
      // File.model_type wrote "Model" (bug hunt 2026-12-19, round 12)
      (ModelProcessManager.spinal[name] as any)._constructorName = name;
      return new ModelProcessManager.spinal[name]();
    }
    return new ModelProcessManager.spinal[name]();
  }

  /**
   * @deprecated
   * @static
   * @param {*} _child
   * @param {*} _parent
   * @return {*}  {*}
   * @memberof FileSystem
   */
  static extend(_child: any, _parent: any): any {
    throw 'FileSystem.extend is a legacy function, do not use';
  }

  /**
   * @private
   * @static
   * @return {*}  {number}
   * @memberof FileSystem
   */
  private static _get_new_tmp_server_id(): number {
    FileSystem._cur_tmp_server_id++;
    if (FileSystem._cur_tmp_server_id % 4 === 0) {
      FileSystem._cur_tmp_server_id++;
    }
    return FileSystem._cur_tmp_server_id;
  }

  /**
   * send changes. They are written when the request leaves (_send_data_to_hub_func), the changed models
   * stay in _objects_to_send until then : a model changed a thousand times meanwhile is sent once, with its
   * last state
   * @private
   * @static
   * @memberof FileSystem
   */
  static _send_chan(): void {
    FileSystem._send_data_to_hub_debounced();
  }

  /**
   * true while the connection of an instance is not closed
   * @private
   * @static
   * @return {*}  {boolean}
   * @memberof FileSystem
   */
  private static _hubs_open(): boolean {
    for (const k in FileSystem._insts) {
      const hub = FileSystem._insts[k]._hub;
      if (hub && !hub.isClosed()) return true;
    }
    return false;
  }

  /** every connection waits for what became of the last request of one that closed, which plans the next one (HubConnection.ask) */
  private static _hubs_wait(): boolean {
    return FileSystem._open_hubs().every((hub) => hub.isClosed() || hub.waitsForClosed?.() === true);
  }

  /**
   * true when the connection of every instance waits for the hub
   * @private
   * @static
   * @return {*}  {boolean}
   * @memberof FileSystem
   */
  private static _hubs_deferring(): boolean {
    let instances = 0;
    for (const k in FileSystem._insts) {
      const hub = FileSystem._insts[k]._hub;
      if (!hub || !hub.isDeferring()) return false;
      instances++;
    }
    return instances > 0;
  }

  /**
   * writes the changed models, until the batch reaches budget
   * @private
   * @static
   * @param {number} budget
   * @return {*}  {IFsData}
   * @memberof FileSystem
   */
  /** what a batch holds so far (see _out_rollback) */
  private static _out_mark(out: IFsData): any {
    return { cre: out.cre.length, mod: out.mod.length, registered: out.registered.length, later: out.later.length, w: out.w !== undefined ? out.w.mark() : undefined, ops: out.ops !== undefined ? out.ops.length : 0 };
  }

  /** takes back what was written in a batch since mark: its new models forget their temporary id */
  private static _out_rollback(out: IFsData, mark: any): void {
    out.cre = out.cre.slice(0, mark.cre);
    out.mod = out.mod.slice(0, mark.mod);
    for (const model of out.registered.splice(mark.registered)) {
      const tmp = model._server_id;
      if (tmp == null || FileSystem._tmp_objects[tmp] !== model) continue;
      delete FileSystem._tmp_objects[tmp];
      delete FileSystem._ptr_to_update[tmp];
      delete FileSystem._files_to_upload[tmp];
      model._server_id = undefined;
    }
    out.later.length = mark.later;
    if (out.ops !== undefined) out.ops.length = mark.ops;
    out.deferred.length = 0;
    out.depth = 0;
    if (out.w !== undefined && mark.w !== undefined) out.w.rollback(mark.w);
  }

  /** called by a list before a change made here, after before_change: see HubConnection.noteOwn */
  static _list_change(list: Model, change: ListChange): void {
    if (list._server_id == null || FileSystem.replay_window <= 0) return;
    for (const k in FileSystem._insts) FileSystem._insts[k]._hub?.noteOwn?.(list, change);
  }

  /** a changed model a connection keeps until the hub gave its state (HubConnection.waitsForHub) */
  static _waits_for_hub(model: Model): boolean {
    for (const k in FileSystem._insts) if (FileSystem._insts[k]._hub?.waitsForHub?.(model)) return true;
    return false;
  }

  /** changed models can leave now (the ones that wait for the state of the hub leave once it came) */
  private static _some_to_send(): boolean {
    // (what connections left waits for its turn, which plans its request)
    const left = HubConnection.leftTurn();
    if (left !== undefined && left.now) return true;
    for (const model of FileSystem._objects_to_send.values()) if (!FileSystem._waits_for_hub(model) && !(left !== undefined && left.has(model))) return true;
    return false;
  }

  private static _get_chan_data(budget: number, writer?: CommandWriter): IFsData {
    const out: IFsData = { cre: '', mod: '', budget, later: [], taken: [], registered: [], w: writer, deferred: [], depth: 0 };
    let nb_model = 0;
    const left = HubConnection.leftTurn();
    for (const [id, model] of FileSystem._objects_to_send) {
      if (left !== undefined && left.has(model) !== left.now) continue;
      if (left !== undefined && left.now && nb_model >= left.most) break;
      if (nb_model >= FileSystem.send_model_limit || FileSystem._written_size(out) >= budget) break;
      if (FileSystem._waits_for_hub(model)) continue;
      nb_model++;
      FileSystem._objects_to_send.delete(id);
      // a stand-in of a model the hub has (see _stand_in): writing its empty state would empty the real model
      if ((model as any)._hub_stand_in === true) continue;
      out.taken.push(model);
      const mark = FileSystem._out_mark(out);
      try {
        model._get_fs_data(out);
        while (out.deferred.length > 0) out.deferred.pop()._get_fs_data(out);
        // (not one the batch had no room for: its state is not one the hub had)
        if (FileSystem.replay_window > 0 && out.later.indexOf(model, mark.later) < 0) {
          const added = out.ops !== undefined && out.ops.length > mark.ops ? out.ops.slice(mark.ops).find((op) => op.model === model)?.added : undefined;
          for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (hub) hub.onWritten?.(model, added);
          }
        }
      } catch (error) {
        // the others are sent : a model that can't be written stopped every change after it. What it wrote is taken
        // back: a command written in part made the whole batch malformed (refused by the hub; 2.7 then threw reading
        // it back, the changes after it waited for ever), and its new models forget their temporary id (bug hunt
        // 2026-12-19, round 12)
        FileSystem._out_rollback(out, mark);
        console.error(
          `[hub] a ${ModelProcessManager.get_object_class(model)} cannot be sent to the hub, its change is dropped`,
          error
        );
      }
    }
    if (left !== undefined && left.now) out.left = left.tries;
    // after the loop, which would take them again
    for (const model of out.later) FileSystem._objects_to_send.set(model.model_id, model);
    return out;
  }

  /**
   * @private
   * @static
   * @memberof FileSystem
   * @deprecated
   * do not remove used in eval
   */
  private static _timeout_send_func(): void {}

  /**
   * @static
   * @return {*}  {*}
   * @memberof FileSystem
   */
  public static _my_xml_http_request(): any {
    if (FileSystem.CONNECTOR_TYPE === 'Browser') {
      if (window.XMLHttpRequest) {
        return new XMLHttpRequest();
      }
      if (window.ActiveXObject) {
        return new ActiveXObject('Microsoft.XMLHTTP');
      }
      return alert(
        'Your browser does not seem to support XMLHTTPRequest objects...'
      );
    } else if (FileSystem.CONNECTOR_TYPE === 'Node') {
      if (!FileSystem._XMLHttpRequest) {
        const XMLHttpRequest_node = require('xhr2');
        FileSystem._XMLHttpRequest = XMLHttpRequest_node;
      }
      return new FileSystem._XMLHttpRequest();
    } else {
      console.error('you must define CONNECTOR_TYPE');
    }
  }
}

function share_command(server_id: number, share_type: number, targetName: string, file_name: string): string {
  return `h ${server_id} ${share_type} ${encodeURI(targetName)} ${encodeURI(file_name)} `;
}

/** calls f after the current task: setImmediate where there is one (Node), a 0 ms timer elsewhere (browsers have none) */
function soon(f: () => void): void {
  if (typeof setImmediate === 'function') setImmediate(f);
  else setTimeout(f, 0);
}

/** FileSystem.resync_hashes from SPINAL_RESYNC_HASHES (Node), 'off' otherwise */
function readResyncHashes(): 'off' | 'check' | 'on' {
  const env = typeof process !== 'undefined' && process.env ? process.env.SPINAL_RESYNC_HASHES : undefined;
  return env === 'check' || env === 'on' ? env : 'off';
}

/**
 * the statements of the JavaScript of an answer of the hub (bug hunt 2026-12-19, round 14): one starts a line with
 * FSo[, _w(, _c., var or FileSystem.; the lines of a set_attr and the tmp. lines of a list go with the one before.
 * plain(i): the text from statement i, after the declaration of FSo and dUriC; statementAt: the statement of a line
 * of that text
 */
export class AnswerStatements {
  private static readonly START = /(^|\n)(?=FSo\[|_w\(|_c\.|var |FileSystem\.)/g;
  private readonly starts: number[] = [0];
  private readonly lines: number[] = [1]; // the line of each start in the text (from 1)
  private readonly head: string;
  constructor(private readonly text: string) {
    const re = AnswerStatements.START;
    re.lastIndex = 0;
    let line = 1;
    let counted = 0;
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
      if (!m[1]) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }
      const at = m.index + 1;
      for (let i = text.indexOf('\n', counted); i !== -1 && i < at; i = text.indexOf('\n', i + 1)) {
        line++;
        counted = i + 1;
      }
      this.starts.push(at);
      this.lines.push(line);
    }
    const first = text.slice(0, this.starts.length > 1 ? this.starts[1] - 1 : text.length);
    this.head = /^var FSo=[^\n]*$/.test(first) ? first : '';
  }
  count(): number {
    return this.starts.length;
  }
  plain(start: number): string {
    return (start > 0 && this.head ? `${this.head}\n` : '') + this.text.slice(this.starts[start]);
  }
  /** the statement at line (from 1) of plain(start); -1 for the declaration */
  statementAt(line: number, start: number): number {
    const withHead = start > 0 && this.head !== '';
    if (withHead && line === 1) return -1;
    const original = line - (withHead ? 2 : 1) + this.lines[start];
    let lo = start;
    let hi = this.lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lines[mid] <= original) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}

/** the line (from 1) of the eval'd answer a thrown error comes from, read from its stack; undefined when unknown */
function evalLine(error: any): number | undefined {
  const stack = error && typeof error.stack === 'string' ? (error.stack as string) : '';
  // V8: "at eval (eval at f (file:1:2), <anonymous>:LINE:COL)"; Firefox: "file line 1 > eval:LINE:COL"; the last
  // one is the eval of the answer (an eval of the program's code it called comes before)
  let found: number | undefined;
  const re = /(?:\(eval at [^\n]*<anonymous>:(\d+):\d+\)| > eval:(\d+):\d+)/g;
  for (let m = re.exec(stack); m !== null; m = re.exec(stack)) found = Number(m[1] || m[2]);
  return found;
}
