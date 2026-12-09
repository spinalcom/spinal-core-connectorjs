/// <reference types="node" preserve="true" />
import type { IFsData } from '../../interfaces/IFsData';
import { Model } from '../../Models/Model';
import type { Val } from '../../Models/Val';
import type { PathDownloadOptions, PathSaveOptions } from '../PathTransfer';
/**
 * representation of a file to upload
 * @export
 * @class Path
 * @extends {Model}
 */
export declare class Path extends Model {
    /**
     * @static
     * @type {string}
     * @memberof Path
     */
    static _constructorName: string;
    /**
     * @type {(File | Buffer)}
     * @memberof Path
     */
    file?: File | Buffer;
    /**
     * @type {string}
     * @memberof Path
     */
    mimeType?: string;
    /**
     * @type {Val}
     * @memberof Path
     */
    remaining: Val;
    /**
     * @type {Val}
     * @memberof Path
     */
    to_upload: Val;
    /**
     * Creates an instance of Path.
     * @param {(File | Buffer)} [file]
     * @memberof Path
     */
    constructor(file?: File | Buffer, mimeType?: string);
    /**
     * why the upload of the file gave up (see FileSystem.transfer_retries), undefined while it goes or once done ;
     * upload() tries again
     * @type {string}
     * @memberof Path
     */
    upload_error?: string;
    /**
     * Sends the file again after a failed upload (upload_error) : done by itself once the hub gave the Path its id
     * @return {*}  {Promise<void>}
     * @memberof Path
     */
    upload(): Promise<void>;
    /**
     * The file, from the hub : a Buffer in Node, a Uint8Array in a browser. Resumes an interrupted download, opens a
     * new session if the hub lost it ; rejects with a PathTransferError when the hub has no file (upload not finished)
     * or after FileSystem.transfer_retries failures in a row.
     * @param {PathDownloadOptions} [options] onProgress(loaded, total), signal, retries
     * @return {*}  {Promise<Uint8Array>}
     * @memberof Path
     */
    download(options?: PathDownloadOptions): Promise<Uint8Array>;
    /**
     * The file, from the hub, as a Blob typed as the hub serves it (browser)
     * @param {PathDownloadOptions} [options]
     * @return {*}  {Promise<Blob>}
     * @memberof Path
     */
    downloadBlob(options?: PathDownloadOptions): Promise<Blob>;
    /**
     * Saves the file in the downloads of the browser. With options.direct the browser downloads it itself, without
     * holding it in memory (the session then goes in the URL of the link)
     * @param {string} [filename] the name of the File model holding the Path, typically
     * @param {PathSaveOptions} [options]
     * @return {*}  {Promise<void>}
     * @memberof Path
     */
    saveAs(filename?: string, options?: PathSaveOptions): Promise<void>;
    /**
     * The URL of the file, with the session for the hubs that need it (4.3.0 and later) : for an img src, an iframe, a
     * link. Call it again after a reconnection
     * @return {*}  {string}
     * @memberof Path
     */
    fileUrl(): string;
    /**
     * The URL and headers to fetch the file with (axios, fetch, http.get) : the session in the X-Spinal-Session header
     * @return {*}  {{ url: string; headers: { [name: string]: string } }}
     * @memberof Path
     */
    fileRequest(): {
        url: string;
        headers: {
            [name: string]: string;
        };
    };
    /**
     * @param {{ remaining: Val; to_upload: Val }} info
     * @memberof Path
     */
    get_file_info(info: {
        remaining: Val;
        to_upload: Val;
    }): void;
    /**
     * @param {IFsData} out
     * @memberof Path
     */
    _get_fs_data(out: IFsData): void;
}
