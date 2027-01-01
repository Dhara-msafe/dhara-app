/** Pure position helpers for Silent Alert (no react-native import, so they run under node:test). */
/** Silent Alert: give up on a fresh GPS fix after this long. */
export const EMERGENCY_FIX_TIMEOUT_MS = 10_000;
/** Silent Alert: a last-known position older than this is not offered. */
export const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;

/**
 * Pick the position to share in an emergency: a fresh fix if one arrived in
 * time, otherwise the phone's last known position if it is recent enough.
 */
export function pickEmergencyFix<T extends { timestamp: number }>(
  fresh: T | null,
  lastKnown: T | null,
  nowMs: number,
): { point: T; stale: boolean } | null {
  if (fresh) return { point: fresh, stale: false };
  if (lastKnown && nowMs - lastKnown.timestamp <= LAST_KNOWN_MAX_AGE_MS) return { point: lastKnown, stale: true };
  return null;
}
