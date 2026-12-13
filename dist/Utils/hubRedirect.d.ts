/**
 * The redirects a request to the hub follows (Node ; in a browser the browser follows them itself). A hub never
 * redirects, the web server in front of it may upgrade http to https : http://<host>/ behind a gateway answering
 * 307 https://<host>/. Only that one is followed, once : the same host name, from http to https, port 80 to 443 or
 * the same port given ; for a POST or a PUT only a 307 / 308, which keep the method and the body. Every other one
 * (another host, https to http, another port, a second hop) fails the request : a redirect followed sent the request
 * again to its Location, with its body (the "U user password" opening a session) and its headers.
 */
/** the redirects a request follows at most : the upgrade to https */
export declare const HUB_MAX_REDIRECTS = 1;
/**
 * why the redirect from the url `from` to `to` is refused, undefined if it is followed
 * @param from the url of the request
 * @param to the url redirected to (its protocol, hostname and port)
 * @param method the method of the request
 * @param status the status of the redirect
 */
export declare function hubRedirectRefusal(from: string, to: {
    protocol?: string;
    hostname?: string;
    port?: unknown;
}, method: string | undefined, status: number | undefined): string | undefined;
/** the beforeRedirect of axios (follow-redirects) for a request to the url `from` : throws for a refused redirect */
export declare function hubRedirectGuard(from: string, method: string | undefined): (options: Record<string, any>, response: {
    statusCode?: number;
}) => void;
