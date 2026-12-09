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
Object.defineProperty(exports, "__esModule", { value: true });
exports.Path = void 0;
var Model_1 = require("../../Models/Model");
var FileSystem_1 = require("../FileSystem");
var PathTransfer_1 = require("../PathTransfer");
/**
 * representation of a file to upload
 * @export
 * @class Path
 * @extends {Model}
 */
var Path = /** @class */ (function (_super) {
    __extends(Path, _super);
    /**
     * Creates an instance of Path.
     * @param {(File | Buffer)} [file]
     * @memberof Path
     */
    function Path(file, mimeType) {
        var _this = _super.call(this) || this;
        _this.file = file;
        _this.mimeType = mimeType;
        // File / Blob (size), Buffer (length) : the browsers have no fileSize, their files were announced empty
        var size = (0, PathTransfer_1._fileSize)(file);
        _this.add_attr({
            remaining: size,
            to_upload: size,
        });
        return _this;
    }
    /**
     * Sends the file again after a failed upload (upload_error) : done by itself once the hub gave the Path its id
     * @return {*}  {Promise<void>}
     * @memberof Path
     */
    Path.prototype.upload = function () {
        return (0, PathTransfer_1.uploadPath)(this);
    };
    /**
     * The file, from the hub : a Buffer in Node, a Uint8Array in a browser. Resumes an interrupted download, opens a
     * new session if the hub lost it ; rejects with a PathTransferError when the hub has no file (upload not finished)
     * or after FileSystem.transfer_retries failures in a row.
     * @param {PathDownloadOptions} [options] onProgress(loaded, total), signal, retries
     * @return {*}  {Promise<Uint8Array>}
     * @memberof Path
     */
    Path.prototype.download = function (options) {
        return (0, PathTransfer_1.downloadPath)(this, options);
    };
    /**
     * The file, from the hub, as a Blob typed as the hub serves it (browser)
     * @param {PathDownloadOptions} [options]
     * @return {*}  {Promise<Blob>}
     * @memberof Path
     */
    Path.prototype.downloadBlob = function (options) {
        return (0, PathTransfer_1.downloadPathBlob)(this, options);
    };
    /**
     * Saves the file in the downloads of the browser. With options.direct the browser downloads it itself, without
     * holding it in memory (the session then goes in the URL of the link)
     * @param {string} [filename] the name of the File model holding the Path, typically
     * @param {PathSaveOptions} [options]
     * @return {*}  {Promise<void>}
     * @memberof Path
     */
    Path.prototype.saveAs = function (filename, options) {
        return (0, PathTransfer_1.savePathAs)(this, filename, options);
    };
    /**
     * The URL of the file, with the session for the hubs that need it (4.3.0 and later) : for an img src, an iframe, a
     * link. Call it again after a reconnection
     * @return {*}  {string}
     * @memberof Path
     */
    Path.prototype.fileUrl = function () {
        return (0, PathTransfer_1.pathFileUrl)(this);
    };
    /**
     * The URL and headers to fetch the file with (axios, fetch, http.get) : the session in the X-Spinal-Session header
     * @return {*}  {{ url: string; headers: { [name: string]: string } }}
     * @memberof Path
     */
    Path.prototype.fileRequest = function () {
        return (0, PathTransfer_1.pathFileRequest)(this);
    };
    /**
     * @param {{ remaining: Val; to_upload: Val }} info
     * @memberof Path
     */
    Path.prototype.get_file_info = function (info) {
        info.remaining = this.remaining;
        info.to_upload = this.to_upload;
    };
    /**
     * @param {IFsData} out
     * @memberof Path
     */
    Path.prototype._get_fs_data = function (out) {
        _super.prototype._get_fs_data.call(this, out);
        // permit to send the data after the server's answer
        if (this.file != null && this._server_id & 3) {
            FileSystem_1.FileSystem._files_to_upload[this._server_id] = this;
        }
    };
    /**
     * @static
     * @type {string}
     * @memberof Path
     */
    Path._constructorName = 'Path';
    return Path;
}(Model_1.Model));
exports.Path = Path;
//# sourceMappingURL=Path.js.map