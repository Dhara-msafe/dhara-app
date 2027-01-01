/**
 * First-run permission setup — pure logic (no react-native import, so it
 * runs under node:test). RN glue lives in src/permissions/setup.ts.
 *
 * Asked once, right after the consent page on first launch, in this order:
 * microphone, camera, location (while the app is open), location all the
 * time (Android builds with Head Out locked-phone tracking only; it must come
 * after the while-open ask), notifications and battery "Unrestricted" (same
 * builds). Each card's text is the
 * explanation shown before the phone's own prompt. Every feature still asks
 * again in context if one was skipped or denied.
 */
export type PermissionKey = 'microphone' | 'camera' | 'location' | 'background_location' | 'notifications' | 'battery';
export type PermissionOutcome = 'granted' | 'denied' | 'blocked' | 'unavailable';

/** Where onboarding continues after the setup screen (same values consent.tsx used). */
export type SetupNext = 'home' | 'signup' | 'guest' | 'login';

export function parseSetupNext(raw: unknown): SetupNext {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === 'home' || v === 'signup' || v === 'guest' ? v : 'login';
}

/** Map an expo permission response to our outcome. */
export function toOutcome(res: { granted?: boolean; status?: string; canAskAgain?: boolean } | null | undefined): PermissionOutcome {
  if (!res) return 'unavailable';
  if (res.granted || res.status === 'granted') return 'granted';
  return res.canAskAgain === false ? 'blocked' : 'denied';
}

export type PermissionItem = { key: PermissionKey; icon: string; title: string; why: string; backgroundTracking?: true; batteryCard?: true };

export const PERMISSION_ITEMS: ReadonlyArray<PermissionItem> = [
  { key: 'microphone', icon: 'mic-outline', title: 'Microphone', why: 'Ask questions by voice and record evidence when you choose to.' },
  { key: 'camera', icon: 'camera-outline', title: 'Camera', why: 'Add photos to a report and save evidence when you choose to.' },
  { key: 'location', icon: 'location-outline', title: 'Location', why: 'Share where you are in an emergency and find help nearby. Only while DHARA is open.' },
  {
    key: 'background_location', icon: 'navigate-outline', title: 'Location all the time',
    why: 'Only during a Head Out journey you start: DHARA shares your live location with your Trusted Circle even when the app is closed or the phone is locked. Sharing stops when you arrive or end the journey. On the next screen choose "Allow all the time".',
    backgroundTracking: true,
  },
  { key: 'notifications', icon: 'notifications-outline', title: 'Notifications', why: 'Get alerts from your trusted circle and updates on your requests.' },
  {
    key: 'battery', icon: 'battery-half-outline', title: 'Battery: Unrestricted',
    why: 'Some phones stop apps in the background to save battery, which would freeze your live location during a journey. Set DHARA\'s battery use to "Unrestricted".',
    batteryCard: true,
  },
];

/** The cards to show: "all the time" and battery only where locked-phone tracking exists. */
export function setupItems(backgroundTrackingAvailable: boolean, batteryAvailable = false): ReadonlyArray<PermissionItem> {
  return PERMISSION_ITEMS.filter((p) => (!p.backgroundTracking || backgroundTrackingAvailable) && (!p.batteryCard || batteryAvailable));
}

export const SETUP_COPY = {
  eyebrow: 'Before you start',
  title: 'Set up DHARA',
  intro: 'Allow these now so help works instantly when you need it. You can change them any time in your phone settings.',
  allow: 'Allow',
  skip: 'Skip for now',
  continue: 'Continue',
  blockedHint: 'Turned off in phone settings',
  openSettings: 'Open phone settings',
} as const;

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
