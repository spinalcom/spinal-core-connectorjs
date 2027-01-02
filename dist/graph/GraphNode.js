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
exports.nodeInternals = exports.graph = exports.GraphNode = exports.HubNode = exports.GraphError = void 0;
const FileSystem_1 = require("../FileSystem/FileSystem");
const HubCommands_1 = require("../FileSystem/HubCommands");
const ModelProcessManager_1 = require("../ModelProcessManager");
const Model_1 = require("../Models/Model");
const BindProcess_1 = require("../Processes/BindProcess");
/**
 * The error of a change the hub refused, or that could not be made. status: 1 a child is already in the relation (the
 * node itself, or one of the same static id), 2 unknown or wrong model, 4 malformed or over a limit, 5 the id 0
 * where a node is named (reserved). Without a status, code says why: 'unsupported' (the hub does not know the nodes, or the answers are not binary),
 * 'dropped' (the hub refused the request that carried it), 'unanswered', 'timeout', 'failed'
 */
class GraphError extends Error {
    constructor(code, message, status) {
        super(message);
        this.code = code;
        this.name = 'GraphError';
        if (status !== undefined)
            this.status = status;
    }
}
exports.GraphError = GraphError;
/** a queue read from its start, without moving its items at each one taken */
class Fifo {
    constructor() {
        this.items = [];
        this.head = 0;
    }
    get length() {
        return this.items.length - this.head;
    }
    push(item) {
        this.items.push(item);
    }
    first() {
        return this.items[this.head];
    }
    shift() {
        if (this.head >= this.items.length)
            return undefined;
        const item = this.items[this.head];
        this.items[this.head++] = undefined;
        if (this.head === this.items.length) {
            this.items = [];
            this.head = 0;
        }
        else if (this.head >= 1024 && this.head * 2 > this.items.length) {
            this.items = this.items.slice(this.head);
            this.head = 0;
        }
        return item;
    }
    /** items put back at the start, in order */
    unshift(items) {
        this.items = items.concat(this.items.slice(this.head));
        this.head = 0;
    }
    remove(item) {
        const i = this.items.indexOf(item, this.head);
        if (i < 0)
            return false;
        if (i === this.head)
            this.shift();
        else
            this.items.splice(i, 1);
        return true;
    }
    indexOf(item) {
        const i = this.items.indexOf(item, this.head);
        return i < 0 ? -1 : i - this.head;
    }
    forEach(fn) {
        for (let i = this.head; i < this.items.length; i++)
            fn(this.items[i]);
    }
    find(fn) {
        for (let i = this.head; i < this.items.length; i++)
            if (fn(this.items[i]))
                return this.items[i];
        return undefined;
    }
}
// ms a node waits for the whole node the hub said it sends, or for the changes made before one of its own, before it
// is asked (Z)
let nodeWait = 3000;
// the nodes that keep changes answered without a version (NodeData.flats), since when: let go after flatKeep()
const flatLog = new Fifo();
let flatTimer;
const flatKeep = () => Math.max(10000, 3 * nodeWait);
// the changes made on nodes the hub knows, in the order made, to write in the next request
const queue = new Fifo();
/**
 * the changes a proxy refuses (403), in the order made: they leave in requests of their own (parkedSentinel), and a change
 * of a node they touch waits in the queue after them. The others go on
 */
const parked = new Fifo();
// written, not answered yet, in the order written
const flying = new Fifo();
// the nodes waiting for the hub: since when
const watch = new Map();
let watchTimer;
// the answers to M and J waited for, by callback number
const asks = new Map();
// the classes made here for the types of nodes the program registered no class for
const adopted = new Map();
const warned = new Set();
// (tests) stands for the connection
let forcedFs;
/**
 * Changes of the hub for an id the program does not have, while a request of its own is on its way: a node that
 * request creates, changed by another program before the answer that gives its id came (the long poll was faster).
 * Kept until that answer
 */
const early = new Map();
/** while the answers to the commands of an answer of the hub are applied: the nodes that answer brought whole */
let wholeNow;
/**
 * The answer that is being applied brought this node whole, at a version that is not before `step - 1`: the node is
 * the one of the hub after the commands of the request (the hub writes its answer once they are made)
 */
function isWholeNow(node, epoch, step) {
    if (wholeNow === undefined || !wholeNow.has(node._server_id))
        return false;
    const g = node._gn;
    return g.v !== undefined && epoch !== undefined && g.e === epoch && !(step !== undefined && step > 0 && step - 1 > g.v);
}
const isReal = (id) => typeof id === 'number' && id > 0 && (id & 3) === 0;
/** the id of a model when the hub gave it one, the model otherwise */
function norm(ref) {
    if (typeof ref === 'number')
        return ref;
    const id = ref._server_id;
    return isReal(id) ? id : ref;
}
function same(a, b) {
    return a === b || norm(a) === norm(b);
}
/** the id to write in a command: the server id, or the temporary one */
function idNow(ref) {
    if (typeof ref === 'number')
        return ref;
    return typeof ref._server_id === 'number' ? ref._server_id : 0;
}
function indexOfRef(list, ref) {
    const key = norm(ref);
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item === ref || item === key || (typeof item !== 'number' && norm(item) === key))
            return i;
    }
    return -1;
}
function relHas(rel, ref) {
    const children = rel.children;
    if (children === null)
        return false;
    if (children.length < 32)
        return indexOfRef(children, ref) >= 0;
    if (rel.index === null) {
        rel.index = new Set();
        for (let i = 0; i < children.length; i++)
            rel.index.add(norm(children[i]));
    }
    const key = norm(ref);
    if (rel.index.has(key))
        return true;
    // a child put there before the hub gave it its id
    if (typeof key === 'number') {
        const model = FileSystem_1.FileSystem._models.get(key);
        return model !== undefined && rel.index.has(model);
    }
    return false;
}
/** takes ids out of a listed relation: how many were there */
function relRemove(rel, ids) {
    const children = rel.children;
    const statics = rel.statics;
    if (ids.length === 1) {
        const i = indexOfRef(children, ids[0]);
        if (i < 0)
            return 0;
        children.splice(i, 1);
        if (statics !== null)
            statics.splice(i, 1);
        rel.index = null;
        return 1;
    }
    const keys = new Set();
    for (let i = 0; i < ids.length; i++)
        keys.add(norm(ids[i]));
    let kept = 0;
    for (let i = 0; i < children.length; i++) {
        if (keys.has(norm(children[i])))
            continue;
        children[kept] = children[i];
        if (statics !== null)
            statics[kept] = statics[i];
        kept++;
    }
    const removed = children.length - kept;
    children.length = kept;
    if (statics !== null)
        statics.length = kept;
    if (removed > 0)
        rel.index = null;
    return removed;
}
function newRel(name) {
    return { name, count: 0, contexts: [], children: [], statics: [], index: null };
}
function emptyState() {
    return { info: 0, element: 0, contexts: [], parents: [], rels: new Map() };
}
function isEmpty(st) {
    return st.info === 0 && st.element === 0 && st.contexts.length === 0 && st.parents.length === 0 && st.rels.size === 0;
}
function cloneState(st) {
    const rels = new Map();
    st.rels.forEach((rel, name) => {
        rels.set(name, {
            name,
            count: rel.count,
            contexts: rel.contexts.slice(),
            children: rel.children === null ? null : rel.children.slice(),
            statics: rel.statics === null ? null : rel.statics.slice(),
            index: null,
        });
    });
    return {
        info: st.info,
        element: st.element,
        contexts: st.contexts.slice(),
        parents: st.parents.map((link) => ({ relation: link.relation, id: link.id })),
        rels,
    };
}
/**
 * Applies a change to a state. hub: as the hub wrote it (operation 27), -1 when it does not fit the state (the node
 * is then asked again). Otherwise a change made here, applied as the hub applies the command: what is there already
 * is skipped, what is not there is not removed; done: the children the hub said it removed, when known.
 * 0: nothing changed, 1: changed, 2: changed in a way that could not be told before the answer, 3: what it changes
 * cannot be told here (the node is asked once the hub made it)
 */
/**
 * changes applied to the parents of a state in place (the other changes of parents make a new state): what
 * childrenHeld read of a node is read again after one
 */
let parentsEdits = 0;
function applyChange(st, c, hub, done) {
    if (c.kind === 5 || c.kind === 6 || c.kind === 13 || c.kind === 20)
        parentsEdits++;
    switch (c.kind) {
        case 1: {
            let rel = st.rels.get(c.relation);
            const made = rel === undefined;
            if (made)
                st.rels.set(c.relation, (rel = newRel(c.relation)));
            const ids = c.ids || [];
            if (hub) {
                if (!(c.flags & 1)) {
                    rel.children = rel.statics = rel.index = null;
                    rel.count = c.count;
                    return 1;
                }
                // a relation that is not listed is listed again by a whole node only
                if (rel.children === null)
                    return -1;
                for (let i = 0; i < ids.length; i++) {
                    rel.children.push(ids[i]);
                    rel.statics.push(c.staticIds !== undefined ? c.staticIds[i] || '' : '');
                    if (rel.index !== null)
                        rel.index.add(ids[i]);
                }
                rel.count = c.count;
                return rel.children.length === c.count ? 1 : -1;
            }
            if (rel.children === null) {
                rel.count += ids.length;
                return ids.length > 0 || made ? 1 : 0;
            }
            let added = 0;
            for (let i = 0; i < ids.length; i++) {
                if (relHas(rel, ids[i]))
                    continue;
                rel.children.push(ids[i]);
                rel.statics.push(c.staticIds !== undefined ? c.staticIds[i] || '' : '');
                if (rel.index !== null)
                    rel.index.add(norm(ids[i]));
                added++;
            }
            // (past the limit of the hub the relation is no longer listed: the hub then sends the node)
            rel.count = rel.children.length;
            return added > 0 || made ? 1 : 0;
        }
        case 2: {
            const rel = st.rels.get(c.relation);
            if (rel === undefined)
                return hub ? -1 : 0;
            if (rel.children === null) {
                if (hub) {
                    rel.count = c.count;
                    return 1;
                }
                if (done === undefined)
                    return 0;
                rel.count = Math.max(0, rel.count - done);
                return 2;
            }
            const removed = relRemove(rel, c.ids || []);
            rel.count = rel.children.length;
            if (hub)
                return rel.count === c.count ? 1 : -1;
            return removed > 0 ? 1 : 0;
        }
        case 3:
            return st.rels.delete(c.relation) ? 1 : 0;
        case 4:
            if (st.rels.has(c.relation))
                return 0;
            st.rels.set(c.relation, newRel(c.relation));
            return 1;
        case 5: {
            for (const link of st.parents)
                if (link.relation === c.relation && same(link.id, c.id))
                    return 0;
            st.parents.push({ relation: c.relation, id: c.id });
            return 1;
        }
        case 6: {
            for (let i = 0; i < st.parents.length; i++) {
                if (st.parents[i].relation === c.relation && same(st.parents[i].id, c.id)) {
                    st.parents.splice(i, 1);
                    return 1;
                }
            }
            return 0;
        }
        case 7:
            if (indexOfRef(st.contexts, c.id) >= 0)
                return 0;
            st.contexts.push(c.id);
            return 1;
        case 8: {
            const i = indexOfRef(st.contexts, c.id);
            if (i < 0)
                return 0;
            st.contexts.splice(i, 1);
            return 1;
        }
        case 9:
        case 10: {
            const rel = st.rels.get(c.relation);
            if (rel === undefined)
                return hub ? -1 : 0;
            const i = indexOfRef(rel.contexts, c.id);
            if (c.kind === 9) {
                if (i >= 0)
                    return 0;
                rel.contexts.push(c.id);
                return 1;
            }
            if (i < 0)
                return 0;
            rel.contexts.splice(i, 1);
            return 1;
        }
        case 11:
            if (same(st.element, c.id))
                return 0;
            st.element = c.id;
            return 1;
        case 12:
            if (same(st.info, c.id))
                return 0;
            st.info = c.id;
            return 1;
        case 13:
            if (st.parents.length === 0)
                return 0;
            st.parents = [];
            return 1;
        case 14:
            if (st.rels.size === 0)
                return 0;
            st.rels.clear();
            return 1;
        case 20: {
            // (made here only) the node c.id left the graph: every link to it is removed, as a parent and as a child. What
            // the hub did to a node depends on the links it had when it made the command, not on the ones known here
            // when the change was made: told this way it is right on whatever the node is by then
            if (hub)
                return -1;
            let changed = 0;
            for (let i = st.parents.length - 1; i >= 0; i--) {
                if (same(st.parents[i].id, c.id)) {
                    st.parents.splice(i, 1);
                    changed = 1;
                }
            }
            let unknown = false;
            st.rels.forEach((rel) => {
                if (rel.children === null) {
                    // a relation that is not listed: whether the node was in it is told by the parents the node had
                    if (c.names === undefined)
                        unknown = true;
                    else if (c.names.indexOf(rel.name) >= 0 && rel.count > 0) {
                        rel.count--;
                        changed = 1;
                    }
                }
                else if (relRemove(rel, [c.id]) > 0) {
                    rel.count = rel.children.length;
                    changed = 1;
                }
            });
            return unknown ? 3 : changed;
        }
        default:
            return hub ? -1 : 0;
    }
}
/** the connection the nodes are followed on: the first one */
function theFs() {
    const insts = FileSystem_1.FileSystem._insts;
    for (const k in insts)
        return insts[k];
    return forcedFs;
}
function epochNow(fs) {
    const inst = fs || theFs();
    return inst ? inst._node_epoch() : undefined;
}
function fromHub(fn) {
    FileSystem_1.FileSystem._apply_from_hub(fn);
}
/** the binds of the node run, as for any model; nothing is written to the hub for it */
function signal(node) {
    fromHub(() => node._signal_change());
}
function unsupported() {
    return new GraphError('unsupported', 'the hub does not keep the nodes of a graph as models (graph-node), or the answers are not binary');
}
function refused(status) {
    const why = status === 1
        ? 'a child is already in the relation'
        : status === 2
            ? 'unknown or wrong model'
            : status === 5
                ? 'the id 0 names no node (reserved)'
                : 'malformed or over a limit';
    return new GraphError('refused', `the hub refused a change of a node: ${why} (status ${status})`, status);
}
const underlying = () => 'GraphNode';
/**
 * What a node of the hub is for the connector, without the methods a program calls: the links of the node and how
 * they are written and followed. GraphNode adds the methods; the classes of the graph library (SpinalNode...,
 * spinal-core-connectorjs/model-graph) extend this one with the methods programs know, so that no name of theirs
 * meets one of GraphNode. A class is created on the hub with its own type name, as a GraphNode.
 * @export
 * @class HubNode
 * @extends {Model}
 */
