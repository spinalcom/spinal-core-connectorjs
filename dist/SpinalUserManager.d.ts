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
/**
 * Account commands of the hub. The user names and passwords go in the body of a POST (/api/..., hubs 4.0 and
 * later), never in the URL: a URL ends up in the logs of the proxies and of the browser. When the web server in
 * front of the hub does not forward the POST route yet (an old browser/http proxy answers 404 or 405), the command
 * falls back to the old GET route once per page, with a warning, as long as `SpinalUserManager.getFallback` is true.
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
    }): Promise<string>;
    private static _run;
    static get_user_id(options: string | URL, username: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    static get_admin_id(options: string | URL, adminName: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /**
     * Creates the account `username`. The hubs from 4.2.16 (4.5.1, 4.6.1) need an admin for it: give `admin`
     * ({ adminId, adminPassword }), after the callbacks so that the calls of before keep working (pass undefined for
     * the callbacks you don't use). The answer: "<id> <home folder>"
     */
    static new_account(options: string | URL, username: string, password: string, success_callback?: (response: string) => void, error_callback?: () => void, admin?: SpinalAdminAuth): Promise<string>;
    static change_password(options: string | URL, user_id: string | number, password: string, newPassword: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    static delete_account(options: string | URL, userId: string | number, password: string, userNameToDelete: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /** admin == 168 (admin) */
    static change_password_by_admin(options: string | URL, targetUsername: string, targetPassword: string, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /** admin == 168 (admin) */
    static delete_account_by_admin(options: string | URL, targetUsername: string, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    /** admin == 168 (admin). The old GET route expects r= (the connector sent ri=, refused by the hub) */
    static change_account_rights_by_admin(options: string | URL, targetUsername: string, targetAcountRight: string | number, adminUserId: string | number, adminPassword: string, success_callback?: (response: string) => void, error_callback?: () => void): Promise<string>;
    static _if_error(error_callback: (e: Error) => void, fun: string, response: Error): void;
}
