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

import axios from 'axios';
import { FileSystem } from '../FileSystem/FileSystem';
import { HUB_MAX_REDIRECTS, hubRedirectGuard } from './hubRedirect';
import { effectiveTls, hubHttpsAgent } from './hubTls';

export type HTTP_METHOD = 'GET' | 'POST';

export function sendXhr(
  options: string | URL,
  command: string,
  httpMethod: 'POST',
  header?: { [key: string]: string },
  body?: { [key: string]: string } | string
): Promise<string>;
export function sendXhr(
  options: string | URL,
  command: string,
  httpMethod: 'GET',
  header?: { [key: string]: string }
): Promise<string>;
export function sendXhr(
  options: string | URL,
  command: string,
  httpMethod: HTTP_METHOD,
  header?: { [key: string]: string },
  body?: { [key: string]: string } | string
): Promise<string> {
  let path: string = '';
  const parsedOpt = typeof options === 'string' ? new URL(options) : options;
  const url = parsedOpt.hostname;
  const port = parsedOpt.port;
  if (FileSystem.CONNECTOR_TYPE === 'Node' || FileSystem.is_cordova) {
    path = `${parsedOpt.protocol}//${url}${port ? ':' + port : ''}${command}`;
  } else if (FileSystem.CONNECTOR_TYPE === 'Browser') {
    path = command;
  }
  if (FileSystem.CONNECTOR_TYPE === 'Node' && !FileSystem.is_cordova) {
    // in Node, only the upgrade to https of the same host is followed, once (hubRedirectGuard) : xhr2 followed every
    // redirect, with the headers (the token of createSession); a refused 3xx is rejected with its status
    const guard = hubRedirectGuard(path, httpMethod);
    let redirectStatus: number | undefined;
    // the client certificate of FileSystem.tls / SPINAL_TLS_* (a hub with native TLS asking for one)
    let httpsAgent: any;
    try {
      httpsAgent = hubHttpsAgent(effectiveTls(undefined, FileSystem.tls));
    } catch (error) {
      if (/^https:/.test(path)) {
        console.error(`[hub] ${(error as any)?.message || error}`);
        return Promise.reject(0);
      }
    }
    return axios
      .request({
        httpsAgent,
        url: path,
        method: httpMethod,
        headers: header,
        data: body,
        maxRedirects: HUB_MAX_REDIRECTS,
        beforeRedirect: (options: Record<string, any>, response: { statusCode?: number }): void => {
          redirectStatus = response && response.statusCode;
          guard(options, response);
        },
        responseType: 'text',
        transformResponse: [(data: any): any => data],
        validateStatus: (): boolean => true,
      })
      .then(
        (response): string => {
          if (response.status !== 200) throw response.status;
          return typeof response.data === 'string' ? response.data : String(response.data);
        },
        (error: any): never => {
          // a redirect refused : its status ; no answer (unreachable) : status 0, as xhr2 gave
          throw error?.response?.status ?? redirectStatus ?? 0;
        }
      );
  }
  return new Promise((resolve, reject): void => {
    const xhr_object = FileSystem._my_xml_http_request();
    xhr_object.open(httpMethod, path, true);
    xhr_object.onreadystatechange = function (): void {
      if (this.readyState === 4 && this.status === 200) {
        return resolve(this.responseText);
      } else if (this.readyState === 4) {
        return reject(this.status);
      }
    };
    if (header) {
      for (const key in header) {
        if (Object.prototype.hasOwnProperty.call(header, key)) {
          xhr_object.setRequestHeader(key, header[key]);
        }
      }
    }
    xhr_object.send(body);
  });
}
