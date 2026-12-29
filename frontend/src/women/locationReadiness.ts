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
import type { BrandGuide } from './phoneBrandSteps';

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
  /** 17 Dec 2026: true = the phone may pause DHARA in the background to save
   * battery (Android). null/undefined = unknown or not asked. */
  batteryOptimized?: boolean | null;
  /** 19 Dec 2026: her phone brand's own battery manager (vivo, Xiaomi...).
   * null/undefined = stock Android, nothing extra to set. */
  brandGuide?: BrandGuide | null;
  /** She ticked "I've done this" on this phone software build. */
  brandDone?: boolean;
}

export type ReadinessKey = 'location_on' | 'location_allowed' | 'precise' | 'always' | 'battery' | 'brand' | 'notifications';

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
    if (s.batteryOptimized === true) {
      items.push({
        key: 'battery', ok: false, required: false,
        title: 'Battery: Unrestricted',
        detail: 'Your phone may pause DHARA in the background, which freezes your live location',
        fixLabel: 'Fix',
      });
    }
    if (s.brandGuide && !s.brandDone) {
      items.push({
        key: 'brand', ok: false, required: false,
        title: `${s.brandGuide.name} phone settings`,
        detail: `${s.brandGuide.steps.length} more steps so your ${s.brandGuide.name} phone doesn't stop DHARA in your pocket`,
        fixLabel: 'Fix',
      });
    }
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

/**
 * 14 Dec 2026 (Callistus): instead of a list that only shows status, Head Out
 * asks with a pop-up, one missing item at a time. Required items (location on,
 * location allowed) come first. Items she tapped "Not now" on are skipped.
 */
export function nextToAsk(items: ReadinessItem[], skipped: ReadonlySet<ReadinessKey> = new Set()): ReadinessItem | null {
  const open = items.filter((i) => !i.ok && !skipped.has(i.key));
  return open.find((i) => i.required) || open[0] || null;
}

export interface PopupCopy {
  title: string;
  body: string;
  primary: string;
  /** Shown in a soft box under the text (what to tap on the next screen). */
  hint?: string;
}

export function popupCopy(item: ReadinessItem, s: ReadinessSnapshot, os: string): PopupCopy {
  switch (item.key) {
    case 'location_on':
      return {
        title: 'Your location is off',
        body: "Turn on your phone's location so DHARA can share your journey with your trusted circle.",
        primary: 'Turn on location',
        hint: os === 'ios' ? 'In Settings, open Privacy > Location Services and switch it on.' : undefined,
      };
    case 'location_allowed':
      return s.foreground === 'blocked'
        ? {
          title: 'Location is blocked for DHARA',
          body: 'DHARA needs your location to share your journey and send help to the right place.',
          primary: 'Open settings',
          hint: 'In Settings, tap Permissions > Location and choose "Allow only while using the app" or "Allow all the time".',
        }
        : {
          title: 'Allow DHARA to use your location',
          body: 'DHARA needs your location to share your journey and send help to the right place.',
          primary: 'Allow location',
        };
    case 'precise':
      return {
        title: 'Turn on precise location',
        body: 'Your location is set to approximate, which can be about 1 km off. Precise location lets your trusted circle see the right street.',
        primary: 'Use precise location',
        hint: 'On the next screen, choose "Precise".',
      };
    case 'always':
      return {
        title: 'Allow location all the time',
        body: 'So your trusted circle keeps seeing you move when you close DHARA or lock your phone. Without it, your live location freezes until you open the app again. DHARA uses it only during a Head Out journey, shows a notification the whole time, and stops when you tap "I\'ve arrived" or the journey ends.',
        primary: 'Open settings',
        hint: 'On the next screen, tap "Allow all the time".',
      };
    case 'battery':
      return {
        title: "Don't let your phone pause DHARA",
        body: 'Some phones stop apps in the background to save battery, which would freeze your live location during a journey. Set DHARA\'s battery use to "Unrestricted".',
        primary: 'Open settings',
        hint: 'On the next screen, tap Battery (or App battery usage) and choose "Unrestricted" (or "Don\'t optimise").',
      };
    case 'brand': {
      const g = s.brandGuide;
      const n = g ? g.steps.length : 0;
      return {
        title: g ? `Your ${g.name} phone needs ${n} more settings` : 'Phone settings',
        body: 'Your phone can stop DHARA in your pocket to save battery, even with "Allow all the time" on. That freezes your live location. Do these once:',
        primary: "Open DHARA's settings",
        hint: g ? `Can't find it? Open Settings, tap the search bar and type: ${g.searchWord}` : undefined,
      };
    }
    case 'notifications':
    default:
      return s.notifications === 'blocked'
        ? {
          title: 'Notifications are blocked',
          body: "DHARA uses notifications to check you've arrived and to tell you when someone needs help.",
          primary: 'Open settings',
          hint: 'In Settings, turn on Notifications for DHARA.',
        }
        : {
          title: 'Allow notifications',
          body: "DHARA uses notifications to check you've arrived and to tell you when someone needs help.",
          primary: 'Allow notifications',
        };
  }
}
