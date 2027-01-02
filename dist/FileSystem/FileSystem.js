"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GraphSearchError = exports.AnswerStatements = exports.FileSystem = void 0;
const ModelProcessManager_1 = require("../ModelProcessManager");
const ModelArrays_1 = require("../Models/ModelArrays");
const NewAlertMsg_1 = require("../Utils/DomHelper/NewAlertMsg");
const connectorVersion_1 = require("../Utils/connectorVersion");
const Directory_1 = require("./Models/Directory");
const HubConnection_1 = require("./HubConnection");
const HubList_1 = require("./HubList");
const HubRefusedError_1 = require("./HubRefusedError");
const ModelTable_1 = require("./ModelTable");
const PathTransfer_1 = require("./PathTransfer");
const HubAnswer_1 = require("./HubAnswer");
const ChangeOrder_1 = require("./ChangeOrder");
const HubCommands_1 = require("./HubCommands");
const axios_1 = __importDefault(require("axios"));
const hubTls_1 = require("../Utils/hubTls");
const SpinalEventEmitter_1 = require("../Utils/SpinalEventEmitter");
const debounced_1 = require("../Utils/debounced");
var EventConnectorJS;
(function (EventConnectorJS) {
    EventConnectorJS["SEND_RESPONSE_END"] = "spinalhub:send:response:end";
    EventConnectorJS["SUBCRIBE_RESPONSE_END"] = "spinalhub:subscribe:response:end";
})(EventConnectorJS || (EventConnectorJS = {}));
/**
 * intance of the connection to an server
 * @export
 * @class FileSystem
 */
