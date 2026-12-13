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
exports.__esModule = true;
exports.sendXhr = void 0;
var axios_1 = require("axios");
var FileSystem_1 = require("../FileSystem/FileSystem");
var hubRedirect_1 = require("./hubRedirect");
var hubTls_1 = require("./hubTls");
function sendXhr(options, command, httpMethod, header, body) {
    var path = '';
    var parsedOpt = typeof options === 'string' ? new URL(options) : options;
    var url = parsedOpt.hostname;
    var port = parsedOpt.port;
    if (FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' || FileSystem_1.FileSystem.is_cordova) {
        path = "".concat(parsedOpt.protocol, "//").concat(url).concat(port ? ':' + port : '').concat(command);
    }
    else if (FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Browser') {
        path = command;
    }
    if (FileSystem_1.FileSystem.CONNECTOR_TYPE === 'Node' && !FileSystem_1.FileSystem.is_cordova) {
        // in Node, only the upgrade to https of the same host is followed, once (hubRedirectGuard) : xhr2 followed every
        // redirect, with the headers (the token of createSession); a refused 3xx is rejected with its status
        var guard_1 = (0, hubRedirect_1.hubRedirectGuard)(path, httpMethod);
        var redirectStatus_1;
        // the client certificate of FileSystem.tls / SPINAL_TLS_* (a hub with native TLS asking for one)
        var httpsAgent = void 0;
        try {
            httpsAgent = (0, hubTls_1.hubHttpsAgent)((0, hubTls_1.effectiveTls)(undefined, FileSystem_1.FileSystem.tls));
        }
        catch (error) {
            if (/^https:/.test(path)) {
                console.error("[hub] ".concat((error === null || error === void 0 ? void 0 : error.message) || error));
                return Promise.reject(0);
            }
        }
        return axios_1["default"]
            .request({
            httpsAgent: httpsAgent,
            url: path,
            method: httpMethod,
            headers: header,
            data: body,
            maxRedirects: hubRedirect_1.HUB_MAX_REDIRECTS,
            beforeRedirect: function (options, response) {
                redirectStatus_1 = response && response.statusCode;
                guard_1(options, response);
            },
            responseType: 'text',
            transformResponse: [function (data) { return data; }],
            validateStatus: function () { return true; }
        })
            .then(function (response) {
            if (response.status !== 200)
                throw response.status;
            return typeof response.data === 'string' ? response.data : String(response.data);
        }, function (error) {
            var _a, _b, _c;
            // a redirect refused : its status ; no answer (unreachable) : status 0, as xhr2 gave
            throw (_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : redirectStatus_1) !== null && _c !== void 0 ? _c : 0;
        });
    }
    return new Promise(function (resolve, reject) {
        var xhr_object = FileSystem_1.FileSystem._my_xml_http_request();
        xhr_object.open(httpMethod, path, true);
        xhr_object.onreadystatechange = function () {
            if (this.readyState === 4 && this.status === 200) {
                return resolve(this.responseText);
            }
            else if (this.readyState === 4) {
                return reject(this.status);
            }
        };
        if (header) {
            for (var key in header) {
                if (Object.prototype.hasOwnProperty.call(header, key)) {
                    xhr_object.setRequestHeader(key, header[key]);
                }
            }
        }
        xhr_object.send(body);
    });
}
exports.sendXhr = sendXhr;
//# sourceMappingURL=sendXhr.js.map