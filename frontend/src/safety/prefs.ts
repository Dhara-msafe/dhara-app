/**
 * prefs.ts — 18 Dec 2026, voice safety.
 * The opt-in switch "Listen for my phrase while DHARA is open", saved on this
 * phone per account. Off unless she turned it on. Never sent to the server.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (scope: string) => `dhara_voice_safety_listen_v1:${scope || 'device'}`;

export async function getListenPref(scope: string): Promise<boolean> {
  try { return (await AsyncStorage.getItem(key(scope))) === 'true'; } catch { return false; }
}

export async function setListenPref(scope: string, on: boolean): Promise<void> {
  try {
    if (on) await AsyncStorage.setItem(key(scope), 'true');
    else await AsyncStorage.removeItem(key(scope));
  } catch {}
  prefListeners.forEach((fn) => { try { fn(on); } catch {} });
}

const prefListeners = new Set<(on: boolean) => void>();
/** The switch and the listener stay in step without reloading. */
export function onListenPrefChange(fn: (on: boolean) => void): () => void {
  prefListeners.add(fn);
  return () => { prefListeners.delete(fn); };
}

const phraseListeners = new Set<() => void>();
/** The Safety phrases screen calls this after saving or clearing a phrase. */
export function notifyPhraseChanged(): void {
  phraseListeners.forEach((fn) => { try { fn(); } catch {} });
}
export function onPhraseChange(fn: () => void): () => void {
  phraseListeners.add(fn);
  return () => { phraseListeners.delete(fn); };
}
