/**
 * Head Out "keep sharing when the phone is locked" (17 Dec 2026, Callistus:
 * "I want the location update to be running even when the app is closed or
 * the phone is locked"). Pure decision, unit-tested; the card that uses it is
 * KeepSharingCard.tsx.
 *
 * Android only. Background sharing needs BOTH:
 *  - location "Allow all the time" (else updates stop when the app closes);
 *  - the phone not pausing DHARA to save battery (Realme, Oppo, Xiaomi, Vivo,
 *    Samsung and others stop background apps unless battery is "Unrestricted").
 */
export type KeepSharingInput = {
  /** A Head Out journey is running on this phone. */
  journeyActive: boolean;
  /** Location "Allow all the time": granted / not yet / blocked (Settings only). */
  background: 'granted' | 'denied' | 'blocked' | 'unknown';
  /** true = the phone may pause DHARA in the background. null = unknown. */
  batteryOptimized: boolean | null;
  /** The background service is running now. */
  running: boolean;
  /** 21 Dec 2026: the last try to start the service failed. */
  startFailed?: boolean;
};

export type KeepSharingState =
  | 'hidden'        // no journey
  | 'ask_always'    // ask for "Allow all the time"
  | 'start'         // allowed but not running: start it now, no question
  | 'may_pause'     // running, but the phone may pause it: one small line, no question
  | 'on';           // all good

export function keepSharingState(i: KeepSharingInput): KeepSharingState {
  if (!i.journeyActive) return 'hidden';
  // 21 Dec 2026 (Callistus: "no live location when the app is in the
  // background"): the journey's foreground service needs only "While using
  // the app" when it is started from the open screen, so it is started
  // whatever "Allow all the time" says. "Allow all the time" is asked only
  // if the service could not start.
  if (!i.running) return i.startFailed && i.background !== 'granted' ? 'ask_always' : 'start';
  // Battery is asked on the first-run permissions screen only. Here we just
  // don't claim sharing stays on when the phone may pause it.
  if (i.batteryOptimized === true) return 'may_pause';
  return 'on';
}

export const KEEP_SHARING_COPY = {
  alwaysTitle: 'Keep sharing when your phone is locked',
  alwaysBody:
    'Right now your trusted circle only sees you move while DHARA is open. ' +
    'Set location to "Allow all the time" so your live location keeps updating when you close the app or lock your phone. ' +
    'DHARA uses it only during a Head Out journey, shows a notification the whole time, and stops when you tap "I\'ve arrived" or the journey ends.',
  alwaysHint: 'On the next screen, tap "Allow all the time".',
  alwaysButton: 'Allow all the time',
  alwaysBlockedHint: 'In Settings, tap Permissions > Location > "Allow all the time".',
  mayPause: 'Your phone may pause DHARA in the background, which freezes your live location',
  mayPauseFix: 'Fix',
  on: 'Live sharing stays on even if you close the app or lock your phone. A notification shows the whole time.',
  onlyOpen: 'Sharing works only while DHARA is open on your screen.',
} as const;
