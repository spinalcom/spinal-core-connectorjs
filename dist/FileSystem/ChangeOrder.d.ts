import type { Model } from '../Models/Model';
/** the calls of an answer on a model, kept to be made later */
type Call = [method: string, args: any[]];
/** stands for a model whose values are dropped */
export declare const DROPPED: {
    set(): void;
    set_attr(): void;
    set_or_push(): void;
    trim(): void;
    _list_set(): void;
    _list_splice(): void;
};
/**
 * The order of the changes of a hub (SpinalHub 4.4.0, binary and JSON answers, docs/feature-answer-protocol.md of
 * SpinalHub, "Order of the changes"). The hub numbers each change of the client in the answer to its POST, and each
 * value of a push, in one order.
 *
 * A push brings the value a model has when the hub writes it: a local change that left before the push arrived could
 * reach the hub after that. Applied, the push put the old value back over the local change, and the hub, which then had
 * the change of the client, never sent it back: the program kept the old value until the next change of the model. So
 * while a model has a local change the hub has not answered yet, the value a push brings for it is kept aside; once the
 * change is answered, the value is applied if the hub wrote it after the change, else dropped.
 *
 * Without numbers (a hub before 4.4.0, or JavaScript answers) nothing changes: the values are applied at once.
 */
export declare class ChangeOrder {
    private readonly queued;
    private inFlight;
    private inFlightAt;
    private readonly answered;
    private readonly made;
    private readonly held;
    private readonly decisions;
    /** queued: a model changed locally that waits for a next request (in FileSystem._objects_to_send) */
    constructor(queued: (model: Model) => boolean);
    /** a request leaves with these models (and those of the attempts it sends again) */
    sending(taken: Model[]): void;
    /** the same for a request another connection of the program to the same hub sends */
    alsoSending(taken: Model[]): void;
    /**
     * the answer of the request with these models will not come: the values kept aside for them are asked again. Gives what
     * keeps each aside again, for a hub that cannot be asked
     */
    notAnswered(taken: Model[]): Map<Model, () => void>;
    /** the value kept aside for the model id, undefined when none is */
    asideValue(id: number): unknown;
    /** a push waits for this model */
    keepsAside(model: Model): boolean;
    /** the answer to a POST: the number of a change of this client */
    changeAnswered(id: number, order: number, model?: Model): void;
    /** a local change the hub has not answered yet: still queued, or in the request in flight */
    private pending;
    /** a push: the number of the value of model id that follows */
    pushed(id: number, order: number, model: Model | undefined): void;
    /** what the values of model id set in the answer being applied: the model, or what stands for it */
    values(id: number, model: any): any;
    /** the push applied: its decisions end with it */
    endPush(): void;
    /**
     * the answer to the request that carried taken is applied: their changes are answered. A value held for one of them
     * is applied (through apply) if the hub wrote it after the change
     */
    requestAnswered(taken: Model[], apply: (model: Model, calls: Call[]) => void): void;
    /** the values kept aside for these models are applied, those the hub wrote after their last change. waits: what changed since does */
    release(taken: Model[], apply: (model: Model, calls: Call[]) => void, waits?: boolean): void;
    /**
     * the number of the last change of model id the hub answered to this client, or of a push of the hub numbered after
     * it (undefined: none known)
     */
    answeredOrder(id: number | undefined): number | undefined;
    /** a new session: the numbers of the previous one say nothing anymore */
    reset(): void;
    /** models whose last answered change is remembered, at least (up to twice as many) */
    static keep: number;
    /** ms after which a request not answered no longer holds the values of its models */
    static wait: number;
}
export {};
