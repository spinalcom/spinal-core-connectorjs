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

/** the values of a command, encoded for the old GET route (fallback only) */
function query(params: { [key: string]: string | number }): string {
  return Object.keys(params)
    .map((k) => `${k}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

/**
 * Who creates an account (`new_account`): an admin of the hub. SpinalHub 4.2.16 / 4.5.1 / 4.6.1 and later refuse
 * `new_account` without it (401). `adminId`: the id `get_admin_id` gives; `adminPassword`: that admin's password.
 * `fs`: the connection whose session may authorize the call in place of the password, read by the 2.7.x connectors
 * on hubs announcing `admin-session` (4.5.2, 4.6.2); this connector (2.5.x) always sends the credentials.
 */
export interface SpinalAdminAuth {
  adminId?: string | number;
  adminPassword?: string;
  fs?: unknown;
}

/** the admin credentials of a command, for the POST body (adminId, adminPassword) and the old GET route (a, ap) */
function adminFields(admin?: SpinalAdminAuth): { body: { [key: string]: string }; get: { [key: string]: string } } {
  if (!admin || admin.adminId == null || admin.adminId === '') return { body: {}, get: {} };
  const id = String(admin.adminId);
  const password = admin.adminPassword ?? '';
  return { body: { adminId: id, adminPassword: password }, get: { a: id, ap: password } };
}

/**
 * Account commands of the hub. The user names and passwords go in the body of a POST (/api/..., hubs 4.0 and
 * later), never in the URL: a URL ends up in the logs of the proxies and of the browser. When the web server in
 * front of the hub does not forward the POST route yet (an old browser/http proxy answers 404 or 405), the command
 * falls back to the old GET route once per page, with a warning, as long as `SpinalUserManager.getFallback` is true.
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
    getParams: { [key: string]: string | number }
  ): Promise<string> {
    const json: { [key: string]: string } = {};
    for (const k of Object.keys(body)) json[k] = String(body[k]);
    let response: string;
    try {
      response = await sendXhr(options, `/api/${post}`, 'POST', { 'Content-Type': 'application/json' }, JSON.stringify(json));
    } catch (status) {
      if (!SpinalUserManager.getFallback || (status !== 404 && status !== 405)) throw status;
      if (!SpinalUserManager.warned) {
        SpinalUserManager.warned = true;
        console.warn(`spinal-core-connectorjs: /api/${post} is not forwarded to the hub (${status}): credentials sent in the URL (old route). Update the web server in front of the hub.`);
      }
      response = await sendXhr(options, `/${get}?${query(getParams)}`, 'GET');
    }
    if (parseInt(response) === -1) throw new Error('command rejected by the server');
    return response;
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
   * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: give `admin`
   * ({ adminId, adminPassword }), after the callbacks so that the calls of before keep working (pass undefined for
   * the callbacks you don't use). The answer: "<id> <home folder>"
   */
  public static async new_account(
    options: string | URL,
    username: string,
    password: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null,
    admin?: SpinalAdminAuth
  ): Promise<string> {
    const fields = adminFields(admin);
    return SpinalUserManager._run(
      'get_new_account',
      () =>
        SpinalUserManager._command(options, 'new_account', { username, password, ...fields.body }, 'get_new_account', {
          e: username,
          p: password,
          cp: password,
          ...fields.get,
        }),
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

  /** admin == 168 (admin) */
  public static async change_password_by_admin(
    options: string | URL,
    targetUsername: string,
    targetPassword: string,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ) {
    return SpinalUserManager._run(
      'get_change_user_password_by_admin',
      () =>
        SpinalUserManager._command(
          options,
          'change_user_password_by_admin',
          { targetUsername, newPassword: targetPassword, adminId: adminUserId, adminPassword },
          'get_change_user_password_by_admin',
          { u: targetUsername, np: targetPassword, a: adminUserId, ap: adminPassword }
        ),
      success_callback,
      error_callback
    );
  }

  /** admin == 168 (admin) */
  public static async delete_account_by_admin(
    options: string | URL,
    targetUsername: string,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ) {
    return SpinalUserManager._run(
      'get_delete_account_by_admin',
      () =>
        SpinalUserManager._command(
          options,
          'delete_account_by_admin',
          { targetUsername, adminId: adminUserId, adminPassword },
          'get_delete_account_by_admin',
          { u: targetUsername, a: adminUserId, ap: adminPassword }
        ),
      success_callback,
      error_callback
    );
  }

  /** admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub) */
  public static async change_account_rights_by_admin(
    options: string | URL,
    targetUsername: string,
    targetAcountRight: string | number,
    adminUserId: string | number,
    adminPassword: string,
    success_callback?: (response: string) => void,
    error_callback: () => void = null
  ) {
    return SpinalUserManager._run(
      'get_change_account_rights_by_admin',
      () =>
        SpinalUserManager._command(
          options,
          'change_account_rights_by_admin',
          { targetUsername, rights: targetAcountRight, adminId: adminUserId, adminPassword },
          'get_change_account_rights_by_admin',
          { u: targetUsername, r: targetAcountRight, a: adminUserId, ap: adminPassword }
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
