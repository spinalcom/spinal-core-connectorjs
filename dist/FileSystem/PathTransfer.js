"use strict";
/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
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
exports.PathTransferError = void 0;
exports.uploadPath = uploadPath;
exports.downloadPath = downloadPath;
exports.downloadPathBlob = downloadPathBlob;
exports.savePathAs = savePathAs;
exports.pathFileUrl = pathFileUrl;
exports.pathFileRequest = pathFileRequest;
exports._fileSize = sizeOf;
const FileSystem_1 = require("./FileSystem");
const getUrlPath_1 = require("../Utils/getUrlPath");
const waitTimeout_1 = require("../Utils/waitTimeout");
/** a download or an upload that stopped for good */
class PathTransferError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
        // ES3 / ES5 target : instanceof works only with the prototype set back
        Object.setPrototypeOf(this, PathTransferError.prototype);
        this.name = 'PathTransferError';
    }
}
exports.PathTransferError = PathTransferError;
function statusOf(error) {
    var _a, _b;
    return (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.status;
}
/** what to do after a failed request */
function kindOf(error) {
    const status = statusOf(error);
    if (status === undefined)
        return 'retry';
    if (status === 401 || status === 403)
        return 'rejected';
    if (status === 404)
        return 'missing';
    // a request the hub (400) or a proxy (413, 414) will never take
    if (status === 400 || status === 413 || status === 414)
        return 'refused';
    return 'retry';
}
function describe(error) {
    const status = statusOf(error);
    if (status)
        return `HTTP ${status}`;
    return (error === null || error === void 0 ? void 0 : error.code) || (error === null || error === void 0 ? void 0 : error.message) || String(error);
}
function backoff(failures) {
    const delay = Math.min(30000, 500 * Math.pow(2, Math.max(0, failures - 1)));
    return delay * (0.8 + Math.random() * 0.4);
}
function serverIdOf(path) {
    const id = typeof path === 'number' ? path : path._server_id;
    if (typeof id !== 'number' || id & 3) {
        throw new PathTransferError('the Path is not on the hub yet (no server id)');
    }
    return id;
}
/** AbortController for Node 14 (no global one) : what axios and the transfers here use of it */
class FallbackAbort {
    constructor() {
        this.listeners = [];
        this.signal = {
            aborted: false,
            addEventListener: (_type, listener) => {
                this.listeners.push(listener);
            },
            removeEventListener: (_type, listener) => {
                const i = this.listeners.indexOf(listener);
                if (i >= 0)
                    this.listeners.splice(i, 1);
            },
        };
    }
    abort() {
        if (this.signal.aborted)
            return;
        this.signal.aborted = true;
        this.listeners.slice().forEach((listener) => listener());
    }
}
function newAbort() {
    return typeof AbortController !== 'undefined' ? new AbortController() : new FallbackAbort();
}
/** an AbortController aborted when nothing moved for FileSystem.transfer_stall_timeout ms, or by the caller */
class Watchdog {
    constructor(signal) {
        this.signal = signal;
        this.controller = newAbort();
        this.stalled = false;
        this.timer = null;
        this.onAbort = () => this.controller.abort();
        if (signal) {
            if (signal.aborted)
                this.controller.abort();
            else
                signal.addEventListener('abort', this.onAbort);
        }
        this.kick();
    }
    kick() {
        this.arm(FileSystem_1.FileSystem.transfer_stall_timeout);
    }
    /**
     * the whole body is handed to the network : the answer comes once the buffers on the way drained, which takes
     * long on a slow link with nothing to watch meanwhile. Waits ms for it (0 : forever)
     */
    waitAnswer(ms) {
        this.arm(ms);
    }
    arm(ms) {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        if (ms <= 0)
            return;
        this.timer = setTimeout(() => {
            this.stalled = true;
            this.controller.abort();
        }, ms);
    }
    done() {
        if (this.timer)
            clearTimeout(this.timer);
        if (this.signal)
            this.signal.removeEventListener('abort', this.onAbort);
    }
}
function sizeOf(file) {
    if (file == null)
        return 0;
    if (typeof file.size === 'number')
        return file.size; // Blob, File
    if (typeof file.byteLength === 'number')
        return file.byteLength; // Buffer, ArrayBuffer, typed arrays
    if (typeof file.length === 'number')
        return file.length;
    return 0;
}
const UPLOAD_CHUNK = 65536;
/**
 * A PUT in Node, written to the socket slice by slice as it takes them : onSent gets the bytes the socket took. axios
 * counts the bytes it buffered, the whole file at once : its progress jumped to the end at the start, and the stall
 * timeout stopped slow uploads that were going well.
 */
function nodePut(fs, url, headers, file, signal, onSent) {
    const secure = /^https:/.test(url);
    const lib = secure ? require('https') : require('http');
    const all = { ...headers, 'Content-Length': String(file.length) };
    if (fs._accessToken)
        all.authorization = fs._accessToken;
    return new Promise((resolve, reject) => {
        let settled = false;
        const fail = (error) => {
            if (settled)
                return;
            settled = true;
            reject(error);
        };
        const req = lib.request(url, { method: 'PUT', headers: all, agent: secure ? fs._https_agent() : FileSystem_1.FileSystem._httpAgent }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => {
                chunks.push(chunk);
            });
            res.on('error', fail);
            res.on('end', () => {
                const status = res.statusCode;
                if (status >= 200 && status < 300) {
                    if (!settled) {
                        settled = true;
                        resolve({ status, headers: res.headers });
                    }
                    return;
                }
                fail(Object.assign(new Error(`HTTP ${status}`), {
                    response: { status, headers: res.headers, data: Buffer.concat(chunks).toString() },
                }));
            });
        });
        const onAbort = () => {
            req.destroy(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }));
        };
        if (signal.aborted)
            return onAbort();
        signal.addEventListener('abort', onAbort);
        req.on('error', fail);
        req.on('close', () => {
            signal.removeEventListener('abort', onAbort);
            fail(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
        });
        let at = 0;
        const pump = () => {
            while (at < file.length) {
                const end = Math.min(file.length, at + UPLOAD_CHUNK);
                const flowing = req.write(file.subarray(at, end));
                at = end;
                if (!flowing) {
                    req.once('drain', () => {
                        onSent(at);
                        pump();
                    });
                    return;
                }
            }
            onSent(at);
            req.end();
        };
        pump();
    });
}
/** the session of the FileSystem, once it has one : a closed FileSystem never gets one */
async function openSession(fs) {
    await fs._hub.whenSessionOpen();
    return fs._session_num;
}
const uploading = new WeakMap();
/**
 * Sends the file of a Path to the hub, once the hub gave the Path its id : the hub writes it next to its database
 * and sets path.remaining to 0. While the request goes, path.remaining counts down the bytes not sent yet (every
 * FileSystem.upload_progress_interval ms), the other programs that loaded the Path see it move.
 *
 * Interrupted (network, hub restarting, session lost), the file is sent again from the start, with a new session if
 * the hub lost the one of the upload. The hub keeps the file it had until an upload is complete. Given up after
 * FileSystem.transfer_retries failures in a row, or at once when the hub refuses it for good : path.upload_error says
 * why, path.upload() tries again.
 */
