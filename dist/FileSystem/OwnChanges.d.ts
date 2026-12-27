import type { Model } from '../Models/Model';
/** an item this program put in a list (out: took out of it), written in a request */
export interface Own {
    out: boolean;
    /** when it was written (ms), and which request with changes it was (HubConnection.batches) */
    at: number;
    batch: number;
}
/**
 * What this program put in a list and took out of it lately, that the hub may have lost when it restarts
 * (HubConnection.noteOwn). One note per item, the last: a list items go through all the time (the last hundred events)
 * holds no more than its items and the ones of the hub it lost, however long the hub is away.
 */
export declare class OwnChanges {
    /** in a request that left */
    readonly sent: Map<Model, Own>;
    /** not written yet: true, taken out. They come after what was sent */
    private readonly waiting;
    size(): number;
    note(item: Model, out: boolean): void;
    /** the last change of item here: true, taken out; undefined: none */
    last(item: Model): boolean | undefined;
    /** before: the notes of another connection on the same list, begun earlier (the last change of an item is the one here) */
    follow(before: OwnChanges): void;
    /** what waits is written in a request */
    leave(at: number, batch: number): void;
    /** the hub does not have that request (undefined: any of them): its changes wait again */
    lost(batch?: number): void;
    /** the ones the list of the hub (theirs) does not have wait again */
    lostUnless(theirs: Model[]): void;
    private waitAgain;
    /** takes away the ones sent the hub has for sure, and gives them */
    take(sure: (own: Own) => boolean): Map<Model, Own>;
    /**
     * Compared with the list of the hub (theirs) after a restart, mine being the one to have: what that one has was
     * written, a second restart may lose it still. It keeps its date: dated from now, a program whose hub restarts every
     * few seconds kept its changes for ever, and made them again over the ones others made since. What it does not have
     * is to be sent again, unless the list here does not have it either. undefined: nothing is left
     */
    compared(mine: Model[], theirs: Model[], batch: number): OwnChanges | undefined;
}
