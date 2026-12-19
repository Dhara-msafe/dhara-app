/**
 * safetyStrip.ts — 18 Dec 2026, voice safety.
 * State of the small strip shown after the safety phrase:
 *   "Alert sent to N people · I'm safe · Call 112"
 * Pure store (no React), so the trigger, the strip and tests share it.
 * It never holds the phrase or anything she said.
 */

export type StripStatus =
  | 'hidden'
  | 'sending'        // phrase heard, alert on its way
  | 'sent'           // circle alerted (sent >= 1)
  | 'nobody'         // sent, but nobody could be reached
  | 'already'        // an alert went out under a minute ago
  | 'failed'         // could not send (signal, server)
  | 'guest'          // not signed in: recording + Call 112 only
  | 'clearing'       // "I'm safe" on its way
  | 'cleared'        // circle told she is safe
  | 'clear_failed';

export interface StripState {
  status: StripStatus;
  sent: number;
  alertAt: string | null;   // ISO time the alert was sent (for "I'm safe")
  evidenceStarted: boolean;
  shownAt: number;
}

/** The strip hides itself after 30 minutes if she does nothing. */
export const STRIP_TTL_MS = 30 * 60 * 1000;

const HIDDEN: StripState = { status: 'hidden', sent: 0, alertAt: null, evidenceStarted: false, shownAt: 0 };
let state: StripState = HIDDEN;
const fns = new Set<(s: StripState) => void>();

export function getStrip(): StripState { return state; }
export function setStrip(patch: Partial<StripState>): void {
  state = { ...state, ...patch, shownAt: patch.status && patch.status !== state.status ? Date.now() : state.shownAt || Date.now() };
  if (state.status === 'hidden') state = HIDDEN;
  fns.forEach((fn) => { try { fn(state); } catch {} });
}
export function hideStrip(): void { setStrip({ status: 'hidden' }); }
export function subscribeStrip(fn: (s: StripState) => void): () => void {
  fns.add(fn);
  return () => { fns.delete(fn); };
}
export function _resetStripForTests(): void { state = HIDDEN; fns.clear(); }

/** Plain words for each state (English; the strip is short on purpose). */
export function stripText(s: StripState): string {
  switch (s.status) {
    case 'sending': return 'Sending alert…';
    case 'sent': return `Alert sent to ${s.sent} ${s.sent === 1 ? 'person' : 'people'}`;
    case 'nobody': return 'Alert not delivered to anyone';
    case 'already': return 'Alert already sent';
    case 'failed': return 'Alert not sent';
    case 'guest': return s.evidenceStarted ? 'Recording started' : 'Sign in to alert your circle';
    case 'clearing': return 'Telling your circle you are safe…';
    case 'cleared': return 'Your circle was told you are safe';
    case 'clear_failed': return 'Could not tell your circle';
    default: return '';
  }
}

/** Which buttons the strip offers in each state. */
export function stripActions(s: StripState): { safe: boolean; retry: boolean; call112: boolean } {
  switch (s.status) {
    case 'sent': case 'already': return { safe: true, retry: false, call112: true };
    case 'nobody': case 'failed': return { safe: false, retry: true, call112: true };
    case 'clear_failed': return { safe: true, retry: false, call112: true };
    case 'guest': case 'sending': return { safe: false, retry: false, call112: true };
    case 'clearing': case 'cleared': return { safe: false, retry: false, call112: false };
    default: return { safe: false, retry: false, call112: false };
  }
}
