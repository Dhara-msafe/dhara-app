/**
 * "Pick from contacts" (15 Dec 2026, Callistus): opens the phone's own
 * contact picker; the person picks ONE contact and only that contact's
 * name and number are read (plus the email on the web and iPhone). Nothing
 * else from the phone book is read or uploaded. Android needs no contacts
 * permission for this (modules/phone-contact).
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { choosePhone, cleanPickedPhone } from './contactPhone';
export { cleanPickedPhone, choosePhone } from './contactPhone';

export type PickedContact = { name: string; phone: string; email: string };

/** Web: Chrome on Android has the browser's own Contact Picker
 * (navigator.contacts.select). iPhone Safari and desktop browsers don't. */
function webContactsApi(): any {
  const nav: any = (globalThis as any).navigator;
  return Platform.OS === 'web' && nav?.contacts && typeof nav.contacts.select === 'function' ? nav.contacts : null;
}

export const CONTACT_PICKER_AVAILABLE = Platform.OS !== 'web' || !!webContactsApi();

export type PickResult = { ok: true; contact: PickedContact } | { ok: false; reason: 'cancelled' | 'denied' | 'unavailable' | 'error' };

export async function pickContact(): Promise<PickResult> {
  if (!CONTACT_PICKER_AVAILABLE) return { ok: false, reason: 'unavailable' };
  const web = webContactsApi();
  if (web) {
    // 16 Dec 2026: the web app (Android Chrome) uses the browser's picker;
    // again only the ONE contact she picks is read.
    try {
      const rows = await web.select(['name', 'tel', 'email'], { multiple: false });
      const r = rows?.[0];
      if (!r) return { ok: false, reason: 'cancelled' };
      return { ok: true, contact: {
        name: String(r.name?.[0] || '').trim(),
        phone: choosePhone((r.tel || []).map((n: string) => ({ number: n }))),
        email: String(r.email?.[0] || '').trim(),
      } };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }
  if (Platform.OS === 'android') {
    try {
      const M = requireOptionalNativeModule<{ pickPhone(): Promise<{ name: string; phone: string } | null> }>('DharaPhoneContact');
      if (!M) return { ok: false, reason: 'unavailable' };
      const r = await M.pickPhone();
      if (!r) return { ok: false, reason: 'cancelled' };
      return { ok: true, contact: { name: r.name.trim(), phone: cleanPickedPhone(r.phone), email: '' } };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }
  try {
    const Contacts = await import('expo-contacts');
    const perm = await Contacts.getPermissionsAsync();
    if (!perm.granted) {
      const req = await Contacts.requestPermissionsAsync();
      if (!req.granted) return { ok: false, reason: 'denied' };
    }
    const picked = await Contacts.Contact.presentPicker();
    if (!picked) return { ok: false, reason: 'cancelled' };
    const [name, phones, emails] = await Promise.all([
      picked.getFullName().catch(() => ''),
      picked.getPhones().catch(() => []),
      picked.getEmails().catch(() => []),
    ]);
    return { ok: true, contact: { name: (name || '').trim(), phone: choosePhone(phones as any), email: ((emails as any)[0]?.address || '').trim() } };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
