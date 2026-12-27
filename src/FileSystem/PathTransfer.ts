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

// the .d.ts uses Node types (Buffer): keep the node types reference TypeScript 6 no longer adds by itself
/// <reference types="node" preserve="true" />
import type { Path } from './Models/Path';
import { FileSystem } from './FileSystem';
import { getUrlPath } from '../Utils/getUrlPath';
import { waitTimeout } from '../Utils/waitTimeout';

/**
 * Sending the file of a Path to the hub (PUT /sceen/_?p=) and reading it back (GET /sceen/_?u=), through network
 * interruptions and restarts of the hub.
 */

export interface PathDownloadOptions {
  /** bytes received so far, and the size of the file once the hub gave it */
  onProgress?: (loaded: number, total: number | undefined) => void;
  /** stops the download, which then rejects */
  signal?: AbortSignal;
  /** failed attempts in a row before giving up, FileSystem.transfer_retries by default */
  retries?: number;
}

export interface PathSaveOptions extends PathDownloadOptions {
  /**
   * the browser downloads the file itself, straight to the disk, without holding it in memory : for big files. A link
   * carries no header, the session goes in its URL (s= parameter, hubs from 4.3.0 : the older ones need none)
   */
  direct?: boolean;
}

/** a download or an upload that stopped for good */
export class PathTransferError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    // ES3 / ES5 target : instanceof works only with the prototype set back
    (Object as any).setPrototypeOf(this, PathTransferError.prototype);
    this.name = 'PathTransferError';
  }
}

type Fail = 'rejected' | 'missing' | 'refused' | 'retry';

function statusOf(error: any): number | undefined {
  return error?.response?.status ?? error?.status;
}

/** what to do after a failed request */
function kindOf(error: any): Fail {
  const status = statusOf(error);
  if (status === undefined) return 'retry';
  if (status === 401 || status === 403) return 'rejected';
  if (status === 404) return 'missing';
  // a request the hub (400) or a proxy (413, 414) will never take
  if (status === 400 || status === 413 || status === 414) return 'refused';
  return 'retry';
}

function describe(error: any): string {
  const status = statusOf(error);
  if (status) return `HTTP ${status}`;
  return error?.code || error?.message || String(error);
}

function backoff(failures: number): number {
  const delay = Math.min(30000, 500 * Math.pow(2, Math.max(0, failures - 1)));
  return delay * (0.8 + Math.random() * 0.4);
}

function serverIdOf(path: Path | number): number {
  const id = typeof path === 'number' ? path : path._server_id;
  if (typeof id !== 'number' || id & 3) {
    throw new PathTransferError('the Path is not on the hub yet (no server id)');
  }
  return id;
}

/** AbortController for Node 14 (no global one) : what axios and the transfers here use of it */
class FallbackAbort {
  private readonly listeners: (() => void)[] = [];
  readonly signal: any = {
    aborted: false,
    addEventListener: (_type: string, listener: () => void): void => {
      this.listeners.push(listener);
    },
    removeEventListener: (_type: string, listener: () => void): void => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    },
  };

  abort(): void {
    if (this.signal.aborted) return;
    this.signal.aborted = true;
    this.listeners.slice().forEach((listener) => listener());
  }
}

function newAbort(): { signal: AbortSignal; abort(): void } {
  return typeof AbortController !== 'undefined' ? new AbortController() : new FallbackAbort();
}

/** an AbortController aborted when nothing moved for FileSystem.transfer_stall_timeout ms, or by the caller */
class Watchdog {
  readonly controller = newAbort();
  stalled = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly onAbort = (): void => this.controller.abort();

  constructor(private readonly signal?: AbortSignal) {
    if (signal) {
      if (signal.aborted) this.controller.abort();
      else signal.addEventListener('abort', this.onAbort);
    }
    this.kick();
  }

  kick(): void {
    this.arm(FileSystem.transfer_stall_timeout);
  }

  /**
   * the whole body is handed to the network : the answer comes once the buffers on the way drained, which takes
   * long on a slow link with nothing to watch meanwhile. Waits ms for it (0 : forever)
   */
  waitAnswer(ms: number): void {
    this.arm(ms);
  }

  private arm(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (ms <= 0) return;
    this.timer = setTimeout((): void => {
      this.stalled = true;
      this.controller.abort();
    }, ms);
  }

  done(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.signal) this.signal.removeEventListener('abort', this.onAbort);
  }
}

function sizeOf(file: any): number {
  if (file == null) return 0;
  if (typeof file.size === 'number') return file.size; // Blob, File
  if (typeof file.byteLength === 'number') return file.byteLength; // Buffer, ArrayBuffer, typed arrays
  if (typeof file.length === 'number') return file.length;
  return 0;
}

