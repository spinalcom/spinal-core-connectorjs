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
exports.graph = exports.GraphNode = exports.GraphError = void 0;
const FileSystem_1 = require("../FileSystem/FileSystem");
const HubCommands_1 = require("../FileSystem/HubCommands");
const ModelProcessManager_1 = require("../ModelProcessManager");
const Model_1 = require("../Models/Model");
/**
 * The error of a change the hub refused, or that could not be made. status: 1 a child is already in the relation,
 * 2 unknown or wrong model, 3 the request ran already (the first run made the change), 4 malformed or over a limit.
 * Without a status, code says why: 'unsupported' (the hub does not know the nodes, or the answers are not binary),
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
// children up to which a relation changed here stays listed (the --graph-list-max of the hub, 256)
let listMax = 256;
// the changes made on nodes the hub knows, in the order made, to write in the next request
const queue = new Fifo();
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
function applyChange(st, c, hub, done) {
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
            rel.count = rel.children.length;
            // as on the hub: a relation over the limit is not listed
            if (rel.count > listMax)
                rel.children = rel.statics = rel.index = null;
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
                if (rel.children === null)
                    unknown = true;
                else if (relRemove(rel, [c.id]) > 0) {
                    rel.count = rel.children.length;
                    changed = 1;
                }
            });
            // a relation that is not listed: whether the node was in it is with the hub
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
            : status === 3
                ? 'the request ran already'
                : 'malformed or over a limit';
    return new GraphError('refused', `the hub refused a change of a node: ${why} (status ${status})`, status);
}
const underlying = () => 'GraphNode';
/**
 * The node of a graph, one model of the hub: `info` is its only attribute, its element, contexts, parents and
 * relations are kept by the hub and changed by the methods below. A class of a library extends it (SpinalNode...):
 * it is created on the hub with its own type name, as a GraphNode.
 * @export
 * @class GraphNode
 * @extends {Model}
 */
