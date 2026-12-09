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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChangeOrder = void 0;
/** stands for a model whose values are kept aside: it records what the answer does to it */
var Recorder = /** @class */ (function () {
    function Recorder() {
        this.calls = [];
    }
    Recorder.prototype.set = function () {
        var args = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            args[_i] = arguments[_i];
        }
        this.calls.push(['set', args]);
    };
    Recorder.prototype.set_attr = function () {
        var args = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            args[_i] = arguments[_i];
        }
        this.calls.push(['set_attr', args]);
    };
    Recorder.prototype.set_or_push = function () {
        var args = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            args[_i] = arguments[_i];
        }
        this.calls.push(['set_or_push', args]);
    };
    Recorder.prototype.trim = function () {
        var args = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            args[_i] = arguments[_i];
        }
        this.calls.push(['trim', args]);
    };
    return Recorder;
}());
/** stands for a model whose values are dropped */
var DROPPED = { set: function () { }, set_attr: function () { }, set_or_push: function () { }, trim: function () { } };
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
var ChangeOrder = /** @class */ (function () {
    /** queued: a model changed locally that waits for a next request (in FileSystem._objects_to_send) */
    function ChangeOrder(queued) {
        this.queued = queued;
        // the models the request in flight carries (taken from FileSystem._objects_to_send), and when it left
        this.inFlight = null;
        this.inFlightAt = 0;
        // by server id: the number of the last change of this client the hub answered (only the models it changed)
        this.answered = new Map();
        // by server id: the newest value a push brought while the model had a change not answered, with its number
        this.held = new Map();
        // what the push being applied does with the values of a model, by server id
        this.decisions = new Map();
    }
    /** a request leaves with these models (and those of the attempts it sends again) */
    ChangeOrder.prototype.sending = function (taken) {
        this.inFlight = taken.length > 0 ? new Set(taken) : null;
        this.inFlightAt = Date.now();
    };
    /** the answer to a POST: the number of a change of this client */
    ChangeOrder.prototype.changeAnswered = function (id, order) {
        var known = this.answered.get(id);
        if (known === undefined || order > known)
            this.answered.set(id, order);
        // a new entry goes last: the oldest go first
        if (this.answered.size > ChangeOrder.keep) {
            var oldest = this.answered.keys().next().value;
            if (oldest !== undefined)
                this.answered.delete(oldest);
        }
    };
    /** a local change the hub has not answered yet: still queued, or in the request in flight */
    ChangeOrder.prototype.pending = function (model) {
        if (this.queued(model))
            return true;
        if (this.inFlight === null || !this.inFlight.has(model))
            return false;
        // a request never answered (lost): its models take the values again
        return Date.now() - this.inFlightAt <= ChangeOrder.wait;
    };
    /** a push: the number of the value of model id that follows */
    ChangeOrder.prototype.pushed = function (id, order, model) {
        if (model !== undefined && this.pending(model)) {
            var held = this.held.get(id);
            // a push writes the whole value of a model: the newest one held replaces the others
            if (held !== undefined && held.order > order)
                this.decisions.set(id, 'drop');
            else {
                this.held.set(id, { order: order, recorder: new Recorder() });
                this.decisions.set(id, 'hold');
            }
            return;
        }
        // a value held for a request never answered is older than this one
        this.held.delete(id);
        var known = this.answered.get(id);
        if (known === undefined)
            return;
        // written before the last change of this client the hub answered (that answer came first, on the other connection)
        if (order <= known)
            this.decisions.set(id, 'drop');
        else
            this.answered.set(id, order);
    };
    /** what the values of model id set in the answer being applied: the model, or what stands for it */
    ChangeOrder.prototype.values = function (id, model) {
        if (model === undefined || model === null || this.decisions.size === 0)
            return model;
        var decision = this.decisions.get(id);
        if (decision === undefined)
            return model;
        if (decision === 'drop')
            return DROPPED;
        var held = this.held.get(id);
        return held === undefined ? DROPPED : held.recorder;
    };
    /** the push applied: its decisions end with it */
    ChangeOrder.prototype.endPush = function () {
        this.decisions.clear();
    };
    /**
     * the answer to the request that carried taken is applied: their changes are answered. A value held for one of them
     * is applied (through apply) if the hub wrote it after the change
     */
    ChangeOrder.prototype.requestAnswered = function (taken, apply) {
        var e_1, _a;
        this.inFlight = null;
        if (this.held.size === 0)
            return;
        try {
            for (var taken_1 = __values(taken), taken_1_1 = taken_1.next(); !taken_1_1.done; taken_1_1 = taken_1.next()) {
                var model = taken_1_1.value;
                // changed again since: the next request answers it
                if (this.queued(model))
                    continue;
                var id = model._server_id;
                if (id == null)
                    continue;
                var held = this.held.get(id);
                if (held === undefined)
                    continue;
                this.held.delete(id);
                var known = this.answered.get(id);
                if (known === undefined || held.order > known) {
                    if (known !== undefined)
                        this.answered.set(id, held.order);
                    apply(model, held.recorder.calls);
                }
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (taken_1_1 && !taken_1_1.done && (_a = taken_1.return)) _a.call(taken_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
    };
    /** a new session: the numbers of the previous one say nothing anymore */
    ChangeOrder.prototype.reset = function () {
        this.inFlight = null;
        this.answered.clear();
        this.held.clear();
        this.decisions.clear();
    };
    /** models whose last answered change is remembered (the oldest are forgotten past it) */
    ChangeOrder.keep = 10000;
    /** ms after which a request not answered no longer holds the values of its models */
    ChangeOrder.wait = 60000;
    return ChangeOrder;
}());
exports.ChangeOrder = ChangeOrder;
//# sourceMappingURL=ChangeOrder.js.map