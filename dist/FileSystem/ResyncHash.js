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
var __values = (this && this.__values) || function(o) {
    var s = typeof Symbol === "function" && Symbol.iterator, m = s && o[s], i = 0;
    if (m) return m.call(o);
    if (o && typeof o.length === "number") return {
        next: function () {
            if (o && i >= o.length) o = void 0;
            return { value: o && o[i++], done: !o };
        }
    };
    throw new TypeError(s ? "Object is not iterable." : "Symbol.iterator is not defined.");
};
exports.__esModule = true;
exports.ownHash = exports.BranchWalk = exports.sameHash = exports.hashHex = exports.murmur3_x86_128 = void 0;
var enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
/** MurmurHash3_x86_128 of bytes[0, len), seed 0, into out */
function murmur3_x86_128(bytes, len, out, seed) {
    if (out === void 0) { out = new Uint32Array(4); }
    if (seed === void 0) { seed = 0; }
    var c1 = 0x239b961b, c2 = 0xab0e9789, c3 = 0x38b34ae5, c4 = 0xa1e38b93;
    var h1 = seed | 0, h2 = seed | 0, h3 = seed | 0, h4 = seed | 0;
    var nblocks = len >>> 4;
    var rotl = function (x, r) { return (x << r) | (x >>> (32 - r)); };
    var load = function (p) { return bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24); };
    for (var i = 0; i < nblocks; i++) {
        var p = i << 4;
        var k1_1 = load(p), k2_1 = load(p + 4), k3_1 = load(p + 8), k4_1 = load(p + 12);
        k1_1 = Math.imul(k1_1, c1);
        k1_1 = rotl(k1_1, 15);
        k1_1 = Math.imul(k1_1, c2);
        h1 ^= k1_1;
        h1 = rotl(h1, 19);
        h1 = (h1 + h2) | 0;
        h1 = (Math.imul(h1, 5) + 0x561ccd1b) | 0;
        k2_1 = Math.imul(k2_1, c2);
        k2_1 = rotl(k2_1, 16);
        k2_1 = Math.imul(k2_1, c3);
        h2 ^= k2_1;
        h2 = rotl(h2, 17);
        h2 = (h2 + h3) | 0;
        h2 = (Math.imul(h2, 5) + 0x0bcaa747) | 0;
        k3_1 = Math.imul(k3_1, c3);
        k3_1 = rotl(k3_1, 17);
        k3_1 = Math.imul(k3_1, c4);
        h3 ^= k3_1;
        h3 = rotl(h3, 15);
        h3 = (h3 + h4) | 0;
        h3 = (Math.imul(h3, 5) + 0x96cd1c35) | 0;
        k4_1 = Math.imul(k4_1, c4);
        k4_1 = rotl(k4_1, 18);
        k4_1 = Math.imul(k4_1, c1);
        h4 ^= k4_1;
        h4 = rotl(h4, 13);
        h4 = (h4 + h1) | 0;
        h4 = (Math.imul(h4, 5) + 0x32ac3b17) | 0;
    }
    var t = nblocks << 4;
    var k1 = 0, k2 = 0, k3 = 0, k4 = 0;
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
exports.murmur3_x86_128 = murmur3_x86_128;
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
    var s = '';
    for (var i = 0; i < 4; i++)
        s += (h[i] >>> 0).toString(16).padStart(8, '0');
    return s;
}
exports.hashHex = hashHex;
var sameHash = function (a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]; };
exports.sameHash = sameHash;
/** a growing little-endian buffer for the records */
var Record = /** @class */ (function () {
    function Record() {
        this.bytes = new Uint8Array(256);
        this.view = new DataView(this.bytes.buffer);
        this.len = 0;
    }
    Record.prototype.room = function (n) {
        if (this.len + n <= this.bytes.length)
            return;
        var size = this.bytes.length * 2;
        while (size < this.len + n)
            size *= 2;
        var bigger = new Uint8Array(size);
        bigger.set(this.bytes.subarray(0, this.len));
        this.bytes = bigger;
        this.view = new DataView(bigger.buffer);
    };
    Record.prototype.u8 = function (v) {
        this.room(1);
        this.bytes[this.len++] = v;
    };
    Record.prototype.u32 = function (v) {
        this.room(4);
        this.view.setUint32(this.len, v >>> 0, true);
        this.len += 4;
    };
    Record.prototype.u64 = function (v) {
        this.room(8);
        var ok = typeof v === 'number' && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
        this.view.setUint32(this.len, ok ? v % 0x100000000 : 0, true);
        this.view.setUint32(this.len + 4, ok ? Math.floor(v / 0x100000000) : 0, true);
        this.len += 8;
    };
    Record.prototype.f64 = function (v) {
        this.room(8);
        if (Number.isNaN(v)) {
            this.view.setUint32(this.len, 0, true);
            this.view.setUint32(this.len + 4, 0x7ff80000, true);
        }
        else
            this.view.setFloat64(this.len, v === 0 ? 0 : v, true);
        this.len += 8;
    };
    Record.prototype.text = function (s) {
        var _a;
        // the UTF-8 bytes, their length first
        this.room(4 + s.length * 3);
        var at = this.len;
        this.len += 4;
        var n;
        if (enc !== null)
            n = (_a = enc.encodeInto(s, this.bytes.subarray(this.len)).written) !== null && _a !== void 0 ? _a : 0;
        else {
            var b = Buffer.from(s, 'utf8');
            this.bytes.set(b, this.len);
            n = b.length;
        }
        this.view.setUint32(at, n, true);
        this.len += n;
    };
    Record.prototype.hash = function (h) {
        for (var i = 0; i < 4; i++)
            this.u32(h[i]);
    };
    return Record;
}());
var OPAQUE = 0;
/** the kind of a model and its children (in order), as the hub reads it; OPAQUE when its id stands for it */
function kindOf(model, children) {
    var e_1, _a;
    if ((model.constructor && model.constructor._constructorName) === 'User')
        return OPAQUE;
    if ('_data' in model) {
        var v = model._data;
        if (typeof v === 'number')
            return 0x56; // V
        if (typeof v === 'string')
            return 0x53; // S
        if (typeof v === 'boolean')
            return 0x42; // B
        return OPAQUE; // typed arrays
    }
    if (typeof model.set_or_push === 'function') {
        for (var i = 0; i < model.length; i++)
            children.push(model[i]);
        return 0x4c; // L
    }
    if (model.data !== null && typeof model.data === 'object' && typeof model.load === 'function')
        return 0x50; // P
    if (!(model._attribute_names instanceof Array))
        return OPAQUE;
    try {
        for (var _b = __values(model._attribute_names), _c = _b.next(); !_c.done; _c = _b.next()) {
            var name_1 = _c.value;
            children.push(model[name_1]);
        }
    }
    catch (e_1_1) { e_1 = { error: e_1_1 }; }
    finally {
        try {
            if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
        }
        finally { if (e_1) throw e_1.error; }
    }
    return 0x41; // A
}
function writeValue(rec, kind, model) {
    var e_2, _a;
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
            var target = model.data.model != null ? model.data.model._server_id : model.data.value;
            rec.u64(typeof target === 'number' ? target : 0);
            break;
        }
        case 0x4c:
            rec.u32(model.length);
            break;
        case 0x41:
            rec.u32(model._attribute_names.length);
            try {
                for (var _b = __values(model._attribute_names), _c = _b.next(); !_c.done; _c = _b.next()) {
                    var name_2 = _c.value;
                    rec.text(name_2);
                }
            }
            catch (e_2_1) { e_2 = { error: e_2_1 }; }
            finally {
                try {
                    if (_c && !_c.done && (_a = _b["return"])) _a.call(_b);
                }
                finally { if (e_2) throw e_2.error; }
            }
            break;
    }
}
var idOf = function (m) { return (m != null && typeof m._server_id === 'number' ? m._server_id : 0); };
/**
 * The walk of the branches of roots: the hash of each model, the models in the order walked, and the branches worth
 * sending a hash for (the root and every model holding at least minBranch models).
 */