const UPLOAD_CHUNK = 65536;

/**
 * A PUT in Node, written to the socket slice by slice as it takes them : onSent gets the bytes the socket took. axios
 * counts the bytes it buffered, the whole file at once : its progress jumped to the end at the start, and the stall
 * timeout stopped slow uploads that were going well.
 */
function nodePut(
  fs: FileSystem,
  url: string,
  headers: { [name: string]: string },
  file: Uint8Array,
  signal: AbortSignal,
  onSent: (sent: number) => void
): Promise<{ status: number; headers: any }> {
  const secure = /^https:/.test(url);
  const lib = secure ? require('https') : require('http');
  const all: { [name: string]: string } = { ...headers, 'Content-Length': String(file.length) };
  if (fs._accessToken) all.authorization = fs._accessToken;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: any): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const req = lib.request(
      url,
      { method: 'PUT', headers: all, agent: secure ? fs._https_agent() : FileSystem._httpAgent },
      (res: any): void => {
        const chunks: Uint8Array[] = [];
        res.on('data', (chunk: Uint8Array): void => {
          chunks.push(chunk);
        });
        res.on('error', fail);
        res.on('end', (): void => {
          const status: number = res.statusCode;
          if (status >= 200 && status < 300) {
            if (!settled) {
              settled = true;
              resolve({ status, headers: res.headers });
            }
            return;
          }
          fail(
            Object.assign(new Error(`HTTP ${status}`), {
              response: { status, headers: res.headers, data: Buffer.concat(chunks).toString() },
            })
          );
        });
      }
    );
    const onAbort = (): void => {
      req.destroy(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }));
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort);
    req.on('error', fail);
    req.on('close', (): void => {
      signal.removeEventListener('abort', onAbort);
      fail(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
    });
    let at = 0;
    const pump = (): void => {
      while (at < file.length) {
        const end = Math.min(file.length, at + UPLOAD_CHUNK);
        const flowing = req.write(file.subarray(at, end));
        at = end;
        if (!flowing) {
          req.once('drain', (): void => {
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
async function openSession(fs: FileSystem): Promise<number | string> {
  await fs._hub.whenSessionOpen();
  return fs._session_num;
}

const uploading = new WeakMap<Path, Promise<void>>();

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
export function uploadPath(path: Path, fs: FileSystem = FileSystem.get_inst()): Promise<void> {
  const running = uploading.get(path);
  if (running) return running;
  // counted while it goes : the browser tab asks before closing (FileSystem.hasPendingChanges)
  FileSystem._uploads_in_flight++;
  const upload = runUpload(path, fs).then(
    (): void => {
      uploading.delete(path);
      FileSystem._uploads_in_flight--;
    },
    (error: any): void => {
      uploading.delete(path);
      FileSystem._uploads_in_flight--;
      throw error;
    }
  );
  uploading.set(path, upload);
  return upload;
}

/**
 * remaining 0, on the hub too : written even when this side has 0 already (the 0 of the hub, pushed here, may lie
 * under a progress value written from here that reached the hub after it)
 */
function setUploaded(path: Path): void {
  if (!path.remaining) return;
  if (!path.remaining.set(0)) (path.remaining as any)._signal_change();
}

/** the size of the file the hub has for the Path (a GET of its first byte), undefined : none, or no answer */
async function hubFileSize(fs: FileSystem, id: number): Promise<number | undefined> {
  const watchdog = new Watchdog();
  try {
    const session = await openSession(fs);
    if (fs._hub.isClosed()) return undefined;
    const { query, headers } = fs._session_transport(session, `u=${id}`, 'file');
    headers.Range = 'bytes=0-0';
    const open = FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
    const response = await open(fs, getUrlPath(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal);
    const range = /\/(\d+)$/.exec(response.header('content-range') || '');
    const length = response.header('content-length');
    response.cancel();
    if ((response.status === 206 || response.status === 416) && range) return Number(range[1]);
    // a hub without ranges : the whole file comes, its length says its size
    if (response.status === 200 && length !== undefined) return Number(length);
    return undefined;
  } catch (error) {
    return undefined;
  } finally {
    watchdog.done();
  }
}

async function runUpload(path: Path, fs: FileSystem): Promise<void> {
  const file = path.file;
  if (file == null) return;
  const id = serverIdOf(path);
  const total = sizeOf(file);
  const contentType = path.mimeType || 'application/octet-stream';
  path.upload_error = undefined;
  let failures = 0;
  while (true) {
    // (its connection closed: another one to this hub sends the file)
    if (fs._hub.isClosed()) fs = FileSystem._open_inst(fs) || fs;
    if (fs._hub.isClosed()) return;
    const session = await openSession(fs);
    if (fs._hub.isClosed()) continue;
    const { query, headers } = fs._session_transport(session, `p=${id}`, 'put');
    const watchdog = new Watchdog();
    let lastProgress = 0;
    let sentWhole = false;
    try {
      const url = getUrlPath(fs._protocol, fs._url, fs._port, query);
      const onSent = (sent: number): void => {
        // the hub answers after the whole body, however long it takes : the watchdog stops a stalled upload
        if (sent >= total) {
          sentWhole = true;
          watchdog.waitAnswer(FileSystem.send_timeout);
        } else watchdog.kick();
        const now = Date.now();
        if (FileSystem.upload_progress_interval <= 0 || now - lastProgress < FileSystem.upload_progress_interval) {
          return;
        }
        lastProgress = now;
        const left = Math.max(0, total - sent);
        // 0 is set once the hub has the whole file
        if (left > 0 && path.remaining) path.remaining.set(left);
      };
      const putHeaders = { ...headers, 'X-Content-Type': contentType };
      const response =
        FileSystem.CONNECTOR_TYPE === 'Node' && file instanceof Uint8Array
          ? await nodePut(fs, url, putHeaders, file, watchdog.controller.signal, onSent)
          : await fs._axiosInst.put(url, file, {
              headers: putHeaders,
              signal: watchdog.controller.signal,
              timeout: 0,
              // in a browser, the progress of the request on the network
              onUploadProgress: (event: { loaded: number }): void => onSent(event.loaded),
            });
      watchdog.done();
      fs._hub.noteHubVersion(response.headers?.powerby);
      if (path.file === file) delete path.file;
      setUploaded(path);
      return;
    } catch (error) {
      watchdog.done();
      if (fs._hub.isClosed()) continue;
      const kind = kindOf(error);
      const why = watchdog.stalled ? 'stalled' : describe(error);
      if (kind === 'missing' || kind === 'refused') {
        return giveUp(path, `the hub refused the file of Path ${id} (${why})`, statusOf(error));
      }
      // the hub restarted : the session of the upload is gone, the connection opens a new one
      if (kind === 'rejected') fs._hub.rejectedByHub(session, error);
      // the whole file went and its answer did not come : the hub may have it all (it set remaining to 0 then).
      // Before, remaining went back to the size on the hub, and stayed there if the next attempts gave up (bug hunt
      // 2026-12-19, round 9). A file of this size there is this one (the hub keeps no part of a file)
      // Only when the hub's own answer is missing (no answer, a proxy's 502 / 504): a hub that answered an error (a
      // write that failed: 500) kept its file, which may be an older one of the same size (round 14)
      const status = statusOf(error);
      const noHubAnswer = status === undefined || status === 502 || status === 504;
      if (sentWhole && noHubAnswer && total > 0 && (await hubFileSize(fs, id)) === total) {
        if (path.file === file) delete path.file;
        setUploaded(path);
        return;
      }
      if (++failures > FileSystem.transfer_retries) {
        return giveUp(path, `could not send the file of Path ${id} after ${failures} attempts (${why})`, statusOf(error));
      }
      console.warn(`[hub] sending the file of Path ${id} failed (${why}), sending it again`);
      if (path.remaining) path.remaining.set(total);
      if (kind !== 'rejected') await waitTimeout(backoff(failures));
    }
  }
}

function giveUp(path: Path, message: string, status?: number): never {
  path.upload_error = message;
  console.error(`[hub] ${message}`);
  throw new PathTransferError(message, status);
}

interface Downloaded {
  data: Uint8Array;
  contentType: string | undefined;
}

/** one GET : the status, its headers (lower case) and the chunks of its body as they come */
interface Opened {
  status: number;
  header(name: string): string | undefined;
  read(onChunk: (chunk: Uint8Array) => void): Promise<void>;
  cancel(): void;
}

async function openNode(fs: FileSystem, url: string, headers: { [name: string]: string }, signal: AbortSignal): Promise<Opened> {
  const response = await fs._axiosInst.get(url, {
    headers,
    signal,
    responseType: 'stream',
    timeout: 0,
    // a 416 is read, not thrown
    validateStatus: (status: number): boolean => (status >= 200 && status < 300) || status === 416,
  });
  const stream: any = response.data;
  return {
    status: response.status,
    header: (name: string): string | undefined => {
      const value = response.headers[name];
      return value == null ? undefined : String(value);
    },
    read: (onChunk): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        let finished = false;
        stream.on('data', (chunk: Uint8Array): void => onChunk(chunk));
        stream.on('end', (): void => {
          finished = true;
          resolve();
        });
        stream.on('error', reject);
        // the hub or the network closed the connection before the end
        stream.on('aborted', (): void => reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' })));
        stream.on('close', (): void => {
          if (!finished) reject(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
        });
      }),
    cancel: (): void => stream.destroy(),
  };
}

async function openBrowser(fs: FileSystem, url: string, headers: { [name: string]: string }, signal: AbortSignal): Promise<Opened> {
  const all: { [name: string]: string } = { ...headers };
  if (fs._accessToken) all.authorization = fs._accessToken;
  const redirect = fs._hub_list?.plain === false ? 'error' : 'follow';
  const response = await fetch(url, { headers: all, signal, cache: 'no-store', redirect });
  if (!response.ok && response.status !== 416) {
    try {
      await response.body?.cancel();
    } catch (e) {
      // nothing to free
    }
    throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  }
  return {
    status: response.status,
    header: (name: string): string | undefined => response.headers.get(name) ?? undefined,
    read: async (onChunk): Promise<void> => {
      if (!response.body) {
        onChunk(new Uint8Array(await response.arrayBuffer()));
        return;
      }
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        if (value) onChunk(value);
      }
    },
    cancel: (): void => {
      response.body?.cancel().catch((): void => undefined);
    },
  };
}

function join(chunks: Uint8Array[], length: number): Uint8Array {
  if (typeof Buffer !== 'undefined' && FileSystem.CONNECTOR_TYPE === 'Node') {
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

async function fetchPath(path: Path | number, options: PathDownloadOptions, fs: FileSystem): Promise<Downloaded> {
  const id = serverIdOf(path);
  const retries = options.retries ?? FileSystem.transfer_retries;
  const open = FileSystem.CONNECTOR_TYPE === 'Node' ? openNode : openBrowser;
  let chunks: Uint8Array[] = [];
  let received = 0;
  let total: number | undefined;
  let etag: string | undefined;
  let contentType: string | undefined;
  let failures = 0;
  const restart = (): void => {
    chunks = [];
    received = 0;
  };

  while (true) {
    if (options.signal?.aborted) throw new PathTransferError('download stopped');
    const session = await openSession(fs);
    if (fs._hub.isClosed()) throw new PathTransferError('the connection to the hub is closed');
    const { query, headers } = fs._session_transport(session, `u=${id}`, 'file');
    // what is missing, from the same version of the file : a changed file comes whole (200)
    const resume = received > 0 && etag !== undefined;
    if (resume) {
      headers.Range = `bytes=${received}-`;
      headers['If-Range'] = etag;
    } else {
      restart();
    }
    const watchdog = new Watchdog(options.signal);
    try {
      const response = await open(fs, getUrlPath(fs._protocol, fs._url, fs._port, query), headers, watchdog.controller.signal);
      watchdog.kick();
      if (response.status === 416) {
        // asked from the end of the file : it is complete only if it still has this size
        response.cancel();
        const size = /\/(\d+)$/.exec(response.header('content-range') || '');
        watchdog.done();
        if (size && Number(size[1]) === received) break;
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
      } else {
        restart();
        const length = response.header('content-length');
        total = length !== undefined && /^\d+$/.test(length) ? Number(length) : undefined;
        etag = response.header('etag') || undefined;
        contentType = response.header('content-type') || contentType;
      }
      fs._hub.noteHubVersion(response.header('powerby'));
      await response.read((chunk): void => {
        watchdog.kick();
        chunks.push(chunk);
        received += chunk.length;
        // data came : the next interruption starts a new count
        failures = 0;
        if (options.onProgress) options.onProgress(received, total);
      });
      watchdog.done();
      if (total === undefined || received === total) break;
      if (received > total) {
        restart();
        etag = undefined;
      }
      throw Object.assign(new Error(`incomplete (${received} of ${total} bytes)`), { code: 'INCOMPLETE' });
    } catch (error) {
      watchdog.done();
      if (options.signal?.aborted) throw new PathTransferError('download stopped');
      if (fs._hub.isClosed()) throw new PathTransferError('the connection to the hub is closed');
      const kind = kindOf(error);
      const why = watchdog.stalled ? 'stalled' : describe(error);
      if (kind === 'missing') {
        const remaining = typeof path !== 'number' && path.remaining ? path.remaining.get() : 0;
        throw new PathTransferError(
          remaining > 0
            ? `the hub has no file for Path ${id} yet: its upload is not finished (${remaining} bytes left)`
            : `the hub has no file for Path ${id}`,
          404
        );
      }
      if (kind === 'refused') throw new PathTransferError(`the hub refused the download of Path ${id} (${why})`, statusOf(error));
      if (kind === 'rejected') fs._hub.rejectedByHub(session, error);
      if (++failures > retries) {
        throw new PathTransferError(`could not download Path ${id} after ${failures} attempts (${why})`, statusOf(error));
      }
      if (kind !== 'rejected') await waitTimeout(backoff(failures));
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
export async function downloadPath(
  path: Path | number,
  options: PathDownloadOptions = {},
  fs: FileSystem = FileSystem.get_inst()
): Promise<Uint8Array> {
  return (await fetchPath(path, options, fs)).data;
}

/** the file of a Path as a Blob (browser), typed as the hub serves it */
export async function downloadPathBlob(
  path: Path | number,
  options: PathDownloadOptions = {},
  fs: FileSystem = FileSystem.get_inst()
): Promise<Blob> {
  const { data, contentType } = await fetchPath(path, options, fs);
  // the hub's bytes are never a SharedArrayBuffer
  return new Blob([data as Uint8Array<ArrayBuffer>], contentType ? { type: contentType } : undefined);
}

/**
 * Saves the file of a Path in the downloads of the browser, under filename (the name of the File model holding the
 * Path, typically). Downloaded first (with the session header, resumed when interrupted), then handed to the
 * browser ; with options.direct, the browser downloads it itself, straight to the disk, for files too big to hold
 * in memory : the session then goes in the URL of the link.
 */
export async function savePathAs(
  path: Path | number,
  filename?: string,
  options: PathSaveOptions = {},
  fs: FileSystem = FileSystem.get_inst()
): Promise<void> {
  if (typeof document === 'undefined') throw new PathTransferError('savePathAs needs a browser page');
  const id = serverIdOf(path);
  const name = filename || `file-${id}`;
  if (options.direct) {
    const session = await openSession(fs);
    // a link carries no header : the session in the URL, for the hubs that read it there (see _session_transport)
    const withSession = fs._hub_reads_session_header() ? `&s=${encodeURIComponent(String(session))}` : '';
    click(getUrlPath(fs._protocol, fs._url, fs._port, `?u=${id}${withSession}`), name);
    return;
  }
  const blob = await downloadPathBlob(path, options, fs);
  const url = URL.createObjectURL(blob);
  try {
    click(url, name);
  } finally {
    // the browser took the file once the click is handled
    setTimeout((): void => URL.revokeObjectURL(url), 60000);
  }
}

/**
 * The session to give with the file of a Path, null : none (not open yet, or a hub before 4.3.0, which takes any GET
 * with s= for a long poll and needs no session for a file)
 */
function fileSession(fs: FileSystem): string | null {
  if (!fs._hub_reads_session_header()) return null;
  const s = fs._session_num as number | string;
  if (typeof s === 'number' ? !(s > 0) : !s) return null;
  return String(s);
}

/**
 * The URL of the file of a Path, for what cannot send a header : an img src, an iframe, a link, a library reading an
 * image by its URL. Holds the session (s=) once it is open, for the hubs that read it there (4.3.0 and later) ;
 * computed when called : call it again after a reconnection (the session changes). Code that fetches the file itself
 * should rather use pathFileRequest (the session in a header stays out of the logs of the proxies) or downloadPath.
 */
export function pathFileUrl(path: Path | number, fs: FileSystem = FileSystem.get_inst()): string {
  const s = fileSession(fs);
  return getUrlPath(fs._protocol, fs._url, fs._port, `?u=${serverIdOf(path)}${s ? `&s=${encodeURIComponent(s)}` : ''}`);
}

/**
 * The URL and headers to fetch the file of a Path with (axios, fetch, http.get) : the session in the X-Spinal-Session
 * header once it is open, for the hubs that read it (4.3.0 and later). downloadPath also resumes and retries.
 */
export function pathFileRequest(
  path: Path | number,
  fs: FileSystem = FileSystem.get_inst()
): { url: string; headers: { [name: string]: string } } {
  const s = fileSession(fs);
  return {
    url: getUrlPath(fs._protocol, fs._url, fs._port, `?u=${serverIdOf(path)}`),
    headers: s ? { 'X-Spinal-Session': s } : {},
  };
}

function click(href: string, filename: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** the size of a file given to a Path : Blob / File (browser), Buffer or ArrayBuffer */
export { sizeOf as _fileSize };
