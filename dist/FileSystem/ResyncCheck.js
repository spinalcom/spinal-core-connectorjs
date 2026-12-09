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
exports.ResyncCheck = void 0;
const ResyncHash_1 = require("./ResyncHash");
/**
 * The check mode of the resync hashes (FileSystem.resync_hashes = 'check'). Each model loaded back is asked with its
 * hashes (H, SpinalHub 4.4.0): the hub answers which branches it has the same, then loads the model in full, as
 * without the hashes. Once the load is applied, the models of those branches must be unchanged: one that changed is a
 * miss, a difference the hashes did not see. Nothing depends on the hashes yet: it measures what they would save and
 * proves they are right before they are used.
 */
class ResyncCheck {
    /**
     * mode 'on': the hub does not send the branches it has the same (nothing to compare, only counted). chunks: the hub
     * hashes chunks of lists (SpinalHub 4.5.0, "resync-chunks"), the wide lists are sent in chunks
     */
    constructor(minBranch, mode = 'check', chunks = false) {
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
    command(cb, root) {
        const startedAt = Date.now();
        const walk = this.walk;
        const first = walk.branches.length;
        const start = walk.models.length;
        const index = walk.walk(root);
        const end = walk.models.length;
        // a root another root holds was walked with it: its own hash only, not checked
        const branches = index === start ? walk.branches.slice(first) : [{ index, end: index + 1 }];
        if (index === start)
            this.loads.set(cb, { start, end, branches });
        let text = `H ${cb} ${root._server_id} ${this.mode}`;
        for (const b of branches)
            text += `,${this.key(b)}:${(0, ResyncHash_1.hashHex)(b.hash !== undefined ? b.hash : walk.hashOf(b.index))}`;
        this.result.branches += branches.length;
        this.result.models += end - start;
        this.result.hashMs += Date.now() - startedAt;
        return `${text} `;
    }
    /** how the hub names a branch: its id, or list@start+count for a chunk */
    key(b) {
        const walk = this.walk;
        if (b.list === undefined)
            return String(walk.models[b.index]._server_id);
        return `${walk.models[b.list]._server_id}@${b.start}+${b.count}`;
    }
    verdict(cb) {
        let v = this.verdicts.get(cb);
        if (v === undefined)
            this.verdicts.set(cb, (v = new Set()));
        return v;
    }
    /** the answer of the hub: the branches of cb it has the same */
    same(cb, ids) {
        const v = this.verdict(cb);
        for (const id of ids)
            v.add(String(id));
    }
    /** the answer of the hub: the chunks of cb it has the same, [list, start, count] (after same, in the same answer) */
    sameChunks(cb, chunks) {
        const v = this.verdict(cb);
        for (const [list, start, count] of chunks)
            v.add(`${list}@${start}+${count}`);
    }
    /** a local change meanwhile */
    localChange(model) {
        this.changedHere.add(model);
    }
    /** a value another client changed, pushed meanwhile */
    pushedValue(id) {
        this.pushed.add(id);
    }
    /** the load of cb is applied: the models of the branches the hub had the same must be unchanged */
    loaded(cb) {
        const load = this.loads.get(cb);
        const same = this.verdicts.get(cb);
        this.loads.delete(cb);
        this.verdicts.delete(cb);
        if (load === undefined)
            return;
        if (same === undefined) {
            this.result.noVerdict++;
            return;
        }
        const walk = this.walk;
        // the branches nest (walked depth first): a model is in the innermost one around it, skipped if it or one around it
        // is the same
        const branches = load.branches.slice().sort((a, b) => a.index - b.index || b.end - a.end);
        const around = [];
        let k = 0;
        for (let i = load.start; i < load.end; i++) {
            while (around.length > 0 && around[around.length - 1].end <= i)
                around.pop();
            while (k < branches.length && branches[k].index === i) {
                const outer = around.length > 0 && around[around.length - 1].skipped;
                around.push({ end: branches[k].end, skipped: outer || same.has(this.key(branches[k])) });
                k++;
            }
            if (around.length === 0 || !around[around.length - 1].skipped || walk.opaque[i])
                continue;
            this.result.wouldSkip++;
            // not sent: unchanged unless changed here or pushed since (no comparison)
            if (this.mode === 'on')
                continue;
            const model = walk.models[i];
            const now = (0, ResyncHash_1.ownHash)(model, this.tmp);
            if (now === undefined || (0, ResyncHash_1.sameHash)(now, walk.ownOf(i)))
                continue;
            if (this.changedHere.has(model))
                this.result.changedHere++;
            else if (this.pushed.has(model._server_id))
                this.result.changedByOthers++;
            else {
                this.result.misses++;
                const type = model.constructor._constructorName || model.constructor.name;
                if (this.result.examples.length < 10)
                    this.result.examples.push({ id: model._server_id, type });
            }
        }
    }
    /** one line for the log */
    summary() {
        const r = this.result;
        const pct = r.models > 0 ? ((100 * r.wouldSkip) / r.models).toFixed(1) : '0';
        if (r.mode === 'on') {
            let on = `${r.models} models, ${r.wouldSkip} (${pct}%) not sent by the hub (the same), ${r.branches} hashes sent, ${r.hashMs} ms hashing`;
            if (r.noVerdict)
                on += `, ${r.noVerdict} loads without the answer of the hub`;
            return on;
        }
        let line = `${r.models} models, ${r.wouldSkip} (${pct}%) would not have been sent, ${r.branches} hashes sent, ${r.hashMs} ms hashing, ${r.misses} misses`;
        if (r.changedByOthers)
            line += `, ${r.changedByOthers} changed by other clients meanwhile`;
        if (r.changedHere)
            line += `, ${r.changedHere} changed here meanwhile`;
        if (r.noVerdict)
            line += `, ${r.noVerdict} loads without the answer of the hub`;
        if (r.examples.length)
            line += ` (missed: ${r.examples.map((e) => `${e.id} ${e.type}`).join(', ')})`;
        return line;
    }
}
exports.ResyncCheck = ResyncCheck;
//# sourceMappingURL=ResyncCheck.js.map