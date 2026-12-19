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
var __read = (this && this.__read) || function (o, n) {
    var m = typeof Symbol === "function" && o[Symbol.iterator];
    if (!m) return o;
    var i = m.call(o), r, ar = [], e;
    try {
        while ((n === void 0 || n-- > 0) && !(r = i.next()).done) ar.push(r.value);
    }
    catch (error) { e = { error: error }; }
    finally {
        try {
            if (r && !r.done && (m = i["return"])) m.call(i);
        }
        finally { if (e) throw e.error; }
    }
    return ar;
};
exports.__esModule = true;
exports.binaryToText = exports.CommandWriter = exports.encodeValue = void 0;
var CODE = { s: 1, S: 2, U: 3, E: 4, l: 5, L: 6, r: 7, R: 8, T: 9, h: 10, N: 11 };
// arguments of the text commands, in order : n a number, s a word (as for the hub)
var ARGS = { V: 'ns', W: 'ns', Q: 'nns', G: 'nns', C: 'ns', N: 'ns', L: 'ns', U: 'ns', R: 'ns', T: 'ns', l: 'nn', r: 'nn', h: 'nnss', H: 'nns', s: 's', S: 'n', E: '' };
/**
 * encodeURI, which throws on half of a surrogate pair (an emoji cut in two) : the half is sent as U+FFFD.
 * A throw here stopped every change after it, for good. The text of a Str in a request.
 */
function encodeValue(str) {
    try {
        return encodeURI(str);
    }
    catch (error) {
        return encodeURI(wellFormed(str));
    }
}
exports.encodeValue = encodeValue;
/** str with every half of a surrogate pair replaced by U+FFFD, as TextEncoder does */
function wellFormed(str) {
    var chars = [];
    for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
            var next = str.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                chars.push(str.charAt(i), str.charAt(i + 1));
                i++;
                continue;
            }
        }
        chars.push(c >= 0xd800 && c <= 0xdfff ? '�' : str.charAt(i));
    }
    return chars.join('');
}
var encoder = null;
var decoder = null;
/** a growing byte buffer */
var Bytes = /** @class */ (function () {
    function Bytes() {
        this.buf = new Uint8Array(256);
        this.length = 0;
        this.scratch = new DataView(new ArrayBuffer(8));
    }
    Bytes.prototype.room = function (n) {
        if (this.length + n <= this.buf.length)
            return;
        var size = this.buf.length * 2;
        while (size < this.length + n)
            size *= 2;
        var next = new Uint8Array(size);
        next.set(this.buf.subarray(0, this.length));
        this.buf = next;
    };
    Bytes.prototype.u8 = function (v) {
        this.room(1);
        this.buf[this.length++] = v;
    };
    // unsigned LEB128, up to 2^53
    Bytes.prototype.uv = function (v) {
        this.room(8);
        while (v >= 128) {
            this.buf[this.length++] = (v % 128) | 128;
            v = Math.floor(v / 128);
        }
        this.buf[this.length++] = v;
    };
    Bytes.prototype.bytes = function (b) {
        this.uv(b.length);
        this.room(b.length);
        this.buf.set(b, this.length);
        this.length += b.length;
    };
    Bytes.prototype.str = function (s) {
        // ASCII, the usual case : no encoder
        var ascii = true;
        for (var i = 0; i < s.length && ascii; i++)
            ascii = s.charCodeAt(i) < 0x80;
        if (ascii) {
            this.uv(s.length);
            this.room(s.length);
            for (var i = 0; i < s.length; i++)
                this.buf[this.length++] = s.charCodeAt(i);
            return;
        }
        if (encoder === null)
            encoder = new TextEncoder();
        this.bytes(encoder.encode(s));
    };
    Bytes.prototype.f64 = function (v) {
        this.room(8);
        this.scratch.setFloat64(0, v, true);
        for (var i = 0; i < 8; i++)
            this.buf[this.length++] = this.scratch.getUint8(i);
    };
    Bytes.prototype.append = function (other) {
        this.room(other.length);
        this.buf.set(other.buf.subarray(0, other.length), this.length);
        this.length += other.length;
    };
    Bytes.prototype.view = function () {
        return this.buf.subarray(0, this.length);
    };
    return Bytes;
}());
/**
 * The changes of a batch, written by the models (IFsData.w) : the creations, then the changes, as cre and mod
 * in the text. Written once, sent to each hub taking the batch with its session (body).
 */
