/**
 * Screen guide (coach marks): where each pointed-at part of a screen is, and
 * whether something else is covering the screen right now.
 *
 * A screen marks a part with `ref={guideRef('home.mic')}` (any View or
 * Pressable). The guide measures it with measureInWindow when its box opens,
 * so nothing here changes layout. Owner, 20 Dec 2026.
 */
import { noteSaved } from '../restore/changed';
import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void };

// Several copies of a screen can be mounted at once (one under another in
// the stack), so each id keeps every node and the visible one is used.
const nodes = new Map<string, Set<Measurable>>();

/** A ref callback that records where this part of the screen is. */
export function guideRef(id: string) {
  let cur: Measurable | null = null;
  return ((n: Measurable | null) => {
    let set = nodes.get(id);
    if (n) {
      if (!set) { set = new Set(); nodes.set(id, set); }
      cur = n; set.add(n);
    } else if (cur && set) {
      set.delete(cur); cur = null;
      if (!set.size) nodes.delete(id);
    }
  }) as (n: any) => void;
}

export type Rect = { x: number; y: number; w: number; h: number };

function measureOne(n: Measurable): Promise<Rect | null> {
  if (typeof n.measureInWindow !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 600);
    try {
      n.measureInWindow!((x, y, w, h) => {
        if (done) return;
        done = true; clearTimeout(t);
        resolve(w > 0 && h > 0 && Number.isFinite(x) && Number.isFinite(y) ? { x, y, w, h } : null);
      });
    } catch {
      done = true; clearTimeout(t); resolve(null);
    }
  });
}

/** Where a marked part is on the screen, or null when it isn't shown. */
export async function measureGuideTarget(id: string): Promise<Rect | null> {
  const set = nodes.get(id);
  if (!set) return null;
  for (const n of Array.from(set).reverse()) {
    const r = await measureOne(n);
    if (r) return r;
  }
  return null;
}

// ── Things that cover the screen (language picker, Shield PIN) ─────────────
const blockers = new Set<string>();

/** While `active`, no guide box opens (it waits until this is closed). */
export function useGuideBlocker(name: string, active: boolean) {
  useEffect(() => {
    if (active) blockers.add(name); else blockers.delete(name);
    return () => { blockers.delete(name); };
  }, [name, active]);
}
export function guideBlocked(): boolean { return blockers.size > 0; }

// ── Seen / skipped (kept on this phone: "only the first time after install") ─
/** Every screen that has a guide (for "Take the tour again"). */
export const GUIDE_SCREENS = ['home', 'ask', 'headout.card', 'headout.destination', 'headout.radius', 'headout.circle', 'headout.trip', 'shield'];

const SEEN = (screen: string) => `dhara.guide.v1.seen.${screen}`;
const ALL_OFF = 'dhara.guide.v1.off';

export async function guideShouldShow(screen: string): Promise<boolean> {
  try {
    const [off, seen] = await Promise.all([AsyncStorage.getItem(ALL_OFF), AsyncStorage.getItem(SEEN(screen))]);
    return !off && !seen;
  } catch { return false; }
}
export function markGuideSeen(screen: string) { AsyncStorage.setItem(SEEN(screen), '1').then(noteSaved).catch(() => {}); }
/** "Skip tour": no more guide boxes on any screen. */
export function turnGuideOff() { AsyncStorage.setItem(ALL_OFF, '1').then(noteSaved).catch(() => {}); }
/** Head Out's guide screens, as one group for the tour menu. */
export const GUIDE_HEADOUT = ['headout.card', 'headout.destination', 'headout.radius', 'headout.circle', 'headout.trip'];
/** One-line first-time tips on the Rights, My files and Me tabs (Batch A, 20 Dec 2026). */
export const GUIDE_TIPS = ['rights', 'myfiles', 'me'];
const TIP = (name: string) => `dhara.guide.v1.tip.${name}`;

/** Show guides again: these screens (and these tips). Also turns the guide back on. */
export async function resetGuide(screens: string[], tips: string[] = []) {
  try { await AsyncStorage.multiRemove([ALL_OFF, ...screens.map(SEEN), ...tips.map(TIP)]); } catch {}
}

export async function tipShouldShow(name: string): Promise<boolean> {
  try {
    const [off, seen] = await Promise.all([AsyncStorage.getItem(ALL_OFF), AsyncStorage.getItem(TIP(name))]);
    return !off && !seen;
  } catch { return false; }
}
export function markTipSeen(name: string) { AsyncStorage.setItem(TIP(name), '1').catch(() => {}); }

// ── "Read the guide aloud" (Me > Settings, Batch B) ─────────────────────────
const SPEAK = 'dhara.guide.v1.speak';
let speakCache: boolean | null = null;
export async function getGuideSpeak(): Promise<boolean> {
  if (speakCache !== null) return speakCache;
  try { speakCache = (await AsyncStorage.getItem(SPEAK)) === '1'; } catch { speakCache = false; }
  return speakCache;
}
export async function setGuideSpeak(on: boolean) {
  speakCache = on;
  try { await AsyncStorage.setItem(SPEAK, on ? '1' : '0'); } catch {}
}

/** The tour keys kept in the account copy: someone who comes back is not shown the tour again. */
export const GUIDE_COPY_KEYS = [ALL_OFF, SPEAK, ...GUIDE_SCREENS.map(SEEN), ...GUIDE_TIPS.map(TIP)];
/** The account copy put the tour settings back: read them again. */
export function forgetGuideCache() { speakCache = null; }
