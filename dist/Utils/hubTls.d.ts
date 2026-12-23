/** PEM files (paths) for the HTTPS connections to the hub (Node) */
export interface IHubTlsOptions {
    /** the client certificate, then its intermediates */
    cert?: string;
    /** the private key of the client certificate */
    key?: string;
    /** the authorities the certificate of the hub is checked against, instead of the ones of the system */
    ca?: string;
    /** the passphrase of the key, if it has one */
    passphrase?: string;
}
/**
 * The TLS files of a connection : its own (spinalCore.connect), else FileSystem.tls, else SPINAL_TLS_CERT,
 * SPINAL_TLS_KEY, SPINAL_TLS_CA (and SPINAL_TLS_PASSPHRASE). Undefined when none is given.
 */
export declare function effectiveTls(own?: IHubTlsOptions, global?: IHubTlsOptions): IHubTlsOptions | undefined;
/**
 * The https.Agent for a request to the hub (Node) : keep-alive, with the client certificate and the authorities of
 * these TLS files when given. Undefined in a browser.
 */
export declare function hubHttpsAgent(tls: IHubTlsOptions | undefined): any;
/** the keep-alive http.Agent of the requests to the hub (Node), undefined in a browser */
export declare function hubHttpAgent(): any;
/** forgets the agents built (tests) */
export declare function resetHubTls(): void;
