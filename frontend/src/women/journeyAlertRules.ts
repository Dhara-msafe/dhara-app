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
 * Nothing here alerts her trusted circle by itself. A prompt asks HER first.
 * 18 Dec 2026 (Callistus): if she does not answer "different way" within
 * DEVIATION_ANSWER_WINDOW_MS, the SERVER tells her circle (deadline_worker
 * _run_deviation), loud in the app and on WhatsApp.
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

/** "Moving away" = this much further from the destination than her closest
 * point. 18 Dec 2026 (Callistus): 300 m (was 200 m), and only this counts as
 * "a different way". Being off the drawn road alone now re-plans the route
 * (needsReroute) instead of asking her, so a detour or a short cut is quiet. */
export const AWAY_MARGIN_M = 300;
/** Off the shown road by more than this: plan a fresh route from here. */
export const REROUTE_OFF_M = 150;
/** At most one automatic re-plan per this long (each one is a paid request). */
export const REROUTE_MIN_GAP_MS = 60_000;
/** ...and moving away has to last this long, so a GPS jump or a U-turn at a
 * junction never fires a prompt. 18 Dec 2026: 2 min (was 1 min). */
export const AWAY_HOLD_MS = 120_000;
/** At most one "different way" prompt per this long. */
export const DEVIATION_COOLDOWN_MS = 10 * 60_000;
/** "Not yet" quiets the arrived prompt for this long. */
export const SNOOZE_MS = 10 * 60_000;
/** "I'm safe" quiets the different-way prompt for this long. */
export const DEVIATION_SNOOZE_MS = 15 * 60_000;
/** A fix worse than this is too rough to judge direction from. */
export const MAX_ACCURACY_FOR_DEVIATION_M = 100;
/** No answer to "Are you okay?" for this long: her circle is told (server). */
export const DEVIATION_ANSWER_WINDOW_MS = 5 * 60_000;

export interface AwayState { minDistM: number | null; awaySinceMs: number | null }

/**
 * The one "moving away from the destination" rule, shared by the lock-screen
 * prompt (evaluateFix) and the Head Out screen. `held` = she has been at least
 * AWAY_MARGIN_M further than her closest point for AWAY_HOLD_MS.
 * A rough fix (accuracy unknown or worse than 100 m) changes nothing.
 */
export function trackAway(
  away: AwayState, distM: number, accuracyM: number | null, nowMs: number,
): AwayState & { held: boolean } {
  if (!Number.isFinite(distM) || accuracyM == null || !Number.isFinite(accuracyM)
      || accuracyM > MAX_ACCURACY_FOR_DEVIATION_M) {
    return { ...away, held: false };
  }
  const minDistM = away.minDistM == null ? distM : Math.min(away.minDistM, distM);
  if (distM <= minDistM + AWAY_MARGIN_M) return { minDistM, awaySinceMs: null, held: false };
  const awaySinceMs = away.awaySinceMs ?? nowMs;
  return { minDistM, awaySinceMs, held: nowMs - awaySinceMs >= AWAY_HOLD_MS };
}

/**
 * Should the phone plan a fresh route from where she is now? Yes when she is
 * more than REROUTE_OFF_M off the drawn road with a precise fix, and the last
 * re-plan was at least REROUTE_MIN_GAP_MS ago.
 */
export function needsReroute(
  route: LatLng[] | null | undefined, fix: Fix, lastRerouteAtMs: number | null, nowMs: number,
): boolean {
  if (!route || route.length < 2 || !validFix(fix)) return false;
  if (fix.accuracy == null || !Number.isFinite(fix.accuracy) || fix.accuracy > MAX_ACCURACY_FOR_DEVIATION_M) return false;
  if (lastRerouteAtMs != null && nowMs - lastRerouteAtMs < REROUTE_MIN_GAP_MS) return false;
  return distanceToPolylineMeters(fix.lat, fix.lng, route) > REROUTE_OFF_M;
}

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

  // ── Different way: only "moving away from the destination", held 2 min.
  // (Off the drawn road alone re-plans the route instead: needsReroute.)
  const away = trackAway(next, dist, acc, nowMs);
  next.minDistM = away.minDistM;
  next.awaySinceMs = away.awaySinceMs;
  if (!away.held) return { state: next, prompt: null };
  const cooled = next.deviationNotifiedAtMs == null || nowMs - next.deviationNotifiedAtMs >= DEVIATION_COOLDOWN_MS;
  const snoozed = next.deviationSnoozeUntilMs != null && nowMs < next.deviationSnoozeUntilMs;
  if (cooled && !snoozed) {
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
  return { ...state, minDistM: null, awaySinceMs: null, deviationSnoozeUntilMs: nowMs + DEVIATION_SNOOZE_MS };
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
