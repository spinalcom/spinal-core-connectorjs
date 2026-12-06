import type { Model } from '../Models/Model';
/**
 * The hashes of the branches of a model, as SpinalHub computes them (SpinalHub docs/feature-resync-hashes.md): the
 * resync can then ask the hub to load a model only where it differs. A hash is MurmurHash3_x86_128 (seed 0) of the
 * record of a model: its kind and value, the id of each child, then the hash of each child. Walked from a root, depth
 * first, in the order of the children, each model once, not through pointers. A model whose value the hub writes for
 * each session in its own way (a typed array, a user) is opaque: its id stands for it, it is always sent.
 */
export declare type Hash = Uint32Array;
/** MurmurHash3_x86_128 of bytes[0, len), seed 0, into out */
export declare function murmur3_x86_128(bytes: Uint8Array, len: number, out?: Hash, seed?: number): Hash;
/** 32 hex digits: h1 to h4, 8 digits each (as the hub reads it) */
export declare function hashHex(h: Hash): string;
export declare const sameHash: (a: Hash, b: Hash) => boolean;
/**
 * The walk of the branches of roots: the hash of each model, the models in the order walked, and the branches worth
 * sending a hash for (the root and every model holding at least minBranch models).
 */
export declare class BranchWalk {
    private readonly minBranch;
    /** by server id: index in models */
    readonly indexOf: Map<number, number>;
    /** the models walked, in order */
    readonly models: Model[];
    /** hashes[4 i .. 4 i + 3]: the hash of models[i]; own: the hash of its value and the ids of its children */
    hashes: Uint32Array;
    own: Uint32Array;
    /** models[i] is opaque (always sent) */
    opaque: boolean[];
    /** the branches: index of their root in models, and the end of the range of the models walked in them */
    readonly branches: {
        index: number;
        end: number;
    }[];
    private readonly rec;
    private readonly tmp;
    constructor(minBranch?: number);
    hashOf(index: number): Hash;
    ownOf(index: number): Hash;
    /** walks root (once: a model already walked keeps its hash); returns its index */
    walk(root: Model): number;
    private grow;
}
/** the hash of what model holds itself (its value and the ids of its children), undefined for an opaque one */
export declare function ownHash(model: Model, out?: Hash): Hash | undefined;
