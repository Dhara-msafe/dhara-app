/**
 * Trusted Circle Recipient Experience + Profile Photo — API client (P1–P4).
 * New, additive module. Does not touch src/women/api.ts (local-device
 * circle) — this governs the separate, authenticated, in-app linking layer.
 */
import { fetchWithTimeout } from '../utils/fetchTimeout';
import { API_BASE } from '../apiBase';
import type { MessageLanguage } from '../messageLanguage';
import { uploadForm } from '../utils/upload';

const base = `${API_BASE}/api`;

function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ── Profile photo ────────────────────────────────────────────────────────
export async function uploadProfilePhoto(token: string, file: { uri: string; name: string; type: string }) {
  const r = await uploadForm(`${base}/profile/photo`, file, { fieldName: 'file', headers: authHeaders(token) as any });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Upload failed');
  return r.json();
}
export async function removeProfilePhoto(token: string) {
  const r = await fetch(`${base}/profile/photo`, { method: 'DELETE', headers: authHeaders(token) });
  if (!r.ok) throw new Error('Could not remove photo');
  return r.json();
}
export async function setPhotoVisibility(token: string, mode: 'only_me' | 'accepted_circle') {
  const r = await fetch(`${base}/profile/visibility`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ mode }),
  });
  if (!r.ok) throw new Error('Could not update visibility');
  return r.json();
}
export async function editProfileName(token: string, name: string) {
  const r = await fetch(`${base}/profile/me`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ name }),
  });
  if (!r.ok) throw new Error('Could not update name');
  return r.json();
}

/** Extended profile patch — name, phone, gender, dob.
 * Undefined fields are not sent (keeps existing stored value).
 * dob must be YYYY-MM-DD and make the user ≥ 18; enforced both client and server. */
