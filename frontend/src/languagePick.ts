/**
 * The newest language the person picked wins (Callistus, 29 Dec 2026).
 *
 * Picked before signing in, it goes to the account they sign in to. Picked
 * while signed in but not saved (no signal), it is kept here and sent again.
 * One pick is used once, so it never reaches the next account on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const PICK_KEY = 'gk_lang_pick';
/** uid null: picked before anyone signed in. */
export type LanguagePick = { code: string; uid: string | null };

export async function readPick(): Promise<LanguagePick | null> {
  try {
    const p = JSON.parse((await AsyncStorage.getItem(PICK_KEY)) || 'null');
    return p && typeof p.code === 'string' ? { code: p.code, uid: p.uid ?? null } : null;
  } catch { return null; }
}

export async function keepPick(code: string, uid: string | null): Promise<void> {
  try { await AsyncStorage.setItem(PICK_KEY, JSON.stringify({ code, uid })); } catch { /* applies on this phone now */ }
}

/** The pick that belongs to this account, or null. */
export async function pickFor(uid: string): Promise<string | null> {
  const p = await readPick();
  return p && (p.uid === null || p.uid === uid) ? p.code : null;
}

/** Saved on the server: forget it, unless a newer pick replaced it meanwhile. */
export async function pickSaved(code: string, uid: string): Promise<void> {
  const p = await readPick();
  if (p && p.code === code && p.uid === uid) await AsyncStorage.removeItem(PICK_KEY).catch(() => {});
}

export const RETRY_MS = [3_000, 15_000, 60_000, 300_000];

/** 'saved' | 'refused' (asking again would not help) | 'failed' (try again). */
export async function sendLanguage(url: string, token: string, code: string): Promise<'saved' | 'refused' | 'failed'> {
  try {
    const r = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ language: code }),
    });
    if (r.ok) return 'saved';
    return r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 ? 'refused' : 'failed';
  } catch { return 'failed'; }
}
