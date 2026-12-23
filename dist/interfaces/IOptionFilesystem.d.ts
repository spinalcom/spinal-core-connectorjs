import type { IHubTlsOptions } from '../Utils/hubTls';
/**
 * what spinalCore.connect / connectWithSessionId take besides the url
 * @export
 * @interface IConnectOptions
 */
export interface IConnectOptions {
    /** Node : the client certificate, its key and the authorities of the hub, as PEM files (else FileSystem.tls) */
    tls?: IHubTlsOptions;
}
/**
 * @export
 * @interface IOptionFileSystem
 */
export interface IOptionFileSystem {
    protocol: string;
    url: string;
    port?: string | number;
    userid?: string | number;
    password?: string;
    sessionId?: number;
    home_dir: string;
    accessToken?: string;
    tls?: IHubTlsOptions;
}
/**
 * @export
 * @interface IOptionFileSystemWithUser
 */
export interface IOptionFileSystemWithUser {
    protocol: string;
    url: string;
    port?: string | number;
    userid: string | number;
    password: string;
    home_dir: string;
    accessToken?: string;
    tls?: IHubTlsOptions;
}
/**
 * @export
 * @interface IOptionFileSystemWithSessionId
 */
export interface IOptionFileSystemWithSessionId {
    protocol: string;
    url: string;
    port?: string | number;
    sessionId: number;
    home_dir: string;
    accessToken?: string;
    tls?: IHubTlsOptions;
}
