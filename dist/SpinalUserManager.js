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
exports.__esModule = true;
exports.SpinalUserManager = void 0;
var sendXhr_1 = require("./Utils/sendXhr");
var FileSystem_1 = require("./FileSystem/FileSystem");
/** the values of a command, encoded for the old GET route (fallback only) */
function query(params) {
    return Object.keys(params)
        .map(function (k) { return "".concat(k, "=").concat(encodeURIComponent(String(params[k]))); })
        .join('&');
}
/** the admin credentials of a command, for the POST body (adminId, adminPassword) and the old GET route (a, ap) */
function adminFields(admin) {
    var _a;
    if (!admin || admin.adminId == null || admin.adminId === '')
        return { headers: {}, body: {}, get: {} };
    var id = String(admin.adminId);
    var password = (_a = admin.adminPassword) !== null && _a !== void 0 ? _a : '';
    return { headers: {}, body: { adminId: id, adminPassword: password }, get: { a: id, ap: password } };
}
/** the default port of a protocol when none is given */
function portOf(port, protocol) {
    var p = port == null ? '' : String(port);
    return p !== '' ? p : protocol === 'https:' ? '443' : '80';
}
/**
 * Account commands of the hub. The user names and passwords go in the body of a POST (/api/..., hubs 4.0 and
 * later), never in the URL: a URL ends up in the logs of the proxies and of the browser. When the web server in
 * front of the hub does not forward the POST route yet (an old browser/http proxy answers 404 or 405), the command
 * falls back to the old GET route once per page, with a warning, as long as `SpinalUserManager.getFallback` is true.
 *
 * The admin commands (`new_account`, `*_by_admin`) use the session of the open connection to the hub when the hub
 * reads it (`admin-session` in PowerBy, SpinalHub 4.5.2 / 4.6.2) and its user is the admin: the admin's password is
 * not sent again. Otherwise, or if the hub refuses the session (401), the admin's id and password are sent.
 */
