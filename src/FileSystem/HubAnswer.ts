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

/**
 * The answers of the hub in the formats of SpinalHub 4.4.0 (docs/feature-answer-protocol.md of SpinalHub): binary by
 * default, JSON for debugging. They say what the JavaScript of the older hubs says, without eval: the operations are
 * applied to the models through an AnswerTarget, in the order of the JavaScript.
 */

/** what the connector asks the hub to answer with */
export type AnswerFormat = 'binary' | 'json' | 'javascript';

/** an answer read: the JavaScript of a hub that answers with it, or the operations of 4.4.0 */
export type HubAnswer =
  | string
  | { format: 'binary'; data: Uint8Array }
  | { format: 'json'; data: any }
  | null;

/** what the operations of an answer act on (FileSystem) */
export interface AnswerTarget {
  /** a model the session gets for the first time: _w(id, "Type") */
  create(id: number, type: string): void;
  /** the model of an id, undefined if not in memory: FSo[id] */
  model(id: number): any;
  /** a load or creation answered: _c.push([cb, id, error]) */
  callback(cb: number, id: number, error: boolean): void;
  /** the real id of a model created with a temporary one */
  tmpId(tmp: number, id: number): void;
  /** the session opened for the instance inst */
  session(inst: number, session: string): void;
  /** end of a long poll */
  poll(inst: number): void;
  /**
   * the place of a change of the client (answer to a POST) or of the value of model id that follows (push), in the
   * order of the changes of the hub (SpinalHub 4.4.0, "Order of the changes")
   */
  seq?(id: number, order: number): void;
  /** the model the values of id set: by default model(id); something standing for it to keep them aside or drop them */
  values?(id: number): any;
  /**
   * the session the versions of the lists are given in (SpinalHub 4.6.15 alpha, docs/feature-list-delta.md): a list
   * keeps it beside its version, which says nothing in another session. Undefined: no session, no version is kept
   */
  listEpoch?(): unknown;
  /** a change of the list id could not be applied (the list is not at the version it was made on): to ask again */
  listStale?(id: number): void;
  /** the hub sent the list id whole */
  listWhole?(id: number): void;
  /**
   * the answer to the changes of the list id this request carried: its list of the hub is the one the request made,
   * at version; undefined: it is not, the hub sends its list
   */
  listAck?(id: number, version: number | undefined): void;
  /**
   * The node of a graph as one model of the hub (SpinalHub 4.7.0 alpha, docs/feature-graph-node.md of SpinalHub),
   * operations 26 to 30. Only a program that loaded the graph entry point (spinal-core-connectorjs/graph) has these:
   * without them the operations are read over.
   * node: the whole node id, which is at version (parents: one entry per link, in order).
   */
  node?(
    id: number,
    version: number,
    info: number,
    element: number,
    contexts: number[],
    parents: NodeParent[],
    relations: NodeRelation[]
  ): void;
  /** the changes of one command, made on version - 1 of the node id, which is then at version */
  nodeOp?(id: number, version: number, changes: NodeChange[]): void;
  /** the answer to M: a page of the children of a node (staticIds: null when not asked) */
  nodeChildren?(
    cb: number,
    status: number,
    node: number,
    total: number,
    offset: number,
    children: number[],
    staticIds: string[] | null
  ): void;
  /** the answer to J: for each static id asked, the nodes that have it */
  nodeIds?(cb: number, status: number, ids: number[][]): void;
  /** the answer to a K on the node id: nodes holds (node, step) pairs flat, step 0: not the node of the hub anymore */
  nodeAck?(id: number, status: number, done: number, nodes: number[]): void;
  /** load if different (H): the branches of the load cb whose hash the hub has the same (SpinalHub 4.4.0) */
  same?(cb: number, ids: number[]): void;
  /** load if different (H): the chunks [list, start, count] of the load cb the hub has the same (SpinalHub 4.5.0) */
  sameChunks?(cb: number, chunks: number[][]): void;
  /** range of a time series (Q): date, value, date, value... (SpinalHub docs/feature-timeseries.md) */
  seriesValues?(cb: number, more: boolean, values: number[]): void;
  /** figures of a time series (G), in the order of the letters asked */
  seriesFigures?(cb: number, values: number[]): void;
  /** range of a text series: (date or ms, text) pairs flat */
  seriesTexts?(cb: number, more: boolean, values: (number | string)[]): void;
  /**
   * graph search (F, SpinalHub docs/feature-graph-search.md): status 0 done, 1 bad query, 2 unknown root or context,
   * 3 root or context not loaded by the session, 4 a node the API v2 code could not read (node query); the server ids
   * found, and their info texts when asked; for a node query (data, filter, offset, count) the matches met, the items
   * and the reason of a failure (found_data, SpinalHub 4.6.6 alpha with graph-search-data)
   */
  found?(
    cb: number,
    status: number,
    truncated: boolean,
    visited: number,
    ids: number[],
    meta: FoundMeta[] | null,
    extra?: FoundData
  ): void;
}

