/**
 * Head Out: phone-brand background settings (19 Dec 2026, Callistus).
 *
 * vivo, OPPO, realme, OnePlus, Samsung, Xiaomi, Tecno and Honor add their own
 * battery manager on top of Android. It can stop DHARA in the pocket even
 * when "Allow all the time" and battery "Unrestricted" are set, which freezes
 * the live dot and the "Are you okay?" checks. Android does not let an app
 * read these switches, so we show the exact steps for HER phone only, with:
 *  - the exact switch names in quotes (written **like this** = bold),
 *  - a Settings search word for when a menu has moved after an update,
 *  - buttons to DHARA's App info page and, where known, the brand's own screen.
 * She ticks "I've done this"; it is asked again after a phone software update
 * (updates often reset these switches).
 *
 * Wording: research doc "Keep Head Out running in the pocket: phone brand
 * settings" (19 Dec). To be matched to real-phone screenshots per brand.
 * Pure module (unit-tested): no React Native imports.
 */

export type BrandKey =
  | 'vivo' | 'oppo' | 'realme' | 'oneplus' | 'samsung' | 'xiaomi' | 'tecno' | 'honor';

/** A brand screen we try to open directly; falls back to App info. */
export interface BrandScreen { label: string; packageName: string; className: string }

export interface BrandGuide {
  key: BrandKey;
  /** Shown to her: "Your vivo phone ...". */
  name: string;
  steps: string[];
  /** "Can't find it? ... type: <searchWord>". */
  searchWord: string;
  /** Optional direct screens, tried in order (hidden screens move between versions). */
  screens: BrandScreen[];
}

const GUIDES: Record<BrandKey, BrandGuide> = {
  vivo: {
    key: 'vivo', name: 'vivo',
    steps: [
      'Open Settings → **Battery** → **"Background power consumption management"** (on some phones **"High background power consumption"**) → **DHARA** → choose **"Allow"** (or **"Allow high background power consumption"**).',
      'Settings → **Apps** → **"Autostart"** → turn **DHARA** on.',
      'Tap **Open DHARA\'s settings** below → **Battery** → choose **"Unrestricted"**.',
    ],
    searchWord: 'background power',
    screens: [],
  },
  oppo: {
    key: 'oppo', name: 'OPPO',
    steps: [
      'Tap **Open DHARA\'s settings** below → **"Battery usage"**.',
      'Turn on **"Allow background activity"**.',
      'If you see it, also turn on **"Allow auto launch"**. Leave **"Allow foreground activity"** on.',
    ],
    searchWord: 'background activity',
    screens: [],
  },
  realme: {
    key: 'realme', name: 'realme',
    steps: [
      'Tap **Open DHARA\'s settings** below → **"Battery usage"**.',
      'Turn on **"Allow background activity"** and **"Allow auto launch"**. (Some phones: Settings → **Battery** → **"Power saving settings"** → **"App battery management"** → **DHARA**.)',
      'If your phone has **"App quick freeze"**, make sure DHARA is not on that list.',
    ],
    searchWord: 'background activity',
    screens: [],
  },
  oneplus: {
    key: 'oneplus', name: 'OnePlus',
    steps: [
      'Tap **Open DHARA\'s settings** below → **"Battery usage"**.',
      'Turn on **"Allow background activity"**.',
      'If you see it, also turn on **"Allow auto launch"**.',
    ],
    searchWord: 'background activity',
    screens: [],
  },
  samsung: {
    key: 'samsung', name: 'Samsung',
    steps: [
      'Tap **Open DHARA\'s settings** below → **Battery** → choose **"Unrestricted"**.',
      'Settings → **Battery** (older phones: **Battery and device care** → **Battery**) → **"Background usage limits"**.',
      'Open **"Never sleeping apps"** (or **"Never auto sleeping apps"**) → **+** → add **DHARA**. If DHARA is in **"Sleeping apps"** or **"Deep sleeping apps"**, remove it there.',
    ],
    searchWord: 'never sleeping',
    screens: [
      { label: 'Open Battery settings', packageName: 'com.samsung.android.lool', className: 'com.samsung.android.sm.ui.battery.BatteryActivity' },
      { label: 'Open Battery settings', packageName: 'com.samsung.android.sm', className: 'com.samsung.android.sm.ui.battery.BatteryActivity' },
    ],
  },
  xiaomi: {
    key: 'xiaomi', name: 'Xiaomi',
    steps: [
      'Tap **Open DHARA\'s settings** below → turn on **"Autostart"** (on some phones: **App permissions** → **"Background autostart"**).',
      'On the same page tap **"Battery saver"** (it may say **"Battery"** or **"Power"**) → choose **"No restrictions"**.',
      'Open your recent apps, long-press the DHARA card and tap the **lock**, so "Clean" does not close it.',
    ],
    searchWord: 'autostart',
    screens: [
      { label: 'Open Autostart list', packageName: 'com.miui.securitycenter', className: 'com.miui.permcenter.autostart.AutoStartManagementActivity' },
    ],
  },
  tecno: {
    key: 'tecno', name: 'Tecno / Infinix',
    steps: [
      'Tap **Open DHARA\'s settings** below → **Battery** → choose **"Unrestricted"**.',
      'Settings → **"Battery Lab"** → **Advanced settings** → turn DHARA **off** in **"Screen off push block"**, **"Screen off sleep"** and **"Screen off scheduled push"**.',
    ],
    searchWord: 'Battery Lab',
    screens: [],
  },
  honor: {
    key: 'honor', name: 'Honor',
    steps: [
      'Settings → **Battery** → **"App launch"** → **DHARA** → turn off **"Manage automatically"**.',
      'In the box that opens, turn on **"Auto-launch"**, **"Secondary launch"** and **"Run in background"**.',
    ],
    searchWord: 'app launch',
    screens: [],
  },
};