var SpinalUserManager = /** @class */ (function () {
    function SpinalUserManager() {
    }
    /** POST the command; the old GET route if the POST is refused by a proxy that does not know it */
    SpinalUserManager._command = function (options, post, body, get, getParams, headers) {
        if (headers === void 0) { headers = {}; }
        return __awaiter(this, void 0, void 0, function () {
            var json, _a, _b, k, response, status_1;
            var e_1, _c;
            return __generator(this, function (_d) {
                switch (_d.label) {
                    case 0:
                        json = {};
                        try {
                            for (_a = __values(Object.keys(body)), _b = _a.next(); !_b.done; _b = _a.next()) {
                                k = _b.value;
                                json[k] = String(body[k]);
                            }
                        }
                        catch (e_1_1) { e_1 = { error: e_1_1 }; }
                        finally {
                            try {
                                if (_b && !_b.done && (_c = _a["return"])) _c.call(_a);
                            }
                            finally { if (e_1) throw e_1.error; }
                        }
                        _d.label = 1;
                    case 1:
                        _d.trys.push([1, 3, , 5]);
                        return [4 /*yield*/, (0, sendXhr_1.sendXhr)(options, "/api/".concat(post), 'POST', __assign(__assign({}, headers), { 'Content-Type': 'application/json' }), JSON.stringify(json))];
                    case 2:
                        response = _d.sent();
                        return [3 /*break*/, 5];
                    case 3:
                        status_1 = _d.sent();
                        if (!SpinalUserManager.getFallback || (status_1 !== 404 && status_1 !== 405))
                            throw status_1;
                        if (!SpinalUserManager.warned) {
                            SpinalUserManager.warned = true;
                            console.warn("spinal-core-connectorjs: /api/".concat(post, " is not forwarded to the hub (").concat(status_1, "): credentials sent in the URL (old route). Update the web server in front of the hub."));
                        }
                        return [4 /*yield*/, (0, sendXhr_1.sendXhr)(options, "/".concat(get, "?").concat(query(getParams)), 'GET', headers)];
                    case 4:
                        response = _d.sent();
                        return [3 /*break*/, 5];
                    case 5:
                        if (parseInt(response) === -1)
                            throw new Error('command rejected by the server');
                        return [2 /*return*/, response];
                }
            });
        });
    };
    /**
     * The connection whose session may authorize an admin command sent to `options`: `admin.fs`, else an open
     * connection to the same hub; only if the hub names admin-session and the connection has a session. Not the
     * session of another user than the admin given (`adminId`), when the connection knows its user.
     */
    SpinalUserManager._admin_session = function (options, admin) {
        var e_2, _a;
        if (admin && admin.fs === false)
            return null;
        var candidates = [];
        if (admin && admin.fs)
            candidates.push(admin.fs);
        else {
            var insts = FileSystem_1.FileSystem._insts || {};
            for (var k in insts)
                if (SpinalUserManager._same_hub(insts[k], options))
                    candidates.push(insts[k]);
        }
        try {
            for (var candidates_1 = __values(candidates), candidates_1_1 = candidates_1.next(); !candidates_1_1.done; candidates_1_1 = candidates_1.next()) {
                var fs = candidates_1_1.value;
                if (!fs || typeof fs._hub_has !== 'function' || !fs._hub_has('admin-session'))
                    continue;
                var session = fs._session_num;
                if (!((typeof session === 'string' && session !== '') || (typeof session === 'number' && session > 0)))
                    continue;
                var user = fs._hub ? fs._hub.userid : undefined;
                if (admin && admin.adminId != null && admin.adminId !== '' && user != null && user !== '' && String(user) !== String(admin.adminId))
                    continue;
                return String(session);
            }
        }
        catch (e_2_1) { e_2 = { error: e_2_1 }; }
        finally {
            try {
                if (candidates_1_1 && !candidates_1_1.done && (_a = candidates_1["return"])) _a.call(candidates_1);
            }
            finally { if (e_2) throw e_2.error; }
        }
        return null;
    };
    /** the connection talks to the hub the commands of `options` go to */
    SpinalUserManager._same_hub = function (fs, options) {
        if (FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Browser' && !FileSystem_1.FileSystem.is_cordova)
            // sendXhr sends to the origin of the page, and so does the connection unless its url_com is absolute
            return !FileSystem_1.FileSystem._connector_in_url();
        try {
            var url = typeof options === 'string' ? new URL(options) : options;
            return fs._url === url.hostname && portOf(fs._port, fs._protocol || 'http:') === portOf(url.port, url.protocol);
        }
        catch (e) {
            return false;
        }
    };
    /**
     * An admin command: with the admin's session when it may be used (Authorization: Bearer), then with the admin's
     * credentials if the hub refuses it (401) and they are given; with the credentials only otherwise
     */
    SpinalUserManager._admin_command = function (options, post, body, get, getParams, admin) {
        return __awaiter(this, void 0, void 0, function () {
            var credentials, session, status_2;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        credentials = adminFields(admin);
                        session = SpinalUserManager._admin_session(options, admin);
                        if (!(session !== null)) return [3 /*break*/, 4];
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, SpinalUserManager._command(options, post, body, get, getParams, { Authorization: "Bearer ".concat(session) })];
                    case 2: return [2 /*return*/, _a.sent()];
                    case 3:
                        status_2 = _a.sent();
                        if (status_2 !== 401 || !admin || !admin.adminPassword || admin.adminId == null || admin.adminId === '')
                            throw status_2;
                        return [3 /*break*/, 4];
                    case 4: return [2 /*return*/, SpinalUserManager._command(options, post, __assign(__assign({}, body), credentials.body), get, __assign(__assign({}, getParams), credentials.get))];
                }
            });
        });
    };
    SpinalUserManager._run = function (name, run, success_callback, error_callback) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            var response, error_1;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        _a.trys.push([0, 2, , 3]);
                        return [4 /*yield*/, run()];
                    case 1:
                        response = _a.sent();
                        if (typeof success_callback === 'function')
                            success_callback(response);
                        return [2 /*return*/, response];
                    case 2:
                        error_1 = _a.sent();
                        SpinalUserManager._if_error(error_callback, name, error_1);
                        return [3 /*break*/, 3];
                    case 3: return [2 /*return*/];
                }
            });
        });
    };
    SpinalUserManager.get_user_id = function (options, username, password, success_callback, error_callback) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_user_id', function () { return SpinalUserManager._command(options, 'user_id', { username: username, password: password }, 'get_user_id', { u: username, p: password }); }, success_callback, error_callback)];
            });
        });
    };
    SpinalUserManager.get_admin_id = function (options, adminName, password, success_callback, error_callback) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_admin_id', function () { return SpinalUserManager._command(options, 'admin_id', { username: adminName, password: password }, 'get_admin_id', { u: adminName, p: password }); }, success_callback, error_callback)];
            });
        });
    };
    /**
     * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: `admin`
     * ({ adminId, adminPassword, fs }, see SpinalAdminAuth), after the callbacks so that the calls of before keep
     * working (pass undefined for the callbacks you don't use). Without `admin`, the session of an open connection to
     * the hub is used when the hub reads it (4.5.2, 4.6.2) and its user is an admin. The answer: "<id> <home folder>"
     */
    SpinalUserManager.new_account = function (options, username, password, success_callback, error_callback, admin) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_new_account', function () {
                        return SpinalUserManager._admin_command(options, 'new_account', { username: username, password: password }, 'get_new_account', {
                            e: username,
                            p: password,
                            cp: password
                        }, admin);
                    }, success_callback, error_callback)];
            });
        });
    };
    SpinalUserManager.change_password = function (options, user_id, password, newPassword, success_callback, error_callback) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_change_user_password', function () {
                        return SpinalUserManager._command(options, 'change_user_password', { username: user_id, oldPassword: password, newPassword: newPassword }, 'get_change_user_password', { e: user_id, op: password, np: newPassword, cp: newPassword });
                    }, success_callback, error_callback)];
            });
        });
    };
    SpinalUserManager.delete_account = function (options, userId, password, userNameToDelete, success_callback, error_callback) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_delete_account', function () {
                        return SpinalUserManager._command(options, 'delete_account', { username: userNameToDelete, userId: userId, password: password }, 'get_delete_account', { e: userNameToDelete, i: userId, p: password });
                    }, success_callback, error_callback)];
            });
        });
    };
    /**
     * admin == 168 (admin). `admin`: the connection whose session may authorize the call (see SpinalAdminAuth); the
     * session of an open connection to the hub whose user is the admin is used by default on the hubs that read it
     */
    SpinalUserManager.change_password_by_admin = function (options, targetUsername, targetPassword, adminUserId, adminPassword, success_callback, error_callback, admin) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_change_user_password_by_admin', function () {
                        return SpinalUserManager._admin_command(options, 'change_user_password_by_admin', { targetUsername: targetUsername, newPassword: targetPassword }, 'get_change_user_password_by_admin', { u: targetUsername, np: targetPassword }, { adminId: adminUserId, adminPassword: adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs });
                    }, success_callback, error_callback)];
            });
        });
    };
    /** admin == 168 (admin). `admin`: see change_password_by_admin */
    SpinalUserManager.delete_account_by_admin = function (options, targetUsername, adminUserId, adminPassword, success_callback, error_callback, admin) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_delete_account_by_admin', function () {
                        return SpinalUserManager._admin_command(options, 'delete_account_by_admin', { targetUsername: targetUsername }, 'get_delete_account_by_admin', { u: targetUsername }, { adminId: adminUserId, adminPassword: adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs });
                    }, success_callback, error_callback)];
            });
        });
    };
    /**
     * admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub). `admin`: see
     * change_password_by_admin
     */
    SpinalUserManager.change_account_rights_by_admin = function (options, targetUsername, targetAcountRight, adminUserId, adminPassword, success_callback, error_callback, admin) {
        if (error_callback === void 0) { error_callback = null; }
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                return [2 /*return*/, SpinalUserManager._run('get_change_account_rights_by_admin', function () {
                        return SpinalUserManager._admin_command(options, 'change_account_rights_by_admin', { targetUsername: targetUsername, rights: targetAcountRight }, 'get_change_account_rights_by_admin', { u: targetUsername, r: targetAcountRight }, { adminId: adminUserId, adminPassword: adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs });
                    }, success_callback, error_callback)];
            });
        });
    };
    SpinalUserManager._if_error = function (error_callback, fun, response) {
        if (error_callback !== null) {
            return error_callback(response);
        }
        else {
            return console.log('Error on ' + fun + ' and the error_callback was not set.');
        }
    };
    /** use the old GET routes (credentials in the URL) when the POST route is not reachable; false: never */
    SpinalUserManager.getFallback = true;
    SpinalUserManager.warned = false;
    return SpinalUserManager;
}());
exports.SpinalUserManager = SpinalUserManager;
//# sourceMappingURL=SpinalUserManager.js.map