/** a parent link of a node: the relation of the parent node id that holds the node */
export interface NodeParent {
  relation: string;
  id: number;
}

/** a relation of a whole node (operation 26): children when it is listed, staticIds (info.id of each) when given */
export interface NodeRelation {
  name: string;
  contexts: number[];
  count: number;
  children?: number[];
  staticIds?: string[];
}

/**
 * a change of a node (operation 27). kind 1 children appended (count: the children after it, flags bit 0: the
 * relation is listed after it), 2 children removed, 3 relation removed, 4 relation made, 5 / 6 parent added / removed,
 * 7 / 8 context added / removed, 9 / 10 context added to / removed from a relation, 11 the element, 12 info, 13 every
 * parent removed, 14 every relation removed. id: the parent, the context, the element or info
 */
export interface NodeChange {
  kind: number;
  relation?: string;
  count?: number;
  flags?: number;
  ids?: number[];
  staticIds?: string[];
  id?: number;
}

/** what a node query adds to the answer of a graph search */
export interface FoundData {
  /** the matches met by the walk, those skipped by offset included (all of them with count, unless truncated) */
  matched: number;
  /** with count: the nodes found before the filter (graph-search-links) */
  total?: number;
  /** one item per id, when data was asked */
  data?: any[];
  /** why the query failed (status 1 or 4), '' otherwise */
  message: string;
}

/** the info texts of a node found by a graph search, those asked only */
export interface FoundMeta {
  id?: string;
  name?: string;
  type?: string;
}

const FOUND_KEYS = ['id', 'name', 'type'] as const;

export const BINARY_CONTENT_TYPE = 'application/x-spinal-answer';
export const JSON_CONTENT_TYPE = 'application/json';

/** a malformed answer: the operations before the fault are applied */
export class AnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnswerError';
    // ES3 target: keep instanceof working
    Object.setPrototypeOf(this, AnswerError.prototype);
  }
}

let textDecoder: TextDecoder | null = null;
function utf8(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (textDecoder === null) textDecoder = new TextDecoder('utf-8');
  return textDecoder.decode(bytes);
}

/**
 * The body of an answer, from its Content-Type: the operations of a 4.4.0 hub, else JavaScript (as text). null when
 * empty (nothing to apply).
 */
export function readAnswer(contentType: unknown, body: ArrayBuffer | Uint8Array | string | null | undefined): HubAnswer {
  if (body == null) return null;
  const bytes = typeof body === 'string' ? null : body instanceof Uint8Array ? body : new Uint8Array(body);
  if (bytes !== null && bytes.length === 0) return null;
  if (typeof body === 'string' && body.length === 0) return null;
  const type = typeof contentType === 'string' ? contentType.toLowerCase() : '';
  if (type.indexOf(BINARY_CONTENT_TYPE) === 0 && bytes !== null) return { format: 'binary', data: bytes };
  const text = bytes === null ? (body as string) : utf8(bytes);
  if (type.indexOf(JSON_CONTENT_TYPE) === 0) {
    // a broken answer fails when applied (reported like an error of the JavaScript), not as a failed request
    try {
      return { format: 'json', data: JSON.parse(text) };
    } catch (error) {
      return { format: 'json', data: { malformed: String(error) } };
    }
  }
  return text;
}

// attribute names of a binary answer kept decoded while it is applied
const KNOWN_KEYS = 4096;
const TWO_32 = 4294967296;
const TWO_53 = 9007199254740992;
// exact doubles
const POW10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18,
  1e19, 1e20, 1e21, 1e22];

/**
 * The number written <man>e<exp>, rounded once as JavaScript reads that literal (the hub stores a Val as the decimal
 * digits JavaScript wrote it with). manText: the digits of a mantissa past 2^53, which a number does not hold exactly.
 */
