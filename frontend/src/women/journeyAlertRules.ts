/**
 * journeyAlertRules — pure rules for the Head Out lock-screen prompts
 * (12 Dec 2026, Callistus): "You've reached your destination" and "You seem
 * to be going a different way". Runs inside the background location task on
 * every fix, so she gets the prompt WITHOUT opening the app.
 *
 * Pure math over coordinates and timestamps: no React Native, no storage, no
 * network, so it is unit-tested in plain node. The caller keeps the state
 * between fixes and shows the notification this returns.
 *
 * Nothing here ever alerts her trusted circle. A prompt only asks HER; her
 * circle hears only when she taps "I've arrived safely" / "I need help", or
 * through the existing missed check-in alarm.
 */
import { haversineMeters, distanceToPolylineMeters } from '../utils/mapValidation';

export type LatLng = [number, number];

export interface AlertTarget {
  destLat: number;
  destLng: number;
  radiusM: number;
  /** The road route she was shown (thinned), or null when there is none. */
  route?: LatLng[] | null;
}

export interface AlertState {
  /** Closest she has been to the destination so far (metres). */
  minDistM: number | null;
  /** When she started moving away / off the route (cleared when back on). */
  awaySinceMs: number | null;
  arrivedNotifiedAtMs: number | null;
  arrivedSnoozeUntilMs: number | null;
  deviationNotifiedAtMs: number | null;
  deviationSnoozeUntilMs: number | null;
}

export interface Fix { lat: number; lng: number; accuracy: number | null }

export type Prompt = 'arrived' | 'deviated' | null;

/** "Moving away" = this much further from the destination than her closest point. */
export const AWAY_MARGIN_M = 200;
/** Off the shown road by more than this. */
export const OFF_ROUTE_M = 200;
/** ...and it has to last this long, so a GPS jump never fires a prompt. */
export const AWAY_HOLD_MS = 60_000;
/** At most one "different way" prompt per this long. */
export const DEVIATION_COOLDOWN_MS = 10 * 60_000;
/** "Not yet" / "I'm safe" quiet the prompt for this long. */
export const SNOOZE_MS = 10 * 60_000;
/** A fix worse than this is too rough to judge direction from. */
export const MAX_ACCURACY_FOR_DEVIATION_M = 100;

export function emptyAlertState(): AlertState {
  return {
    minDistM: null, awaySinceMs: null,
    arrivedNotifiedAtMs: null, arrivedSnoozeUntilMs: null,
    deviationNotifiedAtMs: null, deviationSnoozeUntilMs: null,
  };
}

function validFix(f: Fix | null | undefined): f is Fix {
  return !!f && Number.isFinite(f.lat) && Number.isFinite(f.lng)
    && Math.abs(f.lat) <= 90 && Math.abs(f.lng) <= 180;
}

/**
 * Judge one fix. Returns the new state and which prompt (if any) to show now.
 * Arrival wins over deviation on the same fix.
 */
export function evaluateFix(
  target: AlertTarget, state: AlertState, fix: Fix, nowMs: number,
): { state: AlertState; prompt: Prompt } {
  if (!validFix(fix) || !Number.isFinite(target.destLat) || !Number.isFinite(target.destLng)) {
    return { state, prompt: null };
  }
  const next: AlertState = { ...state };
  const radius = Number.isFinite(target.radiusM) && target.radiusM > 0 ? target.radiusM : 200;
  const dist = haversineMeters(fix.lat, fix.lng, target.destLat, target.destLng);
  const acc = fix.accuracy != null && Number.isFinite(fix.accuracy) ? fix.accuracy : null;

  // ── Arrived: inside the zone with a fix at least as precise as the zone.
  const inside = dist <= radius && acc != null && acc <= radius;
  if (inside) {
    next.awaySinceMs = null;
    const snoozed = next.arrivedSnoozeUntilMs != null && nowMs < next.arrivedSnoozeUntilMs;
    if (next.arrivedNotifiedAtMs == null && !snoozed) {
      next.arrivedNotifiedAtMs = nowMs;
      return { state: next, prompt: 'arrived' };
    }
    return { state: next, prompt: null };
  }

  // ── Different way: too rough a fix says nothing about direction.
  if (acc == null || acc > MAX_ACCURACY_FOR_DEVIATION_M) return { state: next, prompt: null };

  next.minDistM = next.minDistM == null ? dist : Math.min(next.minDistM, dist);
  const movingAway = dist > next.minDistM + AWAY_MARGIN_M;
  const route = target.route && target.route.length >= 2 ? target.route : null;
  const offRoute = !!route && distanceToPolylineMeters(fix.lat, fix.lng, route) > OFF_ROUTE_M;

  if (!movingAway && !offRoute) {
    next.awaySinceMs = null;
    return { state: next, prompt: null };
  }
  if (next.awaySinceMs == null) next.awaySinceMs = nowMs;
  const held = nowMs - next.awaySinceMs >= AWAY_HOLD_MS;
  const cooled = next.deviationNotifiedAtMs == null || nowMs - next.deviationNotifiedAtMs >= DEVIATION_COOLDOWN_MS;
  const snoozed = next.deviationSnoozeUntilMs != null && nowMs < next.deviationSnoozeUntilMs;
  if (held && cooled && !snoozed) {
    next.deviationNotifiedAtMs = nowMs;
    return { state: next, prompt: 'deviated' };
  }
  return { state: next, prompt: null };
}

/** She tapped "Not yet": ask again only after the snooze, if still inside. */
export function snoozeArrived(state: AlertState, nowMs: number): AlertState {
  return { ...state, arrivedNotifiedAtMs: null, arrivedSnoozeUntilMs: nowMs + SNOOZE_MS };
}

/** She tapped "I'm safe" on the different-way prompt: quiet it, and judge
 * "moving away" from where she is now (she may have changed plan). */
export function acknowledgeDeviation(state: AlertState, nowMs: number): AlertState {
  return { ...state, minDistM: null, awaySinceMs: null, deviationSnoozeUntilMs: nowMs + SNOOZE_MS };
}

/** Keep the stored route small: every n-th point, ends kept. */
export function thinRoute(route: LatLng[] | null | undefined, maxPoints = 300): LatLng[] | null {
  if (!route || route.length < 2) return null;
  if (route.length <= maxPoints) return route;
  const step = Math.ceil(route.length / maxPoints);
  const out: LatLng[] = [];
  for (let i = 0; i < route.length; i += step) out.push(route[i]);
  const last = route[route.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}
