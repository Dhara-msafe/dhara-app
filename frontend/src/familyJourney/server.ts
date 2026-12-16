/**
 * Family Journey — real alerts through DHARA's journey server (16 Dec 2026).
 *
 * Callistus: family hear about a trip by app notification, WhatsApp and email
 * only (no SMS). Start creates a journey on the same server Head Out uses
 * (POST /api/journey/status, kind "family"); the server sends each person only
 * what she chose for them, and only once they have tapped OK:
 *   arrival -> "I've arrived", missedCheckin -> the server's own timer,
 *   helpRequest -> "Ask for help". No location is sent.
 */
import { API_BASE } from '../apiBase';
import type { Journey, JourneyContact } from './store';

const base = `${API_BASE}/api/journey/status`;
const REMIND_BEFORE_MINS = 5;
const DEFAULT_CHECK_MINS = 60;

function headers(token: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

/** "7:30 PM" / "19:30" today (or tomorrow if already past) -> minutes from now. */
export function minsUntilClock(label: string | null | undefined, now = new Date()): number | null {
  if (!label) return null;
  const m = /^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/.exec(label.trim());
  if (!m) return null;
  let h = Number(m[1]) % 24;
  const min = Number(m[2]);
  if (m[3]) { h = h % 12; if (/p/i.test(m[3])) h += 12; }
  const t = new Date(now); t.setHours(h, min, 0, 0);
  if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1);
  return Math.max(1, Math.round((t.getTime() - now.getTime()) / 60000));
}

/** The link id behind a picked contact, when it is on the server list. */
export function linkIdOf(ct: JourneyContact): string | null {
  if (ct.linkId) return ct.linkId;
  if (ct.id.startsWith('invite:')) return ct.id.slice('invite:'.length);
  return null;
}

/** Minutes until the first check-in the server watches. */
export function firstDeadlineMins(j: Journey): number {
  if (j.checkinMins) return j.checkinMins;
  return Math.min(1440, minsUntilClock(j.arriveAt) ?? DEFAULT_CHECK_MINS);
}

export async function startServerJourney(token: string, j: Journey): Promise<{ token: string; expectedAt: string }> {
  const recipient_alerts: Record<string, string[]> = {};
  for (const ct of j.contacts) {
    const id = linkIdOf(ct);
    if (!id) continue;
    const modes = (['arrival', 'missedCheckin', 'helpRequest'] as const).filter(m => ct[m]);
    if (modes.length) recipient_alerts[id] = [...modes];
  }
  const r = await fetch(base, {
    method: 'POST', headers: headers(token),
    body: JSON.stringify({
      destination: (j.destination || 'My trip').slice(0, 120),
      duration_mins: firstDeadlineMins(j),
      recipient_link_ids: Object.keys(recipient_alerts),
      remind_before_mins: REMIND_BEFORE_MINS,
      auto_notify_on_no_response: true,
      destination_lat: j.destLat ?? undefined,
      destination_lng: j.destLng ?? undefined,
      client_ref: `family-journey-${j.id}`.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80),
      kind: 'family',
      recipient_alerts,
    }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.detail || 'Could not start the journey');
  const d = await r.json();
  return { token: d.token, expectedAt: d.expected_checkin_at };
}

async function call(token: string, path: string, method: string, body?: unknown) {
  const r = await fetch(`${base}/${path}`, { method, headers: headers(token), body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) {
    const e: Error & { status?: number } = new Error((await r.json().catch(() => ({})))?.detail || 'Could not reach DHARA');
    e.status = r.status;
    throw e;
  }
  return r.json().catch(() => ({}));
}

/** "Check in now": the next check-in is counted from now. */
export async function serverCheckIn(token: string, jt: string, j: Journey) {
  const mins = j.checkinMins || firstDeadlineMins(j);
  return call(token, `${jt}/extend`, 'PATCH', { additional_mins: Math.min(360, mins), from_now: true });
}
export const serverArrived = (token: string, jt: string) => call(token, `${jt}/safe`, 'PATCH', { reason: 'arrived' });
export const serverHelp = (token: string, jt: string) => call(token, `${jt}/help`, 'POST');
/** Stop: closes the journey; family are NOT messaged about a stop. */
export const serverStop = (token: string, jt: string) => call(token, `${jt}/safe`, 'PATCH', { reason: 'stopped' });

/** The trip is already closed on the server (ended, expired or gone). */
export const alreadyClosed = (e: unknown) => [404, 409, 410].includes(Number((e as any)?.status));
