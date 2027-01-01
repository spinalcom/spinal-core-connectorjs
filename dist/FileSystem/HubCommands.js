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
exports.CommandWriter = exports.batchTextSeries = void 0;
exports.encodeName = encodeName;
exports.nodeCommandText = nodeCommandText;
exports.parseNodeCommand = parseNodeCommand;
exports.encodeValue = encodeValue;
exports.wholesIn = wholesIn;
exports.textWithout = textWithout;
exports.binaryToText = binaryToText;
const CODE = { s: 1, S: 2, U: 3, E: 4, l: 5, L: 6, r: 7, R: 8, T: 9, h: 10, N: 11, Z: 30 };
// arguments of the text commands, in order : n a number, s a word (as for the hub)
const ARGS = { F: 'nns', V: 'ns', W: 'ns', B: 'ns', Q: 'nns', G: 'nns', C: 'ns', N: 'ns', L: 'ns', U: 'ns', R: 'ns', T: 'ns', l: 'nn', r: 'nn', h: 'nnss', H: 'nns', s: 's', S: 'n', Z: 'n', K: 'ns', M: 'nns', J: 'nns', I: 'nn', E: '' };
// the binary kind of each change of K, and its fields: r a relation, i one id, n ids
const NODE_KINDS = {
    i: [1, 'i'], e: [2, 'i'], a: [3, 'rin'], x: [4, 'rn'], r: [5, 'r'], m: [6, 'ri'], c: [7, 'n'], d: [8, 'n'], C: [9, 'rn'], D: [10, 'rn'], g: [11, ''],
};
const NODE_LETTERS = ' ieaxrmcdCDg';
/**
 * The series of texts in a command B (values of several time series, SpinalHub stage 2 of the long retention): its
 * text form says the values only, the hub reads them by the kind of each series; the binary form (34) says it per
 * series (flags 1: texts). Set by the TimeSeries model for its callback before the command is sent, removed with the
 * answer. A command B with no entry here: a series whose values are not all numbers is sent as texts.
 */
