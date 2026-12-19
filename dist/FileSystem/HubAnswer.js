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
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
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
exports.applyJson = exports.applyBinary = exports.decimalValue = exports.readAnswer = exports.AnswerError = exports.JSON_CONTENT_TYPE = exports.BINARY_CONTENT_TYPE = void 0;
exports.BINARY_CONTENT_TYPE = 'application/x-spinal-answer';
exports.JSON_CONTENT_TYPE = 'application/json';
/** a malformed answer: the operations before the fault are applied */
var AnswerError = /** @class */ (function (_super) {
    __extends(AnswerError, _super);
    function AnswerError(message) {
        var _this = _super.call(this, message) || this;
        _this.name = 'AnswerError';
        // ES3 target: keep instanceof working
        Object.setPrototypeOf(_this, AnswerError.prototype);
        return _this;
    }
    return AnswerError;
}(Error));
exports.AnswerError = AnswerError;
var textDecoder = null;
function utf8(bytes) {
    if (bytes.length === 0)
        return '';
    if (textDecoder === null)
        textDecoder = new TextDecoder('utf-8');
    return textDecoder.decode(bytes);
}
/**
 * The body of an answer, from its Content-Type: the operations of a 4.4.0 hub, else JavaScript (as text). null when
 * empty (nothing to apply).
 */
function readAnswer(contentType, body) {
    if (body == null)
        return null;
    var bytes = typeof body === 'string' ? null : body instanceof Uint8Array ? body : new Uint8Array(body);
    if (bytes !== null && bytes.length === 0)
        return null;
    if (typeof body === 'string' && body.length === 0)
        return null;
    var type = typeof contentType === 'string' ? contentType.toLowerCase() : '';
    if (type.indexOf(exports.BINARY_CONTENT_TYPE) === 0 && bytes !== null)
        return { format: 'binary', data: bytes };
    var text = bytes === null ? body : utf8(bytes);
    if (type.indexOf(exports.JSON_CONTENT_TYPE) === 0) {
        // a broken answer fails when applied (reported like an error of the JavaScript), not as a failed request
        try {
            return { format: 'json', data: JSON.parse(text) };
        }
        catch (error) {
            return { format: 'json', data: { malformed: String(error) } };
        }
    }
    return text;
}
exports.readAnswer = readAnswer;
var TWO_32 = 4294967296;
var TWO_53 = 9007199254740992;
// exact doubles
var POW10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18,
    1e19, 1e20, 1e21, 1e22];
/**
 * The number written <man>e<exp>, rounded once as JavaScript reads that literal (the hub stores a Val as the decimal
 * digits JavaScript wrote it with). manText: the digits of a mantissa past 2^53, which a number does not hold exactly.
 */
function decimalValue(man, exp, manText) {
    if (manText === undefined && man <= TWO_53 && man >= -TWO_53) {
        if (exp === 0)
            return man;
        // one IEEE operation on two exact doubles: rounded once (Clinger's fast path)
        if (exp > 0 && exp <= 22)
            return man * POW10[exp];
        if (exp < 0 && exp >= -22)
            return man / POW10[-exp];
    }
    return Number((manText === undefined ? String(man) : manText) + 'e' + exp);
}
exports.decimalValue = decimalValue;
/** the decimal digits of hi * 2^32 + lo (unsigned), exact: 16-bit limbs divided by 10000 */
function u64Decimal(hi, lo) {
    var limbs = [hi >>> 16, hi & 0xffff, lo >>> 16, lo & 0xffff];
    var out = '';
    for (;;) {
        var rem = 0;
        var zero = true;
        for (var i = 0; i < 4; i++) {
            var cur = rem * 65536 + limbs[i];
            limbs[i] = Math.floor(cur / 10000);
            rem = cur % 10000;
            if (limbs[i])
                zero = false;
        }
        if (zero)
            return String(rem) + out;
        out = String(rem + 10000).substring(1) + out;
    }
}
/**
 * Applies a binary answer (version 1). The integers are read exactly and rounded once, as the numbers of the
 * JavaScript are. Returns the number of operations on a model not in memory (skipped; the JavaScript stopped there).
 * Throws AnswerError on a malformed answer, after applying the operations before it.
 */
