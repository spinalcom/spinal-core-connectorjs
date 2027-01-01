/**
 * The commands of a request in binary (application/x-spinal-commands) or JSON (application/json, for debugging):
 * SpinalHub 4.4.0 runs them as the text commands they stand for (SpinalHub docs/feature-answer-protocol.md,
 * "Requests"). The models write their changes with a CommandWriter (IFsData.w) when every hub taking the batch reads
 * them; the commands of the program (send(), text) are transcoded when the request leaves. A batch the hub did not
 * take is turned back into text (toText) : the retries are text, as before.
 */
/** what the connector writes its requests in, when the hub reads it */
export type RequestFormat = 'binary' | 'json' | 'text';
/**
 * encodeURI, which throws on half of a surrogate pair (an emoji cut in two) : the half is sent as U+FFFD.
 * A throw here stopped every change after it, for good. The text of a Str in a request.
 */
export declare function encodeValue(str: string): string;
/**
 * The changes of a batch, written by the models (IFsData.w) : the creations, then the changes, as cre and mod
 * in the text. Written once, sent to each hub taking the batch with its session (body).
 */
export declare class CommandWriter {
    readonly format: 'binary' | 'json';
    readonly listOps: boolean;
    readonly addOp: boolean;
    private cre;
    private mod;
    private creJ;
    private modJ;
    private names;
    private named;
    private jsonSize;
    private fallbacks;
    private jsonFallbacks;
    private fallbackLists;
    private whole;
    /**
     * listOps: every hub taking the batch appends to a list and removes from it (A, X); addOp: adds to a value (I)
     * (SpinalHub 4.5.0, docs/feature-merge-ops.md)
     */
    constructor(format: 'binary' | 'json', listOps?: boolean, addOp?: boolean);
    /** the state of the batch, to take back what a model wrote when its write failed half-way (FileSystem._get_chan_data) */
    mark(): any;
    /** back to mark: the commands written since (a part of one made the batch malformed), the type names they defined */
    rollback(mark: any): void;
    /** bytes written so far (an estimate in JSON) : the budget of the batch */
    size(): number;
    private json;
    /** N tmp type */
    create(tmp: number, type: string): void;
    /** T id type (a model created with another type on the hub) */
    setType(id: number, type: string): void;
    val(id: number, value: number): void;
    str(id: number, value: string): void;
    bool(id: number, value: boolean): void;
    ptr(id: number, target: number): void;
    list(id: number, items: number[]): void;
    attrs(id: number, keys: string[], children: number[]): void;
    /**
     * A id items (append) or X id items (remove the first occurrence of each); whole: the items of the list now, given
     * with the first op of a list (null for the next ones: the whole list is written once)
     */
    listOp(op: 'A' | 'X', id: number, items: number[], whole: number[] | null): void;
    /** I id n: n added to the value on the hub; value: the value now */
    add(id: number, n: number, value: number): void;
    /** C id text, the data as in the text (typed arrays, other models) */
    raw(id: number, text: string): void;
    /**
     * The body of a request : the session, the creations, the changes, then the text commands of the program (send(),
     * the loads of a resync), and the end. Undefined when a command of the program is not well formed (a load of
     * "12abc"...) : the request goes in text, and the hub refuses it as before.
     */
    body(session: string, commands: string): Uint8Array | string | undefined;
    /** the lists this batch changes by pushes and removes (A, X), the ones and the attributes of models it writes whole */
    writtenLists(): number[];
    /** the values this batch adds to (I) */
    addedValues(): number[];
    /**
     * the creations and changes in the text (cre + mod) : a batch to send again is text. without: the lists and
     * the models left out (the others are written whole)
     */
    toText(without?: Set<number>): string;
}
/** the whole values (C) a request in text writes, the last one of each of the models asked for */
export declare function wholesIn(text: string, wanted: (id: number) => boolean): Map<number, string>;
/** the changes of a request written in text (a hub before 4.4.0) without the whole values (C) of the models left out */
export declare function textWithout(text: string, without: (id: number) => boolean): string;
/**
 * the commands a CommandWriter wrote, in the text; fallbacks: the whole values an A, X or I stands for, in order
 * (without them, the commands as they are); without: the lists and the models left out when they are written whole
 */
export declare function binaryToText(data: Uint8Array, fallbacks?: (string | number[])[], without?: Set<number>): string;
