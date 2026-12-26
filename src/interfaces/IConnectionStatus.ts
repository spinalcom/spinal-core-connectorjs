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
 * - connecting   : the first session is not open yet
 * - connected    : the hub answers and knows the session
 * - disconnected : the hub does not answer, the session may still be valid
 * - reconnecting : the hub no longer knows the session (it restarted), a new
 *                  one is being opened
 * - resyncing    : the new session is open, the models in memory are being
 *                  loaded back so that the hub sends their changes again
 * - refused      : the hub answers but refuses the credentials (wrong
 *                  password, unknown user): not a network problem. Tried
 *                  again with a growing wait (login_retry_delay up to
 *                  login_retry_max_delay), the password may be changed back
 * - closed       : the connection gave up (see FileSystem.onConnectionError)
 *                  or was closed
 */
export type ConnectionState =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'reconnecting'
  | 'resyncing'
  | 'refused'
  | 'closed';

export interface IConnectionStatus {
  state: ConnectionState;
  /** when the connection entered this state (ms timestamp) */
  since: number;
  /** the url of the hub, without the credentials */
  hub: string;
  /** times the hub stopped answering or dropped the session */
  disconnections: number;
  /** sessions opened, the first one included */
  sessionsOpened: number;
  lastError: { at: number; message: string } | null;
  lastResync: {
    at: number;
    durationMs: number;
    /** models loaded back, each with everything it holds */
    reloaded: number;
    /** models in memory the hub does not know anymore */
    missing: number;
    /** FileSystem.resync_hashes 'check': what loading only the branches that differ would have done */
    check?: IResyncCheck;
  } | null;
  /** the hubs the connection may use: the ones given, and the ones of its pair the hub that writes announces */
  hubs?: string[];
  /** the term of the hub that writes in its pair (it grows at each change of writer), 0: a hub without a pair */
  term?: number;
  /** times the connection went on with another hub of the pair */
  switches?: number;
  /** what the last hub that took over had of the last requests that changed something, null: none did */
  lastSwitch?: {
    at: number;
    hub: string;
    /** the hub had them */
    made: number;
    /** it did not: made again */
    lost: number;
    /** it cannot be told (an account with limited rights): compared with the state of the hub */
    unknown: number;
    /** models created again */
    created: number;
  } | null;
}

/**
 * The resync hashes (FileSystem.resync_hashes). 'check': the models are loaded back in full, as without them, and
 * compared with what the hub said it had the same. 'on': the hub did not send the branches it had the same.
 */
export interface IResyncCheck {
  mode: 'check' | 'on';
  /** models walked (the roots loaded back and everything they hold) */
  models: number;
  /** of them, those the hub had the same: not sent ('on'), or would not have been ('check') */
  wouldSkip: number;
  /** branch hashes sent */
  branches: number;
  /** ms spent hashing */
  hashMs: number;
  /** 'check': models the hub had the same that the full load changed, the hash missed a difference (must stay 0) */
  misses: number;
  /** the same, but another client changed them meanwhile (pushed): not a fault */
  changedByOthers: number;
  /** the same, but this program changed them meanwhile: not a fault */
  changedHere: number;
  /** loads without the answer of the hub (a hub without the hashes, or answers in JavaScript) */
  noVerdict: number;
  /** the first misses: id, type */
  examples: { id: number; type: string }[];
}