class GraphNode extends Model_1.Model {
    /**
     * @param {*} [info] the model `info` of the node (an object becomes a Model)
     */
    constructor(info) {
        super();
        if (info != null)
            this.add_attr('info', info);
    }
    /** @private the type the hub creates a subclass as; a plain GraphNode has none to tell */
    get _underlying_fs_type() {
        return ModelProcessManager_1.ModelProcessManager.get_object_class(this) === 'GraphNode' ? undefined : underlying;
    }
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
    /**
     * @private its creation on the hub and what was made on it before, or info when the program gave it another model
     */
    _get_fs_data(out) {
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
exports.GraphNode = GraphNode;
GraphNode._constructorName = 'GraphNode';
function data(node) {
    let g = node._gn;
    if (g === undefined) {
        g = { st: emptyState(), base: null, v: undefined, e: undefined, top: undefined, pend: new Fifo(), acked: 0, log: null, wait: null, waitE: undefined, dirty: false, reg: 0 };
        // (not an attribute, not listed with them)
        Object.defineProperty(node, '_gn', { value: g, writable: true, enumerable: false, configurable: true });
    }
    return g;
}
/** the GraphNode of a reference, when the program holds it */
function nodeOf(ref) {
    if (ref instanceof GraphNode)
        return ref;
    if (typeof ref !== 'number' || ref === 0)
        return undefined;
    const model = FileSystem_1.FileSystem._models.get(ref);
    return model instanceof GraphNode ? model : undefined;
}
/**
 * A model the hub sends as a node: of a GraphNode class already, or made one. A type the program registered no class
 * for got a plain class when it was created (FileSystem._create_model_by_name): it becomes a class of nodes, and its
 * models with it. A class of the program that is not a GraphNode stays what it is: its nodes are read without links.
 */
function adopt(model) {
    if (model instanceof GraphNode)
        return model;
    if (model._hub_stand_in === true)
        return undefined;
    const name = ModelProcessManager_1.ModelProcessManager.get_object_class(model);
    const registered = ModelProcessManager_1.ModelProcessManager._def[name];
    let ctor;
    if (registered !== undefined) {
        if (!(registered.prototype instanceof GraphNode)) {
            if (!warned.has(name)) {
                warned.add(name);
                console.warn(`[hub] the class registered for the type "${name}" is not a GraphNode: the hub keeps its nodes as models of the hub, their links are not read (the program needs a library made for it)`);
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
    for (const change of effect.changes) {
        const c = { kind: change.kind, relation: change.relation, staticIds: change.staticIds };
        if (change.ids !== undefined)
            c.ids = change.ids.map(norm);
        if (change.id !== undefined)
            c.id = norm(change.id);
        const made = applyChange(base, c, false, effect.op.done);
        if (made >= 2)
            g.dirty = true;
        if (made === 3)
            ask = true;
    }
    return ask;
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
    for (const change of changes)
        if (applyChange(base, change, true) < 0)
            return false;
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
    watch.delete(node);
    const id = node._server_id;
    const inst = fs || theFs();
    if (isReal(id) && inst && inst._hub && inst._hub_graph_nodes())
        inst._hub.listStale(id);
}
/** the hub said it sends the node whole: asked if it does not come */
function awaitWhole(node) {
    unconfirm(node);
    watch.delete(node);
    watchNode(node);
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
            // (a new session loads its nodes again)
            if (!waiting && (g.e !== epoch || g.v !== undefined))
                watch.delete(node);
            else if (now - since >= nodeWait)
                fromHub(() => stale(node, fs));
        });
        if (watch.size > 0) {
            const again = Array.from(watch.keys());
            for (const node of again)
                watchNode(node);
        }
    }, Math.min(1000, nodeWait));
    (_b = (_a = watchTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
}
function newOp(home, cmd) {
    return { home, cmd, effects: [], resolve: null, reject: null, state: 0, verify: false };
}
/** the change is given up: its effects are taken back, its promise rejects */
function fail(made, error) {
    if (made.state === 2)
        return;
    made.state = 2;
    for (const effect of made.effects) {
        const g = effect.node._gn;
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
    if (out.nodeOps === undefined)
        out.nodeOps = [];
    out.nodeOps.push(made);
    flying.push(made);
    return true;
}
/** stands in the changed models of the connector for the changes of nodes waiting: written with the next request */
class NodeQueue extends Model_1.Model {
    _get_fs_data(out) {
        if (out.graph === undefined) {
            for (let made = queue.shift(); made !== undefined; made = queue.shift())
                fail(made, unsupported());
            return;
        }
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
/** what a change does to each node the program holds, as the hub does it */
function effectsOf(made) {
    const cmd = made.cmd;
    const home = made.home;
    const homeNode = nodeOf(home);
    const byNode = new Map();
    const on = (node, change) => {
        if (node === undefined)
            return;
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
            if (rel !== undefined && rel.children !== null) {
                for (const child of rel.children)
                    on(nodeOf(child), { kind: 6, relation: cmd.relation, id: home });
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
        case 'D':
            // (a relation the node does not have here: what the hub does with it is read from the hub)
            if (st !== undefined && !st.rels.has(cmd.relation))
                made.verify = true;
            for (const context of cmd.refs)
                on(homeNode, { kind: cmd.kind === 'C' ? 9 : 10, relation: cmd.relation, id: context });
            break;
        case 'g': {
            if (st === undefined)
                break;
            // its parents and its children lose every link to it (the ones not known here are told by the answer)
            const out = (ref) => {
                const node = nodeOf(ref);
                if (node !== undefined && node !== homeNode && !byNode.has(node))
                    on(node, { kind: 20, id: home });
            };
            for (const link of st.parents)
                out(link.id);
            st.rels.forEach((rel) => {
                if (rel.children !== null)
                    for (const child of rel.children)
                        out(child);
            });
            on(homeNode, { kind: 13 });
            on(homeNode, { kind: 14 });
            break;
        }
    }
    byNode.forEach((changes, node) => made.effects.push({ op: made, node, changes }));
}
/**
 * A change of the links of a node, by a command K. node: a GraphNode, or a server id: nothing needs to be loaded.
 * The nodes the program holds are changed at once (the node, its children, its parents), their binds run, and the
 * command leaves with the next request. The promise gives the answer of the hub ({status: 0, done}); it rejects with
 * a GraphError carrying the status when the hub refuses the change (1, 2, 3 or 4): the nodes are then the ones the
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
            // refused whole by the hub: a child given twice, or already in the relation
            const homeNode = nodeOf(home);
            const rel = homeNode !== undefined ? data(homeNode).st.rels.get(cmd.relation) : undefined;
            const given = cmd.refs.length > 1 ? new Set() : undefined;
            for (const child of cmd.refs) {
                const key = norm(child);
                if ((given !== undefined && given.has(key)) || (rel !== undefined && rel.children !== null && relHas(rel, child))) {
                    const error = refused(1);
                    error.local = true;
                    throw error;
                }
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
    const homeData = home instanceof GraphNode ? data(home) : undefined;
    if (typeof home !== 'number' && (home._server_id == null || (homeData !== undefined && homeData.log !== null))) {
        // a node the hub does not know yet: written when it is created there, after its creation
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
    if (confirmed && step - 1 <= g.v) {
        // (the node came whole meanwhile, with this change in it)
        forget(g, effect);
        g.dirty = true;
    }
    else {
        effect.at = step - 1;
        effect.e = epoch;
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
    if (status === 1 || status === 2 || status === 4) {
        // refused, nothing changed on the hub: the effects are taken back, the hub sends the node
        for (const effect of made.effects) {
            const g = effect.node._gn;
            forget(g, effect);
            g.dirty = true;
            refresh(effect.node);
        }
        const homeNode = nodeOf(made.home);
        if (homeNode !== undefined && !isWholeNow(homeNode, epoch))
            awaitWhole(homeNode);
        const error = refused(status);
        if (resent)
            error.resent = true;
        if (made.reject !== null)
            made.reject(error);
        return;
    }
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
        const confirmed = g.v !== undefined && epoch !== undefined && g.e === epoch;
        if (status === 0 && step !== undefined && step > 0 && epoch !== undefined) {
            inStep(fs, effect, step, epoch);
            continue;
        }
        if (status === 0 && step === undefined && confirmed) {
            // the hub did not change this node: nothing to do there, or the session does not follow it
            const before = g.dirty;
            g.dirty = false;
            const base = g.base !== null ? cloneState(g.base) : undefined;
            applyToBase(g, effect);
            forget(g, effect);
            const changed = base !== undefined && !sameState(base, g.base !== null ? g.base : g.st);
            g.dirty = g.dirty || before;
            if (changed)
                stale(node, fs);
            else
                refresh(node);
            continue;
        }
        // not in step, a node that is not confirmed, or a request that ran already: the change is kept as made, the
        // hub sends the node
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
    if (status !== 0) {
        const error = refused(status);
        if (resent)
            error.resent = true;
        if (made.reject !== null)
            made.reject(error);
        return;
    }
    if (made.verify) {
        const homeNode = nodeOf(made.home);
        if (homeNode !== undefined)
            stale(homeNode, fs);
    }
    if (made.resolve !== null)
        made.resolve({ status: 0, done });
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
/** what the core calls (FileSystem._graph) */
const hooks = {
    node(fs, id, version, info, element, contexts, parents, relations) {
        const model = FileSystem_1.FileSystem._models.get(id);
        if (model === undefined)
            return;
        const node = adopt(model);
        if (node === undefined)
            return;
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
        if (had !== undefined && version < had)
            return;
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
        advance(node, fs);
        refresh(node);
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
        if (g.v === undefined || g.e !== epoch) {
            // not confirmed in this session: asked (once), the change kept for the whole node, which can be an older one
            hold(g, epoch, version, changes);
            return stale(node, fs);
        }
        if (version <= g.v)
            return;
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
                const home = made.home;
                if (home instanceof GraphNode && home._server_id == null) {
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
            });
        });
    },
};
/**
 * What a program and a graph library do with the nodes of the hub beyond a node they hold.
 */
exports.graph = {
    /** the hub holds its nodes as models of the hub (it names graph-native): a library creates its nodes as GraphNode */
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
    /** the GraphNode of a server id when the program holds it (a GraphNode is given back as it is) */
    node(ref) {
        return nodeOf(ref);
    },
    /**
     * children up to which a relation changed here stays listed, as --graph-list-max of the hub (256): past it only its
     * count is kept. To set as the hub when the hub was started with another limit
     */
    get listMax() {
        return listMax;
    },
    set listMax(max) {
        listMax = Math.max(0, Math.floor(max) || 0);
    },
    /** @private (tests) */
    _internals: {
        hooks,
        queue,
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
            if (watchTimer !== undefined)
                clearTimeout(watchTimer);
            watchTimer = undefined;
        },
    },
};
ModelProcessManager_1.ModelProcessManager.spinal.GraphNode = GraphNode;
ModelProcessManager_1.ModelProcessManager.register_models(GraphNode, 'GraphNode');
FileSystem_1.FileSystem._graph = hooks;
//# sourceMappingURL=GraphNode.js.map