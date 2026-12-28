/**
 * One Trusted circle list (15 Dec 2026, Callistus): the server's invitations
 * are the list. Trusted circle and Head Out both show it, on every phone.
 * The phone keeps a copy (saveCircle) only so Silent alert / SOS still work
 * offline, plus people added on this phone before 15 Dec who were never
 * invited (shown with "Send invitation" until they are).
 */
import type { Contact } from './api';

export type CircleLink = {
  id: string; contact_name: string; contact_phone: string; contact_email?: string | null;
  relationship?: string | null; contact_language?: string | null; status: string;
};

export const ACTIVE_LINK_STATUSES = ['pending', 'accepted'];

/** Last 10 digits, so +91 98765 43210 and 9876543210 match. */
export function phoneKey(p: string | null | undefined): string {
  const d = String(p || '').replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
}

export function samePhone(a?: string | null, b?: string | null): boolean {
  const ka = phoneKey(a); return !!ka && ka === phoneKey(b);
}

/** Server people first (newest invite order kept), then never-invited local people; max 3. */
export function mergeCircle(links: CircleLink[], local: Contact[]): Contact[] {
  const active = links.filter(l => ACTIVE_LINK_STATUSES.includes(l.status));
  const server: Contact[] = active.map(l => {
    const prev = local.find(c => c.linkId === l.id) || local.find(c => samePhone(c.phone, l.contact_phone));
    const ct: Contact = {
      id: `link:${l.id}`, linkId: l.id, name: l.contact_name, phone: l.contact_phone,
      notify: prev?.notify !== false,
    };
    if (l.contact_email) ct.email = l.contact_email;
    if (l.relationship) ct.relationship = l.relationship;
    if (l.contact_language) ct.language = l.contact_language;
    return ct;
  });
  // A copy of a server person that is no longer active (removed on another
  // phone) is dropped; only people never invited stay as local leftovers.
  const leftovers = local.filter(c => !c.linkId && !active.some(l => samePhone(l.contact_phone, c.phone)));
  return [...server, ...leftovers].slice(0, 3);
}
