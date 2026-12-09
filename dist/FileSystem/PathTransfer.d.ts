/// <reference types="node" preserve="true" />
import type { Path } from './Models/Path';
import { FileSystem } from './FileSystem';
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
export declare class PathTransferError extends Error {
    readonly status?: number;
    constructor(message: string, status?: number);
}
declare function sizeOf(file: any): number;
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
export declare function uploadPath(path: Path, fs?: FileSystem): Promise<void>;
/**
 * The file of a Path, from the hub : a Buffer in Node, a Uint8Array in a browser. An interrupted download resumes
 * where it stopped when the hub (4.3.0 and later) can send the rest of the same file, else starts again ; a session
 * the hub lost is opened again. Rejects with a PathTransferError when the hub has no file for the Path (its upload is
 * not finished), or after options.retries failures in a row.
 */
export declare function downloadPath(path: Path | number, options?: PathDownloadOptions, fs?: FileSystem): Promise<Uint8Array>;
/** the file of a Path as a Blob (browser), typed as the hub serves it */
export declare function downloadPathBlob(path: Path | number, options?: PathDownloadOptions, fs?: FileSystem): Promise<Blob>;
/**
 * Saves the file of a Path in the downloads of the browser, under filename (the name of the File model holding the
 * Path, typically). Downloaded first (with the session header, resumed when interrupted), then handed to the
 * browser ; with options.direct, the browser downloads it itself, straight to the disk, for files too big to hold
 * in memory : the session then goes in the URL of the link.
 */
export declare function savePathAs(path: Path | number, filename?: string, options?: PathSaveOptions, fs?: FileSystem): Promise<void>;
/**
 * The URL of the file of a Path, for what cannot send a header : an img src, an iframe, a link, a library reading an
 * image by its URL. Holds the session (s=) once it is open, for the hubs that read it there (4.3.0 and later) ;
 * computed when called : call it again after a reconnection (the session changes). Code that fetches the file itself
 * should rather use pathFileRequest (the session in a header stays out of the logs of the proxies) or downloadPath.
 */
export declare function pathFileUrl(path: Path | number, fs?: FileSystem): string;
/**
 * The URL and headers to fetch the file of a Path with (axios, fetch, http.get) : the session in the X-Spinal-Session
 * header once it is open, for the hubs that read it (4.3.0 and later). downloadPath also resumes and retries.
 */
export declare function pathFileRequest(path: Path | number, fs?: FileSystem): {
    url: string;
    headers: {
        [name: string]: string;
    };
};
/** the size of a file given to a Path : Blob / File (browser), Buffer or ArrayBuffer */
export { sizeOf as _fileSize };
