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

import type { AxiosInstance } from 'axios';

/**
 * The hubs of a pair a connection may use (SpinalHub 4.8.0, docs/feature-replication.md of SpinalHub): one of them
 * writes, the others follow it and answer 503. The addresses are the ones the program was given
 * (spinalCore.connect with several, SPINAL_HUBS), completed with those the hub that writes announces (X-Spinal-Hubs).
 *
 * Nothing goes to another address: neither a session nor a password is sent to a hub that only another one than the
 * writer names, a request is not redirected, and an https connection takes no http address from a hub.
 */

/** where the requests of a connection go (FileSystem._protocol, _url, _port) */
export interface HubAddress {
  protocol: string;
  url: string;
  port: string;
}

/** what a hub answered to a request without session (HubList.look) */
export interface HubLook {
  address: HubAddress;
  /**
   * writer: it answers for its pair; other: it does not write (a follower, a hub that starts or lost its lease);
   * plain: a hub, or what stands in front of it, that names no pair; none: no answer, or the error of a proxy
   */
  kind: 'writer' | 'other' | 'plain' | 'none';
  term: number;
  /** other: the writer it names */
  writer?: string;
  error?: any;
}

/** the header of an answer, whatever holds the headers (axios, a plain object) */
export function headerOf(answer: any, name: string): string | undefined {
  const headers = answer && answer.headers;
  if (!headers) return undefined;
  const value = typeof headers.get === 'function' ? headers.get(name) : headers[name];
  return value == null || value === false ? undefined : String(value);
}

/**
 * the hub said it does not write (503): before the request ran, nothing of it was done (not_writer, a follower), or
 * after ('after': it may have been, and may be lost or not)
 */
export function notWriter(error: any): 'before' | 'after' | undefined {
  const answer = error && error.response;
  if (!answer || answer.status !== 503) return undefined;
  const why = headerOf(answer, 'x-spinal-error');
  if (why === 'not_writer_after') return 'after';
  return why === 'not_writer' || headerOf(answer, 'x-spinal-role') !== undefined ? 'before' : undefined;
}

const DEFAULT_PORT: { [protocol: string]: string } = { 'http:': '80', 'https:': '443' };

/** the same address written another way (upper case, its default port) is the same hub */
export function addressKey(address: { protocol: string; url: string; port?: string | number }): string {
  const protocol = address.protocol || 'http:';
  const port = address.port == null || address.port === '' ? DEFAULT_PORT[protocol] || '' : String(address.port);
  return `${protocol}//${String(address.url).toLowerCase()}:${port}`;
}

/** an address of a list: its protocol, host and port only (never the credentials it may hold) */
export function parseAddress(text: string): HubAddress | undefined {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.hostname ? { protocol: url.protocol, url: url.hostname, port: url.port } : undefined;
  } catch (error) {
    return undefined;
  }
}

export function addressText(address: HubAddress): string {
  return `${address.protocol}//${address.url}${address.port ? `:${address.port}` : ''}`;
}

/**
 * The hubs of SPINAL_HUBS (Node): addresses separated by commas or spaces. They complete the address given to
 * spinalCore.connect when it is one of them; otherwise they are the hubs of another pair than the one the program
 * connects to, and its credentials do not go there.
 */
export function hubsFromEnv(first: HubAddress): string[] {
  const env = typeof process !== 'undefined' && process.env ? process.env.SPINAL_HUBS : undefined;
  if (!env) return [];
  const hubs = env.split(/[\s,]+/).filter(Boolean);
  const key = addressKey(first);
  if (hubs.some((hub) => { const at = parseAddress(hub); return at !== undefined && addressKey(at) === key; })) return hubs;
  console.warn(`[hub] SPINAL_HUBS is not used for ${addressText(first)}: that address is not one of its hubs`);
  return [];
}

export class HubList {
  /** the highest term seen: a hub that writes for a lower one was replaced */
  term = 0;
  /** where the requests go */
  current: HubAddress;
  private readonly given = new Map<string, HubAddress>();
  private readonly announced = new Map<string, HubAddress>();
  private announcement: string | undefined;
  /** since when what the hubs say of their pair is not what was seen of it (apart) */
  private apartSince = 0;
  private readonly said = new Set<string>();

