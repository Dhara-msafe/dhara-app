/**
 * Head Out "Ready to track your journey?" check (12 Dec 2026, Callistus).
 *
 * People often pick "Only this time" / "While using the app", or give
 * permission but leave location switched off; Head Out then sat on "could not
 * get your location". Opening Head Out now reads the phone's current state
 * (no prompts) and shows what is missing, each with its own fix button.
 *
 * `readinessItems` is pure (unit-tested); `readReadiness` reads the phone.
 */
export type Perm = 'granted' | 'denied' | 'blocked';

export interface ReadinessSnapshot {
  servicesOn: boolean;
  foreground: Perm;
  /** Android 12+: false when only "approximate" was given. null = unknown. */
  precise: boolean | null;
  background: Perm;
  notifications: Perm;
  /** "Allow all the time" matters only where background tracking runs. */
  wantsBackground: boolean;
}

export type ReadinessKey = 'location_on' | 'location_allowed' | 'precise' | 'always' | 'notifications';

export interface ReadinessItem {
  key: ReadinessKey;
  ok: boolean;
  title: string;
  detail: string;
  /** Text on the fix button when not ok. */
  fixLabel: string;
  /** Blocks starting tracking at all (vs. a warning). */
  required: boolean;
}

export function readinessItems(s: ReadinessSnapshot): ReadinessItem[] {
  const items: ReadinessItem[] = [];
  items.push({
    key: 'location_on', ok: s.servicesOn, required: true,
    title: s.servicesOn ? 'Location is on' : 'Location is off',
    detail: s.servicesOn ? "Your phone's GPS is switched on" : 'Turn it on so DHARA can find you',
    fixLabel: 'Turn on',
  });
  const fgOk = s.foreground === 'granted';
  items.push({
    key: 'location_allowed', ok: fgOk, required: true,
    title: 'Location allowed for DHARA',
    detail: fgOk ? 'DHARA can see where you are during a journey'
      : s.foreground === 'blocked' ? 'Blocked in settings. Open settings to allow it.'
      : 'Needed to share your journey with your trusted circle',
    fixLabel: s.foreground === 'blocked' ? 'Settings' : 'Allow',
  });
  if (fgOk && s.precise === false) {
    items.push({
      key: 'precise', ok: false, required: false,
      title: 'Precise location',
      detail: 'Now set to approximate, which can be about 1 km off',
      fixLabel: 'Fix',
    });
  } else if (fgOk) {
    items.push({
      key: 'precise', ok: true, required: false,
      title: 'Precise location', detail: 'So the map shows the right street', fixLabel: 'Fix',
    });
  }
  if (s.wantsBackground) {
    const ok = fgOk && s.background === 'granted';
    items.push({
      key: 'always', ok, required: false,
      title: 'Allow all the time',
      detail: ok ? 'Sharing keeps going when your phone is locked'
        : 'Now "Only this time" or "While using the app". Tracking stops when your phone locks.',
      fixLabel: 'Fix',
    });
  }
  const nOk = s.notifications === 'granted';
  items.push({
    key: 'notifications', ok: nOk, required: false,
    title: 'Notifications',
    detail: nOk ? "So we can ask if you've arrived" : "Needed to ask if you've arrived or need help",
    fixLabel: s.notifications === 'blocked' ? 'Settings' : 'Allow',
  });
  return items;
}

/** All good: the card folds to one green line. */
export function allReady(items: ReadinessItem[]): boolean {
  return items.every((i) => i.ok);
}
