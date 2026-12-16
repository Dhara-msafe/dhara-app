/**
 * Evidence Locker PIN: asked once when the locker opens (Callistus, 14 Dec 2026).
 * Taking a photo or video, sharing, or a permission pop-up never asks again.
 * The locker only locks itself again if DHARA was really left (home button,
 * another app) for longer than RELOCK_AFTER_MS.
 */
export const RELOCK_AFTER_MS = 2 * 60 * 1000;

export function shouldRelockOnReturn(awaySince: number | null, now: number, systemOverlay: boolean): boolean {
  if (systemOverlay) return false;
  if (awaySince == null) return false;
  return now - awaySince >= RELOCK_AFTER_MS;
}
