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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpinalUserManager = void 0;
const sendXhr_1 = require("./Utils/sendXhr");
const FileSystem_1 = require("./FileSystem/FileSystem");
const parseHubUrl_1 = require("./Utils/parseHubUrl");
/** the values of a command, encoded for the old GET route (fallback only) */
function query(params) {
    return Object.keys(params)
        .map((k) => `${k}=${encodeURIComponent(String(params[k]))}`)
        .join('&');
}
/** the admin credentials of a command, for the POST body (adminId, adminPassword) and the old GET route (a, ap) */
function adminFields(admin) {
    var _a;
    if (!admin || admin.adminId == null || admin.adminId === '')
        return { headers: {}, body: {}, get: {} };
    const id = String(admin.adminId);
    const password = (_a = admin.adminPassword) !== null && _a !== void 0 ? _a : '';
    return { headers: {}, body: { adminId: id, adminPassword: password }, get: { a: id, ap: password } };
}
/** the default port of a protocol when none is given */
function portOf(port, protocol) {
    const p = port == null ? '' : String(port);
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
class SpinalUserManager {
    /** POST the command; the old GET route if the POST is refused by a proxy that does not know it */
    static async _command(options, post, body, get, getParams, headers = {}) {
        const json = {};
        for (const k of Object.keys(body))
            json[k] = String(body[k]);
        let response;
        try {
            response = await (0, sendXhr_1.sendXhr)(options, `/api/${post}`, 'POST', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify(json));
        }
        catch (status) {
            if (!SpinalUserManager.getFallback || (status !== 404 && status !== 405))
                throw status;
            if (!SpinalUserManager.warned) {
                SpinalUserManager.warned = true;
                console.warn(`spinal-core-connectorjs: /api/${post} is not forwarded to the hub (${status}): credentials sent in the URL (old route). Update the web server in front of the hub.`);
            }
            response = await (0, sendXhr_1.sendXhr)(options, `/${get}?${query(getParams)}`, 'GET', headers);
        }
        if (parseInt(response) === -1)
            throw new Error('command rejected by the server');
        return response;
    }
    /**
     * The connection whose session may authorize an admin command sent to `options`: `admin.fs`, else an open
     * connection to the same hub; only if the hub names admin-session and the connection has a session. Not the
     * session of another user than the admin given (`adminId`), when the connection knows its user.
     */
    static _admin_session(options, admin) {
        if (admin && admin.fs === false)
            return null;
        const candidates = [];
        if (admin && admin.fs)
            candidates.push(admin.fs);
        else {
            const insts = FileSystem_1.FileSystem._insts || {};
            for (const k in insts)
                if (SpinalUserManager._same_hub(insts[k], options))
                    candidates.push(insts[k]);
        }
        for (const fs of candidates) {
            if (!fs || typeof fs._hub_has !== 'function' || !fs._hub_has('admin-session'))
                continue;
            const session = fs._session_num;
            if (!((typeof session === 'string' && session !== '') || (typeof session === 'number' && session > 0)))
                continue;
            const user = fs._hub ? fs._hub.userid : undefined;
            if (admin && admin.adminId != null && admin.adminId !== '' && user != null && user !== '' && String(user) !== String(admin.adminId))
                continue;
            return String(session);
        }
        return null;
    }
    /** the connection talks to the hub the commands of `options` go to */
    static _same_hub(fs, options) {
        if (FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Browser' && !FileSystem_1.FileSystem.is_cordova)
            // sendXhr sends to the origin of the page, and so does the connection unless its url_com is absolute
            return !FileSystem_1.FileSystem._connector_in_url();
        try {
            const url = typeof options === 'string' ? (0, parseHubUrl_1.parseHubUrl)(options) : options;
            // (the hubs of a pair are one hub)
            if (fs._hub_list && fs._hub_list.follows && fs._hub_list.has({ protocol: url.protocol, url: url.hostname, port: url.port }))
                return true;
            return fs._url === url.hostname && portOf(fs._port, fs._protocol || 'http:') === portOf(url.port, url.protocol);
        }
        catch (e) {
            return false;
        }
    }
    /**
     * An admin command: with the admin's session when it may be used (Authorization: Bearer), then with the admin's
     * credentials if the hub refuses it (401) and they are given; with the credentials only otherwise
     */
    static async _admin_command(options, post, body, get, getParams, admin) {
        const credentials = adminFields(admin);
        const session = SpinalUserManager._admin_session(options, admin);
        if (session !== null) {
            try {
                return await SpinalUserManager._command(options, post, body, get, getParams, { Authorization: `Bearer ${session}` });
            }
            catch (status) {
                if (status !== 401 || !admin || !admin.adminPassword || admin.adminId == null || admin.adminId === '')
                    throw status;
            }
        }
        return SpinalUserManager._command(options, post, { ...body, ...credentials.body }, get, { ...getParams, ...credentials.get });
    }
    static async _run(name, run, success_callback, error_callback = null) {
        try {
            const response = await run();
            if (typeof success_callback === 'function')
                success_callback(response);
            return response;
        }
        catch (error) {
            SpinalUserManager._if_error(error_callback, name, error);
        }
    }
    static async get_user_id(options, username, password, success_callback, error_callback = null) {
        return SpinalUserManager._run('get_user_id', () => SpinalUserManager._command(options, 'user_id', { username, password }, 'get_user_id', { u: username, p: password }), success_callback, error_callback);
    }
    static async get_admin_id(options, adminName, password, success_callback, error_callback = null) {
        return SpinalUserManager._run('get_admin_id', () => SpinalUserManager._command(options, 'admin_id', { username: adminName, password }, 'get_admin_id', { u: adminName, p: password }), success_callback, error_callback);
    }
    /**
     * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: `admin`
     * ({ adminId, adminPassword, fs }, see SpinalAdminAuth), after the callbacks so that the calls of before keep
     * working (pass undefined for the callbacks you don't use). Without `admin`, the session of an open connection to
     * the hub is used when the hub reads it (4.5.2, 4.6.2) and its user is an admin. The answer: "<id> <home folder>"
     */
    static async new_account(options, username, password, success_callback, error_callback = null, admin) {
        return SpinalUserManager._run('get_new_account', () => SpinalUserManager._admin_command(options, 'new_account', { username, password }, 'get_new_account', {
            e: username,
            p: password,
            cp: password,
        }, admin), success_callback, error_callback);
    }
    static async change_password(options, user_id, password, newPassword, success_callback, error_callback = null) {
        return SpinalUserManager._run('get_change_user_password', () => SpinalUserManager._command(options, 'change_user_password', { username: user_id, oldPassword: password, newPassword }, 'get_change_user_password', { e: user_id, op: password, np: newPassword, cp: newPassword }), success_callback, error_callback);
    }
    static async delete_account(options, userId, password, userNameToDelete, success_callback, error_callback = null) {
        return SpinalUserManager._run('get_delete_account', () => SpinalUserManager._command(options, 'delete_account', { username: userNameToDelete, userId, password }, 'get_delete_account', { e: userNameToDelete, i: userId, p: password }), success_callback, error_callback);
    }
    /**
     * admin == 168 (admin). `admin`: the connection whose session may authorize the call (see SpinalAdminAuth); the
     * session of an open connection to the hub whose user is the admin is used by default on the hubs that read it
     */
    static async change_password_by_admin(options, targetUsername, targetPassword, adminUserId, adminPassword, success_callback, error_callback = null, admin) {
        return SpinalUserManager._run('get_change_user_password_by_admin', () => SpinalUserManager._admin_command(options, 'change_user_password_by_admin', { targetUsername, newPassword: targetPassword }, 'get_change_user_password_by_admin', { u: targetUsername, np: targetPassword }, { adminId: adminUserId, adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs }), success_callback, error_callback);
    }
    /** admin == 168 (admin). `admin`: see change_password_by_admin */
    static async delete_account_by_admin(options, targetUsername, adminUserId, adminPassword, success_callback, error_callback = null, admin) {
        return SpinalUserManager._run('get_delete_account_by_admin', () => SpinalUserManager._admin_command(options, 'delete_account_by_admin', { targetUsername }, 'get_delete_account_by_admin', { u: targetUsername }, { adminId: adminUserId, adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs }), success_callback, error_callback);
    }
    /**
     * admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub). `admin`: see
     * change_password_by_admin
     */
    static async change_account_rights_by_admin(options, targetUsername, targetAcountRight, adminUserId, adminPassword, success_callback, error_callback = null, admin) {
        return SpinalUserManager._run('get_change_account_rights_by_admin', () => SpinalUserManager._admin_command(options, 'change_account_rights_by_admin', { targetUsername, rights: targetAcountRight }, 'get_change_account_rights_by_admin', { u: targetUsername, r: targetAcountRight }, { adminId: adminUserId, adminPassword, fs: admin === null || admin === void 0 ? void 0 : admin.fs }), success_callback, error_callback);
    }
    static _if_error(error_callback, fun, response) {
        if (error_callback !== null) {
            return error_callback(response);
        }
        else {
            return console.log('Error on ' + fun + ' and the error_callback was not set.');
        }
    }
}
exports.SpinalUserManager = SpinalUserManager;
/** use the old GET routes (credentials in the URL) when the POST route is not reachable; false: never */
SpinalUserManager.getFallback = true;
SpinalUserManager.warned = false;
//# sourceMappingURL=SpinalUserManager.js.map