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
exports.debounced = debounced;
/**
 * func runs once the calls stopped for wait() ms, and at the latest maxWait() ms after the first call not run yet
 * (0 or less: no limit). Both are read at each call, so they can be options of the program.
 *
 * It runs from a timer only, never inside a call: what a program changes within one task leaves together, and a
 * model is never written half-way through a change (lodash.debounce with maxWait runs func inside the call that
 * passes maxWait). The timer is not restarted at each call: a call costs a Date.now().
 */
function debounced(func, wait, maxWait) {
    let timer;
    let firstAt = 0;
    let lastAt = 0;
    let self;
    const run = () => {
        timer = undefined;
        return func.apply(self);
    };
    const due = () => {
        const limit = maxWait();
        const idle = lastAt + Math.max(0, wait());
        return limit > 0 ? Math.min(idle, firstAt + limit) : idle;
    };
    const expired = () => {
        const now = Date.now();
        const remaining = due() - now;
        // now before the last call: the clock was set back, no more wait
        if (remaining > 0 && now >= lastAt)
            timer = setTimeout(expired, remaining);
        else
            run();
    };
    const call = function () {
        self = this;
        lastAt = Date.now();
        if (timer === undefined) {
            firstAt = lastAt;
            timer = setTimeout(expired, Math.max(0, due() - lastAt));
        }
        return undefined;
    };
    call.cancel = () => {
        if (timer !== undefined)
            clearTimeout(timer);
        timer = undefined;
    };
    call.flush = () => {
        if (timer === undefined)
            return undefined;
        clearTimeout(timer);
        return run();
    };
    return call;
}
//# sourceMappingURL=debounced.js.map