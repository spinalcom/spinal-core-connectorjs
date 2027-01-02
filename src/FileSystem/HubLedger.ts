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

import type { Model } from '../Models/Model';
import { applyBinary, applyJson, type AnswerTarget, type HubAnswer, type NodeParent, type NodeRelation } from './HubAnswer';

/**
 * What this program sent to the hub that writes, kept a while with a proof of what that hub did: used once, when
 * another hub of the pair takes over (HubConnection.recover).
 *
 * A hub that takes over has what the one before it wrote in its database, which is not all it answered (a hub killed
 * loses its last half second), and may have what it never answered. What a request did cannot be told from the models:
 * a value another program put back, a push whose item another program took out, look as if the hub had never got them.
 * So each request that changes something ends with a receipt: a value made for it, or one of an earlier request that
 * takes the number of this one. The hub writes its database by rounds, each with every change made before it: the
 * receipt found on the new hub says that the whole request is there, not found that it was lost.
 *
 * The hub writes a value as it is when it is written, not as it was when the round began: a value that waits to be
 * written and takes the number of a request still running would be there without the changes of that request. So a
 * receipt serves again after REUSE only, and a request that finds none makes its own: its presence is the proof.
 * There are as many as requests in REUSE.
 *
 * No model refers to a receipt. The round writes with a model the new ones it refers to: a new receipt put in a list
 * that a request before had changed was written with that list by the round that was running, without the changes of
 * its own request. And the garbage collector of the hub keeps what a session made and nothing links for as long as the
 * session lives, but frees after two collections (one an hour by default) what was linked, then taken out: the receipt
 * was nowhere when it was written again, and what the hub had was counted as lost and made a second time.
 *
 * The answer gives the id of a new receipt. For the request that is never answered (there is one at most) a list, of
 * the ledger too, takes the ids of the models it creates and of a marker made just before the receipt: the hub gives
 * the ids in order, so the receipt is one of the next ones (NEAR: other programs create models at the same time), the
 * one that holds the number. The numbers start anywhere, no other program has the same.
 *
 * That list links the models it names, and the next request takes them out: the hub then frees them after two
 * collections, as it does what was linked once. A list too large for one request is written after the ones that make its
 * items: those models are put in lists of their own (holds, one per request, which serve again) until what holds them
 * is written, else the hub had freed them when the list named them at last, and left them out of it.
 *
 * A round of more than 500 models (of all the programs together) is written in several blocks, the new models first:
 * killed in between, the hub has receipts and not the changes. The list is one of the changed models, written last: a
 * receipt there made after what the list names tells it, or one there when an earlier one is not (cutShort).
 */

/** a receipt serves again after that long (ms): several rounds of the hub (one every 500 ms) */
export const REUSE = 5000;
/** how many ids after its marker a receipt is looked for */
const NEAR = 64;

/** what a request wrote in a list, a value or the attributes of a model the hub had */
export interface Wrote {
  model: Model;
  /** added to a value (I) */
  added?: number;
  /** the value it gave, with what the program knew */
  value?: number;
  /** the changes of a list, as made */
  ops?: { op: 'A' | 'X' | 'S'; item?: Model; items?: Model[]; removed?: number }[];
  /** the list, or the model with attributes, as written whole */
  items?: Model[];
  attributes?: { [name: string]: Model };
}

/** a request that changed something */
export interface Sent {
  /** its number, written in its receipt */
  number: number;
  /** the id of its receipt; undefined for one it makes (fresh), until it is answered */
  receipt?: number;
  fresh: boolean;
  /** the marker made just before its receipt, once answered */
  marker?: number;
  /** the list that names the models it created, in the order of created, then the marker of its fresh receipt */
  list?: number;
  /** when it left, then when it was answered */
  at: number;
  answered: boolean;
  created: Model[];
  /** the ones of created that had nothing then: empty on the hub is what was written */
  bare: Set<Model>;
  taken: Model[];
  /** a connection went on with what the hub that took over lost of it (HubConnection.recover) */
  recovered?: boolean;
  wrote: Wrote[];
  /** the request with changes it is, counted by the connection (HubConnection.batches) */
  batch: number;
  nodeOps: unknown[];
  /** the commands of the program it carried (send()) */
  commands: string;
  /** what holds some of the models made so far waits for a next request (the batch was full) */
  partial?: boolean;
  /** it waits: written, and nothing of it left */
  never?: boolean;
}

