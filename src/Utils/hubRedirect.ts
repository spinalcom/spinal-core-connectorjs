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

/**
 * The redirects a request to the hub follows (Node ; in a browser the browser follows them itself). A hub never
 * redirects, the web server in front of it may upgrade http to https : http://<host>/ behind a gateway answering
 * 307 https://<host>/. Only that one is followed, once : the same host name, from http to https, port 80 to 443 or
 * the same port given ; for a POST or a PUT only a 307 / 308, which keep the method and the body. Every other one
 * (another host, https to http, another port, a second hop) fails the request : a redirect followed sent the request
 * again to its Location, with its body (the "U user password" opening a session) and its headers.
 */

/** the redirects a request follows at most : the upgrade to https */
export const HUB_MAX_REDIRECTS = 1;

function portOf(protocol: string, port: unknown): string {
  const p = port == null ? '' : String(port);
  if (p !== '') return p;
  return protocol === 'https:' ? '443' : protocol === 'http:' ? '80' : '';
}

/**
 * why the redirect from the url `from` to `to` is refused, undefined if it is followed
 * @param from the url of the request
 * @param to the url redirected to (its protocol, hostname and port)
 * @param method the method of the request
 * @param status the status of the redirect
 */
export function hubRedirectRefusal(
  from: string,
  to: { protocol?: string; hostname?: string; port?: unknown },
  method: string | undefined,
  status: number | undefined
): string | undefined {
  let f: URL;
  try {
    f = new URL(from);
  } catch (error) {
    return 'the url of the request is not known';
  }
  const toProtocol = String(to.protocol || '');
  const toHost = String(to.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  const fromHost = f.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (f.protocol !== 'http:' || toProtocol !== 'https:') return 'only http to https is followed';
  if (toHost !== fromHost) return 'another host';
  const fromPort = portOf(f.protocol, f.port);
  const toPort = portOf(toProtocol, to.port);
  if (!(fromPort === '80' && toPort === '443') && fromPort !== toPort) return 'another port';
  const m = String(method || 'get').toUpperCase();
  if (m !== 'GET' && m !== 'HEAD' && status !== 307 && status !== 308) return `a ${status} does not keep the ${m}`;
  return undefined;
}

/** the beforeRedirect of axios (follow-redirects) for a request to the url `from` : throws for a refused redirect */
export function hubRedirectGuard(
  from: string,
  method: string | undefined
): (options: Record<string, any>, response: { statusCode?: number }) => void {
  return (options, response): void => {
    const why = hubRedirectRefusal(from, options, method, response && response.statusCode);
    if (why !== undefined) {
      const to = `${options.protocol}//${options.hostname}${options.port ? `:${options.port}` : ''}`;
      throw new Error(`[hub] redirect to ${to} refused (${why}) : the request is not sent there`);
    }
  };
}