export function decimalValue(man: number, exp: number, manText?: string): number {
  if (manText === undefined && man <= TWO_53 && man >= -TWO_53) {
    if (exp === 0) return man;
    // one IEEE operation on two exact doubles: rounded once (Clinger's fast path)
    if (exp > 0 && exp <= 22) return man * POW10[exp];
    if (exp < 0 && exp >= -22) return man / POW10[-exp];
  }
  return Number((manText === undefined ? String(man) : manText) + 'e' + exp);
}

/** the decimal digits of hi * 2^32 + lo (unsigned), exact: 16-bit limbs divided by 10000 */
function u64Decimal(hi: number, lo: number): string {
  const limbs = [hi >>> 16, hi & 0xffff, lo >>> 16, lo & 0xffff];
  let out = '';
  for (;;) {
    let rem = 0;
    let zero = true;
    for (let i = 0; i < 4; i++) {
      const cur = rem * 65536 + limbs[i];
      limbs[i] = Math.floor(cur / 10000);
      rem = cur % 10000;
      if (limbs[i]) zero = false;
    }
    if (zero) return String(rem) + out;
    out = String(rem + 10000).substring(1) + out;
  }
}

/**
 * Applies a binary answer (version 1). The integers are read exactly and rounded once, as the numbers of the
 * JavaScript are. Returns the number of operations on a model not in memory (skipped; the JavaScript stopped there).
 * Throws AnswerError on a malformed answer, after applying the operations before it.
 */
