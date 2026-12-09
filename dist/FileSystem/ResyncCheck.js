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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResyncCheck = void 0;
var ResyncHash_1 = require("./ResyncHash");
/**
 * The check mode of the resync hashes (FileSystem.resync_hashes = 'check'). Each model loaded back is asked with its
 * hashes (H, SpinalHub 4.4.0): the hub answers which branches it has the same, then loads the model in full, as
 * without the hashes. Once the load is applied, the models of those branches must be unchanged: one that changed is a
 * miss, a difference the hashes did not see. Nothing depends on the hashes yet: it measures what they would save and
 * proves they are right before they are used.
 */
var ResyncCheck = /** @class */ (function () {
    /**
     * mode 'on': the hub does not send the branches it has the same (nothing to compare, only counted). chunks: the hub
     * hashes chunks of lists (SpinalHub 4.5.0, "resync-chunks"), the wide lists are sent in chunks
     */
    function ResyncCheck(minBranch, mode, chunks) {
        if (mode === void 0) { mode = 'check'; }
        if (chunks === void 0) { chunks = false; }
        this.mode = mode;
        // by callback: the range of the root in walk.models and its branches
        this.loads = new Map();
        // by callback: the branches (their id) and chunks (list@start+count) the hub has the same
        this.verdicts = new Map();
        this.changedHere = new Set();
        this.pushed = new Set();
        this.tmp = new Uint32Array(4);
        this.result = {
            mode: 'check',
            models: 0,
            wouldSkip: 0,
            branches: 0,
            hashMs: 0,
            misses: 0,
            changedByOthers: 0,
            changedHere: 0,
            noVerdict: 0,
            examples: [],
        };
        this.walk = new ResyncHash_1.BranchWalk(minBranch, chunks);
        this.result.mode = mode;
    }
    /** the command loading root back with its hashes, for the callback cb */
    ResyncCheck.prototype.command = function (cb, root) {
        var e_1, _a;
        var startedAt = Date.now();
        var walk = this.walk;
        var first = walk.branches.length;
        var start = walk.models.length;
        var index = walk.walk(root);
        var end = walk.models.length;
        // a root another root holds was walked with it: its own hash only, not checked
        var branches = index === start ? walk.branches.slice(first) : [{ index: index, end: index + 1 }];
        if (index === start)
            this.loads.set(cb, { start: start, end: end, branches: branches });
        var text = "H ".concat(cb, " ").concat(root._server_id, " ").concat(this.mode);
        try {
            for (var branches_1 = __values(branches), branches_1_1 = branches_1.next(); !branches_1_1.done; branches_1_1 = branches_1.next()) {
                var b = branches_1_1.value;
                text += ",".concat(this.key(b), ":").concat((0, ResyncHash_1.hashHex)(b.hash !== undefined ? b.hash : walk.hashOf(b.index)));
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (branches_1_1 && !branches_1_1.done && (_a = branches_1.return)) _a.call(branches_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
        this.result.branches += branches.length;
        this.result.models += end - start;
        this.result.hashMs += Date.now() - startedAt;
        return "".concat(text, " ");
    };
    /** how the hub names a branch: its id, or list@start+count for a chunk */
    ResyncCheck.prototype.key = function (b) {
        var walk = this.walk;
        if (b.list === undefined)
            return String(walk.models[b.index]._server_id);
        return "".concat(walk.models[b.list]._server_id, "@").concat(b.start, "+").concat(b.count);
    };
    ResyncCheck.prototype.verdict = function (cb) {
        var v = this.verdicts.get(cb);
        if (v === undefined)
            this.verdicts.set(cb, (v = new Set()));
        return v;
    };
    /** the answer of the hub: the branches of cb it has the same */
    ResyncCheck.prototype.same = function (cb, ids) {
        var e_2, _a;
        var v = this.verdict(cb);
        try {
            for (var ids_1 = __values(ids), ids_1_1 = ids_1.next(); !ids_1_1.done; ids_1_1 = ids_1.next()) {
                var id = ids_1_1.value;
                v.add(String(id));
            }
        }
        catch (e_2_1) { e_2 = { error: e_2_1 }; }
        finally {
            try {
                if (ids_1_1 && !ids_1_1.done && (_a = ids_1.return)) _a.call(ids_1);
            }
            finally { if (e_2) throw e_2.error; }
        }
    };
    /** the answer of the hub: the chunks of cb it has the same, [list, start, count] (after same, in the same answer) */
    ResyncCheck.prototype.sameChunks = function (cb, chunks) {
        var e_3, _a;
        var v = this.verdict(cb);
        try {
            for (var chunks_1 = __values(chunks), chunks_1_1 = chunks_1.next(); !chunks_1_1.done; chunks_1_1 = chunks_1.next()) {
                var _b = __read(chunks_1_1.value, 3), list = _b[0], start = _b[1], count = _b[2];
                v.add("".concat(list, "@").concat(start, "+").concat(count));
            }
        }
        catch (e_3_1) { e_3 = { error: e_3_1 }; }
        finally {
            try {
                if (chunks_1_1 && !chunks_1_1.done && (_a = chunks_1.return)) _a.call(chunks_1);
            }
            finally { if (e_3) throw e_3.error; }
        }
    };
    /** a local change meanwhile */
    ResyncCheck.prototype.localChange = function (model) {
        this.changedHere.add(model);
    };
    /** a value another client changed, pushed meanwhile */
    ResyncCheck.prototype.pushedValue = function (id) {
        this.pushed.add(id);
    };
    /** the load of cb is applied: the models of the branches the hub had the same must be unchanged */
    ResyncCheck.prototype.loaded = function (cb) {
        var load = this.loads.get(cb);
        var same = this.verdicts.get(cb);
        this.loads.delete(cb);
        this.verdicts.delete(cb);
        if (load === undefined)
            return;
        if (same === undefined) {
            this.result.noVerdict++;
            return;
        }
        var walk = this.walk;
        // the branches nest (walked depth first): a model is in the innermost one around it, skipped if it or one around it
        // is the same
        var branches = load.branches.slice().sort(function (a, b) { return a.index - b.index || b.end - a.end; });
        var around = [];
        var k = 0;
        for (var i = load.start; i < load.end; i++) {
            while (around.length > 0 && around[around.length - 1].end <= i)
                around.pop();
            while (k < branches.length && branches[k].index === i) {
                var outer = around.length > 0 && around[around.length - 1].skipped;
                around.push({ end: branches[k].end, skipped: outer || same.has(this.key(branches[k])) });
                k++;
            }
            if (around.length === 0 || !around[around.length - 1].skipped || walk.opaque[i])
                continue;
            this.result.wouldSkip++;
            // not sent: unchanged unless changed here or pushed since (no comparison)
            if (this.mode === 'on')
                continue;
            var model = walk.models[i];
            var now = (0, ResyncHash_1.ownHash)(model, this.tmp);
            if (now === undefined || (0, ResyncHash_1.sameHash)(now, walk.ownOf(i)))
                continue;
            if (this.changedHere.has(model))
                this.result.changedHere++;
            else if (this.pushed.has(model._server_id))
                this.result.changedByOthers++;
            else {
                this.result.misses++;
                var type = model.constructor._constructorName || model.constructor.name;
                if (this.result.examples.length < 10)
                    this.result.examples.push({ id: model._server_id, type: type });
            }
        }
    };
    /** one line for the log */
    ResyncCheck.prototype.summary = function () {
        var r = this.result;
        var pct = r.models > 0 ? ((100 * r.wouldSkip) / r.models).toFixed(1) : '0';
        if (r.mode === 'on') {
            var on = "".concat(r.models, " models, ").concat(r.wouldSkip, " (").concat(pct, "%) not sent by the hub (the same), ").concat(r.branches, " hashes sent, ").concat(r.hashMs, " ms hashing");
            if (r.noVerdict)
                on += ", ".concat(r.noVerdict, " loads without the answer of the hub");
            return on;
        }
        var line = "".concat(r.models, " models, ").concat(r.wouldSkip, " (").concat(pct, "%) would not have been sent, ").concat(r.branches, " hashes sent, ").concat(r.hashMs, " ms hashing, ").concat(r.misses, " misses");
        if (r.changedByOthers)
            line += ", ".concat(r.changedByOthers, " changed by other clients meanwhile");
        if (r.changedHere)
            line += ", ".concat(r.changedHere, " changed here meanwhile");
        if (r.noVerdict)
            line += ", ".concat(r.noVerdict, " loads without the answer of the hub");
        if (r.examples.length)
            line += " (missed: ".concat(r.examples.map(function (e) { return "".concat(e.id, " ").concat(e.type); }).join(', '), ")");
        return line;
    };
    return ResyncCheck;
}());
exports.ResyncCheck = ResyncCheck;
//# sourceMappingURL=ResyncCheck.js.map