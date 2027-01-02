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

/** what a request added to a value */
interface Added {
  added: number;
  /** which request with changes it was (HubConnection.batches), and when it left, then when it was answered (ms) */
  batch: number;
  at: number;
  /** the value of the hub before it, and the one it answered with (undefined: it did not answer) */
  before: number;
  after?: number;
}

/**
 * what a hub lacks: missing, for sure; doubts, what was added in requests without an answer, when its value does not tell.
 * ran: the requests without an answer its value shows that it ran
 */
export interface Lacks {
  missing: number;
  doubts: { added: number; batch: number }[];
  ran: number[];
}

/** what a hub that is killed loses was answered less than that long before the last answer (ms): it writes every 500 ms */
const LOST_AT_MOST = 3000;

const sum = (some: Added[]): number => some.reduce((total, { added }) => total + added, 0);

/**
 * The value of the hub is this one. The hub adds in decimal (0.2 + 0.1 is 0.3), a program in binary
 * (0.30000000000000004): they differ by the last digits, never by a part of what was added that counts
 */
export function isSum(theirs: number | undefined, value: number, added: number): boolean {
  if (theirs === value) return true;
  const most = Math.max(Math.abs(value), Math.abs(value - added), Math.abs(added));
  return Math.abs(theirs - value) <= Math.min(Math.abs(added) / 1000, most * 1e-12);
}

/**
 * What this program added to a value lately (Val.add), and the values the hub had: what tells, after a restart, what the
 * hub lacks of it. The whole value of here, sent again, went over what the other programs had added.
 */
export class OwnAdds {
  private readonly list: Added[] = [];
  /** the last value of the hub, without what it did not answer */
  private last: number;
  /** the lowest and the highest one of the hub since the first addition */
  private low: number;
  private high: number;
  /** another program made it larger, or smaller */
  private rose = false;
  private fell = false;
  /** the hub restarted, and its value is not known since: what was answered after that (ms) may be lost */
  private lostSince?: number;
  /** what was noted before the hub gave an older value of here, until it is known whether that one only came late */
  private before?: { last: number; low: number; high: number; rose: boolean; fell: boolean };

  /** value: the one of the hub before the first addition; setAt: when this program wrote it whole before, if it did lately */
  constructor(
    value: number,
    private setAt?: number
  ) {
    this.last = this.low = this.high = value;
  }

  /** a request leaves */
  leave(added: number, batch: number, at: number): void {
    this.list.push({ added, batch, at, before: this.last });
  }

  /** the value the hub has now. own: one this program had, maybe an older one in an answer that comes late */
  moved(value: number, own: boolean): void {
    if (this.before !== undefined && this.before.last === value) return this.putBack(value);
    if (!own) this.before = undefined;
    else if (this.before === undefined) this.before = { last: this.last, low: this.low, high: this.high, rose: this.rose, fell: this.fell };
    if (value > this.last) this.rose = true;
    else if (value < this.last) this.fell = true;
    this.keep(value);
  }

  /**
   * the value the hub gave was an older one of here, in an answer that came late: this one is put back over it. No other
   * program made it smaller, then larger
   */
  putBack(value: number): void {
    if (this.before === undefined) return;
    if (this.before.last === value) Object.assign(this, this.before);
    else this.keep(value);
    this.before = undefined;
  }

  private keep(value: number): void {
    this.last = value;
    if (value < this.low) this.low = value;
    if (value > this.high) this.high = value;
  }

  /** the hub answers a request: it had this value just after it */
  answered(batch: number, value: number, now: number): void {
    const one = this.list.find((other) => other.batch === batch);
    if (one === undefined || one.after !== undefined) return;
    one.after = value;
    one.at = now;
    this.lostSince = undefined;
    const { before } = this;
    this.before = undefined;
    // (added to the value of before the older one: that one only came late)
    if (before !== undefined && isSum(value, before.last + one.added, one.added) && !isSum(value, one.before + one.added, one.added)) {
      Object.assign(this, before);
      one.before = before.last;
    }
    const mine = one.before + one.added;
    if (!isSum(value, mine, one.added)) {
      if (value > mine) this.rose = true;
      else this.fell = true;
    }
    this.keep(value);
    // (what was answered before is in its database)
    const old = this.list.findIndex(({ after, at }) => after === undefined || at >= now - LOST_AT_MOST);
    if (old > 0) this.list.splice(0, old);
    if (this.setAt !== undefined && this.setAt < now - LOST_AT_MOST) this.setAt = undefined;
  }

