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
exports.SpinalGraphDataError = exports._testHooks = void 0;
exports.setGraphLayout = setGraphLayout;
exports.graphLayout = graphLayout;
exports.hubIsNative = hubIsNative;
exports.graphReady = graphReady;
exports.setEventEmitter = setEventEmitter;
exports.eventEmitter = eventEmitter;
exports.track = track;
exports.graphSettled = graphSettled;
exports.madeNow = madeNow;
const FileSystem_1 = require("../FileSystem/FileSystem");
const GraphNode_1 = require("../graph/GraphNode");
let forced;
/**
 * The layout of the nodes the program creates from now on: 'auto' (the default: what the hub of the connection
 * holds), or one layout whatever the hub says (tests; a program that fills a hub started with --graph-native).
 */
function setGraphLayout(layout) {
    if (layout !== 'auto' && layout !== 'classic' && layout !== 'native') {
        throw new TypeError("layout must be 'auto', 'classic' or 'native'");
    }
    forced = layout === 'auto' ? undefined : layout;
}
/** the layout a node created now takes */
function graphLayout(fs) {
    if (forced !== undefined)
        return forced;
    return hubIsNative(fs) ? 'native' : 'classic';
}
/** the hub of the connection holds its nodes as models of the hub, and this session is sent their links */
function hubIsNative(fs) {
    const inst = fs || GraphNode_1.nodeInternals.theFs();
    if (!inst || inst._hub_version == null)
        return false;
    if (!GraphNode_1.graph.native(inst))
        return false;
    if (!GraphNode_1.graph.supported(inst)) {
        if (!warnedAnswers) {
            warnedAnswers = true;
            console.error('[model-graph] the hub holds the nodes of its graphs as models of the hub, and this connection does not get ' +
                'their links (the answers must be binary: FileSystem.answer_format): the nodes are read with their info only');
        }
        return false;
    }
    return true;
}
let warnedAnswers = false;
/**
 * Resolves once the hub of the connection said what it is (its first answer), with the layout of its nodes. A
 * program that creates nodes right after spinalCore.connect can wait for it; one that loads something first has no
 * need to.
 */
async function graphReady(fs, timeoutMs = 30000) {
    const startedAt = Date.now();
    for (;;) {
        const inst = fs || GraphNode_1.nodeInternals.theFs();
        if (inst && inst._hub_version != null)
            return graphLayout(inst);
        // (a connection given its session has no opening request to learn the hub from: it is asked)
        if (inst && inst._hub && typeof inst._hub.learnHub === 'function')
            inst._hub.learnHub();
        if (Date.now() - startedAt >= timeoutMs)
            throw new Error('graphReady: the hub did not answer');
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}
/** @private (tests) called with each node a program creates, on either layout */
exports._testHooks = {};
// ----------------------------------------------------------------------------------------------- event emitter
let emitter;
/**
 * The emitter the nodes send their events to (addChild, addChildInContext, removeChild, removeChildren, for the
 * nodes whose info.activeEventSender is set). The package spinal-model-graph gives the one of
 * spinal-env-viewer-plugin-event-emitter; without one, globalThis.spinal.spinalEventEmitter is used when it exists.
 */
function setEventEmitter(eventEmitter) {
    emitter = eventEmitter;
}
function eventEmitter() {
    if (emitter !== undefined)
        return emitter;
    const root = globalThis;
    return root.spinal != null ? root.spinal.spinalEventEmitter : undefined;
}
const waiting = new Set();
let refusedChanges = [];
/** the graphSettled calls waiting for a change of `waiting`: each is called once, then dropped */
const wakers = new Set();
function wake() {
    for (const fn of Array.from(wakers))
        fn();
}
/**
 * The classes of this library apply a change of links here at once and return, as they always did; the hub answers
 * later. A refusal (a child another program added meanwhile, a model the hub does not know) is taken back here by
 * the connector, logged, and kept for graphSettled.
 * @private
 */
function track(promise, what) {
    waiting.add(promise);
    promise.then(() => {
        waiting.delete(promise);
        wake();
    }, (error) => {
        waiting.delete(promise);
        wake();
        // (refused here before any request: the caller was told already)
        if (error != null && error.local === true)
            return;
        refusedChanges.push({ what, error });
        if (refusedChanges.length > 1000)
            refusedChanges.shift();
        console.error(`[model-graph] ${what}: ${error != null && error.message ? error.message : error}`);
    });
}
/**
 * Resolves once the hub answered every change of links made so far by the classes of this library on the nodes of
 * the hub, with the changes it refused since the last call (none: an empty array). The changes of nodes that were
 * never stored (nothing the hub has names them) are not waited for. On the classic layout there is nothing to wait
 * for: an empty array. Without a connection (none opened yet, or every one closed) nothing can leave or be answered:
 * it returns at once, the changes still waiting are neither confirmed nor refused.
 */
async function graphSettled() {
    // (the changes of a node the program never stored, and that no stored node names, never leave: as the attributes
    // of a model that is never stored. They are not waited for)
    let quiet = 0;
    while (waiting.size > 0 && quiet < 3) {
        // (no connection: before, it waited for ever, e.g. the unit tests of a program that give nodes the ids of a hub
        // they do not run, or a program whose connection was closed. A connection whose hub does not answer is waited for)
        if (GraphNode_1.nodeInternals.theFs() == null)
            break;
        // (woken by a change that ends, or after 15 ms. Not Promise.allSettled(waiting) at each turn: each turn hung a
        // handler on every change still waiting, kept until it ends; a hub that does not answer for a while made a
        // program that waits here grow by hundreds of MB a second)
        await new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                wakers.delete(done);
                resolve();
            };
            const timer = setTimeout(done, 15);
            wakers.add(done);
        });
        quiet = GraphNode_1.nodeInternals.idle() && !FileSystem_1.FileSystem._sending_data && FileSystem_1.FileSystem._objects_to_send.size === 0 ? quiet + 1 : 0;
    }
    const out = refusedChanges;
    refusedChanges = [];
    return out;
}
const NOW = {};
/**
 * A promise of a change, looked at without waiting for the hub: throws at once what was refused here (a wrong
 * argument, a child already there), returns when the change is on its way.
 * @private
 */
async function madeNow(promise) {
    await Promise.race([promise, NOW]);
}
/**
 * The error of a synchronous call the data of which is not in the program: `code` says which
 * ('children-not-listed': a relation over the limit of the hub, 256 children; 'context-not-loaded': a context of
 * the node the program does not hold yet).
 */
class SpinalGraphDataError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'SpinalGraphDataError';
    }
}
exports.SpinalGraphDataError = SpinalGraphDataError;
//# sourceMappingURL=layout.js.map