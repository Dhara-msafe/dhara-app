/** Shared by the Head Out screen (useJourneyGPS) and the pocket service. */
/** 21 Dec 2026 (Callistus: after a missed check-in the dot froze until the
 * app was opened): even standing still, the pocket service sends a point at
 * least this often, so her circle sees "Updated just now" instead of a dot
 * that looks dead. Moving: every fix that moved MOVE_SEND_M is sent. */
export const STILL_HEARTBEAT_MS = 15_000;
export const MOVE_SEND_M = 3;
/** Pure: send this fix? (moved enough, or the heartbeat is due). */
export function shouldSendFix(last: { lat: number; lng: number; at: number } | null,
  lat: number, lng: number, nowMs: number): boolean {
  if (!last) return true;
  if (nowMs - last.at >= STILL_HEARTBEAT_MS) return true;
  const toRad = Math.PI / 180;
  const dLat = (lat - last.lat) * toRad, dLng = (lng - last.lng) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(last.lat * toRad) * Math.cos(lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a)) >= MOVE_SEND_M;
}