export function applyBinary(data: Uint8Array, target: AnswerTarget): number {
  const end = data.length;
  if (end === 0) return 0;
  if (data[0] !== 1) throw new AnswerError(`unknown version ${data[0]} of a binary answer`);
  let pos = 1;
  let lo = 0;
  let hi = 0;
  // the digits of the last signed integer read when past 2^53
  let bigText: string | undefined;
  let missing = 0;
  const names: string[] = [];

  const fail = (what: string): never => {
    throw new AnswerError(`malformed binary answer (${what}) at byte ${pos}`);
  };
  // an unsigned 64-bit integer in lo / hi
  const uv64 = (): void => {
    lo = 0;
    hi = 0;
    for (let shift = 0; ; shift += 7) {
      if (pos >= end) fail('cut');
      if (shift > 63) fail('integer over 64 bits');
      const b = data[pos++];
      const bits = b & 0x7f;
      if (shift < 28) lo = (lo | (bits << shift)) >>> 0;
      else if (shift === 28) {
        lo = (lo | ((bits & 0xf) << 28)) >>> 0;
        hi = bits >>> 4;
      } else if (shift < 63) hi = (hi | (bits << (shift - 32))) >>> 0;
      else {
        if (bits > 1) fail('integer over 64 bits');
        hi = (hi | (bits << 31)) >>> 0;
      }
      if (!(b & 0x80)) return;
    }
  };
  const uv = (): number => {
    uv64();
    return hi * TWO_32 + lo;
  };
  // zigzag
  const sv = (): number => {
    uv64();
    const negative = lo & 1;
    let l = ((lo >>> 1) | ((hi & 1) << 31)) >>> 0;
    let h = hi >>> 1;
    if (negative) {
      l = (l + 1) >>> 0;
      if (l === 0) h = h + 1;
    }
    bigText = h >= 0x200000 ? (negative ? '-' : '') + u64Decimal(h, l) : undefined;
    return negative ? -(h * TWO_32 + l) : h * TWO_32 + l;
  };
  const u8 = (): number => {
    if (pos >= end) fail('cut');
    return data[pos++];
  };
  const f64s = (n: number): number[] => {
    if (n > (end - pos) / 8) fail('cut');
    const view = new DataView(data.buffer, data.byteOffset + pos, n * 8);
    const out: number[] = new Array(n);
    for (let i = 0; i < n; i++) out[i] = view.getFloat64(8 * i, true);
    pos += n * 8;
    return out;
  };
  const bytes = (): Uint8Array => {
    const n = uv();
    if (n > end - pos) fail('string past the end');
    pos += n;
    return data.subarray(pos - n, pos);
  };
  const str = (): string => utf8(bytes());
  // a number of items of at least size bytes each: not more than the answer holds
  const count = (size: number): number => {
    const n = uv();
    if (n > (end - pos) / size) fail('list past the end');
    return n;
  };
  // n:uv id:uv×n
  const uvs = (): number[] => {
    const ids: number[] = [];
    for (let n = count(1); n > 0; n--) ids.push(uv());
    return ids;
  };
  // the name of an attribute: the models of an answer have the same few names, each is decoded once (TextDecoder
  // costs about 85 ns per call, whatever the length) and its string shared. Found by its bytes: a hash, then the
  // bytes compared with the ones of the first time (kept by their place in the answer)
  const keys = new Map<number, { at: number; n: number; text: string }>();
  const key = (): string => {
    const n = uv();
    if (n > end - pos) fail('string past the end');
    const at = pos;
    pos += n;
    if (n === 0) return '';
    if (n > 64) return utf8(data.subarray(at, pos));
    let hash = n;
    for (let i = at; i < pos; i++) hash = (Math.imul(hash, 31) + data[i]) | 0;
    const known = keys.get(hash);
    if (known !== undefined && known.n === n) {
      let i = 0;
      while (i < n && data[known.at + i] === data[at + i]) i++;
      if (i === n) return known.text;
    }
    const text = utf8(data.subarray(at, pos));
    // (another name with the same hash takes the place: decoded again when the first one comes back. No more than
    // KNOWN_KEYS names: a model used as a dictionary has a name per attribute)
    if (known !== undefined || keys.size < KNOWN_KEYS) keys.set(hash, { at, n, text });
    return text;
  };
  const name = (): string => {
    const k = uv();
    if (k === 0) return str();
    if (k === 1) {
      const i = uv();
      const s = str();
      if (i > names.length) fail('name index');
      names[i] = s;
      return s;
    }
    if (k - 2 >= names.length) fail('name never given');
    return names[k - 2];
  };
  const model = (id: number): any => {
    const m = target.values ? target.values(id) : target.model(id);
    if (m === undefined || m === null) missing++;
    return m;
  };
  // an operation the program fails to apply (a model whose set throws, an id of a model of another kind): the next
  // ones are applied all the same, the first error thrown after them. Each operation is read whole before (the
  // reading goes on in step); one error stopped the rest of the answer: values, temporary ids (the new models kept
  // them, their later changes were lost), callbacks (bug hunt 2026-12-19, round 13)
  let firstError: unknown;
  let errors = 0;
  const failed = (error: unknown): void => {
    if (error instanceof AnswerError) throw error;
    if (errors++ === 0) firstError = error;
  };
  const apply = (fn: () => void): void => {
    try {
      fn();
    } catch (error) {
      failed(error);
    }
  };

  // the operations of the models (1 to 9, most of an answer) are applied in place, the others through apply():
  // a function made per operation, 900,000 of them for an answer of as many models
  while (pos < end) {
    const op = u8();
    switch (op) {
      case 1: {
        const id = uv();
        const type = name();
        try {
          target.create(id, type);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 2: {
        const id = uv();
        const man = sv();
        const manText = bigText;
        const exp = sv();
        try {
          const m = model(id);
          if (m) m.set(decimalValue(man, exp, manText));
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 3: {
        const id = uv();
        try {
          const m = model(id);
          if (m) m.set(NaN);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 4:
      case 10: {
        const id = uv();
        const text = str();
        try {
          const m = model(id);
          if (m) m.set(text);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 5: {
        const id = uv();
        const v = u8() ? 1 : 0;
        try {
          const m = model(id);
          if (m) m.set(v);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 6: {
        const id = uv();
        const to = uv();
        try {
          const m = model(id);
          if (m) m.set(to);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 7:
      case 8: {
        const id = uv();
        const n = uv();
        const attrNames: string[] = [];
        const ids: number[] = [];
        for (let i = 0; i < n; i++) {
          attrNames.push(key());
          ids.push(uv());
        }
        try {
          const attrs: { [key: string]: any } = {};
          for (let i = 0; i < n; i++) attrs[attrNames[i]] = target.model(ids[i]);
          const m = model(id);
          if (m) m.set_attr(attrs);
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 9: {
        const id = uv();
        const n = uv();
        if (n > end - pos) fail('list past the end');
        const items: number[] = [];
        for (let i = 0; i < n; i++) items.push(uv());
        try {
          const m = model(id);
          if (m) {
            for (let i = 0; i < n; i++) if (items[i]) m.set_or_push(i, target.model(items[i]));
            m.trim(n);
            if (target.listWhole) target.listWhole(id);
          }
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 23: {
        // a list with its version: as 9, the list is then at that version (docs/feature-list-delta.md of SpinalHub)
        const id = uv();
        const version = uv();
        const n = uv();
        if (n > end - pos) fail('list past the end');
        const items: number[] = [];
        for (let i = 0; i < n; i++) items.push(uv());
        try {
          const m = model(id);
          if (m) {
            const epoch = target.listEpoch ? target.listEpoch() : undefined;
            if (typeof m._list_set === 'function') {
              const models: any[] = new Array(n);
              for (let i = 0; i < n; i++) models[i] = items[i] ? target.model(items[i]) : undefined;
              m._list_set(version, epoch, models);
            } else {
              for (let i = 0; i < n; i++) if (items[i]) m.set_or_push(i, target.model(items[i]));
              m.trim(n);
            }
            if (target.listWhole) target.listWhole(id);
          }
        } catch (error) {
          failed(error);
        }
        break;
      }
      case 24: {
        // a change of a list: at index, removed items go, the items come; made the version, of length items
        const id = uv();
        const version = uv();
        const index = uv();
        const removed = uv();
        const n = uv();
        if (n > end - pos) fail('list past the end');
        const items: number[] = [];
        for (let i = 0; i < n; i++) items.push(uv());
        const length = uv();
        try {
          const m = model(id);
          if (m) {
            let applied = false;
            if (typeof m._list_splice === 'function') {
              const models: any[] = new Array(n);
              for (let i = 0; i < n; i++) models[i] = target.model(items[i]);
              const epoch = target.listEpoch ? target.listEpoch() : undefined;
              applied = m._list_splice(version, epoch, index, removed, models, length) !== false;
            }
            if (!applied && target.listStale) target.listStale(id);
          }
        } catch (error) {
          failed(error);
          if (target.listStale) target.listStale(id);
        }
        break;
      }
      case 25: {
        const id = uv();
        const step = uv();
        apply(() => {
          if (target.listAck) target.listAck(id, step === 0 ? undefined : step - 1);
        });
        break;
      }
      case 11: {
        const cb = uv();
        const id = uv();
        const error = u8() !== 0;
        apply(() => target.callback(cb, id, error));
        break;
      }
      case 12: {
        const tmp = uv();
        const id = uv();
        apply(() => target.tmpId(tmp, id));
        break;
      }
      case 13: {
        const inst = uv();
        const session = str();
        apply(() => target.session(inst, session));
        break;
      }
      case 14: {
        const n = uv();
        apply(() => target.poll(n));
        break;
      }
      case 15: {
        const id = uv();
        const order = uv();
        apply(() => {
          if (target.seq) target.seq(id, order);
        });
        break;
      }
      case 16: {
        const cb = uv();
        const ids: number[] = [];
        for (let n = uv(); n > 0; n--) ids.push(uv());
        apply(() => {
          if (target.same) target.same(cb, ids);
        });
        break;
      }
      case 17: {
        const cb = uv();
        const chunks: number[][] = [];
        for (let n = uv(); n > 0; n--) chunks.push([uv(), uv(), uv()]);
        apply(() => {
          if (target.sameChunks) target.sameChunks(cb, chunks);
        });
        break;
      }
      case 18: {
        const cb = uv();
        const more = u8() !== 0;
        const values = f64s(2 * uv());
        apply(() => {
          if (target.seriesValues) target.seriesValues(cb, more, values);
        });
        break;
      }
      case 19: {
        const cb = uv();
        const values = f64s(uv());
        apply(() => {
          if (target.seriesFigures) target.seriesFigures(cb, values);
        });
        break;
      }
      case 20: {
        const cb = uv();
        const more = u8() !== 0;
        const values: (number | string)[] = [];
        for (let n = uv(); n > 0; n--) {
          values.push(f64s(1)[0]);
          values.push(str());
        }
        apply(() => {
          if (target.seriesTexts) target.seriesTexts(cb, more, values);
        });
        break;
      }
      case 21: {
        const cb = uv();
        const status = u8();
        const flags = u8();
        const visited = uv();
        const ids: number[] = [];
        for (let n = uv(); n > 0; n--) ids.push(uv());
        let meta: FoundMeta[] | null = null;
        if (flags >> 1) {
          meta = [];
          for (let i = 0; i < ids.length; i++) {
            const m: FoundMeta = {};
            for (let k = 0; k < 3; k++) if (flags & (2 << k)) m[FOUND_KEYS[k]] = str();
            meta.push(m);
          }
        }
        if (target.found) target.found(cb, status, (flags & 1) !== 0, visited, ids, meta);
        break;
      }
      case 22: {
        const cb = uv();
        const status = u8();
        const flags = u8();
        const visited = uv();
        const matched = uv();
        const total = flags & 32 ? uv() : undefined;
        const ids: number[] = [];
        for (let n = uv(); n > 0; n--) ids.push(uv());
        let meta: FoundMeta[] | null = null;
        if (flags & 14) {
          meta = [];
          for (let i = 0; i < ids.length; i++) {
            const m: FoundMeta = {};
            for (let k = 0; k < 3; k++) if (flags & (2 << k)) m[FOUND_KEYS[k]] = str();
            meta.push(m);
          }
        }
        let data: any[] | undefined;
        if (flags & 16) {
          const text = str();
          try {
            data = JSON.parse(text);
          } catch (error) {
            fail('items of a node query');
          }
          if (!(data instanceof Array)) fail('items of a node query');
        }
        const message = str();
        const extra: FoundData = { matched, message };
        if (total !== undefined) extra.total = total;
        if (data !== undefined) extra.data = data;
        if (target.found) target.found(cb, status, (flags & 1) !== 0, visited, ids, meta, extra);
        break;
      }
      case 26: {
        // the whole node (docs/feature-graph-node.md of SpinalHub)
        const id = uv();
        const version = uv();
        const info = uv();
        const element = uv();
        const contexts = uvs();
        const parents: NodeParent[] = [];
        for (let groups = count(2); groups > 0; groups--) {
          const relation = str();
          for (let n = count(1); n > 0; n--) parents.push({ relation, id: uv() });
        }
        const relations: NodeRelation[] = [];
        for (let nr = count(4); nr > 0; nr--) {
          const relation: NodeRelation = { name: str(), contexts: uvs(), count: uv() };
          const listed = u8();
          if (listed & 1) {
            if (relation.count > end - pos) fail('list past the end');
            const children: number[] = (relation.children = []);
            for (let i = 0; i < relation.count; i++) children.push(uv());
          }
          if (listed & 2) {
            if (relation.count > end - pos) fail('list past the end');
            const texts: string[] = (relation.staticIds = []);
            for (let i = 0; i < relation.count; i++) texts.push(str());
          }
          relations.push(relation);
        }
        if (target.node) apply(() => target.node!(id, version, info, element, contexts, parents, relations));
        break;
      }
      case 27: {
        const id = uv();
        const version = uv();
        const changes: NodeChange[] = [];
        for (let n = count(1); n > 0; n--) {
          const kind = u8();
          const change: NodeChange = { kind };
          switch (kind) {
            case 1: {
              change.relation = str();
              change.count = uv();
              const flags = (change.flags = u8());
              const ids = (change.ids = uvs());
              if (flags & 2) {
                const texts: string[] = (change.staticIds = []);
                for (let i = 0; i < ids.length; i++) texts.push(str());
              }
              break;
            }
            case 2:
              change.relation = str();
              change.count = uv();
              change.ids = uvs();
              break;
            case 3:
            case 4:
              change.relation = str();
              break;
            case 5:
            case 6:
            case 9:
            case 10:
              change.relation = str();
              change.id = uv();
              break;
            case 7:
            case 8:
            case 11:
            case 12:
              change.id = uv();
              break;
            case 13:
            case 14:
              break;
            default:
              fail(`unknown change ${kind} of a node`);
          }
          changes.push(change);
        }
        if (target.nodeOp) apply(() => target.nodeOp!(id, version, changes));
        break;
      }
      case 28: {
        const cb = uv();
        const status = u8();
        const node = uv();
        const total = uv();
        const offset = uv();
        const flags = u8();
        const children = uvs();
        let texts: string[] | null = null;
        if (flags & 1) {
          texts = [];
          for (let i = 0; i < children.length; i++) texts.push(str());
        }
        if (target.nodeChildren) apply(() => target.nodeChildren!(cb, status, node, total, offset, children, texts));
        break;
      }
      case 29: {
        const cb = uv();
        const status = u8();
        const ids: number[][] = [];
        for (let n = count(1); n > 0; n--) ids.push(uvs());
        if (target.nodeIds) apply(() => target.nodeIds!(cb, status, ids));
        break;
      }
      case 30: {
        const id = uv();
        const status = u8();
        const done = uv();
        const nodes: number[] = [];
        for (let n = count(2); n > 0; n--) nodes.push(uv(), uv());
        if (target.nodeAck) apply(() => target.nodeAck!(id, status, done, nodes));
        break;
      }
      default:
        fail(`unknown operation ${op}`);
    }
  }
  if (errors > 0) {
    if (errors > 1) console.error(`[hub] ${errors - 1} more operations of the answer failed`);
    throw firstError;
  }
  return missing;
}

const isId = (x: any): boolean => typeof x === 'number' && x >= 0 && x === Math.floor(x);

/**
 * Applies a JSON answer (version 1): the session, the temporary ids, the order of the changes, every creation, every
 * value, the callbacks, the poll. Returns the number of values of a model not in memory (skipped). Throws AnswerError on a malformed answer.
 */
export function applyJson(doc: any, target: AnswerTarget): number {
  if (doc === null || typeof doc !== 'object' || doc.v !== 1) {
    throw new AnswerError(doc && doc.malformed ? `malformed JSON answer: ${doc.malformed}` : 'unknown version of a JSON answer');
  }
  let missing = 0;
  // as applyBinary: an entry the program fails to apply does not stop the next ones, the first error thrown after them
  let firstError: unknown;
  let errors = 0;
  const apply = (fn: () => void): void => {
    try {
      fn();
    } catch (error) {
      if (error instanceof AnswerError) throw error;
      if (errors++ === 0) firstError = error;
    }
  };
  if (doc.s !== undefined) {
    if (!(doc.s instanceof Array) || !isId(doc.s[0]) || typeof doc.s[1] !== 'string') throw new AnswerError('JSON answer: s');
    apply(() => target.session(doc.s[0], doc.s[1]));
  }
  const list = (key: string): any[] => {
    const v = doc[key];
    if (v === undefined) return [];
    if (!(v instanceof Array)) throw new AnswerError(`JSON answer: ${key}`);
    return v;
  };
  for (const t of list('t')) {
    if (!(t instanceof Array) || !isId(t[0]) || !isId(t[1])) throw new AnswerError('JSON answer: t');
    apply(() => target.tmpId(t[0], t[1]));
  }
  for (const q of list('q')) {
    if (!(q instanceof Array) || !isId(q[0]) || !isId(q[1])) throw new AnswerError('JSON answer: q');
    apply(() => {
      if (target.seq) target.seq(q[0], q[1]);
    });
  }
  for (const h of list('h')) {
    if (!(h instanceof Array) || !isId(h[0]) || !(h[1] instanceof Array) || !h[1].every(isId)) {
      throw new AnswerError('JSON answer: h');
    }
    apply(() => {
      if (target.same) target.same(h[0], h[1]);
    });
  }
  // NaN and the infinities come as strings
  const numbers = (x: any): number[] | null =>
    x instanceof Array && x.every((v) => typeof v === 'number' || v === 'NaN' || v === 'Infinity' || v === '-Infinity')
      ? x.map(Number)
      : null;
  for (const t of list('tv')) {
    const values = t instanceof Array ? numbers(t[2]) : null;
    if (!isId(t[0]) || values === null) throw new AnswerError('JSON answer: tv');
    apply(() => {
      if (target.seriesValues) target.seriesValues(t[0], !!t[1], values);
    });
  }
  for (const t of list('tt')) {
    const flat = t instanceof Array && t[2] instanceof Array ? t[2] : null;
    const ok =
      flat !== null &&
      flat.length % 2 === 0 &&
      flat.every((v: any, i: number) => (i % 2 === 0 ? numbers([v]) !== null : typeof v === 'string'));
    if (!isId(t[0]) || !ok) throw new AnswerError('JSON answer: tt');
    const values = flat.map((v: any, i: number) => (i % 2 === 0 ? Number(v) : v));
    apply(() => {
      if (target.seriesTexts) target.seriesTexts(t[0], !!t[1], values);
    });
  }
  for (const f of list('f')) {
    const metaOk = (m: any): boolean =>
      m === undefined ||
      (m === null && f.length === 7) ||
      (m instanceof Array &&
        m.every((x: any) => x !== null && typeof x === 'object' && FOUND_KEYS.every((k) => x[k] === undefined || typeof x[k] === 'string')));
    if (!(f instanceof Array) || !isId(f[0]) || !isId(f[1]) || !isId(f[3]) || !(f[4] instanceof Array) || !f[4].every(isId) || !metaOk(f[5])) {
      throw new AnswerError('JSON answer: f');
    }
    const x = f[6];
    if (
      x !== undefined &&
      (x === null || typeof x !== 'object' || !isId(x.matched) || typeof x.message !== 'string' ||
        (x.total !== undefined && !isId(x.total)) || (x.data !== undefined && !(x.data instanceof Array)))
    ) {
      throw new AnswerError('JSON answer: f');
    }
    let extra: FoundData | undefined;
    if (x !== undefined) {
      extra = { matched: x.matched, message: x.message };
      if (x.total !== undefined) extra.total = x.total;
      if (x.data !== undefined) extra.data = x.data;
    }
    const meta = f[5] == null ? null : f[5];
    if (target.found) {
      if (extra === undefined) target.found(f[0], f[1], !!f[2], f[3], f[4], meta);
      else target.found(f[0], f[1], !!f[2], f[3], f[4], meta, extra);
    }
  }
  for (const t of list('tf')) {
    const values = t instanceof Array ? numbers(t[1]) : null;
    if (!isId(t[0]) || values === null) throw new AnswerError('JSON answer: tf');
    apply(() => {
      if (target.seriesFigures) target.seriesFigures(t[0], values);
    });
  }
  for (const h of list('hk')) {
    const chunk = (c: any): boolean => c instanceof Array && c.length === 3 && c.every(isId);
    if (!(h instanceof Array) || !isId(h[0]) || !(h[1] instanceof Array) || !h[1].every(chunk)) {
      throw new AnswerError('JSON answer: hk');
    }
    apply(() => {
      if (target.sameChunks) target.sameChunks(h[0], h[1]);
    });
  }
  const models = list('m');
  for (const e of models) {
    if (!(e instanceof Array) || !isId(e[0]) || (e[1] !== null && typeof e[1] !== 'string')) {
      throw new AnswerError('JSON answer: m');
    }
    if (e[1] !== null) apply(() => target.create(e[0], e[1]));
  }
  for (const e of models) {
    if (e.length < 3) continue;
    apply(() => {
      const m = target.values ? target.values(e[0]) : target.model(e[0]);
      if (m === undefined || m === null) {
        missing++;
        return;
      }
      switch (e[2]) {
        case 'V':
          // a mantissa past 2^53 comes as a string
          m.set(typeof e[3] === 'string' ? decimalValue(0, e[4], e[3]) : decimalValue(e[3], e[4]));
          break;
        case 'N':
          m.set(NaN);
          break;
        case 'C':
        case 'Y':
          m.set(String(e[3]));
          break;
        case 'B':
          m.set(e[3] ? 1 : 0);
          break;
        case 'P':
          m.set(e[3]);
          break;
        case 'A': {
          const attrs: { [key: string]: any } = {};
          const given = e[3] || {};
          for (const key in given) if (Object.prototype.hasOwnProperty.call(given, key)) attrs[key] = target.model(given[key]);
          m.set_attr(attrs);
          break;
        }
        case 'L': {
          const items: number[] = e[3] || [];
          for (let i = 0; i < items.length; i++) if (items[i]) m.set_or_push(i, target.model(items[i]));
          m.trim(items.length);
          break;
        }
        default:
          throw new AnswerError(`JSON answer: kind ${e[2]}`);
      }
    });
  }
  for (const c of list('c')) {
    if (!(c instanceof Array) || !isId(c[0]) || !isId(c[1])) throw new AnswerError('JSON answer: c');
    apply(() => target.callback(c[0], c[1], !!c[2]));
  }
  if (doc.p !== undefined) apply(() => target.poll(doc.p));
  if (errors > 0) {
    if (errors > 1) console.error(`[hub] ${errors - 1} more entries of the answer failed`);
    throw firstError;
  }
  return missing;
}
