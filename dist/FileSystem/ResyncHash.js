"use strict";
/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BranchWalk = exports.Record = exports.sameHash = void 0;
exports.murmur3_x86_128 = murmur3_x86_128;
exports.hashHex = hashHex;
exports.ownHash = ownHash;
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
/** MurmurHash3_x86_128 of bytes[0, len), seed 0, into out */
function murmur3_x86_128(bytes, len, out = new Uint32Array(4), seed = 0) {
    const c1 = 0x239b961b, c2 = 0xab0e9789, c3 = 0x38b34ae5, c4 = 0xa1e38b93;
    let h1 = seed | 0, h2 = seed | 0, h3 = seed | 0, h4 = seed | 0;
    const nblocks = len >>> 4;
    const rotl = (x, r) => (x << r) | (x >>> (32 - r));
    const load = (p) => bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24);
    for (let i = 0; i < nblocks; i++) {
        const p = i << 4;
        let k1 = load(p), k2 = load(p + 4), k3 = load(p + 8), k4 = load(p + 12);
        k1 = Math.imul(k1, c1);
        k1 = rotl(k1, 15);
        k1 = Math.imul(k1, c2);
        h1 ^= k1;
        h1 = rotl(h1, 19);
        h1 = (h1 + h2) | 0;
        h1 = (Math.imul(h1, 5) + 0x561ccd1b) | 0;
        k2 = Math.imul(k2, c2);
        k2 = rotl(k2, 16);
        k2 = Math.imul(k2, c3);
        h2 ^= k2;
        h2 = rotl(h2, 17);
        h2 = (h2 + h3) | 0;
        h2 = (Math.imul(h2, 5) + 0x0bcaa747) | 0;
        k3 = Math.imul(k3, c3);
        k3 = rotl(k3, 17);
        k3 = Math.imul(k3, c4);
        h3 ^= k3;
        h3 = rotl(h3, 15);
        h3 = (h3 + h4) | 0;
        h3 = (Math.imul(h3, 5) + 0x96cd1c35) | 0;
        k4 = Math.imul(k4, c4);
        k4 = rotl(k4, 18);
        k4 = Math.imul(k4, c1);
        h4 ^= k4;
        h4 = rotl(h4, 13);
        h4 = (h4 + h1) | 0;
        h4 = (Math.imul(h4, 5) + 0x32ac3b17) | 0;
    }
    const t = nblocks << 4;
    let k1 = 0, k2 = 0, k3 = 0, k4 = 0;
    switch (len & 15) {
        case 15: k4 ^= bytes[t + 14] << 16; // falls through
        case 14: k4 ^= bytes[t + 13] << 8; // falls through
        case 13:
            k4 ^= bytes[t + 12];
            k4 = Math.imul(k4, c4);
            k4 = rotl(k4, 18);
            k4 = Math.imul(k4, c1);
            h4 ^= k4; // falls through
        case 12: k3 ^= bytes[t + 11] << 24; // falls through
        case 11: k3 ^= bytes[t + 10] << 16; // falls through
        case 10: k3 ^= bytes[t + 9] << 8; // falls through
        case 9:
            k3 ^= bytes[t + 8];
            k3 = Math.imul(k3, c3);
            k3 = rotl(k3, 17);
            k3 = Math.imul(k3, c4);
            h3 ^= k3; // falls through
        case 8: k2 ^= bytes[t + 7] << 24; // falls through
        case 7: k2 ^= bytes[t + 6] << 16; // falls through
        case 6: k2 ^= bytes[t + 5] << 8; // falls through
        case 5:
            k2 ^= bytes[t + 4];
            k2 = Math.imul(k2, c2);
            k2 = rotl(k2, 16);
            k2 = Math.imul(k2, c3);
            h2 ^= k2; // falls through
        case 4: k1 ^= bytes[t + 3] << 24; // falls through
        case 3: k1 ^= bytes[t + 2] << 16; // falls through
        case 2: k1 ^= bytes[t + 1] << 8; // falls through
        case 1:
            k1 ^= bytes[t];
            k1 = Math.imul(k1, c1);
            k1 = rotl(k1, 15);
            k1 = Math.imul(k1, c2);
            h1 ^= k1;
    }
    h1 ^= len;
    h2 ^= len;
    h3 ^= len;
    h4 ^= len;
    h1 = (h1 + h2) | 0;
    h1 = (h1 + h3) | 0;
    h1 = (h1 + h4) | 0;
    h2 = (h2 + h1) | 0;
    h3 = (h3 + h1) | 0;
    h4 = (h4 + h1) | 0;
    h1 = fmix(h1);
    h2 = fmix(h2);
    h3 = fmix(h3);
    h4 = fmix(h4);
    h1 = (h1 + h2) | 0;
    h1 = (h1 + h3) | 0;
    h1 = (h1 + h4) | 0;
    h2 = (h2 + h1) | 0;
    h3 = (h3 + h1) | 0;
    h4 = (h4 + h1) | 0;
    out[0] = h1;
    out[1] = h2;
    out[2] = h3;
    out[3] = h4;
    return out;
}
function fmix(h) {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h;
}
/** 32 hex digits: h1 to h4, 8 digits each (as the hub reads it) */
function hashHex(h) {
    let s = '';
    for (let i = 0; i < 4; i++)
        s += (h[i] >>> 0).toString(16).padStart(8, '0');
    return s;
}
const sameHash = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
exports.sameHash = sameHash;
/** a growing little-endian buffer for the records */
class Record {
    constructor() {
        this.bytes = new Uint8Array(256);
        this.view = new DataView(this.bytes.buffer);
        this.len = 0;
    }
    room(n) {
        if (this.len + n <= this.bytes.length)
            return;
        let size = this.bytes.length * 2;
        while (size < this.len + n)
            size *= 2;
        const bigger = new Uint8Array(size);
        bigger.set(this.bytes.subarray(0, this.len));
        this.bytes = bigger;
        this.view = new DataView(bigger.buffer);
    }
    u8(v) {
        this.room(1);
        this.bytes[this.len++] = v;
    }
    u32(v) {
        this.room(4);
        this.view.setUint32(this.len, v >>> 0, true);
        this.len += 4;
    }
    u64(v) {
        this.room(8);
        const ok = typeof v === 'number' && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
        this.view.setUint32(this.len, ok ? v % 0x100000000 : 0, true);
        this.view.setUint32(this.len + 4, ok ? Math.floor(v / 0x100000000) : 0, true);
        this.len += 8;
    }
    f64(v) {
        this.room(8);
        if (Number.isNaN(v)) {
            this.view.setUint32(this.len, 0, true);
            this.view.setUint32(this.len + 4, 0x7ff80000, true);
        }
        else
            this.view.setFloat64(this.len, v === 0 ? 0 : v, true);
        this.len += 8;
    }
    text(s) {
        var _a;
        // the UTF-8 bytes, their length first
        this.room(4 + s.length * 3);
        const at = this.len;
        this.len += 4;
        let n;
        if (enc !== null)
            n = (_a = enc.encodeInto(s, this.bytes.subarray(this.len)).written) !== null && _a !== void 0 ? _a : 0;
        else {
            const b = Buffer.from(s, 'utf8');
            this.bytes.set(b, this.len);
            n = b.length;
        }
        this.view.setUint32(at, n, true);
        this.len += n;
    }
    hash(h) {
        for (let i = 0; i < 4; i++)
            this.u32(h[i]);
    }
}
exports.Record = Record;
const OPAQUE = 0;
/** the kind of a model and its children (in order), as the hub reads it; OPAQUE when its id stands for it */
function kindOf(model, children) {
    if ((model.constructor && model.constructor._constructorName) === 'User')
        return OPAQUE;
    // a node of a graph as one model of the hub (SpinalHub 4.7.0 alpha, spinal-core-connectorjs/graph): its links are
    // its value, info its one child
    if (typeof model._node_record === 'function') {
        if (model.info != null)
            children.push(model.info);
        return 0x4e; // N
    }
    if ('_data' in model) {
        const v = model._data;
        if (typeof v === 'number')
            return 0x56; // V
        if (typeof v === 'string')
            return 0x53; // S
        if (typeof v === 'boolean')
            return 0x42; // B
        return OPAQUE; // typed arrays
    }
    if (typeof model.set_or_push === 'function') {
        for (let i = 0; i < model.length; i++)
            children.push(model[i]);
        return 0x4c; // L
    }
    if (model.data !== null && typeof model.data === 'object' && typeof model.load === 'function')
        return 0x50; // P
    if (!(model._attribute_names instanceof Array))
        return OPAQUE;
    for (const name of model._attribute_names)
        children.push(model[name]);
    return 0x41; // A
}
function writeValue(rec, kind, model) {
    rec.u8(kind);
    switch (kind) {
        case 0x56:
            rec.f64(model._data);
            break;
        case 0x53:
            rec.text(model._data);
            break;
        case 0x42:
            rec.u8(model._data ? 1 : 0);
            break;
        case 0x50: {
            const target = model.data.model != null ? model.data.model._server_id : model.data.value;
            rec.u64(typeof target === 'number' ? target : 0);
            break;
        }
        case 0x4c:
            rec.u32(model.length);
            break;
        case 0x41:
            rec.u32(model._attribute_names.length);
            for (const name of model._attribute_names)
                rec.text(name);
            break;
        case 0x4e:
            // the element, the contexts, the parents and the relations, written by the node (GraphNode._node_record)
            model._node_record(rec);
            break;
    }
}
const idOf = (m) => (m != null && typeof m._server_id === 'number' ? m._server_id : 0);
/**
 * The walk of the branches of roots: the hash of each model, the models in the order walked, and the branches worth
 * sending a hash for (the root and every model holding at least minBranch models).
 */
