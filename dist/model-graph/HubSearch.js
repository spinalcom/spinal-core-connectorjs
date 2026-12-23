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
exports.HUB_DATA_PAGE = exports.HUB_SEARCH_MAX_LIMIT = void 0;
exports.foldName = foldName;
exports.checkHubQuery = checkHubQuery;
exports.hubQueryPredicate = hubQueryPredicate;
exports.hubSearchConnection = hubSearchConnection;
exports.isHubSearchFallback = isHubSearchFallback;
exports.hubSearchError = hubSearchError;
exports.classifyByType = classifyByType;
// Graph search in the hub (SpinalHub docs/feature-graph-search.md, spinal-core-connectorjs 2.8.0 find_nodes /
// load_ptrs): the query of the ...OnHub methods of SpinalNode, the predicate the client walk uses when the hub cannot
// answer, and the call to the connector.
const index_1 = require("../index");
/** the most nodes one search of the hub gives */
exports.HUB_SEARCH_MAX_LIMIT = 100000;
/** the page of dataOnHub when no limit is given: the 200 items of a page of the API v2 */
exports.HUB_DATA_PAGE = 200;
/** the folding of the hub (GraphSearch.cpp fold): capitals of ASCII, Latin-1, Latin Extended-A, Greek, Cyrillic */
function foldName(s) {
    let out = '';
    for (const ch of s) {
        const c = ch.codePointAt(0);
        let l = c;
        if (c >= 0x41 && c <= 0x5a)
            l = c + 32;
        else if ((c >= 0xc0 && c <= 0xde && c !== 0xd7) ||
            (c >= 0x391 && c <= 0x3ab && c !== 0x3a2) ||
            (c >= 0x410 && c <= 0x42f))
            l = c + 0x20;
        else if (c >= 0x400 && c <= 0x40f)
            l = c + 0x50;
        else if (c === 0x178)
            l = 0xff;
        else if ((c >= 0x100 && c <= 0x12f) ||
            (c >= 0x132 && c <= 0x137) ||
            (c >= 0x14a && c <= 0x177))
            l = c | 1;
        else if ((c >= 0x139 && c <= 0x148) || (c >= 0x179 && c <= 0x17e))
            l = c & 1 ? c + 1 : c;
        out += l === c ? ch : String.fromCodePoint(l);
    }
    return out;
}
function list(v, what) {
    if (v === undefined)
        return undefined;
    const arr = Array.isArray(v) ? v : [v];
    for (const s of arr) {
        if (typeof s !== 'string')
            throw new TypeError(`${what} must be a string or an array of strings`);
    }
    return arr;
}
/** checks the query; throws a TypeError for a query neither the hub nor the walk can run */
function checkHubQuery(q) {
    if (q === null || typeof q !== 'object')
        throw new TypeError('the query must be an object');
    list(q.types, 'types');
    if (q.id !== undefined && typeof q.id !== 'string')
        throw new TypeError('id must be a string');
    if (q.name !== undefined && typeof q.name !== 'string') {
        const n = q.name;
        if (n === null || typeof n !== 'object' || (n.equals === undefined) === (n.contains === undefined))
            throw new TypeError('name must be a string or { equals | contains, caseInsensitive }');
        const text = n.equals !== undefined ? n.equals : n.contains;
        if (typeof text !== 'string')
            throw new TypeError('name: equals or contains must be a string');
    }
    if (q.info !== undefined) {
        if (q.info === null || typeof q.info !== 'object')
            throw new TypeError('info must be an object');
        for (const key in q.info) {
            const t = typeof q.info[key];
            if (t !== 'string' && t !== 'number' && t !== 'boolean')
                throw new TypeError(`info.${key} must be a string, a number or a boolean`);
        }
    }
}
/** the predicate of the client walk for a query: the same matches as the hub's */
function hubQueryPredicate(q) {
    const types = list(q.types, 'types');
    let nameText;
    let nameContains = false;
    let nameFold = false;
    if (typeof q.name === 'string')
        nameText = q.name;
    else if (q.name) {
        nameContains = q.name.contains !== undefined;
        nameFold = q.name.caseInsensitive === true;
        nameText = nameContains ? q.name.contains : q.name.equals;
        if (nameFold)
            nameText = foldName(nameText);
    }
    const infos = q.info ? Object.keys(q.info).map((k) => [k, q.info[k]]) : [];
    const text = (m) => (m instanceof index_1.Str ? m.get() : undefined);
    return (node) => {
        const info = node && node.info;
        if (!info)
            return false;
        if (types) {
            const t = text(info.type);
            if (t === undefined || !types.includes(t))
                return false;
        }
        if (q.id !== undefined && text(info.id) !== q.id)
            return false;
        if (nameText !== undefined) {
            let n = text(info.name);
            if (n === undefined)
                return false;
            if (nameFold)
                n = foldName(n);
            if (nameContains ? !n.includes(nameText) : n !== nameText)
                return false;
        }
        for (const [key, want] of infos) {
            const m = info[key];
            if (typeof want === 'string') {
                if (text(m) !== want)
                    return false;
            }
            else if (typeof want === 'number') {
                if (!(m instanceof index_1.Val) || m.get() !== want)
                    return false;
            }
            else if (!(m instanceof index_1.Bool) || m.get() !== want)
                return false;
        }
        return true;
    };
}
/** the connection the loads of pointers go through (as Ptr.load), when its connector has graph search */
function hubSearchConnection() {
    const fs = index_1.FileSystem.get_inst ? index_1.FileSystem.get_inst() : undefined;
    if (!fs)
        return undefined;
    if (typeof fs.find_nodes !== 'function' || typeof fs.load_ptrs !== 'function')
        return null;
    return fs;
}
/** the codes of a GraphSearchError (spinal-core-connectorjs) after which the client walk can answer */
function isHubSearchFallback(e) {
    if (!e || e.name !== 'GraphSearchError')
        return undefined;
    return e.code === 'unsupported' || e.code === 'unknown' || e.code === 'refused' ? e.code : undefined;
}
/**
 * the error of searchOnHub with fallback false when the hub cannot search: named GraphSearchError as the
 * connector's, code 'unsupported' (no hub search here) or 'bad-query' (a search only the client walk can run)
 */
function hubSearchError(why) {
    const e = new Error(why === 'regexp' || why === 'query'
        ? `searchOnHub: the hub cannot run this search (${why === 'regexp' ? 'a RegExp relation name' : 'more than 4 info keys'})`
        : why === 'budget'
            ? 'searchOnHub: the hub stopped before the end of the search'
            : `searchOnHub: no graph search on the hub through this connection (${why})`);
    e.name = 'GraphSearchError';
    e.code = why === 'regexp' || why === 'query' ? 'bad-query' : 'unsupported';
    return e;
}
/** the nodes by type, as browseAndClassifyByType gives them */
function classifyByType(nodes) {
    const out = {
        types: [],
        data: {},
    };
    for (const node of nodes) {
        const type = node.getType().get();
        if (out.data[type] === undefined) {
            out.types.push(type);
            out.data[type] = [];
        }
        out.data[type].push(node);
    }
    return out;
}
//# sourceMappingURL=HubSearch.js.map