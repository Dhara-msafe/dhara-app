/**
 * Family Journey — contact source for the picker.
 *
 * Reads the Trusted Circle (phone copy + server links) and merges them. Each
 * person carries their server link and whether they have said OK, because
 * alerts only ever go to people who said OK (16 Dec 2026).
 */
import { getCircle } from '../women/api';
import { listAcceptedRecipients, listInvitations } from '../trustedCircle/api';
import type { ContactSource } from './store';

export type LinkState = 'accepted' | 'pending' | 'none';
export type PickableContact = {
  id: string; name: string; phone: string; source: ContactSource;
  linkId?: string; linkState: LinkState; kind?: string | null;
  contactLanguage?: string | null; chosenLanguage?: string | null; inviteeUserId?: string | null;
};

function normalisePhone(p: string) {
  return (p || '').replace(/\D/g, '').slice(-10);
}

export async function loadPickableContacts(token: string | null): Promise<PickableContact[]> {
  const out: PickableContact[] = [];
  const seen = new Set<string>();

  const sent = token ? await listInvitations(token, 'sent').catch(() => []) : [];
  const active = sent.filter(l => l.status === 'accepted' || l.status === 'pending');
  const linkFor = (linkId: string | undefined, phone: string) =>
    active.find(l => l.id === linkId) || active.find(l => normalisePhone(l.contact_phone) === normalisePhone(phone) && !!normalisePhone(phone));

  const device = await getCircle().catch(() => []);
  for (const ct of device) {
    const k = normalisePhone(ct.phone) || `name:${ct.name}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const l = linkFor(ct.linkId, ct.phone);
    out.push({
      id: `device:${ct.id}`, name: ct.name, phone: ct.phone, source: 'device',
      linkId: l?.id, linkState: (l?.status as LinkState) || 'none', kind: l?.kind,
      contactLanguage: l?.contact_language, chosenLanguage: l?.chosen_language, inviteeUserId: l?.invitee_user_id,
    });
  }

  if (token) {
    const accepted = await listAcceptedRecipients(token).catch(() => []);
    for (const link of [...accepted, ...active.filter(l => l.status === 'pending')]) {
      const k = normalisePhone(link.contact_phone) || `name:${link.contact_name}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        id: `invite:${link.id}`, name: link.contact_name, phone: link.contact_phone, source: 'invite',
        linkId: link.id, linkState: link.status as LinkState, kind: link.kind,
        contactLanguage: link.contact_language, chosenLanguage: link.chosen_language, inviteeUserId: link.invitee_user_id,
      });
    }
  }

  return out;
}