/** 'made': the new hub has it; 'lost': it has not; 'unknown': it cannot be told */
export type Fate = 'made' | 'lost' | 'unknown';

/** what the hub that took over gave of the ledger: the receipts (id -> number), and the items of the list */
export interface Told {
  receipts: Map<number, number>;
  items?: number[];
  /** the account of this program reads what another session made; false: rights limited to some contexts */
  readable: boolean;
}

export class HubLedger {
  /** the requests of the window, the oldest first */
  sent: Sent[] = [];
  /** the last request forgotten (Sent.batch): the hub has it, and the ones before it */
  past = 0;
  /** the receipts, the one used first at the start */
  private free: { id: number; at: number }[] = [];
  private list: number | undefined;
  private listComing: number | undefined;
  /** the lists of the models made whose holder is not written yet, the ones that serve again, the one being made */
  private holds: number[] = [];
  private emptied: number[] = [];
  private holdComing: number | undefined;
  private readonly coming = new Map<number, Sent>();
  private readonly markers = new Map<number, Sent>();
  private count = Math.floor(Math.random() * 1e9) * 1000;

  /** the ids belong to a session of a hub: a new one makes its own */
  reset(): void {
    this.free = [];
    this.list = this.listComing = this.holdComing = undefined;
    this.holds = [];
    this.emptied = [];
    this.coming.clear();
    this.markers.clear();
    this.sent = [];
  }

  /** the next request can be told of, answered or not */
  ready(): boolean {
    return this.list !== undefined;
  }

  /** the command that makes the list ('' when it is there) */
  supply(newTmp: () => number): string {
    if (this.list !== undefined) return '';
    this.listComing = newTmp();
    return `N ${this.listComing} Lst `;
  }

  /** the answer gives the id of a receipt or of the list: true, it is no model of the program */
  made(tmp: number, id: number): boolean {
    if (tmp === this.listComing) {
      this.listComing = undefined;
      this.list = id;
      return true;
    }
    if (tmp === this.holdComing) {
      this.holdComing = undefined;
      this.holds.push(id);
      return true;
    }
    const marked = this.markers.get(tmp);
    if (marked !== undefined) {
      marked.marker = id;
      return this.markers.delete(tmp);
    }
    const sent = this.coming.get(tmp);
    if (sent === undefined) return false;
    this.coming.delete(tmp);
    sent.receipt = id;
    this.free.push({ id, at: Date.now() });
    return true;
  }

  /** a request leaves: its record, and the commands of its receipt, to put after everything else it carries */
  sending(
    what: Pick<Sent, 'created' | 'bare' | 'taken' | 'wrote' | 'batch' | 'nodeOps' | 'commands' | 'partial'>,
    newTmp: () => number
  ): { sent: Sent; text: string } {
    const now = Date.now();
    const receipt = this.free.length > 0 && this.free[0].at <= now - REUSE ? this.free.shift() : undefined;
    const sent: Sent = { ...what, number: ++this.count, receipt: receipt && receipt.id, fresh: receipt === undefined, list: this.list, at: now, answered: false };
    const ids = what.created.map((model) => model._server_id);
    let text = '';
    // (after the commands of the request: what holds them has them by then)
    if (what.partial && ids.length > 0) {
      let hold = this.emptied.pop();
      if (hold !== undefined) this.holds.push(hold);
      else {
        hold = this.holdComing = newTmp();
        text = `N ${hold} Lst `;
      }
      text += `C ${hold} ${ids.join(',')} `;
    } else if (!what.partial && this.holds.length > 0) {
      text = this.holds.map((hold) => `C ${hold}  `).join('');
      this.emptied.push(...this.holds.splice(0));
    }
    let name: number;
    if (receipt === undefined) {
      const marker = newTmp();
      name = newTmp();
      this.markers.set(marker, sent);
      this.coming.set(name, sent);
      text += `N ${marker} Val N ${name} Val `;
      ids.push(marker);
    } else {
      name = receipt.id;
      receipt.at = now;
      this.free.push(receipt);
    }
    if (ids.length > 0 && this.list !== undefined) text += `C ${this.list} ${ids.join(',')} `;
    text += `C ${name} ${sent.number} `;
    this.sent.push(sent);
    return { sent, text };
  }