var BranchWalk = /** @class */ (function () {
    /**
     * chunks: the lists holding at least 2 minBranch models are also cut in chunks of consecutive items holding about
     * minBranch models each (SpinalHub 4.5.0, "resync-chunks"): one item that differs no longer makes the whole list differ
     */
    function BranchWalk(minBranch, chunks) {
        if (minBranch === void 0) { minBranch = 32; }
        if (chunks === void 0) { chunks = false; }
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
    BranchWalk.prototype.hashOf = function (index) {
        return this.hashes.subarray(4 * index, 4 * index + 4);
    };
    BranchWalk.prototype.ownOf = function (index) {
        return this.own.subarray(4 * index, 4 * index + 4);
    };
    /** walks root (once: a model already walked keeps its hash); returns its index */
    BranchWalk.prototype.walk = function (root) {
        var e_3, _a, e_4, _b;
        var _this = this;
        var known = this.indexOf.get(idOf(root));
        if (known !== undefined)
            return known;
        var onWay = new Set();
        var stack = [];
        var enter = function (model) {
            var children = [];
            var kind = kindOf(model, children);
            var index = _this.models.length;
            _this.models.push(model);
            _this.opaque.push(kind === OPAQUE);
            _this.indexOf.set(idOf(model), index);
            var starts = _this.chunks && kind === 0x4c && children.length > 1 ? [] : null;
            stack.push({ model: model, kind: kind, children: kind === OPAQUE ? [] : children, next: 0, index: index, starts: starts });
            onWay.add(idOf(model));
        };
        var rootIndex = this.models.length;
        enter(root);
        while (stack.length > 0) {
            var top_1 = stack[stack.length - 1];
            if (top_1.next < top_1.children.length) {
                if (top_1.starts !== null)
                    top_1.starts.push(this.models.length);
                var child = top_1.children[top_1.next++];
                var id = idOf(child);
                if (child != null && id !== 0 && !this.indexOf.has(id) && !onWay.has(id))
                    enter(child);
                continue;
            }
            var rec = this.rec;
            rec.len = 0;
            if (top_1.kind === OPAQUE) {
                rec.u8(0x4f); // O
                rec.u64(idOf(top_1.model));
            }
            else {
                writeValue(rec, top_1.kind, top_1.model);
                try {
                    for (var _c = (e_3 = void 0, __values(top_1.children)), _d = _c.next(); !_d.done; _d = _c.next()) {
                        var child = _d.value;
                        rec.u64(idOf(child));
                    }
                }
                catch (e_3_1) { e_3 = { error: e_3_1 }; }
                finally {
                    try {
                        if (_d && !_d.done && (_a = _c["return"])) _a.call(_c);
                    }
                    finally { if (e_3) throw e_3.error; }
                }
            }
            this.grow(top_1.index);
            murmur3_x86_128(rec.bytes, rec.len, this.tmp);
            this.own.set(this.tmp, 4 * top_1.index);
            if (top_1.kind !== OPAQUE)
                try {
                    for (var _e = (e_4 = void 0, __values(top_1.children)), _f = _e.next(); !_f.done; _f = _e.next()) {
                        var child = _f.value;
                        var at = child != null ? this.indexOf.get(idOf(child)) : undefined;
                        // a child on the way (a cycle) has no hash yet: zero
                        if (at === undefined || onWay.has(idOf(child)))
                            rec.hash(ZERO);
                        else
                            rec.hash(this.hashOf(at));
                    }
                }
                catch (e_4_1) { e_4 = { error: e_4_1 }; }
                finally {
                    try {
                        if (_f && !_f.done && (_b = _e["return"])) _b.call(_e);
                    }
                    finally { if (e_4) throw e_4.error; }
                }
            murmur3_x86_128(rec.bytes, rec.len, this.tmp);
            this.hashes.set(this.tmp, 4 * top_1.index);
            var end = this.models.length;
            if (top_1.starts !== null && end - top_1.index > 2 * this.minBranch)
                this.cut(top_1, end, onWay);
            if (top_1.index === rootIndex || end - top_1.index >= this.minBranch)
                this.branches.push({ index: top_1.index, end: end });
            onWay["delete"](idOf(top_1.model));
            stack.pop();
        }
        return rootIndex;
    };
    /**
     * the chunks of the list of frame top: consecutive items until they hold minBranch models; an item that is a branch
     * by itself is not a chunk alone. The hash of a chunk is the hash of its record: K start:u32 count:u32, the id of
     * each item, then the hash of each item (zero for one on the way to the list)
     */
    BranchWalk.prototype.cut = function (top, end, onWay) {
        var starts = top.starts;
        starts.push(end);
        var items = top.children;
        var first = 0;
        for (var k = 0; k < items.length; k++) {
            var held = starts[k + 1] - starts[first];
            if (held < this.minBranch && k < items.length - 1)
                continue;
            var count = k - first + 1;
            if (held > 0 && !(count === 1 && held >= this.minBranch)) {
                var rec = this.rec;
                rec.len = 0;
                rec.u8(0x4b); // K
                rec.u32(first);
                rec.u32(count);
                for (var i = first; i <= k; i++)
                    rec.u64(idOf(items[i]));
                for (var i = first; i <= k; i++) {
                    var child = items[i];
                    var at = child != null ? this.indexOf.get(idOf(child)) : undefined;
                    if (at === undefined || onWay.has(idOf(child)))
                        rec.hash(ZERO);
                    else
                        rec.hash(this.hashOf(at));
                }
                var hash = murmur3_x86_128(rec.bytes, rec.len, new Uint32Array(4));
                this.branches.push({ index: starts[first], end: starts[k + 1], list: top.index, start: first, count: count, hash: hash });
            }
            first = k + 1;
        }
    };
    BranchWalk.prototype.grow = function (index) {
        if (4 * index + 4 <= this.hashes.length)
            return;
        var size = this.hashes.length * 2;
        while (size < 4 * index + 4)
            size *= 2;
        var h = new Uint32Array(size);
        h.set(this.hashes);
        this.hashes = h;
        var o = new Uint32Array(size);
        o.set(this.own);
        this.own = o;
    };
    return BranchWalk;
}());
exports.BranchWalk = BranchWalk;
var ZERO = new Uint32Array(4);
var ownRec = new Record();
/** the hash of what model holds itself (its value and the ids of its children), undefined for an opaque one */
function ownHash(model, out) {
    var e_5, _a;
    if (out === void 0) { out = new Uint32Array(4); }
    var children = [];
    var kind = kindOf(model, children);
    if (kind === OPAQUE)
        return undefined;
    ownRec.len = 0;
    writeValue(ownRec, kind, model);
    try {
        for (var children_1 = __values(children), children_1_1 = children_1.next(); !children_1_1.done; children_1_1 = children_1.next()) {
            var child = children_1_1.value;
            ownRec.u64(idOf(child));
        }
    }
    catch (e_5_1) { e_5 = { error: e_5_1 }; }
    finally {
        try {
            if (children_1_1 && !children_1_1.done && (_a = children_1["return"])) _a.call(children_1);
        }
        finally { if (e_5) throw e_5.error; }
    }
    return murmur3_x86_128(ownRec.bytes, ownRec.len, out);
}
exports.ownHash = ownHash;
//# sourceMappingURL=ResyncHash.js.map