/** Which guide fits this phone (Build.MANUFACTURER / Build.BRAND). null = stock Android, nothing extra. */
export function brandFor(manufacturer: string | null | undefined, brand?: string | null): BrandGuide | null {
  const m = `${manufacturer ?? ''} ${brand ?? ''}`.toLowerCase();
  if (/\b(vivo|iqoo)\b/.test(m)) return { ...GUIDES.vivo, name: /iqoo/.test(m) ? 'iQOO' : 'vivo' };
  if (/\boneplus\b/.test(m)) return GUIDES.oneplus;
  if (/\brealme\b/.test(m)) return GUIDES.realme;
  if (/\boppo\b/.test(m)) return GUIDES.oppo;
  if (/\bsamsung\b/.test(m)) return GUIDES.samsung;
  if (/\b(xiaomi|redmi|poco)\b/.test(m)) {
    const name = /\bpoco\b/.test(m) ? 'POCO' : /\bredmi\b/.test(m) ? 'Redmi' : 'Xiaomi';
    return { ...GUIDES.xiaomi, name };
  }
  if (/\b(tecno|infinix|itel|transsion)\b/.test(m)) {
    const name = /infinix/.test(m) ? 'Infinix' : /itel/.test(m) ? 'itel' : 'Tecno';
    return { ...GUIDES.tecno, name };
  }
  if (/\bhonor\b/.test(m)) return GUIDES.honor;
  return null;
}

/** Leaves out "Battery → Unrestricted" when the phone already has it (allowed on the first-run screen). */
export function withoutBatteryStep(guide: BrandGuide): BrandGuide {
  return { ...guide, steps: guide.steps.filter((s) => !s.includes('choose **"Unrestricted"**')) };
}

/** What she ticked, saved on the phone. */
export interface BrandStepsDone { brand: BrandKey; build: string }
export const BRAND_STEPS_DONE_KEY = 'dhara_headout_brand_steps_v1';

/** Asked again when the brand changes (new phone) or the phone's software build changes. */
export function brandStepsDone(done: BrandStepsDone | null | undefined, guide: BrandGuide | null, build: string): boolean {
  if (!guide) return true;
  return !!done && done.brand === guide.key && done.build === build;
}

/** Splits **bold** markers for rendering: [{text, bold}]. */
export function boldParts(s: string): { text: string; bold: boolean }[] {
  return s.split('**').map((text, i) => ({ text, bold: i % 2 === 1 })).filter((p) => p.text.length > 0);
}
