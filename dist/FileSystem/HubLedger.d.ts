import type { Model } from '../Models/Model';
import { type HubAnswer, type NodeParent, type NodeRelation } from './HubAnswer';
/**
 * What this program sent to the hub that writes, kept a while with a proof of what that hub did: used once, when
 * another hub of the pair takes over (HubConnection.recover).
 *
 * A hub that takes over has what the one before it wrote in its database, which is not all it answered (a hub killed
 * loses its last half second), and may have what it never answered. What a request did cannot be told from the models:
 * a value another program put back, a push whose item another program took out, look as if the hub had never got them.
 * So each request that changes something ends with a receipt: a value made for it, or one of an earlier request that
 * takes the number of this one. The hub writes its database by rounds, each with every change made before it: the
 * receipt found on the new hub says that the whole request is there, not found that it was lost.
 *
 * The hub writes a value as it is when it is written, not as it was when the round began: a value that waits to be
 * written and takes the number of a request still running would be there without the changes of that request. So a
 * receipt serves again after REUSE only, and a request that finds none makes its own: its presence is the proof.
 * There are as many as requests in REUSE.
 *
 * No model refers to a receipt. The round writes with a model the new ones it refers to: a new receipt put in a list
 * that a request before had changed was written with that list by the round that was running, without the changes of
 * its own request. And the garbage collector of the hub keeps what a session made and nothing links for as long as the
 * session lives, but frees after two collections (one an hour by default) what was linked, then taken out: the receipt
 * was nowhere when it was written again, and what the hub had was counted as lost and made a second time.
 *
 * The answer gives the id of a new receipt. For the request that is never answered (there is one at most) a list, of
 * the ledger too, takes the ids of the models it creates and of a marker made just before the receipt: the hub gives
 * the ids in order, so the receipt is one of the next ones (NEAR: other programs create models at the same time), the
 * one that holds the number. The numbers start anywhere, no other program has the same.
 *
 * That list links the models it names, and the next request takes them out: the hub then frees them after two
 * collections, as it does what was linked once. A list too large for one request is written after the ones that make its
 * items: those models are put in lists of their own (holds, one per request, which serve again) until what holds them
 * is written, else the hub had freed them when the list named them at last, and left them out of it.
 *
 * A round of more than 500 models (of all the programs together) is written in several blocks, the new models first:
 * killed in between, the hub has receipts and not the changes. The list is one of the changed models, written last: a
 * receipt there made after what the list names tells it, or one there when an earlier one is not (cutShort).
 */
