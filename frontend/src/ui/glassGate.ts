/**
 * Glass gate (owner, 6 Dec): look at the phone once, then load the look it
 * can carry.
 *
 *   full  – live blur behind the menu bar, chat cards and listening panel.
 *   lite  – the same shapes and layout with a solid frosted colour and no
 *           live blur. Costs a weak phone almost nothing.
 *
 * The first decision is made straight away from what the phone reports about
 * itself, so screens never flicker from one look to the other. Two settings
 * that can change while the app is open (reduce motion, battery saver) are
 * followed by `useGlassLevel()`.
 *
 * Nothing here talks to the server; the check stays on the phone.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Battery from 'expo-battery';

export type GlassLevel = 'full' | 'lite';

export type GlassSignals = {
  platform: 'ios' | 'android' | 'web' | string;
  /** Total memory in GB, when the phone tells us. */
  memoryGb?: number | null;
  /** Processor cores, when known (web). */
  cores?: number | null;
  /** Rough year the phone's class of hardware was current (native). */
  yearClass?: number | null;
  /** Android API level (31 = Android 12, the first with cheap system blur). */
  androidApi?: number | null;
  /** Web: the browser can blur what is behind an element. */
  supportsBackdropBlur?: boolean | null;
  reduceMotion?: boolean | null;
  reduceTransparency?: boolean | null;
  lowPower?: boolean | null;
  /** Tester override: 'full' or 'lite'. */
  override?: string | null;
};

const GB = 1024 * 1024 * 1024;

/** The rule itself, kept pure so it can be tested without a phone. */
export function glassLevelFor(s: GlassSignals): GlassLevel {
  if (s.override === 'full' || s.override === 'lite') return s.override;
  // The person asked their phone for less movement or see-through, or the
  // phone is saving battery: respect that first.
  if (s.reduceMotion || s.reduceTransparency || s.lowPower) return 'lite';
  if (typeof s.memoryGb === 'number' && s.memoryGb > 0 && s.memoryGb < 4) return 'lite';
  if (s.platform === 'android') {
    if (typeof s.androidApi === 'number' && s.androidApi < 31) return 'lite';
    if (typeof s.yearClass === 'number' && s.yearClass > 0 && s.yearClass < 2019) return 'lite';
  }
  if (s.platform === 'ios') {
    if (typeof s.yearClass === 'number' && s.yearClass > 0 && s.yearClass < 2017) return 'lite';
  }
  if (s.platform === 'web') {
    if (s.supportsBackdropBlur === false) return 'lite';
    if (typeof s.cores === 'number' && s.cores > 0 && s.cores <= 2) return 'lite';
  }
  return 'full';
}

function readOverride(): string | null {
  if (Platform.OS !== 'web') return null;
  try {
    const g: any = globalThis;
    const q = new g.URLSearchParams(g.location?.search ?? '').get('glass');
    if (q === 'full' || q === 'lite') { try { g.localStorage?.setItem('dhara.glass', q); } catch {} return q; }
    if (q === 'auto') { try { g.localStorage?.removeItem('dhara.glass'); } catch {} return null; }
    return g.localStorage?.getItem('dhara.glass') ?? null;
  } catch { return null; }
}

function readSignals(): GlassSignals {
  if (Platform.OS === 'web') {
    const g: any = globalThis;
    const mm = (q: string) => { try { return !!g.matchMedia?.(q)?.matches; } catch { return false; } };
    let blur: boolean | null = null;
    try { blur = !!(g.CSS?.supports?.('backdrop-filter', 'blur(2px)') || g.CSS?.supports?.('-webkit-backdrop-filter', 'blur(2px)')); } catch {}
    return {
      platform: 'web',
      memoryGb: typeof g.navigator?.deviceMemory === 'number' ? g.navigator.deviceMemory : null,
      cores: typeof g.navigator?.hardwareConcurrency === 'number' ? g.navigator.hardwareConcurrency : null,
      supportsBackdropBlur: blur,
      reduceMotion: mm('(prefers-reduced-motion: reduce)'),
      reduceTransparency: mm('(prefers-reduced-transparency: reduce)'),
      override: readOverride(),
    };
  }
  let memoryGb: number | null = null;
  let yearClass: number | null = null;
  let androidApi: number | null = null;
  try { memoryGb = typeof Device.totalMemory === 'number' ? Device.totalMemory / GB : null; } catch {}
  try { yearClass = typeof Device.deviceYearClass === 'number' ? Device.deviceYearClass : null; } catch {}
  try { androidApi = Platform.OS === 'android' && typeof Device.platformApiLevel === 'number' ? Device.platformApiLevel : null; } catch {}
  return { platform: Platform.OS, memoryGb, yearClass, androidApi };
}

const START_SIGNALS = readSignals();
/** Decided once when the app starts. Fixed styles (chat cards, chips) use this. */
export const GLASS_LEVEL: GlassLevel = glassLevelFor(START_SIGNALS);
export const GLASS_LITE = GLASS_LEVEL === 'lite';

/** The solid stand-in for glass on the light look. */
export const LITE_SURFACE = 'rgba(255,253,248,0.96)';

/**
 * Live level for parts that draw their own blur (menu bar, listening panel):
 * starts from the start-up decision and drops to lite if the person turns on
 * reduce motion or the phone enters battery saver.
 */
export function useGlassLevel(): GlassLevel {
  const [extra, setExtra] = useState<{ reduceMotion?: boolean; lowPower?: boolean }>({});
  useEffect(() => {
    if (GLASS_LITE) return undefined;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive && v) setExtra((e) => ({ ...e, reduceMotion: true })); }).catch(() => {});
    const rm = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => { if (alive) setExtra((e) => ({ ...e, reduceMotion: !!v })); });
    let bat: { remove: () => void } | null = null;
    if (Platform.OS !== 'web') {
      Battery.isLowPowerModeEnabledAsync().then((v) => { if (alive && v) setExtra((e) => ({ ...e, lowPower: true })); }).catch(() => {});
      try { bat = Battery.addLowPowerModeListener(({ lowPowerMode }) => { if (alive) setExtra((e) => ({ ...e, lowPower: !!lowPowerMode })); }); } catch {}
    }
    return () => { alive = false; try { (rm as any)?.remove?.(); } catch {} try { bat?.remove(); } catch {} };
  }, []);
  if (GLASS_LITE) return 'lite';
  return glassLevelFor({ ...START_SIGNALS, ...extra });
}

/**
 * Light mode button (owner, 6 Dec): lets a person choose the light look
 * themselves, whatever the phone check decided. Web only for now: fixed
 * styles are set when the app starts, so the page reloads to apply it. The
 * choice is remembered on this phone and nothing is sent to the server.
 */
export const canSwitchGlass = Platform.OS === 'web';
export function switchGlassLevel(to: GlassLevel): void {
  if (Platform.OS !== 'web') return;
  try {
    const g: any = globalThis;
    g.localStorage?.setItem('dhara.glass', to);
    // Drop a stale ?glass= from the address so it cannot undo the choice.
    const url = new g.URL(g.location.href);
    url.searchParams.delete('glass');
    g.location.replace(url.toString());
  } catch {}
}