export async function editProfileFull(
  token: string,
  patch: { name?: string; phone?: string; gender?: string; dob?: string },
) {
  const body: Record<string, string> = {};
  if (patch.name   != null) body.name   = patch.name;
  if (patch.phone  != null) body.phone  = patch.phone;
  if (patch.gender != null) body.gender = patch.gender;
  if (patch.dob    != null) body.dob    = patch.dob;
  const r = await fetch(`${base}/profile/me`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not update profile');
  return r.json();
}
export async function getPhotoViewToken(token: string): Promise<string | null> {
  try {
    const r = await fetch(`${base}/profile/photo-token`, { headers: authHeaders(token) });
    if (!r.ok) return null;
    return (await r.json()).token;
  } catch { return null; }
}

// ── Trusted Circle invitations ──────────────────────────────────────────
export type Permissions = { journey_status: boolean; expected_arrival: boolean; missed_checkin: boolean; temp_location: boolean; emergency_requests: boolean };
export type InviteLink = {
  id: string; owner_id: string; owner_name: string; contact_name: string; contact_phone: string;
  relationship: string | null;
  /** 24 Dec 2026: the language DHARA writes to them in, until they have an account. */
  contact_language?: string | null;
  /** The owner's choice for someone with an account; null = their own language. */
  chosen_language?: string | null;
  invitee_user_id: string | null; permissions: Permissions; status: string; muted: boolean;
  created_at: string; responded_at: string | null;
  /** 'family' when added from Family Journey (16 Dec 2026). */
  kind?: string | null;
  /** 17 Dec 2026: this person also gets alerts on WhatsApp (accepted + number known). */
  whatsapp_on?: boolean;
};

// Email is now mandatory in the invite API (profile-fields-email-invites PR).
// The guardian must register with this exact phone + email to auto-link the invite.
export async function inviteContact(
  token: string,
  body: {
    name: string;
    phone: string;
    email: string;           // mandatory
    permissions?: Partial<Permissions>;
    relationship?: string;
    /** 16 Dec 2026: 'family' = added from Family Journey (family wording + one-tap OK). */
    kind?: 'family';
    /** The language DHARA writes to this person in. */
    language?: MessageLanguage;
  },
): Promise<{ ok: boolean; id: string; matched_existing_user: boolean; invited_by_email?: boolean; email_pending?: boolean; invited_by_whatsapp?: boolean; invited_by_push?: boolean }> {
  const r = await fetch(`${base}/trusted-circle/invite`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not send invitation');
  return r.json();
}
/** Throws when it could not be loaded: a failure must never look like "no one"
 *  (29 Dec 2026; it used to return an empty list, which was then saved). */
export async function listInvitations(token: string, direction: 'sent' | 'received'): Promise<InviteLink[]> {
  const r = await fetchWithTimeout(`${base}/trusted-circle/invitations?direction=${direction}`, { headers: authHeaders(token) });
  if (!r.ok) throw new Error(`invitations ${r.status}`);
  const list = await r.json();
  if (!Array.isArray(list)) throw new Error('invitations: not a list');
  return list;
}
export async function getInvitation(token: string, id: string): Promise<InviteLink | null> {
  try {
    const r = await fetch(`${base}/trusted-circle/invitations/${id}`, { headers: authHeaders(token) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
export async function respondInvitation(token: string, id: string, action: 'accept' | 'decline') {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/respond`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ action }),
  });
  if (!r.ok) throw new Error('Could not respond to invitation');
  return r.json();
}
export async function revokeInvitation(token: string, id: string) {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/revoke`, { method: 'POST', headers: authHeaders(token) });
  return r.ok;
}
export async function leaveCircle(token: string, id: string) {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/leave`, { method: 'POST', headers: authHeaders(token) });
  return r.ok;
}
export async function muteCircle(token: string, id: string, muted: boolean) {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/mute`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ muted }),
  });
  return r.ok;
}
/** Owner-only. Changes what this person receives GOING FORWARD (a standing
 * setting on the link, same as what inviteContact() sets once at invite
 * time) — NOT scoped to a single journey. There is no per-journey override
 * layer; journey alert fan-out reads a link's standing permissions
 * directly. Any caller presenting this as a toggle must say so, not imply
 * it only affects the journey currently being set up. */
export async function updateLinkPermissions(token: string, id: string, patch: Partial<Permissions>): Promise<Permissions> {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/permissions`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not update permissions');
  return (await r.json()).permissions;
}
/** Owner-only: the language DHARA writes to this person in from now on.
 *  null: the language they chose in DHARA (only for someone with an account). */
export async function updateLinkLanguage(token: string, id: string, language: MessageLanguage | null): Promise<void> {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/language`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ language }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not save the language');
}
export async function listAcceptedRecipients(token: string): Promise<InviteLink[]> {
  try {
    const r = await fetch(`${base}/trusted-circle/accepted`, { headers: authHeaders(token) });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

// ── Safety Alerts inbox ─────────────────────────────────────────────────
export type SafetyAlert = {
  id: string; type: string; title: string; owner_name: string; link_id: string | null;
  journey_token: string | null; payload: any; state: string; created_at: string;
  read_at: string | null; acknowledged_at: string | null; access_revoked?: boolean; permissions?: Permissions;
  /** 18 Dec 2026: set when she said she is safe after a silent alert. */
  cancelled_at?: string | null;
  /** 1 Jan 2027: opens /missing-alert, for a missing person alert. */
  missing_key?: string | null;
};

/** "7:44 PM" for a cancelled alert's note (the phone's own time zone). */
export function cancelledTimeLabel(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export async function listAlerts(token: string, filter: 'all' | 'active' | 'completed' = 'all'): Promise<SafetyAlert[]> {
  try {
    const r = await fetch(`${base}/alerts?filter=${filter}`, { headers: authHeaders(token) });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}
export async function getAlert(token: string, id: string): Promise<SafetyAlert | null> {
  try {
    const r = await fetch(`${base}/alerts/${id}`, { headers: authHeaders(token) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
export async function markAlertRead(token: string, id: string) {
  try { await fetch(`${base}/alerts/${id}/read`, { method: 'POST', headers: authHeaders(token) }); } catch {}
}
export async function ackAlert(token: string, id: string) {
  const r = await fetch(`${base}/alerts/${id}/ack`, { method: 'POST', headers: authHeaders(token) });
  if (!r.ok) throw new Error('Could not acknowledge');
  return r.json();
}
export async function unreadCount(token: string): Promise<number> {
  try {
    const r = await fetch(`${base}/alerts/unread-count`, { headers: authHeaders(token) });
    return r.ok ? (await r.json()).count : 0;
  } catch { return 0; }
}
// ── Family Journey one-tap OK (16 Dec 2026) ─────────────────────────────────
/** Owner: "Send again" to someone who has not tapped OK yet. */
export async function resendInvitation(token: string, id: string): Promise<void> {
  const r = await fetch(`${base}/trusted-circle/invitations/${id}/resend`, { method: 'POST', headers: authHeaders(token) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not send it again');
}
export type FamilyOkState = 'open' | 'accepted' | 'declined' | 'closed' | 'expired';
export async function familyOkInfo(okToken: string): Promise<{ state: FamilyOkState; owner_name: string; contact_name: string } | null> {
  try {
    const r = await fetch(`${base}/family/ok/${encodeURIComponent(okToken)}/info`);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
export async function familyOkAnswer(okToken: string, action: 'ok' | 'not_now', authToken: string | null): Promise<FamilyOkState> {
  const r = await fetch(`${base}/family/ok/${encodeURIComponent(okToken)}/answer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(authToken) }, body: JSON.stringify({ action }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not save your answer');
  return (await r.json()).state;
}

// ── Silent alert (17 Dec 2026) ───────────────────────────────────────────
// One tap sends to her accepted trusted circle: push for app users,
// WhatsApp for people without the app who agreed to it.
export type SilentAlertResult = { ok: boolean; sent: number; push: number; whatsapp: number; not_reached: number; people: number };
export async function sendSilentAlert(
  token: string,
  loc?: { lat: number; lng: number; accuracy?: number | null } | null,
): Promise<SilentAlertResult> {
  const r = await fetch(`${base}/silent-alert/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(loc ? { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy ?? null } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = (j as any)?.detail;
    throw new Error((d && (d.message || d)) || 'The alert could not be sent. Check your signal and try again.');
  }
  return j as SilentAlertResult;
}

// ── "I'm safe" after a silent alert (18 Dec 2026, voice safety) ─────────────
// Tells the same circle the alert was a false alarm: push now, WhatsApp once
// the dhara_all_clear template is approved. Cannot unsend the first alert.
export type AllClearResult = { ok: boolean; sent: number; push: number; whatsapp: number; not_reached: number; people: number };
export async function sendAllClear(token: string, alertSentAt?: string | null): Promise<AllClearResult> {
  const r = await fetch(`${base}/silent-alert/all-clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(alertSentAt ? { alert_sent_at: alertSentAt } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = (j as any)?.detail;
    throw new Error((d && (d.message || d)) || 'Could not tell your circle. Check your signal and try again.');
  }
  return j as AllClearResult;
}
