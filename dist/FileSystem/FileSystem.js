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
exports.FileSystem = void 0;
const ModelProcessManager_1 = require("../ModelProcessManager");
const ModelArrays_1 = require("../Models/ModelArrays");
const NewAlertMsg_1 = require("../Utils/DomHelper/NewAlertMsg");
const Directory_1 = require("./Models/Directory");
const HubConnection_1 = require("./HubConnection");
const ModelTable_1 = require("./ModelTable");
const PathTransfer_1 = require("./PathTransfer");
const HubAnswer_1 = require("./HubAnswer");
const HubCommands_1 = require("./HubCommands");
const axios_1 = __importDefault(require("axios"));
const SpinalEventEmitter_1 = require("../Utils/SpinalEventEmitter");
const debounce = require("lodash.debounce");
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
    /** the hub sends the data of the loads through the long poll when asked (SpinalHub 4.4.0) */
    _hub_loads_in_channel() {
        return FileSystem.load_channel && this._hub_reads_commands();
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
    constructor({ protocol, url, port, home_dir, userid, password, sessionId, accessToken, }) {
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
        this._axiosInst = axios_1.default.create({
            headers: {
                authorization: this._accessToken,
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            ...FileSystem._get_keep_alive_agents(),
        });
        // the credentials open a new session when the hub restarts
        this._hub = new HubConnection_1.HubConnection(this, userid, password);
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
    static _get_keep_alive_agents() {
        if (FileSystem.CONNECTOR_TYPE !== 'Node')
            return {};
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
            if (typeof http.Agent !== 'function')
                return {};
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
    load(path, callback) {
        if (typeof callback === 'undefined') {
            return new Promise((resolve, reject) => {
                FileSystem._send_chan();
                this.send(`L ${FileSystem._nb_callbacks} ${encodeURI(path)} `);
                FileSystem._callbacks[FileSystem._nb_callbacks] = (model, isError) => {
                    if (!model || isError)
                        reject(new Error('Error Load'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        FileSystem._send_chan();
        this.send(`L ${FileSystem._nb_callbacks} ${encodeURI(path)} `);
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
        this.send(`R 0 ${type} `);
        FileSystem._type_callbacks.push([type, callback]);
    }
    async load_or_make_dirProm(dir) {
        try {
            const res = await this.load(dir);
            return res;
        }
        catch (error) {
            if (dir === '/')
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
                if (dir === '/') {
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
                FileSystem._send_chan();
                this.send(`l ${FileSystem._nb_callbacks} ${ptr} `);
                FileSystem._callbacks[FileSystem._nb_callbacks] = (model, isError) => {
                    if (!model || isError)
                        reject(new Error('Error Load ptr'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        if (!ptr)
            setImmediate(() => callback(undefined));
        else if (typeof FileSystem._models.get(ptr) !== 'undefined') {
            setImmediate(() => callback(FileSystem._models.get(ptr)));
        }
        else {
            FileSystem._send_chan();
            this.send(`l ${FileSystem._nb_callbacks} ${ptr} `);
            FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
            FileSystem._nb_callbacks++;
        }
    }
    load_right(ptr, callback) {
        if (typeof callback === 'undefined') {
            return new Promise((resolve, reject) => {
                FileSystem._send_chan();
                this.send(`r ${ptr} ${FileSystem._nb_callbacks} `);
                FileSystem._callbacks[FileSystem._nb_callbacks] = (model) => {
                    if (!model)
                        reject(new Error('Error load_right'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        FileSystem._send_chan();
        this.send(`r ${ptr} ${FileSystem._nb_callbacks} `);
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
    _write_waiting_shares(changes) {
        if (this._waiting_shares.length === 0)
            return changes;
        const out = changes || { cre: '', mod: '', later: [], taken: [], registered: [] };
        for (const share of this._waiting_shares) {
            FileSystem.set_server_id_if_necessary(out, share.model);
            this._data_to_send += share_command(share.model._server_id, share.share_type, share.targetName, share.file_name);
        }
        this._waiting_shares = [];
        return out;
    }
    /**
     * explicitly send a command
     * @private
     * @param {string} data
     * @memberof FileSystem
     */
    send(data) {
        // while the hub does not answer, what is asked waits behind the last state
        // of the models changed meanwhile (see HubConnection.defer)
        if (this._hub && this._hub.isDeferring())
            this._hub.defer(data);
        else
            this._data_to_send += data;
        FileSystem._send_data_to_hub_debounced();
    }
    /**
     * debounced function to send data to the server
     * @private
     * @static
     * @return {*}
     * @memberof FileSystem
     */
    static async _send_data_to_hub_func() {
        if (FileSystem._sending_data === true) {
            FileSystem._send_data_to_hub_debounced();
            return;
        }
        // the changed models are written now, no request sending data is in flight : the models the previous one
        // created have their real id. Written when they were queued, a change to such a model carried its
        // temporary id, unknown to the hub outside the request that created it : the hub dropped it
        const takers = [];
        let resyncing = false;
        for (const k in FileSystem._insts) {
            const hub = FileSystem._insts[k]._hub;
            if (hub && hub.acceptsChanges()) {
                takers.push(FileSystem._insts[k]);
                resyncing = resyncing || hub.isResyncing();
            }
        }
        // while resyncing, the loads are answered with the state of the models : every change made before goes
        // in the batch
        // binary or JSON when every hub taking the batch reads it : the batch is written once for all of them
        const format = FileSystem.request_format;
        const writer = format !== 'text' && takers.length > 0 && takers.every((inst) => inst._hub.writesCommands())
            ? new HubCommands_1.CommandWriter(format, FileSystem.merge_ops && takers.every((inst) => inst._hub_has('list-ops')), FileSystem.merge_ops && takers.every((inst) => inst._hub_has('add')))
            : undefined;
        let changes = takers.length > 0 && FileSystem._objects_to_send.size > 0
            ? FileSystem._get_chan_data(resyncing ? Infinity : FileSystem.max_batch_size, writer)
            : undefined;
        for (const inst of takers)
            changes = inst._write_waiting_shares(changes);
        const map_prom = [];
        for (const k in FileSystem._insts) {
            const inst = FileSystem._insts[k];
            map_prom.push(inst._send_data_to_hub_instance(takers.indexOf(inst) >= 0 ? changes : undefined));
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
        if (FileSystem._objects_to_send.size !== 0 && !FileSystem._hubs_deferring() && FileSystem._hubs_open()) {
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
        var _a, _b;
        if (!responseText)
            return;
        // the order of the changes (SpinalHub 4.4.0): a push older than a local change not answered yet is kept aside
        const order = this._hub ? this._hub.order : undefined;
        const _c = []; // callbacks
        const created = [];
        const fresh = []; // the models this answer creates
        // the models it sends, for the connection settling the changes held through a restart of the hub
        const sent = this._hub && ((_b = (_a = this._hub).isHolding) === null || _b === void 0 ? void 0 : _b.call(_a)) ? [] : undefined;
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
                fresh.push(_obj);
                for (const [type, cb] of FileSystem._type_callbacks) {
                    const mod_R = ModelProcessManager_1.ModelProcessManager.spinal[type] || ModelProcessManager_1.ModelProcessManager._def[type];
                    if (mod_R && _obj instanceof mod_R) {
                        created.push({ cb, _obj });
                    }
                }
            }
        };
        FileSystem._sig_server = false;
        try {
            if (typeof responseText === 'string')
                eval(responseText);
            else {
                const target = {
                    create: _w,
                    model: (id) => FileSystem._models.get(id),
                    callback: (cb, id, error) => {
                        _c.push([cb, id, error]);
                    },
                    tmpId: (tmp, id) => {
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
                    seq: (id, n) => {
                        var _a, _b;
                        if (fromPush && this._hub)
                            (_b = (_a = this._hub).notePushed) === null || _b === void 0 ? void 0 : _b.call(_a, id);
                        if (order === undefined)
                            return;
                        if (fromPush)
                            order.pushed(id, n, FileSystem._models.get(id));
                        else
                            order.changeAnswered(id, n);
                    },
                    values: (id) => {
                        const m = FileSystem._models.get(id);
                        return order === undefined ? m : order.values(id, m);
                    },
                };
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
            if (order !== undefined)
                order.endPush();
        }
        // before the callbacks : the program holds none of their arrays yet
        for (let i = 0; i < fresh.length; i++)
            ModelArrays_1.ModelArrays.compact(fresh[i]);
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
        for (const [nbCb, servId, error] of _c) {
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
        else if (error_code === 2 || error_code === 3 || error_code === 4) {
            if (FileSystem.CONNECTOR_TYPE === 'Browser' || FileSystem.is_cordova) {
                msg = 'Disconnected from the server, please refresh the window.';
            }
            else if (FileSystem.CONNECTOR_TYPE === 'Node') {
                console.error('Disconnected from the server.');
                process.exit();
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
            // data
            obj._get_fs_data(out);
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
    /**
     * send changes of m to instances.
     * @static
     * @param {Model} m
     * @memberof FileSystem
     */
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
        else if (FileSystem.replay_window > 0) {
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
    /**
     * @static
     * @param {number} tmp_id
     * @param {number} res
     * @return {*}  {void}
     * @memberof FileSystem
     */
    static async _tmp_id_to_real(tmp_id, res) {
        const tmp = FileSystem._tmp_objects[tmp_id];
        FileSystem._models.set(res, tmp);
        tmp._server_id = res;
        delete FileSystem._tmp_objects[tmp_id];
        const ptr = FileSystem._ptr_to_update[tmp_id];
        if (ptr != null) {
            delete FileSystem._ptr_to_update[tmp_id];
            ptr.data.value = res;
        }
        FileSystem.signal_change(tmp);
        if (FileSystem._files_to_upload[tmp_id] != null && tmp.file != null) {
            const p = FileSystem._files_to_upload[tmp_id];
            delete FileSystem._files_to_upload[tmp_id];
            // sent through interruptions ; a failure is logged and kept in p.upload_error
            (0, PathTransfer_1.uploadPath)(p, FileSystem.get_inst()).catch(() => undefined);
        }
    }
    static _create_model_by_name(name) {
        if (typeof name !== 'string') {
            return name; // for old spinalcore version
        }
        if (typeof ModelProcessManager_1.ModelProcessManager._def[name] !== 'undefined') {
            return new ModelProcessManager_1.ModelProcessManager._def[name]();
        }
        if (typeof ModelProcessManager_1.ModelProcessManager.spinal[name] === 'undefined') {
            if (FileSystem.debug === true) {
                console.warn(`Got Model type \"${name}\" from hub but not registered.`);
            }
            ModelProcessManager_1.ModelProcessManager.spinal[name] = new Function(`return class ${name} extends ModelProcessManager._def[\"Model\"] {}`)();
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
    static _get_chan_data(budget, writer) {
        var _a;
        const out = { cre: '', mod: '', budget, later: [], taken: [], registered: [], w: writer };
        let nb_model = 0;
        for (const [id, model] of FileSystem._objects_to_send) {
            if (nb_model >= FileSystem.send_model_limit || FileSystem._written_size(out) >= budget)
                break;
            nb_model++;
            FileSystem._objects_to_send.delete(id);
            out.taken.push(model);
            try {
                model._get_fs_data(out);
                if (FileSystem.replay_window > 0) {
                    for (const k in FileSystem._insts) {
                        const hub = FileSystem._insts[k]._hub;
                        if (hub)
                            (_a = hub.onWritten) === null || _a === void 0 ? void 0 : _a.call(hub, model);
                    }
                }
            }
            catch (error) {
                // the others are sent : a model that can't be written stopped every change after it
                console.error(`[hub] a ${ModelProcessManager_1.ModelProcessManager.get_object_class(model)} cannot be sent to the hub, its change is dropped`, error);
            }
        }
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
FileSystem._sending_data = false;
/**
 * debounce from set
 * @static
 * @memberof FileSystem
 */
FileSystem._have_model_changed_debounced = debounce(FileSystem._model_changed_func, 250, { leading: false });
/**
 * debounce from send
 * @static
 * @memberof FileSystem
 */
FileSystem._send_data_to_hub_debounced = debounce(FileSystem._send_data_to_hub_func, 20, { leading: false });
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
FileSystem.CONNECTOR = `spinal-core-connectorjs/${connectorVersion()}`;
/**
 * max time (ms) send_data_eval waits for a referenced server_id to
 * materialise before giving up, so a never-arriving object can neither leak
 * its polling timer nor hang the awaiting callback forever.
 * @static
 * @memberof FileSystem
 */
FileSystem._callback_wait_timeout = 30000;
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
 * resyncing, closed). The default handler shows the popup in a browser and
 * does nothing in Node, the connection logs its events itself.
 * @static
 * @memberof FileSystem
 */
FileSystem.onConnectionStateChange = FileSystem._onConnectionStateChange;
/** the version in the package.json of the connector */
function connectorVersion() {
    try {
        return require('../../package.json').version;
    }
    catch (error) {
        return 'unknown';
    }
}
function share_command(server_id, share_type, targetName, file_name) {
    return `h ${server_id} ${share_type} ${encodeURI(targetName)} ${encodeURI(file_name)} `;
}
/** FileSystem.resync_hashes from SPINAL_RESYNC_HASHES (Node), 'off' otherwise */
function readResyncHashes() {
    const env = typeof process !== 'undefined' && process.env ? process.env.SPINAL_RESYNC_HASHES : undefined;
    return env === 'check' || env === 'on' ? env : 'off';
}
//# sourceMappingURL=FileSystem.js.map