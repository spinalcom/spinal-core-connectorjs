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
exports.OwnChanges = void 0;
/**
 * What this program put in a list and took out of it lately, that the hub may have lost when it restarts
 * (HubConnection.noteOwn). One note per item, the last: a list items go through all the time (the last hundred events)
 * holds no more than its items and the ones of the hub it lost, however long the hub is away.
 */
class OwnChanges {
    constructor() {
        /** in a request that left */
        this.sent = new Map();
        /** not written yet: true, taken out. They come after what was sent */
        this.waiting = new Map();
    }
    size() {
        return this.sent.size + this.waiting.size;
    }
    note(item, out) {
        // put here and taken out before any hub had it: nothing to tell
        if (out && item._server_id == null && !this.sent.has(item))
            this.waiting.delete(item);
        else
            this.waiting.set(item, out);
    }
    /** the last change of item here: true, taken out; undefined: none */
    last(item) {
        var _a;
        const out = this.waiting.get(item);
        return out === undefined ? (_a = this.sent.get(item)) === null || _a === void 0 ? void 0 : _a.out : out;
    }
    /** before: the notes of another connection on the same list, begun earlier (the last change of an item is the one here) */
    follow(before) {
        before.sent.forEach((own, item) => this.last(item) === undefined && this.sent.set(item, own));
        before.waiting.forEach((out, item) => this.last(item) === undefined && this.waiting.set(item, out));
    }
    /** what waits is written in a request */
    leave(at, batch) {
        this.waiting.forEach((out, item) => this.sent.set(item, { out, at, batch }));
        this.waiting.clear();
    }
    /** the hub does not have that request (undefined: any of them): its changes wait again */
    lost(batch) {
        this.sent.forEach((own, item) => {
            if (batch === undefined || own.batch === batch)
                this.waitAgain(item, own.out);
        });
    }
    /** the ones the list of the hub (theirs) does not have wait again */
    lostUnless(theirs) {
        const there = new Set(theirs);
        this.sent.forEach(({ out }, item) => {
            if (there.has(item) === out)
                this.waitAgain(item, out);
        });
    }
    waitAgain(item, out) {
        this.sent.delete(item);
        // (changed since: that change is the last)
        if (!this.waiting.has(item))
            this.waiting.set(item, out);
    }
    /** takes away the ones sent the hub has for sure, and gives them */
    take(sure) {
        const taken = new Map();
        this.sent.forEach((own, item) => {
            if (!sure(own))
                return;
            taken.set(item, own);
            this.sent.delete(item);
        });
        return taken;
    }
    /**
     * Compared with the list of the hub (theirs) after a restart, mine being the one to have: what that one has was
     * written, a second restart may lose it still. It keeps its date: dated from now, a program whose hub restarts every
     * few seconds kept its changes for ever, and made them again over the ones others made since. What it does not have
     * is to be sent again, unless the list here does not have it either. undefined: nothing is left
     */
    compared(mine, theirs, batch) {
        const inMine = new Set(mine);
        const inTheirs = new Set(theirs);
        const left = new OwnChanges();
        const look = (item, out, at) => {
            if (inTheirs.has(item) !== out)
                left.sent.set(item, { out, at, batch });
            else if (inMine.has(item) !== out)
                left.waiting.set(item, out);
        };
        const now = Date.now();
        this.sent.forEach(({ out, at }, item) => this.waiting.has(item) || look(item, out, at));
        this.waiting.forEach((out, item) => look(item, out, now));
        return left.size() > 0 ? left : undefined;
    }
}
exports.OwnChanges = OwnChanges;
//# sourceMappingURL=OwnChanges.js.map