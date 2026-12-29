/**
 * What she tapped while there was no signal (23 Dec 2026).
 *
 * "I'm safe", "Yes, send help" and "I'm okay" on the trip card used to be
 * tried once (or three times in 9 seconds) and then dropped, so she had to
 * open DHARA again. Now the tap is kept on the phone and sent by the pocket
 * service as soon as the server can be reached.
 *
 * One answer at a time; the newest wins, except that "I'm okay" never
 * replaces a waiting "I'm safe" or "help". Pure functions only.
 */
export type PendingKind = 'safe' | 'im_safe' | 'help' | 'fine';
// 'safe' ends the journey ("I've arrived", "End journey"). 'im_safe' (29 Dec
// 2026) is "I'm safe" during a journey: her circle is told, the journey goes on.
export interface PendingAnswer {
  journeyToken: string;
  kind: PendingKind;
  /** 'arrived' = her circle gets "arrived safely". Only for kind 'safe'. */
  reason?: 'arrived' | null;
  at: number;
}

/** "I'm okay" answers one question, so an old one is dropped. "I'm safe" and
 *  help stand until they are sent or she taps something else. */
const FINE_MAX_AGE_MS = 10 * 60_000;

export function mergePending(prev: PendingAnswer | null, next: PendingAnswer): PendingAnswer {
  if (next.kind === 'fine' && prev && prev.journeyToken === next.journeyToken && prev.kind !== 'fine') return prev;
  // A journey she has ended stays ended; "I'm safe" adds nothing to it.
  if (next.kind === 'im_safe' && prev?.kind === 'safe' && prev.journeyToken === next.journeyToken) return prev;
  return next;
}

export function pendingFor(p: PendingAnswer | null, journeyToken: string, nowMs: number): PendingAnswer | null {
  if (!p || p.journeyToken !== journeyToken) return null;
  return p.kind === 'fine' && nowMs - p.at > FINE_MAX_AGE_MS ? null : p;
}

export const PENDING_TEXT: Record<PendingKind, { title: string; body: string }> = {
  safe: {
    title: "Marked safe on this phone. Waiting for signal",
    body: "Your circle hasn't been told yet. DHARA will tell them by itself as soon as you're back online.",
  },
  im_safe: {
    title: 'No signal. Your answer is waiting to send',
    body: "Your circle hasn't been told yet. DHARA will tell them by itself as soon as you're back online.",
  },
  help: {
    title: 'No signal: help NOT sent yet. Call 112',
    body: "DHARA keeps trying and will send it as soon as you're back online.",
  },
  fine: {
    title: 'No signal. Your answer is waiting to send',
    body: "DHARA will send it as soon as you're back online. Until then your circle may be told.",
  },
};