var CommandWriter = /** @class */ (function () {
    /**
     * listOps: every hub taking the batch appends to a list and removes from it (A, X); addOp: adds to a value (I)
     * (SpinalHub 4.5.0, docs/feature-merge-ops.md)
     */
    function CommandWriter(format, listOps, addOp) {
        if (listOps === void 0) { listOps = false; }
        if (addOp === void 0) { addOp = false; }
        this.format = format;
        this.listOps = listOps;
        this.addOp = addOp;
        this.cre = new Bytes();
        this.mod = new Bytes();
        this.creJ = [];
        this.modJ = [];
        // the type names of the creations : a table in binary (they repeat), written in full elsewhere
        this.names = {};
        this.named = 0;
        this.jsonSize = 0;
        // the whole value each A, X and I stands for, in the text (C id value), in the order written: a batch sent again
        // (toText) writes it instead, as a write of the whole value is harmless when run twice and an append is not
        this.fallbacks = [];
        this.jsonFallbacks = new Map();
    }
    /** the state of the batch, to take back what a model wrote when its write failed half-way (FileSystem._get_chan_data) */
    CommandWriter.prototype.mark = function () {
        return {
            cre: this.cre.length,
            mod: this.mod.length,
            creJ: this.creJ.length,
            modJ: this.modJ.length,
            named: this.named,
            jsonSize: this.jsonSize,
            fallbacks: this.fallbacks.length
        };
    };
    /** back to mark: the commands written since (a part of one made the batch malformed), the type names they defined */
    CommandWriter.prototype.rollback = function (mark) {
        var e_1, _a, e_2, _b, e_3, _c;
        this.cre.length = mark.cre;
        this.mod.length = mark.mod;
        try {
            for (var _d = __values(this.creJ.splice(mark.creJ)), _e = _d.next(); !_e.done; _e = _d.next()) {
                var cmd = _e.value;
                this.jsonFallbacks["delete"](cmd);
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (_e && !_e.done && (_a = _d["return"])) _a.call(_d);
            }
            finally { if (e_1) throw e_1.error; }
        }
        try {
            for (var _f = __values(this.modJ.splice(mark.modJ)), _g = _f.next(); !_g.done; _g = _f.next()) {
                var cmd = _g.value;
                this.jsonFallbacks["delete"](cmd);
            }
        }
        catch (e_2_1) { e_2 = { error: e_2_1 }; }
        finally {
            try {
                if (_g && !_g.done && (_b = _f["return"])) _b.call(_f);
            }
            finally { if (e_2) throw e_2.error; }
        }
        if (this.named > mark.named) {
            try {
                for (var _h = __values(Object.keys(this.names)), _j = _h.next(); !_j.done; _j = _h.next()) {
                    var name_1 = _j.value;
                    if (this.names[name_1] >= mark.named)
                        delete this.names[name_1];
                }
            }
            catch (e_3_1) { e_3 = { error: e_3_1 }; }
            finally {
                try {
                    if (_j && !_j.done && (_c = _h["return"])) _c.call(_h);
                }
                finally { if (e_3) throw e_3.error; }
            }
            this.named = mark.named;
        }
        this.jsonSize = mark.jsonSize;
        this.fallbacks.length = mark.fallbacks;
    };
    /** bytes written so far (an estimate in JSON) : the budget of the batch */
    CommandWriter.prototype.size = function () {
        return this.format === 'binary' ? this.cre.length + this.mod.length : this.jsonSize;
    };
    CommandWriter.prototype.json = function (list, cmd, size) {
        list.push(cmd);
        this.jsonSize += size;
    };
    /** N tmp type */
    CommandWriter.prototype.create = function (tmp, type) {
        if (this.format === 'json')
            return this.json(this.creJ, ['N', tmp, type], 12 + type.length);
        this.cre.u8(CODE.N);
        this.cre.uv(tmp);
        var known = this.names[type];
        if (known !== undefined)
            return this.cre.uv(known + 2);
        this.names[type] = this.named;
        this.cre.uv(1);
        this.cre.uv(this.named++);
        this.cre.str(type);
    };
    /** T id type (a model created with another type on the hub) */
    CommandWriter.prototype.setType = function (id, type) {
        if (this.format === 'json')
            return this.json(this.modJ, ['T', id, type], 12 + type.length);
        this.mod.u8(CODE.T);
        this.mod.uv(id);
        this.mod.uv(0);
        this.mod.str(type);
    };
    CommandWriter.prototype.val = function (id, value) {
        if (this.format === 'json') {
            return this.json(this.modJ, ['C', id, 'V', isFinite(value) ? value : String(value)], 30);
        }
        this.mod.u8(12);
        this.mod.uv(id);
        this.mod.f64(value);
    };
    CommandWriter.prototype.str = function (id, value) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'S', wellFormed(value)], 16 + value.length);
        this.mod.u8(13);
        this.mod.uv(id);
        this.mod.str(value);
    };
    CommandWriter.prototype.bool = function (id, value) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'B', value], 24);
        this.mod.u8(14);
        this.mod.uv(id);
        this.mod.u8(value ? 1 : 0);
    };
    CommandWriter.prototype.ptr = function (id, target) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'P', target], 36);
        this.mod.u8(15);
        this.mod.uv(id);
        this.mod.uv(target);
    };
    CommandWriter.prototype.list = function (id, items) {
        var e_4, _a;
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'L', items], 24 + 16 * items.length);
        this.mod.u8(16);
        this.mod.uv(id);
        this.mod.uv(items.length);
        try {
            for (var items_1 = __values(items), items_1_1 = items_1.next(); !items_1_1.done; items_1_1 = items_1.next()) {
                var item = items_1_1.value;
                this.mod.uv(item);
            }
        }
        catch (e_4_1) { e_4 = { error: e_4_1 }; }
        finally {
            try {
                if (items_1_1 && !items_1_1.done && (_a = items_1["return"])) _a.call(items_1);
            }
            finally { if (e_4) throw e_4.error; }
        }
    };
    CommandWriter.prototype.attrs = function (id, keys, children) {
        if (this.format === 'json') {
            var obj = {};
            var size = 24;
            var repeated = false;
            for (var i = 0; i < keys.length; i++) {
                repeated = repeated || Object.prototype.hasOwnProperty.call(obj, keys[i]);
                obj[keys[i]] = children[i];
                size += keys[i].length + 18;
            }
            // an attribute added twice (add_attr of a name it has) : the text, which a JSON object cannot say
            if (repeated)
                return this.raw(id, keys.map(function (key, i) { return "".concat(key, ":").concat(children[i]); }).join(','));
            return this.json(this.modJ, ['C', id, 'A', obj], size);
        }
        this.mod.u8(17);
        this.mod.uv(id);
        this.mod.uv(keys.length);
        for (var i = 0; i < keys.length; i++) {
            this.mod.str(keys[i]);
            this.mod.uv(children[i]);
        }
    };
    /**
     * A id items (append) or X id items (remove the first occurrence of each); whole: the items of the list now, given
     * with the first op of a list (null for the next ones: the whole list is written once)
     */
    CommandWriter.prototype.listOp = function (op, id, items, whole) {
        var e_5, _a;
        var fallback = whole === null ? '' : "C ".concat(id, " ").concat(whole.join(','), " ");
        if (this.format === 'json') {
            var cmd = [op, id, items];
            this.jsonFallbacks.set(cmd, fallback);
            return this.json(this.modJ, cmd, 24 + 16 * items.length);
        }
        this.mod.u8(op === 'A' ? 21 : 22);
        this.mod.uv(id);
        this.mod.uv(items.length);
        try {
            for (var items_2 = __values(items), items_2_1 = items_2.next(); !items_2_1.done; items_2_1 = items_2.next()) {
                var item = items_2_1.value;
                this.mod.uv(item);
            }
        }
        catch (e_5_1) { e_5 = { error: e_5_1 }; }
        finally {
            try {
                if (items_2_1 && !items_2_1.done && (_a = items_2["return"])) _a.call(items_2);
            }
            finally { if (e_5) throw e_5.error; }
        }
        this.fallbacks.push(fallback);
    };
    /** I id n: n added to the value on the hub; value: the value now */
    CommandWriter.prototype.add = function (id, n, value) {
        var fallback = "C ".concat(id, " ").concat(String(value), " ");
        if (this.format === 'json') {
            var cmd = ['I', id, n];
            this.jsonFallbacks.set(cmd, fallback);
            return this.json(this.modJ, cmd, 30);
        }
        this.mod.u8(23);
        this.mod.uv(id);
        this.mod.f64(n);
        this.fallbacks.push(fallback);
    };
    /** C id text, the data as in the text (typed arrays, other models) */
    CommandWriter.prototype.raw = function (id, text) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'X', text], 16 + text.length);
        this.mod.u8(18);
        this.mod.uv(id);
        this.mod.str(text);
    };
    /**
     * The body of a request : the session, the creations, the changes, then the text commands of the program (send(),
     * the loads of a resync), and the end. Undefined when a command of the program is not well formed (a load of
     * "12abc"...) : the request goes in text, and the hub refuses it as before.
     */
    CommandWriter.prototype.body = function (session, commands) {
        var e_6, _a, e_7, _b;
        try {
            if (this.format === 'json') {
                var doc_1 = [1, ['s', session]];
                try {
                    for (var _c = __values(this.creJ), _d = _c.next(); !_d.done; _d = _c.next()) {
                        var c = _d.value;
                        doc_1.push(c);
                    }
                }
                catch (e_6_1) { e_6 = { error: e_6_1 }; }
                finally {
                    try {
                        if (_d && !_d.done && (_a = _c["return"])) _a.call(_c);
                    }
                    finally { if (e_6) throw e_6.error; }
                }
                try {
                    for (var _e = __values(this.modJ), _f = _e.next(); !_f.done; _f = _e.next()) {
                        var c = _f.value;
                        doc_1.push(c);
                    }
                }
                catch (e_7_1) { e_7 = { error: e_7_1 }; }
                finally {
                    try {
                        if (_f && !_f.done && (_b = _e["return"])) _b.call(_e);
                    }
                    finally { if (e_7) throw e_7.error; }
                }
                textCommands(commands, function (cmd) { return doc_1.push(cmd); });
                doc_1.push(['E']);
                return JSON.stringify(doc_1);
            }
            var out_1 = new Bytes();
            out_1.u8(1);
            out_1.u8(CODE.s);
            out_1.str(session);
            out_1.append(this.cre);
            out_1.append(this.mod);
            textCommands(commands, function (cmd) { return binaryCommand(out_1, cmd); });
            out_1.u8(CODE.E);
            return out_1.view();
        }
        catch (error) {
            return undefined;
        }
    };
    /** the creations and changes in the text (cre + mod) : a batch to send again is text */
    CommandWriter.prototype.toText = function () {
        var _this = this;
        if (this.format === 'json') {
            return this.creJ
                .concat(this.modJ)
                .map(function (cmd) { var _a; return (_a = _this.jsonFallbacks.get(cmd)) !== null && _a !== void 0 ? _a : jsonToText(cmd); })
                .join('');
        }
        return binaryToText(this.cre.view()) + binaryToText(this.mod.view(), this.fallbacks);
    };
    return CommandWriter;
}());
exports.CommandWriter = CommandWriter;
/** calls write with each text command, as an array [letter, arguments...] (numbers as numbers) */
function textCommands(text, write) {
    if (!text)
        return;
    var words = text.split(' ');
    var i = 0;
    while (i < words.length) {
        var letter = words[i++];
        if (letter === '')
            continue;
        var args = ARGS[letter];
        if (args === undefined)
            throw new Error("unknown command ".concat(letter, " in a request"));
        var cmd = [letter];
        for (var a = 0; a < args.length; a++) {
            var word = words[i++];
            if (word === undefined)
                throw new Error("command ".concat(letter, " without its arguments in a request"));
            if (args.charAt(a) === 'n' && !/^\d{1,15}$/.test(word))
                throw new Error("not a number in command ".concat(letter));
            cmd.push(args.charAt(a) === 'n' ? Number(word) : word);
        }
        // a change of the program : its data as in the text
        if (letter === 'C')
            cmd.splice(2, 0, 'X');
        if (letter !== 'E')
            write(cmd);
    }
}
/** a command of textCommands in binary */
function binaryCommand(out, cmd) {
    var e_8, _a, e_9, _b, e_10, _c, e_11, _d;
    var letter = cmd[0];
    if (letter === 'C') {
        out.u8(18);
        out.uv(cmd[1]);
        out.str(cmd[3]);
        return;
    }
    if (letter === 'W') {
        // texts of a time series: 27 id n (date text)xn, the texts URL-encoded in the text form
        var pairs = cmd[2] === '' ? [] : String(cmd[2]).split(',');
        out.u8(27);
        out.uv(cmd[1]);
        out.uv(pairs.length);
        try {
            for (var pairs_1 = __values(pairs), pairs_1_1 = pairs_1.next(); !pairs_1_1.done; pairs_1_1 = pairs_1.next()) {
                var p = pairs_1_1.value;
                var k = p.indexOf(':');
                if (k < 0)
                    throw new Error('bad value in command W');
                out.f64(Number(p.slice(0, k)));
                out.str(decodeURIComponent(p.slice(k + 1)));
            }
        }
        catch (e_8_1) { e_8 = { error: e_8_1 }; }
        finally {
            try {
                if (pairs_1_1 && !pairs_1_1.done && (_a = pairs_1["return"])) _a.call(pairs_1);
            }
            finally { if (e_8) throw e_8.error; }
        }
        return;
    }
    if (letter === 'V' || letter === 'Q' || letter === 'G') {
        // time series (SpinalHub docs/feature-timeseries.md): V 24 id n (date value)xn, Q 25 cb id start end flags limit,
        // G 26 cb id start end letters
        if (letter === 'V') {
            var pairs = cmd[2] === '' ? [] : String(cmd[2]).split(',');
            out.u8(24);
            out.uv(cmd[1]);
            out.uv(pairs.length);
            try {
                for (var pairs_2 = __values(pairs), pairs_2_1 = pairs_2.next(); !pairs_2_1.done; pairs_2_1 = pairs_2.next()) {
                    var p = pairs_2_1.value;
                    var k = p.indexOf(':');
                    if (k < 0)
                        throw new Error('bad value in command V');
                    out.f64(Number(p.slice(0, k)));
                    out.f64(Number(p.slice(k + 1)));
                }
            }
            catch (e_9_1) { e_9 = { error: e_9_1 }; }
            finally {
                try {
                    if (pairs_2_1 && !pairs_2_1.done && (_b = pairs_2["return"])) _b.call(pairs_2);
                }
                finally { if (e_9) throw e_9.error; }
            }
            return;
        }
        var parts = String(cmd[3]).split(',');
        if (parts.length !== (letter === 'Q' ? 4 : 3))
            throw new Error("bad arguments in command ".concat(letter));
        out.u8(letter === 'Q' ? 25 : 26);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.f64(Number(parts[0]));
        out.f64(Number(parts[1]));
        if (letter === 'Q') {
            out.uv(Number(parts[2]));
            out.uv(Number(parts[3]));
        }
        else
            out.str(parts[2]);
        return;
    }
    if (letter === 'H') {
        // load if different (SpinalHub docs/feature-resync-hashes.md): mode, then each branch id and its 16 bytes; with
        // chunks (list@start+count, SpinalHub 4.5.0), code 20: the branches, then the chunks
        var parts = String(cmd[3]).split(',');
        var branches = [];
        var chunks = [];
        for (var i = 1; i < parts.length; i++) {
            var m = /^(\d{1,16})(?:@(\d{1,10})\+(\d{1,10}))?:([0-9a-f]{32})$/.exec(parts[i]);
            if (m === null)
                throw new Error('bad branch in command H');
            (m[2] === undefined ? branches : chunks).push(m);
        }
        var hash = function (hex) {
            for (var w = 0; w < 4; w++) {
                var word = parseInt(hex.slice(8 * w, 8 * w + 8), 16);
                out.u8(word & 0xff);
                out.u8((word >>> 8) & 0xff);
                out.u8((word >>> 16) & 0xff);
                out.u8((word >>> 24) & 0xff);
            }
        };
        out.u8(chunks.length > 0 ? 20 : 19);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.str(parts[0]);
        out.uv(branches.length);
        try {
            for (var branches_1 = __values(branches), branches_1_1 = branches_1.next(); !branches_1_1.done; branches_1_1 = branches_1.next()) {
                var m = branches_1_1.value;
                out.uv(Number(m[1]));
                hash(m[4]);
            }
        }
        catch (e_10_1) { e_10 = { error: e_10_1 }; }
        finally {
            try {
                if (branches_1_1 && !branches_1_1.done && (_c = branches_1["return"])) _c.call(branches_1);
            }
            finally { if (e_10) throw e_10.error; }
        }
        if (chunks.length === 0)
            return;
        out.uv(chunks.length);
        try {
            for (var chunks_1 = __values(chunks), chunks_1_1 = chunks_1.next(); !chunks_1_1.done; chunks_1_1 = chunks_1.next()) {
                var m = chunks_1_1.value;
                out.uv(Number(m[1]));
                out.uv(Number(m[2]));
                out.uv(Number(m[3]));
                hash(m[4]);
            }
        }
        catch (e_11_1) { e_11 = { error: e_11_1 }; }
        finally {
            try {
                if (chunks_1_1 && !chunks_1_1.done && (_d = chunks_1["return"])) _d.call(chunks_1);
            }
            finally { if (e_11) throw e_11.error; }
        }
        return;
    }
    out.u8(CODE[letter]);
    var args = ARGS[letter];
    for (var a = 0; a < args.length; a++) {
        var v = cmd[a + 1];
        if (args.charAt(a) === 'n')
            out.uv(v);
        else {
            // a type name (R, T, N) : in full
            if (letter === 'R' || letter === 'T' || letter === 'N')
                out.uv(0);
            out.str(v);
        }
    }
}
function jsonToText(cmd) {
    var _a = __read(cmd, 4), letter = _a[0], id = _a[1], kind = _a[2], value = _a[3];
    if (letter !== 'C')
        return "".concat(letter, " ").concat(id, " ").concat(kind, " ");
    switch (kind) {
        case 'V':
            return "C ".concat(id, " ").concat(typeof value === 'number' ? String(value) : value, " ");
        case 'S':
            return "C ".concat(id, " ").concat(encodeValue(value), " ");
        case 'B':
            return "C ".concat(id, " ").concat(value ? 1 : 0, " ");
        case 'L':
            return "C ".concat(id, " ").concat(value.join(','), " ");
        case 'A': {
            var parts = [];
            for (var key in value)
                parts.push("".concat(key, ":").concat(value[key]));
            return "C ".concat(id, " ").concat(parts.join(','), " ");
        }
        default:
            return "C ".concat(id, " ").concat(value, " ");
    }
}
/**
 * the commands a CommandWriter wrote, in the text; fallbacks: the whole values an A, X or I stands for, in order
 * (without them, the commands as they are)
 */
