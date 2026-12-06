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
    /** mode 'on': the hub does not send the branches it has the same (nothing to compare, only counted) */
    function ResyncCheck(minBranch, mode) {
        if (mode === void 0) { mode = 'check'; }
        this.mode = mode;
        // by callback: the range of the root in walk.models and its branches
        this.loads = new Map();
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
            examples: []
        };
        this.walk = new ResyncHash_1.BranchWalk(minBranch);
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
                text += ",".concat(walk.models[b.index]._server_id, ":").concat((0, ResyncHash_1.hashHex)(walk.hashOf(b.index)));
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (branches_1_1 && !branches_1_1.done && (_a = branches_1["return"])) _a.call(branches_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
        this.result.branches += branches.length;
        this.result.models += end - start;
        this.result.hashMs += Date.now() - startedAt;
        return "".concat(text, " ");
    };
    /** the answer of the hub: the branches of cb it has the same */
    ResyncCheck.prototype.same = function (cb, ids) {
        this.verdicts.set(cb, ids);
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
        var ids = this.verdicts.get(cb);
        this.loads["delete"](cb);
        this.verdicts["delete"](cb);
        if (load === undefined)
            return;
        if (ids === undefined) {
            this.result.noVerdict++;
            return;
        }
        var same = new Set(ids);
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
                around.push({ end: branches[k].end, skipped: outer || same.has(walk.models[i]._server_id) });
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