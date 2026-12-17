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

export type LiveTextInput = {
  startDistM: number;
  leftM: number;
  /** Smoothed speed in m/s, or null while unknown / standing still. */
  speedMps: number | null;
  arrivalRadiusM: number;
};

export function liveNotificationText(i: LiveTextInput): { title: string; body: string; done: number } {
  const span = Math.max(i.startDistM - i.arrivalRadiusM, 1);
  const done = i.leftM <= i.arrivalRadiusM ? 1 : (i.startDistM - i.leftM) / span;
  const near = i.leftM <= i.arrivalRadiusM;
  const eta = !near && i.speedMps && i.speedMps > 0.4 ? minutesText(i.leftM / i.speedMps) : '';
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
