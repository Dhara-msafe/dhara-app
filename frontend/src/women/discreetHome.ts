/**
 * discreetHome.ts — Discreet mode "Hide" (16 Dec 2026, changed 17 Dec 2026).
 *
 * Tapping Hide on the Women's Shield hub leaves the hub at once and opens
 * Home with every Women's Shield entry point taken off it, so someone
 * looking at the phone sees an ordinary legal-help app.
 *
 * 17 Dec 2026 (Callistus): the Women's Shield PIN is asked ONLY to come back
 * out of Discreet mode, once. So the hidden state is now remembered on this
 * phone per account (it survives closing the app) and only the right PIN
 * clears it (ShieldPinGate). Nothing is deleted and nobody is told.
 */
import { noteSaved, onRestored } from '../restore/changed';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = (uid: string) => `dhara_shield_discreet_v1_${uid}`;

let _hidden = false;
let _uid: string | null = null;
const _listeners = new Set<(hidden: boolean) => void>();

function _emit() {
  _listeners.forEach((fn) => {
    try { fn(_hidden); } catch { /* a listener must never break Hide */ }
  });
}

export function isShieldHiddenOnHome(): boolean {
  return _hidden;
}

export function setShieldHiddenOnHome(hidden: boolean): void {
  if (_uid) {
    const k = KEY(_uid);
    (hidden ? AsyncStorage.setItem(k, '1') : AsyncStorage.removeItem(k)).then(noteSaved).catch(() => {});
  }
  if (_hidden === hidden) return;
  _hidden = hidden;
  _emit();
}

/** Read the saved state for the signed-in account (null = signed out). */
export async function loadShieldHidden(uid: string | null): Promise<void> {
  _uid = uid;
  let saved = false;
  if (uid) {
    try { saved = (await AsyncStorage.getItem(KEY(uid))) === '1'; } catch { saved = false; }
  }
  if (_uid !== uid) return; // account changed while reading
  if (_hidden !== saved) { _hidden = saved; _emit(); }
}

onRestored(() => { if (_uid) void loadShieldHidden(_uid); });

export function onShieldHiddenChange(fn: (hidden: boolean) => void): () => void {
  _listeners.add(fn);
  return () => { _listeners.delete(fn); };
}