/** a receipt serves again after that long (ms): several rounds of the hub (one every 500 ms) */
export declare const REUSE = 5000;
/** what a request wrote in a list, a value or the attributes of a model the hub had */
export interface Wrote {
    model: Model;
    /** added to a value (I) */
    added?: number;
    /** the value it gave, with what the program knew */
    value?: number;
    /** the changes of a list, as made */
    ops?: {
        op: 'A' | 'X' | 'S';
        item?: Model;
        items?: Model[];
        removed?: number;
    }[];
    /** the list, or the model with attributes, as written whole */
    items?: Model[];
    attributes?: {
        [name: string]: Model;
    };
}
/** a request that changed something */
export interface Sent {
    /** its number, written in its receipt */
    number: number;
    /** the id of its receipt; undefined for one it makes (fresh), until it is answered */
    receipt?: number;
    fresh: boolean;
    /** the marker made just before its receipt, once answered */
    marker?: number;
    /** the list that names the models it created, in the order of created, then the marker of its fresh receipt */
    list?: number;
    /** when it left, then when it was answered */
    at: number;
    answered: boolean;
    created: Model[];
    /** the ones of created that had nothing then: empty on the hub is what was written */
    bare: Set<Model>;
    taken: Model[];
    /** a connection went on with what the hub that took over lost of it (HubConnection.recover) */
    recovered?: boolean;
    wrote: Wrote[];
    /** the request with changes it is, counted by the connection (HubConnection.batches) */
    batch: number;
    nodeOps: unknown[];
    /** the commands of the program it carried (send()) */
    commands: string;
    /** what holds some of the models made so far waits for a next request (the batch was full) */
    partial?: boolean;
    /** it waits: written, and nothing of it left */
    never?: boolean;
}
/** 'made': the new hub has it; 'lost': it has not; 'unknown': it cannot be told */
export type Fate = 'made' | 'lost' | 'unknown';
/** what the hub that took over gave of the ledger: the receipts (id -> number), and the items of the list */
export interface Told {
    receipts: Map<number, number>;
    items?: number[];
    /** the account of this program reads what another session made; false: rights limited to some contexts */
    readable: boolean;
}
export declare class HubLedger {
    /** the requests of the window, the oldest first */
    sent: Sent[];
    /** the last request forgotten (Sent.batch): the hub has it, and the ones before it */
    past: number;
    /** the receipts, the one used first at the start */
    private free;
    private list;
    private listComing;
    /** the lists of the models made whose holder is not written yet, the ones that serve again, the one being made */
    private holds;
    private emptied;
    private holdComing;
    private readonly coming;
    private readonly markers;
    private count;
    /** the ids belong to a session of a hub: a new one makes its own */
    reset(): void;
    /** the next request can be told of, answered or not */
    ready(): boolean;
    /** the command that makes the list ('' when it is there) */
    supply(newTmp: () => number): string;
    /** the answer gives the id of a receipt or of the list: true, it is no model of the program */
    made(tmp: number, id: number): boolean;
    /** a request leaves: its record, and the commands of its receipt, to put after everything else it carries */
    sending(what: Pick<Sent, 'created' | 'bare' | 'taken' | 'wrote' | 'batch' | 'nodeOps' | 'commands' | 'partial'>, newTmp: () => number): {
        sent: Sent;
        text: string;
    };
    /** a request written that could not leave, before its receipt: lost for sure if another hub takes over meanwhile */
    waiting(what: Pick<Sent, 'created' | 'bare' | 'taken' | 'wrote' | 'batch' | 'nodeOps' | 'commands' | 'partial'>): Sent;
    /** the hub refused the request: it did nothing, or it cannot be asked again */
    dropped(sent: Sent): void;
    /** the requests of a connection to the same hub that closed: this one is asked about them */
    adopt(other: HubLedger): void;
    /** the requests answered before that date are of no use anymore */
    forget(before: number): void;
    /** the last requests carried at least that many models */
    inSeveralBlocks(models: number): boolean;
    /** the receipts whose id is known, to ask to the hub that took over */
    receipts(): number[];
    /** the request never answered, when the list is needed to tell what became of it (or the ids it gave) */
    asksList(): Sent | undefined;
    /** the list to ask, and the one the last requests wrote */
    asked(): number | undefined;
    /**
     * the hub was killed between two blocks of a round, for sure: it has a receipt made with a change of the list that it
     * does not have (the ids grow), or made after the one of a request answered that it does not have (the list is new
     * itself at the start of a session, written first too)
     */
    cutShort(items: number[] | undefined, fates: Map<Sent, Fate>): boolean;
    /**
     * the requests the hub ran while it wrote its last round: the list, written late, names them, their receipts are not
     * there (they were for the next round). It has a part of what they changed
     */
    during(items: number[] | undefined, fates: Map<Sent, Fate>): Set<Sent>;
    /**
     * where the receipt a request never answered made may be, by the marker in the list; the list may be the one of an
     * earlier request: the receipt is the one that holds its number (fates)
     */
    freshReceipts(sent: Sent, items: number[] | undefined): number[];
    /** what became of each request; ids: the ones of the models of the request never answered, when it was made */
    fates(told: Told): {
        fates: Map<Sent, Fate>;
        ids: Map<Sent, number[]>;
    };
}
/** the commands of a text, one by one (as HubCommands.textCommands reads them) */
export declare function commandsOf(text: string): string[][];
export declare function changesSomething(text: string): boolean;
/**
 * The commands of a request to send again to the hub that took over. made: the hub has what they changed, only what
 * they asked is sent again (a B too: its answer is waited for, and a value given twice for a date is one value)
 */
export declare function commandsToSend(text: string, made: boolean, answered: boolean): string[][];
/** the ids a command names, and the command with others in their place */
export declare function idsOf(command: string[]): number[];
export declare function withIds(command: string[], idOf: (id: number) => number): string;
/** an answer read without touching the models of the program */
export interface Read {
    session?: string;
    /** the values and texts, and the ids of the items of the lists, by id */
    values: Map<number, any>;
    lists: Map<number, number[]>;
    /** the ids given for the temporary ones */
    ids: Map<number, number>;
    /** the models that have something: a value, items, attributes */
    filled: Set<number>;
    /** the loads answered: the id, 0 when the hub did not give the model */
    loads: Map<number, number>;
    /** the ids of the attributes */
    attributes: Map<number, {
        [name: string]: number;
    }>;
    /** the nodes of a graph, when they are asked as such, and the ids of the static ids asked (J) */
    nodes: Map<number, ReadNode>;
    found: number[][];
    /** the branches the hub has the same (H) */
    same: Set<number>;
}
/** a node of a graph, by ids */
export interface ReadNode {
    info: number;
    element: number;
    contexts: number[];
    parents: NodeParent[];
    relations: NodeRelation[];
    /** these relations are all that is known of it (M), with info and element when not 0 */
    partial?: boolean;
}
/** reads a binary or JSON answer aside; undefined for the JavaScript of a hub that answers with it */
export declare function readAside(answer: HubAnswer): Read | undefined;
