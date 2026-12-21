/**
 * Notifications screen (bell on Home), 21 Dec 2026 — API client.
 * Server: backend/api/notifications_router.py + services/inbox.py.
 */
import { API_BASE } from '../apiBase';

const base = `${API_BASE}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export type NotificationSection = 'new' | 'invitations' | 'completed';
export type NotificationCounts = { new: number; invitations: number; total: number };
export type NotificationItem = {
  id: string;
  source: 'note' | 'invite';
  type: string;
  title: string;
  message: string;
  action_url?: string | null;
  urgent: boolean;
  alert_id?: string | null;
  owner_name?: string;
  kind?: string | null;
  status?: string;
  created_at: string;
  read_at?: string | null;
  done?: 'opened' | 'accepted' | 'declined' | null;
  sort_at?: string;
};

export const EMPTY_COUNTS: NotificationCounts = { new: 0, invitations: 0, total: 0 };

export async function listNotifications(token: string, section: NotificationSection):
    Promise<{ items: NotificationItem[]; counts: NotificationCounts } | null> {
  try {
    const r = await fetch(`${base}/notifications?section=${section}`, { headers: auth(token) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export async function notificationCounts(token: string): Promise<NotificationCounts> {
  try {
    const r = await fetch(`${base}/notifications/counts`, { headers: auth(token) });
    return r.ok ? await r.json() : EMPTY_COUNTS;
  } catch { return EMPTY_COUNTS; }
}

export async function markNotificationRead(token: string, id: string): Promise<void> {
  try { await fetch(`${base}/notifications/${id}/read`, { method: 'POST', headers: auth(token) }); } catch {}
  emitNotificationsChanged();
}

export async function markAllNotificationsRead(token: string): Promise<void> {
  try { await fetch(`${base}/notifications/read-all`, { method: 'POST', headers: auth(token) }); } catch {}
  emitNotificationsChanged();
}

/** A phone notification was tapped: mark its saved copy as opened. */
export async function markOpenedFromPush(token: string, key: string | null | undefined): Promise<void> {
  if (!key) return;
  try {
    await fetch(`${base}/notifications/opened`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...auth(token) }, body: JSON.stringify({ key }),
    });
  } catch {}
  emitNotificationsChanged();
}

// ── "Something changed" signal, so the bell's number refreshes at once ──────
type Listener = () => void;
const listeners = new Set<Listener>();
export function onNotificationsChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function emitNotificationsChanged(): void {
  listeners.forEach((fn) => { try { fn(); } catch {} });
}

/** Titles sent to the lock screen start with an emoji (🆘, ⏰, ✅). The list
 *  draws its own icon, so the emoji is left off here. */
export function plainTitle(title: string): string {
  return (title || '').replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '')
    .replace(/[\s\u{FE0F}]*[\p{Extended_Pictographic}][\u{FE0F}\u{200D}\p{Extended_Pictographic}]*$/u, '').trim();
}
