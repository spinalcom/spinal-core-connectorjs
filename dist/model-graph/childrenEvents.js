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
exports.watchChildren = watchChildren;
// SpinalNode.onChildren on both layouts. A node of the hub: the events of the connector (GraphNode.onChildren),
// with the static ids first, as this library names children. A classic node: the same events, made from the
// relation models of the node (their lists of child ids) at each round of the binds where one of them changed.
const FileSystem_1 = require("../FileSystem/FileSystem");
const GraphNode_1 = require("../graph/GraphNode");
const Model_1 = require("../Models/Model");
const BindProcess_1 = require("../Processes/BindProcess");
const constants_1 = require("./constants");
const NativeNode_1 = require("./Nodes/NativeNode");
/** node.onChildren([relation,] callback): the function that stops it */
function watchChildren(node, a, b) {
    const relation = typeof a === 'function' ? undefined : a;
    const callback = (typeof a === 'function' ? a : b);
    if (typeof callback !== 'function')
        throw new TypeError('a callback is expected');
    if (relation !== undefined && (typeof relation !== 'string' || relation.length === 0))
        throw new TypeError('a relation name is expected');
    if ((0, NativeNode_1.isNative)(node)) {
        const fromHub = (e) => {
            const event = {
                node,
                relation: e.relation,
                relationType: constants_1.SPINAL_RELATION_PTR_LST_TYPE,
                added: e.added === undefined ? undefined : e.addedStaticIds,
                removed: e.removed === undefined ? undefined : e.removedStaticIds,
                count: e.count,
                listed: e.listed,
                local: e.local,
                layout: 'native',
            };
            if (e.added !== undefined) {
                event.addedServerIds = e.added;
                event.removedServerIds = e.removed;
            }
            if (e.refused)
                event.refused = true;
            if (e.created)
                event.created = true;
            if (e.deleted)
                event.deleted = true;
            callback(event);
        };
        return relation === undefined ? GraphNode_1.nodeInternals.watchLinks(node, false, fromHub) : GraphNode_1.nodeInternals.watchLinks(node, false, relation, fromHub);
    }
    return watchClassic(node, relation, callback);
}
const classicWatches = new WeakMap();
const base = Model_1.Model.prototype;
/** each change of the model (or of a model under it) is noted as made by this program or by the hub */
function noteSource(w, model) {
    if (w.seen.has(model))
        return;
    w.seen.set(model, { local: false, hub: false });
    const own = Object.getPrototypeOf(model)._signal_change || base._signal_change;
    Object.defineProperty(model, '_signal_change', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function (level) {
            const seen = w.seen.get(model);
            if (seen !== undefined) {
                if (FileSystem_1.FileSystem._sig_server)
                    seen.local = true;
                else
                    seen.hub = true;
            }
            return own.call(this, level);
        },
    });
}
function forgetSource(model) {
    if (Object.prototype.hasOwnProperty.call(model, '_signal_change'))
        delete model._signal_change;
}
/** the relations of a classic node by name: their models, the type of the first, the static ids of their children */
function relationsOf(node) {
    const out = new Map();
    const children = node.children;
    if (!(children instanceof Model_1.Model))
        return out;
    for (const [type, relationMap] of children) {
        if (!(relationMap instanceof Model_1.Model))
            continue;
        for (const name of relationMap.keys()) {
            const relation = relationMap.getElement(name);
            if (!(relation instanceof Model_1.Model))
                continue;
            let entry = out.get(name);
            if (entry === undefined)
                out.set(name, (entry = { type: typeof relation.getType === 'function' ? relation.getType() : type, models: [] }));
            entry.models.push(relation);
        }
    }
    return out;
}
function idsOf(models) {
    const ids = [];
    for (const relation of models) {
        for (const id of relation.getChildrenIds())
            ids.push(id);
    }
    return ids;
}
function wanted(w, name) {
    for (const sub of w.subs)
        if (sub.relation === undefined || sub.relation === name)
            return true;
    return false;
}
function classicRound(w) {
    if (classicWatches.get(w.node) !== w)
        return;
    const now = relationsOf(w.node);
    const mapSeen = w.node.children instanceof Model_1.Model ? w.seen.get(w.node.children) : undefined;
    const whoOf = (models, fallback) => {
        let local = false;
        let hub = false;
        for (const model of models || []) {
            const seen = w.seen.get(model);
            if (seen === undefined)
                continue;
            local = local || seen.local;
            hub = hub || seen.hub;
        }
        if (!local && !hub && fallback !== undefined)
            return fallback.local && !fallback.hub;
        // (a round where this program and the hub both changed the relation: told as the hub's)
        return local && !hub;
    };
    const events = [];
    const names = Array.from(now.keys());
    w.snap.forEach((_, name) => {
        if (!now.has(name))
            names.push(name);
    });
    const next = new Map();
    for (const name of names) {
        const cur = now.get(name);
        const prev = w.snap.get(name);
        if (!wanted(w, name)) {
            if (cur !== undefined)
                next.set(name, { ids: prev !== undefined ? prev.ids : idsOf(cur.models), type: cur.type, models: cur.models });
            continue;
        }
        if (cur === undefined) {
            events.push({
                node: w.node, relation: name, relationType: prev.type, added: [], removed: prev.ids.slice(), count: 0, listed: true,
                local: whoOf(prev.models, mapSeen), deleted: true, layout: 'classic',
            });
            continue;
        }
        // (a relation whose models are the same and did not change in this round: as it was)
        const same = prev !== undefined && prev.models.length === cur.models.length && prev.models.every((m, i) => m === cur.models[i]);
        const changed = !same || cur.models.some((m) => m.has_been_modified());
        const ids = changed || prev === undefined ? idsOf(cur.models) : prev.ids;
        next.set(name, { ids, type: cur.type, models: cur.models });
        for (const model of cur.models)
            noteSource(w, model);
        if (!changed && prev !== undefined)
            continue;
        // the change, as multisets of ids
        const had = new Map();
        for (const id of prev !== undefined ? prev.ids : [])
            had.set(id, (had.get(id) || 0) + 1);
        const added = [];
        for (const id of ids) {
            const n = had.get(id);
            if (n)
                had.set(id, n - 1);
            else
                added.push(id);
        }
        const removed = [];
        for (const id of prev !== undefined ? prev.ids : []) {
            const n = had.get(id);
            if (!n)
                continue;
            had.set(id, n - 1);
            removed.push(id);
        }
        if (prev !== undefined && added.length === 0 && removed.length === 0)
            continue;
        const event = {
            node: w.node, relation: name, relationType: cur.type, added, removed, count: ids.length, listed: true,
            local: prev === undefined ? whoOf(undefined, mapSeen) || whoOf(cur.models) : whoOf(cur.models), layout: 'classic',
        };
        if (prev === undefined)
            event.created = true;
        events.push(event);
    }
    w.snap = next;
    // the models no longer under the node are not watched any more
    w.seen.forEach((_, model) => {
        if (model === w.node.children)
            return;
        let kept = false;
        next.forEach((entry) => (kept = kept || entry.models.indexOf(model) >= 0));
        if (!kept) {
            forgetSource(model);
            w.seen.delete(model);
        }
    });
    w.seen.forEach((seen) => {
        seen.local = false;
        seen.hub = false;
    });
    let failed;
    for (const event of events) {
        for (const sub of w.subs.slice()) {
            if ((sub.relation !== undefined && sub.relation !== event.relation) || w.subs.indexOf(sub) < 0)
                continue;
            try {
                sub.callback(event);
            }
            catch (error) {
                if (failed === undefined)
                    failed = [];
                failed.push(error);
            }
        }
    }
    if (failed !== undefined) {
        for (const error of failed) {
            setTimeout(() => {
                throw error;
            }, 0);
        }
    }
}
function watchClassic(node, relation, callback) {
    let w = classicWatches.get(node);
    if (w === undefined) {
        const made = { node, subs: [], snap: new Map(), seen: new Map(), process: undefined };
        // (bound to the node: node.children, and the relations under it, signal it)
        made.process = new BindProcess_1.BindProcess(node, false, () => classicRound(made));
        if (node.children instanceof Model_1.Model)
            noteSource(made, node.children);
        relationsOf(node).forEach((entry, name) => {
            made.snap.set(name, { ids: idsOf(entry.models), type: entry.type, models: entry.models });
            for (const model of entry.models)
                noteSource(made, model);
        });
        classicWatches.set(node, (w = made));
    }
    const sub = { relation, callback };
    w.subs.push(sub);
    const watch = w;
    return () => {
        const at = watch.subs.indexOf(sub);
        if (at < 0)
            return;
        watch.subs.splice(at, 1);
        if (watch.subs.length > 0)
            return;
        node.unbind(watch.process);
        watch.seen.forEach((_, model) => forgetSource(model));
        watch.seen.clear();
        if (classicWatches.get(node) === watch)
            classicWatches.delete(node);
    };
}
//# sourceMappingURL=childrenEvents.js.map