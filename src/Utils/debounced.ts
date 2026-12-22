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

/** a debounced function: call it to plan a run, cancel() forgets the planned run, flush() runs it now */
export interface IDebounced<F extends (...args: any[]) => any> {
  (...args: Parameters<F>): ReturnType<F> | undefined;
  cancel(): void;
  flush(): ReturnType<F> | undefined;
}

/**
 * func runs once the calls stopped for wait() ms, and at the latest maxWait() ms after the first call not run yet
 * (0 or less: no limit). Both are read at each call, so they can be options of the program.
 *
 * It runs from a timer only, never inside a call: what a program changes within one task leaves together, and a
 * model is never written half-way through a change (lodash.debounce with maxWait runs func inside the call that
 * passes maxWait). The timer is not restarted at each call: a call costs a Date.now().
 */
export function debounced<F extends () => any>(func: F, wait: () => number, maxWait: () => number): IDebounced<F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstAt = 0;
  let lastAt = 0;
  let self: any;
  const run = (): ReturnType<F> => {
    timer = undefined;
    return func.apply(self);
  };
  const due = (): number => {
    const limit = maxWait();
    const idle = lastAt + Math.max(0, wait());
    return limit > 0 ? Math.min(idle, firstAt + limit) : idle;
  };
  const expired = (): void => {
    const now = Date.now();
    const remaining = due() - now;
    // now before the last call: the clock was set back, no more wait
    if (remaining > 0 && now >= lastAt) timer = setTimeout(expired, remaining);
    else run();
  };
  const call: any = function (this: any): undefined {
    self = this;
    lastAt = Date.now();
    if (timer === undefined) {
      firstAt = lastAt;
      timer = setTimeout(expired, Math.max(0, due() - lastAt));
    }
    return undefined;
  };
  call.cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  call.flush = (): ReturnType<F> | undefined => {
    if (timer === undefined) return undefined;
    clearTimeout(timer);
    return run();
  };
  return call;
}
