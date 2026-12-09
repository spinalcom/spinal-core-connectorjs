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

// the .d.ts uses Node types (Buffer): keep the node types reference TypeScript 6 no longer adds by itself
/// <reference types="node" preserve="true" />
import type { IFsData } from '../../interfaces/IFsData';
import { Model } from '../../Models/Model';
import type { Val } from '../../Models/Val';
import { FileSystem } from '../FileSystem';
import {
  downloadPath,
  downloadPathBlob,
  pathFileRequest,
  pathFileUrl,
  savePathAs,
  uploadPath,
  _fileSize,
} from '../PathTransfer';
import type { PathDownloadOptions, PathSaveOptions } from '../PathTransfer';

/**
 * representation of a file to upload
 * @export
 * @class Path
 * @extends {Model}
 */
export class Path extends Model {
  /**
   * @static
   * @type {string}
   * @memberof Path
   */
  public static _constructorName: string = 'Path';

  /**
   * @type {(File | Buffer)}
   * @memberof Path
   */
  public file?: File | Buffer;

  /**
   * @type {string}
   * @memberof Path
   */
  public mimeType?: string;

  /**
   * @type {Val}
   * @memberof Path
   */
  public remaining: Val;
  /**
   * @type {Val}
   * @memberof Path
   */
  public to_upload: Val;

  /**
   * Creates an instance of Path.
   * @param {(File | Buffer)} [file]
   * @memberof Path
   */
  public constructor(file?: File | Buffer, mimeType?: string) {
    super();
    this.file = file;
    this.mimeType = mimeType;
    // File / Blob (size), Buffer (length) : the browsers have no fileSize, their files were announced empty
    const size = _fileSize(file);
    this.add_attr({
      remaining: size,
      to_upload: size,
    });
  }

  /**
   * why the upload of the file gave up (see FileSystem.transfer_retries), undefined while it goes or once done ;
   * upload() tries again
   * @type {string}
   * @memberof Path
   */
  public upload_error?: string;

  /**
   * Sends the file again after a failed upload (upload_error) : done by itself once the hub gave the Path its id
   * @return {*}  {Promise<void>}
   * @memberof Path
   */
  public upload(): Promise<void> {
    return uploadPath(this);
  }

  /**
   * The file, from the hub : a Buffer in Node, a Uint8Array in a browser. Resumes an interrupted download, opens a
   * new session if the hub lost it ; rejects with a PathTransferError when the hub has no file (upload not finished)
   * or after FileSystem.transfer_retries failures in a row.
   * @param {PathDownloadOptions} [options] onProgress(loaded, total), signal, retries
   * @return {*}  {Promise<Uint8Array>}
   * @memberof Path
   */
  public download(options?: PathDownloadOptions): Promise<Uint8Array> {
    return downloadPath(this, options);
  }

  /**
   * The file, from the hub, as a Blob typed as the hub serves it (browser)
   * @param {PathDownloadOptions} [options]
   * @return {*}  {Promise<Blob>}
   * @memberof Path
   */
  public downloadBlob(options?: PathDownloadOptions): Promise<Blob> {
    return downloadPathBlob(this, options);
  }

  /**
   * Saves the file in the downloads of the browser. With options.direct the browser downloads it itself, without
   * holding it in memory (the session then goes in the URL of the link)
   * @param {string} [filename] the name of the File model holding the Path, typically
   * @param {PathSaveOptions} [options]
   * @return {*}  {Promise<void>}
   * @memberof Path
   */
  public saveAs(filename?: string, options?: PathSaveOptions): Promise<void> {
    return savePathAs(this, filename, options);
  }

  /**
   * The URL of the file, with the session for the hubs that need it (4.3.0 and later) : for an img src, an iframe, a
   * link. Call it again after a reconnection
   * @return {*}  {string}
   * @memberof Path
   */
  public fileUrl(): string {
    return pathFileUrl(this);
  }

  /**
   * The URL and headers to fetch the file with (axios, fetch, http.get) : the session in the X-Spinal-Session header
   * @return {*}  {{ url: string; headers: { [name: string]: string } }}
   * @memberof Path
   */
  public fileRequest(): { url: string; headers: { [name: string]: string } } {
    return pathFileRequest(this);
  }

  /**
   * @param {{ remaining: Val; to_upload: Val }} info
   * @memberof Path
   */
  public get_file_info(info: { remaining: Val; to_upload: Val }): void {
    info.remaining = this.remaining;
    info.to_upload = this.to_upload;
  }

  /**
   * @param {IFsData} out
   * @memberof Path
   */
  public _get_fs_data(out: IFsData): void {
    super._get_fs_data(out);
    // permit to send the data after the server's answer
    if (this.file != null && this._server_id & 3) {
      FileSystem._files_to_upload[this._server_id] = this;
    }
  }
}
