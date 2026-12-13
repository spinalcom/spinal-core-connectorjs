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
exports.hubRedirectGuard = exports.hubRedirectRefusal = exports.HUB_MAX_REDIRECTS = void 0;
/**
 * The redirects a request to the hub follows (Node ; in a browser the browser follows them itself). A hub never
 * redirects, the web server in front of it may upgrade http to https : http://<host>/ behind a gateway answering
 * 307 https://<host>/. Only that one is followed, once : the same host name, from http to https, port 80 to 443 or
 * the same port given ; for a POST or a PUT only a 307 / 308, which keep the method and the body. Every other one
 * (another host, https to http, another port, a second hop) fails the request : a redirect followed sent the request
 * again to its Location, with its body (the "U user password" opening a session) and its headers.
 */
/** the redirects a request follows at most : the upgrade to https */
exports.HUB_MAX_REDIRECTS = 1;
function portOf(protocol, port) {
    var p = port == null ? '' : String(port);
    if (p !== '')
        return p;
    return protocol === 'https:' ? '443' : protocol === 'http:' ? '80' : '';
}
/**
 * why the redirect from the url `from` to `to` is refused, undefined if it is followed
 * @param from the url of the request
 * @param to the url redirected to (its protocol, hostname and port)
 * @param method the method of the request
 * @param status the status of the redirect
 */
function hubRedirectRefusal(from, to, method, status) {
    var f;
    try {
        f = new URL(from);
    }
    catch (error) {
        return 'the url of the request is not known';
    }
    var toProtocol = String(to.protocol || '');
    var toHost = String(to.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
    var fromHost = f.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (f.protocol !== 'http:' || toProtocol !== 'https:')
        return 'only http to https is followed';
    if (toHost !== fromHost)
        return 'another host';
    var fromPort = portOf(f.protocol, f.port);
    var toPort = portOf(toProtocol, to.port);
    if (!(fromPort === '80' && toPort === '443') && fromPort !== toPort)
        return 'another port';
    var m = String(method || 'get').toUpperCase();
    if (m !== 'GET' && m !== 'HEAD' && status !== 307 && status !== 308)
        return "a ".concat(status, " does not keep the ").concat(m);
    return undefined;
}
exports.hubRedirectRefusal = hubRedirectRefusal;
/** the beforeRedirect of axios (follow-redirects) for a request to the url `from` : throws for a refused redirect */
function hubRedirectGuard(from, method) {
    return function (options, response) {
        var why = hubRedirectRefusal(from, options, method, response && response.statusCode);
        if (why !== undefined) {
            var to = "".concat(options.protocol, "//").concat(options.hostname).concat(options.port ? ":".concat(options.port) : '');
            throw new Error("[hub] redirect to ".concat(to, " refused (").concat(why, ") : the request is not sent there"));
        }
    };
}
exports.hubRedirectGuard = hubRedirectGuard;
//# sourceMappingURL=hubRedirect.js.map