  /**
   * The value waits for the one of a hub that restarted: what it answered since (ms) may be lost. It may restart again before
   * it gives it, and answer other things meanwhile: the first time counts
   */
  held(since: number): void {
    if (this.lostSince === undefined) this.lostSince = since;
  }

  /** a request without its answer */
  waits(): boolean {
    return this.list.some(({ after }) => after === undefined);
  }

  /** no other program changed it since the first addition */
  alone(): boolean {
    return !this.rose && !this.fell;
  }

  /** what has no answer (batch: in that request) is made again by something else, or never */
  drop(batch?: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].after === undefined && (batch === undefined || this.list[i].batch === batch)) this.list.splice(i, 1);
    }
  }

  /** the hub starts from this value: nothing of before is to be made again */
  restarted(value: number): OwnAdds {
    const next = new OwnAdds(value);
    next.rose = this.rose;
    next.fell = this.fell;
    return next;
  }

  /** before: the notes of another connection on the same value, begun earlier */
  follow(before: OwnAdds): void {
    const here = new Set(this.list.map(({ batch }) => batch));
    this.list.unshift(...before.list.filter(({ batch }) => !here.has(batch)));
    this.low = Math.min(this.low, before.low);
    this.high = Math.max(this.high, before.high);
    this.rose = this.rose || before.rose;
    this.fell = this.fell || before.fell;
    if (this.setAt === undefined) this.setAt = before.setAt;
    if (before.lostSince !== undefined) this.lostSince = Math.min(before.lostSince, this.lostSince ?? Infinity);
  }

  /**
   * What the hub that comes back with this value (theirs) lacks. What was answered before last (ms), or before the first
   * restart it waits for (held), is in its database; known: theirs is a state this program had; notRun: that request never
   * reached the hub. No other program changed the value lately: it is one it had here. Else it proves less: one of them may
   * have added as much, or taken out some. What was answered is then taken as there, unless every change went one way and
   * its value is behind what it was: it was killed. undefined: the hub lost the value this program wrote whole before
   */
  lacks(theirs: number, last: number, known: boolean, notRun: (batch: number) => boolean): Lacks | undefined {
    const since = Math.min(last, this.lostSince ?? last);
    const waiting = this.list.filter(({ after }) => after === undefined);
    const answered = this.list.filter(({ after, at }) => after !== undefined && at >= since);
    const lately = answered.concat(waiting);
    const unit = lately.reduce((most, { added }) => Math.max(most, Math.abs(added)), 0);
    const is = (value: number): boolean => isSum(theirs, value, unit);
    const needs = (some: Added[], doubts: Added[] = [], ran: Added[] = []): Lacks => ({ missing: sum(some), doubts, ran: ran.map(({ batch }) => batch) });
    const never = waiting.filter(({ batch }) => notRun(batch));
    const maybe = waiting.filter(({ batch }) => !notRun(batch));
    const ran = this.last + sum(waiting);
    if (this.alone()) {
      // (the last state first: a value that goes up and down was the same twice)
      // (a small addition beside a large one: both may be near enough)
      if (waiting.length > 0 && is(ran) && Math.abs(theirs - ran) <= Math.abs(theirs - this.last)) return needs(never, [], maybe);
      if (is(this.last)) return needs(waiting);
      for (let i = answered.length - 1; i >= 0; i--) if (is(answered[i].before)) return needs(answered.slice(i).concat(waiting));
    }
    // 1: each change seen made it larger, -1: smaller, 0: both
    const way = !this.fell && lately.every(({ added }) => added > 0) ? 1 : !this.rose && lately.every(({ added }) => added < 0) ? -1 : 0;
    const behind = (value: number): boolean => way * (value - theirs) > 0 && !is(value);
    const older = way === 0 ? theirs < this.low || theirs > this.high : behind(way > 0 ? this.low : this.high);
    if (this.setAt !== undefined && this.setAt >= since && known && (older || this.alone())) return undefined;
    if (way !== 0 && !behind(this.last) && behind(ran)) return needs(waiting);
    if (way !== 0 && answered.length > 0 && behind(this.last) && !behind(answered[0].before)) {
      return needs(answered.filter(({ after }) => behind(after)).concat(waiting));
    }
    return needs(never, maybe);
  }
}