  /**
   * @param first the address of the connection
   * @param hubs the other addresses the program was given
   * @param follows false: one address only, whatever the hub announces (a page: its requests go to its own origin)
   */
  constructor(first: HubAddress, hubs: string[], readonly follows: boolean) {
    this.current = first;
    this.given.set(addressKey(first), first);
    if (!follows) return;
    for (const text of hubs) {
      const address = parseAddress(text);
      if (address === undefined) {
        console.warn('[hub] an address of the list of hubs cannot be read: it is left out');
        continue;
      }
      const key = addressKey(address);
      if (!this.given.has(key)) this.given.set(key, address);
    }
  }

  /** the hub is one of a pair that elects its writer */
  get paired(): boolean {
    return this.term > 0;
  }

  /** there is another address to try */
  get several(): boolean {
    return this.all().length > 1;
  }

  /** the program gave several addresses: which one writes is asked before the first request */
  get givenSeveral(): boolean {
    return this.given.size > 1;
  }

  /** the addresses in use: the ones given first, then the ones the writer announced */
  all(): HubAddress[] {
    const out = Array.from(this.given.values());
    this.announced.forEach((address, key) => {
      if (!this.given.has(key)) out.push(address);
    });
    return out;
  }

  has(address: { protocol: string; url: string; port?: string | number }): boolean {
    const key = addressKey(address);
    return this.given.has(key) || this.announced.has(key);
  }

  /** the only address given: its requests go as they always did (redirections included) */
  get plain(): boolean {
    return this.given.size === 1 && this.given.has(addressKey(this.current));
  }

  /** what an answer says of the pair; from: the hub that answered. ok: a hub that writes answered it */
  learn(answer: any, ok: boolean): void {
    const term = Number(headerOf(answer, 'x-spinal-term'));
    if (Number.isSafeInteger(term) && term > this.term) this.term = term;
    // only the hub that writes completes the list: a hub that does not may be an old one, or not of the pair
    if (!ok || !this.follows) return;
    const hubs = headerOf(answer, 'x-spinal-hubs');
    if (hubs === undefined || hubs === this.announcement) return;
    this.announcement = hubs;
    this.announced.clear();
    for (const text of hubs.split(',')) {
      const address = parseAddress(text.trim());
      if (address === undefined) continue;
      if (this.current.protocol === 'https:' && address.protocol !== 'https:') {
        this.sayOnce(
          `${addressText(address)}, announced by the hub, is not used: this connection is in https and that address is not. Give the https addresses of the hubs (spinalCore.connect, SPINAL_HUBS)`
        );
        continue;
      }
      this.announced.set(addressKey(address), address);
    }
  }

  private sayOnce(text: string): void {
    if (this.said.has(text)) return;
    this.said.add(text);
    console.warn(`[hub] ${text}`);
  }

  /** a hub that does not write names one: an address that is not of the list gets nothing */
  private named(look: HubLook): void {
    if (look.kind !== 'other' || !look.writer) return;
    const writer = parseAddress(look.writer);
    if (writer === undefined || this.has(writer)) return;
    this.sayOnce(
      `${addressText(look.address)} names ${addressText(writer)} as the hub that writes: it is not one of the hubs given to this program nor announced by the one it knew, nothing is sent there. Add it to the list (spinalCore.connect, SPINAL_HUBS)`
    );
  }

  /**
   * asks a hub whether it writes: a GET without session nor credentials, which changes nothing and logs nothing.
   * axios: an instance that adds none (HubConnection)
   */
  async look(axios: AxiosInstance, address: HubAddress, path: string, timeout: number, signal?: AbortSignal, term = this.term): Promise<HubLook> {
    const look: HubLook = { address, kind: 'none', term: 0 };
    let answer: any;
    try {
      answer = await axios.get(`${addressText(address)}${path}`, {
        timeout,
        signal,
        maxRedirects: 0,
        responseType: 'text',
        validateStatus: () => true,
        headers: term > 0 ? { 'X-Spinal-Term': String(term) } : {},
      });
    } catch (error) {
      look.error = error;
      return look;
    }
    look.term = Number(headerOf(answer, 'x-spinal-term')) || 0;
    if (answer.status === 503 && (headerOf(answer, 'x-spinal-role') !== undefined || headerOf(answer, 'x-spinal-error') !== undefined)) {
      look.kind = 'other';
      look.writer = headerOf(answer, 'x-spinal-writer');
    } else if (look.term > 0) look.kind = 'writer';
    else if (answer.status < 500 && !(answer.status >= 300 && answer.status < 400)) look.kind = 'plain';
    return look;
  }