  /** a request written that could not leave, before its receipt: lost for sure if another hub takes over meanwhile */
  waiting(what: Pick<Sent, 'created' | 'bare' | 'taken' | 'wrote' | 'batch' | 'nodeOps' | 'commands' | 'partial'>): Sent {
    const sent: Sent = { ...what, number: 0, fresh: false, at: Date.now(), answered: false, never: true };
    this.sent.push(sent);
    return sent;
  }

  /** the hub refused the request: it did nothing, or it cannot be asked again */
  dropped(sent: Sent): void {
    const at = this.sent.indexOf(sent);
    if (at >= 0) this.sent.splice(at, 1);
    this.coming.forEach((of, tmp) => {
      if (of === sent) this.coming.delete(tmp);
    });
  }

  /** the requests of a connection to the same hub that closed: this one is asked about them */
  adopt(other: HubLedger): void {
    if (other === this || other.sent.length === 0) return;
    for (const sent of other.sent) if (this.sent.indexOf(sent) < 0) this.sent.push(sent);
    this.sent.sort((a, b) => a.at - b.at);
    this.past = Math.max(this.past, other.past);
  }

  /** the requests answered before that date are of no use anymore */
  forget(before: number): void {
    let n = 0;
    while (n < this.sent.length && this.sent[n].answered && this.sent[n].at < before) n++;
    if (n > 0) for (const { batch } of this.sent.splice(0, n)) this.past = Math.max(this.past, batch);
  }

  /** the last requests carried at least that many models */
  inSeveralBlocks(models: number): boolean {
    let count = 0;
    for (const sent of this.sent) if (!sent.never) count += sent.created.length + sent.taken.length;
    return count >= models;
  }

  /** the receipts whose id is known, to ask to the hub that took over */
  receipts(): number[] {
    return Array.from(new Set(this.sent.filter((sent) => sent.receipt !== undefined).map((sent) => sent.receipt)));
  }

  /** the request never answered, when the list is needed to tell what became of it (or the ids it gave) */
  asksList(): Sent | undefined {
    return this.sent.find((sent) => !sent.answered && sent.list !== undefined && (sent.fresh || sent.created.length > 0));
  }

  /** the list to ask, and the one the last requests wrote */
  asked(): number | undefined {
    const unanswered = this.asksList();
    if (unanswered !== undefined) return unanswered.list;
    for (let i = this.sent.length - 1; i >= 0; i--) if (this.sent[i].list !== undefined) return this.sent[i].list;
    return undefined;
  }

  /**
   * the hub was killed between two blocks of a round, for sure: it has a receipt made with a change of the list that it
   * does not have (the ids grow), or made after the one of a request answered that it does not have (the list is new
   * itself at the start of a session, written first too)
   */
  cutShort(items: number[] | undefined, fates: Map<Sent, Fate>): boolean {
    const last = items === undefined || items.length === 0 ? 0 : items[items.length - 1];
    let missing = false;
    // (each connection has its list: the other ones say nothing of this one)
    const list = this.asked();
    for (const sent of this.sent) {
      const fate = fates.get(sent);
      if (fate === 'made' && sent.marker !== undefined && (missing || (sent.list !== undefined && sent.list === list && sent.marker > last))) return true;
      if (fate === 'lost' && sent.answered) missing = true;
    }
    return false;
  }

  /**
   * the requests the hub ran while it wrote its last round: the list, written late, names them, their receipts are not
   * there (they were for the next round). It has a part of what they changed
   */
  during(items: number[] | undefined, fates: Map<Sent, Fate>): Set<Sent> {
    const out = new Set<Sent>();
    if (items === undefined || items.length === 0) return out;
    const last = items[items.length - 1];
    let known = 0;
    const list = this.asked();
    for (const sent of this.sent) {
      if (sent.answered) known = Math.max(known, sent.marker || 0, ...sent.created.slice(-1).map((model) => model._server_id || 0));
      if (sent.never || !sent.fresh || sent.list !== list || fates.get(sent) !== 'lost') continue;
      if (sent.answered ? sent.marker !== undefined && sent.marker <= last : last > known && items.length === sent.created.length + 1) out.add(sent);
    }
    return out;
  }

