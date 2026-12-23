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
exports.nodesByStaticId = nodesByStaticId;
exports.childrenPage = childrenPage;
const GraphNode_1 = require("../graph/GraphNode");
const layout_1 = require("./layout");
const NativeNode_1 = require("./Nodes/NativeNode");
// What a hub that keeps its nodes (SpinalHub 4.7.0 alpha, converted) answers itself, with nothing loaded first: the
// nodes of static ids (its index) and the children of a node by page. On a hub that was not converted these reject
// with an error whose code is 'unsupported': the caller keeps its own way (the search of the hub, or the walk).
function unsupported(what) {
    const error = new Error(`${what}: the hub does not keep its nodes as models of the hub (a hub that was not converted)`);
    error.code = 'unsupported';
    return error;
}
/**
 * The nodes of static ids (the text of info.id), asked to the hub in one request: for each id, in order, the nodes
 * that have it (none: an empty array; two nodes of one id are both given). The nodes come loaded.
 */
async function nodesByStaticId(ids) {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
        throw new TypeError('ids must be an array of strings');
    }
    await GraphNode_1.nodeInternals.ready().catch(() => undefined);
    if (!(0, layout_1.hubIsNative)())
        throw unsupported('nodesByStaticId');
    const found = await GraphNode_1.nodeInternals.byStaticId(ids, true);
    await (0, NativeNode_1.contextsReady)();
    return found;
}
/**
 * A page of the children of a relation of a node, read where it is on the hub: the page of 200 children at offset
 * 60,000 of 100,000 loads 200 nodes. limit: 100,000 at most.
 */
async function childrenPage(node, relationName, offset = 0, limit = 200) {
    if (typeof relationName !== 'string' || relationName === '') {
        throw new TypeError('relationName must be a string');
    }
    if (!(0, NativeNode_1.isNative)(node))
        throw unsupported('childrenPage');
    const page = await GraphNode_1.nodeInternals.children(node, relationName, { offset, limit, staticIds: true });
    await (0, NativeNode_1.contextsReady)();
    return {
        total: page.total,
        offset: page.offset,
        nodes: (page.nodes || []),
        ids: page.staticIds || [],
    };
}
//# sourceMappingURL=hubNodes.js.map