function uploadPath(path, fs = FileSystem_1.FileSystem.get_inst()) {
    const running = uploading.get(path);
    if (running)
        return running;
    // counted while it goes : the browser tab asks before closing (FileSystem.hasPendingChanges)
    FileSystem_1.FileSystem._uploads_in_flight++;
    const upload = runUpload(path, fs).then(() => {
        uploading.delete(path);
        FileSystem_1.FileSystem._uploads_in_flight--;
    }, (error) => {
        uploading.delete(path);
        FileSystem_1.FileSystem._uploads_in_flight--;
        throw error;
    });
    uploading.set(path, upload);
    return upload;
}
/**
 * remaining 0, on the hub too : written even when this side has 0 already (the 0 of the hub, pushed here, may lie
 * under a progress value written from here that reached the hub after it)
 */
function setUploaded(path) {
    if (!path.remaining)
        return;
    if (!path.remaining.set(0))
        path.remaining._signal_change();
}
/** the size of the file the hub has for the Path (a GET of its first byte), undefined : none, or no answer */
async function hubFileSize(fs, id) {
    const watchdog = new Watchdog();
    try {
        const session = await openSession(fs);
        if (fs._hub.isClosed())
            return undefined;
        const { query, headers } = fs._session_transport(session, `u=${id}`, 'file');
        headers.Range = 'bytes=0-0';
        const open = FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
        const response = await open(fs, (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal);
        const range = /\/(\d+)$/.exec(response.header('content-range') || '');
        const length = response.header('content-length');
        response.cancel();
        if ((response.status === 206 || response.status === 416) && range)
            return Number(range[1]);
        // a hub without ranges : the whole file comes, its length says its size
        if (response.status === 200 && length !== undefined)
            return Number(length);
        return undefined;
    }
    catch (error) {
        return undefined;
    }
    finally {
        watchdog.done();
    }
}
async function runUpload(path, fs) {
    var _a;
    const file = path.file;
    if (file == null)
        return;
    const id = serverIdOf(path);
    const total = sizeOf(file);
    const contentType = path.mimeType || 'application/octet-stream';
    path.upload_error = undefined;
    let failures = 0;
    while (true) {
        // (its connection closed: another one to this hub sends the file)
        if (fs._hub.isClosed())
            fs = FileSystem_1.FileSystem._open_inst(fs) || fs;
        if (fs._hub.isClosed())
            return;
        const session = await openSession(fs);
        if (fs._hub.isClosed())
            continue;
        const { query, headers } = fs._session_transport(session, `p=${id}`, 'put');
        const watchdog = new Watchdog();
        let lastProgress = 0;
        let sentWhole = false;
        try {
            const url = (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query);
            const onSent = (sent) => {
                // the hub answers after the whole body, however long it takes : the watchdog stops a stalled upload
                if (sent >= total) {
                    sentWhole = true;
                    watchdog.waitAnswer(FileSystem_1.FileSystem.send_timeout);
                }
                else
                    watchdog.kick();
                const now = Date.now();
                if (FileSystem_1.FileSystem.upload_progress_interval <= 0 || now - lastProgress < FileSystem_1.FileSystem.upload_progress_interval) {
                    return;
                }
                lastProgress = now;
                const left = Math.max(0, total - sent);
                // 0 is set once the hub has the whole file
                if (left > 0 && path.remaining)
                    path.remaining.set(left);
            };
            const putHeaders = { ...headers, 'X-Content-Type': contentType };
            const response = FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' && file instanceof Uint8Array
                ? await nodePut(fs, url, putHeaders, file, watchdog.controller.signal, onSent)
                : await fs._axiosInst.put(url, file, {
                    headers: putHeaders,
                    signal: watchdog.controller.signal,
                    timeout: 0,
                    // in a browser, the progress of the request on the network
                    onUploadProgress: (event) => onSent(event.loaded),
                });
            watchdog.done();
            fs._hub.noteHubVersion((_a = response.headers) === null || _a === void 0 ? void 0 : _a.powerby);
            if (path.file === file)
                delete path.file;
            setUploaded(path);
            return;
        }
        catch (error) {
            watchdog.done();
            if (fs._hub.isClosed())
                continue;
            const kind = kindOf(error);
            const why = watchdog.stalled ? 'stalled' : describe(error);
            if (kind === 'missing' || kind === 'refused') {
                return giveUp(path, `the hub refused the file of Path ${id} (${why})`, statusOf(error));
            }
            // the hub restarted : the session of the upload is gone, the connection opens a new one
            if (kind === 'rejected')
                fs._hub.rejectedByHub(session, error);
            // the whole file went and its answer did not come : the hub may have it all (it set remaining to 0 then).
            // Before, remaining went back to the size on the hub, and stayed there if the next attempts gave up (bug hunt
            // 2026-12-19, round 9). A file of this size there is this one (the hub keeps no part of a file)
            // Only when the hub's own answer is missing (no answer, a proxy's 502 / 504): a hub that answered an error (a
            // write that failed: 500) kept its file, which may be an older one of the same size (round 14)
            const status = statusOf(error);
            const noHubAnswer = status === undefined || status === 502 || status === 504;
            if (sentWhole && noHubAnswer && total > 0 && (await hubFileSize(fs, id)) === total) {
                if (path.file === file)
                    delete path.file;
                setUploaded(path);
                return;
            }
            if (++failures > FileSystem_1.FileSystem.transfer_retries) {
                return giveUp(path, `could not send the file of Path ${id} after ${failures} attempts (${why})`, statusOf(error));
            }
            console.warn(`[hub] sending the file of Path ${id} failed (${why}), sending it again`);
            if (path.remaining)
                path.remaining.set(total);
            if (kind !== 'rejected')
                await (0, waitTimeout_1.waitTimeout)(backoff(failures));
        }
    }
}
function giveUp(path, message, status) {
    path.upload_error = message;
    console.error(`[hub] ${message}`);
    throw new PathTransferError(message, status);
}
async function openNode(fs, url, headers, signal) {
    const response = await fs._axiosInst.get(url, {
        headers,
        signal,
        responseType: 'stream',
        timeout: 0,
        // a 416 is read, not thrown
        validateStatus: (status) => (status >= 200 && status < 300) || status === 416,
    });
    const stream = response.data;
    return {
        status: response.status,
        header: (name) => {
            const value = response.headers[name];
            return value == null ? undefined : String(value);
        },
        read: (onChunk) => new Promise((resolve, reject) => {
            let finished = false;
            stream.on('data', (chunk) => onChunk(chunk));
            stream.on('end', () => {
                finished = true;
                resolve();
            });
            stream.on('error', reject);
            // the hub or the network closed the connection before the end
            stream.on('aborted', () => reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' })));
            stream.on('close', () => {
                if (!finished)
                    reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
            });
        }),
        cancel: () => stream.destroy(),
    };
}
async function openBrowser(fs, url, headers, signal) {
    var _a, _b;
    const all = { ...headers };
    if (fs._accessToken)
        all.authorization = fs._accessToken;
    const redirect = ((_a = fs._hub_list) === null || _a === void 0 ? void 0 : _a.plain) === false ? 'error' : 'follow';
    const response = await fetch(url, { headers: all, signal, cache: 'no-store', redirect });
    if (!response.ok && response.status !== 416) {
        try {
            await ((_b = response.body) === null || _b === void 0 ? void 0 : _b.cancel());
        }
        catch (e) {
            // nothing to free
        }
        throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    }
    return {
        status: response.status,
        header: (name) => { var _a; return (_a = response.headers.get(name)) !== null && _a !== void 0 ? _a : undefined; },
        read: async (onChunk) => {
            if (!response.body) {
                onChunk(new Uint8Array(await response.arrayBuffer()));
                return;
            }
            const reader = response.body.getReader();
            while (true) {
                const { done, value } = await reader.read();
                if (done)
                    return;
                if (value)
                    onChunk(value);
            }
        },
        cancel: () => {
            var _a;
            (_a = response.body) === null || _a === void 0 ? void 0 : _a.cancel().catch(() => undefined);
        },
    };
}
function join(chunks, length) {
    if (typeof Buffer !== 'undefined' && FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node') {
        return Buffer.concat(chunks, length);
    }
    const out = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
    }
    return out;
}
async function fetchPath(path, options, fs) {
    var _a, _b, _c;
    const id = serverIdOf(path);
    const retries = (_a = options.retries) !== null && _a !== void 0 ? _a : FileSystem_1.FileSystem.transfer_retries;
    const open = FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
    let chunks = [];
    let received = 0;
    let total;
    let etag;
    let contentType;
    let failures = 0;
    const restart = () => {
        chunks = [];
        received = 0;
    };
    while (true) {
        if ((_b = options.signal) === null || _b === void 0 ? void 0 : _b.aborted)
            throw new PathTransferError('download stopped');
        const session = await openSession(fs);
        if (fs._hub.isClosed())
            throw new PathTransferError('the connection to the hub is closed');
        const { query, headers } = fs._session_transport(session, `u=${id}`, 'file');
        // what is missing, from the same version of the file : a changed file comes whole (200)
        const resume = received > 0 && etag !== undefined;
        if (resume) {
            headers.Range = `bytes=${received}-`;
            headers['If-Range'] = etag;
        }
        else {
            restart();
        }
        const watchdog = new Watchdog(options.signal);
        try {
            const response = await open(fs, (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal);
            watchdog.kick();
            if (response.status === 416) {
                // asked from the end of the file : it is complete only if it still has this size
                response.cancel();
                const size = /\/(\d+)$/.exec(response.header('content-range') || '');
                watchdog.done();
                if (size && Number(size[1]) === received)
                    break;
                restart();
                etag = undefined;
                continue;
            }
            if (response.status === 206) {
                const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.header('content-range') || '');
                if (!range || Number(range[1]) !== received) {
                    // not the part asked for : the whole file again
                    response.cancel();
                    watchdog.done();
                    restart();
                    etag = undefined;
                    continue;
                }
                total = Number(range[3]);
            }
            else {
                restart();
                const length = response.header('content-length');
                total = length !== undefined && /^\d+$/.test(length) ? Number(length) : undefined;
                etag = response.header('etag') || undefined;
                contentType = response.header('content-type') || contentType;
            }
            fs._hub.noteHubVersion(response.header('powerby'));
            await response.read((chunk) => {
                watchdog.kick();
                chunks.push(chunk);
                received += chunk.length;
                // data came : the next interruption starts a new count
                failures = 0;
                if (options.onProgress)
                    options.onProgress(received, total);
            });
            watchdog.done();
            if (total === undefined || received === total)
                break;
            if (received > total) {
                restart();
                etag = undefined;
            }
            throw Object.assign(new Error(`incomplete (${received} of ${total} bytes)`), { code: 'INCOMPLETE' });
        }
        catch (error) {
            watchdog.done();
            if ((_c = options.signal) === null || _c === void 0 ? void 0 : _c.aborted)
                throw new PathTransferError('download stopped');
            if (fs._hub.isClosed())
                throw new PathTransferError('the connection to the hub is closed');
            const kind = kindOf(error);
            const why = watchdog.stalled ? 'stalled' : describe(error);
            if (kind === 'missing') {
                const remaining = typeof path !== 'number' && path.remaining ? path.remaining.get() : 0;
                throw new PathTransferError(remaining > 0
                    ? `the hub has no file for Path ${id} yet: its upload is not finished (${remaining} bytes left)`
                    : `the hub has no file for Path ${id}`, 404);
            }
            if (kind === 'refused')
                throw new PathTransferError(`the hub refused the download of Path ${id} (${why})`, statusOf(error));
            if (kind === 'rejected')
                fs._hub.rejectedByHub(session, error);
            if (++failures > retries) {
                throw new PathTransferError(`could not download Path ${id} after ${failures} attempts (${why})`, statusOf(error));
            }
            if (kind !== 'rejected')
                await (0, waitTimeout_1.waitTimeout)(backoff(failures));
        }
    }
    return { data: join(chunks, received), contentType };
}
/**
 * The file of a Path, from the hub : a Buffer in Node, a Uint8Array in a browser. An interrupted download resumes
 * where it stopped when the hub (4.3.0 and later) can send the rest of the same file, else starts again ; a session
 * the hub lost is opened again. Rejects with a PathTransferError when the hub has no file for the Path (its upload is
 * not finished), or after options.retries failures in a row.
 */
async function downloadPath(path, options = {}, fs = FileSystem_1.FileSystem.get_inst()) {
    return (await fetchPath(path, options, fs)).data;
}
/** the file of a Path as a Blob (browser), typed as the hub serves it */
async function downloadPathBlob(path, options = {}, fs = FileSystem_1.FileSystem.get_inst()) {
    const { data, contentType } = await fetchPath(path, options, fs);
    // the hub's bytes are never a SharedArrayBuffer
    return new Blob([data], contentType ? { type: contentType } : undefined);
}
/**
 * Saves the file of a Path in the downloads of the browser, under filename (the name of the File model holding the
 * Path, typically). Downloaded first (with the session header, resumed when interrupted), then handed to the
 * browser ; with options.direct, the browser downloads it itself, straight to the disk, for files too big to hold
 * in memory : the session then goes in the URL of the link.
 */
async function savePathAs(path, filename, options = {}, fs = FileSystem_1.FileSystem.get_inst()) {
    if (typeof document === 'undefined')
        throw new PathTransferError('savePathAs needs a browser page');
    const id = serverIdOf(path);
    const name = filename || `file-${id}`;
    if (options.direct) {
        const session = await openSession(fs);
        // a link carries no header : the session in the URL, for the hubs that read it there (see _session_transport)
        const withSession = fs._hub_reads_session_header() ? `&s=${encodeURIComponent(String(session))}` : '';
        click((0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, `?u=${id}${withSession}`), name);
        return;
    }
    const blob = await downloadPathBlob(path, options, fs);
    const url = URL.createObjectURL(blob);
    try {
        click(url, name);
    }
    finally {
        // the browser took the file once the click is handled
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
}
/**
 * The session to give with the file of a Path, null : none (not open yet, or a hub before 4.3.0, which takes any GET
 * with s= for a long poll and needs no session for a file)
 */
function fileSession(fs) {
    if (!fs._hub_reads_session_header())
        return null;
    const s = fs._session_num;
    if (typeof s === 'number' ? !(s > 0) : !s)
        return null;
    return String(s);
}
/**
 * The URL of the file of a Path, for what cannot send a header : an img src, an iframe, a link, a library reading an
 * image by its URL. Holds the session (s=) once it is open, for the hubs that read it there (4.3.0 and later) ;
 * computed when called : call it again after a reconnection (the session changes). Code that fetches the file itself
 * should rather use pathFileRequest (the session in a header stays out of the logs of the proxies) or downloadPath.
 */
function pathFileUrl(path, fs = FileSystem_1.FileSystem.get_inst()) {
    const s = fileSession(fs);
    return (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, `?u=${serverIdOf(path)}${s ? `&s=${encodeURIComponent(s)}` : ''}`);
}
/**
 * The URL and headers to fetch the file of a Path with (axios, fetch, http.get) : the session in the X-Spinal-Session
 * header once it is open, for the hubs that read it (4.3.0 and later). downloadPath also resumes and retries.
 */
function pathFileRequest(path, fs = FileSystem_1.FileSystem.get_inst()) {
    const s = fileSession(fs);
    return {
        url: (0, getUrlPath_1.getUrlPath)(fs._protocol, fs._url, fs._port, `?u=${serverIdOf(path)}`),
        headers: s ? { 'X-Spinal-Session': s } : {},
    };
}
function click(href, filename) {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}
//# sourceMappingURL=PathTransfer.js.map