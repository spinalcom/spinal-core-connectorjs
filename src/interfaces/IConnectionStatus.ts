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
 * - closed       : the connection gave up (see FileSystem.onConnectionError)
 *                  or was closed
 */
export type ConnectionState =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'reconnecting'
  | 'resyncing'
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
    /** 'session': a new session after the hub lost the previous one ; 'websocket': the WebSocket closed (a push may be lost) */
    after?: 'session' | 'websocket';
  } | null;
  /** what carries the pushes of the hub : the WebSocket (SpinalHub 4.6 alpha, --websocket on) or the long poll */
  channel: 'websocket' | 'long poll';
  /** WebSocket channels opened (the hub took the session), and closed */
  websockets: { opened: number; closed: number };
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