class FileSystem {
    /** the answer to a range of a time series (also called by the JavaScript answers) */
    static _ts_values(cb, more, values) {
        const f = FileSystem._series_callbacks.get(cb);
        if (f === undefined)
            return;
        FileSystem._series_callbacks.delete(cb);
        FileSystem._safely(() => f(values, more, false));
    }
    /** the answer to the figures of a time series (also called by the JavaScript answers) */
    static _ts_figures(cb, values) {
        FileSystem._ts_values(cb, false, values);
    }
    /** the answer to a range of a text series: (date or ms, text) flat (also called by the JavaScript answers) */
    static _ts_texts(cb, more, values) {
        FileSystem._ts_values(cb, more, values);
    }
    /** the answer to a graph search (also called by the JavaScript answers) */
    static _found(cb, status, truncated, visited, ids, meta, extra) {
        const f = FileSystem._find_callbacks.get(cb);
        if (f === undefined)
            return;
        FileSystem._find_callbacks.delete(cb);
        const answer = { status, truncated, visited, ids, meta };
        if (extra !== undefined)
            answer.extra = extra;
        FileSystem._safely(() => f(answer));
    }
    static _stand_in(server_id) {
        let model = FileSystem._stand_ins.get(server_id);
        if (model === undefined) {
            model = new ModelProcessManager_1.ModelProcessManager._def['Model']();
            model._server_id = server_id;
            model._hub_stand_in = true;
            FileSystem._stand_ins.set(server_id, model);
            console.warn(`[hub] an answer of the hub refers to model ${server_id}, not in memory: a stand-in keeps its place, never written`);
        }
        return model;
    }
    /** the model a stand-in stands for is here (created by the hub, or its id came): it takes its place in what holds it */
    static _stand_in_ends(server_id, model) {
        const stand = FileSystem._stand_ins.get(server_id);
        if (stand === undefined)
            return;
        FileSystem._stand_ins.delete(server_id);
        FileSystem._apply_from_hub(() => {
            for (const parent of Array.from(stand._parents)) {
                const names = typeof parent.length === 'number' ? Object.keys(Array.from(parent)) : Array.from(parent._attribute_names || []);
                // (no change of the list: what waits to be pushed stays)
                const ops = parent._merge_ops;
                for (const name of names)
                    if (parent[name] === stand)
                        parent.mod_attr(name, model);
                if (ops !== undefined || parent._merge_ops !== undefined)
                    parent._merge_ops = ops;
            }
        });
    }
    _loaded_paths() {
        return this._paths === undefined ? [] : Array.from(this._paths);
    }
    /** the last ones only (a program that loads thousands of files is no program of a limited account) */
    _note_path(path) {
        const paths = this._paths;
        if (paths === undefined)
            return;
        paths.delete(path);
        paths.add(path);
        if (paths.size > FileSystem._max_paths)
            paths.delete(paths.values().next().value);
    }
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
    _hub_reads_commands() {
        const v = this._hub_version;
        return v !== null && (v[0] > 4 || (v[0] === 4 && v[1] >= 4));
    }
    /** the hub keeps what a session made, linked by nothing, while the session lives (HubLedger; seen on 4.7.1) */
    _hub_keeps_session_models() {
        const v = this._hub_version;
        if (v === null)
            return false;
        return v[0] !== 4 ? v[0] > 4 : v[1] !== 7 ? v[1] > 7 : v[2] >= 1;
    }
    /** the hub sends the data of the loads through the long poll when asked (SpinalHub 4.4.0) */
    _hub_loads_in_channel() {
        return FileSystem.load_channel && this._hub_reads_commands();
    }
    /** the hub follows the versions of the lists, and this connector asks it to (FileSystem.list_delta) */
    _hub_list_delta() {
        const features = this._hub_features;
        return FileSystem.list_delta && FileSystem.answer_format === 'binary' && features != null && features.includes('list-delta');
    }
    /**
     * what the versions of the lists the hub gives are tied to: the session (they say nothing in another one, nor
     * after a restart of the hub). Undefined: no version is kept
     */
    _list_epoch() {
        const session = this._session_num;
        return this._hub_list_delta() && session != null && session !== -1 && session !== -2 ? session : undefined;
    }
    /**
     * the hub knows the nodes of a graph as models (SpinalHub 4.7.0 alpha, 'graph-node') and this program loaded the
     * graph entry point: the session asks for their operations (X-Spinal-Lists: nodes). Only with binary answers
     */
    _hub_graph_nodes() {
        const features = this._hub_features;
        return (FileSystem._graph !== undefined &&
            FileSystem.answer_format === 'binary' &&
            features != null &&
            features.includes('graph-node'));
    }
    /**
     * what the versions of the nodes the hub gives are tied to, as for the lists: the session. Undefined: no version
     * is kept (no session, or the session does not ask for the nodes)
     */
    _node_epoch() {
        const session = this._session_num;
        return this._hub_graph_nodes() && session != null && session !== -1 && session !== -2 ? session : undefined;
    }
    /** the hub answers the load if different (H) with the branches it has the same */
    _hub_has_resync_hashes() {
        return this._hub_features.includes('resync-hashes');
    }
    /**
     * the hub names this feature in PowerBy: 'resync-chunks' (H with chunks of lists), 'list-ops' (A and X: append to a
     * list, remove from it), 'add' (I: add to a value), SpinalHub 4.5.0
     */
    _hub_has(feature) {
        return this._hub_features.includes(feature);
    }
    _hub_reads_session_header() {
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
    _session_transport(session, params = '', kind = 'poll') {
        const inUrl = FileSystem._connector_in_url();
        const readsHeader = this._hub_reads_session_header();
        const headers = inUrl ? {} : { 'X-Spinal-Session': String(session) };
        const sInUrl = kind === 'file' ? inUrl && readsHeader : inUrl || !readsHeader;
        const parts = [];
        if (params)
            parts.push(params);
        if (sInUrl)
            parts.push(`s=${encodeURIComponent(String(session))}`);
        return { query: parts.length ? `?${parts.join('&')}` : '', headers };
    }
    static _connector_in_url() {
        return FileSystem.CONNECTOR_TYPE === 'Browser' && (FileSystem.is_cordova || !/^\/(?!\/)/.test(FileSystem.url_com));
    }
    constructor({ protocol, url, port, home_dir, userid, password, sessionId, accessToken, tls, hubs, }) {
        /**
         * @private
         * @type {string}
         * @memberof FileSystem
         */
        this._url = '127.0.0.1';
        /**
         * @private
         * @type {(string | number)}
         * @memberof FileSystem
         */
        this._port = '8888';
        /**
         * @private
         * @type {string}
         * @memberof FileSystem
         */
        this._accessToken = null;
        // default values
        this._data_to_send = '';
        // share_model of models without an id yet : written with the batch that creates them (_write_waiting_shares)
        this._waiting_shares = [];
        this._session_num = -2;
        /** the version of the hub [major, minor, patch], from the PowerBy header of its answers, null until known */
        this._hub_version = null;
        /** the features the hub names in PowerBy, in parentheses after its version ("SpinalHub v4.4.0 (resync-hashes)") */
        this._hub_features = [];
        /** the loads the hub said it refuses (X-Spinal-Refused), until their callback is called */
        this._refused_loads = new Set();
        /** the paths the program loaded: an account with limited rights gets them again by their path (HubConnection.resync) */
        this._paths = new Set();
        this._protocol = protocol ? protocol : 'http:';
        this._tls = tls;
        this._url = url;
        this._port = port;
        // (a page asks its own origin, whatever the hub announces: what is in front of the pair finds the writer)
        const first = { protocol: this._protocol, url, port: port == null ? '' : String(port) };
        const node = FileSystem.CONNECTOR_TYPE === 'Node';
        const others = hubs && hubs.length > 0 ? hubs : node ? (0, HubList_1.hubsFromEnv)(first) : [];
        this._hub_list = new HubList_1.HubList(first, others, node || FileSystem.is_cordova);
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
        }
        else {
            FileSystem._insts[this._num_inst]._session_num = sessionId;
        }
        this._axiosInst = this._make_axios({ authorization: this._accessToken });
        // the credentials open a new session when the hub restarts
        this._hub = new HubConnection_1.HubConnection(this, userid, password);
        this.make_channel_loop();
    }
    /** what sends the requests of this connection, with these headers on each */
    _make_axios(headers) {
        const instance = axios_1.default.create({
            headers,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            ...FileSystem._get_keep_alive_agents(),
        });
        // a request holds a session, a token or the credentials: with several hubs, it goes to the ones of the list only
        // and follows no redirection. (a page cannot stop XMLHttpRequest from following one: fetch, without the progress of
        // the uploads. A page of a hub has one address, its origin)
        instance.interceptors.request.use((config) => {
            if (this._hub_list.plain)
                return config;
            if (FileSystem.CONNECTOR_TYPE === 'Node')
                config.maxRedirects = 0;
            else {
                config.adapter = 'fetch';
                config.fetchOptions = { ...config.fetchOptions, redirect: 'error' };
                config.onUploadProgress = undefined;
            }
            return config;
        });
        if (FileSystem.CONNECTOR_TYPE === 'Node') {
            // the client certificate of the moment (read again when its files change) on every request of this connection
            // (session, long poll, files) : https only, a plain http hub is not affected
            instance.interceptors.request.use((config) => {
                try {
                    const agent = this._https_agent();
                    if (agent)
                        config.httpsAgent = agent;
                }
                catch (error) {
                    if (/^https:/.test(this._protocol) || /^https:/.test(String(config.url || '')))
                        throw error;
                }
                return config;
            });
        }
        return instance;
    }
    /** the requests go to another hub of the pair from now on (HubConnection.moveTo) */
    _move_to(address) {
        this._protocol = address.protocol;
        this._url = address.url;
        this._port = address.port;
    }
    /** the address of the hub that writes, when a connection knows the hub of this address as one of its pair */
    static _address_now(address) {
        for (const k in FileSystem._insts) {
            const hubs = FileSystem._insts[k]._hub_list;
            if (!hubs || !hubs.follows || !hubs.paired || !hubs.has(address))
                continue;
            // (what goes to an https address does not leave in http: this connection was given both)
            return address.protocol === 'https:' && hubs.current.protocol !== 'https:' ? address : hubs.current;
        }
        return address;
    }
    /** X-Spinal-Refused: the loads of a request the hub refused (their callback numbers), before its answer is applied */
    _loads_refused(header) {
        if (header === undefined)
            return;
        for (const word of header.split(',')) {
            const nb = Number(word);
            if (Number.isSafeInteger(nb) && typeof FileSystem._callbacks[nb] === 'function')
                this._refused_loads.add(nb);
        }
    }
    /**
     * the https.Agent of the requests of this connection (Node) : keep-alive, with the client certificate and the
     * authorities of its TLS files (read again when they change). Throws when its TLS files can't be read.
     */
    _https_agent() {
        return (0, hubTls_1.hubHttpsAgent)(this._tls_files());
    }
    /** the TLS files of this connection : its own, else FileSystem.tls, else the environment */
    _tls_files() {
        return (0, hubTls_1.effectiveTls)(this._tls, FileSystem.tls);
    }
    /**
     * Build (once) the Node http/https keep-alive agents. In the browser axios
     * ignores these, so we return nothing there.
     * @private
     * @static
     * @return {{ httpAgent?: any; httpsAgent?: any }}
     * @memberof FileSystem
     */
    static _get_keep_alive_agents() {
        if (FileSystem.CONNECTOR_TYPE !== 'Node')
            return {};
        if (!FileSystem._httpAgent) {
            // the long-poll holds one socket for ~30s, so keep the pool generous to avoid head-of-line blocking between
            // the channel GET and write POSTs ; an idle connection is closed before the hub closes it (after 3 minutes) :
            // a request sent on it as the hub closes it gets no answer (socket hang up). See hubTls.
            // empty in a bundle for the browser (the "browser" field of package.json), where a page may define
            // window.global
            const httpAgent = (0, hubTls_1.hubHttpAgent)();
            if (!httpAgent)
                return {};
            FileSystem._httpAgent = httpAgent;
            // without a client certificate ; the requests of a connection get theirs from _https_agent
            FileSystem._httpsAgent = (0, hubTls_1.hubHttpsAgent)(undefined);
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
    getConnectionStatus() {
        return this._hub.getStatus();
    }
    /**
     * stops the connection : no request leaves anymore
     * @memberof FileSystem
     */
    close() {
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
    static hasPendingChanges() {
        let open = false;
        for (const k in FileSystem._insts) {
            open = true;
            const hub = FileSystem._insts[k]._hub;
            if (hub && hub.hasUnsavedChanges())
                return true;
        }
        if (!open)
            return false;
        return (FileSystem._objects_to_send.size > 0 ||
            FileSystem._uploads_in_flight > 0 ||
            Object.keys(FileSystem._files_to_upload).length > 0);
    }
    /** in a browser, once : the tab asks before closing while changes are not saved (confirm_close) */
    static _watch_close() {
        if (FileSystem._close_watched || FileSystem.CONNECTOR_TYPE !== 'Browser')
            return;
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function')
            return;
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
    static _on_before_unload(event) {
        if (!FileSystem.confirm_close || !FileSystem.hasPendingChanges())
            return false;
        FileSystem._have_model_changed_debounced.flush();
        FileSystem._send_data_to_hub_debounced.flush();
        if (event && typeof event.preventDefault === 'function')
            event.preventDefault();
        // older browsers ask only when it is set ; every browser shows its own message
        if (event)
            event.returnValue = '';
        return true;
    }
    load(path, callback) {
        this._note_path(path);
        if (typeof callback === 'undefined') {
            return new Promise((resolve, reject) => {
                FileSystem._send_chan();
                this.send(`L ${FileSystem._nb_callbacks} ${encodeURI(path)} `, true);
                FileSystem._callbacks[FileSystem._nb_callbacks] = (model, isError) => {
                    if (!model || isError)
                        reject((0, HubRefusedError_1.loadError)('Error Load', path, isError));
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
    load_type(type, callback) {
        FileSystem._send_chan();
        this.send(`R 0 ${type} `, true);
        FileSystem._type_callbacks.push([type, callback]);
    }
    async load_or_make_dirProm(dir) {
        try {
            const res = await this.load(dir);
            return res;
        }
        catch (error) {
            // refused is not absent: nothing is made in its place
            if (dir === '/' || (error === null || error === void 0 ? void 0 : error.code) === HubRefusedError_1.HUB_REFUSED)
                throw error;
            const lst = dir
                .split('/')
                .reduce((acc, v) => {
                if (v.length)
                    acc.push(v);
                return acc;
            }, []);
            const nir = lst.pop();
            const oir = '/' + lst.join('/');
            try {
                const n_res = await this.load_or_make_dirProm(oir);
                const n_dir = new Directory_1.Directory();
                n_res.add_file(nir, n_dir);
                return n_dir;
            }
            catch (error) {
                throw error;
            }
        }
    }
    load_or_make_dir(dir, callback) {
        if (typeof callback === 'undefined')
            return this.load_or_make_dirProm(dir);
        this.load(dir, (res, err) => {
            if (err) {
                // (refused is not absent: nothing is made in its place)
                if (dir === '/' || err === HubRefusedError_1.HUB_REFUSED) {
                    return callback(null, err);
                }
                else {
                    const lst = dir
                        .split('/')
                        .reduce((acc, v) => {
                        if (v.length)
                            acc.push(v);
                        return acc;
                    }, []);
                    const nir = lst.pop();
                    const oir = '/' + lst.join('/');
                    this.load_or_make_dir(oir, (n_res, n_err) => {
                        if (n_err) {
                            return callback(null, n_err);
                        }
                        else {
                            const n_dir = new Directory_1.Directory();
                            n_res.add_file(nir, n_dir);
                            return callback(n_dir, n_err);
                        }
                    });
                }
            }
            else {
                return callback(res, err);
            }
        });
    }
    load_ptr(ptr, callback) {
        if (typeof callback === 'undefined') {
            if (!ptr)
                return Promise.reject('Error Load ptr');
            const loaded = FileSystem._models.get(ptr);
            if (typeof loaded !== 'undefined') {
                return Promise.resolve(loaded);
            }
            return new Promise((resolve, reject) => {
                this._load_ptr_once(ptr, (model, isError) => {
                    if (!model || isError)
                        reject((0, HubRefusedError_1.loadError)('Error Load ptr', ptr, isError));
                    resolve(model);
                });
            });
        }
        if (!ptr)
            soon(() => callback(undefined));
        else if (typeof FileSystem._models.get(ptr) !== 'undefined') {
            soon(() => callback(FileSystem._models.get(ptr)));
        }
        else
            this._load_ptr_once(ptr, callback);
    }
    /**
     * asks the hub for the model of a pointer, once: a model asked again before the hub answered waits for the same
     * answer (each load_ptr sent its own command, the hub answered each)
     */
    _load_ptr_once(ptr, callback) {
        if (this._loads_in_flight === undefined)
            this._loads_in_flight = new Map();
        const loads = this._loads_in_flight;
        const waiting = loads.get(ptr);
        if (waiting !== undefined) {
            waiting.push(callback);
            return;
        }
        const callbacks = [callback];
        loads.set(ptr, callbacks);
        const nb = FileSystem._nb_callbacks++;
        FileSystem._callbacks[nb] = (model, isError) => {
            // before the callbacks: one of them may ask for the model again (the hub did not give it)
            loads.delete(ptr);
            if (callbacks.length === 1)
                return callback(model, isError);
            // an error of one of them does not keep the others waiting
            for (const waiter of callbacks)
                FileSystem._safely(() => waiter(model, isError));
        };
        FileSystem._send_chan();
        this.send(`l ${nb} ${ptr} `, true);
    }
    /**
     * Finds the nodes under root that match query, in the memory of the hub (SpinalHub docs/feature-graph-search.md):
     * the walk of spinal-model-graph (visitChildren / visitChildrenInContext) done by the hub, which answers server ids
     * only. Load the nodes wanted with load_ptrs. root (and the context given as a model or a server id) must be loaded
     * by this session, unless the user is an admin.
     *
     * query: context (a SpinalContext, its server id or its info.id), relations (names), types, id, name ("text", or
     * { equals | contains, caseInsensitive }), info ({ key: exact value }, up to 4), maxDepth, limit (10,000 by
     * default, 100,000 at most), with (['id', 'name', 'type']: those info texts of each node found, in meta).
     *
     * Node query (a hub naming graph-search-data, SpinalHub 4.6.6 alpha): data (the item of each node found, as the
     * API v2 node reads of spinal-organ-api-server give it: info, attributes, element, parentDynamicId; in items), filter
     * (the API v2 filter: { 'info.key' | 'attributes.category.label' | 'dynamicId': value or { eq, ne, gt, gte, lt, lte,
     * exists } }), offset (matches skipped), count (walk on past the page to count the matches: matched, total). With a
     * hub naming graph-search-links: perParent (a node once per link at maxDepth: the API's grouped reads), parents (the
     * parents of the root), relationTypes, data.relation (relationType and relationName in each item). Rejects with
     * code 'failed' when the hub met a node the API's code could not read (an HTTP 500 there).
     *
     * Rejects with a GraphSearchError: code 'unsupported' when the hub does not name graph-search in PowerBy (an older
     * hub: walking the graph on the client is the caller's choice), 'refused' (root or context not loaded by the
     * session), 'unknown' (no such root or context), 'bad-query' (the reason of the hub in the message for a node query),
     * 'failed', 'timeout' (no answer within options.timeout ms, FileSystem.find_timeout by default: 60 s).
     */
    find_nodes(root, query = {}, options = {}) {
        return this._find_nodes(root, query, options);
    }
    async _find_nodes(root, query, options) {
        var _a;
        // the features of the hub come with its first answer
        const startedAt = Date.now();
        while (this._hub_version === null && Date.now() - startedAt < FileSystem._callback_wait_timeout) {
            await new Promise((r) => setTimeout(r, 50));
        }
        if (!this._hub_has('graph-search')) {
            const version = this._hub_version ? this._hub_version.join('.') : 'unknown';
            throw new GraphSearchError('unsupported', `find_nodes: the hub (SpinalHub ${version}) has no graph search: it needs a hub naming "graph-search" in PowerBy (SpinalHub 4.6.6 alpha and later)`);
        }
        const nodeQuery = NODE_QUERY_KEYS.some((k) => query[k] !== undefined);
        if (nodeQuery && !this._hub_has('graph-search-data')) {
            const version = this._hub_version ? this._hub_version.join('.') : 'unknown';
            throw new GraphSearchError('unsupported', `find_nodes: the hub (SpinalHub ${version}) has no node query (data, filter, offset, count): it needs a hub naming "graph-search-data" in PowerBy (SpinalHub 4.6.6 alpha)`);
        }
        const links = LINK_KEYS.some((k) => query[k] !== undefined) ||
            (query.data !== undefined && query.data !== true && query.data.relation !== undefined);
        if (links && !this._hub_has('graph-search-links')) {
            const version = this._hub_version ? this._hub_version.join('.') : 'unknown';
            throw new GraphSearchError('unsupported', `find_nodes: the hub (SpinalHub ${version}) has no perParent, parents, relationTypes nor data.relation: it needs a hub naming "graph-search-links" in PowerBy (SpinalHub 4.6.6 alpha)`);
        }
        const rootId = hubId(root);
        if (rootId === undefined)
            throw new GraphSearchError('unknown', 'find_nodes: the root is not on the hub yet');
        const wire = {};
        for (const key in query) {
            const v = query[key];
            if (v !== undefined)
                wire[key] = v;
        }
        if (query.context !== undefined && typeof query.context !== 'string' && typeof query.context !== 'number') {
            const ctx = query.context;
            const contextId = hubId(ctx);
            if (contextId !== undefined)
                wire.context = contextId;
            else if (ctx && ctx.info && ctx.info.id && typeof ctx.info.id.get === 'function')
                wire.context = ctx.info.id.get();
            else
                throw new GraphSearchError('unknown', 'find_nodes: the context is not on the hub yet');
        }
        const timeout = (_a = options.timeout) !== null && _a !== void 0 ? _a : FileSystem.find_timeout;
        const answer = await new Promise((resolve, reject) => {
            const cb = FileSystem._nb_callbacks++;
            let timer;
            if (timeout > 0) {
                timer = setTimeout(() => {
                    // the callback goes: an answer coming later is ignored (_found)
                    FileSystem._find_callbacks.delete(cb);
                    reject(new GraphSearchError('timeout', `find_nodes: no answer from the hub within ${timeout} ms`));
                }, timeout);
            }
            FileSystem._find_callbacks.set(cb, (a) => {
                if (timer !== undefined)
                    clearTimeout(timer);
                resolve(a);
            });
            FileSystem._send_chan();
            this.send(`F ${cb} ${rootId} ${encodeURIComponent(JSON.stringify(wire))} `, true);
        });
        if (answer.status !== 0) {
            const code = answer.status === 1 ? 'bad-query' : answer.status === 2 ? 'unknown' : answer.status === 3 ? 'refused' : 'failed';
            const why = answer.status === 1
                ? 'the hub refused the query'
                : answer.status === 2
                    ? 'no such root or context on the hub'
                    : answer.status === 3
                        ? 'the root (or the context) is not loaded by this session'
                        : 'a node found could not be read as the API v2 reads it';
            const reason = answer.extra && answer.extra.message ? `: ${answer.extra.message}` : '';
            throw new GraphSearchError(code, `find_nodes: ${why}${reason}`);
        }
        const res = { ids: answer.ids, truncated: answer.truncated, visited: answer.visited };
        if (answer.meta !== null)
            res.meta = answer.meta;
        if (answer.extra !== undefined) {
            res.matched = answer.extra.matched;
            if (answer.extra.total !== undefined)
                res.total = answer.extra.total;
            if (answer.extra.data !== undefined)
                res.items = answer.extra.data;
        }
        return res;
    }
    /**
     * Loads the models of these server ids, all in the next request (one l command each; through the long poll when
     * the loads go there): the nodes a find_nodes gave. Resolves with the models in the order of ids, undefined for an id
     * the hub did not give (no such model, or freed since).
     */
    load_ptrs(ids) {
        const out = ids.map((id) => new Promise((resolve) => {
            if (!id)
                return resolve(undefined);
            const loaded = FileSystem._models.get(id);
            if (loaded !== undefined)
                return resolve(loaded);
            this._load_ptr_once(id, (model, isError) => {
                resolve(!model || isError ? undefined : model);
            });
        }));
        return Promise.all(out);
    }
    load_right(ptr, callback) {
        if (typeof callback === 'undefined') {
            return new Promise((resolve, reject) => {
                FileSystem._send_chan();
                this.send(`r ${ptr} ${FileSystem._nb_callbacks} `, true);
                FileSystem._callbacks[FileSystem._nb_callbacks] = (model, isError) => {
                    if (!model)
                        reject((0, HubRefusedError_1.loadError)('Error load_right', ptr, isError));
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
    share_model(ptr, file_name, share_type, targetName) {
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
    _has_waiting_shares() {
        return this._waiting_shares.length > 0;
    }
    /**
     * writer: the connection to the same hub that writes the changes, when it is another one (_changes_takers): it
     * creates the models, and the shares leave once they are
     */
    _write_waiting_shares(changes, writer = this) {
        var _a, _b;
        if (this._waiting_shares.length === 0)
            return changes;
        const out = changes || { cre: '', mod: '', later: [], taken: [], registered: [], graph: FileSystem._batch_graph([writer]), ...FileSystem._keeper([writer]) };
        if (writer !== this && this._waiting_shares.some(({ model }) => !(model._server_id > 0 && model._server_id % 4 === 0))) {
            for (const { model } of this._waiting_shares)
                FileSystem.set_server_id_if_necessary(out, model);
            return out;
        }
        for (const share of this._waiting_shares) {
            FileSystem.set_server_id_if_necessary(out, share.model);
            this._data_to_send += share_command(share.model._server_id, share.share_type, share.targetName, share.file_name);
            (_b = (_a = this._hub) === null || _a === void 0 ? void 0 : _a.noteSent) === null || _b === void 0 ? void 0 : _b.call(_a, 'share');
        }
        this._waiting_shares = [];
        return out;
    }
    /**
     * explicitly send a command
     * @private
     * @param {string} data
     * @param {boolean} [asks=false] the command asks the hub for something the program waits for (a load, a search,
     * a read): the request leaves after the current task instead of send_delay later
     * @memberof FileSystem
     */
    send(data, asks = false) {
        var _a, _b;
        // the connection that sends it may make the hub follow models for its session (HubConnection.handOver)
        (_b = (_a = this._hub) === null || _a === void 0 ? void 0 : _a.noteSent) === null || _b === void 0 ? void 0 : _b.call(_a, data);
        // while the hub does not answer, what is asked waits behind the last state
        // of the models changed meanwhile (see HubConnection.defer)
        if (this._hub && this._hub.isDeferring())
            this._hub.defer(data);
        else
            this._data_to_send += data;
        FileSystem._send_data_to_hub_debounced();
        if (asks)
            FileSystem._send_after_task();
    }
    /**
     * the request planned by _send_data_to_hub_debounced leaves once the current task of the program ended: what it
     * asks and changes in this task still leaves in one request, and a load no longer waits send_delay (20 ms each,
     * for a program that loads one model after the other). Not when send_asks_now is false.
     * @static
     * @memberof FileSystem
     */
    static _send_after_task() {
        if (FileSystem._sends_after_task || !FileSystem.send_asks_now)
            return;
        FileSystem._sends_after_task = true;
        soon(() => {
            FileSystem._sends_after_task = false;
            FileSystem._send_data_to_hub_debounced.flush();
        });
    }
    /**
     * The connections that write the changes of the next request: one per hub. The models in memory are one table for
     * the program: with two connections to one hub, each wrote the same request, and the hub did it twice (a push, an
     * add(), the creation of a model). One that waits to send its changes again keeps the turn: the ones of the others
     * would come before. On a hub that does not number the requests they all write (HubConnection.unnumbered).
     * others: the ones that could have, with the one that writes in their place
     */
    static _changes_takers() {
        var _a, _b;
        const takers = [];
        const others = [];
        for (const k in FileSystem._insts) {
            const inst = FileSystem._insts[k];
            const hub = inst._hub;
            if (!hub || !hub.acceptsChanges() || ((_a = hub.waitsForOther) === null || _a === void 0 ? void 0 : _a.call(hub)))
                continue;
            const taker = ((_b = hub.unnumbered) === null || _b === void 0 ? void 0 : _b.call(hub)) ? undefined : takers.find(({ _hub }) => { var _a; return (_a = _hub.sameHub) === null || _a === void 0 ? void 0 : _a.call(_hub, hub); });
            if (taker === undefined)
                takers.push(inst);
            else
                others.push({ inst, taker });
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
    static async _send_data_to_hub_func() {
        var _a, _b;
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
        const writer = format !== 'text' && takers.length > 0 && takers.every((inst) => inst._hub.writesCommands())
            ? new HubCommands_1.CommandWriter(format, FileSystem.merge_ops && takers.every((inst) => inst._hub_has('list-ops')), FileSystem.merge_ops && takers.every((inst) => inst._hub_has('add')), 
            // (the version of a list is the one of one hub, in one session)
            FileSystem.merge_ops && takers.length === 1 && others.length === 0 && takers[0]._hub_list_delta() && takers[0]._hub.writesListChanges(), takers.length === 1 ? takers[0]._list_epoch() : undefined)
            : undefined;
        let changes = takers.length > 0 && FileSystem._objects_to_send.size > 0
            ? FileSystem._get_chan_data(resyncing ? Infinity : FileSystem.max_batch_size, writer, takers)
            : undefined;
        for (const inst of takers)
            changes = inst._write_waiting_shares(changes);
        for (const { inst, taker } of others)
            if (inst._has_waiting_shares())
                changes = inst._write_waiting_shares(changes, taker);
        const map_prom = [];
        // a load sees the changes made before it: the commands of a connection go once the hub answered the changes
        // another one to the same hub writes in its place
        const after = [];
        const writers = [];
        for (const k in FileSystem._insts) {
            const inst = FileSystem._insts[k];
            const writes = takers.indexOf(inst) >= 0;
            if (!writes && inst._hub && !((_b = (_a = inst._hub).carriesUnanswered) === null || _b === void 0 ? void 0 : _b.call(_a))) {
                after.push(inst);
                continue;
            }
            const sent = inst._send_data_to_hub_instance(writes ? changes : undefined);
            map_prom.push(sent);
            if (inst._hub && (!writes || changes !== undefined))
                writers.push({ hub: inst._hub, sent });
        }
        for (const inst of after) {
            const before = writers.filter(({ hub }) => { var _a, _b; return ((_a = hub.sameHub) === null || _a === void 0 ? void 0 : _a.call(hub, inst._hub)) && !((_b = hub.unnumbered) === null || _b === void 0 ? void 0 : _b.call(hub)); }).map(({ sent }) => sent);
            map_prom.push(before.length > 0 ? Promise.all(before).then(() => inst._send_data_to_hub_instance()) : inst._send_data_to_hub_instance());
        }
        try {
            await Promise.all(map_prom);
        }
        catch (error) {
            console.log(error);
            FileSystem._sending_data = false;
            return FileSystem.onConnectionError(4);
        }
        FileSystem._sending_data = false;
        // a closed connection takes nothing anymore : without the check, a change left at close() was tried again every
        // few ms for ever (and kept a Node process alive)
        if ((FileSystem._some_to_send() || others.some(({ inst }) => inst._has_waiting_shares())) && !FileSystem._hubs_deferring() && FileSystem._hubs_open() && !FileSystem._hubs_wait()) {
            this._send_chan();
        }
        else {
            SpinalEventEmitter_1.SpinalEventEmitter.getInstance().emit(EventConnectorJS.SEND_RESPONSE_END);
        }
    }
    /**
     * send the data to the server
     * @private
     * @param {IFsData} [changes] the changed models written for this request
     * @return {*}
     * @memberof FileSystem
     */
    _send_data_to_hub_instance(changes) {
        return this._hub.sendQueuedData(changes);
    }
    /**
     * apply an answer of the hub to the models
     * @param {string} responseText
     * @param {() => void} [afterEval] called once the models are updated,
     * before the load callbacks run
     * @memberof FileSystem
     */
    send_data_eval(responseText, afterEval) {
        if (FileSystem._disp)
            console.log('resp ->', FileSystem._describe_answer(responseText));
        this._eval_hub_answer(responseText, true, afterEval, false);
    }
    /** a push of the hub; it may carry the data and the callbacks of loads (load_channel) */
    make_channel_eval(responseText, afterEval) {
        if (FileSystem._disp)
            console.log('chan ->', FileSystem._describe_answer(responseText));
        this._eval_hub_answer(responseText, true, afterEval, true);
    }
    /** an answer in JavaScript without the values it gives these models (they stay what other models refer to) */
    static _without(answer, kept) {
        return answer.replace(/^((?:var )?tmp ?= ?)?FSo\[(\d+)\](?=[.;])/gm, (text, tmp, id) => kept.has(FileSystem._models.get(Number(id))) ? `${tmp || ''}FileSystem._dropped` : text);
    }
    static _describe_answer(answer) {
        if (answer === null || typeof answer === 'string')
            return answer;
        return answer.format === 'json' ? JSON.stringify(answer.data) : `[binary answer, ${answer.data.length} bytes]`;
    }
    /**
     * apply an answer of the hub : its operations (binary or JSON, SpinalHub 4.4.0), or the javascript of the older
     * hubs, evaluated. A model the hub sends again, to a new session after it restarted, keeps its instance : the
     * graph, the caches and the binds of the program reference it.
     * @private
     * @memberof FileSystem
     */
    _eval_hub_answer(responseText, withCallbacks, afterEval, fromPush = false) {
        var _a, _b, _d, _e, _f;
        if (!responseText)
            return;
        // the order of the changes (SpinalHub 4.4.0): a push older than a local change not answered yet is kept aside
        const order = this._hub ? this._hub.order : undefined;
        // the models that keep their state: with changes another connection to the hub still has to send
        const kept = (_b = (_a = this._hub) === null || _a === void 0 ? void 0 : _a.changedElsewhere) === null || _b === void 0 ? void 0 : _b.call(_a, fromPush && typeof responseText === 'string');
        const _c = []; // callbacks
        let setSince; // the values of its own changes it gives, changed here again
        const created = [];
        const fresh = []; // the models this answer creates
        // the models it sends, for the connection settling the changes held through a restart of the hub
        const sent = this._hub && ((_e = (_d = this._hub).isHolding) === null || _e === void 0 ? void 0 : _e.call(_d)) ? [] : undefined;
        const _w = (sid, className) => {
            if (sent !== undefined)
                sent.push(sid);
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
                    const mod_R = ModelProcessManager_1.ModelProcessManager.spinal[type] || ModelProcessManager_1.ModelProcessManager._def[type];
                    if (mod_R && _obj instanceof mod_R) {
                        created.push({ cb, _obj });
                    }
                }
            }
        };
        // the versions of the lists the answer gives are those of this session; the answers to the changes of lists this
        // connector sent, the last one of each list (applied once the answer is)
        const epoch = this._list_epoch();
        let acks;
        // the nodes of a graph (operations 26 to 30): handed to the graph entry point when the program loaded it, read
        // over otherwise; the answers to the commands K, in order (applied once the answer is, as for the lists)
        const graph = FileSystem._graph;
        let nodeAcks;
        // the nodes this answer brings whole: what an answer to a K of the same answer says of them is already in them
        let nodeWholes;
        FileSystem._sig_server = false;
        // no connection follows a model (none changed here lately, none waiting for the state of the hub): the models of
        // the answer are not shown to each of them (see signal_change). Nothing starts being followed while it is applied
        FileSystem._hubs_watch = FileSystem._any_hub_watches();
        try {
            if (typeof responseText === 'string') {
                if (kept !== undefined)
                    responseText = FileSystem._without(responseText, kept);
                // FSo[id] of a model not in memory: a stand-in (see _stand_in)
                FileSystem._models.missing = FileSystem._stand_in;
                // a statement of the hub that throws (a model whose set throws, a method a model of another kind lacks) no
                // longer stops the rest of the answer (later values, temporary ids, callbacks: bug hunt 2026-12-19, round 14):
                // the line of the statement that threw is read from the stack of the error (V8: Node, Chrome, Edge; Firefox),
                // the statements after it are run; the first error is thrown after them, as for the binary and JSON answers.
                // No line in the stack (another engine, not an Error): the rest is not run, as before. Nothing is added to an
                // answer that runs through (a try per statement cost +45 % time and twice the memory on 400,000 statements)
                const __errs = [];
                const limit = Error.stackTraceLimit;
                try {
                    // the frame of the eval under the frames of the program's code
                    if (typeof limit === 'number' && limit < 200)
                        Error.stackTraceLimit = 200;
                    let statements;
                    let start = 0;
                    for (;;) {
                        try {
                            eval(statements === undefined ? responseText : statements.plain(start));
                            break;
                        }
                        catch (error) {
                            __errs.push(error);
                            const line = evalLine(error);
                            if (statements === undefined)
                                statements = new AnswerStatements(responseText);
                            const at = line === undefined ? -1 : statements.statementAt(line, start);
                            if (at < start || at + 1 >= statements.count() || __errs.length >= 10000)
                                break;
                            start = at + 1;
                        }
                    }
                }
                finally {
                    if (typeof limit === 'number')
                        Error.stackTraceLimit = limit;
                    FileSystem._models.missing = undefined;
                }
                if (__errs.length > 1)
                    console.error(`[hub] ${__errs.length - 1} more statements of the answer failed`);
                if (__errs.length > 0)
                    throw __errs[0];
            }
            else {
                const target = {
                    create: _w,
                    // what an attribute or a list item refers to: a stand-in when not in memory (see _stand_in)
                    model: (id) => { var _a; return (_a = FileSystem._models.get(id)) !== null && _a !== void 0 ? _a : FileSystem._stand_in(id); },
                    callback: (cb, id, error) => {
                        _c.push([cb, id, error]);
                    },
                    tmpId: (tmp, id) => {
                        var _a, _b, _d, _e;
                        // (a receipt of the connection, no model of the program: HubLedger)
                        if ((_b = (_a = this._hub) === null || _a === void 0 ? void 0 : _a.receiptMade) === null || _b === void 0 ? void 0 : _b.call(_a, tmp, id))
                            return;
                        (_e = (_d = this._hub) === null || _d === void 0 ? void 0 : _d.noteCreated) === null || _e === void 0 ? void 0 : _e.call(_d, id);
                        void FileSystem._tmp_id_to_real(tmp, id);
                    },
                    session: (inst, session) => {
                        const fs = FileSystem._insts[inst];
                        if (fs)
                            fs._session_num = session;
                        FileSystem._timeout_send_func();
                    },
                    poll: () => undefined,
                    same: (cb, ids) => {
                        var _a, _b;
                        if (this._hub)
                            (_b = (_a = this._hub).resyncSame) === null || _b === void 0 ? void 0 : _b.call(_a, cb, ids);
                    },
                    sameChunks: (cb, chunks) => {
                        var _a, _b;
                        if (this._hub)
                            (_b = (_a = this._hub).resyncSameChunks) === null || _b === void 0 ? void 0 : _b.call(_a, cb, chunks);
                    },
                    seriesValues: (cb, more, values) => FileSystem._ts_values(cb, more, values),
                    seriesFigures: (cb, values) => FileSystem._ts_figures(cb, values),
                    seriesTexts: (cb, more, values) => FileSystem._ts_texts(cb, more, values),
                    found: (cb, status, truncated, visited, ids, meta, extra) => FileSystem._found(cb, status, truncated, visited, ids, meta, extra),
                    seq: (id, n) => {
                        var _a, _b, _d, _e;
                        if (fromPush && this._hub)
                            (_b = (_a = this._hub).notePushed) === null || _b === void 0 ? void 0 : _b.call(_a, id);
                        if (order === undefined)
                            return;
                        if (fromPush) {
                            order.pushed(id, n, FileSystem._models.get(id));
                            // (a change, not a load: the order tells)
                            kept === null || kept === void 0 ? void 0 : kept.delete(FileSystem._models.get(id));
                        }
                        else {
                            const model = FileSystem._models.get(id);
                            order.changeAnswered(id, n, model);
                            // (set since the request left: that value leaves with the next one. An addition waits beside it, Val._set)
                            if (model !== undefined && '_data' in model && typeof model._added !== 'number' && FileSystem._objects_to_send.has(model.model_id)) {
                                (setSince !== null && setSince !== void 0 ? setSince : (setSince = new Set())).add(model);
                            }
                            (_e = (_d = this._hub).tellAnswered) === null || _e === void 0 ? void 0 : _e.call(_d, id, n, model);
                        }
                    },
                    values: (id) => {
                        var _a, _b;
                        const m = FileSystem._models.get(id);
                        if ((kept !== undefined && kept.has(m)) || (setSince === null || setSince === void 0 ? void 0 : setSince.has(m)))
                            return ChangeOrder_1.DROPPED;
                        const to = order === undefined ? m : order.values(id, m);
                        if (sent !== undefined && m !== undefined && to === m)
                            (_b = (_a = this._hub).beforeTold) === null || _b === void 0 ? void 0 : _b.call(_a, m);
                        return to;
                    },
                    listEpoch: () => epoch,
                    listStale: (id) => {
                        var _a, _b;
                        if (this._hub)
                            (_b = (_a = this._hub).listStale) === null || _b === void 0 ? void 0 : _b.call(_a, id);
                    },
                    listWhole: (id) => {
                        var _a, _b;
                        if (this._hub)
                            (_b = (_a = this._hub).listWhole) === null || _b === void 0 ? void 0 : _b.call(_a, id);
                    },
                    listAck: (id, version) => {
                        if (acks === undefined)
                            acks = new Map();
                        acks.set(id, version);
                    },
                };
                if (graph !== undefined) {
                    target.node = (id, version, info, element, contexts, parents, relations) => {
                        if (sent !== undefined)
                            sent.push(id);
                        if (graph.node(this, id, version, info, element, contexts, parents, relations, fromPush) !== false) {
                            if (nodeWholes === undefined)
                                nodeWholes = [];
                            nodeWholes.push(id);
                        }
                    };
                    target.nodeOp = (id, version, changes) => graph.nodeOp(this, id, version, changes);
                    target.nodeChildren = (cb, status, node, total, offset, children, staticIds) => graph.nodeChildren(this, cb, status, node, total, offset, children, staticIds);
                    target.nodeIds = (cb, status, ids) => graph.nodeIds(this, cb, status, ids);
                    target.nodeAck = (id, status, done, nodes) => {
                        if (nodeAcks === undefined)
                            nodeAcks = [];
                        nodeAcks.push([id, status, done, nodes]);
                    };
                }
                const missing = responseText.format === 'binary' ? (0, HubAnswer_1.applyBinary)(responseText.data, target) : (0, HubAnswer_1.applyJson)(responseText.data, target);
                if (missing > 0)
                    console.warn(`[hub] an answer of the hub changed ${missing} models not in memory (skipped)`);
            }
        }
        catch (error) {
            console.error('[hub] error while applying an answer of the hub', error);
        }
        finally {
            // otherwise no local change would be sent anymore
            FileSystem._sig_server = true;
            FileSystem._hubs_watch = true;
            if (order !== undefined)
                order.endPush();
        }
        if (acks !== undefined) {
            acks.forEach((version, id) => {
                var _a, _b;
                const list = FileSystem._models.get(id);
                if (list == null || typeof list._list_ack !== 'function' || !list._list_ack(version, epoch))
                    return;
                // the hub refused its changes at an index: the list is written again, whole
                (_b = (_a = this._hub) === null || _a === void 0 ? void 0 : _a.onListRefused) === null || _b === void 0 ? void 0 : _b.call(_a, list);
                FileSystem._objects_to_send.set(list.model_id, list);
                FileSystem._send_data_to_hub_debounced();
            });
        }
        if (graph !== undefined && nodeAcks !== undefined) {
            const answers = nodeAcks;
            const wholes = nodeWholes;
            FileSystem._safely(() => graph.acks(this, answers, wholes));
        }
        // before the callbacks : the program holds none of their arrays yet
        for (let i = 0; i < fresh.length; i++)
            ModelArrays_1.ModelArrays.compact(fresh[i]);
        if (sent !== undefined)
            FileSystem._safely(() => { var _a, _b; return (_b = (_a = this._hub).heldTold) === null || _b === void 0 ? void 0 : _b.call(_a); });
        if (afterEval)
            FileSystem._safely(afterEval);
        if (sent !== undefined && sent.length > 0)
            FileSystem._safely(() => { var _a, _b; return (_b = (_a = this._hub).onHubModels) === null || _b === void 0 ? void 0 : _b.call(_a, sent); });
        for (const { cb, _obj } of created)
            FileSystem._safely(() => cb(_obj));
        if (!withCallbacks)
            return;
        // a load answered through the long poll: what its callback changes leaves at once, as after the answer of a
        // request (otherwise it waited for _have_model_changed_debounced, 250 ms per load then write)
        if (fromPush && _c.length > 0)
            FileSystem._plan_send_after_push();
        for (const [nbCb, servId, failed] of _c) {
            const error = ((_f = this._refused_loads) === null || _f === void 0 ? void 0 : _f.delete(nbCb)) && failed ? HubRefusedError_1.HUB_REFUSED : failed;
            // a range / figures command refused (a wrong id, a node that is no time series)
            const series = FileSystem._series_callbacks.get(nbCb);
            if (series !== undefined) {
                FileSystem._series_callbacks.delete(nbCb);
                FileSystem._safely(() => series([], false, true));
                continue;
            }
            const callback = FileSystem._callbacks[nbCb];
            if (typeof callback !== 'function')
                continue;
            // answered: forgotten (every load left its callback here for the life of the program)
            delete FileSystem._callbacks[nbCb];
            if (servId != 0 && typeof FileSystem._models.get(servId) === 'undefined') {
                // the model comes with a push of the channel not applied yet ; give
                // up after a while, so that the awaiting load does not hang forever
                const startedAt = Date.now();
                const interval = setInterval(() => {
                    if (typeof FileSystem._models.get(servId) !== 'undefined') {
                        clearInterval(interval);
                        FileSystem._safely(() => callback(FileSystem._models.get(servId), error));
                        if (fromPush)
                            FileSystem._plan_send_after_push();
                    }
                    else if (Date.now() - startedAt > FileSystem._callback_wait_timeout) {
                        clearInterval(interval);
                        FileSystem._safely(() => callback(undefined, true));
                    }
                }, 200);
            }
            else {
                FileSystem._safely(() => callback(FileSystem._models.get(servId), error));
            }
        }
    }
    static _is_instance_of(model, className) {
        const ctor = ModelProcessManager_1.ModelProcessManager._def[className] || ModelProcessManager_1.ModelProcessManager.spinal[className];
        if (ctor !== undefined && model.constructor === ctor)
            return true;
        return ModelProcessManager_1.ModelProcessManager.get_object_class(model) === className;
    }
    /** an error in a callback of the program must not stop the connection */
    static _safely(fn) {
        try {
            fn();
        }
        catch (error) {
            console.error('[hub] error in a callback', error);
        }
    }
    async make_channel_loop() {
        var _a, _b;
        if (this._session_num <= 0) {
            // wait for the end of the 1st response from the server
            await SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SEND_RESPONSE_END);
        }
        while (true) {
            const { data, afterEval } = await this._send_make_channel();
            // a timed-out channel poll yields no data ; skip the eval and re-open the
            // channel instead of eval(undefined)-ing on every reconnect cycle.
            if (!data)
                continue;
            FileSystem._in_mk_chan_eval = true;
            if (FileSystem._sending_data === true) {
                await SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SEND_RESPONSE_END);
            }
            // (closed while it waited: another connection follows the models, and has newer states of them)
            if (((_b = (_a = this._hub).passedOn) === null || _b === void 0 ? void 0 : _b.call(_a)) !== true)
                this.make_channel_eval(data, afterEval());
            FileSystem._in_mk_chan_eval = false;
            SpinalEventEmitter_1.SpinalEventEmitter.getInstance().emit(EventConnectorJS.SUBCRIBE_RESPONSE_END);
        }
    }
    _send_make_channel() {
        return this._hub.pollChannel();
    }
    /**
     * after the callbacks of a push, on the next tick (the code after `await load()` runs in a microtask): the
     * changes waiting are sent now, as _send_data_to_hub_func does after the answer of a request
     * @private
     * @static
     * @memberof FileSystem
     */
    static _plan_send_after_push() {
        if (FileSystem._send_after_push_planned)
            return;
        FileSystem._send_after_push_planned = true;
        setTimeout(() => {
            FileSystem._send_after_push_planned = false;
            if (FileSystem._objects_to_send.size === 0 ||
                FileSystem._in_mk_chan_eval ||
                FileSystem._hubs_deferring() ||
                !FileSystem._hubs_open())
                return;
            FileSystem._have_model_changed_debounced.cancel();
            FileSystem._send_chan();
        }, 0);
    }
    static async _model_changed_func() {
        if (FileSystem._in_mk_chan_eval === true) {
            await SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SUBCRIBE_RESPONSE_END);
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
    make_channel() {
        // Called in the server response
        // leave empty
    }
    static _onConnectionStateChange(status) {
        if (FileSystem.CONNECTOR_TYPE !== 'Browser' && !FileSystem.is_cordova)
            return;
        if (status.state === 'disconnected' || status.state === 'reconnecting') {
            FileSystem._onConnectionError(1);
        }
        else if (status.state === 'refused') {
            FileSystem._onConnectionError(5);
        }
        else if (status.state === 'connected' || status.state === 'resyncing') {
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
    static _onConnectionError(error_code) {
        let msg = '';
        if (error_code === 0) {
            // Error resolved
            if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
                if (FileSystem.popup)
                    FileSystem.popup.hide();
            }
            else {
                console.log('Reconnected to the server.');
            }
        }
        else if (error_code === 1) {
            // 1st disconnection
            if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
                msg = 'Disconnected from the server, trying to reconnect...';
            }
            else {
                console.error('Disconnected from the server, trying to reconnect...');
            }
        }
        else if (error_code === 5) {
            // a wrong password is not a lost connection
            if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
                msg = 'The server refused the login (user or password), trying again...';
            }
            else {
                console.error('The server refused the login (user or password), trying again...');
            }
        }
        else if (error_code === 2 || error_code === 3 || error_code === 4) {
            if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
                msg = 'Disconnected from the server, please refresh the window.';
            }
            else if (FileSystem.CONNECTOR_TYPE === 'Node') {
                console.error('Disconnected from the server.');
                // a failure: code 1 (it was 0, a container that restarts on failure took it for a normal end and left the
                // program stopped; pm2 restarts on either)
                process.exit(1);
            }
            else {
                console.error('Disconnected from the server.');
            }
        }
        if (msg !== '') {
            if (typeof FileSystem.popup === 'undefined') {
                FileSystem.popup = new NewAlertMsg_1.NewAlertMsg({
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
            }
            else {
                FileSystem.popup.show();
            }
            if (error_code === 2 || error_code === 3 || error_code === 4) {
                FileSystem.popup.show_btn();
            }
            else {
                FileSystem.popup.hide_btn();
            }
            FileSystem.popup.setMsg(msg);
        }
    }
    /** the connections of the FileSystems not closed (HubConnection.handOver) */
    static _open_hubs() {
        const hubs = [];
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (hub)
                hubs.push(hub);
        }
        return hubs;
    }
    /**
     * get the first running inst
     * @static
     * @return {*}  {FileSystem}
     * @memberof FileSystem
     */
    static get_inst() {
        for (const k in FileSystem._insts) {
            return FileSystem._insts[k];
        }
    }
    /** a connection not closed (one that gave up is still among the instances), to the hub of fs when it is given; the hub answers it, if there is one */
    static _open_inst(fs) {
        const open = Object.values(FileSystem._insts).filter(({ _hub }) => { var _a; return _hub && !_hub.isClosed() && (fs === undefined || ((_a = _hub.sameHub) === null || _a === void 0 ? void 0 : _a.call(_hub, fs._hub))); });
        return open.find(({ _hub }) => { var _a; return (_a = _hub.healthy) === null || _a === void 0 ? void 0 : _a.call(_hub); }) || open[0];
    }
    /**
     * calls callback for every model of the hub in memory, with its server id.
     * Unlike a walk of FileSystem._objects, works with more than 2^23 models
     * @static
     * @param {(model: Model, serverId: number) => void} callback
     * @memberof FileSystem
     */
    static forEachModel(callback) {
        FileSystem._models.forEach(callback);
    }
    /**
     * @static
     * @param {IFsData} out
     * @param {Model} obj
     * @memberof FileSystem
     */
    static set_server_id_if_necessary(out, obj) {
        if (obj._server_id == null) {
            // registering
            obj._server_id = FileSystem._get_new_tmp_server_id();
            FileSystem._tmp_objects[obj._server_id] = obj;
            if (out.registered)
                out.registered.push(obj);
            // new object
            let ncl = ModelProcessManager_1.ModelProcessManager.get_object_class(obj);
            if (obj._underlying_fs_type != null) {
                if (out.w)
                    out.w.setType(obj._server_id, ncl);
                else
                    out.mod += `T ${obj._server_id} ${ncl} `;
                ncl = obj._underlying_fs_type();
            }
            if (out.w)
                out.w.create(obj._server_id, ncl);
            else
                out.cre += `N ${obj._server_id} ${ncl} `;
            // data. Past max_write_depth new models nested in one another, written after, from the top (_get_chan_data):
            // a chain of new models some thousand deep overflowed the stack, and the change was dropped (bug hunt
            // 2026-12-19, round 12)
            if (out.deferred !== undefined && (out.depth || 0) >= FileSystem.max_write_depth) {
                out.deferred.push(obj);
            }
            else {
                out.depth = (out.depth || 0) + 1;
                try {
                    obj._get_fs_data(out);
                }
                finally {
                    out.depth--;
                }
            }
        }
    }
    /** the length of the changes written in a batch (bytes of the binary or JSON commands, or text) */
    static _written_size(out) {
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
    static _register(out, obj) {
        if (obj._server_id != null)
            return true;
        if (out.budget !== undefined && FileSystem._written_size(out) >= out.budget)
            return false;
        FileSystem.set_server_id_if_necessary(out, obj);
        return true;
    }
    /** runs fn as an answer of the hub: the changes it makes are not sent back */
    static _apply_from_hub(fn) {
        const before = FileSystem._sig_server;
        FileSystem._sig_server = false;
        try {
            fn();
        }
        catch (error) {
            console.error('[hub] error while applying a value of the hub kept aside', error);
        }
        finally {
            FileSystem._sig_server = before;
        }
    }
    static _any_hub_watches() {
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            // (a connection that does not say is taken as following some)
            if (hub && (hub.watchesRemoteChanges === undefined || hub.watchesRemoteChanges()))
                return true;
        }
        return false;
    }
    static signal_change(m) {
        var _a;
        if (FileSystem._sig_server) {
            for (const k in FileSystem._insts) {
                const hub = FileSystem._insts[k]._hub;
                if (hub)
                    hub.onLocalChange(m);
            }
            FileSystem._objects_to_send.set(m.model_id, m);
            this._have_model_changed_debounced();
        }
        else if (FileSystem.replay_window > 0 && FileSystem._hubs_watch) {
            // a change the hub sent
            for (const k in FileSystem._insts) {
                const hub = FileSystem._insts[k]._hub;
                if (hub)
                    (_a = hub.onRemoteChange) === null || _a === void 0 ? void 0 : _a.call(hub, m);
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
    static before_change(m) {
        var _a;
        if (!FileSystem._sig_server || m._server_id == null || FileSystem.replay_window <= 0)
            return;
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (hub)
                (_a = hub.onBeforeChange) === null || _a === void 0 ? void 0 : _a.call(hub, m);
        }
    }
    /** called by a list before a change made here, after before_change: see HubConnection.noteOwn */
    static _list_change(list, change) {
        var _a, _b;
        if (list._server_id == null || FileSystem.replay_window <= 0)
            return;
        for (const k in FileSystem._insts)
            (_b = (_a = FileSystem._insts[k]._hub) === null || _a === void 0 ? void 0 : _a.noteOwn) === null || _b === void 0 ? void 0 : _b.call(_a, list, change);
    }
    /** a changed model a connection keeps until the hub gave its state (HubConnection.waitsForHub) */
    static _waits_for_hub(model) {
        var _a, _b;
        for (const k in FileSystem._insts)
            if ((_b = (_a = FileSystem._insts[k]._hub) === null || _a === void 0 ? void 0 : _a.waitsForHub) === null || _b === void 0 ? void 0 : _b.call(_a, model))
                return true;
        return false;
    }
    /**
     * @static
     * @param {number} tmp_id
     * @param {number} res
     * @return {*}  {void}
     * @memberof FileSystem
     */
    static async _tmp_id_to_real(tmp_id, res) {
        const tmp = FileSystem._tmp_objects[tmp_id];
        // (created by two hubs: the program has it with the id of the first that answered)
        if (tmp === undefined)
            return;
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
                if (p.data.model == null || p.data.model === tmp)
                    p.data.value = res;
            }
        }
        FileSystem.signal_change(tmp);
        if (FileSystem._files_to_upload[tmp_id] != null && tmp.file != null) {
            const p = FileSystem._files_to_upload[tmp_id];
            delete FileSystem._files_to_upload[tmp_id];
            // sent through interruptions ; a failure is logged and kept in p.upload_error
            (0, PathTransfer_1.uploadPath)(p, FileSystem._open_inst() || FileSystem.get_inst()).catch(() => undefined);
        }
    }
    /** a plain model of the type name, for a registered class that can't be built without arguments */
    static _fallback_model(name, error) {
        let ctor = FileSystem._fallback_classes.get(name);
        if (ctor === undefined) {
            console.error(`[hub] the class registered for the type "${name}" throws when built without arguments : its models are loaded as plain models of that type`, error);
            ctor = class extends ModelProcessManager_1.ModelProcessManager._def['Model'] {
            };
            // its type, for the writes and FileSystem._is_instance_of
            ctor._constructorName = name;
            Object.defineProperty(ctor, 'name', { value: name });
            FileSystem._fallback_classes.set(name, ctor);
        }
        return new ctor();
    }
    static _create_model_by_name(name) {
        if (typeof name !== 'string') {
            return name; // for old spinalcore version
        }
        if (typeof ModelProcessManager_1.ModelProcessManager._def[name] !== 'undefined') {
            try {
                return new ModelProcessManager_1.ModelProcessManager._def[name]();
            }
            catch (error) {
                // a class registered for the type that throws when built without arguments: the exception stopped the
                // whole answer (every model after it, the callbacks of its loads, which never came) ; the model is kept as
                // a plain model of that type instead (bug hunt 2026-12-19, round 12)
                return FileSystem._fallback_model(name, error);
            }
        }
        if (typeof ModelProcessManager_1.ModelProcessManager.spinal[name] === 'undefined') {
            if (FileSystem.debug === true) {
                console.warn(`Got Model type \"${name}\" from hub but not registered.`);
            }
            ModelProcessManager_1.ModelProcessManager.spinal[name] = new Function(`return class ${name} extends ModelProcessManager._def[\"Model\"] {}`)();
            // its type: _constructorName was the one of Model (inherited), so get_object_class gave "Model": a type
            // registered later did not match the instance, the next answer sending the model again (after a restart of
            // the hub) built a new one in its place (the program's references and binds on the old one) ; deep_copy,
            // File.model_type wrote "Model" (bug hunt 2026-12-19, round 12)
            ModelProcessManager_1.ModelProcessManager.spinal[name]._constructorName = name;
            return new ModelProcessManager_1.ModelProcessManager.spinal[name]();
        }
        return new ModelProcessManager_1.ModelProcessManager.spinal[name]();
    }
    /**
     * @deprecated
     * @static
     * @param {*} _child
     * @param {*} _parent
     * @return {*}  {*}
     * @memberof FileSystem
     */
    static extend(_child, _parent) {
        throw 'FileSystem.extend is a legacy function, do not use';
    }
    /**
     * @private
     * @static
     * @return {*}  {number}
     * @memberof FileSystem
     */
    static _get_new_tmp_server_id() {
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
    static _send_chan() {
        FileSystem._send_data_to_hub_debounced();
    }
    /**
     * true while the connection of an instance is not closed
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    static _hubs_open() {
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (hub && !hub.isClosed())
                return true;
        }
        return false;
    }
    /** every connection waits for what became of the last request of one that closed, which plans the next one (HubConnection.ask) */
    static _hubs_wait() {
        return FileSystem._open_hubs().every((hub) => { var _a; return hub.isClosed() || ((_a = hub.waitsForClosed) === null || _a === void 0 ? void 0 : _a.call(hub)) === true; });
    }
    /**
     * true when the connection of every instance waits for the hub
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    static _hubs_deferring() {
        let instances = 0;
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (!hub || !hub.isDeferring())
                return false;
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
    static _out_mark(out) {
        return {
            cre: out.cre.length,
            mod: out.mod.length,
            registered: out.registered.length,
            later: out.later.length,
            w: out.w !== undefined ? out.w.mark() : undefined,
            nodeOps: out.nodeOps !== undefined ? out.nodeOps.length : 0,
            wrote: out.wrote !== undefined ? out.wrote.length : 0,
            ops: out.ops !== undefined ? out.ops.length : 0,
        };
    }
    /** takes back what was written in a batch since mark: its new models forget their temporary id */
    static _out_rollback(out, mark) {
        out.cre = out.cre.slice(0, mark.cre);
        out.mod = out.mod.slice(0, mark.mod);
        for (const model of out.registered.splice(mark.registered)) {
            const tmp = model._server_id;
            if (tmp == null || FileSystem._tmp_objects[tmp] !== model)
                continue;
            delete FileSystem._tmp_objects[tmp];
            delete FileSystem._ptr_to_update[tmp];
            delete FileSystem._files_to_upload[tmp];
            model._server_id = undefined;
        }
        out.later.length = mark.later;
        if (out.wrote !== undefined)
            out.wrote.length = mark.wrote;
        if (out.ops !== undefined)
            out.ops.length = mark.ops;
        out.deferred.length = 0;
        out.depth = 0;
        if (out.w !== undefined && mark.w !== undefined)
            out.w.rollback(mark.w);
        // the commands K written since (the nodes of a graph): they do not leave
        if (out.nodeOps !== undefined && out.nodeOps.length > mark.nodeOps) {
            const ops = out.nodeOps.splice(mark.nodeOps);
            if (FileSystem._graph !== undefined)
                FileSystem._graph.dropped(ops);
        }
    }
    /**
     * IFsData.graph of a batch written now: set when the graph entry point is loaded and every hub taking the batch
     * gives this session the operations of the nodes
     */
    static _batch_graph(takers) {
        if (FileSystem._graph === undefined || takers.length === 0)
            return undefined;
        if (!takers.every((inst) => inst._hub_graph_nodes()))
            return undefined;
        // (the versions of the nodes are those of one hub, in one session: the first one)
        return { epoch: takers[0]._node_epoch() };
    }
    /** which connection keeps what a batch changes, for the hub that may take over (HubLedger): the first of a pair */
    static _keeper(takers) {
        const keeper = takers.find((inst) => { var _a, _b; return (_b = (_a = inst._hub) === null || _a === void 0 ? void 0 : _a.keepsLedger) === null || _b === void 0 ? void 0 : _b.call(_a); });
        return keeper === undefined ? {} : { wrote: [], keeper: keeper._hub };
    }
    /** changed models can leave now (the ones that wait for the state of the hub leave once it came) */
    static _some_to_send() {
        // (what connections left waits for its turn, which plans its request)
        const left = HubConnection_1.HubConnection.leftTurn();
        if (left !== undefined && left.now)
            return true;
        for (const model of FileSystem._objects_to_send.values())
            if (!FileSystem._waits_for_hub(model) && !(left !== undefined && left.has(model)))
                return true;
        return false;
    }
    static _get_chan_data(budget, writer, takers = []) {
        var _a, _b;
        const out = {
            cre: '',
            mod: '',
            budget,
            later: [],
            taken: [],
            registered: [],
            w: writer,
            deferred: [],
            depth: 0,
            graph: FileSystem._batch_graph(takers),
            ...FileSystem._keeper(takers),
        };
        let nb_model = 0;
        const left = HubConnection_1.HubConnection.leftTurn();
        for (const [id, model] of FileSystem._objects_to_send) {
            if (left !== undefined && left.has(model) !== left.now)
                continue;
            if (left !== undefined && left.now && nb_model >= left.most)
                break;
            if (nb_model >= FileSystem.send_model_limit || FileSystem._written_size(out) >= budget)
                break;
            if (FileSystem._waits_for_hub(model))
                continue;
            nb_model++;
            FileSystem._objects_to_send.delete(id);
            // a stand-in of a model the hub has (see _stand_in): writing its empty state would empty the real model
            if (model._hub_stand_in === true)
                continue;
            const mark = FileSystem._out_mark(out);
            try {
                const known = out.wrote !== undefined && model._server_id != null;
                model._get_fs_data(out);
                while (out.deferred.length > 0)
                    out.deferred.pop()._get_fs_data(out);
                // the batch is full: nothing of its state is written (only new models it holds), it waits for the next one.
                // Counted as written, its state was one the hub was thought to have (after a restart, what was in it and not
                // on the hub was not sent again)
                if (out.later.indexOf(model, mark.later) >= 0)
                    continue;
                out.taken.push(model);
                if (known) {
                    const wrote = (0, HubConnection_1.wroteAttributes)(model);
                    if (wrote !== undefined)
                        out.wrote.push(wrote);
                }
                if (FileSystem.replay_window > 0) {
                    const added = out.ops !== undefined && out.ops.length > mark.ops ? (_a = out.ops.slice(mark.ops).find((op) => op.model === model)) === null || _a === void 0 ? void 0 : _a.added : undefined;
                    for (const k in FileSystem._insts) {
                        const hub = FileSystem._insts[k]._hub;
                        if (hub)
                            (_b = hub.onWritten) === null || _b === void 0 ? void 0 : _b.call(hub, model, added);
                    }
                }
            }
            catch (error) {
                // the others are sent : a model that can't be written stopped every change after it. What it wrote is taken
                // back: a command written in part made the whole batch malformed (refused by the hub; 2.7 then threw reading
                // it back, the changes after it waited for ever), and its new models forget their temporary id (bug hunt
                // 2026-12-19, round 12)
                FileSystem._out_rollback(out, mark);
                console.error(`[hub] a ${ModelProcessManager_1.ModelProcessManager.get_object_class(model)} cannot be sent to the hub, its change is dropped`, error);
            }
        }
        if (left !== undefined && left.now)
            out.left = left.tries;
        // after the loop, which would take them again
        for (const model of out.later)
            FileSystem._objects_to_send.set(model.model_id, model);
        return out;
    }
    /**
     * @private
     * @static
     * @memberof FileSystem
     * @deprecated
     * do not remove used in eval
     */
    static _timeout_send_func() { }
    /**
     * @static
     * @return {*}  {*}
     * @memberof FileSystem
     */
    static _my_xml_http_request() {
        if (FileSystem.CONNECTOR_TYPE === 'Browser') {
            if (window.XMLHttpRequest) {
                return new XMLHttpRequest();
            }
            if (window.ActiveXObject) {
                return new ActiveXObject('Microsoft.XMLHTTP');
            }
            return alert('Your browser does not seem to support XMLHTTPRequest objects...');
        }
        else if (FileSystem.CONNECTOR_TYPE === 'Node') {
            if (!FileSystem._XMLHttpRequest) {
                const XMLHttpRequest_node = require('xhr2');
                FileSystem._XMLHttpRequest = XMLHttpRequest_node;
            }
            return new FileSystem._XMLHttpRequest();
        }
        else {
            console.error('you must define CONNECTOR_TYPE');
        }
    }
}
exports.FileSystem = FileSystem;
FileSystem._constructorName = 'FileSystem';
// when object are saved, their _server_id is assigned to a tmp value
/**
 *  set to true to get warning for creating unknown Model type
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem.debug = false;
/**
 * if true, print the IO with the server
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem._disp = false;
/**
 * @private
 * @static
 * @type {NewAlertMsg}
 * @memberof FileSystem
 */
FileSystem.popup = undefined;
/**
 * @private
 * @static
 * @type {number}
 * @memberof FileSystem
 */
FileSystem._cur_tmp_server_id = 0;
/**
 * if true, eval server response.
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem._sig_server = true; // if changes has to be sent
/**
 * @deprecated
 * @readonly
 * @static
 * @type {(string | number)}
 * @memberof FileSystem
 */
FileSystem._userid = 644;
/**
 * with auto_reconnect off, ms without an answer of the hub before giving up
 * @static
 * @type {number}
 * @default 30000
 * @memberof FileSystem
 */
FileSystem._timeout_reconnect = 30000;
/**
 * when the hub restarts or stops answering, keep the connection : retry, and
 * open a new session when the hub forgot the previous one. When false, the
 * connection gives up (see onConnectionError) like before.
 * @static
 * @type {boolean}
 * @default true
 * @memberof FileSystem
 */
FileSystem.auto_reconnect = true;
/**
 * ms a long poll may stay unanswered before the hub is considered
 * unreachable, the hub answers them every 30s
 * @static
 * @type {number}
 * @default 120000
 * @memberof FileSystem
 */
FileSystem.poll_timeout = 120000;
/**
 * the format the hub answers with (SpinalHub 4.4.0 and later; an older hub answers JavaScript, run as before) :
 * binary (the default, the smallest and fastest to apply), json (to read the answers while debugging, in the
 * network tab of a browser), javascript (the answers of the hubs before 4.4.0, run with eval)
 * @static
 * @type {AnswerFormat}
 * @default 'binary'
 * @memberof FileSystem
 */
FileSystem.answer_format = 'binary';
/**
 * the format of the requests to the hubs that read it (SpinalHub 4.4.0 and later; text to the others) : binary
 * (the default, the smallest and fastest to write), json (readable in the network tab while debugging), text
 * @static
 * @type {RequestFormat}
 * @default 'binary'
 * @memberof FileSystem
 */
FileSystem.request_format = 'binary';
/**
 * the data of the loads comes through the long poll, in chunks, each callback after its whole subtree (SpinalHub
 * 4.4.0 and later): a request is answered at once whatever it loads, the next ones do not wait behind a big load.
 * false: in the answer of the request, as with the older hubs
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem.load_channel = true;
/**
 * ms a request sending data may stay unanswered, 0 to wait forever
 * @static
 * @type {number}
 * @default 600000
 * @memberof FileSystem
 */
FileSystem.send_timeout = 600000;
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
FileSystem.stuck_request_timeout = 15000;
/**
 * ms after which a long poll that moved no byte is given up and sent again, with a hub that numbers its long poll
 * answers (it answers within 30 s, and sends again what the client did not confirm): on a connection that died without
 * a reset it waited poll_timeout (2 min), no push came meanwhile (bug hunt 2026-12-19, round 7). 0: never
 * @static
 * @type {number}
 * @default 45000
 * @memberof FileSystem
 */
FileSystem.poll_idle_timeout = 45000;
/**
 * failed attempts in a row before the upload or the download of the file of a Path gives up (an attempt that
 * moved data starts a new count for a download)
 * @static
 * @type {number}
 * @default 8
 * @memberof FileSystem
 */
FileSystem.transfer_retries = 8;
/**
 * ms an upload or a download of a file may go without moving a byte before it is stopped and tried again, 0 to
 * wait forever
 * @static
 * @type {number}
 * @default 60000
 * @memberof FileSystem
 */
FileSystem.transfer_stall_timeout = 60000;
/**
 * ms find_nodes waits for the answer of the hub once the search is sent, 0 to wait forever (FindOptions.timeout for
 * one search). The hub stops its walk after 2 s by default and answers with the next answer of the session (or of
 * the long poll); a request without an answer is sent again after stuck_request_timeout. The search then rejects
 * with a GraphSearchError of code 'timeout', and an answer coming later is ignored
 * @static
 * @type {number}
 * @default 60000
 * @memberof FileSystem
 */
FileSystem.find_timeout = 60000;
/**
 * while the file of a Path is sent, path.remaining is updated at most every upload_progress_interval ms (each
 * update is a change sent to the hub), 0 to set it only once the upload is done
 * @static
 * @type {number}
 * @default 1000
 * @memberof FileSystem
 */
FileSystem.upload_progress_interval = 1000;
/**
 * longest wait, in ms, between two attempts to reach the hub
 * @static
 * @type {number}
 * @default 10000
 * @memberof FileSystem
 */
FileSystem.reconnect_max_delay = 10000;
/**
 * ms each hub of a list has to say whether it writes, when the one in use does not answer or does not write anymore
 * (the hubs of a pair, SpinalHub 4.8.0)
 * @static
 * @default 3000
 */
FileSystem.hub_look_timeout = 3000;
/**
 * with several hubs, ms without a byte from the one in use after which it is asked whether it still writes; without
 * an answer twice, the others are asked: a machine that lost its power closes no connection. 0: never
 * @static
 * @default 5000
 */
FileSystem.hub_watch_interval = 5000;
/**
 * no hub of a pair writes and none says it is of the pair anymore, for that long (ms): the pair was taken apart. The
 * program goes on with the hub in use, if it answers alone. Three times that when every hub of the list answers and
 * their pair was made again from the start (a writer of a term below the one seen)
 * @static
 * @default 10000
 */
FileSystem.hub_apart_delay = 10000;
/**
 * Two connections of one program to the same hub with two accounts share their models: a model one of them loaded
 * is given to the other without asking the hub. With a hub that enforces rights (it names `rights-enforced`), what
 * one account may read would so be given to the other: 'refuse', the connection made last is closed with an error.
 * 'allow': as before, for a program whose accounts may read the same things. A hub that has no rights, or only
 * observes them: both work, whatever this says
 * @static
 * @default 'refuse'
 */
FileSystem.several_accounts = 'refuse';
/**
 * After a hub was killed, what it lost of the last second is told from what it has by a receipt each request that
 * changes something leaves on it (HubLedger): a few more bytes per request, and a value more on the hub for each one
 * of a window of 5 s. 'pair' (default): with the hubs of a pair only. 'always': with one hub too, from SpinalHub
 * 4.7.1 on (the garbage collector of the older ones frees the receipts). Without receipts, a hub killed (not stopped) and started again keeps the values, the lists and the
 * attributes changed in its last second, compared with what it has; a model created in that second, a value both
 * this program and another added to, a change of the nodes of a graph may be lost.
 */
FileSystem.receipts = 'pair';
/**
 * wait, in ms, before trying again after the hub refused the credentials (a wrong password does not become right
 * by retrying at once: the hub may be fixed meanwhile). Doubles at each refusal up to login_retry_max_delay
 * @static
 * @type {number}
 * @default 30000
 * @memberof FileSystem
 */
FileSystem.login_retry_delay = 30000;
/**
 * longest wait, in ms, between two attempts after the hub refused the credentials
 * @static
 * @type {number}
 * @default 900000 (15 minutes)
 * @memberof FileSystem
 */
FileSystem.login_retry_max_delay = 900000;
/**
 * number of models loaded back per request once a new session is open
 * @static
 * @type {number}
 * @default 1000
 * @memberof FileSystem
 */
FileSystem.resync_batch_size = 1000;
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
FileSystem.resync_hashes = readResyncHashes();
/**
 * the resync hashes: a hash is sent for the root and for every model holding at least this many models
 * @static
 * @type {number}
 * @default 32
 * @memberof FileSystem
 */
FileSystem.resync_hash_branch = 32;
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
FileSystem.replay_window = 10000;
/**
 * ms without a new change after which the changed models are sent: the changes of a burst leave together
 * @static
 * @type {number}
 * @default 250
 * @memberof FileSystem
 */
FileSystem.change_delay = 250;
/**
 * ms a change waits at most before it is sent, while changes keep coming less than change_delay apart (without
 * it a program changing a model more often than every change_delay, and loading nothing, sent nothing until it
 * paused, and lost it all when it stopped first). 0: no limit, as before
 * @static
 * @type {number}
 * @default 1000
 * @memberof FileSystem
 */
FileSystem.change_max_delay = 1000;
/**
 * ms without a new command (a load, changes to send) after which the request leaves: the commands of a burst
 * leave in one request
 * @static
 * @type {number}
 * @default 20
 * @memberof FileSystem
 */
FileSystem.send_delay = 20;
/**
 * ms a command waits at most before its request leaves, while commands keep coming less than send_delay apart.
 * 0: no limit, as before
 * @static
 * @type {number}
 * @default 100
 * @memberof FileSystem
 */
FileSystem.send_max_delay = 100;
/**
 * a load, a search or a read of the hub leaves once the current task of the program ended (the ones asked in the
 * same task still leave in one request). false: they wait send_delay, as the changes do (as before 2.8.2)
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem.send_asks_now = true;
/**
 * in a browser, the tab asks before it closes (or reloads, or leaves the page) while a change is not saved
 * on the hub yet : a changed model not sent, a batch of changes not answered, a file being uploaded. The
 * browser shows its own message. false : never ask
 * @static
 * @type {boolean}
 * @default true
 * @memberof FileSystem
 */
FileSystem.confirm_close = true;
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
FileSystem.tls = undefined;
/**
 * ms between two checks of the TLS files (their date) : a renewed certificate is used by the next connections
 * @static
 * @default 1000
 */
FileSystem.tls_check_interval = 1000;
// files sent to the hub (PUT) and not answered yet
FileSystem._uploads_in_flight = 0;
FileSystem._close_watched = false;
/**
 * @static
 * @type {boolean}
 * @memberof FileSystem
 */
FileSystem.is_cordova = typeof document !== 'undefined'
    ? document.URL.indexOf('http://') == -1 &&
        document.URL.indexOf('https://') == -1
    : false;
/**
 * data are sent after a timeout (and are concatened before)
 * @static
 * @type Map<number, Model>
 * @memberof FileSystem
 */
FileSystem._objects_to_send = new Map();
/**
 * functions to be called after an answer
 * @static
 * @type {number}
 * @memberof FileSystem
 */
FileSystem._nb_callbacks = 0;
/**
 * @static
 * @type {{ [id: number]: SpinalLoadCallBack<Model> }}
 * @memberof FileSystem
 */
FileSystem._callbacks = {};
/** the range / figures commands of time series waiting for their answer (SpinalHub docs/feature-timeseries.md) */
FileSystem._series_callbacks = new Map();
/** the graph searches waiting for their answer (SpinalHub docs/feature-graph-search.md) */
FileSystem._find_callbacks = new Map();
/**
 * @static
 * @type {[string, SpinalLoadCallBack<Model>][]}
 * @memberof FileSystem
 */
FileSystem._type_callbacks = []; // list of callbacks associated to a type: [ [ "type", function ], ... ]
/**
 * number of instances of FileSystem
 * @private
 * @static
 * @type {number}
 * @memberof FileSystem
 */
FileSystem._nb_insts = 0;
/**
 * @private
 * @static
 * @type {{ [idInstance: number]: FileSystem }}
 * @memberof FileSystem
 */
FileSystem._insts = {};
/**
 * ref to Path waiting to be registered before sending data
 * @static
 * @type {{ [key: number]: Path }}
 * @memberof FileSystem
 */
FileSystem._files_to_upload = {};
/**
 * Ptr objects that need an update, associated with FileSystem_tmp_objects
 * @static
 * @type {{ [key: number]: Model }}
 * @memberof FileSystem
 */
// the pointers written with the temporary id of their model, per id : one or several (bug hunt 2026-12-19, round 12)
FileSystem._ptr_to_update = {};
/**
 * objects waiting for a real _server_id
 * @static
 * @type {{ [key: number]: Model }}
 * @memberof FileSystem
 */
FileSystem._tmp_objects = {};
/**
 * _server_id -> model, for the code of the connector. Holds more than 2^23
 * models, which an object or a Map can't
 * @static
 * @type {ModelTable}
 * @memberof FileSystem
 */
FileSystem._models = new ModelTable_1.ModelTable();
/**
 * Stand-ins of models an answer of the hub referred to (an attribute, a list item) that are not in memory: the
 * hub thought the session had them (an answer with their creation lost on the way, bug hunt 2026-12-19, H03-1).
 * The reference used to become an empty new Model, which the next write of the list or of the object sent to the
 * hub as a new model in place of the real one (another program's item replaced by an empty one). A stand-in keeps
 * the id of the real model: the list or object written refers to it; the stand-in itself is never written. Dropped
 * once the hub sends the model (its creation).
 */
FileSystem._stand_ins = new Map();
/**
 * _server_id -> object : FileSystem._models seen as an object, for the
 * programs and the answers of the hub. Object.keys and for...in on it can't
 * go past 2^23 models, use FileSystem.forEachModel
 * @static
 * @type {{ [key: number]: Model }}
 * @memberof FileSystem
 */
FileSystem._objects = FileSystem._models.asObject();
/**
 * @static
 * @type {string}
 * @memberof FileSystem
 */
FileSystem.url_com = '/sceen/_';
/**
 * @static
 * @type {string}
 * @memberof FileSystem
 */
FileSystem.url_upload = '/sceen/upload';
/**
 * conector type : Browser or Node
 * @static
 * @type {('Node' | 'Browser')}
 * @memberof FileSystem
 */
FileSystem.CONNECTOR_TYPE = typeof globalThis.global != 'undefined' ? 'Node' : 'Browser';
FileSystem._in_mk_chan_eval = false;
FileSystem._max_paths = 256;
FileSystem._sending_data = false;
/**
 * debounce from set
 * @static
 * @memberof FileSystem
 */
FileSystem._have_model_changed_debounced = (0, debounced_1.debounced)(FileSystem._model_changed_func, () => FileSystem.change_delay, () => FileSystem.change_max_delay);
/**
 * debounce from send
 * @static
 * @memberof FileSystem
 */
FileSystem._send_data_to_hub_debounced = (0, debounced_1.debounced)(FileSystem._send_data_to_hub_func, () => FileSystem.send_delay, () => FileSystem.send_max_delay);
/**
 * number of changed models a request sends at most ; the size (max_batch_size) usually comes first
 * @static
 * @default Infinity
 * @memberof FileSystem
 */
FileSystem.send_model_limit = Infinity;
/**
 * A local push / remove on a list, and an add on a Val, go to the hub as such (SpinalHub 4.5.0, docs/feature-merge-ops.md):
 * two programs appending to the same list at once keep both items, two adding 1 to a value give 2. Off: the
 * whole list or value is written, as before (the last writer wins). Only with binary or JSON requests, and hubs
 * naming 'list-ops' / 'add'.
 * @static
 * @default true
 */
FileSystem.merge_ops = true;
/**
 * The changes of the lists travel as such with the hubs that follow the versions of the lists (SpinalHub 4.6.15
 * alpha, 'list-delta', docs/feature-list-delta.md of SpinalHub): the hub sends a change of a list this program
 * follows as the items put in and taken out at an index, in place of the whole list, and the changes made here
 * (push, remove, insert, splice, unshift, pop, an item replaced) go the same way, without the whole list beside
 * them. Nothing changes for the program: same lists, same binds. Off: whole lists both ways, as with the other
 * hubs. Only with binary answers. Read when a request leaves: to set before connecting, or at any time.
 * @static
 * @default true
 */
FileSystem.list_delta = true;
/** (tests, measures) the changes of the lists made here are written as such to the hubs that follow the versions */
FileSystem._list_delta_send = true;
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
FileSystem.max_batch_size = 1000000;
/**
 * the connector, given to the hub with each request sending data : the hub (4.2.14 and later) logs the ones
 * older than it expects. In the X-Spinal-Connector header, or in the URL (connector parameter) when the hub is
 * on another origin than the page (see _connector_in_url)
 * @static
 * @memberof FileSystem
 */
FileSystem.CONNECTOR = `spinal-core-connectorjs/${(0, connectorVersion_1.connectorVersion)()}`;
/**
 * The nodes of a graph as models of the hub: filled by the graph entry point (spinal-core-connectorjs/graph) when a
 * program loads it, undefined otherwise. Nothing of the core loads that entry point.
 * @static
 */
FileSystem._graph = undefined;
/**
 * max time (ms) send_data_eval waits for a referenced server_id to
 * materialise before giving up, so a never-arriving object can neither leak
 * its polling timer nor hang the awaiting callback forever.
 * @static
 * @memberof FileSystem
 */
FileSystem._callback_wait_timeout = 30000;
FileSystem._sends_after_task = false;
FileSystem._dropped = ChangeOrder_1.DROPPED;
FileSystem._send_after_push_planned = false;
/**
 * to be redefined to change the handling of a connection that gave up :
 * called only when the connection cannot be kept anymore (auto_reconnect off,
 * or no credentials to open a new session), the default handler exits the
 * process in Node. An outage the connection recovers from goes to
 * onConnectionStateChange.
 * @static
 * @memberof FileSystem
 */
FileSystem.onConnectionError = FileSystem._onConnectionError;
/**
 * to be redefined to follow the connection to the hub : called on every
 * change of state (connecting, connected, disconnected, reconnecting,
 * resyncing, refused, closed). refused : the hub refuses the credentials
 * (wrong password...), not a network problem. The default handler shows the popup in a browser and
 * does nothing in Node, the connection logs its events itself.
 * @static
 * @memberof FileSystem
 */
FileSystem.onConnectionStateChange = FileSystem._onConnectionStateChange;
/** new models nested in one another written by one call (see set_server_id_if_necessary) */
FileSystem.max_write_depth = 200;
/**
 * send changes of m to instances.
 * @static
 * @param {Model} m
 * @memberof FileSystem
 */
/** false while an answer of the hub is applied and no connection follows a model: see _eval_hub_answer */
FileSystem._hubs_watch = true;
FileSystem._fallback_classes = new Map();
function share_command(server_id, share_type, targetName, file_name) {
    return `h ${server_id} ${share_type} ${encodeURI(targetName)} ${encodeURI(file_name)} `;
}
/** calls f after the current task: setImmediate where there is one (Node), a 0 ms timer elsewhere (browsers have none) */
function soon(f) {
    if (typeof setImmediate === 'function')
        setImmediate(f);
    else
        setTimeout(f, 0);
}
/** FileSystem.resync_hashes from SPINAL_RESYNC_HASHES (Node), 'off' otherwise */
function readResyncHashes() {
    const env = typeof process !== 'undefined' && process.env ? process.env.SPINAL_RESYNC_HASHES : undefined;
    return env === 'check' || env === 'on' ? env : 'off';
}
/**
 * the statements of the JavaScript of an answer of the hub (bug hunt 2026-12-19, round 14): one starts a line with
 * FSo[, _w(, _c., var or FileSystem.; the lines of a set_attr and the tmp. lines of a list go with the one before.
 * plain(i): the text from statement i, after the declaration of FSo and dUriC; statementAt: the statement of a line
 * of that text
 */
class AnswerStatements {
    constructor(text) {
        this.text = text;
        this.starts = [0];
        this.lines = [1]; // the line of each start in the text (from 1)
        const re = AnswerStatements.START;
        re.lastIndex = 0;
        let line = 1;
        let counted = 0;
        for (let m = re.exec(text); m !== null; m = re.exec(text)) {
            if (!m[1]) {
                if (m.index === re.lastIndex)
                    re.lastIndex++;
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
    count() {
        return this.starts.length;
    }
    plain(start) {
        return (start > 0 && this.head ? `${this.head}\n` : '') + this.text.slice(this.starts[start]);
    }
    /** the statement at line (from 1) of plain(start); -1 for the declaration */
    statementAt(line, start) {
        const withHead = start > 0 && this.head !== '';
        if (withHead && line === 1)
            return -1;
        const original = line - (withHead ? 2 : 1) + this.lines[start];
        let lo = start;
        let hi = this.lines.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (this.lines[mid] <= original)
                lo = mid;
            else
                hi = mid - 1;
        }
        return lo;
    }
}
exports.AnswerStatements = AnswerStatements;
AnswerStatements.START = /(^|\n)(?=FSo\[|_w\(|_c\.|var |FileSystem\.)/g;
/** the line (from 1) of the eval'd answer a thrown error comes from, read from its stack; undefined when unknown */
function evalLine(error) {
    const stack = error && typeof error.stack === 'string' ? error.stack : '';
    // V8: "at eval (eval at f (file:1:2), <anonymous>:LINE:COL)"; Firefox: "file line 1 > eval:LINE:COL"; the last
    // one is the eval of the answer (an eval of the program's code it called comes before)
    let found;
    const re = /(?:\(eval at [^\n]*<anonymous>:(\d+):\d+\)| > eval:(\d+):\d+)/g;
    for (let m = re.exec(stack); m !== null; m = re.exec(stack))
        found = Number(m[1] || m[2]);
    return found;
}
/** the server id of a model on the hub (a multiple of 4), or the number given; undefined when it has none yet */
function hubId(m) {
    if (typeof m === 'number')
        return m > 0 ? m : undefined;
    const id = m ? m._server_id : undefined;
    return typeof id === 'number' && id > 0 && id % 4 === 0 ? id : undefined;
}
/** the fields of a query that make it a node query (graph-search-data) */
const NODE_QUERY_KEYS = ['data', 'filter', 'offset', 'count', 'minDepth', 'perParent', 'parents', 'relationTypes'];
/** the fields of a node query that need graph-search-links (with data.relation) */
const LINK_KEYS = ['perParent', 'parents', 'relationTypes'];
/**
 * why FileSystem.find_nodes failed: code 'unsupported' (an older hub), 'refused', 'unknown', 'bad-query', 'failed' (a
 * node the API v2 code could not read, node query) or 'timeout' (no answer of the hub in time)
 */
class GraphSearchError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'GraphSearchError';
    }
}
exports.GraphSearchError = GraphSearchError;
//# sourceMappingURL=FileSystem.js.map