  /**
   * where the receipt a request never answered made may be, by the marker in the list; the list may be the one of an
   * earlier request: the receipt is the one that holds its number (fates)
   */
  freshReceipts(sent: Sent, items: number[] | undefined): number[] {
    if (!sent.fresh || items === undefined || items.length !== sent.created.length + 1) return [];
    const marker = items[items.length - 1];
    return marker > 0 ? Array.from({ length: NEAR }, (_none, i) => marker + 4 * (i + 1)) : [];
  }

  /** what became of each request; ids: the ones of the models of the request never answered, when it was made */
  fates(told: Told): { fates: Map<Sent, Fate>; ids: Map<Sent, number[]> } {
    const fates = new Map<Sent, Fate>();
    const ids = new Map<Sent, number[]>();
    for (const sent of this.sent) {
      if (sent.never) {
        fates.set(sent, 'lost');
        continue;
      }
      const number =
        sent.receipt !== undefined
          ? told.receipts.get(sent.receipt)
          : this.freshReceipts(sent, told.items).map((id) => told.receipts.get(id)).find((value) => value === sent.number);
      let fate: Fate = 'lost';
      if (!told.readable || (sent.fresh && sent.receipt === undefined && sent.list === undefined)) fate = 'unknown';
      else if (number !== undefined && number >= sent.number) fate = 'made';
      if (fate === 'made' && !sent.answered && sent.created.length > 0) {
        const items = (told.items || []).slice(0, sent.created.length);
        if (items.length === sent.created.length && items.every((id) => id > 0)) ids.set(sent, items);
        else fate = 'unknown';
      }
      fates.set(sent, fate);
    }
    return { fates, ids };
  }
}

/** the commands of a text, one by one (as HubCommands.textCommands reads them) */
export function commandsOf(text: string): string[][] {
  const words = text.split(' ');
  const out: string[][] = [];
  for (let i = 0; i < words.length; ) {
    if (words[i] === '') {
      i++;
      continue;
    }
    const count = COMMAND_WORDS[words[i]];
    // not a command: the rest is given as it is
    if (count === undefined) {
      out.push(words.slice(i));
      break;
    }
    out.push(words.slice(i, i + 1 + count));
    i += 1 + count;
  }
  return out;
}
const COMMAND_WORDS: { [letter: string]: number } = {
  C: 2, N: 2, L: 2, U: 2, R: 2, T: 2, l: 2, r: 2, h: 4, s: 1, S: 1, E: 0, K: 2, M: 3, J: 3, F: 3, V: 2, W: 2, B: 2,
  Q: 3, G: 3, H: 3, Z: 1,
};
/** the commands that change something: a request that carries one has a receipt */
const CHANGES = new Set(['C', 'V', 'W', 'B', 'h', 'N', 'T', 'K']);

export function changesSomething(text: string): boolean {
  return text.length > 0 && commandsOf(text).some((command) => CHANGES.has(command[0]));
}

/**
 * The commands of a request to send again to the hub that took over. made: the hub has what they changed, only what
 * they asked is sent again (a B too: its answer is waited for, and a value given twice for a date is one value)
 */
export function commandsToSend(text: string, made: boolean, answered: boolean): string[][] {
  return commandsOf(text).filter(([letter]) => {
    if (letter === 'E' || letter === 'Z') return false;
    if (CHANGES.has(letter)) return !made || (letter === 'B' && !answered);
    return !answered;
  });
}

/** the ids a command names, and the command with others in their place */
export function idsOf(command: string[]): number[] {
  switch (command[0]) {
    case 'C':
    case 'V':
    case 'W':
    case 'h':
    case 'T':
    case 'r':
      return [Number(command[1])];
    case 'l':
    case 'Q':
    case 'G':
    case 'F':
    case 'M':
      return [Number(command[2])];
    case 'B':
      return command[2].split(';').map((item) => Number(item.slice(0, item.indexOf('='))));
    default:
      return [];
  }
}
export function withIds(command: string[], idOf: (id: number) => number): string {
  const out = command.slice();
  if (command[0] === 'B') {
    out[2] = command[2]
      .split(';')
      .map((item) => `${idOf(Number(item.slice(0, item.indexOf('='))))}${item.slice(item.indexOf('='))}`)
      .join(';');
  } else if (idsOf(command).length > 0) {
    const at = idsOf(command)[0] === Number(command[1]) && 'CVWhTr'.indexOf(command[0]) >= 0 ? 1 : 2;
    out[at] = String(idOf(Number(command[at])));
  }
  return `${out.join(' ')} `;
}

