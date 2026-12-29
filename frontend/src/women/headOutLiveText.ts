/**
 * Head Out pinned "live trip" notification text (17 Dec 2026, Callistus:
 * "like Uber, a location moving from one point to the end point"). Pure,
 * unit-tested; posted by headOutJourneyAlerts.ts from the background task.
 * Lock-screen safe: distance and time only, never a place name.
 */
export const LIVE_BAR_CELLS = 14;

/** ●━━━━━━○────── style progress line. `done` is 0..1. */
export function progressLine(done: number, cells = LIVE_BAR_CELLS): string {
  const d = Math.max(0, Math.min(1, Number.isFinite(done) ? done : 0));
  const filled = Math.round(d * cells);
  return '●' + '━'.repeat(filled) + '○' + '─'.repeat(cells - filled) + '⚑';
}

export function distanceText(m: number): string {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m to go`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km to go`;
}

export function minutesText(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return '';
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `about ${m} min` : `about ${Math.floor(m / 60)} hr ${m % 60} min`;
}

/** Below this speed (m/s) and with no route time, no time is shown. */
export const MIN_SPEED_FOR_TIME_MPS = 0.8;

export type LiveTextInput = {
  startDistM: number;
  leftM: number;
  /** Smoothed speed in m/s, or null while unknown / standing still. */
  speedMps: number | null;
  arrivalRadiusM: number;
  /** 22 Dec 2026: seconds left from the route time + real pace (etaMath
   *  tripEtaSeconds). When given, used instead of the speed guess. */
  etaSec?: number | null;
};

export function liveNotificationText(i: LiveTextInput): { title: string; body: string; done: number } {
  const span = Math.max(i.startDistM - i.arrivalRadiusM, 1);
  const done = i.leftM <= i.arrivalRadiusM ? 1 : (i.startDistM - i.leftM) / span;
  const near = i.leftM <= i.arrivalRadiusM;
  // Route time when known; otherwise her speed, but only while she is
  // really moving (a crawl in traffic must not show "about 3 hr 33 min").
  const eta = near ? ''
    : i.etaSec != null && Number.isFinite(i.etaSec) ? minutesText(i.etaSec)
    : i.speedMps && i.speedMps >= MIN_SPEED_FOR_TIME_MPS ? minutesText(i.leftM / i.speedMps) : '';
  const parts = [near ? 'You are at your destination' : distanceText(i.leftM), eta].filter(Boolean);
  return {
    title: 'Head Out · sharing your live location',
    body: `${progressLine(done)}\n${parts.join(' · ')}`,
    done: Math.max(0, Math.min(1, done)),
  };
}

/** Exponential smoothing of speed between two fixes (m/s). */
export function nextSpeed(prev: number | null, metres: number, seconds: number): number | null {
  if (!(seconds > 0) || !Number.isFinite(metres)) return prev;
  const v = Math.min(metres / seconds, 40);       // ignore GPS jumps (> 144 km/h)
  return prev == null ? v : prev * 0.7 + v * 0.3;
}

/** Only re-post when something she would see has changed (no flicker). */
export function sameText(a: { body: string } | null, b: { body: string }): boolean {
  return !!a && a.body === b.body;
}

// ── Check-in stage (20 Dec 2026, Callistus) ─────────────────────────────────
// Phone in the pocket, in a hurry: after she reaches the destination the
// pinned notification keeps an "I'm safe" button in front of her until the
// check-in time, and says plainly when that time has passed.
// 29 Dec 2026 (Callistus): "I'm safe" checks in and the journey goes on;
// "I've arrived" is what ends it, so arrival asks for that one.

/** "11:19 PM" on this phone's clock. */
export function clockText(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? '0' : ''}${m} ${h < 12 ? 'AM' : 'PM'}`;
}

export type CheckinStage = { stage: 'soon' | 'arrived' | 'missed' | 'told'; title: string; body: string };

/** Pinned-notification text for the check-in part of the trip, or null while
 *  she is still on her way and the check-in time hasn't passed.
 *  20 Dec 2026 (Callistus, "clean, Uber style"): ONE trip notification that
 *  changes; arrival reads like a ride app's "You've arrived". */
export function checkinStageText(i: { near: boolean; dueAtMs: number | null | undefined; nowMs: number; autoNotify?: boolean; graceMin?: number; remindMin?: number; leftText?: string }): CheckinStage | null {
  const due = i.dueAtMs != null && Number.isFinite(i.dueAtMs) ? i.dueAtMs : null;
  if (due == null) return null;
  const tellAt = due + (i.graceMin ?? 2) * 60_000;
  if (i.nowMs >= due) {
    if (i.autoNotify === false) {
      return { stage: 'missed', title: "You haven't checked in", body: "Tap I'm safe when you're safe." };
    }
    if (i.nowMs >= tellAt) {
      return {
        stage: 'told',
        title: 'Your trusted circle was told',
        body: "They can see your live location. Tap I'm safe if you're okay.",
      };
    }
    return {
      stage: 'missed',
      title: "You haven't checked in",
      body: `Tap I'm safe, or your trusted circle is told at ${clockText(tellAt)}.`,
    };
  }
  if (i.near) {
    return {
      stage: 'arrived',
      title: "You've arrived ✓",
      body: `${progressLine(1)}\nTap I've arrived to tell your circle · check in by ${clockText(due)}`,
    };
  }
  // 22 Dec 2026 (test report #7: "asked are u safe but no option to click
  // I'm safe"): from the reminder time the trip card itself carries I'm safe,
  // even if she is just outside the arrival circle. Replaces the server's
  // button-less "Check-in in 5 minutes" push on phones that show this card.
  const remindMs = Math.max(1, i.remindMin ?? 5) * 60_000;
  if (i.nowMs >= due - remindMs) {
    return {
      stage: 'soon',
      title: `Check in by ${clockText(due)}`,
      body: `${i.leftText ? i.leftText + ' · ' : ''}Tap I'm safe when you're safe.`,
    };
  }
  return null;
}

/** The loud notification at the check-in time. */
export function deadlineAlertText(i: { dueAtMs: number; graceMin: number; autoNotify?: boolean }): { title: string; body: string } {
  return {
    title: "You haven't checked in",
    body: i.autoNotify === false
      ? "Tap I'm safe when you're safe."
      : `Tap I'm safe now, or your trusted circle is told at ${clockText(i.dueAtMs + i.graceMin * 60_000)}.`,
  };
}
