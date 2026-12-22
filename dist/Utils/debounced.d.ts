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
export declare function debounced<F extends () => any>(func: F, wait: () => number, maxWait: () => number): IDebounced<F>;