function applyBinary(data, target) {
    var end = data.length;
    if (end === 0)
        return 0;
    if (data[0] !== 1)
        throw new AnswerError("unknown version ".concat(data[0], " of a binary answer"));
    var pos = 1;
    var lo = 0;
    var hi = 0;
    // the digits of the last signed integer read when past 2^53
    var bigText;
    var missing = 0;
    var names = [];
    var fail = function (what) {
        throw new AnswerError("malformed binary answer (".concat(what, ") at byte ").concat(pos));
    };
    // an unsigned 64-bit integer in lo / hi
    var uv64 = function () {
        lo = 0;
        hi = 0;
        for (var shift = 0;; shift += 7) {
            if (pos >= end)
                fail('cut');
            if (shift > 63)
                fail('integer over 64 bits');
            var b = data[pos++];
            var bits = b & 0x7f;
            if (shift < 28)
                lo = (lo | (bits << shift)) >>> 0;
            else if (shift === 28) {
                lo = (lo | ((bits & 0xf) << 28)) >>> 0;
                hi = bits >>> 4;
            }
            else if (shift < 63)
                hi = (hi | (bits << (shift - 32))) >>> 0;
            else {
                if (bits > 1)
                    fail('integer over 64 bits');
                hi = (hi | (bits << 31)) >>> 0;
            }
            if (!(b & 0x80))
                return;
        }
    };
    var uv = function () {
        uv64();
        return hi * TWO_32 + lo;
    };
    // zigzag
    var sv = function () {
        uv64();
        var negative = lo & 1;
        var l = ((lo >>> 1) | ((hi & 1) << 31)) >>> 0;
        var h = hi >>> 1;
        if (negative) {
            l = (l + 1) >>> 0;
            if (l === 0)
                h = h + 1;
        }
        bigText = h >= 0x200000 ? (negative ? '-' : '') + u64Decimal(h, l) : undefined;
        return negative ? -(h * TWO_32 + l) : h * TWO_32 + l;
    };
    var u8 = function () {
        if (pos >= end)
            fail('cut');
        return data[pos++];
    };
    var f64s = function (n) {
        if (n > (end - pos) / 8)
            fail('cut');
        var view = new DataView(data.buffer, data.byteOffset + pos, n * 8);
        var out = new Array(n);
        for (var i = 0; i < n; i++)
            out[i] = view.getFloat64(8 * i, true);
        pos += n * 8;
        return out;
    };
    var bytes = function () {
        var n = uv();
        if (n > end - pos)
            fail('string past the end');
        pos += n;
        return data.subarray(pos - n, pos);
    };
    var str = function () { return utf8(bytes()); };
    var name = function () {
        var k = uv();
        if (k === 0)
            return str();
        if (k === 1) {
            var i = uv();
            var s = str();
            if (i > names.length)
                fail('name index');
            names[i] = s;
            return s;
        }
        if (k - 2 >= names.length)
            fail('name never given');
        return names[k - 2];
    };
    var model = function (id) {
        var m = target.values ? target.values(id) : target.model(id);
        if (m === undefined || m === null)
            missing++;
        return m;
    };
    // an operation the program fails to apply (a model whose set throws, an id of a model of another kind): the next
    // ones are applied all the same, the first error thrown after them. Each operation is read whole before (the
    // reading goes on in step); one error stopped the rest of the answer: values, temporary ids (the new models kept
    // them, their later changes were lost), callbacks (bug hunt 2026-12-19, round 13)
    var firstError;
    var errors = 0;
    var apply = function (fn) {
        try {
            fn();
        }
        catch (error) {
            if (error instanceof AnswerError)
                throw error;
            if (errors++ === 0)
                firstError = error;
        }
    };
    var _loop_1 = function () {
        var op = u8();
        switch (op) {
            case 1: {
                var id_1 = uv();
                var type_1 = name();
                apply(function () { return target.create(id_1, type_1); });
                break;
            }
            case 2: {
                var id_2 = uv();
                var man_1 = sv();
                var manText_1 = bigText;
                var exp_1 = sv();
                apply(function () {
                    var m = model(id_2);
                    if (m)
                        m.set(decimalValue(man_1, exp_1, manText_1));
                });
                break;
            }
            case 3: {
                var id_3 = uv();
                apply(function () {
                    var m = model(id_3);
                    if (m)
                        m.set(NaN);
                });
                break;
            }
            case 4:
            case 10: {
                var id_4 = uv();
                var text_1 = str();
                apply(function () {
                    var m = model(id_4);
                    if (m)
                        m.set(text_1);
                });
                break;
            }
            case 5: {
                var id_5 = uv();
                var v_1 = u8() ? 1 : 0;
                apply(function () {
                    var m = model(id_5);
                    if (m)
                        m.set(v_1);
                });
                break;
            }
            case 6: {
                var id_6 = uv();
                var to_1 = uv();
                apply(function () {
                    var m = model(id_6);
                    if (m)
                        m.set(to_1);
                });
                break;
            }
            case 7:
            case 8: {
                var id_7 = uv();
                var n_1 = uv();
                var keys_1 = [];
                var ids_1 = [];
                for (var i = 0; i < n_1; i++) {
                    keys_1.push(str());
                    ids_1.push(uv());
                }
                apply(function () {
                    var attrs = {};
                    for (var i = 0; i < n_1; i++)
                        attrs[keys_1[i]] = target.model(ids_1[i]);
                    var m = model(id_7);
                    if (m)
                        m.set_attr(attrs);
                });
                break;
            }
            case 9: {
                var id_8 = uv();
                var n_2 = uv();
                if (n_2 > end - pos)
                    fail('list past the end');
                var items_1 = [];
                for (var i = 0; i < n_2; i++)
                    items_1.push(uv());
                apply(function () {
                    var m = model(id_8);
                    if (m) {
                        for (var i = 0; i < n_2; i++)
                            if (items_1[i])
                                m.set_or_push(i, target.model(items_1[i]));
                        m.trim(n_2);
                    }
                });
                break;
            }
            case 11: {
                var cb_1 = uv();
                var id_9 = uv();
                var error_1 = u8() !== 0;
                apply(function () { return target.callback(cb_1, id_9, error_1); });
                break;
            }
            case 12: {
                var tmp_1 = uv();
                var id_10 = uv();
                apply(function () { return target.tmpId(tmp_1, id_10); });
                break;
            }
            case 13: {
                var inst_1 = uv();
                var session_1 = str();
                apply(function () { return target.session(inst_1, session_1); });
                break;
            }
            case 14: {
                var n_3 = uv();
                apply(function () { return target.poll(n_3); });
                break;
            }
            case 15: {
                var id_11 = uv();
                var order_1 = uv();
                apply(function () {
                    if (target.seq)
                        target.seq(id_11, order_1);
                });
                break;
            }
            case 16: {
                var cb_2 = uv();
                var ids_2 = [];
                for (var n = uv(); n > 0; n--)
                    ids_2.push(uv());
                apply(function () {
                    if (target.same)
                        target.same(cb_2, ids_2);
                });
                break;
            }
            case 17: {
                var cb_3 = uv();
                var chunks_1 = [];
                for (var n = uv(); n > 0; n--)
                    chunks_1.push([uv(), uv(), uv()]);
                apply(function () {
                    if (target.sameChunks)
                        target.sameChunks(cb_3, chunks_1);
                });
                break;
            }
            case 18: {
                var cb_4 = uv();
                var more_1 = u8() !== 0;
                var values_1 = f64s(2 * uv());
                apply(function () {
                    if (target.seriesValues)
                        target.seriesValues(cb_4, more_1, values_1);
                });
                break;
            }
            case 19: {
                var cb_5 = uv();
                var values_2 = f64s(uv());
                apply(function () {
                    if (target.seriesFigures)
                        target.seriesFigures(cb_5, values_2);
                });
                break;
            }
            case 20: {
                var cb_6 = uv();
                var more_2 = u8() !== 0;
                var values_3 = [];
                for (var n = uv(); n > 0; n--) {
                    values_3.push(f64s(1)[0]);
                    values_3.push(str());
                }
                apply(function () {
                    if (target.seriesTexts)
                        target.seriesTexts(cb_6, more_2, values_3);
                });
                break;
            }
            default:
                fail("unknown operation ".concat(op));
        }
    };
    while (pos < end) {
        _loop_1();
    }
    if (errors > 0) {
        if (errors > 1)
            console.error("[hub] ".concat(errors - 1, " more operations of the answer failed"));
        throw firstError;
    }
    return missing;
}
exports.applyBinary = applyBinary;
var isId = function (x) { return typeof x === 'number' && x >= 0 && x === Math.floor(x); };
/**
 * Applies a JSON answer (version 1): the session, the temporary ids, the order of the changes, every creation, every
 * value, the callbacks, the poll. Returns the number of values of a model not in memory (skipped). Throws AnswerError on a malformed answer.
 */
