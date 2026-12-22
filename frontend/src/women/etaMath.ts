/**
 * Arrival-time math shared by the Head Out screen, the guardian page and the
 * pinned trip notification (moved out of liveTracking.ts 22 Dec 2026 so the
 * background task can use it). Pure: no React, no native modules.
 */
import { haversineMeters } from '../utils/mapValidation';

export type EtaRoute = { durationSeconds: number; fromLat: number; fromLng: number };

/**
 * Seconds to arrival now. `route.durationSeconds` was the route service's
 * estimate when she stood at (fromLat, fromLng); scale it by the share of the
 * straight-line distance to the destination that is left. Clamped so a
 * detour can at most double the estimate, and never below zero.
 */
export function etaSecondsNow(
  route: EtaRoute,
  curLat: number, curLng: number,
  destLat: number, destLng: number,
): number | null {
  if (!Number.isFinite(route.durationSeconds) || route.durationSeconds < 0) return null;
  if (![route.fromLat, route.fromLng, curLat, curLng, destLat, destLng].every(Number.isFinite)) {
    return route.durationSeconds;
  }
  const startDist = haversineMeters(route.fromLat, route.fromLng, destLat, destLng);
  const nowDist = haversineMeters(curLat, curLng, destLat, destLng);
  if (startDist < 1) return 0;
  const share = Math.min(2, Math.max(0, nowDist / startDist));
  return Math.round(route.durationSeconds * share);
}

// The route service's time is only right if she moves at the pace it
// expected. So the app also watches how fast she is really closing in on the
// destination over the last few minutes, and blends the two. Stuck at a
// signal: the time goes up. Moving faster than planned: it goes down.
// No extra Google requests: it uses only her own positions.

export type PaceSample = { t: number; d: number };   // time (ms), metres left (straight line)

export const PACE_WINDOW_MS = 4 * 60 * 1000;   // look back this far
export const PACE_MIN_SPAN_MS = 90 * 1000;     // need this much history first

/**
 * Seconds to arrival, adjusted for her real pace.
 *  planEta      the route-based estimate (etaSecondsNow), seconds
 *  plannedSpeed metres-per-second toward the destination the route assumed
 *               (straight-line start distance / route duration)
 *  samples      recent {t, d} readings, oldest first, last one = now
 * Returns planEta until there is enough history. Kept between 0.5x and 3x
 * the plan so one odd reading can never show something absurd.
 */
export function etaWithPace(planEta: number, plannedSpeed: number, samples: PaceSample[]): number {
  if (!Number.isFinite(planEta) || planEta <= 0 || samples.length < 2) return planEta;
  if (!Number.isFinite(plannedSpeed) || plannedSpeed <= 0) return planEta;
  const last = samples[samples.length - 1];
  const first = samples.find(s => last.t - s.t <= PACE_WINDOW_MS) ?? samples[0];
  const span = last.t - first.t;
  if (span < PACE_MIN_SPAN_MS) return planEta;
  const observed = Math.max(0, (first.d - last.d) / (span / 1000));   // m/s closing in
  // Half her real pace, half the plan: steady, but it reacts to a long stop.
  const blended = Math.max(0.25 * plannedSpeed, 0.5 * plannedSpeed + 0.5 * observed);
  const paced = last.d / blended;
  return Math.round(Math.min(3 * planEta, Math.max(0.5 * planEta, paced)));
}

/**
 * 22 Dec 2026 (test report: "6 km to go · about 3 hr 33 min", then 44 min a
 * minute later): the trip notification used only her last few seconds of
 * speed, so a stop in traffic sent the time sky-high. It now uses the same
 * route time + real pace as the screen. Keeps `samples` (oldest first) and
 * returns seconds, or null when there is no route time to go on.
 */
export function tripEtaSeconds(
  route: EtaRoute | null | undefined,
  samples: PaceSample[],
  curLat: number, curLng: number, destLat: number, destLng: number,
): number | null {
  if (!route || !(route.durationSeconds > 0)) return null;
  const plan = etaSecondsNow(route, curLat, curLng, destLat, destLng);
  if (plan == null) return null;
  const startD = Number.isFinite(route.fromLat) && Number.isFinite(route.fromLng)
    ? haversineMeters(route.fromLat, route.fromLng, destLat, destLng) : 0;
  const plannedSpeed = startD > 0 ? startD / route.durationSeconds : 0;
  return etaWithPace(plan, plannedSpeed, samples);
}

/** Adds a {t, d} reading at most every 5 s and drops ones older than the window. */
export function pushPaceSample(samples: PaceSample[], t: number, d: number): PaceSample[] {
  const out = samples.filter(s => t - s.t <= PACE_WINDOW_MS + 60_000);
  if (!out.length || t - out[out.length - 1].t >= 5000) out.push({ t, d });
  return out;
}
