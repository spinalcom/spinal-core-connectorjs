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
exports.ChangeOrder = exports.DROPPED = void 0;
/** stands for a model whose values are kept aside: it records what the answer does to it */
class Recorder {
    /** order: the number of the value recorded; before: the value held so far, which this one replaces */
    constructor(order, before) {
        this.order = order;
        this.before = before;
        this.calls = [];
        /** the number of the value each call came with */
        this.orders = [];
    }
    whole(method, args) {
        this.before = undefined;
        this.calls.push([method, args]);
        this.orders.push(this.order);
    }
    set(...args) {
        this.whole('set', args);
    }
    set_attr(...args) {
        this.whole('set_attr', args);
    }
    set_or_push(...args) {
        this.whole('set_or_push', args);
    }
    trim(...args) {
        this.whole('trim', args);
    }
    /** a whole list with its version (SpinalHub list-delta) */
    _list_set(...args) {
        this.whole('_list_set', args);
    }
    /**
     * a change of a list: not a whole value, it comes after what was held (the list it applies to, the changes before
     * it). The list checks the version of each when they are applied
     */
    _list_splice(...args) {
        if (this.before !== undefined) {
            this.calls = this.before.calls.concat(this.calls);
            this.orders = this.before.orders.concat(this.orders);
            this.before = undefined;
        }
        if (this.calls.length >= Recorder.max_calls) {
            // too many to keep: one that cannot be applied, the whole list is asked when they are
            this.calls = [];
            this.orders = [];
            args = [0, undefined, 0, 0, [], 0];
        }
        this.calls.push(['_list_splice', args]);
        this.orders.push(this.order);
    }
    /** the calls that came with a value numbered after order (all of them: undefined) */
    after(order) {
        if (order === undefined || this.orders.length === 0 || this.orders[0] > order)
            return this.calls;
        return this.calls.filter((call, i) => this.orders[i] > order);
    }
}
Recorder.max_calls = 256;
/**
 * The numbers of the models changed last, at least keep() of them. A model changed again is a recent one: kept by the
 * order of the first change, a value changed all along was forgotten as soon as a program had created 10,000 models, and
 * a push that brought an older value of it was applied
 */
