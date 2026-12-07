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
import { useEffect, useRef, useState } from 'react';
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

const GLIDE_MS = 1000;
const GLIDE_STEP_MS = 50;

/**
 * Returns a position that glides from the previous value to the new one over
 * about a second. A jump of more than 2 km (a first fix, or a GPS glitch) is
 * shown at once rather than animated across the map.
 */
export function useSmoothPosition(lat: number | null, lng: number | null): { lat: number | null; lng: number | null } {
  const [pos, setPos] = useState<{ lat: number | null; lng: number | null }>({ lat, lng });
  const shownRef = useRef(pos);
  shownRef.current = pos;

  useEffect(() => {
    if (lat == null || lng == null) { setPos({ lat, lng }); return; }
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
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      setPos({ lat: fromLat + (lat - fromLat) * ease, lng: fromLng + (lng - fromLng) * ease });
      if (t >= 1) clearInterval(timer);
    }, GLIDE_STEP_MS);
    return () => clearInterval(timer);
  }, [lat, lng]);

  return pos;
}
