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

import { sendXhr } from './Utils/sendXhr';
import { FileSystem } from './FileSystem/FileSystem';
import { parseHubUrl } from './Utils/parseHubUrl';

/** the values of a command, encoded for the old GET route (fallback only) */
function query(params: { [key: string]: string | number }): string {
  return Object.keys(params)
    .map((k) => `${k}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

/**
 * Who asks for an admin command (`new_account`, the `*_by_admin` ones). SpinalHub 4.2.16 / 4.5.1 / 4.6.1 and later
 * refuse `new_account` without an admin (401).
 * - `adminId` / `adminPassword`: an admin's id (the one `get_admin_id` gives) and password; every hub reads them
 * - `fs`: the connection whose session authorizes the call in place of the password, on the hubs naming
 *   `admin-session` in PowerBy (4.5.2, 4.6.2): the session goes in `Authorization: Bearer`, never in a URL. By
 *   default the open connection to the hub of `options`, when its session is an admin's; `false`: never the session
 */
export interface SpinalAdminAuth {
  adminId?: string | number;
  adminPassword?: string;
  fs?: FileSystem | false;
}

/** how a command is sent: its headers, the fields added to the POST body and to the old GET route */
interface CommandAuth {
  headers: { [key: string]: string };
  body: { [key: string]: string };
  get: { [key: string]: string };
}

/** the admin credentials of a command, for the POST body (adminId, adminPassword) and the old GET route (a, ap) */
function adminFields(admin?: SpinalAdminAuth): CommandAuth {
  if (!admin || admin.adminId == null || admin.adminId === '') return { headers: {}, body: {}, get: {} };
  const id = String(admin.adminId);
  const password = admin.adminPassword ?? '';
  return { headers: {}, body: { adminId: id, adminPassword: password }, get: { a: id, ap: password } };
}

/** the default port of a protocol when none is given */
function portOf(port: string | number | undefined, protocol: string): string {
  const p = port == null ? '' : String(port);
  return p !== '' ? p : protocol === 'https:' ? '443' : '80';
}

/**
 * Account commands of the hub. The user names and passwords go in the body of a POST (/api/..., hubs 4.0 and
 * later), never in the URL: a URL ends up in the logs of the proxies and of the browser. When the web server in
 * front of the hub does not forward the POST route yet (an old browser/http proxy answers 404 or 405), the command
 * falls back to the old GET route once per page, with a warning, as long as `SpinalUserManager.getFallback` is true.
 *
 * The admin commands (`new_account`, `*_by_admin`) use the session of the open connection to the hub when the hub
 * reads it (`admin-session` in PowerBy, SpinalHub 4.5.2 / 4.6.2) and its user is the admin: the admin's password is
 * not sent again. Otherwise, or if the hub refuses the session (401), the admin's id and password are sent.
 */
export class SpinalUserManager {
  /** use the old GET routes (credentials in the URL) when the POST route is not reachable; false: never */
  public static getFallback = true;
  private static warned = false;

  /** POST the command; the old GET route if the POST is refused by a proxy that does not know it */
  public static async _command(
    options: string | URL,
    post: string,
    body: { [key: string]: string | number },
    get: string,
    getParams: { [key: string]: string | number },
    headers: { [key: string]: string } = {}
  ): Promise<string> {
    const json: { [key: string]: string } = {};
    for (const k of Object.keys(body)) json[k] = String(body[k]);
    let response: string;
    try {
      response = await sendXhr(options, `/api/${post}`, 'POST', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify(json));
    } catch (status) {
      if (!SpinalUserManager.getFallback || (status !== 404 && status !== 405)) throw status;
      if (!SpinalUserManager.warned) {
        SpinalUserManager.warned = true;
        console.warn(`spinal-core-connectorjs: /api/${post} is not forwarded to the hub (${status}): credentials sent in the URL (old route). Update the web server in front of the hub.`);
      }
      response = await sendXhr(options, `/${get}?${query(getParams)}`, 'GET', headers);
    }
    if (parseInt(response) === -1) throw new Error('command rejected by the server');
    return response;
  }

  /**
   * The connection whose session may authorize an admin command sent to `options`: `admin.fs`, else an open
   * connection to the same hub; only if the hub names admin-session and the connection has a session. Not the
   * session of another user than the admin given (`adminId`), when the connection knows its user.
   */
  public static _admin_session(options: string | URL, admin?: SpinalAdminAuth): string | null {
    if (admin && admin.fs === false) return null;
    const candidates: FileSystem[] = [];
    if (admin && admin.fs) candidates.push(admin.fs);
    else {
      const insts: { [id: number]: FileSystem } = (FileSystem as any)._insts || {};
      for (const k in insts) if (SpinalUserManager._same_hub(insts[k], options)) candidates.push(insts[k]);
    }
    for (const fs of candidates) {
      if (!fs || typeof fs._hub_has !== 'function' || !fs._hub_has('admin-session')) continue;
      const session: unknown = fs._session_num;
      if (!((typeof session === 'string' && session !== '') || (typeof session === 'number' && session > 0))) continue;
      const user = fs._hub ? (fs._hub as any).userid : undefined;
      if (admin && admin.adminId != null && admin.adminId !== '' && user != null && user !== '' && String(user) !== String(admin.adminId))
        continue;
      return String(session);
    }
    return null;
  }

  /** the connection talks to the hub the commands of `options` go to */
  public static _same_hub(fs: FileSystem, options: string | URL): boolean {
    if (FileSystem.CONNECTOR_TYPE === 'Browser' && !FileSystem.is_cordova)
      // sendXhr sends to the origin of the page, and so does the connection unless its url_com is absolute
      return !FileSystem._connector_in_url();
    try {
      const url = typeof options === 'string' ? parseHubUrl(options) : options;
      // (the hubs of a pair are one hub)
      if (fs._hub_list && fs._hub_list.follows && fs._hub_list.has({ protocol: url.protocol, url: url.hostname, port: url.port })) return true;
      return fs._url === url.hostname && portOf(fs._port, fs._protocol || 'http:') === portOf(url.port, url.protocol);
    } catch (e) {
      return false;
    }
  }

  /**
   * An admin command: with the admin's session when it may be used (Authorization: Bearer), then with the admin's
   * credentials if the hub refuses it (401) and they are given; with the credentials only otherwise
   */
  public static async _admin_command(
    options: string | URL,
    post: string,
    body: { [key: string]: string | number },
    get: string,
    getParams: { [key: string]: string | number },
    admin?: SpinalAdminAuth
  ): Promise<string> {
    const credentials = adminFields(admin);
    const session = SpinalUserManager._admin_session(options, admin);
    if (session !== null) {
      try {
        return await SpinalUserManager._command(options, post, body, get, getParams, { Authorization: `Bearer ${session}` });
      } catch (status) {
        if (status !== 401 || !admin || !admin.adminPassword || admin.adminId == null || admin.adminId === '') throw status;
      }
    }
    return SpinalUserManager._command(options, post, { ...body, ...credentials.body }, get, { ...getParams, ...credentials.get });
  }

  private static async _run(
    name: string,
    run: () => Promise<string>,
    success_callback?: (response: string) => void,
    error_callback: (e: Error) => void = null
  ): Promise<string> {
    try {
      const response = await run();
      if (typeof success_callback === 'function') success_callback(response);
      return response;
    } catch (error) {
      SpinalUserManager._if_error(error_callback, name, error);
    }
  }

  public static async get_user_id(
    options: string | URL,
    username: string,
    password: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ): Promise<string> {
    return SpinalUserManager._run(
      'get_user_id',
      () => SpinalUserManager._command(options, 'user_id', { username, password }, 'get_user_id', { u: username, p: password }),
      success_callback,
      error_callback
    );
  }

  public static async get_admin_id(
    options: string | URL,
    adminName: string,
    password: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ): Promise<string> {
    return SpinalUserManager._run(
      'get_admin_id',
      () => SpinalUserManager._command(options, 'admin_id', { username: adminName, password }, 'get_admin_id', { u: adminName, p: password }),
      success_callback,
      error_callback
    );
  }

  /**
   * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: `admin`
   * ({ adminId, adminPassword, fs }, see SpinalAdminAuth), after the callbacks so that the calls of before keep
   * working (pass undefined for the callbacks you don't use). Without `admin`, the session of an open connection to
   * the hub is used when the hub reads it (4.5.2, 4.6.2) and its user is an admin. The answer: "<id> <home folder>"
   */
  public static async new_account(
    options: string | URL,
    username: string,
    password: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null,
    admin?: SpinalAdminAuth
  ): Promise<string> {
    return SpinalUserManager._run(
      'get_new_account',
      () =>
        SpinalUserManager._admin_command(options, 'new_account', { username, password }, 'get_new_account', {
          e: username,
          p: password,
          cp: password,
        }, admin),
      success_callback,
      error_callback
    );
  }

  public static async change_password(
    options: string | URL,
    user_id: string | number,
    password: string,
    newPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ): Promise<string> {
    return SpinalUserManager._run(
      'get_change_user_password',
      () =>
        SpinalUserManager._command(
          options,
          'change_user_password',
          { username: user_id, oldPassword: password, newPassword },
          'get_change_user_password',
          { e: user_id, op: password, np: newPassword, cp: newPassword }
        ),
      success_callback,
      error_callback
    );
  }

  public static async delete_account(
    options: string | URL,
    userId: string | number,
    password: string,
    userNameToDelete: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ) {
    return SpinalUserManager._run(
      'get_delete_account',
      () =>
        SpinalUserManager._command(
          options,
          'delete_account',
          { username: userNameToDelete, userId, password },
          'get_delete_account',
          { e: userNameToDelete, i: userId, p: password }
        ),
      success_callback,
      error_callback
    );
  }

  /**
   * admin == 168 (admin). `admin`: the connection whose session may authorize the call (see SpinalAdminAuth); the
   * session of an open connection to the hub whose user is the admin is used by default on the hubs that read it
   */
  public static async change_password_by_admin(
    options: string | URL,
    targetUsername: string,
    targetPassword: string,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null,
    admin?: SpinalAdminAuth
  ) {
    return SpinalUserManager._run(
      'get_change_user_password_by_admin',
      () =>
        SpinalUserManager._admin_command(
          options,
          'change_user_password_by_admin',
          { targetUsername, newPassword: targetPassword },
          'get_change_user_password_by_admin',
          { u: targetUsername, np: targetPassword },
          { adminId: adminUserId, adminPassword, fs: admin?.fs }
        ),
      success_callback,
      error_callback
    );
  }

  /** admin == 168 (admin). `admin`: see change_password_by_admin */
  public static async delete_account_by_admin(
    options: string | URL,
    targetUsername: string,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null,
    admin?: SpinalAdminAuth
  ) {
    return SpinalUserManager._run(
      'get_delete_account_by_admin',
      () =>
        SpinalUserManager._admin_command(
          options,
          'delete_account_by_admin',
          { targetUsername },
          'get_delete_account_by_admin',
          { u: targetUsername },
          { adminId: adminUserId, adminPassword, fs: admin?.fs }
        ),
      success_callback,
      error_callback
    );
  }

  /**
   * admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub). `admin`: see
   * change_password_by_admin
   */
  public static async change_account_rights_by_admin(
    options: string | URL,
    targetUsername: string,
    targetAcountRight: string | number,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null,
    admin?: SpinalAdminAuth
  ) {
    return SpinalUserManager._run(
      'get_change_account_rights_by_admin',
      () =>
        SpinalUserManager._admin_command(
          options,
          'change_account_rights_by_admin',
          { targetUsername, rights: targetAcountRight },
          'get_change_account_rights_by_admin',
          { u: targetUsername, r: targetAcountRight },
          { adminId: adminUserId, adminPassword, fs: admin?.fs }
        ),
      success_callback,
      error_callback
    );
  }

  public static _if_error(
    error_callback: (e: Error) => void,
    fun: string,
    response: Error
  ): void {
    if (error_callback !== null) {
      return error_callback(response);
    } else {
      return console.log(
        'Error on ' + fun + ' and the error_callback was not set.'
      );
    }
  }
}