class Recent {
    constructor(keep) {
        this.keep = keep;
        this.latest = new Map();
        this.before = new Map();
    }
    get(id) {
        const order = this.latest.get(id);
        return order === undefined ? this.before.get(id) : order;
    }
    set(id, order) {
        if (this.latest.size >= this.keep() && !this.latest.has(id)) {
            this.before = this.latest;
            this.latest = new Map();
        }
        this.latest.set(id, order);
    }
    clear() {
        this.latest.clear();
        this.before.clear();
    }
}
/** stands for a model whose values are dropped */
exports.DROPPED = {
    set() { },
    set_attr() { },
    set_or_push() { },
    trim() { },
    _list_set() { },
    _list_splice() { },
};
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
class ChangeOrder {
    /** queued: a model changed locally that waits for a next request (in FileSystem._objects_to_send) */
    constructor(queued) {
        this.queued = queued;
        // the models the request in flight carries (taken from FileSystem._objects_to_send), and when it left
        this.inFlight = null;
        this.inFlightAt = 0;
        // by server id: the number of the last change of this client the hub answered (only the models it changed)
        this.answered = new Recent(() => ChangeOrder.keep);
        // the same for the models a request made: a list of thousands of items names as many in each request, the number of a
        // value changed two seconds before was forgotten, and a push on its way put its older state over the change
        this.made = new Recent(() => ChangeOrder.keep);
        // by server id: the newest value a push brought while the model had a change not answered, with its number
        this.held = new Map();
        // what the push being applied does with the values of a model, by server id
        this.decisions = new Map();
    }
    /** a request leaves with these models (and those of the attempts it sends again) */
    sending(taken) {
        this.inFlight = taken.length > 0 ? new Set(taken) : null;
        this.inFlightAt = Date.now();
    }
    /** the same for a request another connection of the program to the same hub sends */
    alsoSending(taken) {
        this.sending(this.inFlight === null ? taken : [...this.inFlight, ...taken]);
    }
    /**
     * the answer of the request with these models will not come: the values kept aside for them are asked again. Gives what
     * keeps each aside again, for a hub that cannot be asked
     */
    notAnswered(taken) {
        this.inFlight = null;
        const back = new Map();
        for (const model of taken) {
            const id = model._server_id;
            const held = id == null ? undefined : this.held.get(id);
            if (held === undefined)
                continue;
            this.held.delete(id);
            back.set(model, () => void (this.held.has(id) || this.held.set(id, held)));
        }
        return back;
    }
    /** the value kept aside for the model id, undefined when none is */
    asideValue(id) {
        var _a;
        const calls = (_a = this.held.get(id)) === null || _a === void 0 ? void 0 : _a.recorder.calls;
        const last = calls && calls[calls.length - 1];
        return last !== undefined && last[0] === 'set' ? last[1][0] : undefined;
    }
    /** a push waits for this model */
    keepsAside(model) {
        return model._server_id != null && this.held.has(model._server_id);
    }
    /** the answer to a POST: the number of a change of this client */
    changeAnswered(id, order, model) {
        const known = this.answeredOrder(id);
        if (known !== undefined && order <= known)
            return;
        (model !== undefined && this.inFlight !== null && this.inFlight.has(model) ? this.answered : this.made).set(id, order);
    }
    /** a local change the hub has not answered yet: still queued, or in the request in flight */
    pending(model) {
        if (this.queued(model))
            return true;
        if (this.inFlight === null || !this.inFlight.has(model))
            return false;
        // a request never answered (lost): its models take the values again
        return Date.now() - this.inFlightAt <= ChangeOrder.wait;
    }
    /** a push: the number of the value of model id that follows */
    pushed(id, order, model) {
        if (model !== undefined && this.pending(model)) {
            const held = this.held.get(id);
            // a push writes the whole value of a model: the newest one held replaces the others
            if (held !== undefined && held.order > order)
                this.decisions.set(id, 'drop');
            else {
                this.held.set(id, { order, recorder: new Recorder(order, held && held.recorder) });
                this.decisions.set(id, 'hold');
            }
            return;
        }
        // a value held for a request never answered is older than this one
        this.held.delete(id);
        const known = this.answeredOrder(id);
        if (known === undefined)
            return;
        // written before the last change of this client the hub answered (that answer came first, on the other connection)
        if (order <= known)
            this.decisions.set(id, 'drop');
        else
            this.answered.set(id, order);
    }
    /** what the values of model id set in the answer being applied: the model, or what stands for it */
    values(id, model) {
        if (model === undefined || model === null || this.decisions.size === 0)
            return model;
        const decision = this.decisions.get(id);
        if (decision === undefined)
            return model;
        if (decision === 'drop')
            return exports.DROPPED;
        const held = this.held.get(id);
        return held === undefined ? exports.DROPPED : held.recorder;
    }
    /** the push applied: its decisions end with it */
    endPush() {
        this.decisions.clear();
    }
    /**
     * the answer to the request that carried taken is applied: their changes are answered. A value held for one of them
     * is applied (through apply) if the hub wrote it after the change
     */
    requestAnswered(taken, apply) {
        this.inFlight = null;
        this.release(taken, apply);
    }
    /** the values kept aside for these models are applied, those the hub wrote after their last change. waits: what changed since does */
    release(taken, apply, waits = false) {
        if (this.held.size === 0)
            return;
        for (const model of taken) {
            // changed again since: the next request answers it
            if (!waits && this.queued(model))
                continue;
            const id = model._server_id;
            if (id == null)
                continue;
            const held = this.held.get(id);
            if (held === undefined)
                continue;
            this.held.delete(id);
            const known = this.answeredOrder(id);
            if (known === undefined || held.order > known) {
                if (known !== undefined)
                    this.answered.set(id, held.order);
                // (the changes of a list held come with the ones before them: only those written after the change)
                apply(model, held.recorder.after(known));
            }
        }
    }
    /**
     * the number of the last change of model id the hub answered to this client, or of a push of the hub numbered after
     * it (undefined: none known)
     */
    answeredOrder(id) {
        if (id == null)
            return undefined;
        const changed = this.answered.get(id);
        const made = this.made.get(id);
        return changed === undefined || (made !== undefined && made > changed) ? made : changed;
    }
    /** a new session: the numbers of the previous one say nothing anymore */
    reset() {
        this.inFlight = null;
        this.answered.clear();
        this.made.clear();
        this.held.clear();
        this.decisions.clear();
    }
}
exports.ChangeOrder = ChangeOrder;
/** models whose last answered change is remembered, at least (up to twice as many) */
ChangeOrder.keep = 10000;
/** ms after which a request not answered no longer holds the values of its models */
ChangeOrder.wait = 60000;
//# sourceMappingURL=ChangeOrder.js.map