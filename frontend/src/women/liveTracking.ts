/**
 * liveTracking.ts — small helpers for Uber-style live tracking (7 Dec 2026).
 *
 *  - etaSecondsNow: the arrival time between route checks. The route service
 *    is asked rarely (cost-saving design), so the time it gave is scaled by
 *    how much of the straight-line distance is left since it was fetched.
 *  - thinPolyline: keeps a saved route line under the server's point limit.
 *  - useSmoothPosition: glides a map dot from its old position to a new one
 *    instead of jumping, like a ride-hailing app.
 *
 * Used by the traveller's active journey screen and the trusted person's
 * guardian page. No network, no Google calls.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { haversineMeters } from '@/src/utils/mapValidation';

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

/** At most `max` points, always keeping the first and last. */
export function thinPolyline(points: [number, number][], max: number): [number, number][] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]);
  return out;
}

// 18 Dec 2026: glide across almost the whole 4 s update gap, at an even
// speed, so the dot keeps moving like a ride-hailing app's car.
const GLIDE_MS = 3500;
const GLIDE_STEP_MS = 50;

/**
 * Returns a position that glides from the previous value to the new one over
 * GLIDE_MS (about one update gap). A jump of more than 2 km (a first fix, or a GPS glitch) is
 * shown at once rather than animated across the map.
 */
export function useSmoothPosition(lat: number | null, lng: number | null): { lat: number | null; lng: number | null } {
  const [pos, setPos] = useState<{ lat: number | null; lng: number | null }>({ lat, lng });
  // Phone apps: the native map already glides its marker (Android
  // animateMarkerToCoordinate in ActiveJourneyMap). Feeding it 20 steps a
  // second would start 20 native animations a second, so pass the reading
  // straight through there. The glide below is for the web map only.
  const glide = Platform.OS === 'web';
  const shownRef = useRef(pos);
  shownRef.current = pos;

  useEffect(() => {
    if (!glide || lat == null || lng == null) { setPos({ lat, lng }); return; }
    const from = shownRef.current;
    if (from.lat == null || from.lng == null
      || haversineMeters(from.lat, from.lng, lat, lng) > 2000) {
      setPos({ lat, lng });
      return;
    }
    const fromLat = from.lat, fromLng = from.lng;
    const started = Date.now();
    const timer = setInterval(() => {
      const t = Math.min(1, (Date.now() - started) / GLIDE_MS);
      const ease = t;   // even speed: no stop-start between readings
      setPos({ lat: fromLat + (lat - fromLat) * ease, lng: fromLng + (lng - fromLng) * ease });
      if (t >= 1) clearInterval(timer);
    }, GLIDE_STEP_MS);
    return () => clearInterval(timer);
  }, [lat, lng, glide]);

  return glide ? pos : { lat, lng };
}


// ── Arrival time from her real pace (7 Dec 2026, owner's pick "option 1") ──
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
 * React hook: arrival seconds for the current position, using the route's
 * estimate and her real pace. `route` is the last route fetched (time, and
 * where she stood then). Returns null when there is nothing to estimate.
 */
export function useLiveEta(
  route: EtaRoute | null,
  lat: number | null, lng: number | null,
  destLat: number | null, destLng: number | null,
): number | null {
  const samples = useRef<PaceSample[]>([]);
  // A phone standing still sends no new position, so re-check every 15 s:
  // that is how a long stop makes the time go up.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!route) return;
    const id = setInterval(() => setTick(n => n + 1), 15_000);
    return () => clearInterval(id);
  }, [route]);
  const routeKey = route ? `${route.durationSeconds}|${route.fromLat}|${route.fromLng}` : '';
  const lastKey = useRef(routeKey);
  return useMemo(() => {
    if (!route || lat == null || lng == null || destLat == null || destLng == null) return null;
    if (![lat, lng, destLat, destLng].every(Number.isFinite)) return null;
    if (lastKey.current !== routeKey) { samples.current = []; lastKey.current = routeKey; }
    const now = Date.now();
    const d = haversineMeters(lat, lng, destLat, destLng);
    const list = samples.current;
    if (!list.length || now - list[list.length - 1].t >= 5000) list.push({ t: now, d });
    while (list.length && now - list[0].t > PACE_WINDOW_MS + 60_000) list.shift();
    const plan = etaSecondsNow(route, lat, lng, destLat, destLng);
    if (plan == null) return null;
    const startD = Number.isFinite(route.fromLat) && Number.isFinite(route.fromLng)
      ? haversineMeters(route.fromLat, route.fromLng, destLat, destLng) : d;
    const plannedSpeed = route.durationSeconds > 0 ? startD / route.durationSeconds : 0;
    return etaWithPace(plan, plannedSpeed, list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, lat, lng, destLat, destLng, tick]);
}