class BranchWalk {
    /**
     * chunks: the lists holding at least 2 minBranch models are also cut in chunks of consecutive items holding about
     * minBranch models each (SpinalHub 4.5.0, "resync-chunks"): one item that differs no longer makes the whole list differ
     */
    constructor(minBranch = 32, chunks = false) {
        this.minBranch = minBranch;
        this.chunks = chunks;
        /** by server id: index in models */
        this.indexOf = new Map();
        /** the models walked, in order */
        this.models = [];
        /** hashes[4 i .. 4 i + 3]: the hash of models[i]; own: the hash of its value and the ids of its children */
        this.hashes = new Uint32Array(1024);
        this.own = new Uint32Array(1024);
        /** models[i] is opaque (always sent) */
        this.opaque = [];
        /** the branches: index of their root in models, and the end of the range of the models walked in them; the chunks */
        this.branches = [];
        this.rec = new Record();
        this.tmp = new Uint32Array(4);
    }
    hashOf(index) {
        return this.hashes.subarray(4 * index, 4 * index + 4);
    }
    ownOf(index) {
        return this.own.subarray(4 * index, 4 * index + 4);
    }
    /** walks root (once: a model already walked keeps its hash); returns its index */
    walk(root) {
        const known = this.indexOf.get(idOf(root));
        if (known !== undefined)
            return known;
        const onWay = new Set();
        const stack = [];
        const enter = (model) => {
            const children = [];
            const kind = kindOf(model, children);
            const index = this.models.length;
            this.models.push(model);
            this.opaque.push(kind === OPAQUE);
            this.indexOf.set(idOf(model), index);
            const starts = this.chunks && kind === 0x4c && children.length > 1 ? [] : null;
            stack.push({ model, kind, children: kind === OPAQUE ? [] : children, next: 0, index, starts });
            onWay.add(idOf(model));
        };
        const rootIndex = this.models.length;
        enter(root);
        while (stack.length > 0) {
            const top = stack[stack.length - 1];
            if (top.next < top.children.length) {
                if (top.starts !== null)
                    top.starts.push(this.models.length);
                const child = top.children[top.next++];
                const id = idOf(child);
                if (child != null && id !== 0 && !this.indexOf.has(id) && !onWay.has(id))
                    enter(child);
                continue;
            }
            const rec = this.rec;
            rec.len = 0;
            if (top.kind === OPAQUE) {
                rec.u8(0x4f); // O
                rec.u64(idOf(top.model));
            }
            else {
                writeValue(rec, top.kind, top.model);
                for (const child of top.children)
                    rec.u64(idOf(child));
            }
            this.grow(top.index);
            murmur3_x86_128(rec.bytes, rec.len, this.tmp);
            this.own.set(this.tmp, 4 * top.index);
            if (top.kind !== OPAQUE)
                for (const child of top.children) {
                    const at = child != null ? this.indexOf.get(idOf(child)) : undefined;
                    // a child on the way (a cycle) has no hash yet: zero
                    if (at === undefined || onWay.has(idOf(child)))
                        rec.hash(ZERO);
                    else
                        rec.hash(this.hashOf(at));
                }
            murmur3_x86_128(rec.bytes, rec.len, this.tmp);
            this.hashes.set(this.tmp, 4 * top.index);
            const end = this.models.length;
            if (top.starts !== null && end - top.index > 2 * this.minBranch)
                this.cut(top, end, onWay);
            if (top.index === rootIndex || end - top.index >= this.minBranch)
                this.branches.push({ index: top.index, end });
            onWay.delete(idOf(top.model));
            stack.pop();
        }
        return rootIndex;
    }
    /**
     * the chunks of the list of frame top: consecutive items until they hold minBranch models; an item that is a branch
     * by itself is not a chunk alone. The hash of a chunk is the hash of its record: K start:u32 count:u32, the id of
     * each item, then the hash of each item (zero for one on the way to the list)
     */
    cut(top, end, onWay) {
        const starts = top.starts;
        starts.push(end);
        const items = top.children;
        let first = 0;
        for (let k = 0; k < items.length; k++) {
            const held = starts[k + 1] - starts[first];
            if (held < this.minBranch && k < items.length - 1)
                continue;
            const count = k - first + 1;
            if (held > 0 && !(count === 1 && held >= this.minBranch)) {
                const rec = this.rec;
                rec.len = 0;
                rec.u8(0x4b); // K
                rec.u32(first);
                rec.u32(count);
                for (let i = first; i <= k; i++)
                    rec.u64(idOf(items[i]));
                for (let i = first; i <= k; i++) {
                    const child = items[i];
                    const at = child != null ? this.indexOf.get(idOf(child)) : undefined;
                    if (at === undefined || onWay.has(idOf(child)))
                        rec.hash(ZERO);
                    else
                        rec.hash(this.hashOf(at));
                }
                const hash = murmur3_x86_128(rec.bytes, rec.len, new Uint32Array(4));
                this.branches.push({ index: starts[first], end: starts[k + 1], list: top.index, start: first, count, hash });
            }
            first = k + 1;
        }
    }
    grow(index) {
        if (4 * index + 4 <= this.hashes.length)
            return;
        let size = this.hashes.length * 2;
        while (size < 4 * index + 4)
            size *= 2;
        const h = new Uint32Array(size);
        h.set(this.hashes);
        this.hashes = h;
        const o = new Uint32Array(size);
        o.set(this.own);
        this.own = o;
    }
}
exports.BranchWalk = BranchWalk;
const ZERO = new Uint32Array(4);
const ownRec = new Record();
/** the hash of what model holds itself (its value and the ids of its children), undefined for an opaque one */
function ownHash(model, out = new Uint32Array(4)) {
    const children = [];
    const kind = kindOf(model, children);
    if (kind === OPAQUE)
        return undefined;
    ownRec.len = 0;
    writeValue(ownRec, kind, model);
    for (const child of children)
        ownRec.u64(idOf(child));
    return murmur3_x86_128(ownRec.bytes, ownRec.len, out);
}
//# sourceMappingURL=ResyncHash.js.map