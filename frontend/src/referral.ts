// Referrals by Dhara ID (Dec 2026).
// An invite link looks like https://api.askdhara.in/signup?ref=DH-7K4M-92QX.
// The app may send a new visitor through language/consent screens before
// sign-up, which drops the ?ref= from the address, so the code is saved the
// moment the app opens and read back on the Create account form.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'dhara.referral_code';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export function normalizeReferral(code?: string | null): string | null {
  if (!code) return null;
  let raw = String(code).toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (raw.startsWith('DH')) raw = raw.slice(2);
  if (raw.length !== 8 || [...raw].some((ch) => !ALPHABET.includes(ch))) return null;
  return `DH-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Web only: remember ?ref= from the address the app was opened with. */
export function captureReferralFromUrl(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const code = normalizeReferral(new URLSearchParams(window.location.search).get('ref'));
    if (code) void AsyncStorage.setItem(KEY, code);
  } catch {}
}

export async function getSavedReferral(): Promise<string | null> {
  try { return normalizeReferral(await AsyncStorage.getItem(KEY)); } catch { return null; }
}

export async function clearSavedReferral(): Promise<void> {
  try { await AsyncStorage.removeItem(KEY); } catch {}
}

export function inviteMessage(dharaId: string, link: string): string {
  return `Join me on DHARA, the free app that explains your legal rights and keeps you safe. Sign up with my Dhara ID ${dharaId}: ${link}`;
}
