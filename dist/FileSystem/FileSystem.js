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
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (_) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __values = (this && this.__values) || function(o) {
    var s = typeof Symbol === "function" && Symbol.iterator, m = s && o[s], i = 0;
    if (m) return m.call(o);
    if (o && typeof o.length === "number") return {
        next: function () {
            if (o && i >= o.length) o = void 0;
            return { value: o && o[i++], done: !o };
        }
    };
    throw new TypeError(s ? "Object is not iterable." : "Symbol.iterator is not defined.");
};
var __read = (this && this.__read) || function (o, n) {
    var m = typeof Symbol === "function" && o[Symbol.iterator];
    if (!m) return o;
    var i = m.call(o), r, ar = [], e;
    try {
        while ((n === void 0 || n-- > 0) && !(r = i.next()).done) ar.push(r.value);
    }
    catch (error) { e = { error: error }; }
    finally {
        try {
            if (r && !r.done && (m = i["return"])) m.call(i);
        }
        finally { if (e) throw e.error; }
    }
    return ar;
};
exports.__esModule = true;
exports.AnswerStatements = exports.FileSystem = void 0;
var ModelProcessManager_1 = require("../ModelProcessManager");
var ModelArrays_1 = require("../Models/ModelArrays");
var NewAlertMsg_1 = require("../Utils/DomHelper/NewAlertMsg");
var Directory_1 = require("./Models/Directory");
var HubConnection_1 = require("./HubConnection");
var ModelTable_1 = require("./ModelTable");
var PathTransfer_1 = require("./PathTransfer");
var HubAnswer_1 = require("./HubAnswer");
var HubCommands_1 = require("./HubCommands");
var axios_1 = require("axios");
var SpinalEventEmitter_1 = require("../Utils/SpinalEventEmitter");
var debounce = require("lodash.debounce");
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
var FileSystem = /** @class */ (function () {
    function FileSystem(_a) {
        var protocol = _a.protocol, url = _a.url, port = _a.port, home_dir = _a.home_dir, userid = _a.userid, password = _a.password, sessionId = _a.sessionId, accessToken = _a.accessToken;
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
            var _accessToken = accessToken.startsWith('Bearer ')
                ? accessToken
                : "Bearer ".concat(accessToken);
            this._accessToken = _accessToken;
        }
        this._num_inst = FileSystem._nb_insts++;
        // register this in FileSystem instances
        FileSystem._insts[this._num_inst] = this;
        FileSystem._watch_close();
        // first, we need a session id fom the server
        if (!sessionId) {
            if (userid != null) {
                this.send("U ".concat(userid, " ").concat(password, " "));
            }
            this.send("S ".concat(this._num_inst, " "));
        }
        else {
            FileSystem._insts[this._num_inst]._session_num = sessionId;
        }
        this._axiosInst = axios_1["default"].create(__assign({ headers: {
                authorization: this._accessToken
            }, maxBodyLength: Infinity, maxContentLength: Infinity }, FileSystem._get_keep_alive_agents()));
        // the credentials open a new session when the hub restarts
        this._hub = new HubConnection_1.HubConnection(this, userid, password);
        this.make_channel_loop();
    }
    /** the answer to a range of a time series (also called by the JavaScript answers) */
    FileSystem._ts_values = function (cb, more, values) {
        var f = FileSystem._series_callbacks.get(cb);
        if (f === undefined)
            return;
        FileSystem._series_callbacks["delete"](cb);
        FileSystem._safely(function () { return f(values, more, false); });
    };
    /** the answer to the figures of a time series (also called by the JavaScript answers) */
    FileSystem._ts_figures = function (cb, values) {
        FileSystem._ts_values(cb, false, values);
    };
    /** the answer to a range of a text series: (date or ms, text) flat (also called by the JavaScript answers) */
    FileSystem._ts_texts = function (cb, more, values) {
        FileSystem._ts_values(cb, more, values);
    };
    FileSystem._stand_in = function (server_id) {
        var model = FileSystem._stand_ins.get(server_id);
        if (model === undefined) {
            model = new ModelProcessManager_1.ModelProcessManager._def['Model']();
            model._server_id = server_id;
            model._hub_stand_in = true;
            FileSystem._stand_ins.set(server_id, model);
            console.warn("[hub] an answer of the hub refers to model ".concat(server_id, ", not in memory: a stand-in keeps its place, never written"));
        }
        return model;
    };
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
    FileSystem.prototype._hub_reads_commands = function () {
        var v = this._hub_version;
        return v !== null && (v[0] > 4 || (v[0] === 4 && v[1] >= 4));
    };
    /** the hub sends the data of the loads through the long poll when asked (SpinalHub 4.4.0) */
    FileSystem.prototype._hub_loads_in_channel = function () {
        return FileSystem.load_channel && this._hub_reads_commands();
    };
    /** the hub answers the load if different (H) with the branches it has the same */
    FileSystem.prototype._hub_has_resync_hashes = function () {
        return this._hub_features.includes('resync-hashes');
    };
    /**
     * the hub names this feature in PowerBy: 'resync-chunks' (H with chunks of lists), 'list-ops' (A and X: append to a
     * list, remove from it), 'add' (I: add to a value), SpinalHub 4.5.0
     */
    FileSystem.prototype._hub_has = function (feature) {
        return this._hub_features.includes(feature);
    };
    FileSystem.prototype._hub_reads_session_header = function () {
        var v = this._hub_version;
        return v !== null && (v[0] > 4 || (v[0] === 4 && v[1] >= 3));
    };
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
    FileSystem.prototype._session_transport = function (session, params, kind) {
        if (params === void 0) { params = ''; }
        if (kind === void 0) { kind = 'poll'; }
        var inUrl = FileSystem._connector_in_url();
        var readsHeader = this._hub_reads_session_header();
        var headers = inUrl ? {} : { 'X-Spinal-Session': String(session) };
        var sInUrl = kind === 'file' ? inUrl && readsHeader : inUrl || !readsHeader;
        var parts = [];
        if (params)
            parts.push(params);
        if (sInUrl)
            parts.push("s=".concat(encodeURIComponent(String(session))));
        return { query: parts.length ? "?".concat(parts.join('&')) : '', headers: headers };
    };
    FileSystem._connector_in_url = function () {
        return FileSystem.CONNECTOR_TYPE === 'Browser' && (FileSystem.is_cordova || !/^\/(?!\/)/.test(FileSystem.url_com));
    };
    /**
     * Build (once) the Node http/https keep-alive agents. In the browser axios
     * ignores these, so we return nothing there.
     * @private
     * @static
     * @return {{ httpAgent?: any; httpsAgent?: any }}
     * @memberof FileSystem
     */
    FileSystem._get_keep_alive_agents = function () {
        if (FileSystem.CONNECTOR_TYPE !== 'Node')
            return {};
        if (!FileSystem._httpAgent) {
            // the long-poll holds one socket for ~30s, so keep the pool generous to
            // avoid head-of-line blocking between the channel GET and write POSTs.
            var agentOpts = {
                keepAlive: true,
                keepAliveMsecs: 30000,
                maxSockets: 64,
                maxFreeSockets: 16,
                // an idle connection is closed before the hub closes it (after 3 minutes) : a request sent on it as
                // the hub closes it gets no answer (socket hang up)
                timeout: 60000
            };
            var http = require('http');
            var https = require('https');
            // empty in a bundle for the browser (the "browser" field of package.json),
            // where a page may define window.global
            if (typeof http.Agent !== 'function')
                return {};
            FileSystem._httpAgent = new http.Agent(agentOpts);
            FileSystem._httpsAgent = new https.Agent(agentOpts);
        }
        return {
            httpAgent: FileSystem._httpAgent,
            httpsAgent: FileSystem._httpsAgent
        };
    };
    /**
     * the state of the connection to the hub
     * @return {*}  {IConnectionStatus}
     * @memberof FileSystem
     */
    FileSystem.prototype.getConnectionStatus = function () {
        return this._hub.getStatus();
    };
    /**
     * stops the connection : no request leaves anymore
     * @memberof FileSystem
     */
    FileSystem.prototype.close = function () {
        this._hub.close();
        delete FileSystem._insts[this._num_inst];
    };
    /**
     * true while a change is not saved on the hub yet : a changed model not sent, a batch of changes the hub
     * has not answered (it waits to be sent again while the hub does not answer), a file being uploaded.
     * False when no connection is open : nothing can be sent anymore
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    FileSystem.hasPendingChanges = function () {
        var open = false;
        for (var k in FileSystem._insts) {
            open = true;
            var hub = FileSystem._insts[k]._hub;
            if (hub && hub.hasUnsavedChanges())
                return true;
        }
        if (!open)
            return false;
        return (FileSystem._objects_to_send.size > 0 ||
            FileSystem._uploads_in_flight > 0 ||
            Object.keys(FileSystem._files_to_upload).length > 0);
    };
    /** in a browser, once : the tab asks before closing while changes are not saved (confirm_close) */
    FileSystem._watch_close = function () {
        if (FileSystem._close_watched || FileSystem.CONNECTOR_TYPE !== 'Browser')
            return;
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function')
            return;
        FileSystem._close_watched = true;
        window.addEventListener('beforeunload', FileSystem._on_before_unload);
    };
    /**
     * the beforeunload handler : asks the browser to confirm while changes are not saved, and sends what
     * waits for the debounce right away, so that it may be saved while the browser asks
     * @static
     * @param {{ preventDefault?: () => void; returnValue?: any }} event
     * @return {*}  {boolean} true when the browser is asked to confirm
     * @memberof FileSystem
     */
    FileSystem._on_before_unload = function (event) {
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
    };
    FileSystem.prototype.load = function (path, callback) {
        var _this = this;
        if (typeof callback === 'undefined') {
            return new Promise(function (resolve, reject) {
                FileSystem._send_chan();
                _this.send("L ".concat(FileSystem._nb_callbacks, " ").concat(encodeURI(path), " "));
                FileSystem._callbacks[FileSystem._nb_callbacks] = function (model, isError) {
                    if (!model || isError)
                        reject(new Error('Error Load'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        FileSystem._send_chan();
        this.send("L ".concat(FileSystem._nb_callbacks, " ").concat(encodeURI(path), " "));
        FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
        FileSystem._nb_callbacks++;
    };
    /**
     * load all the objects of $type
     * @template T
     * @param {string} type
     * @param {SpinalLoadCallBack<T>} callback
     * @memberof FileSystem
     */
    FileSystem.prototype.load_type = function (type, callback) {
        FileSystem._send_chan();
        this.send("R 0 ".concat(type, " "));
        FileSystem._type_callbacks.push([type, callback]);
    };
    FileSystem.prototype.load_or_make_dirProm = function (dir) {
        return __awaiter(this, void 0, void 0, function () {
            var res, error_1, lst, nir, oir, n_res, n_dir, error_2;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        _a.trys.push([0, 2, , 7]);
                        return [4 /*yield*/, this.load(dir)];
                    case 1:
                        res = _a.sent();
                        return [2 /*return*/, res];
                    case 2:
                        error_1 = _a.sent();
                        if (dir === '/')
                            throw error_1;
                        lst = dir
                            .split('/')
                            .reduce(function (acc, v) {
                            if (v.length)
                                acc.push(v);
                            return acc;
                        }, []);
                        nir = lst.pop();
                        oir = '/' + lst.join('/');
                        _a.label = 3;
                    case 3:
                        _a.trys.push([3, 5, , 6]);
                        return [4 /*yield*/, this.load_or_make_dirProm(oir)];
                    case 4:
                        n_res = _a.sent();
                        n_dir = new Directory_1.Directory();
                        n_res.add_file(nir, n_dir);
                        return [2 /*return*/, n_dir];
                    case 5:
                        error_2 = _a.sent();
                        throw error_2;
                    case 6: return [3 /*break*/, 7];
                    case 7: return [2 /*return*/];
                }
            });
        });
    };
    FileSystem.prototype.load_or_make_dir = function (dir, callback) {
        var _this = this;
        if (typeof callback === 'undefined')
            return this.load_or_make_dirProm(dir);
        this.load(dir, function (res, err) {
            if (err) {
                if (dir === '/') {
                    return callback(null, err);
                }
                else {
                    var lst = dir
                        .split('/')
                        .reduce(function (acc, v) {
                        if (v.length)
                            acc.push(v);
                        return acc;
                    }, []);
                    var nir_1 = lst.pop();
                    var oir = '/' + lst.join('/');
                    _this.load_or_make_dir(oir, function (n_res, n_err) {
                        if (n_err) {
                            return callback(null, n_err);
                        }
                        else {
                            var n_dir = new Directory_1.Directory();
                            n_res.add_file(nir_1, n_dir);
                            return callback(n_dir, n_err);
                        }
                    });
                }
            }
            else {
                return callback(res, err);
            }
        });
    };
    FileSystem.prototype.load_ptr = function (ptr, callback) {
        var _this = this;
        if (typeof callback === 'undefined') {
            if (!ptr)
                return Promise.reject('Error Load ptr');
            var loaded = FileSystem._models.get(ptr);
            if (typeof loaded !== 'undefined') {
                return Promise.resolve(loaded);
            }
            return new Promise(function (resolve, reject) {
                FileSystem._send_chan();
                _this.send("l ".concat(FileSystem._nb_callbacks, " ").concat(ptr, " "));
                FileSystem._callbacks[FileSystem._nb_callbacks] = function (model, isError) {
                    if (!model || isError)
                        reject(new Error('Error Load ptr'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        if (!ptr)
            setImmediate(function () { return callback(undefined); });
        else if (typeof FileSystem._models.get(ptr) !== 'undefined') {
            setImmediate(function () { return callback(FileSystem._models.get(ptr)); });
        }
        else {
            FileSystem._send_chan();
            this.send("l ".concat(FileSystem._nb_callbacks, " ").concat(ptr, " "));
            FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
            FileSystem._nb_callbacks++;
        }
    };
    FileSystem.prototype.load_right = function (ptr, callback) {
        var _this = this;
        if (typeof callback === 'undefined') {
            return new Promise(function (resolve, reject) {
                FileSystem._send_chan();
                _this.send("r ".concat(ptr, " ").concat(FileSystem._nb_callbacks, " "));
                FileSystem._callbacks[FileSystem._nb_callbacks] = function (model) {
                    if (!model)
                        reject(new Error('Error load_right'));
                    resolve(model);
                };
                FileSystem._nb_callbacks++;
            });
        }
        FileSystem._send_chan();
        this.send("r ".concat(ptr, " ").concat(FileSystem._nb_callbacks, " "));
        FileSystem._callbacks[FileSystem._nb_callbacks] = callback;
        FileSystem._nb_callbacks++;
    };
    /**
     * @param {(Model | number)} ptr
     * @param {string} file_name
     * @param {number} share_type
     * @param {string} targetName
     * @memberof FileSystem
     */
    FileSystem.prototype.share_model = function (ptr, file_name, share_type, targetName) {
        // the changes are written when the request leaves : a model just attached has no id yet
        if (typeof ptr !== 'number' && ptr._server_id == null) {
            this._waiting_shares.push({ model: ptr, share_type: share_type, targetName: targetName, file_name: file_name });
            FileSystem._send_data_to_hub_debounced();
            return;
        }
        FileSystem._send_chan();
        this.send(share_command(typeof ptr === 'number' ? ptr : ptr._server_id, share_type, targetName, file_name));
    };
    /**
     * the shares of models that had no id : the batch creates them (if its changes didn't), the h commands go
     * after it, with the commands queued
     * @private
     * @param {IFsData} [changes] the changes written for the batch
     * @return {*}  {(IFsData | undefined)} the changes, with the models created for the shares
     * @memberof FileSystem
     */
    FileSystem.prototype._has_waiting_shares = function () {
        return this._waiting_shares.length > 0;
    };
    FileSystem.prototype._write_waiting_shares = function (changes) {
        var e_1, _a;
        if (this._waiting_shares.length === 0)
            return changes;
        var out = changes || { cre: '', mod: '', later: [], taken: [], registered: [] };
        try {
            for (var _b = __values(this._waiting_shares), _d = _b.next(); !_d.done; _d = _b.next()) {
                var share = _d.value;
                FileSystem.set_server_id_if_necessary(out, share.model);
                this._data_to_send += share_command(share.model._server_id, share.share_type, share.targetName, share.file_name);
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_1) throw e_1.error; }
        }
        this._waiting_shares = [];
        return out;
    };
    /**
     * explicitly send a command
     * @private
     * @param {string} data
     * @memberof FileSystem
     */
    FileSystem.prototype.send = function (data) {
        // while the hub does not answer, what is asked waits behind the last state
        // of the models changed meanwhile (see HubConnection.defer)
        if (this._hub && this._hub.isDeferring())
            this._hub.defer(data);
        else
            this._data_to_send += data;
        FileSystem._send_data_to_hub_debounced();
    };
    /**
     * debounced function to send data to the server
     * @private
     * @static
     * @return {*}
     * @memberof FileSystem
     */
    FileSystem._send_data_to_hub_func = function () {
        return __awaiter(this, void 0, void 0, function () {
            var takers, resyncing, k, hub, format, writer, changes, takers_1, takers_1_1, inst, map_prom, k, inst, error_3;
            var e_2, _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (FileSystem._sending_data === true) {
                            FileSystem._send_data_to_hub_debounced();
                            return [2 /*return*/];
                        }
                        takers = [];
                        resyncing = false;
                        for (k in FileSystem._insts) {
                            hub = FileSystem._insts[k]._hub;
                            if (hub && hub.acceptsChanges()) {
                                takers.push(FileSystem._insts[k]);
                                resyncing = resyncing || hub.isResyncing();
                            }
                        }
                        format = FileSystem.request_format;
                        writer = format !== 'text' && takers.length > 0 && takers.every(function (inst) { return inst._hub.writesCommands(); })
                            ? new HubCommands_1.CommandWriter(format, FileSystem.merge_ops && takers.every(function (inst) { return inst._hub_has('list-ops'); }), FileSystem.merge_ops && takers.every(function (inst) { return inst._hub_has('add'); }))
                            : undefined;
                        changes = takers.length > 0 && FileSystem._objects_to_send.size > 0
                            ? FileSystem._get_chan_data(resyncing ? Infinity : FileSystem.max_batch_size, writer)
                            : undefined;
                        try {
                            for (takers_1 = __values(takers), takers_1_1 = takers_1.next(); !takers_1_1.done; takers_1_1 = takers_1.next()) {
                                inst = takers_1_1.value;
                                changes = inst._write_waiting_shares(changes);
                            }
                        }
                        catch (e_2_1) { e_2 = { error: e_2_1 }; }
                        finally {
                            try {
                                if (takers_1_1 && !takers_1_1.done && (_a = takers_1["return"])) _a.call(takers_1);
                            }
                            finally { if (e_2) throw e_2.error; }
                        }
                        map_prom = [];
                        for (k in FileSystem._insts) {
                            inst = FileSystem._insts[k];
                            map_prom.push(inst._send_data_to_hub_instance(takers.indexOf(inst) >= 0 ? changes : undefined));
                        }
                        _b.label = 1;
                    case 1:
                        _b.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, Promise.all(map_prom)];
                    case 2:
                        _b.sent();
                        return [3 /*break*/, 4];
                    case 3:
                        error_3 = _b.sent();
                        console.log(error_3);
                        FileSystem._sending_data = false;
                        return [2 /*return*/, FileSystem.onConnectionError(4)];
                    case 4:
                        FileSystem._sending_data = false;
                        // a closed connection takes nothing anymore : without the check, a change left at close() was tried again every
                        // few ms for ever (and kept a Node process alive)
                        if (FileSystem._objects_to_send.size !== 0 && !FileSystem._hubs_deferring() && FileSystem._hubs_open()) {
                            this._send_chan();
                        }
                        else {
                            SpinalEventEmitter_1.SpinalEventEmitter.getInstance().emit(EventConnectorJS.SEND_RESPONSE_END);
                        }
                        return [2 /*return*/];
                }
            });
        });
    };
    /**
     * send the data to the server
     * @private
     * @param {IFsData} [changes] the changed models written for this request
     * @return {*}
     * @memberof FileSystem
     */
    FileSystem.prototype._send_data_to_hub_instance = function (changes) {
        return this._hub.sendQueuedData(changes);
    };
    /**
     * apply an answer of the hub to the models
     * @param {string} responseText
     * @param {() => void} [afterEval] called once the models are updated,
     * before the load callbacks run
     * @memberof FileSystem
     */
    FileSystem.prototype.send_data_eval = function (responseText, afterEval) {
        if (FileSystem._disp)
            console.log('resp ->', FileSystem._describe_answer(responseText));
        this._eval_hub_answer(responseText, true, afterEval, false);
    };
    /** a push of the hub; it may carry the data and the callbacks of loads (load_channel) */
    FileSystem.prototype.make_channel_eval = function (responseText, afterEval) {
        if (FileSystem._disp)
            console.log('chan ->', FileSystem._describe_answer(responseText));
        this._eval_hub_answer(responseText, true, afterEval, true);
    };
    FileSystem._describe_answer = function (answer) {
        if (answer === null || typeof answer === 'string')
            return answer;
        return answer.format === 'json' ? JSON.stringify(answer.data) : "[binary answer, ".concat(answer.data.length, " bytes]");
    };
    /**
     * apply an answer of the hub : its operations (binary or JSON, SpinalHub 4.4.0), or the javascript of the older
     * hubs, evaluated. A model the hub sends again, to a new session after it restarted, keeps its instance : the
     * graph, the caches and the binds of the program reference it.
     * @private
     * @memberof FileSystem
     */
    FileSystem.prototype._eval_hub_answer = function (responseText, withCallbacks, afterEval, fromPush) {
        var e_3, _a, e_4, _b;
        var _this = this;
        var _d, _e;
        if (fromPush === void 0) { fromPush = false; }
        if (!responseText)
            return;
        // the order of the changes (SpinalHub 4.4.0): a push older than a local change not answered yet is kept aside
        var order = this._hub ? this._hub.order : undefined;
        var _c = []; // callbacks
        var created = [];
        var fresh = []; // the models this answer creates
        // the models it sends, for the connection settling the changes held through a restart of the hub
        var sent = this._hub && ((_e = (_d = this._hub).isHolding) === null || _e === void 0 ? void 0 : _e.call(_d)) ? [] : undefined;
        var _w = function (sid, className) {
            var e_5, _a;
            if (sent !== undefined)
                sent.push(sid);
            var known = FileSystem._models.get(sid);
            if (known !== undefined && FileSystem._is_instance_of(known, className)) {
                return;
            }
            var _obj = FileSystem._create_model_by_name(className);
            if (sid != null && _obj != null) {
                FileSystem._stand_ins["delete"](sid);
                _obj._server_id = sid;
                FileSystem._models.set(sid, _obj);
                fresh.push(_obj);
                try {
                    for (var _b = __values(FileSystem._type_callbacks), _d = _b.next(); !_d.done; _d = _b.next()) {
                        var _e = __read(_d.value, 2), type = _e[0], cb = _e[1];
                        var mod_R = ModelProcessManager_1.ModelProcessManager.spinal[type] || ModelProcessManager_1.ModelProcessManager._def[type];
                        if (mod_R && _obj instanceof mod_R) {
                            created.push({ cb: cb, _obj: _obj });
                        }
                    }
                }
                catch (e_5_1) { e_5 = { error: e_5_1 }; }
                finally {
                    try {
                        if (_d && !_d.done && (_a = _b["return"])) _a.call(_b);
                    }
                    finally { if (e_5) throw e_5.error; }
                }
            }
        };
        FileSystem._sig_server = false;
        try {
            if (typeof responseText === 'string') {
                // FSo[id] of a model not in memory: a stand-in (see _stand_in)
                FileSystem._models.missing = FileSystem._stand_in;
                // a statement of the hub that throws (a model whose set throws, a method a model of another kind lacks) no
                // longer stops the rest of the answer (later values, temporary ids, callbacks: bug hunt 2026-12-19, round 14):
                // the line of the statement that threw is read from the stack of the error (V8: Node, Chrome, Edge; Firefox),
                // the statements after it are run; the first error is thrown after them, as for the binary and JSON answers.
                // No line in the stack (another engine, not an Error): the rest is not run, as before. Nothing is added to an
                // answer that runs through (a try per statement cost +45 % time and twice the memory on 400,000 statements)
                var __errs = [];
                var limit = Error.stackTraceLimit;
                try {
                    // the frame of the eval under the frames of the program's code
                    if (typeof limit === 'number' && limit < 200)
                        Error.stackTraceLimit = 200;
                    var statements = void 0;
                    var start = 0;
                    for (;;) {
                        try {
                            eval(statements === undefined ? responseText : statements.plain(start));
                            break;
                        }
                        catch (error) {
                            __errs.push(error);
                            var line = evalLine(error);
                            if (statements === undefined)
                                statements = new AnswerStatements(responseText);
                            var at = line === undefined ? -1 : statements.statementAt(line, start);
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
                    console.error("[hub] ".concat(__errs.length - 1, " more statements of the answer failed"));
                if (__errs.length > 0)
                    throw __errs[0];
            }
            else {
                var target = {
                    create: _w,
                    // what an attribute or a list item refers to: a stand-in when not in memory (see _stand_in)
                    model: function (id) { var _a; return (_a = FileSystem._models.get(id)) !== null && _a !== void 0 ? _a : FileSystem._stand_in(id); },
                    callback: function (cb, id, error) {
                        _c.push([cb, id, error]);
                    },
                    tmpId: function (tmp, id) {
                        void FileSystem._tmp_id_to_real(tmp, id);
                    },
                    session: function (inst, session) {
                        var fs = FileSystem._insts[inst];
                        if (fs)
                            fs._session_num = session;
                        FileSystem._timeout_send_func();
                    },
                    poll: function () { return undefined; },
                    same: function (cb, ids) {
                        var _a, _b;
                        if (_this._hub)
                            (_b = (_a = _this._hub).resyncSame) === null || _b === void 0 ? void 0 : _b.call(_a, cb, ids);
                    },
                    sameChunks: function (cb, chunks) {
                        var _a, _b;
                        if (_this._hub)
                            (_b = (_a = _this._hub).resyncSameChunks) === null || _b === void 0 ? void 0 : _b.call(_a, cb, chunks);
                    },
                    seriesValues: function (cb, more, values) { return FileSystem._ts_values(cb, more, values); },
                    seriesFigures: function (cb, values) { return FileSystem._ts_figures(cb, values); },
                    seriesTexts: function (cb, more, values) { return FileSystem._ts_texts(cb, more, values); },
                    seq: function (id, n) {
                        var _a, _b;
                        if (fromPush && _this._hub)
                            (_b = (_a = _this._hub).notePushed) === null || _b === void 0 ? void 0 : _b.call(_a, id);
                        if (order === undefined)
                            return;
                        if (fromPush)
                            order.pushed(id, n, FileSystem._models.get(id));
                        else
                            order.changeAnswered(id, n);
                    },
                    values: function (id) {
                        var m = FileSystem._models.get(id);
                        return order === undefined ? m : order.values(id, m);
                    }
                };
                var missing = responseText.format === 'binary' ? (0, HubAnswer_1.applyBinary)(responseText.data, target) : (0, HubAnswer_1.applyJson)(responseText.data, target);
                if (missing > 0)
                    console.warn("[hub] an answer of the hub changed ".concat(missing, " models not in memory (skipped)"));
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
        for (var i = 0; i < fresh.length; i++)
            ModelArrays_1.ModelArrays.compact(fresh[i]);
        if (afterEval)
            FileSystem._safely(afterEval);
        if (sent !== undefined && sent.length > 0)
            FileSystem._safely(function () { var _a, _b; return (_b = (_a = _this._hub).onHubModels) === null || _b === void 0 ? void 0 : _b.call(_a, sent); });
        var _loop_1 = function (cb, _obj) {
            FileSystem._safely(function () { return cb(_obj); });
        };
        try {
            for (var created_1 = __values(created), created_1_1 = created_1.next(); !created_1_1.done; created_1_1 = created_1.next()) {
                var _f = created_1_1.value, cb = _f.cb, _obj = _f._obj;
                _loop_1(cb, _obj);
            }
        }
        catch (e_3_1) { e_3 = { error: e_3_1 }; }
        finally {
            try {
                if (created_1_1 && !created_1_1.done && (_a = created_1["return"])) _a.call(created_1);
            }
            finally { if (e_3) throw e_3.error; }
        }
        if (!withCallbacks)
            return;
        // a load answered through the long poll: what its callback changes leaves at once, as after the answer of a
        // request (otherwise it waited for _have_model_changed_debounced, 250 ms per load then write)
        if (fromPush && _c.length > 0)
            FileSystem._plan_send_after_push();
        var _loop_2 = function (nbCb, servId, error) {
            // a range / figures command refused (a wrong id, a node that is no time series)
            var series = FileSystem._series_callbacks.get(nbCb);
            if (series !== undefined) {
                FileSystem._series_callbacks["delete"](nbCb);
                FileSystem._safely(function () { return series([], false, true); });
                return "continue";
            }
            var callback = FileSystem._callbacks[nbCb];
            if (typeof callback !== 'function')
                return "continue";
            if (servId != 0 && typeof FileSystem._models.get(servId) === 'undefined') {
                // the model comes with a push of the channel not applied yet ; give
                // up after a while, so that the awaiting load does not hang forever
                var startedAt_1 = Date.now();
                var interval_1 = setInterval(function () {
                    if (typeof FileSystem._models.get(servId) !== 'undefined') {
                        clearInterval(interval_1);
                        FileSystem._safely(function () { return callback(FileSystem._models.get(servId), error); });
                        if (fromPush)
                            FileSystem._plan_send_after_push();
                    }
                    else if (Date.now() - startedAt_1 > FileSystem._callback_wait_timeout) {
                        clearInterval(interval_1);
                        FileSystem._safely(function () { return callback(undefined, true); });
                    }
                }, 200);
            }
            else {
                FileSystem._safely(function () { return callback(FileSystem._models.get(servId), error); });
            }
        };
        try {
            for (var _c_1 = __values(_c), _c_1_1 = _c_1.next(); !_c_1_1.done; _c_1_1 = _c_1.next()) {
                var _g = __read(_c_1_1.value, 3), nbCb = _g[0], servId = _g[1], error = _g[2];
                _loop_2(nbCb, servId, error);
            }
        }
        catch (e_4_1) { e_4 = { error: e_4_1 }; }
        finally {
            try {
                if (_c_1_1 && !_c_1_1.done && (_b = _c_1["return"])) _b.call(_c_1);
            }
            finally { if (e_4) throw e_4.error; }
        }
    };
    FileSystem._is_instance_of = function (model, className) {
        var ctor = ModelProcessManager_1.ModelProcessManager._def[className] || ModelProcessManager_1.ModelProcessManager.spinal[className];
        if (ctor !== undefined && model.constructor === ctor)
            return true;
        return ModelProcessManager_1.ModelProcessManager.get_object_class(model) === className;
    };
    /** an error in a callback of the program must not stop the connection */
    FileSystem._safely = function (fn) {
        try {
            fn();
        }
        catch (error) {
            console.error('[hub] error in a callback', error);
        }
    };
    FileSystem.prototype.make_channel_loop = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _a, data, afterEval;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (!(this._session_num <= 0)) return [3 /*break*/, 2];
                        // wait for the end of the 1st response from the server
                        return [4 /*yield*/, SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SEND_RESPONSE_END)];
                    case 1:
                        // wait for the end of the 1st response from the server
                        _b.sent();
                        _b.label = 2;
                    case 2:
                        if (!true) return [3 /*break*/, 6];
                        return [4 /*yield*/, this._send_make_channel()];
                    case 3:
                        _a = _b.sent(), data = _a.data, afterEval = _a.afterEval;
                        // a timed-out channel poll yields no data ; skip the eval and re-open the
                        // channel instead of eval(undefined)-ing on every reconnect cycle.
                        if (!data)
                            return [3 /*break*/, 2];
                        FileSystem._in_mk_chan_eval = true;
                        if (!(FileSystem._sending_data === true)) return [3 /*break*/, 5];
                        return [4 /*yield*/, SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SEND_RESPONSE_END)];
                    case 4:
                        _b.sent();
                        _b.label = 5;
                    case 5:
                        this.make_channel_eval(data, afterEval());
                        FileSystem._in_mk_chan_eval = false;
                        SpinalEventEmitter_1.SpinalEventEmitter.getInstance().emit(EventConnectorJS.SUBCRIBE_RESPONSE_END);
                        return [3 /*break*/, 2];
                    case 6: return [2 /*return*/];
                }
            });
        });
    };
    FileSystem.prototype._send_make_channel = function () {
        return this._hub.pollChannel();
    };
    /**
     * after the callbacks of a push, on the next tick (the code after `await load()` runs in a microtask): the
     * changes waiting are sent now, as _send_data_to_hub_func does after the answer of a request
     * @private
     * @static
     * @memberof FileSystem
     */
    FileSystem._plan_send_after_push = function () {
        if (FileSystem._send_after_push_planned)
            return;
        FileSystem._send_after_push_planned = true;
        setTimeout(function () {
            FileSystem._send_after_push_planned = false;
            if (FileSystem._objects_to_send.size === 0 ||
                FileSystem._in_mk_chan_eval ||
                FileSystem._hubs_deferring() ||
                !FileSystem._hubs_open())
                return;
            FileSystem._have_model_changed_debounced.cancel();
            FileSystem._send_chan();
        }, 0);
    };
    FileSystem._model_changed_func = function () {
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!(FileSystem._in_mk_chan_eval === true)) return [3 /*break*/, 2];
                        return [4 /*yield*/, SpinalEventEmitter_1.SpinalEventEmitter.getInstance().waitEvt(EventConnectorJS.SUBCRIBE_RESPONSE_END)];
                    case 1:
                        _a.sent();
                        _a.label = 2;
                    case 2:
                        FileSystem._send_chan();
                        return [2 /*return*/];
                }
            });
        });
    };
    /**
     * send a request for a "push" channel.
     * Called in the server response
     * @private
     * @memberof FileSystem
     * @deprecated
     */
    FileSystem.prototype.make_channel = function () {
        // Called in the server response
        // leave empty
    };
    FileSystem._onConnectionStateChange = function (status) {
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
    };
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
    FileSystem._onConnectionError = function (error_code) {
        var msg = '';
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
                            backgroundColor: '#ff5b57'
                        },
                        {
                            txt: 'close',
                            backgroundColor: '#348fe2',
                            click: function () {
                                return FileSystem.popup.hide();
                            }
                        },
                    ]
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
    };
    /**
     * get the first running inst
     * @static
     * @return {*}  {FileSystem}
     * @memberof FileSystem
     */
    FileSystem.get_inst = function () {
        for (var k in FileSystem._insts) {
            return FileSystem._insts[k];
        }
    };
    /**
     * calls callback for every model of the hub in memory, with its server id.
     * Unlike a walk of FileSystem._objects, works with more than 2^23 models
     * @static
     * @param {(model: Model, serverId: number) => void} callback
     * @memberof FileSystem
     */
    FileSystem.forEachModel = function (callback) {
        FileSystem._models.forEach(callback);
    };
    /**
     * @static
     * @param {IFsData} out
     * @param {Model} obj
     * @memberof FileSystem
     */
    FileSystem.set_server_id_if_necessary = function (out, obj) {
        if (obj._server_id == null) {
            // registering
            obj._server_id = FileSystem._get_new_tmp_server_id();
            FileSystem._tmp_objects[obj._server_id] = obj;
            if (out.registered)
                out.registered.push(obj);
            // new object
            var ncl = ModelProcessManager_1.ModelProcessManager.get_object_class(obj);
            if (obj._underlying_fs_type != null) {
                if (out.w)
                    out.w.setType(obj._server_id, ncl);
                else
                    out.mod += "T ".concat(obj._server_id, " ").concat(ncl, " ");
                ncl = obj._underlying_fs_type();
            }
            if (out.w)
                out.w.create(obj._server_id, ncl);
            else
                out.cre += "N ".concat(obj._server_id, " ").concat(ncl, " ");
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
    };
    /** the length of the changes written in a batch (bytes of the binary or JSON commands, or text) */
    FileSystem._written_size = function (out) {
        return out.w ? out.w.size() : out.cre.length + out.mod.length;
    };
    /**
     * set_server_id_if_necessary, when the batch has room left for a new model (out.budget) : false otherwise,
     * nothing is written and the container of obj waits for a next batch (out.later)
     * @static
     * @param {IFsData} out
     * @param {Model} obj
     * @return {*}  {boolean} obj has an id
     * @memberof FileSystem
     */
    FileSystem._register = function (out, obj) {
        if (obj._server_id != null)
            return true;
        if (out.budget !== undefined && FileSystem._written_size(out) >= out.budget)
            return false;
        FileSystem.set_server_id_if_necessary(out, obj);
        return true;
    };
    /** runs fn as an answer of the hub: the changes it makes are not sent back */
    FileSystem._apply_from_hub = function (fn) {
        var before = FileSystem._sig_server;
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
    };
    /**
     * send changes of m to instances.
     * @static
     * @param {Model} m
     * @memberof FileSystem
     */
    FileSystem.signal_change = function (m) {
        var _a;
        if (FileSystem._sig_server) {
            for (var k in FileSystem._insts) {
                var hub = FileSystem._insts[k]._hub;
                if (hub)
                    hub.onLocalChange(m);
            }
            FileSystem._objects_to_send.set(m.model_id, m);
            this._have_model_changed_debounced();
        }
        else if (FileSystem.replay_window > 0) {
            // a change the hub sent
            for (var k in FileSystem._insts) {
                var hub = FileSystem._insts[k]._hub;
                if (hub)
                    (_a = hub.onRemoteChange) === null || _a === void 0 ? void 0 : _a.call(hub, m);
            }
        }
    };
    /**
     * called by the models before a local change : the connection keeps the
     * state the model had, to tell after a restart of the hub whether the hub
     * lost the change or another program changed the model since
     * @static
     * @param {Model} m
     * @memberof FileSystem
     */
    FileSystem.before_change = function (m) {
        var _a;
        if (!FileSystem._sig_server || m._server_id == null || FileSystem.replay_window <= 0)
            return;
        for (var k in FileSystem._insts) {
            var hub = FileSystem._insts[k]._hub;
            if (hub)
                (_a = hub.onBeforeChange) === null || _a === void 0 ? void 0 : _a.call(hub, m);
        }
    };
    /**
     * @static
     * @param {number} tmp_id
     * @param {number} res
     * @return {*}  {void}
     * @memberof FileSystem
     */
    FileSystem._tmp_id_to_real = function (tmp_id, res) {
        return __awaiter(this, void 0, void 0, function () {
            var tmp, ptr, _a, _b, p, p;
            var e_6, _d;
            return __generator(this, function (_e) {
                tmp = FileSystem._tmp_objects[tmp_id];
                FileSystem._models.set(res, tmp);
                tmp._server_id = res;
                delete FileSystem._tmp_objects[tmp_id];
                ptr = FileSystem._ptr_to_update[tmp_id];
                if (ptr != null) {
                    delete FileSystem._ptr_to_update[tmp_id];
                    try {
                        // every pointer to the model : two of them written in one batch kept the temporary id in the first one
                        // (bug hunt 2026-12-19, round 12)
                        for (_a = __values(Array.isArray(ptr) ? ptr : [ptr]), _b = _a.next(); !_b.done; _b = _a.next()) {
                            p = _b.value;
                            // not a pointer set to another model meanwhile
                            if (p.data.model == null || p.data.model === tmp)
                                p.data.value = res;
                        }
                    }
                    catch (e_6_1) { e_6 = { error: e_6_1 }; }
                    finally {
                        try {
                            if (_b && !_b.done && (_d = _a["return"])) _d.call(_a);
                        }
                        finally { if (e_6) throw e_6.error; }
                    }
                }
                FileSystem.signal_change(tmp);
                if (FileSystem._files_to_upload[tmp_id] != null && tmp.file != null) {
                    p = FileSystem._files_to_upload[tmp_id];
                    delete FileSystem._files_to_upload[tmp_id];
                    // sent through interruptions ; a failure is logged and kept in p.upload_error
                    (0, PathTransfer_1.uploadPath)(p, FileSystem.get_inst())["catch"](function () { return undefined; });
                }
                return [2 /*return*/];
            });
        });
    };
    /** a plain model of the type name, for a registered class that can't be built without arguments */
    FileSystem._fallback_model = function (name, error) {
        var ctor = FileSystem._fallback_classes.get(name);
        if (ctor === undefined) {
            console.error("[hub] the class registered for the type \"".concat(name, "\" throws when built without arguments : its models are loaded as plain models of that type"), error);
            ctor = /** @class */ (function (_super) {
                __extends(class_1, _super);
                function class_1() {
                    return _super !== null && _super.apply(this, arguments) || this;
                }
                return class_1;
            }(ModelProcessManager_1.ModelProcessManager._def['Model']));
            // its type, for the writes and FileSystem._is_instance_of
            ctor._constructorName = name;
            Object.defineProperty(ctor, 'name', { value: name });
            FileSystem._fallback_classes.set(name, ctor);
        }
        return new ctor();
    };
    FileSystem._create_model_by_name = function (name) {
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
                console.warn("Got Model type \"".concat(name, "\" from hub but not registered."));
            }
            ModelProcessManager_1.ModelProcessManager.spinal[name] = new Function("return class ".concat(name, " extends ModelProcessManager._def[\"Model\"] {}"))();
            // its type: _constructorName was the one of Model (inherited), so get_object_class gave "Model": a type
            // registered later did not match the instance, the next answer sending the model again (after a restart of
            // the hub) built a new one in its place (the program's references and binds on the old one) ; deep_copy,
            // File.model_type wrote "Model" (bug hunt 2026-12-19, round 12)
            ModelProcessManager_1.ModelProcessManager.spinal[name]._constructorName = name;
            return new ModelProcessManager_1.ModelProcessManager.spinal[name]();
        }
        return new ModelProcessManager_1.ModelProcessManager.spinal[name]();
    };
    /**
     * @deprecated
     * @static
     * @param {*} _child
     * @param {*} _parent
     * @return {*}  {*}
     * @memberof FileSystem
     */
    FileSystem.extend = function (_child, _parent) {
        throw 'FileSystem.extend is a legacy function, do not use';
    };
    /**
     * @private
     * @static
     * @return {*}  {number}
     * @memberof FileSystem
     */
    FileSystem._get_new_tmp_server_id = function () {
        FileSystem._cur_tmp_server_id++;
        if (FileSystem._cur_tmp_server_id % 4 === 0) {
            FileSystem._cur_tmp_server_id++;
        }
        return FileSystem._cur_tmp_server_id;
    };
    /**
     * send changes. They are written when the request leaves (_send_data_to_hub_func), the changed models
     * stay in _objects_to_send until then : a model changed a thousand times meanwhile is sent once, with its
     * last state
     * @private
     * @static
     * @memberof FileSystem
     */
    FileSystem._send_chan = function () {
        FileSystem._send_data_to_hub_debounced();
    };
    /**
     * true while the connection of an instance is not closed
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    FileSystem._hubs_open = function () {
        for (var k in FileSystem._insts) {
            var hub = FileSystem._insts[k]._hub;
            if (hub && !hub.isClosed())
                return true;
        }
        return false;
    };
    /**
     * true when the connection of every instance waits for the hub
     * @private
     * @static
     * @return {*}  {boolean}
     * @memberof FileSystem
     */
    FileSystem._hubs_deferring = function () {
        var instances = 0;
        for (var k in FileSystem._insts) {
            var hub = FileSystem._insts[k]._hub;
            if (!hub || !hub.isDeferring())
                return false;
            instances++;
        }
        return instances > 0;
    };
    /**
     * writes the changed models, until the batch reaches budget
     * @private
     * @static
     * @param {number} budget
     * @return {*}  {IFsData}
     * @memberof FileSystem
     */
    /** what a batch holds so far (see _out_rollback) */
    FileSystem._out_mark = function (out) {
        return { cre: out.cre.length, mod: out.mod.length, registered: out.registered.length, later: out.later.length, w: out.w !== undefined ? out.w.mark() : undefined };
    };
    /** takes back what was written in a batch since mark: its new models forget their temporary id */
    FileSystem._out_rollback = function (out, mark) {
        var e_7, _a;
        out.cre = out.cre.slice(0, mark.cre);
        out.mod = out.mod.slice(0, mark.mod);
        try {
            for (var _b = __values(out.registered.splice(mark.registered)), _d = _b.next(); !_d.done; _d = _b.next()) {
                var model = _d.value;
                var tmp = model._server_id;
                if (tmp == null || FileSystem._tmp_objects[tmp] !== model)
                    continue;
                delete FileSystem._tmp_objects[tmp];
                delete FileSystem._ptr_to_update[tmp];
                delete FileSystem._files_to_upload[tmp];
                model._server_id = undefined;
            }
        }
        catch (e_7_1) { e_7 = { error: e_7_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _b["return"])) _a.call(_b);
            }
            finally { if (e_7) throw e_7.error; }
        }
        out.later.length = mark.later;
        out.deferred.length = 0;
        out.depth = 0;
        if (out.w !== undefined && mark.w !== undefined)
            out.w.rollback(mark.w);
    };
    FileSystem._get_chan_data = function (budget, writer) {
        var e_8, _a, e_9, _b;
        var _d;
        var out = { cre: '', mod: '', budget: budget, later: [], taken: [], registered: [], w: writer, deferred: [], depth: 0 };
        var nb_model = 0;
        try {
            for (var _e = __values(FileSystem._objects_to_send), _f = _e.next(); !_f.done; _f = _e.next()) {
                var _g = __read(_f.value, 2), id = _g[0], model = _g[1];
                if (nb_model >= FileSystem.send_model_limit || FileSystem._written_size(out) >= budget)
                    break;
                nb_model++;
                FileSystem._objects_to_send["delete"](id);
                // a stand-in of a model the hub has (see _stand_in): writing its empty state would empty the real model
                if (model._hub_stand_in === true)
                    continue;
                out.taken.push(model);
                var mark = FileSystem._out_mark(out);
                try {
                    model._get_fs_data(out);
                    while (out.deferred.length > 0)
                        out.deferred.pop()._get_fs_data(out);
                    if (FileSystem.replay_window > 0) {
                        for (var k in FileSystem._insts) {
                            var hub = FileSystem._insts[k]._hub;
                            if (hub)
                                (_d = hub.onWritten) === null || _d === void 0 ? void 0 : _d.call(hub, model);
                        }
                    }
                }
                catch (error) {
                    // the others are sent : a model that can't be written stopped every change after it. What it wrote is taken
                    // back: a command written in part made the whole batch malformed (refused by the hub; 2.7 then threw reading
                    // it back, the changes after it waited for ever), and its new models forget their temporary id (bug hunt
                    // 2026-12-19, round 12)
                    FileSystem._out_rollback(out, mark);
                    console.error("[hub] a ".concat(ModelProcessManager_1.ModelProcessManager.get_object_class(model), " cannot be sent to the hub, its change is dropped"), error);
                }
            }
        }
        catch (e_8_1) { e_8 = { error: e_8_1 }; }
        finally {
            try {
                if (_f && !_f.done && (_a = _e["return"])) _a.call(_e);
            }
            finally { if (e_8) throw e_8.error; }
        }
        try {
            // after the loop, which would take them again
            for (var _h = __values(out.later), _j = _h.next(); !_j.done; _j = _h.next()) {
                var model = _j.value;
                FileSystem._objects_to_send.set(model.model_id, model);
            }
        }
        catch (e_9_1) { e_9 = { error: e_9_1 }; }
        finally {
            try {
                if (_j && !_j.done && (_b = _h["return"])) _b.call(_h);
            }
            finally { if (e_9) throw e_9.error; }
        }
        return out;
    };
    /**
     * @private
     * @static
     * @memberof FileSystem
     * @deprecated
     * do not remove used in eval
     */
    FileSystem._timeout_send_func = function () { };
    /**
     * @static
     * @return {*}  {*}
     * @memberof FileSystem
     */
    FileSystem._my_xml_http_request = function () {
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
                var XMLHttpRequest_node = require('xhr2');
                FileSystem._XMLHttpRequest = XMLHttpRequest_node;
            }
            return new FileSystem._XMLHttpRequest();
        }
        else {
            console.error('you must define CONNECTOR_TYPE');
        }
    };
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
     * in a browser, the tab asks before it closes (or reloads, or leaves the page) while a change is not saved
     * on the hub yet : a changed model not sent, a batch of changes not answered, a file being uploaded. The
     * browser shows its own message. false : never ask
     * @static
     * @type {boolean}
     * @default true
     * @memberof FileSystem
     */
    FileSystem.confirm_close = true;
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
    FileSystem.CONNECTOR = "spinal-core-connectorjs/".concat(connectorVersion());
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
     * resyncing, refused, closed). refused : the hub refuses the credentials
     * (wrong password...), not a network problem. The default handler shows the popup in a browser and
     * does nothing in Node, the connection logs its events itself.
     * @static
     * @memberof FileSystem
     */
    FileSystem.onConnectionStateChange = FileSystem._onConnectionStateChange;
    /** new models nested in one another written by one call (see set_server_id_if_necessary) */
    FileSystem.max_write_depth = 200;
    FileSystem._fallback_classes = new Map();
    return FileSystem;
}());
exports.FileSystem = FileSystem;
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
    return "h ".concat(server_id, " ").concat(share_type, " ").concat(encodeURI(targetName), " ").concat(encodeURI(file_name), " ");
}
/** FileSystem.resync_hashes from SPINAL_RESYNC_HASHES (Node), 'off' otherwise */
function readResyncHashes() {
    var env = typeof process !== 'undefined' && process.env ? process.env.SPINAL_RESYNC_HASHES : undefined;
    return env === 'check' || env === 'on' ? env : 'off';
}
/**
 * the statements of the JavaScript of an answer of the hub (bug hunt 2026-12-19, round 14): one starts a line with
 * FSo[, _w(, _c., var or FileSystem.; the lines of a set_attr and the tmp. lines of a list go with the one before.
 * plain(i): the text from statement i, after the declaration of FSo and dUriC; statementAt: the statement of a line
 * of that text
 */