class HubNode extends Model_1.Model {
    /**
     * @param {*} [info] the model `info` of the node (an object becomes a Model)
     */
    constructor(info) {
        super();
        if (info != null)
            this.add_attr('info', info);
    }
    /**
     * @private true for a node of this class that is laid out as models with attributes (the layout of a hub that was
     * not converted: a class of the graph library holds both): nothing of this file applies to it, it is a model
     */
    _node_is_models() {
        return false;
    }
    /**
     * @private called for a node laid out as models when the hub is about to create it: true when the class made it
     * a node of the hub (the graph library, for a node built before the program knew what its hub holds)
     */
    _node_to_hub() {
        return false;
    }
    /** @private the type the hub creates a subclass as; a plain GraphNode has none to tell */
    get _underlying_fs_type() {
        if (this._node_is_models() && !((this._server_id == null || !isReal(this._server_id)) && this._node_to_hub()))
            return undefined;
        return ModelProcessManager_1.ModelProcessManager.get_object_class(this) === 'GraphNode' ? undefined : underlying;
    }
    /**
     * @private its creation on the hub and what was made on it before, or info when the program gave it another model
     */
    _get_fs_data(out) {
        if (this._node_is_models())
            return Model_1.Model.prototype._get_fs_data.call(this, out);
        if (this._server_id == null) {
            // (comes back here, with its id)
            FileSystem_1.FileSystem.set_server_id_if_necessary(out, this);
            return;
        }
        const g = data(this);
        const id = this._server_id;
        if (out.graph === undefined) {
            // a hub that does not know the nodes: a model with its info, as a session that does not ask sees a node
            if ((id & 3) !== 0)
                Model_1.Model.prototype._get_fs_data.call(this, out);
            const log = g.log;
            g.log = null;
            if (log !== null)
                log.forEach((made) => fail(made, unsupported()));
            return;
        }
        if ((id & 3) !== 0 && g.reg !== id) {
            // created by this request: at version 0 on the hub, with nothing
            g.reg = id;
            g.e = out.graph.epoch;
            g.v = isEmpty(g.base !== null ? g.base : g.st) ? 0 : undefined;
        }
        const info = this.info;
        if (info instanceof Model_1.Model && !same(g.st.info, info)) {
            if (!FileSystem_1.FileSystem._register(out, info)) {
                out.later.push(this);
                return;
            }
            const made = newOp(this, { kind: 'i', ref: info });
            made.effects.push({ op: made, node: this, changes: [{ kind: 12, id: info }] });
            applyHere(made.effects[0]);
            writeOp(out, made);
        }
        const log = g.log;
        if (log === null)
            return;
        while (log.length > 0) {
            const made = log.first();
            let written;
            try {
                written = writeOp(out, made);
            }
            catch (error) {
                log.shift();
                fail(made, error);
                throw error;
            }
            if (!written) {
                // the batch is full: the rest in the next one
                out.later.push(this);
                return;
            }
            log.shift();
        }
        if (g.log === log)
            g.log = null;
    }
    /**
     * @private the value of the node in a resync hash (kind N): the element, the contexts, the parents, the relations
     * with their contexts, their count and, when listed, their children (FileSystem/ResyncHash.ts)
     */
    _node_record(rec) {
        const st = data(this).st;
        rec.u64(idNow(st.element));
        rec.u32(st.contexts.length);
        for (const context of st.contexts)
            rec.u64(idNow(context));
        rec.u32(st.parents.length);
        for (const link of st.parents) {
            rec.text(link.relation);
            rec.u64(idNow(link.id));
        }
        rec.u32(st.rels.size);
        st.rels.forEach((rel) => {
            rec.text(rel.name);
            rec.u32(rel.contexts.length);
            for (const context of rel.contexts)
                rec.u64(idNow(context));
            rec.u32(rel.count);
            rec.u8(rel.children !== null ? 1 : 0);
            if (rel.children !== null)
                for (const child of rel.children)
                    rec.u64(idNow(child));
        });
    }
}
exports.HubNode = HubNode;
/**
 * The node of a graph, one model of the hub: `info` is its only attribute, its element, contexts, parents and
 * relations are kept by the hub and changed by the methods below. A program can extend it: its class is created on
 * the hub with its own type name, as a GraphNode.
 * @export
 * @class GraphNode
 * @extends {HubNode}
 */
class GraphNode extends HubNode {
    /**
     * the version of the node the hub confirmed to this session, the links read here being the node of the hub at that
     * version (with the changes made here since); undefined: not confirmed (a node the hub does not know yet, a new
     * session, a node the hub is sending again)
     */
    nodeVersion() {
        const g = this._gn;
        if (g === undefined || g.v === undefined || !isReal(this._server_id))
            return undefined;
        const epoch = epochNow();
        return epoch !== undefined && epoch === g.e ? g.v : undefined;
    }
    /** the server id of the element, 0: none (or an element the hub has not given an id yet: see hasElement) */
    elementId() {
        const element = norm(data(this).st.element);
        return typeof element === 'number' ? element : idNow(element);
    }
    hasElement() {
        return data(this).st.element !== 0;
    }
    /** the context nodes the node is in, in order */
    contextIds() {
        return data(this).st.contexts.map(norm);
    }
    /** the relations of other nodes that hold this one, in order */
    parentLinks() {
        return data(this).st.parents.map((link) => ({ relation: link.relation, id: norm(link.id) }));
    }
    relationNames() {
        return Array.from(data(this).st.rels.keys());
    }
    relation(name) {
        const rel = data(this).st.rels.get(name);
        if (rel === undefined)
            return undefined;
        const out = {
            name,
            count: rel.count,
            contexts: rel.contexts.map(norm),
            listed: rel.children !== null,
        };
        if (rel.children !== null) {
            out.children = rel.children.map(norm);
            out.staticIds = rel.statics.slice();
        }
        return out;
    }
    /** the child is in the relation; undefined when the relation is not listed here (ask the hub) */
    hasChild(relation, child) {
        const rel = data(this).st.rels.get(relation);
        if (rel === undefined)
            return false;
        return rel.children === null ? undefined : relHas(rel, child);
    }
    /** the element of the node is that model (null: none) */
    setElement(model) {
        return op(this, { kind: 'e', model });
    }
    /** appends children to a relation (made if missing); with a context, the relation and each child are put in it */
    addChildren(relation, children, context) {
        return op(this, { kind: 'a', relation, context, children });
    }
    removeChildren(relation, children) {
        return op(this, { kind: 'x', relation, children });
    }
    /** makes the relation if missing, and puts it in the context when one is given */
    makeRelation(relation, context) {
        return op(this, { kind: 'm', relation, context });
    }
    /** removes the relation: its children lose this parent */
    removeRelation(relation) {
        return op(this, { kind: 'r', relation });
    }
    addContexts(contexts) {
        return op(this, { kind: 'c', contexts });
    }
    removeContexts(contexts) {
        return op(this, { kind: 'd', contexts });
    }
    addRelationContexts(relation, contexts) {
        return op(this, { kind: 'C', relation, contexts });
    }
    removeRelationContexts(relation, contexts) {
        return op(this, { kind: 'D', relation, contexts });
    }
    /** out of the graph: out of the relations of its parents, its own relations removed; info, element, contexts stay */
    removeFromGraph() {
        return op(this, { kind: 'g' });
    }
    /** the element, loaded when needed; undefined when the node has none */
    loadElement() {
        const element = data(this).st.element;
        if (element === 0)
            return Promise.resolve(undefined);
        if (typeof element !== 'number')
            return Promise.resolve(element);
        return loadModel(element);
    }
    /** the parent nodes (of that relation), in the order of the links, each once */
    loadParents(relation) {
        const refs = [];
        for (const link of data(this).st.parents) {
            if (relation !== undefined && link.relation !== relation)
                continue;
            if (indexOfRef(refs, link.id) < 0)
                refs.push(link.id);
        }
        return loadNodes(refs);
    }
    /** a page of the children of a relation (of every relation, without a name), read on the hub */
    loadChildren(relation, options) {
        return children(this, relation, options);
    }
    onChildren(a, b) {
        return watchLinks(this, false, a, b);
    }
    onParents(a, b) {
        return watchLinks(this, true, a, b);
    }
}
exports.GraphNode = GraphNode;
GraphNode._constructorName = 'GraphNode';
function data(node) {
    let g = node._gn;
    if (g === undefined) {
        g = { st: emptyState(), base: null, v: undefined, e: undefined, top: undefined, pend: new Fifo(), acked: 0, log: null, wait: null, waitE: undefined, flats: null, flatsE: undefined, flatsFrom: 0, zOut: false, told: false, asked: 0, wSeq: 0, owed: 0, prov: false, skip: 0, skipAt: 0, doubt: false, flatAt: 0, cnt: undefined, ups: null, upsAt: 0, dirty: false, reg: 0, due: false, kw: null };
        // (not an attribute, not listed with them)
        Object.defineProperty(node, '_gn', { value: g, writable: true, enumerable: false, configurable: true });
    }
    return g;
}
/** the HubNode of a reference, when the program holds it */
function nodeOf(ref) {
    if (ref instanceof HubNode)
        return ref._node_is_models() ? undefined : ref;
    if (typeof ref !== 'number' || ref === 0)
        return undefined;
    const model = FileSystem_1.FileSystem._models.get(ref);
    return model instanceof HubNode && !model._node_is_models() ? model : undefined;
}
/**
 * A model the hub sends as a node: of a HubNode class already, or made one. A type the program registered no class
 * for got a plain class when it was created (FileSystem._create_model_by_name): it becomes a class of nodes, and its
 * models with it. A class of the program that is not a HubNode stays what it is: its nodes are read without links.
 */
function adopt(model) {
    if (model instanceof HubNode)
        return model._node_is_models() ? undefined : model;
    if (model._hub_stand_in === true)
        return undefined;
    const name = ModelProcessManager_1.ModelProcessManager.get_object_class(model);
    const registered = ModelProcessManager_1.ModelProcessManager._def[name];
    let ctor;
    if (registered !== undefined) {
        if (!(registered.prototype instanceof HubNode)) {
            if (!warned.has(name)) {
                warned.add(name);
                console.warn(`[hub] the class registered for the type "${name}" is not a HubNode: the hub keeps its nodes as models of the hub, their links are not read (the program needs a library made for it)`);
            }
            return undefined;
        }
        ctor = registered;
    }
    else {
        ctor = adopted.get(name);
        if (ctor === undefined) {
            ctor = class extends GraphNode {
            };
            ctor._constructorName = name;
            Object.defineProperty(ctor, 'name', { value: name });
            adopted.set(name, ctor);
            ModelProcessManager_1.ModelProcessManager.spinal[name] = ctor;
        }
    }
    Object.setPrototypeOf(model, ctor.prototype);
    return model;
}
/** info of the state is the attribute of the node */
function syncInfo(node) {
    const ref = node._gn.st.info;
    if (ref === 0)
        return;
    const model = typeof ref === 'number' ? FileSystem_1.FileSystem._models.get(ref) : ref;
    if (model === undefined || model._hub_stand_in === true || node.info === model)
        return;
    fromHub(() => node.mod_attr('info', model));
}
/** an effect of a change made here, on what the program sees */
function applyHere(effect) {
    const node = effect.node;
    const g = data(node);
    if (g.pend.length === 0) {
        if (g.base !== null)
            g.st = g.base;
        g.base = cloneState(g.st);
    }
    let changed = false;
    let info = false;
    if (g.kw !== null)
        noteChanges(g.kw, g.st, effect.changes, LOCAL);
    for (const change of effect.changes) {
        if (applyChange(g.st, change, false) > 0) {
            changed = true;
            info = info || change.kind === 12;
        }
    }
    g.pend.push(effect);
    if (info)
        syncInfo(node);
    if (changed)
        signal(node);
}
/**
 * An effect on the node of the hub, with the ids the hub gave since. true: what it did there cannot be told here (the
 * node is to be asked)
 */
function applyToBase(g, effect) {
    const base = g.base !== null ? g.base : g.st;
    let ask = false;
    baseChanged = false;
    for (const change of effect.changes) {
        const made = applyChange(base, changeNow(change, effect.shared), false, effect.op.done);
        if (made > 0)
            baseChanged = true;
        // (children removed here from a relation that is not listed: the count moves once the hub said how many)
        if (made === 2 && change.kind === 2 && g.kw !== null)
            noteRemoved(g.kw, change, effect.op.done);
        if (made >= 2)
            g.dirty = true;
        if (made === 3)
            ask = true;
    }
    return ask;
}
/** the last applyToBase changed the node */
let baseChanged = false;
/** the effect adds or removes children in a relation that is not listed in the state: only its count moves */
function countsOnly(st, effect) {
    for (const change of effect.changes) {
        if (change.kind === 20 && change.names !== undefined) {
            for (const name of change.names) {
                const rel = st.rels.get(name);
                if (rel !== undefined && rel.children === null)
                    return true;
            }
        }
        if (change.kind !== 1 && change.kind !== 2)
            continue;
        const rel = st.rels.get(change.relation);
        if (rel !== undefined && rel.children === null && (change.ids === undefined || change.ids.length > 0))
            return true;
    }
    return false;
}
/** a change of an effect with the ids the hub gave since */
function changeNow(change, shared) {
    const c = { kind: change.kind, relation: change.relation, staticIds: change.staticIds };
    if (change.names !== undefined && !shared)
        c.names = change.names;
    if (change.ids !== undefined)
        c.ids = change.ids.map(norm);
    if (change.id !== undefined)
        c.id = norm(change.id);
    return c;
}
/** makes an effect on a state. 0: nothing changed, 1: changed, 2: whether it changes it cannot be told (a count) */
function replay(st, effect) {
    let out = 0;
    for (const change of effect.changes) {
        const c = changeNow(change);
        const rel = c.kind === 1 || c.kind === 2 ? st.rels.get(c.relation) : undefined;
        const count = rel !== undefined && rel.children === null && (c.ids === undefined || c.ids.length > 0);
        const made = applyChange(st, c, false, effect.op.done);
        if (count || made >= 2)
            out = 2;
        else if (made === 1 && out === 0)
            out = 1;
    }
    return out;
}
/**
 * A whole node at version 0 came while changes answered without a version are kept (g.flats, in the order of the
 * hub): it has the ones answered before it was asked (g.flatsFrom), and of the others those the hub made before it
 * wrote the node, which is not told. Every place the node can have been written at (after the change k - 1: making
 * that change again changes nothing) gives a node, with the changes from k made on it: when they are all the same
 * node, it is the node of the hub. ask: they are not (or a count cannot be told)
 */