  /**
   * The hub that writes, asked to all of them at once: the highest term, never a term lower than one seen; the one in
   * use first when several answer for it (one hub behind two addresses). Hubs that name no pair (one hub only, or
   * replicated by hand): the one in use, else the first given that answers. apart: see apartFrom
   */
  async writer(axios: AxiosInstance, path: string, timeout: number, apart: number, signal?: AbortSignal): Promise<HubAddress | undefined> {
    const looks = await Promise.all(this.all().map((address) => this.look(axios, address, path, timeout, signal)));
    let found: HubLook | undefined;
    const current = addressKey(this.current);
    for (const look of looks) {
      this.named(look);
      if (look.kind !== 'writer' || look.term < this.term) continue;
      if (found === undefined || look.term > found.term || (look.term === found.term && addressKey(look.address) === current)) found = look;
    }
    if (found !== undefined) {
      this.apartSince = 0;
      this.term = found.term;
      return found.address;
    }
    if (this.paired) return this.apartFrom(looks, apart, (address) => this.look(axios, address, path, timeout, signal, 0));
    if (looks.some((look) => look.kind === 'other')) return undefined;
    const plain = looks.filter((look) => look.kind === 'plain');
    return (plain.find((look) => addressKey(look.address) === current) || plain[0])?.address;
  }

  /**
   * No hub writes for the pair seen so far. A pair that changes its writer looks like this for some seconds, one that
   * is no more for ever. After a while:
   * - the hub in use answers as one without a pair, and none of the others says it is of one: it was started again
   *   alone, the program goes on with it
   * - every hub of the list answers, all of them for a term below the one seen: their pair was made again from the
   *   start. The one that writes is taken, three times later. A former writer that wakes up is not: it writes for a
   *   term below too, but the hub that took over from it knows the newer one, or gives no answer, and then none is taken
   */
  private async apartFrom(looks: HubLook[], after: number, ask: (address: HubAddress) => Promise<HubLook>): Promise<HubAddress | undefined> {
    const current = addressKey(this.current);
    const alone = looks.find((look) => look.kind === 'plain' && addressKey(look.address) === current);
    const none = !looks.some((look) => look.kind === 'other' || look.kind === 'writer');
    const lower = !none && looks.every((look) => (look.kind === 'other' || look.kind === 'writer') && look.term > 0 && look.term < this.term);
    if (!(alone !== undefined && none) && !lower) {
      this.apartSince = 0;
      return undefined;
    }
    const now = Date.now();
    if (this.apartSince === 0) this.apartSince = now;
    if (now - this.apartSince < (lower ? 3 * after : after)) return undefined;
    if (lower) {
      // (asked without the term seen: with it, a hub of a term below answers that it does not write)
      const again = await Promise.all(looks.map((look) => ask(look.address)));
      const writers = again.filter((look) => look.kind === 'writer');
      if (writers.length !== 1 || !again.every((look) => look.kind !== 'none' && look.kind !== 'plain' && look.term > 0 && look.term <= writers[0].term)) return undefined;
      console.warn(
        `[hub] the pair of ${addressText(this.current)} was made again: every hub answers for term ${writers[0].term} at most, ${this.term} was seen. Going on with ${addressText(writers[0].address)}, which writes`
      );
      this.term = writers[0].term;
      this.apartSince = 0;
      return writers[0].address;
    }
    console.warn(
      `[hub] ${addressText(this.current)} answers without a pair since ${Math.round((now - this.apartSince) / 1000)} s, and no other hub of the list answers for the one it was in (term ${this.term}): the pair was taken apart. Going on with this hub alone`
    );
    this.term = 0;
    this.apartSince = 0;
    this.announced.clear();
    this.announcement = undefined;
    return alone!.address;
  }
}