var AnswerStatements = /** @class */ (function () {
    function AnswerStatements(text) {
        this.text = text;
        this.starts = [0];
        this.lines = [1]; // the line of each start in the text (from 1)
        var re = AnswerStatements.START;
        re.lastIndex = 0;
        var line = 1;
        var counted = 0;
        for (var m = re.exec(text); m !== null; m = re.exec(text)) {
            if (!m[1]) {
                if (m.index === re.lastIndex)
                    re.lastIndex++;
                continue;
            }
            var at = m.index + 1;
            for (var i = text.indexOf('\n', counted); i !== -1 && i < at; i = text.indexOf('\n', i + 1)) {
                line++;
                counted = i + 1;
            }
            this.starts.push(at);
            this.lines.push(line);
        }
        var first = text.slice(0, this.starts.length > 1 ? this.starts[1] - 1 : text.length);
        this.head = /^var FSo=[^\n]*$/.test(first) ? first : '';
    }
    AnswerStatements.prototype.count = function () {
        return this.starts.length;
    };
    AnswerStatements.prototype.plain = function (start) {
        return (start > 0 && this.head ? "".concat(this.head, "\n") : '') + this.text.slice(this.starts[start]);
    };
    /** the statement at line (from 1) of plain(start); -1 for the declaration */
    AnswerStatements.prototype.statementAt = function (line, start) {
        var withHead = start > 0 && this.head !== '';
        if (withHead && line === 1)
            return -1;
        var original = line - (withHead ? 2 : 1) + this.lines[start];
        var lo = start;
        var hi = this.lines.length - 1;
        while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            if (this.lines[mid] <= original)
                lo = mid;
            else
                hi = mid - 1;
        }
        return lo;
    };
    AnswerStatements.START = /(^|\n)(?=FSo\[|_w\(|_c\.|var |FileSystem\.)/g;
    return AnswerStatements;
}());
exports.AnswerStatements = AnswerStatements;
/** the line (from 1) of the eval'd answer a thrown error comes from, read from its stack; undefined when unknown */
function evalLine(error) {
    var stack = error && typeof error.stack === 'string' ? error.stack : '';
    // V8: "at eval (eval at f (file:1:2), <anonymous>:LINE:COL)"; Firefox: "file line 1 > eval:LINE:COL"; the last
    // one is the eval of the answer (an eval of the program's code it called comes before)
    var found;
    var re = /(?:\(eval at [^\n]*<anonymous>:(\d+):\d+\)| > eval:(\d+):\d+)/g;
    for (var m = re.exec(stack); m !== null; m = re.exec(stack))
        found = Number(m[1] || m[2]);
    return found;
}
//# sourceMappingURL=FileSystem.js.map