function replayFlats(g, st) {
    const flats = g.flats;
    const n = flats.length;
    const from = Math.min(g.flatsFrom, n);
    if (n === from)
        return { st, ask: false, changed: false };
    if (n - from > 16) {
        for (let i = from; i < n; i++)
            replay(st, flats[i]);
        return { st, ask: true, changed: true };
    }
    let result;
    let ask = false;
    for (let k = n; k >= from; k--) {
        if (k > from && replay(cloneState(st), flats[k - 1]) === 1)
            continue;
        const made = cloneState(st);
        for (let i = k; i < n; i++)
            if (replay(made, flats[i]) === 2)
                ask = true;
        if (result !== undefined && !sameState(result, made))
            ask = true;
        result = made;
    }
    return { st: result, ask, changed: !sameState(st, result) };
}
/** the effect no longer waits (answered, refused or given up) */
function forget(g, effect) {
    const index = g.pend.indexOf(effect);
    if (index < 0)
        return;
    if (index > 0)
        g.dirty = true;
    if (effect.at !== undefined)
        g.acked--;
    g.pend.remove(effect);
}
/**
 * The effects answered in step and the changes of the hub that waited, applied to the node of the hub one version
 * after the other
 */
function advance(node, fs) {
    const g = node._gn;
    if (g.v === undefined || g.e !== epochNow(fs))
        return;
    for (;;) {
        const next = g.v + 1;
        let effect;
        if (g.acked > 0) {
            const first = g.pend.first();
            effect = first !== undefined && first.at === next ? first : g.pend.find((e) => e.at === next);
        }
        if (effect !== undefined) {
            const ask = applyToBase(g, effect);
            forget(g, effect);
            g.v = next;
            if (ask)
                return stale(node, fs);
            continue;
        }
        if (g.wait !== null && g.waitE !== g.e)
            g.wait = null;
        if (g.wait !== null) {
            const i = g.wait.findIndex((w) => w.version === next);
            if (i >= 0) {
                const changes = g.wait[i].changes;
                g.wait.splice(i, 1);
                if (!applyHubChanges(g, changes))
                    return stale(node, fs);
                g.v = next;
                continue;
            }
        }
        break;
    }
    if (g.wait !== null) {
        g.wait = g.wait.filter((w) => w.version > g.v);
        if (g.wait.length === 0)
            g.wait = null;
    }
    if (g.acked > 0 || g.wait !== null)
        watchNode(node);
}
function applyHubChanges(g, changes) {
    const base = g.base !== null ? g.base : g.st;
    g.dirty = true;
    for (const change of changes) {
        if (applyChange(base, change, true) < 0)
            return false;
        if (g.kw !== null)
            noteChanges(g.kw, null, [change], HUB);
    }
    return true;
}
/** what the program sees is made again when the node of the hub moved under the changes waiting */
function refresh(node) {
    const g = node._gn;
    if (g.pend.length === 0) {
        if (g.base !== null) {
            g.st = g.base;
            g.base = null;
        }
    }
    else if (g.dirty) {
        const st = cloneState(g.base);
        g.pend.forEach((effect) => {
            for (const change of effect.changes)
                applyChange(st, change, false);
        });
        g.st = st;
    }
    if (!g.dirty)
        return;
    g.dirty = false;
    syncInfo(node);
    signal(node);
}
/**
 * The node is not the one of the hub at a known version anymore. What the hub answered in step and its changes that
 * came early are kept: the whole node that comes can be older than them (an answer and the long poll do not arrive in
 * the order the hub wrote them), they are then made on it; a newer one holds them
 */
function unconfirm(node) {
    const g = node._gn;
    if (g.v !== undefined)
        g.top = g.v;
    g.v = undefined;
    refresh(node);
}
/** a change of the hub kept until the versions before it are there */
function hold(g, epoch, version, changes) {
    if (g.wait === null || g.waitE !== epoch || g.wait.length >= 256)
        g.wait = [];
    g.waitE = epoch;
    if (!g.wait.some((w) => w.version === version))
        g.wait.push({ version, changes });
}
/** the node is asked again, whole (Z), as a list whose change could not be applied */
function stale(node, fs) {
    unconfirm(node);
    const g = node._gn;
    g.asked = Date.now();
    const first = !g.zOut;
    if (first) {
        g.zOut = true;
        // (the node the hub said it sends can come first: written before them)
        if (!g.told)
            g.flatsFrom = g.flats !== null ? g.flats.length : 0;
    }
    watch.delete(node);
    const id = node._server_id;
    const inst = fs || theFs();
    if (isReal(id) && inst && inst._hub && inst._hub_graph_nodes()) {
        // (the connection asks once until the node comes)
        if (first && inst._hub.listStale(id) !== false)
            g.owed++;
        else if (g.owed === 0)
            g.owed = 1;
        if (g.prov)
            watchNode(node);
    }
}
/**
 * No other whole node came for a while after one that was not the last the hub was to send: the hub wrote one for
 * several. The node is the one that came; an answer in step or a change of the hub that waits was made on a node
 * that is not sure to be this one: the node is asked, and comes at its version
 */
function settleProv(node, fs) {
    const g = node._gn;
    g.prov = false;
    g.owed = 0;
    g.skip = 0;
    g.zOut = false;
    g.told = false;
    g.doubt = true;
    watch.delete(node);
    if (g.acked > 0 || g.wait !== null) {
        stale(node, fs);
        g.top = 1;
        return;
    }
    g.v = 0;
    g.top = undefined;
    g.flats = null;
    refresh(node);
}
/** the hub said it sends the node whole: asked if it does not come */
function awaitWhole(node) {
    unconfirm(node);
    // (what was answered before is in the node that comes)
    node._gn.flats = null;
    node._gn.flatsFrom = 0;
    node._gn.told = true;
    node._gn.asked = Date.now();
    node._gn.owed++;
    watch.delete(node);
    watchNode(node);
}
/**
 * The hub made the change of this effect on a node nobody else follows: no version (the node stays at 0), the node
 * of the hub is the one the session has with this change. A node that is not confirmed here gets it on the whole
 * node that comes; a whole node at version 0 can also be one the hub wrote before the change (an answer and the long
 * poll do not arrive in the order written), so the change is kept a while and made again on such a node: the changes
 * made here are the only ones a node at version 0 has, and making them again in their order on a node that has them
 * gives the same node
 */
