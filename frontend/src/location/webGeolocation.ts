/**
 * webGeolocation.ts — location for the WEB build, straight from the browser.
 *
 * Why this exists (7 Dec 2026): on the web, Head Out's location was unreliable.
 *  - Tapping "Use my current location" while a watch was already running set
 *    the status back to "asking" and never started a new watch, so after
 *    10 s the screen said "Could not get your location" even though the map
 *    already had her position.
 *  - The journey screen did not read location on the web at all ("Live
 *    location isn't available in this web preview").
 *  - expo-location's web code asks for low accuracy, accepts a cached reading
 *    of ANY age (maximumAge: Infinity) and reports watcher fixes under the
 *    browser's watch id rather than its own, which only works while the two
 *    counters happen to match.
 *
 * This module talks to navigator.geolocation directly, asks for high accuracy
 * (real GPS on a phone) and only accepts fresh readings. It returns objects in
 * expo-location's LocationObject shape so callers can treat both the same.
 * Native builds keep using expo-location and never import this path at runtime.
 */
import type { LocationObject } from 'expo-location';

/** Oldest cached reading we accept, in ms. */
export const WEB_MAX_FIX_AGE_MS = 10_000;
/** How long one attempt may take before the browser reports a timeout. */
export const WEB_FIX_TIMEOUT_MS = 20_000;

export type WebGeoErrorKind = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export function webGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.geolocation;
}

export function webErrorKind(err: { code?: number } | null | undefined): WebGeoErrorKind {
  switch (err?.code) {
    case 1: return 'denied';       // PERMISSION_DENIED
    case 3: return 'timeout';      // TIMEOUT
    default: return 'unavailable'; // POSITION_UNAVAILABLE or unknown
  }
}

export function toLocationObject(p: GeolocationPosition): LocationObject {
  const c = p.coords;
  return {
    coords: {
      latitude: c.latitude,
      longitude: c.longitude,
      accuracy: c.accuracy,
      altitude: c.altitude,
      altitudeAccuracy: c.altitudeAccuracy,
      heading: c.heading,
      speed: c.speed,
    },
    timestamp: p.timestamp,
  } as LocationObject;
}

const OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: WEB_MAX_FIX_AGE_MS,
  timeout: WEB_FIX_TIMEOUT_MS,
};

/** 'granted' | 'denied' | 'prompt' | 'unknown' (Safari before 16 has no Permissions API). */
export async function webPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    const perms = (navigator as any).permissions;
    if (!perms?.query) return 'unknown';
    const r = await perms.query({ name: 'geolocation' });
    return r.state;
  } catch {
    return 'unknown';
  }
}

/** One fresh, high-accuracy reading. Rejects with { kind } on failure. */
export function webGetCurrentPosition(): Promise<LocationObject> {
  return new Promise((resolve, reject) => {
    if (!webGeolocationSupported()) { reject({ kind: 'unsupported' as WebGeoErrorKind }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(toLocationObject(p)),
      (e) => reject({ kind: webErrorKind(e), message: e?.message }),
      OPTIONS,
    );
  });
}

export type WebWatch = { remove: () => void };

/**
 * Keep listening for readings. `onFix` gets every reading; `onError` gets
 * failures. A timeout is not fatal: the browser keeps the watch running and
 * a later reading still arrives, so callers should usually just keep waiting.
 */
export function webWatchPosition(
  onFix: (loc: LocationObject) => void,
  onError?: (kind: WebGeoErrorKind) => void,
): WebWatch {
  if (!webGeolocationSupported()) {
    onError?.('unsupported');
    return { remove: () => {} };
  }
  let id: number | null = navigator.geolocation.watchPosition(
    (p) => onFix(toLocationObject(p)),
    (e) => onError?.(webErrorKind(e)),
    OPTIONS,
  );
  return {
    remove: () => {
      if (id != null) { try { navigator.geolocation.clearWatch(id); } catch { /* already cleared */ } }
      id = null;
    },
  };
}