/** an answer read without touching the models of the program */
export interface Read {
  session?: string;
  /** the values and texts, and the ids of the items of the lists, by id */
  values: Map<number, any>;
  lists: Map<number, number[]>;
  /** the ids given for the temporary ones */
  ids: Map<number, number>;
  /** the models that have something: a value, items, attributes */
  filled: Set<number>;
  /** the loads answered: the id, 0 when the hub did not give the model */
  loads: Map<number, number>;
  /** the ids of the attributes */
  attributes: Map<number, { [name: string]: number }>;
  /** the nodes of a graph, when they are asked as such, and the ids of the static ids asked (J) */
  nodes: Map<number, ReadNode>;
  found: number[][];
  /** the branches the hub has the same (H) */
  same: Set<number>;
}

/** a node of a graph, by ids */
export interface ReadNode {
  info: number;
  element: number;
  contexts: number[];
  parents: NodeParent[];
  relations: NodeRelation[];
  /** these relations are all that is known of it (M), with info and element when not 0 */
  partial?: boolean;
}

/** reads a binary or JSON answer aside; undefined for the JavaScript of a hub that answers with it */
export function readAside(answer: HubAnswer): Read | undefined {
  if (answer === null || typeof answer === 'string') return undefined;
  const out: Read = { values: new Map(), lists: new Map(), ids: new Map(), filled: new Set(), loads: new Map(), attributes: new Map(), nodes: new Map(), found: [], same: new Set() };
  const standIns = new Map<number, any>();
  const nothing = (): boolean => true;
  const model = (id: number): any => {
    let known = standIns.get(id);
    if (known === undefined) {
      const items: number[] = [];
      known = {
        id,
        set: (value: any): void => {
          out.values.set(id, value);
          if (value) out.filled.add(id);
        },
        set_attr: (attributes: { [name: string]: any }): void => {
          const names = Object.keys(attributes || {});
          if (names.length === 0) return;
          out.filled.add(id);
          const ids: { [name: string]: number } = {};
          for (const name of names) ids[name] = attributes[name] ? attributes[name].id : 0;
          out.attributes.set(id, ids);
        },
        set_or_push: (i: number, item: any): void => {
          out.filled.add(id);
          items[i] = item ? item.id : 0;
          out.lists.set(id, items);
        },
        trim: (n: number): void => void (items.length = n),
        _list_set: (_version: number, _epoch: unknown, list: any[]): void => {
          list.forEach((item, i) => (items[i] = item ? item.id : 0));
          items.length = list.length;
          if (list.length > 0) out.filled.add(id);
          out.lists.set(id, items);
        },
        _list_splice: nothing,
      };
      standIns.set(id, known);
    }
    return known;
  };
  const target: AnswerTarget = {
    create: () => undefined,
    model,
    callback: (cb, id, error) => void out.loads.set(cb, error ? 0 : id),
    tmpId: (tmp, id) => void out.ids.set(tmp, id),
    session: (_inst, session) => void (out.session = session),
    poll: () => undefined,
    node: (id, _version, info, element, contexts, parents, relations) => void out.nodes.set(id, { info, element, contexts, parents, relations }),
    nodeIds: (_cb, _status, ids) => void out.found.push(...ids),
    nodeChildren: (cb, status, id, total, _offset, children) => {
      const node = out.nodes.get(id) || { info: 0, element: 0, contexts: [], parents: [], relations: [], partial: true };
      if (status === 0 && children.length === total) node.relations.push({ name: String(cb), count: total, contexts: [], children });
      out.nodes.set(id, node);
    },
    same: (_cb, ids) => ids.forEach((id) => out.same.add(id)),
  };
  if (answer.format === 'binary') applyBinary(answer.data, target);
  else applyJson(answer.data, target);
  return out;
}