function flat(fs, effect, epoch) {
    var _a, _b;
    const node = effect.node;
    const g = node._gn;
    if ((g.cnt === epoch || effect.cnt === epoch) && epoch !== undefined) {
        // its versions are counted (an answer before this one gave one, or the node had one when the command left): the
        // hub changed nothing in it, and the session has it as the hub does. What the change did here is taken back
        forget(g, effect);
        g.dirty = true;
        return refresh(node);
    }
    // a count it moves, when the node came whole while the change was on its way: with it or not, that is not told
    const unsure = effect.op.seq <= g.wSeq && g.e === epoch && countsOnly(g.base !== null ? g.base : g.st, effect);
    const ask = applyToBase(g, effect) || unsure;
    if (baseChanged) {
        // (children added are refused when another program added them before; what is removed or set is the same
        // whenever it was made)
        const cmd = effect.op.cmd;
        const adds = cmd.kind === 'c' || cmd.kind === 'C' || cmd.kind === 'm' || (cmd.kind === 'a' && cmd.refs.length === 0);
        if (adds)
            g.flatAt = Date.now();
    }
    forget(g, effect);
    // not a node of this session yet: it comes whole when the session loads it, as it was before this change maybe
    if (g.e !== epoch)
        unconfirm(node);
    else if (g.v !== undefined && g.v > 0) {
        // changes of other programs made after this one (they are counted, this one was not) are in the node already:
        // not in the order of the hub
        return stale(node, fs);
    }
    if (ask && g.e === epoch)
        return stale(node, fs);
    const now = Date.now();
    if (g.v === undefined || now - g.asked < flatKeep()) {
        if (g.flats === null || g.flatsE !== epoch) {
            g.flats = [];
            g.flatsE = epoch;
            g.flatsFrom = 0;
            flatLog.push({ node, t: now });
            if (flatTimer === undefined) {
                flatTimer = setTimeout(forgetFlats, flatKeep() + 100);
                (_b = (_a = flatTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
            }
        }
        if (g.flats.length >= 1024) {
            g.flats.shift();
            if (g.flatsFrom > 0)
                g.flatsFrom--;
        }
        g.flats.push(effect);
    }
    refresh(node);
}
/** the changes kept for a whole node are let go once none is waited for */
function forgetFlats() {
    var _a, _b;
    flatTimer = undefined;
    const now = Date.now();
    const keep = flatKeep();
    const epoch = epochNow();
    for (;;) {
        const first = flatLog.first();
        if (first === undefined || now - first.t < keep)
            break;
        flatLog.shift();
        const g = first.node._gn;
        if (g.flats === null)
            continue;
        if (g.flatsE === epoch && (g.v === undefined || now - g.asked < keep)) {
            flatLog.push({ node: first.node, t: now });
        }
        else
            g.flats = null;
    }
    if (flatLog.length > 0) {
        flatTimer = setTimeout(forgetFlats, keep + 100);
        (_b = (_a = flatTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
}
function watchNode(node) {
    var _a, _b;
    if (!watch.has(node))
        watch.set(node, Date.now());
    if (watchTimer !== undefined)
        return;
    watchTimer = setTimeout(() => {
        watchTimer = undefined;
        const fs = theFs();
        const epoch = epochNow(fs);
        const now = Date.now();
        watch.forEach((since, node) => {
            const g = node._gn;
            const waiting = g.acked > 0 || g.wait !== null;
            if (g.e === epoch && g.v === undefined && g.prov) {
                if (now - since >= nodeWait)
                    fromHub(() => settleProv(node, fs));
                return;
            }
            // (a new session loads its nodes again)
            if (!waiting && (g.e !== epoch || g.v !== undefined))
                watch.delete(node);
            else if (now - since >= nodeWait) {
                // (what the hub was to send did not come)
                if (g.owed > 0) {
                    g.owed = 0;
                    g.skip = 0;
                    g.doubt = true;
                }
                fromHub(() => stale(node, fs));
            }
        });
        if (watch.size > 0) {
            const again = Array.from(watch.keys());
            for (const node of again)
                watchNode(node);
        }
    }, Math.min(1000, nodeWait));
    (_b = (_a = watchTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
}
// the changes made here are numbered in the order made; the last one written
let madeSeq = 0;
let writtenSeq = 0;
function newOp(home, cmd) {
    return { home, cmd, effects: [], resolve: null, reject: null, state: 0, verify: false, seq: ++madeSeq };
}
/**
 * The new nodes a change that waits to be written names are created with it: the changes made on them before (kept
 * with the node until something names it) are written too, at their place in the order made. One made before changes
 * that left already goes late: its nodes are asked once it is answered
 */
function attach(made) {
    const take = (ref) => {
        if (!(ref instanceof HubNode) || ref._server_id != null)
            return;
        const g = data(ref);
        if (g.due)
            return;
        g.due = true;
        const log = g.log;
        if (log === null)
            return;
        g.log = null;
        log.forEach((held) => {
            const items = queue.items;
            let at = items.length;
            while (at > queue.head && items[at - 1].seq > held.seq)
                at--;
            items.splice(at, 0, held);
            if (held.seq < writtenSeq)
                held.late = true;
            attach(held);
        });
    };
    take(made.home);
    const cmd = made.cmd;
    if (cmd.ref)
        take(cmd.ref);
    if (cmd.refs !== undefined)
        for (const ref of cmd.refs)
            take(ref);
}
/** the change is given up: its effects are taken back, its promise rejects */
function fail(made, error) {
    if (made.state === 2)
        return;
    made.state = 2;
    for (const effect of made.effects) {
        const g = effect.node._gn;
        if (g.kw !== null && g.pend.indexOf(effect) >= 0)
            noteUndone(g.kw, effect);
        forget(g, effect);
        g.dirty = true;
        refresh(effect.node);
    }
    if (made.reject !== null)
        made.reject(error instanceof Error ? error : new GraphError('failed', String(error)));
}
/**
 * Writes a command K in the batch, once the models it names have an id (given in this batch, when it has room).
 * False: the batch is full, nothing is written
 */
function writeOp(out, made) {
    const cmd = made.cmd;
    const home = made.home;
    if (typeof home !== 'number' && home._server_id == null && !FileSystem_1.FileSystem._register(out, home))
        return false;
    const ref = cmd.ref;
    if (ref && typeof ref !== 'number' && ref._server_id == null && !FileSystem_1.FileSystem._register(out, ref))
        return false;
    const refs = cmd.refs;
    if (refs !== undefined) {
        for (let i = 0; i < refs.length; i++) {
            const item = refs[i];
            if (typeof item !== 'number' && item._server_id == null && !FileSystem_1.FileSystem._register(out, item))
                return false;
        }
    }
    const command = { kind: cmd.kind };
    if (cmd.relation !== undefined)
        command.relation = cmd.relation;
    if (ref !== undefined)
        command.id = idNow(ref);
    if (refs !== undefined) {
        const ids = (command.ids = new Array(refs.length));
        for (let i = 0; i < refs.length; i++)
            ids[i] = idNow(refs[i]);
    }
    const id = idNow(home);
    if (out.w)
        out.w.nodeChange(id, command);
    else
        out.mod += `K ${id} ${(0, HubCommands_1.nodeCommandText)(command)} `;
    made.state = 1;
    made.epoch = out.graph.epoch;
    for (const effect of made.effects) {
        const g = effect.node._gn;
        const known = g.e === made.epoch && ((g.v !== undefined && g.v > 0) || (g.top !== undefined && g.top > 0));
        effect.cnt = known || g.cnt === made.epoch ? made.epoch : undefined;
    }
    if (made.seq > writtenSeq)
        writtenSeq = made.seq;
    if (out.nodeOps === undefined)
        out.nodeOps = [];
    out.nodeOps.push(made);
    flying.push(made);
    return true;
}
/** what a change touches: a node the hub knows by its id */
function touched(made) {
    const refs = [made.home, ...(made.cmd.refs || [])];
    if (made.cmd.ref)
        refs.push(made.cmd.ref);
    for (const effect of made.effects)
        refs.push(effect.node);
    return refs.map((ref) => (typeof ref !== 'number' && isReal(ref._server_id) ? ref._server_id : ref));
}
/** goes over the parked changes that may leave, and with queued over the ones of the queue: these touch no node of one that stays. visit: false, it stays */
function eachFree(queued, visit) {
    const stays = new Set();
    const look = (made, may) => {
        const nodes = touched(made);
        if (!may || nodes.some((node) => stays.has(node)) || !visit(made))
            for (const node of nodes)
                stays.add(node);
    };
    parked.forEach((made) => look(made, !queued));
    if (queued)
        queue.forEach((made) => look(made, true));
}
/** when a parked change may leave (a date), Infinity: none waits */
function parkedAt() {
    let at = Infinity;
    eachFree(false, (made) => ((at = Math.min(at, made.park.at)), false));
    return at;
}
/** stands in the changed models of the connector for the changes of nodes waiting: written with the next request */
class NodeQueue extends Model_1.Model {
    _get_fs_data(out) {
        if (out.graph === undefined) {
            for (let made = queue.shift(); made !== undefined; made = queue.shift())
                fail(made, unsupported());
            return;
        }
        if (parked.length > 0)
            return writeFree(out, true);
        while (queue.length > 0) {
            if (out.budget !== undefined && FileSystem_1.FileSystem._written_size(out) >= out.budget) {
                out.later.push(this);
                return;
            }
            const made = queue.first();
            let written;
            try {
                written = writeOp(out, made);
            }
            catch (error) {
                // a model it names cannot be written: given up, the others go with the next request
                queue.shift();
                fail(made, error);
                if (queue.length > 0)
                    setTimeout(() => kick(), 0);
                throw error;
            }
            if (!written) {
                out.later.push(this);
                return;
            }
            queue.shift();
        }
    }
}
NodeQueue._constructorName = 'GraphNodeQueue';
const sentinel = new NodeQueue();
/** the same for the parked changes: in requests of their own (HubConnection, apart) */
class ParkedQueue extends Model_1.Model {
    _get_fs_data(out) {
        if (out.graph === undefined) {
            for (let made = parked.shift(); made !== undefined; made = parked.shift())
                fail(made, unsupported());
            return;
        }
        writeFree(out, false);
        if (parked.length > 0)
            out.later.push(this);
    }
}
ParkedQueue._constructorName = 'GraphNodeParked';
const parkedSentinel = new ParkedQueue();
/** writes the changes of the queue no parked one holds back, or (queued false) the parked ones whose turn it is */
function writeFree(out, queued) {
    const now = Date.now();
    const from = queued ? queue : parked;
    const gone = [];
    let most = Infinity;
    let full = false;
    let failed;
    eachFree(queued, (made) => {
        if (full || failed !== undefined || gone.length >= most)
            return false;
        if (!queued) {
            most = Math.min(most, made.park.most);
            if (made.park.at > now || gone.length >= most)
                return false;
        }
        if (out.budget !== undefined && FileSystem_1.FileSystem._written_size(out) >= out.budget)
            return !(full = true);
        try {
            if (!writeOp(out, made))
                return !(full = true);
        }
        catch (error) {
            failed = error;
            fail(made, error);
        }
        gone.push(made);
        // (changes made after it left before it)
        if (!queued)
            made.late = true;
        return true;
    });
    for (const made of gone)
        from.remove(made);
    if (failed !== undefined) {
        if (queue.length + parked.length > 0)
            setTimeout(() => (kick(), park()), 0);
        throw failed;
    }
    // (and what these held back, once they are answered)
    if (queued ? full : gone.length > 0 && queue.length > 0)
        out.later.push(sentinel);
}
/** the parked changes wait for their turn */
function park() {
    if (parked.length > 0)
        FileSystem_1.FileSystem._objects_to_send.set(parkedSentinel.model_id, parkedSentinel);
    // (what they held back)
    if (queue.length > 0)
        FileSystem_1.FileSystem._objects_to_send.set(sentinel.model_id, sentinel);
}
/** a request leaves soon with what waits (after the current task of the program, as for what it asks) */
function kick(model = sentinel) {
    FileSystem_1.FileSystem._objects_to_send.set(model.model_id, model);
    FileSystem_1.FileSystem.signal_change(model);
    FileSystem_1.FileSystem._send_data_to_hub_debounced();
    FileSystem_1.FileSystem._send_after_task();
}
function checkRelation(relation) {
    if (typeof relation !== 'string' || relation.length === 0)
        throw new GraphError('refused', 'a relation needs a name', 4);
    if (relation.length > 1024 || (relation.length > 341 && Buffer_length(relation) > 1024)) {
        throw new GraphError('refused', 'the name of a relation is at most 1,024 bytes', 4);
    }
    return relation;
}
function Buffer_length(text) {
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length * 3;
}
function checkRef(ref, what) {
    if (ref instanceof Model_1.Model) {
        if (ref._hub_stand_in === true)
            return ref._server_id;
        return ref;
    }
    if (typeof ref === 'number' && Number.isSafeInteger(ref) && ref > 0)
        return ref;
    // (the hub keeps the id 0: status 5)
    if (ref === 0)
        throw new GraphError('refused', `${what}: the id 0 names no node (reserved)`, 5);
    throw new GraphError('refused', `${what}: a model or a server id is expected`, 4);
}
function checkRefs(refs, what) {
    if (!Array.isArray(refs))
        throw new GraphError('refused', `${what}: an array is expected`, 4);
    const out = new Array(refs.length);
    for (let i = 0; i < refs.length; i++)
        out[i] = checkRef(refs[i], what);
    return out;
}
/** the text of info.id of a node the program holds; undefined when it does not hold it */
function staticIdOf(ref) {
    const node = typeof ref === 'number' ? FileSystem_1.FileSystem._models.get(ref) : ref;
    if (node === undefined || node._hub_stand_in === true)
        return undefined;
    const id = node.info != null ? node.info.id : undefined;
    const text = id != null && typeof id.get === 'function' ? id.get() : undefined;
    return typeof text === 'string' ? text : '';
}
/** every node the program holds: the ones of the hub, and the new ones the changes that wait name */
function eachNode(fn) {
    FileSystem_1.FileSystem._models.forEach((model) => {
        if (model instanceof HubNode && model._gn !== undefined)
            fn(model);
    });
    const fresh = (ref) => {
        if (ref instanceof HubNode && ref._gn !== undefined && !isReal(ref._server_id))
            fn(ref);
    };
    const waiting = (made) => {
        fresh(made.home);
        if (made.cmd.ref)
            fresh(made.cmd.ref);
        if (made.cmd.refs !== undefined)
            for (const ref of made.cmd.refs)
                fresh(ref);
    };
    queue.forEach(waiting);
    parked.forEach(waiting);
    flying.forEach(waiting);
}
/**
 * The nodes the program holds that have, or had, a node as a parent: by the id of the parent, or by the node for a
 * new one. The children of a node are not always known from the node (a relation that is not listed, a child added
 * by another program whose operation is on its way, an older copy of the node): their own parents tell. Only added
 * to; what no longer holds is dropped when it is read
 */
const kidsById = new Map();
const kidsByNode = new WeakMap();
/** each change of a set of kidsById / kidsByNode (a node in, a node out): what childrenHeld read is read again */
const kidsVersion = new WeakMap();
function kidsChanged(set) {
    kidsVersion.set(set, (kidsVersion.get(set) || 0) + 1);
}
function linkKid(parent, child) {
    if (parent === 0)
        return;
    const key = norm(parent);
    if (typeof key === 'number') {
        const set = kidsById.get(key);
        if (set === undefined)
            kidsById.set(key, new Set([child]));
        else if (!set.has(child)) {
            set.add(child);
            kidsChanged(set);
        }
    }
    else {
        const set = kidsByNode.get(key);
        if (set === undefined)
            kidsByNode.set(key, new Set([child]));
        else if (!set.has(child)) {
            set.add(child);
            kidsChanged(set);
        }
    }
}
const heldReads = new WeakMap();
function heldStillRight(read, byId, byNode) {
    if (read.edits !== parentsEdits || read.byId !== byId || read.byNode !== byNode)
        return false;
    if (byId !== undefined && (kidsVersion.get(byId) || 0) !== read.byIdVersion)
        return false;
    if (byNode !== undefined && (kidsVersion.get(byNode) || 0) !== read.byNodeVersion)
        return false;
    const { nodes, gn, st, base, info } = read;
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const g = node._gn;
        if (g !== gn[i] || (g !== undefined && (g.st !== st[i] || g.base !== base[i])) || node.info !== info[i]) {
            return false;
        }
    }
    return true;
}
/**
 * the nodes the program holds that have the node `home` as a parent in that relation (in any: relation undefined),
 * as childrenHeld, and the same array again while they are the same: the caller can keep what it makes of it
 */
function childrenHeldKept(home, relation) {
    const id = home._server_id;
    const byId = isReal(id) ? kidsById.get(id) : undefined;
    const byNode = kidsByNode.get(home);
    let reads = heldReads.get(home);
    const key = relation === undefined ? '\u0000' : relation;
    const before = reads !== undefined ? reads.get(key) : undefined;
    if (before !== undefined && heldStillRight(before, byId, byNode))
        return before.kids;
    const kids = childrenHeld(home, relation);
    const read = {
        edits: parentsEdits, byId, byIdVersion: byId !== undefined ? kidsVersion.get(byId) || 0 : 0,
        byNode, byNodeVersion: byNode !== undefined ? kidsVersion.get(byNode) || 0 : 0,
        nodes: [], gn: [], st: [], base: [], info: [], kids,
    };
    const note = (node) => {
        const g = node._gn;
        read.nodes.push(node);
        read.gn.push(g);
        read.st.push(g !== undefined ? g.st : undefined);
        read.base.push(g !== undefined ? g.base : null);
        read.info.push(node.info);
    };
    if (byId !== undefined)
        byId.forEach(note);
    if (byNode !== undefined)
        byNode.forEach(note);
    if (reads === undefined)
        heldReads.set(home, (reads = new Map()));
    reads.set(key, read);
    return kids;
}
/**
 * at least as many as the nodes childrenHeld(home) can give (the nodes that had `home` as a parent, some no longer):
 * a program that wants every child of a relation knows from it at once that it does not hold them all
 */
function childrenHeldAtMost(home) {
    var _a, _b, _c, _d;
    let n = 0;
    const id = typeof home === 'number' ? home : home._server_id;
    if (isReal(id))
        n += (_b = (_a = kidsById.get(id)) === null || _a === void 0 ? void 0 : _a.size) !== null && _b !== void 0 ? _b : 0;
    const node = typeof home === 'number' ? FileSystem_1.FileSystem._models.get(home) : home;
    if (node instanceof HubNode)
        n += (_d = (_c = kidsByNode.get(node)) === null || _c === void 0 ? void 0 : _c.size) !== null && _d !== void 0 ? _d : 0;
    return n;
}
/** the nodes the program holds that have the node `home` as a parent (in that relation, or in any) */
function childrenHeld(home, relation) {
    const out = [];
    // (a node can be in both sets: a new node that the hub has since. A Set, not out.indexOf: a node of thousands of
    // children held read for each of them made a preload of a SpinalWall API minutes long)
    const taken = new Set();
    const read = (set) => {
        if (set === undefined)
            return;
        set.forEach((node) => {
            const g = node._gn;
            let any = false;
            let fits = false;
            const look = (st) => {
                if (st === null)
                    return;
                for (const link of st.parents) {
                    if (!same(link.id, home))
                        continue;
                    any = true;
                    if (relation === undefined || link.relation === relation)
                        fits = true;
                }
            };
            if (g !== undefined) {
                look(g.st);
                look(g.base);
            }
            if (!any) {
                set.delete(node);
                kidsChanged(set);
            }
            else if (fits && !taken.has(node)) {
                taken.add(node);
                out.push(node);
            }
        });
    };
    const id = typeof home === 'number' ? home : home._server_id;
    if (isReal(id))
        read(kidsById.get(id));
    const node = typeof home === 'number' ? FileSystem_1.FileSystem._models.get(home) : home;
    if (node instanceof HubNode)
        read(kidsByNode.get(node));
    return out;
}
/** what a change does to each node the program holds, as the hub does it */
function effectsOf(made) {
    const cmd = made.cmd;
    const home = made.home;
    const homeNode = nodeOf(home);
    const byNode = new Map();
    const on = (node, change) => {
        if (node === undefined)
            return;
        if (change.kind === 5)
            linkKid(change.id, node);
        const changes = byNode.get(node);
        if (changes === undefined)
            byNode.set(node, [change]);
        else
            changes.push(change);
    };
    const st = homeNode !== undefined ? data(homeNode).st : undefined;
    switch (cmd.kind) {
        case 'i':
            on(homeNode, { kind: 12, id: cmd.ref });
            break;
        case 'e':
            on(homeNode, { kind: 11, id: cmd.ref });
            break;
        case 'a': {
            if (homeNode !== undefined) {
                const statics = new Array(cmd.refs.length);
                const rel = st.rels.get(cmd.relation);
                const listed = rel === undefined || rel.children !== null;
                for (let i = 0; i < cmd.refs.length; i++) {
                    const text = staticIdOf(cmd.refs[i]);
                    // a child the program does not hold: its static id is with the hub
                    if (text === undefined && listed)
                        made.verify = true;
                    statics[i] = text || '';
                }
                on(homeNode, { kind: 1, relation: cmd.relation, ids: cmd.refs, staticIds: statics });
                if (cmd.ref)
                    on(homeNode, { kind: 9, relation: cmd.relation, id: cmd.ref });
            }
            for (const child of cmd.refs) {
                const node = nodeOf(child);
                if (node === undefined)
                    continue;
                on(node, { kind: 5, relation: cmd.relation, id: home });
                if (cmd.ref)
                    on(node, { kind: 7, id: cmd.ref });
            }
            break;
        }
        case 'x':
            on(homeNode, { kind: 2, relation: cmd.relation, ids: cmd.refs });
            for (const child of cmd.refs)
                on(nodeOf(child), { kind: 6, relation: cmd.relation, id: home });
            break;
        case 'r': {
            on(homeNode, { kind: 3, relation: cmd.relation });
            // (a node that is its own child in a relation that is not listed here)
            on(homeNode, { kind: 6, relation: cmd.relation, id: home });
            const rel = st !== undefined ? st.rels.get(cmd.relation) : undefined;
            const told = new Set();
            if (rel !== undefined && rel.children !== null) {
                for (const child of rel.children) {
                    const node = nodeOf(child);
                    if (node === undefined || told.has(node))
                        continue;
                    told.add(node);
                    on(node, { kind: 6, relation: cmd.relation, id: home });
                }
            }
            // (and the ones known by their own parents: the relation is not always listed here, nor as the hub has it)
            for (const child of childrenHeld(home, cmd.relation)) {
                if (!told.has(child))
                    on(child, { kind: 6, relation: cmd.relation, id: home });
            }
            break;
        }
        case 'm':
            on(homeNode, { kind: 4, relation: cmd.relation });
            if (cmd.ref)
                on(homeNode, { kind: 9, relation: cmd.relation, id: cmd.ref });
            break;
        case 'c':
        case 'd':
            for (const context of cmd.refs)
                on(homeNode, { kind: cmd.kind === 'c' ? 7 : 8, id: context });
            break;
        case 'C':
            // (makes the relation when the node does not have it)
            on(homeNode, { kind: 4, relation: cmd.relation });
            for (const context of cmd.refs)
                on(homeNode, { kind: 9, relation: cmd.relation, id: context });
            break;
        case 'D':
            for (const context of cmd.refs)
                on(homeNode, { kind: 10, relation: cmd.relation, id: context });
            break;
        case 'g': {
            if (st === undefined) {
                // a node the program does not hold: its links are known by the nodes it holds. One with a relation that is
                // not listed is asked once the hub answered (whether the node was in it is with the hub)
                eachNode((model) => {
                    if (byNode.has(model))
                        return;
                    const other = model._gn.st;
                    let linked = false;
                    for (const link of other.parents)
                        linked = linked || same(link.id, home);
                    if (!linked) {
                        other.rels.forEach((rel) => {
                            linked = linked || (rel.children === null ? rel.count > 0 : rel.index !== null ? relHas(rel, home) : indexOfRef(rel.children, home) >= 0);
                        });
                    }
                    if (linked)
                        on(model, { kind: 20, id: home });
                });
                break;
            }
            // its parents and its children lose every link to it (the ones not known here are told by the answer)
            const out = (node, parent) => {
                if (node === undefined || node === homeNode || byNode.has(node))
                    return;
                // (its relations that are not listed lose one child for each of them the node is a child in)
                const names = [];
                for (const link of st.parents)
                    if (nodeOf(link.id) === node)
                        names.push(link.relation);
                // (a parent the node of the hub no longer names: which of its relations the node is in is with the hub)
                on(node, { kind: 20, id: home, names: parent && names.length === 0 ? undefined : names });
            };
            for (const link of st.parents)
                out(nodeOf(link.id));
            const ups = data(homeNode).ups;
            if (ups !== null) {
                if (Date.now() - data(homeNode).upsAt > flatKeep())
                    data(homeNode).ups = null;
                else
                    ups.forEach((ref) => out(nodeOf(ref), true));
            }
            st.rels.forEach((rel) => {
                if (rel.children !== null)
                    for (const child of rel.children)
                        out(nodeOf(child));
            });
            // (and the ones known by their own parents: a relation is not always listed here, nor as the hub has it)
            for (const child of childrenHeld(home))
                out(child);
            on(homeNode, { kind: 13 });
            on(homeNode, { kind: 14 });
            break;
        }
    }
    byNode.forEach((changes, node) => made.effects.push({ op: made, node, changes }));
}
/**
 * A change of the links of a node, by a command K. node: a HubNode, or a server id: nothing needs to be loaded.
 * The nodes the program holds are changed at once (the node, its children, its parents), their binds run, and the
 * command leaves with the next request. The promise gives the answer of the hub ({status, done}); it rejects with
 * a GraphError carrying the status when the hub refuses the change (1, 2, 4 or 5): the nodes are then the ones the
 * hub sends.
 */
function op(node, change) {
    let made;
    try {
        const home = checkRef(node, 'the node');
        const c = change;
        const cmd = { kind: c != null ? c.kind : undefined };
        switch (cmd.kind) {
            case 'i':
                cmd.ref = checkRef(c.model, 'info');
                break;
            case 'e':
                cmd.ref = c.model == null || c.model === 0 ? 0 : checkRef(c.model, 'the element');
                break;
            case 'a':
                cmd.relation = checkRelation(c.relation);
                cmd.ref = c.context == null || c.context === 0 ? 0 : checkRef(c.context, 'the context');
                cmd.refs = checkRefs(c.children, 'the children');
                break;
            case 'x':
                cmd.relation = checkRelation(c.relation);
                cmd.refs = checkRefs(c.children, 'the children');
                break;
            case 'r':
                cmd.relation = checkRelation(c.relation);
                break;
            case 'm':
                cmd.relation = checkRelation(c.relation);
                cmd.ref = c.context == null || c.context === 0 ? 0 : checkRef(c.context, 'the context');
                break;
            case 'c':
            case 'd':
                cmd.refs = checkRefs(c.contexts, 'the contexts');
                break;
            case 'C':
            case 'D':
                cmd.relation = checkRelation(c.relation);
                cmd.refs = checkRefs(c.contexts, 'the contexts');
                break;
            case 'g':
                break;
            default:
                throw new GraphError('refused', 'unknown change of a node', 4);
        }
        // a hub that does not know the nodes, when it is known already (otherwise told when the command is written)
        const fs = theFs();
        if (fs && fs._hub_version != null && !fs._hub_graph_nodes())
            throw unsupported();
        if (cmd.kind === 'a') {
            // refused whole by the hub: a child given twice, or already in the relation, by its id or by its static id
            // (the text of info.id, when it has one) as far as they are known here
            const homeNode = nodeOf(home);
            const rel = homeNode !== undefined ? data(homeNode).st.rels.get(cmd.relation) : undefined;
            const listed = rel !== undefined && rel.children !== null && rel.children.length > 0 ? rel : undefined;
            const several = cmd.refs.length > 1;
            const given = several ? new Set() : undefined;
            let texts;
            let there;
            for (const child of cmd.refs) {
                const key = norm(child);
                let twice = (given !== undefined && given.has(key)) || (listed !== undefined && relHas(listed, child));
                if (!twice && (several || listed !== undefined)) {
                    const text = staticIdOf(child);
                    if (text) {
                        if (listed !== undefined && listed.statics !== null) {
                            if (there === undefined)
                                there = new Set(listed.statics);
                            twice = there.has(text);
                        }
                        if (several) {
                            if (texts === undefined)
                                texts = new Set();
                            twice = twice || texts.has(text);
                            texts.add(text);
                        }
                    }
                }
                if (twice)
                    throw refused(1);
                if (given !== undefined)
                    given.add(key);
            }
        }
        // (nothing to change: answered at once, as the hub answers it)
        if (cmd.refs !== undefined && cmd.refs.length === 0 && cmd.kind !== 'a')
            return Promise.resolve({ status: 0, done: 0 });
        made = newOp(home, cmd);
    }
    catch (error) {
        if (error instanceof GraphError && error.code === 'refused')
            error.local = true;
        const rejected = Promise.reject(error);
        rejected.catch(() => undefined);
        return rejected;
    }
    const promise = new Promise((resolve, reject) => {
        made.resolve = resolve;
        made.reject = reject;
    });
    // (a program that does not wait for the answer is not stopped by a refusal: the hub sends the node again)
    promise.catch(() => undefined);
    effectsOf(made);
    for (const effect of made.effects)
        applyHere(effect);
    const home = made.home;
    const homeData = home instanceof HubNode ? data(home) : undefined;
    const waits = homeData !== undefined && homeData.due && homeData.log === null;
    if (typeof home !== 'number' && !waits && (home._server_id == null || (homeData !== undefined && homeData.log !== null))) {
        // a node the hub does not know yet, that nothing names: written when it is created there, after its creation
        if (homeData === undefined) {
            // (a model that is no node, without an id: the hub would refuse it)
            fail(made, refused(2));
            return promise;
        }
        if (homeData.log === null)
            homeData.log = new Fifo();
        homeData.log.push(made);
        if (home._server_id != null)
            kick(home);
    }
    else {
        queue.push(made);
        attach(made);
        kick();
    }
    return promise;
}
/**
 * The hub answered in step for this effect: applied to the node of the hub at that version, after the changes made
 * before it. A node that is not confirmed here (asked again, a new session): the hub wrote the session the whole
 * node before it made the command, and that node is on its way; the change is made on it when it comes
 */
function inStep(fs, effect, step, epoch) {
    const node = effect.node;
    const g = node._gn;
    const confirmed = g.v !== undefined && g.e === epoch;
    g.cnt = epoch;
    if (confirmed && g.doubt && g.v === 0 && step > 1) {
        // (the node here is not sure to be the one the hub made the change on: it comes at its version)
        effect.at = step - 1;
        effect.e = epoch;
        effect.shared = true;
        g.acked++;
        stale(node, fs);
        g.top = 1;
        return refresh(node);
    }
    if (confirmed && step - 1 <= g.v) {
        // (the node came whole meanwhile, with this change in it)
        forget(g, effect);
        g.dirty = true;
    }
    else {
        effect.at = step - 1;
        effect.e = epoch;
        effect.shared = true;
        g.acked++;
    }
    if (confirmed)
        advance(node, fs);
    else
        watchNode(node);
    refresh(node);
}
/** the answer of the hub to a command K */
function settle(fs, made, status, done, nodes) {
    made.state = 2;
    made.done = done;
    const epoch = epochNow(fs);
    const resent = made.epoch !== epoch;
    let steps;
    if (nodes.length > 16) {
        steps = new Map();
        for (let i = 0; i < nodes.length; i += 2)
            steps.set(nodes[i], nodes[i + 1]);
    }
    const stepOf = (id) => {
        if (steps !== undefined) {
            const step = steps.get(id);
            steps.delete(id);
            return step;
        }
        for (let i = 0; i < nodes.length; i += 2) {
            if (nodes[i] === id) {
                nodes[i] = -1;
                return nodes[i + 1];
            }
        }
        return undefined;
    };
    if (status !== 0 && status !== 3) {
        // refused, nothing changed on the hub: the effects are taken back. The hub sends again, whole, every node the
        // command names that the session follows, and names them here (step 0)
        for (const effect of made.effects) {
            const g = effect.node._gn;
            if (g.kw !== null && g.pend.indexOf(effect) >= 0)
                noteUndone(g.kw, effect);
            forget(g, effect);
            g.dirty = true;
        }
        for (let i = 0; i < nodes.length; i += 2) {
            const node = nodeOf(nodes[i]);
            if (node !== undefined && !isWholeNow(node, epoch))
                awaitWhole(node);
        }
        for (const effect of made.effects)
            refresh(effect.node);
        const error = refused(status);
        if (resent)
            error.resent = true;
        if (made.reject !== null)
            made.reject(error);
        return;
    }
    made.ok = true;
    // made (3: by the first run of the request, whose answer is lost: the nodes the command names come whole)
    for (const effect of made.effects) {
        const node = effect.node;
        const g = node._gn;
        const step = stepOf(node._server_id);
        if (isWholeNow(node, epoch, step)) {
            // the node came whole with this answer: what the command did is in it
            forget(g, effect);
            g.dirty = true;
            advance(node, fs);
            refresh(node);
            continue;
        }
        if (step !== undefined && step > 0 && epoch !== undefined) {
            inStep(fs, effect, step, epoch);
            continue;
        }
        if (step === undefined && epoch !== undefined) {
            flat(fs, effect, epoch);
            continue;
        }
        // not in step (0): the change is kept as made, the hub sends the node
        applyToBase(g, effect);
        forget(g, effect);
        if (g.e === epoch && epoch !== undefined)
            awaitWhole(node);
        else
            unconfirm(node);
    }
    // nodes the hub changed that were not changed here (links the program did not know): asked
    const others = (id, step) => {
        if (id < 0)
            return;
        const node = nodeOf(id);
        if (node === undefined || isWholeNow(node, epoch, step))
            return;
        if (step === 0)
            return awaitWhole(node);
        // a link the program did not know when it made the change (the hub had it): what a node out of the graph, or a
        // relation removed, did to this node is known all the same
        const cmd = made.cmd;
        // (the node of the command itself, loaded since the change was made by its id: asked)
        const changes = status !== 0 || epoch === undefined || node === nodeOf(made.home)
            ? undefined
            : cmd.kind === 'g'
                ? [{ kind: 20, id: made.home }]
                : cmd.kind === 'r'
                    ? [{ kind: 6, relation: cmd.relation, id: made.home }]
                    : undefined;
        if (changes === undefined)
            return stale(node, fs);
        const effect = { op: made, node, changes };
        applyHere(effect);
        inStep(fs, effect, step, epoch);
    };
    if (steps !== undefined)
        steps.forEach((step, id) => others(id, step));
    else
        for (let i = 0; i < nodes.length; i += 2)
            others(nodes[i], nodes[i + 1]);
    if (made.verify && status === 0) {
        const homeNode = nodeOf(made.home);
        if (homeNode !== undefined && homeNode._gn.v !== undefined)
            stale(homeNode, fs);
    }
    if (made.late) {
        // written after changes made after it (its node was new, and named later): on the other nodes it changes, the
        // order here is not the one of the hub. On its own node it is: whatever names that node is written after it
        const own = nodeOf(made.home);
        for (const effect of made.effects)
            if (effect.node !== own && effect.node._gn.v !== undefined)
                stale(effect.node, fs);
    }
    if (made.resolve !== null)
        made.resolve({ status: status, done });
}
function sameRefs(a, b) {
    if (a === null || b === null)
        return a === b;
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i++)
        if (!same(a[i], b[i]))
            return false;
    return true;
}
function sameState(a, b) {
    if (!same(a.info, b.info) || !same(a.element, b.element) || !sameRefs(a.contexts, b.contexts))
        return false;
    if (a.parents.length !== b.parents.length || a.rels.size !== b.rels.size)
        return false;
    for (let i = 0; i < a.parents.length; i++) {
        if (a.parents[i].relation !== b.parents[i].relation || !same(a.parents[i].id, b.parents[i].id))
            return false;
    }
    const names = Array.from(b.rels.keys());
    let i = 0;
    for (const [name, rel] of a.rels) {
        const other = b.rels.get(name);
        if (names[i++] !== name || rel.count !== other.count)
            return false;
        if (!sameRefs(rel.contexts, other.contexts) || !sameRefs(rel.children, other.children))
            return false;
    }
    return true;
}
function loadModel(id) {
    const loaded = FileSystem_1.FileSystem._models.get(id);
    if (loaded !== undefined)
        return Promise.resolve(loaded);
    const fs = theFs();
    if (!fs)
        return Promise.reject(new GraphError('failed', 'no connection to a hub'));
    return fs.load_ptrs([id]).then((models) => models[0]);
}
/** the nodes of references, loaded when needed, in order; one the hub has no more is left out */
function loadNodes(refs) {
    const ids = [];
    for (const ref of refs) {
        const key = norm(ref);
        if (typeof key === 'number' && FileSystem_1.FileSystem._models.get(key) === undefined)
            ids.push(key);
    }
    const fs = theFs();
    const loaded = ids.length > 0 && fs ? fs.load_ptrs(ids) : Promise.resolve();
    return loaded.then(() => {
        const nodes = [];
        for (const ref of refs) {
            const key = norm(ref);
            const model = typeof key === 'number' ? FileSystem_1.FileSystem._models.get(key) : key;
            const node = model ? adopt(model) : undefined;
            if (node !== undefined)
                nodes.push(node);
        }
        return nodes;
    });
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** the connection, once the hub said what it knows; rejects when it does not know the nodes */
async function ready() {
    const startedAt = Date.now();
    let fs = theFs();
    while ((!fs || fs._hub_version == null) && Date.now() - startedAt < FileSystem_1.FileSystem._callback_wait_timeout) {
        // (a connection given its session has no opening request to learn the hub from: it is asked)
        if (fs && fs._hub && typeof fs._hub.learnHub === 'function')
            fs._hub.learnHub();
        await sleep(20);
        fs = theFs();
    }
    if (!fs || !fs._hub_graph_nodes())
        throw unsupported();
    return fs;
}
/** asks the hub (M, J): the promise settles with what done makes of the operation that answers */
function ask(fs, command, done) {
    return new Promise((resolve, reject) => {
        var _a, _b;
        const cb = FileSystem_1.FileSystem._nb_callbacks++;
        const end = () => {
            const entry = asks.get(cb);
            if (entry === undefined)
                return;
            clearTimeout(entry.timer);
            asks.delete(cb);
            delete FileSystem_1.FileSystem._callbacks[cb];
        };
        // (a page of 100,000 nodes loaded takes a while: four times what a load waits for its model)
        const timeout = FileSystem_1.FileSystem._callback_wait_timeout;
        const timer = timeout > 0
            ? setTimeout(() => {
                end();
                reject(new GraphError('timeout', 'the hub did not answer'));
            }, timeout * 4)
            : undefined;
        if (timer !== undefined)
            (_b = (_a = timer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
        asks.set(cb, {
            resolve,
            reject,
            timer,
            done: (...args) => {
                end();
                done(resolve, reject, ...args);
            },
        });
        // the hub refused the command (a session that does not get the nodes), or its request was dropped
        FileSystem_1.FileSystem._callbacks[cb] = () => {
            end();
            reject(new GraphError('failed', 'the hub did not run the command'));
        };
        fs.send(command(cb), true);
    });
}
/** the server id of a node once the hub gave it; undefined for a node the hub does not know yet */
async function realId(ref) {
    if (typeof ref === 'number')
        return ref;
    if (ref._server_id == null)
        return undefined;
    const startedAt = Date.now();
    while (!isReal(ref._server_id)) {
        if (ref._server_id == null)
            return undefined;
        if (Date.now() - startedAt > FileSystem_1.FileSystem._callback_wait_timeout)
            throw new GraphError('timeout', 'the hub did not answer');
        await sleep(10);
    }
    return ref._server_id;
}
/**
 * A page of the children of a node (M), read on the hub where it is. relation: a name, or none for every relation (one
 * entry per link). The nodes of the page are loaded (nodes) unless idsOnly; staticIds: the text of info.id of each.
 */
async function children(node, relation, options = {}) {
    const ref = checkRef(node, 'the node');
    const name = relation == null ? '' : String(relation);
    const offset = Math.max(0, Math.floor(options.offset || 0));
    const limit = Math.max(0, Math.floor(options.limit || 0));
    const id = await realId(ref);
    if (id === undefined) {
        // a node the hub does not know yet: what the program put in it
        const held = nodeOf(ref);
        if (held === undefined)
            throw refused(2);
        const st = data(held).st;
        const ids = [];
        const texts = [];
        for (const rel of st.rels.values()) {
            if (name !== '' && rel.name !== name)
                continue;
            if (rel.children === null)
                throw new GraphError('failed', 'the children of a node the hub does not know yet are not listed');
            for (let i = 0; i < rel.children.length; i++) {
                ids.push(norm(rel.children[i]));
                texts.push(rel.statics[i]);
            }
        }
        const end = limit > 0 ? offset + limit : ids.length;
        const page = { total: ids.length, offset, ids: ids.slice(offset, end) };
        if (options.staticIds)
            page.staticIds = texts.slice(offset, end);
        if (!options.idsOnly)
            page.nodes = await loadNodes(page.ids);
        return page;
    }
    const fs = await ready();
    const flags = (options.staticIds ? 1 : 0) | (options.idsOnly ? 2 : 0);
    const page = await ask(fs, (cb) => `M ${cb} ${id} ${(0, HubCommands_1.encodeName)(name)},${offset},${limit},${flags} `, (resolve, reject, status, total, at, ids, staticIds) => {
        if (status !== 0)
            return reject(refused(status));
        const answer = { total, offset: at, ids };
        if (staticIds !== null)
            answer.staticIds = staticIds;
        resolve(answer);
    });
    if (!options.idsOnly)
        page.nodes = await loadNodes(page.ids);
    return page;
}
async function byStaticId(ids, load = true) {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
        throw new GraphError('refused', 'static ids: an array of texts is expected', 4);
    }
    const found = ids.map(() => []);
    // (an empty text is no static id: not asked)
    const asked = [];
    for (let i = 0; i < ids.length; i++)
        if (ids[i] !== '')
            asked.push(i);
    if (asked.length > 0) {
        const fs = await ready();
        for (let start = 0; start < asked.length; start += 100000) {
            const part = asked.slice(start, start + 100000);
            const answer = await ask(fs, (cb) => `J ${cb} ${load ? 1 : 0} ${part.map((i) => (0, HubCommands_1.encodeName)(ids[i])).join(',')} `, (resolve, reject, status, nodes) => (status !== 0 ? reject(refused(status)) : resolve(nodes)));
            part.forEach((i, k) => {
                found[i] = answer[k] || [];
            });
        }
    }
    if (!load)
        return found;
    const out = [];
    for (const group of found)
        out.push(await loadNodes(group));
    return out;
}
// who made a change a watch is told of: the hub (another program), this program, a change of this program undone
const HUB = 0;
const LOCAL = 1;
const UNDONE = 2;
/** the watch runs in the next round of the binds, even if the node did not signal (a change that left it the same) */
function plan(w) {
    ModelProcessManager_1.ModelProcessManager._n_processes.set(w.process.process_id, w.process);
    ModelProcessManager_1.ModelProcessManager._need_sync_processes();
}
/** changes of links of the node a watch follows: by the hub (st null) or made here on st, before it is changed */
function noteChanges(w, st, changes, who) {
    let any = false;
    for (const c of changes) {
        switch (c.kind) {
            case 1:
                w.notes.push({ rel: c.relation, what: 'a', ids: c.ids || [], statics: c.staticIds, who });
                break;
            case 2: {
                // (removed here from a relation that is not listed: its count moves once the hub said how many, noteRemoved)
                const rel = st !== null ? st.rels.get(c.relation) : undefined;
                if (st !== null && (rel === undefined || rel.children === null))
                    continue;
                w.notes.push({ rel: c.relation, what: 'x', ids: c.ids || [], who });
                break;
            }
            case 3:
                w.notes.push({ rel: c.relation, what: 'r', who });
                break;
            case 4:
                w.notes.push({ rel: c.relation, what: 'm', who });
                break;
            case 14:
                w.notes.push({ rel: null, what: '*', who });
                break;
            case 20:
                w.notes.push({ rel: null, what: 'x', ids: [c.id], names: c.names, who });
                w.pnotes.push({ relation: null, id: c.id, add: false, who });
                break;
            case 5:
            case 6:
                w.pnotes.push({ relation: c.relation, id: c.id, add: c.kind === 5, who });
                break;
            case 13:
                w.pnotes.push({ relation: null, id: null, add: false, who });
                break;
            default:
                continue;
        }
        any = true;
    }
    if (any)
        plan(w);
}
/** the hub removed `done` of the children a change made here named, from a relation that is not listed */
function noteRemoved(w, change, done) {
    if (!done)
        return;
    const ids = change.ids || [];
    if (done === ids.length)
        w.notes.push({ rel: change.relation, what: 'x', ids, who: LOCAL });
    else
        w.notes.push({ rel: change.relation, what: 'x', n: done, who: LOCAL });
    plan(w);
}
/** a change made here is taken back (refused, given up): what it did is undone */
function noteUndone(w, effect) {
    for (const c of effect.changes) {
        switch (c.kind) {
            case 1:
                w.notes.push({ rel: c.relation, what: 'x', ids: c.ids || [], who: UNDONE });
                break;
            case 2:
                w.notes.push({ rel: c.relation, what: 'a', ids: c.ids || [], who: UNDONE });
                break;
            case 3:
                w.notes.push({ rel: c.relation, what: 'm', who: UNDONE });
                break;
            case 4:
                w.notes.push({ rel: c.relation, what: 'r', who: UNDONE });
                break;
            case 14:
                w.notes.push({ rel: null, what: 'M', who: UNDONE });
                break;
            case 20:
                w.notes.push({ rel: null, what: 'a', ids: [c.id], names: c.names, who: UNDONE });
                w.pnotes.push({ relation: null, id: c.id, add: true, who: UNDONE });
                break;
            case 5:
            case 6:
                w.pnotes.push({ relation: c.relation, id: c.id, add: c.kind === 6, who: UNDONE });
                break;
            case 13:
                w.pnotes.push({ relation: null, id: null, add: true, who: UNDONE });
                break;
        }
    }
    plan(w);
}
function snapOf(st) {
    const out = new Map();
    st.rels.forEach((rel, name) => {
        out.set(name, {
            ids: rel.children === null ? null : rel.children.slice(),
            statics: rel.statics === null ? null : rel.statics.slice(),
            count: rel.count,
        });
    });
    return out;
}
/** who made a relation (what: m) or removed it (r, *) in this round: the last note that says so */
function whoOfRelation(notes, name, made) {
    for (let i = notes.length - 1; i >= 0; i--) {
        const n = notes[i];
        if (made ? n.what === 'm' && n.rel === name : (n.what === 'r' && n.rel === name) || n.what === '*')
            return n.who;
        if (made && n.what === 'M')
            return n.who;
        if (made && n.what === 'a' && n.rel === name)
            return n.who;
    }
    return HUB;
}
/** the events of one relation of a node, from what was last told (prev) to what the program sees (cur) */
function relationEvents(w, name, prev, cur, notes, out) {
    if (prev === undefined && cur === undefined)
        return;
    const created = prev === undefined;
    const deleted = cur === undefined;
    const before = prev !== undefined ? prev : { ids: [], statics: [], count: 0 };
    const after = cur !== undefined
        ? { ids: cur.children, statics: cur.statics, count: cur.count }
        : before.ids !== null
            ? { ids: [], statics: [], count: 0 }
            : { ids: null, statics: null, count: 0 };
    const fallback = created ? whoOfRelation(notes, name, true) : deleted ? whoOfRelation(notes, name, false) : HUB;
    const groups = new Map();
    const group = (who) => {
        let found = groups.get(who);
        if (found === undefined)
            groups.set(who, (found = { added: [], addedS: [], removed: [], removedS: [], unknown: false }));
        return found;
    };
    if (before.ids !== null && after.ids !== null) {
        // both listed: what changed is told by the lists, the notes say who made it
        const whoAdd = new Map();
        const whoRem = new Map();
        for (const n of notes) {
            if ((n.what !== 'a' && n.what !== 'x') || n.ids === undefined || (n.rel !== null && n.rel !== name))
                continue;
            const map = n.what === 'a' ? whoAdd : whoRem;
            for (const id of n.ids)
                map.set(norm(id), n.who);
        }
        // (as multisets: a new node shown before the hub gave it its id can be told once more under that id, when another
        // program's change with that id came before the answer that gives it; the two become one later, told removed once)
        const had = new Map();
        for (const id of before.ids) {
            const key = norm(id);
            had.set(key, (had.get(key) || 0) + 1);
        }
        for (let i = 0; i < after.ids.length; i++) {
            const key = norm(after.ids[i]);
            const n = had.get(key);
            if (n !== undefined && n > 0) {
                had.set(key, n - 1);
                continue;
            }
            const to = group(whoAdd.has(key) ? whoAdd.get(key) : fallback);
            to.added.push(key);
            to.addedS.push((after.statics !== null && after.statics[i]) || '');
        }
        for (let i = 0; i < before.ids.length; i++) {
            const key = norm(before.ids[i]);
            const n = had.get(key);
            if (!n)
                continue;
            had.set(key, n - 1);
            const to = group(whoRem.has(key) ? whoRem.get(key) : fallback);
            to.removed.push(key);
            to.removedS.push((before.statics !== null && before.statics[i]) || '');
        }
    }
    else {
        // one side is not listed: the ids are the ones the changes carried, the counts tell what came without them
        const nets = new Map();
        let explained = 0;
        // Listed before, not after: the hub listed it no more, by a change of another program (its ids are told) or by
        // sending the node whole (then which children it has is not known here, even with the same count: told as not
        // known). A change made here in the same round was made on the list or on the count, which the order of the
        // changes on the node of the hub and on the program's own decides: not told either
        const unlisted = before.ids !== null;
        let mine = false;
        let carried = false;
        for (const n of notes) {
            if (n.what !== 'a' && n.what !== 'x')
                continue;
            if (n.rel !== null ? n.rel !== name : n.names === undefined || n.names.indexOf(name) < 0)
                continue;
            const sign = n.what === 'a' ? 1 : -1;
            if (n.who !== HUB)
                mine = true;
            else if (n.ids !== undefined)
                carried = true;
            if (n.ids === undefined) {
                explained += sign * (n.n || 0);
                group(n.who).unknown = true;
                continue;
            }
            let net = nets.get(n.who);
            if (net === undefined)
                nets.set(n.who, (net = new Map()));
            for (let i = 0; i < n.ids.length; i++) {
                const key = norm(n.ids[i]);
                let entry = net.get(key);
                if (entry === undefined)
                    net.set(key, (entry = { d: 0, s: '' }));
                entry.d += sign;
                if (n.statics !== undefined && n.statics[i])
                    entry.s = n.statics[i];
                explained += sign;
            }
        }
        // what the changes carried does not make the count: the hub sent the node whole (none of them can be trusted)
        nets.forEach((net, who) => {
            const to = group(who);
            net.forEach((entry, key) => {
                if (entry.d === 0)
                    return;
                const text = entry.s || staticIdOf(key) || '';
                // (a child added twice here to a relation that is not listed counts twice until the hub refuses it)
                for (let k = 0; k < Math.abs(entry.d); k++) {
                    if (entry.d > 0) {
                        to.added.push(key);
                        to.addedS.push(text);
                    }
                    else {
                        to.removed.push(key);
                        to.removedS.push(text);
                    }
                }
            });
        });
        if (after.count - before.count !== explained || (unlisted && (mine || !carried))) {
            group(HUB).unknown = true;
            groups.forEach((g) => (g.unknown = true));
        }
    }
    if ((created || deleted) && groups.size === 0)
        group(fallback);
    const listed = cur !== undefined ? cur.children !== null : before.ids !== null;
    // (the events whose children are not known come last: a program that reads the relation again then has it all)
    const order = [[LOCAL, false], [UNDONE, false], [HUB, false], [LOCAL, true], [UNDONE, true], [HUB, true]];
    for (const [who, unknown] of order) {
        const g = groups.get(who);
        if (g === undefined || g.unknown !== unknown)
            continue;
        if (!g.unknown && g.added.length === 0 && g.removed.length === 0 && !created && !deleted)
            continue;
        const event = {
            node: w.node,
            relation: name,
            added: g.unknown ? undefined : g.added,
            removed: g.unknown ? undefined : g.removed,
            count: after.count,
            listed,
            local: who !== HUB,
        };
        if (!g.unknown) {
            event.addedStaticIds = g.addedS;
            event.removedStaticIds = g.removedS;
        }
        if (who === UNDONE)
            event.refused = true;
        if (created)
            event.created = true;
        if (deleted)
            event.deleted = true;
        out.push(event);
    }
}
/** the events of the parent links of a node, by relation name */
function parentsEvents(w, prev, cur, notes, out) {
    const byName = (links) => {
        const map = new Map();
        for (const link of links) {
            let list = map.get(link.relation);
            if (list === undefined)
                map.set(link.relation, (list = []));
            list.push(link.id);
        }
        return map;
    };
    const before = byName(prev);
    const after = byName(cur);
    const names = Array.from(after.keys());
    before.forEach((_, name) => {
        if (!after.has(name))
            names.push(name);
    });
    const whoOf = (name, key, add) => {
        for (let i = notes.length - 1; i >= 0; i--) {
            const n = notes[i];
            if (n.add !== add || (n.relation !== null && n.relation !== name))
                continue;
            if (n.id === null || norm(n.id) === key)
                return n.who;
        }
        return HUB;
    };
    for (const name of names) {
        if (!wants(w, true, name))
            continue;
        const had = (before.get(name) || []).map(norm);
        const has = (after.get(name) || []).map(norm);
        const groups = new Map();
        const group = (who) => {
            let found = groups.get(who);
            if (found === undefined)
                groups.set(who, (found = { added: [], removed: [] }));
            return found;
        };
        // (as multisets, as the children)
        const left = new Map();
        for (const key of had)
            left.set(key, (left.get(key) || 0) + 1);
        for (const key of has) {
            const n = left.get(key);
            if (n !== undefined && n > 0)
                left.set(key, n - 1);
            else
                group(whoOf(name, key, true)).added.push(key);
        }
        for (const key of had) {
            const n = left.get(key);
            if (!n)
                continue;
            left.set(key, n - 1);
            group(whoOf(name, key, false)).removed.push(key);
        }
        for (const who of [LOCAL, UNDONE, HUB]) {
            const g = groups.get(who);
            if (g === undefined)
                continue;
            const event = { node: w.node, relation: name, added: g.added, removed: g.removed, local: who !== HUB };
            if (who === UNDONE)
                event.refused = true;
            out.push(event);
        }
    }
}
function wants(w, parents, name) {
    for (const sub of w.subs)
        if (sub.parents === parents && (sub.relation === undefined || sub.relation === name))
            return true;
    return false;
}
/** a round of the binds: the events since the last one, to the callbacks that want them */
function linksRound(w) {
    const g = w.node._gn;
    if (g === undefined || g.kw !== w)
        return;
    const st = g.st;
    const notes = w.notes;
    const pnotes = w.pnotes;
    w.notes = [];
    w.pnotes = [];
    const kids = [];
    const ups = [];
    if (w.snap !== null) {
        const names = Array.from(st.rels.keys());
        w.snap.forEach((_, name) => {
            if (!st.rels.has(name))
                names.push(name);
        });
        for (const name of names)
            if (wants(w, false, name))
                relationEvents(w, name, w.snap.get(name), st.rels.get(name), notes, kids);
        w.snap = snapOf(st);
    }
    if (w.psnap !== null) {
        parentsEvents(w, w.psnap, st.parents, pnotes, ups);
        w.psnap = st.parents.map((link) => ({ relation: link.relation, id: link.id }));
    }
    if (kids.length === 0 && ups.length === 0)
        return;
    let failed;
    const call = (parents, event) => {
        // (a callback stopped by an earlier one of this round is not called)
        for (const sub of w.subs.slice()) {
            if (sub.parents !== parents || (sub.relation !== undefined && sub.relation !== event.relation))
                continue;
            if (w.subs.indexOf(sub) < 0)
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
    };
    for (const event of kids)
        call(false, event);
    for (const event of ups)
        call(true, event);
    // (thrown afterwards, uncaught, as the binds do: the other callbacks ran)
    if (failed !== undefined) {
        for (const error of failed) {
            setTimeout(() => {
                throw error;
            }, 0);
        }
    }
}
/**
 * Follows the children (parents false) or the parents of a node: callback(event) once per relation changed in a round
 * of the binds. Gives the function that stops it.
 */
function watchLinks(node, parents, a, b) {
    const relation = typeof a === 'function' ? undefined : a;
    const callback = (typeof a === 'function' ? a : b);
    if (typeof callback !== 'function')
        throw new TypeError('a callback is expected');
    if (relation !== undefined && (typeof relation !== 'string' || relation.length === 0))
        throw new TypeError('a relation name is expected');
    const g = data(node);
    let w = g.kw;
    if (w === null) {
        const made = { node, subs: [], snap: null, psnap: null, notes: [], pnotes: [], process: undefined };
        made.process = new BindProcess_1.BindProcess(node, false, () => linksRound(made));
        w = g.kw = made;
    }
    // what was told until now is the start
    if (w.notes.length > 0 || w.pnotes.length > 0)
        linksRound(w);
    if (!parents && w.snap === null)
        w.snap = snapOf(g.st);
    if (parents && w.psnap === null)
        w.psnap = g.st.parents.map((link) => ({ relation: link.relation, id: link.id }));
    const sub = { relation: relation, parents, callback };
    w.subs.push(sub);
    const watch = w;
    return () => {
        const at = watch.subs.indexOf(sub);
        if (at < 0)
            return;
        watch.subs.splice(at, 1);
        if (!watch.subs.some((other) => other.parents === parents)) {
            if (parents)
                watch.psnap = null;
            else
                watch.snap = null;
        }
        if (watch.subs.length === 0) {
            node.unbind(watch.process);
            ModelProcessManager_1.ModelProcessManager._n_processes.delete(watch.process.process_id);
            if (node._gn !== undefined && node._gn.kw === watch)
                node._gn.kw = null;
        }
    };
}
/** what the core calls (FileSystem._graph) */
const hooks = {
    node(fs, id, version, info, element, contexts, parents, relations, pushed) {
        const model = FileSystem_1.FileSystem._models.get(id);
        if (model === undefined)
            return false;
        const node = adopt(model);
        if (node === undefined)
            return false;
        const g = data(node);
        const st = emptyState();
        st.info = info;
        st.element = element;
        st.contexts = contexts;
        st.parents = parents.map((link) => ({ relation: link.relation, id: link.id }));
        for (const relation of relations) {
            const listed = relation.children !== undefined;
            st.rels.set(relation.name, {
                name: relation.name,
                count: relation.count,
                contexts: relation.contexts,
                children: listed ? relation.children : null,
                statics: listed ? relation.staticIds || relation.children.map(() => '') : null,
                index: null,
            });
        }
        const epoch = fs._node_epoch();
        // an older copy, written before changes the node has had since (on its way while they came): not taken
        const had = g.e === epoch ? (g.v !== undefined ? g.v : g.top) : undefined;
        if (had !== undefined && version < had) {
            if (g.owed > 0 && --g.owed === 0)
                g.zOut = false;
            return false;
        }
        let provisional = false;
        if (g.e !== epoch) {
            g.owed = 0;
            g.skip = 0;
            g.prov = false;
            g.doubt = false;
        }
        else if (version > 0) {
            // (its versions tell the nodes of the hub apart)
            g.owed = 0;
            g.skip = 0;
            g.doubt = false;
        }
        else if (pushed === false) {
            // written after the commands of the request: the ones that are still to come by the long poll are older
            if (g.owed > 0) {
                if (Date.now() - g.skipAt >= nodeWait)
                    g.skip = 0;
                g.skip += g.owed;
                g.skipAt = Date.now();
                g.owed = 0;
            }
        }
        else if (g.skip > 0 && Date.now() - g.skipAt < nodeWait) {
            g.skip--;
            // (asked again if it was the one waited for)
            g.zOut = false;
            if (fs._hub)
                fs._hub.listWhole(id);
            if (g.v === undefined) {
                watch.set(node, Date.now());
                watchNode(node);
            }
            return false;
        }
        else if (g.owed > 0)
            provisional = --g.owed > 0;
        for (const link of st.parents)
            linkKid(link.id, node);
        for (const link of g.st.parents) {
            let named = false;
            for (const now of st.parents)
                named = named || same(now.id, link.id);
            if (named)
                continue;
            if (g.ups === null)
                g.ups = new Set();
            if (g.ups.size < 64)
                g.ups.add(norm(link.id));
            g.upsAt = Date.now();
        }
        if (provisional) {
            // not the last the hub was to send: shown, with what was answered since, and not confirmed
            if (g.flats !== null && g.flatsE === epoch)
                for (const effect of g.flats)
                    replay(st, effect);
            if (g.pend.length === 0) {
                g.st = st;
                g.base = null;
            }
            else
                g.base = st;
            g.v = undefined;
            g.prov = true;
            g.dirty = true;
            if (fs._hub)
                fs._hub.listWhole(id);
            watch.set(node, Date.now());
            watchNode(node);
            refresh(node);
            return false;
        }
        g.prov = false;
        if (pushed !== false || version > 0)
            g.skip = 0;
        g.v = version;
        g.e = epoch;
        g.top = undefined;
        watch.delete(node);
        if (fs._hub)
            fs._hub.listWhole(id);
        // what the hub answered in step before this version is in it (and what it answered in another session)
        if (g.acked > 0) {
            const included = [];
            g.pend.forEach((effect) => {
                if (effect.at !== undefined && (effect.at <= version || effect.e !== g.e))
                    included.push(effect);
            });
            for (const effect of included)
                forget(g, effect);
        }
        if (g.pend.length === 0) {
            g.st = st;
            g.base = null;
        }
        else
            g.base = st;
        g.dirty = true;
        g.zOut = false;
        g.told = false;
        let ask = false;
        if (pushed !== false)
            g.wSeq = writtenSeq;
        if (g.flats !== null) {
            if (version > 0 || g.flatsE !== epoch || pushed === false) {
                // (a node that has a version was written after them: they were made before anyone else followed it; so
                // was one that comes in the answer to a request)
                g.flats = null;
            }
            else {
                const with_ = replayFlats(g, st);
                if (g.base === null)
                    g.st = with_.st;
                else
                    g.base = with_.st;
                // it cannot be told which of them the node has (or it may have changes that are not answered yet, which
                // hide them): asked, and the node that comes has them all
                if (with_.ask || (with_.changed && g.pend.find((effect) => effect.op.state === 1) !== undefined)) {
                    ask = true;
                    g.flats = null;
                }
            }
        }
        advance(node, fs);
        if (ask) {
            stale(node, fs);
            return false;
        }
        refresh(node);
        if (exports.nodeInternals.onNode !== undefined)
            exports.nodeInternals.onNode(node);
        return true;
    },
    nodeOp(fs, id, version, changes) {
        const model = FileSystem_1.FileSystem._models.get(id);
        if (model === undefined) {
            if (flying.length > 0 && early.size < 1024) {
                const list = early.get(id);
                if (list === undefined)
                    early.set(id, [{ epoch: fs._node_epoch(), version, changes }]);
                else if (list.length < 64)
                    list.push({ epoch: fs._node_epoch(), version, changes });
            }
            return;
        }
        const node = adopt(model);
        if (node === undefined)
            return;
        const g = data(node);
        const epoch = fs._node_epoch();
        if (epoch === undefined)
            return;
        for (const change of changes)
            if (change.kind === 5)
                linkKid(change.id, node);
        if (g.v === undefined || g.e !== epoch) {
            // not confirmed in this session: asked (once), the change kept for the whole node, which can be an older one
            hold(g, epoch, version, changes);
            return stale(node, fs);
        }
        if (version <= g.v)
            return;
        if (g.v === 0 && (g.doubt || (g.flatAt > 0 && Date.now() - g.flatAt < flatKeep()))) {
            // (the node here is not sure to be the one the hub made this change on: it comes at its version)
            hold(g, epoch, version, changes);
            stale(node, fs);
            g.top = 1;
            return;
        }
        if (version === g.v + 1) {
            if (!applyHubChanges(g, changes))
                return stale(node, fs);
            g.v = version;
            advance(node, fs);
            return refresh(node);
        }
        // changes made before it are missing: its own, answered by a request on its way, or lost
        hold(g, epoch, version, changes);
        if (g.pend.find((effect) => effect.op.state === 1 || effect.at !== undefined) === undefined)
            return stale(node, fs);
        advance(node, fs);
        refresh(node);
    },
    nodeChildren(fs, cb, status, node, total, offset, ids, staticIds) {
        const entry = asks.get(cb);
        if (entry !== undefined)
            entry.done(status, total, offset, ids, staticIds);
    },
    nodeIds(fs, cb, status, ids) {
        const entry = asks.get(cb);
        if (entry !== undefined)
            entry.done(status, ids);
    },
    acks(fs, answers, wholes) {
        fromHub(() => {
            wholeNow = wholes !== undefined && wholes.length > 0 ? new Set(wholes) : undefined;
            let late;
            if (early.size > 0) {
                // the new nodes of the request have their ids now
                const epoch = fs._node_epoch();
                early.forEach((list, id) => {
                    const node = nodeOf(id);
                    if (node === undefined)
                        return;
                    for (const entry of list)
                        if (entry.epoch === epoch)
                            hold(data(node), epoch, entry.version, entry.changes);
                    if (late === undefined)
                        late = [];
                    late.push(node);
                });
                early.clear();
            }
            for (const [id, status, done, nodes] of answers) {
                // in the order written; by its node otherwise
                let made = flying.first();
                if (made !== undefined && idNow(made.home) === id)
                    flying.shift();
                else {
                    made = flying.find((other) => idNow(other.home) === id);
                    if (made !== undefined)
                        flying.remove(made);
                }
                if (made === undefined)
                    continue;
                settle(fs, made, status, done, nodes);
            }
            if (late !== undefined) {
                for (const node of late) {
                    if (node._gn.wait === null)
                        continue;
                    advance(node, fs);
                    refresh(node);
                    if (node._gn.wait !== null)
                        watchNode(node);
                }
            }
            wholeNow = undefined;
        });
    },
    askedAgain(fs, id) {
        const model = FileSystem_1.FileSystem._models.get(id);
        if (model instanceof HubNode && model._gn !== undefined && model._gn.e === fs._node_epoch())
            model._gn.owed++;
    },
    answered(fs, ops) {
        fromHub(() => {
            for (const made of ops) {
                if (made.state !== 1)
                    continue;
                // no answer for it in the answer of its request: what the hub did is not known, its nodes are asked
                flying.remove(made);
                made.state = 2;
                for (const effect of made.effects) {
                    applyToBase(effect.node._gn, effect);
                    forget(effect.node._gn, effect);
                    stale(effect.node, fs);
                }
                if (made.reject !== null)
                    made.reject(new GraphError('unanswered', 'the hub did not answer a change of a node'));
            }
        });
    },
    dropped(ops) {
        fromHub(() => {
            const again = new Map();
            for (const made of ops) {
                if (made.state !== 1)
                    continue;
                flying.remove(made);
                // (the hub made none of them: what is written again is not late for them)
                if (made.seq <= writtenSeq)
                    writtenSeq = made.seq - 1;
                made.late = false;
                const home = made.home;
                if (home instanceof HubNode && home._server_id == null) {
                    // its node is created again with the next request that names it: the changes made on it go with it
                    made.state = 0;
                    if (made.cmd.kind === 'i' && made.resolve === null) {
                        // (info is written with the creation)
                        fail(made, undefined);
                        continue;
                    }
                    const list = again.get(home);
                    if (list === undefined)
                        again.set(home, [made]);
                    else
                        list.push(made);
                    continue;
                }
                // the hub ran none of it, or a part: the nodes are asked
                const nodes = made.effects.map((effect) => effect.node);
                fail(made, new GraphError('dropped', 'the hub refused the request that carried a change of a node'));
                for (const node of nodes)
                    stale(node, undefined);
                const homeNode = nodeOf(home);
                if (homeNode !== undefined && nodes.indexOf(homeNode) < 0)
                    stale(homeNode, undefined);
            }
            again.forEach((list, node) => {
                const g = data(node);
                if (g.log === null)
                    g.log = new Fifo();
                g.log.unshift(list);
                g.reg = 0;
                g.due = false;
            });
        });
    },
    moved(fs, made, lost, again, refused) {
        fromHub(() => {
            const waiting = parked.items.slice(parked.head);
            while (parked.length > 0)
                parked.shift();
            if (waiting.length > 0)
                queue.unshift(waiting);
            for (const op of made)
                madeBefore(op);
            if (refused !== undefined)
                for (const op of lost)
                    op.park = refused;
            madeAgain(lost, again);
            // (those a proxy refused, now or before)
            const aside = queue.items.slice(queue.head).filter((op) => op.park !== undefined);
            if (aside.length === 0)
                return;
            for (const op of aside)
                queue.remove(op);
            parked.unshift(aside.sort((a, b) => a.seq - b.seq));
            park();
        });
    },
    asked(ops) {
        return ops.filter(({ home, cmd, resolve }) => !(cmd.kind === 'i' && resolve === null && home instanceof HubNode && home._server_id == null));
    },
    created(models) {
        const out = [];
        for (const node of models) {
            if (!(node instanceof HubNode) || node._node_is_models())
                continue;
            const staticId = staticIdOf(node);
            const element = data(node).st.element;
            if (staticId)
                out.push({ node, staticId, info: node.info, element: element && typeof element !== 'number' ? element : undefined });
        }
        return out;
    },
    links(ops) {
        const out = [];
        for (const { home, cmd } of ops) {
            if (cmd.kind !== 'a')
                continue;
            const id = idNow(home);
            for (const child of cmd.refs)
                if (typeof child !== 'number')
                    out.push({ child, home: isReal(id) ? id : home, name: cmd.relation });
        }
        return out;
    },
    homes(ops) {
        return Array.from(new Set(ops.map(({ home }) => idNow(home)).filter(isReal)));
    },
    relations(ops, ids) {
        return ops.filter(({ cmd }) => cmd.kind === 'a').map(({ home, cmd }) => ({ home: (typeof home !== 'number' && ids.get(home)) || idNow(home), name: cmd.relation }));
    },
    shown(ops, nodes, ids) {
        const out = [];
        const left = new Set();
        const id = (ref) => (typeof ref !== 'number' && ids.get(ref)) || idNow(ref);
        for (const made of ops) {
            if (made.state !== 1)
                continue;
            const { cmd } = made;
            const links = [id(made.home)].concat(cmd.kind === 'a' || cmd.kind === 'x' ? cmd.refs.map(id) : []);
            if (!links.some((one) => left.has(one)) && shows(nodes, cmd, id(made.home), id))
                out.push(made);
            else
                for (const one of links)
                    left.add(one);
        }
        return out;
    },
    parked: parkedSentinel,
    parkedAt,
    parkedWait(at) {
        parked.forEach((op) => (op.park = { ...op.park, at: at > 0 ? Math.max(op.park.at, at) : 0 }));
    },
    parkedMore() {
        parked.forEach((op) => op.park.alone || (op.park = { ...op.park, most: op.park.most * 2 }));
    },
};
/** the nodes of the hub are as this command leaves them */
function shows(nodes, cmd, home, id) {
    const node = nodes.get(home);
    const rel = node === null || node === void 0 ? void 0 : node.relations.find(({ name }) => name === cmd.relation);
    // (and a relation in a context: not known)
    if ((node === null || node === void 0 ? void 0 : node.partial) && ['i', 'e'].indexOf(cmd.kind) < 0 && !(cmd.kind === 'a' && rel !== undefined && !cmd.ref))
        return false;
    const refs = (cmd.refs || []).map(id);
    const linked = (child) => {
        var _a, _b, _c;
        return (_c = (((_a = nodes.get(child)) === null || _a === void 0 ? void 0 : _a.partial) ? undefined : (_b = nodes.get(child)) === null || _b === void 0 ? void 0 : _b.parents.some((link) => link.id === home && link.relation === cmd.relation))) !== null && _c !== void 0 ? _c : (node === undefined || (rel !== undefined && rel.children === undefined) ? undefined : rel !== undefined && rel.children.indexOf(child) >= 0);
    };
    if (cmd.kind === 'a' && refs.length > 0)
        return refs.every((child) => linked(child) === true);
    if (cmd.kind === 'x')
        return refs.every((child) => linked(child) === false);
    if (node === undefined)
        return false;
    const all = (list, there) => refs.every((one) => list.indexOf(one) >= 0 === there);
    switch (cmd.kind) {
        case 'i':
            return node.info === id(cmd.ref);
        case 'e':
            return node.element === id(cmd.ref || 0) && (node.element > 0 || !node.partial);
        case 'a':
        case 'm':
            return rel !== undefined && (!cmd.ref || rel.contexts.indexOf(id(cmd.ref)) >= 0);
        case 'r':
            return rel === undefined;
        case 'c':
        case 'd':
            return all(node.contexts, cmd.kind === 'c');
        case 'C':
            return rel !== undefined && all(rel.contexts, true);
        case 'D':
            return rel === undefined || all(rel.contexts, false);
        default:
            return node.parents.length === 0 && node.relations.length === 0;
    }
}
/** the hub of before made a change and never answered it: it is in the nodes the hub that took over sends */
function madeBefore(made) {
    if (made.state !== 1)
        return;
    flying.remove(made);
    made.state = 2;
    made.ok = true;
    made.done = made.cmd.refs !== undefined ? made.cmd.refs.length : 0;
    for (const effect of made.effects) {
        const g = effect.node._gn;
        applyToBase(g, effect);
        forget(g, effect);
        g.dirty = true;
        refresh(effect.node);
    }
    if (made.resolve !== null)
        made.resolve({ status: 3, done: made.done });
}
/**
 * The hub that took over does not have these changes (answered by the one before it or not), nor the models of
 * again (their old server id, 0 when none was given): they are made again, in the order they were made and before
 * the ones that wait. The nodes the hub has come whole soon: the changes wait on them. The new nodes start again
 * from nothing
 */
function madeAgain(lost, again) {
    const fresh = new Set();
    const byId = new Map();
    again.forEach((id, model) => {
        if (id !== 0)
            byId.set(id, model);
        if (!(model instanceof HubNode) || model._node_is_models() || model._gn === undefined)
            return;
        fresh.add(model);
        const g = model._gn;
        Object.assign(g, {
            st: emptyState(), base: null, v: undefined, e: undefined, top: undefined, pend: new Fifo(), acked: 0, log: null, wait: null,
            flats: null, zOut: false, told: false, owed: 0, prov: false, skip: 0, doubt: false, cnt: undefined, ups: null, dirty: false, reg: 0, due: false,
        });
        watch.delete(model);
    });
    const now = (ref) => (typeof ref === 'number' ? byId.get(ref) || ref : ref);
    const ops = lost.filter((op) => op.state === 1 || op.ok === true).sort((a, b) => a.seq - b.seq);
    const waiting = new Map();
    const queued = [];
    for (const made of ops) {
        const answered = made.state === 2;
        if (!answered)
            flying.remove(made);
        if (made.seq <= writtenSeq)
            writtenSeq = made.seq - 1;
        made.state = 0;
        made.ok = made.done = made.epoch = undefined;
        made.late = false;
        made.home = now(made.home);
        if (made.cmd.ref !== undefined)
            made.cmd.ref = now(made.cmd.ref);
        if (made.cmd.refs !== undefined)
            made.cmd.refs = made.cmd.refs.map((ref) => now(ref));
        if (answered) {
            made.resolve = null;
            made.reject = (error) => console.warn(`[hub] a change of a node the hub lost could not be made again on the one that took over: ${error.message}`);
        }
        const home = nodeOf(made.home);
        // (the info of a new node is written with its creation)
        if (made.cmd.kind === 'i' && made.resolve === null && home !== undefined && fresh.has(home)) {
            made.state = 2;
            continue;
        }
        const kept = answered ? [] : made.effects.filter((effect) => !fresh.has(effect.node));
        made.effects = [];
        effectsOf(made);
        const effects = made.effects;
        made.effects = kept;
        for (const effect of effects) {
            if (fresh.has(effect.node)) {
                made.effects.push(effect);
                applyHere(effect);
            }
            else if (answered) {
                // what the program sees has it already: it waits for the node of the hub, before the changes made since
                made.effects.push(effect);
                const list = waiting.get(effect.node);
                if (list === undefined)
                    waiting.set(effect.node, [effect]);
                else
                    list.push(effect);
            }
        }
        queued.push(made);
    }
    waiting.forEach((effects, node) => {
        const g = data(node);
        if (g.base === null)
            g.base = cloneState(g.st);
        g.pend.unshift(effects);
    });
    // the changes not sent yet, on nodes that start again
    if (fresh.size > 0) {
        queue.forEach((op) => {
            for (const effect of op.effects)
                if (fresh.has(effect.node))
                    applyHere(effect);
        });
    }
    const sent = [];
    for (const made of queued) {
        const home = made.home;
        if (home instanceof HubNode && home._server_id == null) {
            const g = data(home);
            if (g.log === null)
                g.log = new Fifo();
            g.log.push(made);
        }
        else
            sent.push(made);
    }
    if (sent.length > 0)
        queue.unshift(sent);
    // (the ones not sent yet too: a node they name may be one of those that start again)
    const all = [];
    queue.forEach((op) => void all.push(op));
    for (const op of all)
        attach(op);
    if (queue.length > 0)
        kick();
}
/**
 * What a program and a graph library do with the nodes of the hub beyond a node they hold.
 */
exports.graph = {
    /** the hub holds its nodes as models of the hub (it names graph-native): a library creates its nodes as HubNode */
    native(fs) {
        const inst = fs || theFs();
        return !!inst && inst._hub_has('graph-native');
    },
    /** the hub knows the nodes as models (graph-node) and this session gets their operations (binary answers) */
    supported(fs) {
        const inst = fs || theFs();
        return !!inst && inst._hub_graph_nodes();
    },
    op,
    children,
    byStaticId,
    /** the HubNode of a server id when the program holds it (a HubNode is given back as it is) */
    node(ref) {
        return nodeOf(ref);
    },
    /** @private (tests) */
    _internals: {
        hooks,
        queue,
        parked,
        flying,
        watch,
        sentinel,
        setFs(fs) {
            forcedFs = fs;
        },
        setNodeWait(ms) {
            nodeWait = ms;
        },
        /** no node is waited for any more (tests) */
        resetWatch() {
            watch.clear();
            early.clear();
            kidsById.clear();
            if (watchTimer !== undefined)
                clearTimeout(watchTimer);
            watchTimer = undefined;
            while (flatLog.length > 0)
                flatLog.shift();
            if (flatTimer !== undefined)
                clearTimeout(flatTimer);
            flatTimer = undefined;
        },
    },
};
ModelProcessManager_1.ModelProcessManager.spinal.GraphNode = GraphNode;
ModelProcessManager_1.ModelProcessManager.register_models(GraphNode, 'GraphNode');
FileSystem_1.FileSystem._graph = hooks;
/**
 * @private For the graph library of this package (src/model-graph): the links of a node the program holds, as kept
 * here (read only: they change through op), and what this file already has to load nodes.
 */
exports.nodeInternals = {
    /** the links the program sees of a node of the hub */
    links(node) {
        return data(node).st;
    },
    norm,
    same,
    idNow,
    isReal,
    nodeOf,
    adopt,
    loadNodes,
    loadModel,
    theFs,
    ready,
    staticIdOf,
    relHas,
    indexOfRef,
    op,
    children,
    byStaticId,
    childrenHeld,
    childrenHeldAtMost,
    childrenHeldKept,
    /** onChildren / onParents of a node (the graph library calls them for its SpinalNode) */
    watchLinks,
    /** called with each node the hub sends whole, once it is taken (the graph library loads its contexts) */
    /** no change of links is waiting to leave nor waiting for its answer (those of a node the hub does not have yet,
     * and that nothing sent names, wait with the node: they are not counted) */
    idle() {
        return queue.length === 0 && parked.length === 0 && flying.length === 0;
    },
    onNode: undefined,
};
//# sourceMappingURL=GraphNode.js.map