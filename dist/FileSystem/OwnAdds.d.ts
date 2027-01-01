/**
 * what a hub lacks: missing, for sure; doubts, what was added in requests without an answer, when its value does not tell.
 * ran: the requests without an answer its value shows that it ran
 */
export interface Lacks {
    missing: number;
    doubts: {
        added: number;
        batch: number;
    }[];
    ran: number[];
}
/**
 * The value of the hub is this one. The hub adds in decimal (0.2 + 0.1 is 0.3), a program in binary
 * (0.30000000000000004): they differ by the last digits, never by a part of what was added that counts
 */
export declare function isSum(theirs: number | undefined, value: number, added: number): boolean;
/**
 * What this program added to a value lately (Val.add), and the values the hub had: what tells, after a restart, what the
 * hub lacks of it. The whole value of here, sent again, went over what the other programs had added.
 */
export declare class OwnAdds {
    private setAt?;
    private readonly list;
    /** the last value of the hub, without what it did not answer */
    private last;
    /** the lowest and the highest one of the hub since the first addition */
    private low;
    private high;
    /** another program made it larger, or smaller */
    private rose;
    private fell;
    /** the hub restarted, and its value is not known since: what was answered after that (ms) may be lost */
    private lostSince?;
    /** what was noted before the hub gave an older value of here, until it is known whether that one only came late */
    private before?;
    /** value: the one of the hub before the first addition; setAt: when this program wrote it whole before, if it did lately */
    constructor(value: number, setAt?: number);
    /** a request leaves */
    leave(added: number, batch: number, at: number): void;
    /** the value the hub has now. own: one this program had, maybe an older one in an answer that comes late */
    moved(value: number, own: boolean): void;
    /**
     * the value the hub gave was an older one of here, in an answer that came late: this one is put back over it. No other
     * program made it smaller, then larger
     */
    putBack(value: number): void;
    private keep;
    /** the hub answers a request: it had this value just after it */
    answered(batch: number, value: number, now: number): void;
    /**
     * The value waits for the one of a hub that restarted: what it answered since (ms) may be lost. It may restart again before
     * it gives it, and answer other things meanwhile: the first time counts
     */
    held(since: number): void;
    /** a request without its answer */
    waits(): boolean;
    /** no other program changed it since the first addition */
    alone(): boolean;
    /** what has no answer (batch: in that request) is made again by something else, or never */
    drop(batch?: number): void;
    /** the hub starts from this value: nothing of before is to be made again */
    restarted(value: number): OwnAdds;
    /** before: the notes of another connection on the same value, begun earlier */
    follow(before: OwnAdds): void;
    /**
     * What the hub that comes back with this value (theirs) lacks. What was answered before last (ms), or before the first
     * restart it waits for (held), is in its database; known: theirs is a state this program had; notRun: that request never
     * reached the hub. No other program changed the value lately: it is one it had here. Else it proves less: one of them may
     * have added as much, or taken out some. What was answered is then taken as there, unless every change went one way and
     * its value is behind what it was: it was killed. undefined: the hub lost the value this program wrote whole before
     */
    lacks(theirs: number, last: number, known: boolean, notRun: (batch: number) => boolean): Lacks | undefined;
}
