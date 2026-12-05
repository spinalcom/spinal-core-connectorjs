/**
 * The commands of a request in binary (application/x-spinal-commands) or JSON (application/json, for debugging):
 * SpinalHub 4.4.0 runs them as the text commands they stand for (SpinalHub docs/feature-answer-protocol.md,
 * "Requests"). The models write their changes with a CommandWriter (IFsData.w) when every hub taking the batch reads
 * them; the commands of the program (send(), text) are transcoded when the request leaves. A batch the hub did not
 * take is turned back into text (toText) : the retries are text, as before.
 */
/** what the connector writes its requests in, when the hub reads it */
export declare type RequestFormat = 'binary' | 'json' | 'text';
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
    private cre;
    private mod;
    private creJ;
    private modJ;
    private names;
    private named;
    private jsonSize;
    constructor(format: 'binary' | 'json');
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
    /** C id text, the data as in the text (typed arrays, other models) */
    raw(id: number, text: string): void;
    /**
     * The body of a request : the session, the creations, the changes, then the text commands of the program (send(),
     * the loads of a resync), and the end. Undefined when a command of the program is not well formed (a load of
     * "12abc"...) : the request goes in text, and the hub refuses it as before.
     */
    body(session: string, commands: string): Uint8Array | string | undefined;
    /** the creations and changes in the text (cre + mod) : a batch to send again is text */
    toText(): string;
}
/** the commands a CommandWriter wrote, in the text */
export declare function binaryToText(data: Uint8Array): string;
