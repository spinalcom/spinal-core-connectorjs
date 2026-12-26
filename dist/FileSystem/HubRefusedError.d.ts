/**
 * The hub answered, and refused: the account of the connection has no right to what was asked (the rights of the
 * hub, SpinalHub 4.8.0). Not the same as a path that is not there: nothing is created in its place, asking again gives
 * the same. A callback gets the text 'refused' in place of true (HUB_REFUSED).
 */
export declare class HubRefusedError extends Error {
    readonly code: string;
    constructor(message: string);
}
/** what the callback of a load gets as error when the hub refused it */
export declare const HUB_REFUSED = "refused";
/** the error of a load that failed, for the program that awaits it */
export declare function loadError(what: string, asked: string | number, error: unknown): Error;
