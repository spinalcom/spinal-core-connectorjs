import type { AxiosInstance } from 'axios';
/**
 * The hubs of a pair a connection may use (SpinalHub 4.8.0, docs/feature-replication.md of SpinalHub): one of them
 * writes, the others follow it and answer 503. The addresses are the ones the program was given
 * (spinalCore.connect with several, SPINAL_HUBS), completed with those the hub that writes announces (X-Spinal-Hubs).
 *
 * Nothing goes to another address: neither a session nor a password is sent to a hub that only another one than the
 * writer names, a request is not redirected, and an https connection takes no http address from a hub.
 */
/** where the requests of a connection go (FileSystem._protocol, _url, _port) */
export interface HubAddress {
    protocol: string;
    url: string;
    port: string;
}
/** what a hub answered to a request without session (HubList.look) */
export interface HubLook {
    address: HubAddress;
    /**
     * writer: it answers for its pair; other: it does not write (a follower, a hub that starts or lost its lease);
     * plain: a hub, or what stands in front of it, that names no pair; none: no answer, or the error of a proxy
     */
    kind: 'writer' | 'other' | 'plain' | 'none';
    term: number;
    /** other: the writer it names */
    writer?: string;
    error?: any;
}
/** the header of an answer, whatever holds the headers (axios, a plain object) */
export declare function headerOf(answer: any, name: string): string | undefined;
/**
 * the hub said it does not write (503): before the request ran, nothing of it was done (not_writer, a follower), or
 * after ('after': it may have been, and may be lost or not)
 */
export declare function notWriter(error: any): 'before' | 'after' | undefined;
/** the same address written another way (upper case, its default port) is the same hub */
export declare function addressKey(address: {
    protocol: string;
    url: string;
    port?: string | number;
}): string;
/** an address of a list: its protocol, host and port only (never the credentials it may hold) */
export declare function parseAddress(text: string): HubAddress | undefined;
export declare function addressText(address: HubAddress): string;
/**
 * The hubs of SPINAL_HUBS (Node): addresses separated by commas or spaces. They complete the address given to
 * spinalCore.connect when it is one of them; otherwise they are the hubs of another pair than the one the program
 * connects to, and its credentials do not go there.
 */
export declare function hubsFromEnv(first: HubAddress): string[];
export declare class HubList {
    readonly follows: boolean;
    /** the highest term seen: a hub that writes for a lower one was replaced */
    term: number;
    /** where the requests go */
    current: HubAddress;
    private readonly given;
    private readonly announced;
    private announcement;
    /** since when what the hubs say of their pair is not what was seen of it (apart) */
    private apartSince;
    private readonly said;
    /**
     * @param first the address of the connection
     * @param hubs the other addresses the program was given
     * @param follows false: one address only, whatever the hub announces (a page: its requests go to its own origin)
     */
    constructor(first: HubAddress, hubs: string[], follows: boolean);
    /** the hub is one of a pair that elects its writer */
    get paired(): boolean;
    /** there is another address to try */
    get several(): boolean;
    /** the program gave several addresses: which one writes is asked before the first request */
    get givenSeveral(): boolean;
    /** the addresses in use: the ones given first, then the ones the writer announced */
    all(): HubAddress[];
    has(address: {
        protocol: string;
        url: string;
        port?: string | number;
    }): boolean;
    /** the only address given: its requests go as they always did (redirections included) */
    get plain(): boolean;
    /** what an answer says of the pair; from: the hub that answered. ok: a hub that writes answered it */
    learn(answer: any, ok: boolean): void;
    private sayOnce;
    /** a hub that does not write names one: an address that is not of the list gets nothing */
    private named;
    /**
     * asks a hub whether it writes: a GET without session nor credentials, which changes nothing and logs nothing.
     * axios: an instance that adds none (HubConnection)
     */
    look(axios: AxiosInstance, address: HubAddress, path: string, timeout: number, signal?: AbortSignal, term?: number): Promise<HubLook>;
    /**
     * The hub that writes, asked to all of them at once: the highest term, never a term lower than one seen; the one in
     * use first when several answer for it (one hub behind two addresses). Hubs that name no pair (one hub only, or
     * replicated by hand): the one in use, else the first given that answers. apart: see apartFrom
     */
    writer(axios: AxiosInstance, path: string, timeout: number, apart: number, signal?: AbortSignal): Promise<HubAddress | undefined>;
    /**
     * No hub writes for the pair seen so far. A pair that changes its writer looks like this for some seconds, one that
     * is no more for ever. After a while:
     * - the hub in use answers as one without a pair, and none of the others says it is of one: it was started again
     *   alone, the program goes on with it
     * - every hub of the list answers, all of them for a term below the one seen: their pair was made again from the
     *   start. The one that writes is taken, three times later. A former writer that wakes up is not: it writes for a
     *   term below too, but the hub that took over from it knows the newer one, or gives no answer, and then none is taken
     */
    private apartFrom;
}