function binaryToText(data, fallbacks) {
    var next = 0;
    var pos = 0;
    var names = [];
    var view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    var uv = function () {
        var v = 0;
        var mul = 1;
        for (;;) {
            var b = data[pos++];
            v += (b & 0x7f) * mul;
            if (!(b & 0x80))
                return v;
            mul *= 128;
        }
    };
    var str = function () {
        var n = uv();
        var b = data.subarray(pos, pos + n);
        pos += n;
        if (decoder === null)
            decoder = new TextDecoder('utf-8');
        return decoder.decode(b);
    };
    var name = function () {
        var k = uv();
        if (k === 0)
            return str();
        if (k === 1) {
            var i = uv();
            return (names[i] = str());
        }
        return names[k - 2];
    };
    var out = [];
    while (pos < data.length) {
        var code = data[pos++];
        var id = uv();
        switch (code) {
            case CODE.N:
                out.push("N ".concat(id, " ").concat(name(), " "));
                break;
            case CODE.T:
                out.push("T ".concat(id, " ").concat(name(), " "));
                break;
            case 12:
                out.push("C ".concat(id, " ").concat(String(view.getFloat64(pos, true)), " "));
                pos += 8;
                break;
            case 13:
                out.push("C ".concat(id, " ").concat(encodeValue(str()), " "));
                break;
            case 14:
                out.push("C ".concat(id, " ").concat(data[pos++] ? 1 : 0, " "));
                break;
            case 15:
                out.push("C ".concat(id, " ").concat(uv(), " "));
                break;
            case 16: {
                var items = [];
                for (var n = uv(); n > 0; n--)
                    items.push(uv());
                out.push("C ".concat(id, " ").concat(items.join(','), " "));
                break;
            }
            case 17: {
                var parts = [];
                for (var n = uv(); n > 0; n--) {
                    var key = str();
                    parts.push("".concat(key, ":").concat(uv()));
                }
                out.push("C ".concat(id, " ").concat(parts.join(','), " "));
                break;
            }
            case 18:
                out.push("C ".concat(id, " ").concat(str(), " "));
                break;
            case 21:
            case 22: {
                var items = [];
                for (var n = uv(); n > 0; n--)
                    items.push(uv());
                out.push(fallbacks ? fallbacks[next++] : "".concat(code === 21 ? 'A' : 'X', " ").concat(id, " ").concat(items.join(','), " "));
                break;
            }
            case 23: {
                var n = view.getFloat64(pos, true);
                pos += 8;
                out.push(fallbacks ? fallbacks[next++] : "I ".concat(id, " ").concat(String(n), " "));
                break;
            }
            default:
                throw new Error("binaryToText: command ".concat(code, " not written by a CommandWriter"));
        }
    }
    return out.join('');
}
exports.binaryToText = binaryToText;
//# sourceMappingURL=HubCommands.js.map