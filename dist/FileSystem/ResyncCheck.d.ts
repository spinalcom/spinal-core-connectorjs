import type { Model } from '../Models/Model';
import type { IResyncCheck } from '../interfaces/IConnectionStatus';
/**
 * The check mode of the resync hashes (FileSystem.resync_hashes = 'check'). Each model loaded back is asked with its
 * hashes (H, SpinalHub 4.4.0): the hub answers which branches it has the same, then loads the model in full, as
 * without the hashes. Once the load is applied, the models of those branches must be unchanged: one that changed is a
 * miss, a difference the hashes did not see. Nothing depends on the hashes yet: it measures what they would save and
 * proves they are right before they are used.
 */
export declare class ResyncCheck {
    readonly mode: 'check' | 'on';
    private readonly walk;
    private readonly loads;
    private readonly verdicts;
    private readonly changedHere;
    private readonly pushed;
    private readonly tmp;
    readonly result: IResyncCheck;
    /**
     * mode 'on': the hub does not send the branches it has the same (nothing to compare, only counted). chunks: the hub
     * hashes chunks of lists (SpinalHub 4.5.0, "resync-chunks"), the wide lists are sent in chunks
     */
    constructor(minBranch: number, mode?: 'check' | 'on', chunks?: boolean);
    /** the command loading root back with its hashes, for the callback cb */
    command(cb: number, root: Model): string;
    /** how the hub names a branch: its id, or list@start+count for a chunk */
    private key;
    private verdict;
    /** the answer of the hub: the branches of cb it has the same */
    same(cb: number, ids: number[]): void;
    /** the answer of the hub: the chunks of cb it has the same, [list, start, count] (after same, in the same answer) */
    sameChunks(cb: number, chunks: number[][]): void;
    /** a local change meanwhile */
    localChange(model: Model): void;
    /** a value another client changed, pushed meanwhile */
    pushedValue(id: number): void;
    /** the load of cb is applied: the models of the branches the hub had the same must be unchanged */
    loaded(cb: number): void;
    /** one line for the log */
    summary(): string;
}
