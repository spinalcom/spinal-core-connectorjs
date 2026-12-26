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
exports.spinalCore = void 0;
const FileSystem_1 = require("./FileSystem/FileSystem");
const HubRefusedError_1 = require("./FileSystem/HubRefusedError");
const ModelProcessManager_1 = require("./ModelProcessManager");
const sendXhr_1 = require("./Utils/sendXhr");
const parseHubUrl_1 = require("./Utils/parseHubUrl");
/** the first address, and the others without the account they may hold */
function hubsOf(options) {
    const list = Array.isArray(options) ? options : [options];
    if (list.length === 0)
        throw new TypeError('spinalCore.connect: no hub address given');
    const urls = list.map((address) => (typeof address === 'string' ? (0, parseHubUrl_1.parseHubUrl)(address) : address));
    return { first: urls[0], hubs: urls.slice(1).map((url) => `${url.protocol}//${url.host}`) };
}
/** what an error callback is given: the refusal of the hub (the rights of the account), nothing for another error */
function refusal(path, error) {
    return error === HubRefusedError_1.HUB_REFUSED ? (0, HubRefusedError_1.loadError)('Could not load the file', path, error) : undefined;
}
class spinalCore {
    /**
     * @static
     * @param {(URL | string | (URL | string)[])} options the address of the hub with the account, or the ones of the hubs
     * of a pair (Node): the account is read in the first one. With one address, SPINAL_HUBS gives the others
     * @param {string} [accessToken]
     * @param {IConnectOptions} [settings] tls : the client certificate (Node)
     * @return {*}  {FileSystem}
     * @memberof spinalCore
     */
    static connect(options, accessToken, settings) {
        const { first: parsedOpt, hubs } = hubsOf(options);
        if (parsedOpt.pathname.slice(-1)[0] !== '/') {
            parsedOpt.pathname += '/';
        }
        const opt = {
            protocol: parsedOpt.protocol,
            home_dir: parsedOpt.pathname,
            url: parsedOpt.hostname,
            port: parsedOpt.port,
            userid: parsedOpt.username,
            password: parsedOpt.password,
            accessToken,
            ...(settings && settings.tls ? { tls: settings.tls } : {}),
            ...(hubs.length > 0 ? { hubs } : {}),
        };
        return new FileSystem_1.FileSystem(opt);
    }
    /**
     * @static
     * @param {(URL | string)} options
     * @param {number} sessionId
     * @param {string} [accessToken]
     * @param {IConnectOptions} [settings] tls : the client certificate (Node)
     * @return {*}  {FileSystem}
     * @memberof spinalCore
     */
    static connectWithSessionId(options, sessionId, accessToken, settings) {
        const { first: parsedOpt, hubs } = hubsOf(options);
        if (parsedOpt.pathname.slice(-1)[0] !== '/') {
            parsedOpt.pathname += '/';
        }
        const opt = {
            protocol: parsedOpt.protocol,
            home_dir: parsedOpt.pathname,
            url: parsedOpt.hostname,
            port: parsedOpt.port,
            sessionId,
            accessToken,
            ...(settings && settings.tls ? { tls: settings.tls } : {}),
            ...(hubs.length > 0 ? { hubs } : {}),
        };
        return new FileSystem_1.FileSystem(opt);
    }
    /**
     * @static
     * @param {(URL | string)} options
     * @param {string} username
     * @param {string} password
     * @return {*}  {Promise<IAuthResponse>}
     * @memberof spinalCore
     */
    static async auth(options, username, password) {
        const res = await (0, sendXhr_1.sendXhr)(options, '/api/v1/auth', 'POST', { 'Content-Type': 'application/json' }, JSON.stringify({ userName: username, password: password }));
        return JSON.parse(res);
    }
    /**
     * @static
     * @param {(URL | string)} options
     * @param {string} bosRegisterKey
     * @param {string} organName
     * @param {string} organType
     * @return {*}  {Promise<IAuthResponse>}
     * @memberof spinalCore
     */
    static async authOrgan(options, bosRegisterKey, organName, organType) {
        const res = await (0, sendXhr_1.sendXhr)(options, '/api/v1/authOrgan', 'POST', { 'Content-Type': 'application/json' }, JSON.stringify({ bosRegisterKey, organName, organType }));
        return JSON.parse(res);
    }
    /**
     * @static
     * @param {(URL | string)} options
     * @param {string} token
     * @return {*}  {Promise<ICreateSessionResponse>}
     * @memberof spinalCore
     */
    static async createSession(options, token) {
        let accessToken = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
        const res = await (0, sendXhr_1.sendXhr)(options, '/api/v1/createSession', 'GET', {
            authorization: accessToken,
        });
        return JSON.parse(res);
    }
    /**
     * stores a model in the file system
     * @static
     * @param {FileSystem} fs
     * @param {Model} model
     * @param {string} path
     * @param {IFileInfoOption} [fileOption]
     * @return {*}  {Promise<void>}
     * @memberof spinalCore
     */
    /**
     * whether the directory item x is the file named name: an item without name (a File whose attributes the hub
     * lost, see the bug hunt 2026-12-19 round 12) is skipped, it made every store and load of its directory throw
     */
    static _named(x, name) {
        return x != null && x.name !== undefined && x.name !== null && typeof x.name.get === 'function' && x.name.get() === name;
    }
    static async store(fs, model, path, optionOrCb, callback_error, fileOption = {
        model_type: 'Model',
    }) {
        // Parse path
        const lst = path.split('/');
        const file_name = lst.pop();
        if (lst[0] === '')
            lst.splice(0, 1);
        path = lst.join('/'); // Absolute paths are not allowed
        const home_dir = FileSystem_1.FileSystem.get_inst()._home_dir;
        try {
            const dir = await fs.load_or_make_dir(home_dir + path);
            const file = dir.detect((x) => spinalCore._named(x, file_name));
            if (file != null)
                dir.remove(file);
            if (typeof optionOrCb === 'function') {
                dir.add_file(file_name, model, fileOption);
                optionOrCb();
            }
            else {
                dir.add_file(file_name, model, optionOrCb ? optionOrCb : fileOption);
            }
            return;
        }
        catch (error) {
            if (typeof optionOrCb === 'undefined')
                throw error;
            if (typeof callback_error === 'undefined') {
                spinalCore.defaultCallbackError();
            }
            else
                callback_error(error instanceof HubRefusedError_1.HubRefusedError ? error : undefined);
        }
    }
    static register_models(modelList, name) {
        if (name)
            return ModelProcessManager_1.ModelProcessManager.register_models(modelList, name);
        return ModelProcessManager_1.ModelProcessManager.register_models(modelList);
    }
    /**
     * @static
     * @template T
     * @param {FileSystem} fs
     * @param {string} path
     * @return {*}  {Promise<T>}
     * @memberof spinalCore
     */
    static async loadPromise(fs, path) {
        // Parse path
        const lst = path.split('/');
        const file_name = lst.pop();
        if (lst[0] === '')
            lst.splice(0, 1);
        path = lst.join('/'); // Absolute paths are not allowed
        const home_dir = FileSystem_1.FileSystem.get_inst()._home_dir;
        const current_dir = await fs.load_or_make_dir(`${home_dir}${path}`);
        const file = current_dir.detect((x) => spinalCore._named(x, file_name));
        if (file)
            return file.load();
        throw new Error('File not Found');
    }
    static load(fs, path, callback_success, callback_error) {
        if (typeof callback_success === 'undefined')
            return spinalCore.loadPromise(fs, path);
        if (typeof callback_error === 'undefined')
            callback_error = spinalCore.defaultCallbackError;
        // Parse path
        const lst = path.split('/');
        const file_name = lst.pop();
        if (lst[0] === '')
            lst.splice(0, 1);
        path = lst.join('/'); // Absolute paths are not allowed
        const home_dir = FileSystem_1.FileSystem.get_inst()._home_dir;
        fs.load_or_make_dir(`${home_dir}${path}`, (current_dir, err) => {
            if (err) {
                return callback_error(refusal(path, err));
            }
            else {
                const file = current_dir.detect((x) => spinalCore._named(x, file_name));
                if (file != null) {
                    return file.load((data, err) => {
                        if (err) {
                            return callback_error(refusal(path, err));
                        }
                        else {
                            return callback_success(data);
                        }
                    });
                }
                else {
                    return callback_error();
                }
            }
        });
    }
    /**
     * loads all the models of a specific type
     * @static
     * @template T
     * @param {FileSystem} fs
     * @param {string} type
     * @param {SpinalLoadCallBack<T>} callback_success
     * @param {SpinalCallBackError} [callback_error]
     * @return {*}  {void}
     * @memberof spinalCore
     */
    static load_type(fs, type, callback_success, callback_error) {
        if (typeof callback_error === 'undefined') {
            callback_error = spinalCore.defaultCallbackError;
        }
        return fs.load_type(type, (data, error) => {
            if (!data || error)
                callback_error();
            else
                callback_success(data, error);
        });
    }
    static load_right(fs, ptr, callback_success, callback_error) {
        if (typeof callback_success === 'function') {
            if (typeof callback_error === 'undefined') {
                callback_error = spinalCore.defaultCallbackError;
            }
            fs.load_right(ptr, (data, err) => {
                if (err)
                    return callback_error();
                else
                    return callback_success(data, err);
            });
        }
        else {
            return fs.load_right(ptr);
        }
    }
    static load_directory(fs, path, callback) {
        if (typeof callback === 'function')
            return fs.load(path, callback);
        return fs.load(path);
    }
    static load_ptr(fs, ptr, callback) {
        if (typeof callback === 'function')
            return fs.load_ptr(ptr, callback);
        return fs.load_ptr(ptr);
    }
    /**
     * @static
     * @param {FileSystem} fs
     * @param {number} ptr
     * @param {string} file_name
     * @param {number} right_flag
     * @param {string} targetName
     * @return {*}  {void}
     * @memberof spinalCore
     */
    static share_model(fs, ptr, file_name, right_flag, targetName) {
        return fs.share_model(ptr, file_name, right_flag, targetName);
    }
    /**
     * "public static" method: extend one object as a class, using the same 'class' concept as coffeescript
     * @deprecated
     * @static
     * @param {*} child
     * @param {*} parent
     * @return {*}  {*}
     * @memberof spinalCore
     */
    static extend(child, parent) {
        return FileSystem_1.FileSystem.extend(child, parent);
    }
    /**
     * default callback function
     * @static
     * @return {*}  {void}
     * @memberof spinalCore
     */
    static defaultCallbackError() {
        return console.log('Model could not be loaded. You can pass a callback to handle this error.');
    }
}
exports.spinalCore = spinalCore;
spinalCore._def = ModelProcessManager_1.ModelProcessManager._def;
spinalCore.version = ModelProcessManager_1.ModelProcessManager.spinal.version;
spinalCore.right_flag = { AD: 1, WR: 2, RD: 4 };
//# sourceMappingURL=Spinalcore.js.map