exports.batchTextSeries = new Map();
/** a relation name or a static id in a text command: URL-encoded (a half of a surrogate pair as U+FFFD) */
function encodeName(name) {
    try {
        return encodeURIComponent(name);
    }
    catch (error) {
        return encodeURIComponent(wellFormed(name));
    }
}
/** the change of a K as in the text: "a,<relation>,<context>,<child>,..." */
function nodeCommandText(change) {
    const def = NODE_KINDS[change.kind];
    if (def === undefined)
        throw new Error(`unknown change ${change.kind} of a node`);
    let text = change.kind;
    for (let i = 0; i < def[1].length; i++) {
        const field = def[1].charAt(i);
        if (field === 'r')
            text += ',' + encodeName(change.relation || '');
        else if (field === 'i')
            text += ',' + (change.id || 0);
        else if (change.ids && change.ids.length > 0)
            text += ',' + change.ids.join(',');
    }
    return text;
}
/** the change of a K read from its text */
function parseNodeCommand(text) {
    const parts = text.split(',');
    const def = NODE_KINDS[parts[0]];
    if (def === undefined)
        throw new Error('bad change in command K');
    const change = { kind: parts[0] };
    let at = 1;
    const id = () => {
        const word = parts[at++];
        if (word === undefined || !/^\d{1,15}$/.test(word))
            throw new Error('not a number in command K');
        return Number(word);
    };
    for (let i = 0; i < def[1].length; i++) {
        const field = def[1].charAt(i);
        if (field === 'r') {
            if (parts[at] === undefined)
                throw new Error('no relation in command K');
            change.relation = decodeURIComponent(parts[at++]);
        }
        else if (field === 'i')
            change.id = id();
        else {
            change.ids = [];
            while (at < parts.length)
                change.ids.push(id());
        }
    }
    if (at < parts.length)
        throw new Error('bad change in command K');
    return change;
}
/** K node change in binary: 31 node kind and the fields of the kind */
function nodeCommandBytes(out, node, change) {
    const def = NODE_KINDS[change.kind];
    if (def === undefined)
        throw new Error(`unknown change ${change.kind} of a node`);
    out.u8(31);
    out.uv(node);
    out.u8(def[0]);
    for (let i = 0; i < def[1].length; i++) {
        const field = def[1].charAt(i);
        if (field === 'r')
            out.str(change.relation || '');
        else if (field === 'i')
            out.uv(change.id || 0);
        else {
            const ids = change.ids || [];
            out.uv(ids.length);
            for (let k = 0; k < ids.length; k++)
                out.uv(ids[k]);
        }
    }
}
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
/** str with every half of a surrogate pair replaced by U+FFFD, as TextEncoder does */
function wellFormed(str) {
    const chars = [];
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
            const next = str.charCodeAt(i + 1);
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
let encoder = null;
let decoder = null;
/** a growing byte buffer */
class Bytes {
    constructor() {
        this.buf = new Uint8Array(256);
        this.length = 0;
        this.scratch = new DataView(new ArrayBuffer(8));
    }
    room(n) {
        if (this.length + n <= this.buf.length)
            return;
        let size = this.buf.length * 2;
        while (size < this.length + n)
            size *= 2;
        const next = new Uint8Array(size);
        next.set(this.buf.subarray(0, this.length));
        this.buf = next;
    }
    u8(v) {
        this.room(1);
        this.buf[this.length++] = v;
    }
    // unsigned LEB128, up to 2^53
    uv(v) {
        this.room(8);
        while (v >= 128) {
            this.buf[this.length++] = (v % 128) | 128;
            v = Math.floor(v / 128);
        }
        this.buf[this.length++] = v;
    }
    bytes(b) {
        this.uv(b.length);
        this.room(b.length);
        this.buf.set(b, this.length);
        this.length += b.length;
    }
    str(s) {
        // ASCII, the usual case : no encoder
        let ascii = true;
        for (let i = 0; i < s.length && ascii; i++)
            ascii = s.charCodeAt(i) < 0x80;
        if (ascii) {
            this.uv(s.length);
            this.room(s.length);
            for (let i = 0; i < s.length; i++)
                this.buf[this.length++] = s.charCodeAt(i);
            return;
        }
        if (encoder === null)
            encoder = new TextEncoder();
        this.bytes(encoder.encode(s));
    }
    f64(v) {
        this.room(8);
        this.scratch.setFloat64(0, v, true);
        for (let i = 0; i < 8; i++)
            this.buf[this.length++] = this.scratch.getUint8(i);
    }
    append(other) {
        this.room(other.length);
        this.buf.set(other.buf.subarray(0, other.length), this.length);
        this.length += other.length;
    }
    view() {
        return this.buf.subarray(0, this.length);
    }
}
/**
 * The changes of a batch, written by the models (IFsData.w) : the creations, then the changes, as cre and mod
 * in the text. Written once, sent to each hub taking the batch with its session (body).
 */
class CommandWriter {
    /**
     * listOps: every hub taking the batch appends to a list and removes from it (A, X); addOp: adds to a value (I)
     * (SpinalHub 4.5.0, docs/feature-merge-ops.md); listDelta: the hub taking the batch follows the versions of the
     * lists (D, SpinalHub 4.6.15 alpha, docs/feature-list-delta.md), in the session listEpoch
     */
    constructor(format, listOps = false, addOp = false, listDelta = false, listEpoch) {
        this.format = format;
        this.listOps = listOps;
        this.addOp = addOp;
        this.listDelta = listDelta;
        this.listEpoch = listEpoch;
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
        // The whole list of an A or X is kept as its ids and written as text only by toText: a push on a list of 20,000
        // items joined 20,000 ids for a request of 28 bytes, at each batch (a third of the cost of the push on the client)
        this.fallbacks = [];
        this.jsonFallbacks = new Map();
        // the list of each fallback, or the value an I adds to (negative)
        this.fallbackLists = [];
        // the lists and the attributes of models written whole (C)
        this.whole = [];
        /**
         * the lists whose changes this batch carries as such (listChange): a batch sent again does not carry them (toText),
         * the connection has these lists written again, whole
         */
        this.changedLists = [];
        /** the lists this batch writes whole to a hub that follows their versions: the answer gives the version of each */
        this.wholeLists = [];
    }
    /** the state of the batch, to take back what a model wrote when its write failed half-way (FileSystem._get_chan_data) */
    mark() {
        return {
            cre: this.cre.length,
            mod: this.mod.length,
            creJ: this.creJ.length,
            modJ: this.modJ.length,
            named: this.named,
            jsonSize: this.jsonSize,
            fallbacks: this.fallbacks.length,
            fallbackLists: this.fallbackLists.length,
            whole: this.whole.length,
            changedLists: this.changedLists.length,
            wholeLists: this.wholeLists.length,
        };
    }
    /** back to mark: the commands written since (a part of one made the batch malformed), the type names they defined */
    rollback(mark) {
        this.cre.length = mark.cre;
        this.mod.length = mark.mod;
        for (const cmd of this.creJ.splice(mark.creJ))
            this.jsonFallbacks.delete(cmd);
        for (const cmd of this.modJ.splice(mark.modJ))
            this.jsonFallbacks.delete(cmd);
        if (this.named > mark.named) {
            for (const name of Object.keys(this.names))
                if (this.names[name] >= mark.named)
                    delete this.names[name];
            this.named = mark.named;
        }
        this.jsonSize = mark.jsonSize;
        this.fallbacks.length = mark.fallbacks;
        this.fallbackLists.length = mark.fallbackLists;
        this.whole.length = mark.whole;
        this.changedLists.length = mark.changedLists;
        this.wholeLists.length = mark.wholeLists;
    }
    /** bytes written so far (an estimate in JSON) : the budget of the batch */
    size() {
        return this.format === 'binary' ? this.cre.length + this.mod.length : this.jsonSize;
    }
    json(list, cmd, size) {
        list.push(cmd);
        this.jsonSize += size;
    }
    /** N tmp type */
    create(tmp, type) {
        if (this.format === 'json')
            return this.json(this.creJ, ['N', tmp, type], 12 + type.length);
        this.cre.u8(CODE.N);
        this.cre.uv(tmp);
        const known = this.names[type];
        if (known !== undefined)
            return this.cre.uv(known + 2);
        this.names[type] = this.named;
        this.cre.uv(1);
        this.cre.uv(this.named++);
        this.cre.str(type);
    }
    /** T id type (a model created with another type on the hub) */
    setType(id, type) {
        if (this.format === 'json')
            return this.json(this.modJ, ['T', id, type], 12 + type.length);
        this.mod.u8(CODE.T);
        this.mod.uv(id);
        this.mod.uv(0);
        this.mod.str(type);
    }
    val(id, value) {
        if (this.format === 'json') {
            return this.json(this.modJ, ['C', id, 'V', isFinite(value) ? value : String(value)], 30);
        }
        this.mod.u8(12);
        this.mod.uv(id);
        this.mod.f64(value);
    }
    str(id, value) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'S', wellFormed(value)], 16 + value.length);
        this.mod.u8(13);
        this.mod.uv(id);
        this.mod.str(value);
    }
    bool(id, value) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'B', value], 24);
        this.mod.u8(14);
        this.mod.uv(id);
        this.mod.u8(value ? 1 : 0);
    }
    ptr(id, target) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'P', target], 36);
        this.mod.u8(15);
        this.mod.uv(id);
        this.mod.uv(target);
    }
    list(id, items) {
        this.whole.push(id);
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'L', items], 24 + 16 * items.length);
        this.mod.u8(16);
        this.mod.uv(id);
        this.mod.uv(items.length);
        for (const item of items)
            this.mod.uv(item);
    }
    attrs(id, keys, children) {
        if (this.format === 'json') {
            const obj = {};
            let size = 24;
            let repeated = false;
            for (let i = 0; i < keys.length; i++) {
                repeated = repeated || Object.prototype.hasOwnProperty.call(obj, keys[i]);
                obj[keys[i]] = children[i];
                size += keys[i].length + 18;
            }
            // an attribute added twice (add_attr of a name it has) : the text, which a JSON object cannot say
            if (repeated)
                return this.raw(id, keys.map((key, i) => `${key}:${children[i]}`).join(','));
            this.whole.push(id);
            return this.json(this.modJ, ['C', id, 'A', obj], size);
        }
        this.whole.push(id);
        this.mod.u8(17);
        this.mod.uv(id);
        this.mod.uv(keys.length);
        for (let i = 0; i < keys.length; i++) {
            this.mod.str(keys[i]);
            this.mod.uv(children[i]);
        }
    }
    /**
     * A id items (append) or X id items (remove the first occurrence of each); whole: the items of the list now, given
     * with the first op of a list (null for the next ones: the whole list is written once)
     */
    listOp(op, id, items, whole) {
        // (whole is kept, not copied: the caller made it for this call)
        const fallback = whole === null ? '' : whole;
        this.fallbackLists.push(id);
        if (this.format === 'json') {
            const cmd = [op, id, items];
            this.jsonFallbacks.set(cmd, fallback);
            return this.json(this.modJ, cmd, 24 + 16 * items.length);
        }
        this.mod.u8(op === 'A' ? 21 : 22);
        this.mod.uv(id);
        this.mod.uv(items.length);
        for (const item of items)
            this.mod.uv(item);
        this.fallbacks.push(fallback);
    }
    /**
     * D id: a change of a list made on the version base of the hub (undefined: on the change before of the list in
     * this request): items appended (A), the first occurrence of each removed (X), or at index, removed items taken out
     * and items put in (S). No whole list beside it: a hub that numbers the requests runs it once, and a batch sent
     * again another way leaves it out (changedLists)
     */
    listChange(id, op, base, index, removed, items) {
        const kind = op === 'A' ? 1 : op === 'X' ? 2 : 3;
        if (this.format === 'json') {
            const letter = base === undefined ? op : op.toLowerCase();
            const place = op === 'S' ? `,${index},${removed}` : '';
            const text = `${base === undefined ? 0 : base},${letter}${place}${items.length ? ',' + items.join(',') : ''}`;
            return this.json(this.modJ, ['D', id, text], 24 + 16 * items.length);
        }
        this.mod.u8(29);
        this.mod.uv(id);
        this.mod.u8(base === undefined ? kind + 3 : kind);
        if (base !== undefined)
            this.mod.uv(base);
        if (op === 'S') {
            this.mod.uv(index);
            this.mod.uv(removed);
        }
        this.mod.uv(items.length);
        for (const item of items)
            this.mod.uv(item);
    }
    /** I id n: n added to the value on the hub; value: the value now */
    add(id, n, value) {
        const fallback = `C ${id} ${String(value)} `;
        this.fallbackLists.push(-id);
        if (this.format === 'json') {
            const cmd = ['I', id, n];
            this.jsonFallbacks.set(cmd, fallback);
            return this.json(this.modJ, cmd, 30);
        }
        this.mod.u8(23);
        this.mod.uv(id);
        this.mod.f64(n);
        this.fallbacks.push(fallback);
    }
    /** C id text, the data as in the text (typed arrays, other models) */
    raw(id, text) {
        if (this.format === 'json')
            return this.json(this.modJ, ['C', id, 'X', text], 16 + text.length);
        this.mod.u8(18);
        this.mod.uv(id);
        this.mod.str(text);
    }
    /**
     * K node change: a change of the links of a node of a graph (docs/feature-graph-node.md of SpinalHub). A batch sent
     * again another way carries it again as it is: the hub does not make a numbered request twice, and refuses a child
     * that is already there
     */
    nodeChange(node, change) {
        if (this.format === 'json') {
            const text = nodeCommandText(change);
            return this.json(this.modJ, ['K', node, text], 16 + text.length);
        }
        nodeCommandBytes(this.mod, node, change);
    }
    /**
     * The body of a request : the session, the creations, the changes, then the text commands of the program (send(),
     * the loads of a resync), and the end. Undefined when a command of the program is not well formed (a load of
     * "12abc"...) : the request goes in text, and the hub refuses it as before.
     */
    body(session, commands) {
        try {
            if (this.format === 'json') {
                const doc = [1, ['s', session]];
                for (const c of this.creJ)
                    doc.push(c);
                for (const c of this.modJ)
                    doc.push(c);
                textCommands(commands, (cmd) => doc.push(cmd));
                doc.push(['E']);
                return JSON.stringify(doc);
            }
            const out = new Bytes();
            out.u8(1);
            out.u8(CODE.s);
            out.str(session);
            out.append(this.cre);
            out.append(this.mod);
            textCommands(commands, (cmd) => binaryCommand(out, cmd));
            out.u8(CODE.E);
            return out.view();
        }
        catch (error) {
            return undefined;
        }
    }
    /** the lists this batch changes by pushes and removes (A, X), the ones and the attributes of models it writes whole */
    writtenLists() {
        return this.fallbackLists.filter((id) => id > 0).concat(this.whole);
    }
    /** the values this batch adds to (I) */
    addedValues() {
        return this.fallbackLists.filter((id) => id < 0).map((id) => -id);
    }
    /**
     * the creations and changes in the text (cre + mod) : a batch to send again is text. without: the lists, the
     * models and the values added to left out (the others are written whole)
     */
    toText(without) {
        if (this.format === 'json') {
            return this.creJ
                .concat(this.modJ)
                .map((cmd) => {
                // (the changes of a list made on a version: left out, see changedLists)
                if (cmd[0] === 'D')
                    return '';
                if (without !== undefined && (cmd[0] === 'A' || cmd[0] === 'X' || cmd[0] === 'I' || (cmd[0] === 'C' && (cmd[2] === 'L' || cmd[2] === 'A'))) && without.has(cmd[1]))
                    return '';
                const fallback = this.jsonFallbacks.get(cmd);
                return fallback === undefined ? jsonToText(cmd) : wholeText(cmd[1], fallback);
            })
                .join('');
        }
        return binaryToText(this.cre.view()) + binaryToText(this.mod.view(), without === undefined ? this.fallbacks : this.fallbacks.map((fallback, i) => (without.has(Math.abs(this.fallbackLists[i])) ? '' : fallback)), without);
    }
}
exports.CommandWriter = CommandWriter;
/** the text of the whole value an A, X or I stands for: C id ids for the ids of a list (see CommandWriter.fallbacks) */
function wholeText(id, fallback) {
    return typeof fallback === 'string' ? fallback : `C ${id} ${fallback.join(',')} `;
}
/** calls write with each text command, as an array [letter, arguments...] (numbers as numbers) */
function textCommands(text, write) {
    if (!text)
        return;
    const words = text.split(' ');
    let i = 0;
    while (i < words.length) {
        const letter = words[i++];
        if (letter === '')
            continue;
        const args = ARGS[letter];
        if (args === undefined)
            throw new Error(`unknown command ${letter} in a request`);
        const cmd = [letter];
        for (let a = 0; a < args.length; a++) {
            const word = words[i++];
            if (word === undefined)
                throw new Error(`command ${letter} without its arguments in a request`);
            if (args.charAt(a) === 'n' && !/^\d{1,15}$/.test(word))
                throw new Error(`not a number in command ${letter}`);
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
    const letter = cmd[0];
    if (letter === 'C') {
        out.u8(18);
        out.uv(cmd[1]);
        out.str(cmd[3]);
        return;
    }
    if (letter === 'I') {
        // what askForValue asks: an addition of 0
        out.u8(23);
        out.uv(cmd[1]);
        out.f64(cmd[2]);
        return;
    }
    if (letter === 'W') {
        // texts of a time series: 27 id n (date text)xn, the texts URL-encoded in the text form
        const pairs = cmd[2] === '' ? [] : String(cmd[2]).split(',');
        out.u8(27);
        out.uv(cmd[1]);
        out.uv(pairs.length);
        for (const p of pairs) {
            const k = p.indexOf(':');
            if (k < 0)
                throw new Error('bad value in command W');
            out.f64(Number(p.slice(0, k)));
            out.str(decodeURIComponent(p.slice(k + 1)));
        }
        return;
    }
    if (letter === 'K') {
        // a change of the links of a node (SpinalHub docs/feature-graph-node.md): 31 node kind fields
        nodeCommandBytes(out, cmd[1], parseNodeCommand(String(cmd[2])));
        return;
    }
    if (letter === 'M') {
        // the children of a node by page: 32 cb node relation offset limit flags, the relation URL-encoded in the text
        const parts = String(cmd[3]).split(',');
        if (parts.length !== 4 || !parts.slice(1).every((part) => /^\d{1,15}$/.test(part)))
            throw new Error('bad arguments in command M');
        out.u8(32);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.str(decodeURIComponent(parts[0]));
        out.uv(Number(parts[1]));
        out.uv(Number(parts[2]));
        out.uv(Number(parts[3]));
        return;
    }
    if (letter === 'J') {
        // the nodes of static ids: 33 cb flags n id x n, the ids URL-encoded in the text
        const ids = String(cmd[3]).split(',');
        out.u8(33);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.uv(ids.length);
        for (const id of ids)
            out.str(decodeURIComponent(id));
        return;
    }
    if (letter === 'F') {
        // graph search (SpinalHub docs/feature-graph-search.md): 28 cb root query, the JSON (URL-encoded in the text)
        out.u8(28);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.str(decodeURIComponent(cmd[3]));
        return;
    }
    if (letter === 'B') {
        // values of several time series (SpinalHub stage 2): 34 cb n (id flags m (date value | date text)xm)xn, flags 1:
        // texts; the text form "<id>=<date>:<value>,...;<id>=..." (texts URL-encoded)
        const texts = exports.batchTextSeries.get(cmd[1]);
        const items = cmd[2] === '' ? [] : String(cmd[2]).split(';');
        out.u8(34);
        out.uv(cmd[1]);
        out.uv(items.length);
        for (const item of items) {
            const eq = item.indexOf('=');
            if (eq <= 0 || !/^\d{1,16}$/.test(item.slice(0, eq)))
                throw new Error('bad series in command B');
            const id = Number(item.slice(0, eq));
            const pairs = item.length === eq + 1 ? [] : item.slice(eq + 1).split(',');
            const values = pairs.map((p) => {
                const k = p.indexOf(':');
                if (k < 0)
                    throw new Error('bad value in command B');
                return [Number(p.slice(0, k)), p.slice(k + 1)];
            });
            const isText = texts !== undefined ? texts.has(id) : values.some(([, v]) => v === '' || (isNaN(Number(v)) && v !== 'NaN'));
            out.uv(id);
            out.u8(isText ? 1 : 0);
            out.uv(values.length);
            for (const [d, v] of values) {
                out.f64(d);
                if (isText)
                    out.str(decodeURIComponent(v));
                else
                    out.f64(Number(v));
            }
        }
        return;
    }
    if (letter === 'V' || letter === 'Q' || letter === 'G') {
        // time series (SpinalHub docs/feature-timeseries.md): V 24 id n (date value)xn, Q 25 cb id start end flags limit,
        // G 26 cb id start end letters; Q with a fifth word (the width of the rows of flag 16, SpinalHub stage 2): 35, as
        // 25 with step:f64 after limit
        if (letter === 'V') {
            const pairs = cmd[2] === '' ? [] : String(cmd[2]).split(',');
            out.u8(24);
            out.uv(cmd[1]);
            out.uv(pairs.length);
            for (const p of pairs) {
                const k = p.indexOf(':');
                if (k < 0)
                    throw new Error('bad value in command V');
                out.f64(Number(p.slice(0, k)));
                out.f64(Number(p.slice(k + 1)));
            }
            return;
        }
        const parts = String(cmd[3]).split(',');
        const withStep = letter === 'Q' && parts.length === 5;
        if (parts.length !== (letter === 'Q' ? 4 : 3) && !withStep)
            throw new Error(`bad arguments in command ${letter}`);
        out.u8(withStep ? 35 : letter === 'Q' ? 25 : 26);
        out.uv(cmd[1]);
        out.uv(cmd[2]);
        out.f64(Number(parts[0]));
        out.f64(Number(parts[1]));
        if (letter === 'Q') {
            out.uv(Number(parts[2]));
            out.uv(Number(parts[3]));
            if (withStep)
                out.f64(Number(parts[4]));
        }
        else
            out.str(parts[2]);
        return;
    }
    if (letter === 'H') {
        // load if different (SpinalHub docs/feature-resync-hashes.md): mode, then each branch id and its 16 bytes; with
        // chunks (list@start+count, SpinalHub 4.5.0), code 20: the branches, then the chunks
        const parts = String(cmd[3]).split(',');
        const branches = [];
        const chunks = [];
        for (let i = 1; i < parts.length; i++) {
            const m = /^(\d{1,16})(?:@(\d{1,10})\+(\d{1,10}))?:([0-9a-f]{32})$/.exec(parts[i]);
            if (m === null)
                throw new Error('bad branch in command H');
            (m[2] === undefined ? branches : chunks).push(m);
        }
        const hash = (hex) => {
            for (let w = 0; w < 4; w++) {
                const word = parseInt(hex.slice(8 * w, 8 * w + 8), 16);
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
        for (const m of branches) {
            out.uv(Number(m[1]));
            hash(m[4]);
        }
        if (chunks.length === 0)
            return;
        out.uv(chunks.length);
        for (const m of chunks) {
            out.uv(Number(m[1]));
            out.uv(Number(m[2]));
            out.uv(Number(m[3]));
            hash(m[4]);
        }
        return;
    }
    out.u8(CODE[letter]);
    const args = ARGS[letter];
    for (let a = 0; a < args.length; a++) {
        const v = cmd[a + 1];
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
/** the whole values (C) a request in text writes, the last one of each of the models asked for */
function wholesIn(text, wanted) {
    const words = text.split(' ');
    const found = new Map();
    for (let i = 0; i < words.length && ARGS[words[i]] !== undefined; i += 1 + ARGS[words[i]].length) {
        if (words[i] === 'C' && wanted(Number(words[i + 1])))
            found.set(Number(words[i + 1]), words[i + 2]);
    }
    return found;
}
/** the changes of a request written in text (a hub before 4.4.0) without the whole values (C) of the models left out */
function textWithout(text, without) {
    const words = text.split(' ');
    let out = '';
    for (let i = 0; i < words.length;) {
        const letter = words[i];
        const args = ARGS[letter];
        // (not a command written here: as it is)
        if (args === undefined)
            return letter === '' && i === words.length - 1 ? out : text;
        const end = i + 1 + args.length;
        if (letter !== 'C' || !without(Number(words[i + 1])))
            out += `${words.slice(i, end).join(' ')} `;
        i = end;
    }
    return out;
}
function jsonToText(cmd) {
    const [letter, id, kind, value] = cmd;
    if (letter !== 'C')
        return `${letter} ${id} ${kind} `;
    switch (kind) {
        case 'V':
            return `C ${id} ${typeof value === 'number' ? String(value) : value} `;
        case 'S':
            return `C ${id} ${encodeValue(value)} `;
        case 'B':
            return `C ${id} ${value ? 1 : 0} `;
        case 'L':
            return `C ${id} ${value.join(',')} `;
        case 'A': {
            const parts = [];
            for (const key in value)
                parts.push(`${key}:${value[key]}`);
            return `C ${id} ${parts.join(',')} `;
        }
        default:
            return `C ${id} ${value} `;
    }
}
/**
 * the commands a CommandWriter wrote, in the text; fallbacks: the whole values an A, X or I stands for, in order
 * (without them, the commands as they are); without: the lists and the models left out when they are written whole
 */
function binaryToText(data, fallbacks, without) {
    let next = 0;
    let pos = 0;
    const names = [];
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const uv = () => {
        let v = 0;
        let mul = 1;
        for (;;) {
            const b = data[pos++];
            v += (b & 0x7f) * mul;
            if (!(b & 0x80))
                return v;
            mul *= 128;
        }
    };
    const str = () => {
        const n = uv();
        const b = data.subarray(pos, pos + n);
        pos += n;
        if (decoder === null)
            decoder = new TextDecoder('utf-8');
        return decoder.decode(b);
    };
    const name = () => {
        const k = uv();
        if (k === 0)
            return str();
        if (k === 1) {
            const i = uv();
            return (names[i] = str());
        }
        return names[k - 2];
    };
    const out = [];
    while (pos < data.length) {
        const code = data[pos++];
        const id = uv();
        switch (code) {
            case CODE.N:
                out.push(`N ${id} ${name()} `);
                break;
            case CODE.T:
                out.push(`T ${id} ${name()} `);
                break;
            case 12:
                out.push(`C ${id} ${String(view.getFloat64(pos, true))} `);
                pos += 8;
                break;
            case 13:
                out.push(`C ${id} ${encodeValue(str())} `);
                break;
            case 14:
                out.push(`C ${id} ${data[pos++] ? 1 : 0} `);
                break;
            case 15:
                out.push(`C ${id} ${uv()} `);
                break;
            case 16: {
                const items = [];
                for (let n = uv(); n > 0; n--)
                    items.push(uv());
                if (without === undefined || !without.has(id))
                    out.push(`C ${id} ${items.join(',')} `);
                break;
            }
            case 17: {
                const parts = [];
                for (let n = uv(); n > 0; n--) {
                    const key = str();
                    parts.push(`${key}:${uv()}`);
                }
                if (without === undefined || !without.has(id))
                    out.push(`C ${id} ${parts.join(',')} `);
                break;
            }
            case 18:
                out.push(`C ${id} ${str()} `);
                break;
            case 21:
            case 22: {
                const items = [];
                for (let n = uv(); n > 0; n--)
                    items.push(uv());
                out.push(fallbacks ? wholeText(id, fallbacks[next++]) : `${code === 21 ? 'A' : 'X'} ${id} ${items.join(',')} `);
                break;
            }
            case 23: {
                const n = view.getFloat64(pos, true);
                pos += 8;
                out.push(fallbacks ? wholeText(id, fallbacks[next++]) : `I ${id} ${String(n)} `);
                break;
            }
            case 29: {
                // a change of a list made on a version (CommandWriter.listChange): as it is without fallbacks; with them (a
                // batch sent again) left out, the list is written again whole
                const kind = data[pos++];
                const letter = 'axsAXS'.charAt(kind - 1);
                let text = `${kind <= 3 ? uv() : 0},${letter}`;
                if (kind % 3 === 0)
                    text += `,${uv()},${uv()}`;
                for (let n = uv(); n > 0; n--)
                    text += `,${uv()}`;
                if (!fallbacks)
                    out.push(`D ${id} ${text} `);
                break;
            }
            case 31: {
                // a change of the links of a node (CommandWriter.nodeChange): as it is, also in a batch sent again
                const kind = NODE_LETTERS.charAt(data[pos++]);
                const def = NODE_KINDS[kind];
                if (def === undefined)
                    throw new Error('binaryToText: unknown change of a node');
                const change = { kind: kind };
                for (let i = 0; i < def[1].length; i++) {
                    const field = def[1].charAt(i);
                    if (field === 'r')
                        change.relation = str();
                    else if (field === 'i')
                        change.id = uv();
                    else {
                        change.ids = [];
                        for (let n = uv(); n > 0; n--)
                            change.ids.push(uv());
                    }
                }
                out.push(`K ${id} ${nodeCommandText(change)} `);
                break;
            }
            default:
                throw new Error(`binaryToText: command ${code} not written by a CommandWriter`);
        }
    }
    return out.join('');
}
//# sourceMappingURL=HubCommands.js.map