import { FileSystem } from './FileSystem/FileSystem';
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
export declare class SpinalUserManager {
    /** use the old GET routes (credentials in the URL) when the POST route is not reachable; false: never */
    static getFallback: boolean;
    private static warned;
    /** POST the command; the old GET route if the POST is refused by a proxy that does not know it */
    static _command(options: string | URL, post: string, body: {
        [key: string]: string | number;
    }, get: string, getParams: {
        [key: string]: string | number;
    }, headers?: {
        [key: string]: string;
    }): Promise<string>;
    /**
     * The connection whose session may authorize an admin command sent to `options`: `admin.fs`, else an open
     * connection to the same hub; only if the hub names admin-session and the connection has a session. Not the
     * session of another user than the admin given (`adminId`), when the connection knows its user.
     */
    static _admin_session(options: string | URL, admin?: SpinalAdminAuth): string | null;
    /** the connection talks to the hub the commands of `options` go to */
    static _same_hub(fs: FileSystem, options: string | URL): boolean;
    /**
     * An admin command: with the admin's session when it may be used (Authorization: Bearer), then with the admin's
     * credentials if the hub refuses it (401) and they are given; with the credentials only otherwise
     */
    static _admin_command(options: string | URL, post: string, body: {
        [key: string]: string | number;
    }, get: string, getParams: {
        [key: string]: string | number;
    }, admin?: SpinalAdminAuth): Promise<string>;
    private static _run;
    static get_user_id(options: string | URL, username: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    static get_admin_id(options: string | URL, adminName: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /**
     * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: `admin`
     * ({ adminId, adminPassword, fs }, see SpinalAdminAuth), after the callbacks so that the calls of before keep
     * working (pass undefined for the callbacks you don't use). Without `admin`, the session of an open connection to
     * the hub is used when the hub reads it (4.5.2, 4.6.2) and its user is an admin. The answer: "<id> <home folder>"
     */
    static new_account(options: string | URL, username: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void, admin?: SpinalAdminAuth): Promise<string>;
    static change_password(options: string | URL, user_id: string | number, password: string, newPassword: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    static delete_account(options: string | URL, userId: string | number, password: string, userNameToDelete: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /**
     * admin == 168 (admin). `admin`: the connection whose session may authorize the call (see SpinalAdminAuth); the
     * session of an open connection to the hub whose user is the admin is used by default on the hubs that read it
     */
    static change_password_by_admin(options: string | URL, targetUsername: string, targetPassword: string, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void, admin?: SpinalAdminAuth): Promise<string>;
    /** admin == 168 (admin). `admin`: see change_password_by_admin */
    static delete_account_by_admin(options: string | URL, targetUsername: string, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void, admin?: SpinalAdminAuth): Promise<string>;
    /**
     * admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub). `admin`: see
     * change_password_by_admin
     */
    static change_account_rights_by_admin(options: string | URL, targetUsername: string, targetAcountRight: string | number, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void, admin?: SpinalAdminAuth): Promise<string>;
    static _if_error(error_callback: (e: Error) => void, fun: string, response: Error): void;
}