function applyJson(doc, target) {
    var e_1, _a, e_2, _b, e_3, _c, e_4, _d, e_5, _e, e_6, _f, e_7, _g, e_8, _h, e_9, _j, e_10, _k;
    if (doc === null || typeof doc !== 'object' || doc.v !== 1) {
        throw new AnswerError(doc && doc.malformed ? "malformed JSON answer: ".concat(doc.malformed) : 'unknown version of a JSON answer');
    }
    var missing = 0;
    // as applyBinary: an entry the program fails to apply does not stop the next ones, the first error thrown after them
    var firstError;
    var errors = 0;
    var apply = function (fn) {
        try {
            fn();
        }
        catch (error) {
            if (error instanceof AnswerError)
                throw error;
            if (errors++ === 0)
                firstError = error;
        }
    };
    if (doc.s !== undefined) {
        if (!(doc.s instanceof Array) || !isId(doc.s[0]) || typeof doc.s[1] !== 'string')
            throw new AnswerError('JSON answer: s');
        apply(function () { return target.session(doc.s[0], doc.s[1]); });
    }
    var list = function (key) {
        var v = doc[key];
        if (v === undefined)
            return [];
        if (!(v instanceof Array))
            throw new AnswerError("JSON answer: ".concat(key));
        return v;
    };
    var _loop_2 = function (t) {
        if (!(t instanceof Array) || !isId(t[0]) || !isId(t[1]))
            throw new AnswerError('JSON answer: t');
        apply(function () { return target.tmpId(t[0], t[1]); });
    };
    try {
        for (var _l = __values(list('t')), _m = _l.next(); !_m.done; _m = _l.next()) {
            var t = _m.value;
            _loop_2(t);
        }
    }
    catch (e_1_1) { e_1 = { error: e_1_1 }; }
    finally {
        try {
            if (_m && !_m.done && (_a = _l["return"])) _a.call(_l);
        }
        finally { if (e_1) throw e_1.error; }
    }
    var _loop_3 = function (q) {
        if (!(q instanceof Array) || !isId(q[0]) || !isId(q[1]))
            throw new AnswerError('JSON answer: q');
        apply(function () {
            if (target.seq)
                target.seq(q[0], q[1]);
        });
    };
    try {
        for (var _o = __values(list('q')), _p = _o.next(); !_p.done; _p = _o.next()) {
            var q = _p.value;
            _loop_3(q);
        }
    }
    catch (e_2_1) { e_2 = { error: e_2_1 }; }
    finally {
        try {
            if (_p && !_p.done && (_b = _o["return"])) _b.call(_o);
        }
        finally { if (e_2) throw e_2.error; }
    }
    var _loop_4 = function (h) {
        if (!(h instanceof Array) || !isId(h[0]) || !(h[1] instanceof Array) || !h[1].every(isId)) {
            throw new AnswerError('JSON answer: h');
        }
        apply(function () {
            if (target.same)
                target.same(h[0], h[1]);
        });
    };
    try {
        for (var _q = __values(list('h')), _r = _q.next(); !_r.done; _r = _q.next()) {
            var h = _r.value;
            _loop_4(h);
        }
    }
    catch (e_3_1) { e_3 = { error: e_3_1 }; }
    finally {
        try {
            if (_r && !_r.done && (_c = _q["return"])) _c.call(_q);
        }
        finally { if (e_3) throw e_3.error; }
    }
    // NaN and the infinities come as strings
    var numbers = function (x) {
        return x instanceof Array && x.every(function (v) { return typeof v === 'number' || v === 'NaN' || v === 'Infinity' || v === '-Infinity'; })
            ? x.map(Number)
            : null;
    };
    var _loop_5 = function (t) {
        var values = t instanceof Array ? numbers(t[2]) : null;
        if (!isId(t[0]) || values === null)
            throw new AnswerError('JSON answer: tv');
        apply(function () {
            if (target.seriesValues)
                target.seriesValues(t[0], !!t[1], values);
        });
    };
    try {
        for (var _s = __values(list('tv')), _t = _s.next(); !_t.done; _t = _s.next()) {
            var t = _t.value;
            _loop_5(t);
        }
    }
    catch (e_4_1) { e_4 = { error: e_4_1 }; }
    finally {
        try {
            if (_t && !_t.done && (_d = _s["return"])) _d.call(_s);
        }
        finally { if (e_4) throw e_4.error; }
    }
    var _loop_6 = function (t) {
        var flat = t instanceof Array && t[2] instanceof Array ? t[2] : null;
        var ok = flat !== null &&
            flat.length % 2 === 0 &&
            flat.every(function (v, i) { return (i % 2 === 0 ? numbers([v]) !== null : typeof v === 'string'); });
        if (!isId(t[0]) || !ok)
            throw new AnswerError('JSON answer: tt');
        var values = flat.map(function (v, i) { return (i % 2 === 0 ? Number(v) : v); });
        apply(function () {
            if (target.seriesTexts)
                target.seriesTexts(t[0], !!t[1], values);
        });
    };
    try {
        for (var _u = __values(list('tt')), _v = _u.next(); !_v.done; _v = _u.next()) {
            var t = _v.value;
            _loop_6(t);
        }
    }
    catch (e_5_1) { e_5 = { error: e_5_1 }; }
    finally {
        try {
            if (_v && !_v.done && (_e = _u["return"])) _e.call(_u);
        }
        finally { if (e_5) throw e_5.error; }
    }
    var _loop_7 = function (t) {
        var values = t instanceof Array ? numbers(t[1]) : null;
        if (!isId(t[0]) || values === null)
            throw new AnswerError('JSON answer: tf');
        apply(function () {
            if (target.seriesFigures)
                target.seriesFigures(t[0], values);
        });
    };
    try {
        for (var _w = __values(list('tf')), _x = _w.next(); !_x.done; _x = _w.next()) {
            var t = _x.value;
            _loop_7(t);
        }
    }
    catch (e_6_1) { e_6 = { error: e_6_1 }; }
    finally {
        try {
            if (_x && !_x.done && (_f = _w["return"])) _f.call(_w);
        }
        finally { if (e_6) throw e_6.error; }
    }
    var _loop_8 = function (h) {
        var chunk = function (c) { return c instanceof Array && c.length === 3 && c.every(isId); };
        if (!(h instanceof Array) || !isId(h[0]) || !(h[1] instanceof Array) || !h[1].every(chunk)) {
            throw new AnswerError('JSON answer: hk');
        }
        apply(function () {
            if (target.sameChunks)
                target.sameChunks(h[0], h[1]);
        });
    };
    try {
        for (var _y = __values(list('hk')), _z = _y.next(); !_z.done; _z = _y.next()) {
            var h = _z.value;
            _loop_8(h);
        }
    }
    catch (e_7_1) { e_7 = { error: e_7_1 }; }
    finally {
        try {
            if (_z && !_z.done && (_g = _y["return"])) _g.call(_y);
        }
        finally { if (e_7) throw e_7.error; }
    }
    var models = list('m');
    var _loop_9 = function (e) {
        if (!(e instanceof Array) || !isId(e[0]) || (e[1] !== null && typeof e[1] !== 'string')) {
            throw new AnswerError('JSON answer: m');
        }
        if (e[1] !== null)
            apply(function () { return target.create(e[0], e[1]); });
    };
    try {
        for (var models_1 = __values(models), models_1_1 = models_1.next(); !models_1_1.done; models_1_1 = models_1.next()) {
            var e = models_1_1.value;
            _loop_9(e);
        }
    }
    catch (e_8_1) { e_8 = { error: e_8_1 }; }
    finally {
        try {
            if (models_1_1 && !models_1_1.done && (_h = models_1["return"])) _h.call(models_1);
        }
        finally { if (e_8) throw e_8.error; }
    }
    var _loop_10 = function (e) {
        if (e.length < 3)
            return "continue";
        apply(function () {
            var m = target.values ? target.values(e[0]) : target.model(e[0]);
            if (m === undefined || m === null) {
                missing++;
                return;
            }
            switch (e[2]) {
                case 'V':
                    // a mantissa past 2^53 comes as a string
                    m.set(typeof e[3] === 'string' ? decimalValue(0, e[4], e[3]) : decimalValue(e[3], e[4]));
                    break;
                case 'N':
                    m.set(NaN);
                    break;
                case 'C':
                case 'Y':
                    m.set(String(e[3]));
                    break;
                case 'B':
                    m.set(e[3] ? 1 : 0);
                    break;
                case 'P':
                    m.set(e[3]);
                    break;
                case 'A': {
                    var attrs = {};
                    var given = e[3] || {};
                    for (var key in given)
                        if (Object.prototype.hasOwnProperty.call(given, key))
                            attrs[key] = target.model(given[key]);
                    m.set_attr(attrs);
                    break;
                }
                case 'L': {
                    var items = e[3] || [];
                    for (var i = 0; i < items.length; i++)
                        if (items[i])
                            m.set_or_push(i, target.model(items[i]));
                    m.trim(items.length);
                    break;
                }
                default:
                    throw new AnswerError("JSON answer: kind ".concat(e[2]));
            }
        });
    };
    try {
        for (var models_2 = __values(models), models_2_1 = models_2.next(); !models_2_1.done; models_2_1 = models_2.next()) {
            var e = models_2_1.value;
            _loop_10(e);
        }
    }
    catch (e_9_1) { e_9 = { error: e_9_1 }; }
    finally {
        try {
            if (models_2_1 && !models_2_1.done && (_j = models_2["return"])) _j.call(models_2);
        }
        finally { if (e_9) throw e_9.error; }
    }
    var _loop_11 = function (c) {
        if (!(c instanceof Array) || !isId(c[0]) || !isId(c[1]))
            throw new AnswerError('JSON answer: c');
        apply(function () { return target.callback(c[0], c[1], !!c[2]); });
    };
    try {
        for (var _0 = __values(list('c')), _1 = _0.next(); !_1.done; _1 = _0.next()) {
            var c = _1.value;
            _loop_11(c);
        }
    }
    catch (e_10_1) { e_10 = { error: e_10_1 }; }
    finally {
        try {
            if (_1 && !_1.done && (_k = _0["return"])) _k.call(_0);
        }
        finally { if (e_10) throw e_10.error; }
    }
    if (doc.p !== undefined)
        apply(function () { return target.poll(doc.p); });
    if (errors > 0) {
        if (errors > 1)
            console.error("[hub] ".concat(errors - 1, " more entries of the answer failed"));
        throw firstError;
    }
    return missing;
}
exports.applyJson = applyJson;
//# sourceMappingURL=HubAnswer.js.map