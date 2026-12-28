/**
 * Family Journey — pinned "trip running" notification (16 Dec 2026, Callistus).
 *
 * While a Family Journey runs, one notification stays pinned (also on the lock
 * screen) with three buttons, so she can answer without opening DHARA:
 *
 *   Family Journey running
 *   Next check-in by 10:30 PM · Amma is told if you miss it
 *   [✓ Check in] [I've arrived] [Stop]
 *
 * - Check in: restarts the server's missed check-in timer, updates in place.
 * - I've arrived: asks once more, then tells the people she chose (server), then a short
 *   "Arrived · Amma has been told" note replaces the pinned one.
 * - Stop: asks once more ([Keep going] [Stop]); the second Stop ends the
 *   journey on the server. Nobody is messaged about a stop.
 * - Tapping the notification itself opens the Journey screen.
 * "Ask for help" stays inside the app, so nothing urgent is ever sent by an
 * accidental lock-screen tap. Like Head Out's prompts, no place name is shown
 * on the lock screen.
 *
 * Android only (iPhone cannot pin a notification). Elsewhere every call is a
 * no-op. The buttons run in the background through the same notification task
 * as Head Out's prompts (src/women/headOutJourneyAlerts.ts).
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { storage } from '@/src/utils/storage';
import { API_BASE } from '@/src/apiBase';
import { outsideWords } from '../lang/outside';

export const FJ_CHANNEL = 'family-journey-running';
export const FJ_NOTIF_ID = 'family-journey-running';
const CAT_RUNNING = 'fj-running';
const CAT_STOP = 'fj-stop-confirm';
const ACT_CHECKIN = 'fj_checkin';
const ACT_ARRIVED = 'fj_arrived';
/** 23 Dec 2026: family trips have no location to check, so a stray tap must
 *  not tell the family she arrived: it asks once more. */
const ACT_ARRIVED_YES = 'fj_arrived_yes';
const CAT_ARRIVED = 'family-journey-arrived';
const ACT_STOP = 'fj_stop';
const ACT_STOP_YES = 'fj_stop_yes';
const ACT_KEEP = 'fj_keep';
const K_CTX = 'fj_ongoing_ctx_v1';
const AUTH_TOKEN_KEY = 'gk_token';

/** What the background handler needs without the app's auth/store loaded. */
export type OngoingCtx = {
  uid: string;
  serverToken: string;
  checkinMins: number | null;
  deadline: string | null;
  /** First names told about a missed check-in / arrival. */
  missedNames: string[];
  arrivalNames: string[];
};

export function ongoingSupported(): boolean {
  return Platform.OS === 'android';
}

function clock(iso: string | number | null | undefined): string {
  if (iso == null) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch { return ''; }
}

function joinNames(n: string[]): string {
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || '';
}

/** The language the channel and buttons were last written in. */
let setupLang: string | null = null;
async function ensureSetup(): Promise<void> {
  const { lang, say } = await outsideWords();
  if (setupLang === lang) return;
  await Notifications.setNotificationChannelAsync(FJ_CHANNEL, {
    name: say('Family Journey (trip running)'),
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
    vibrationPattern: [0, 60],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationCategoryAsync(CAT_RUNNING, [
    { identifier: ACT_CHECKIN, buttonTitle: say('✓ Check in'), options: { opensAppToForeground: false } },
    { identifier: ACT_ARRIVED, buttonTitle: say("I've arrived"), options: { opensAppToForeground: false } },
    { identifier: ACT_STOP, buttonTitle: say('Stop'), options: { opensAppToForeground: false } },
  ]);
  await Notifications.setNotificationCategoryAsync(CAT_ARRIVED, [
    { identifier: ACT_KEEP, buttonTitle: say('Not yet'), options: { opensAppToForeground: false } },
    { identifier: ACT_ARRIVED_YES, buttonTitle: say("Yes, I've arrived"), options: { opensAppToForeground: false } },
  ]);
  await Notifications.setNotificationCategoryAsync(CAT_STOP, [
    { identifier: ACT_KEEP, buttonTitle: say('Keep going'), options: { opensAppToForeground: false } },
    { identifier: ACT_STOP_YES, buttonTitle: say('Stop'), options: { opensAppToForeground: false } },
  ]);
  setupLang = lang;
}

async function post(title: string, body: string, category: string | null, sticky: boolean): Promise<void> {
  await ensureSetup();
  const { say } = await outsideWords();
  await Notifications.scheduleNotificationAsync({
    identifier: FJ_NOTIF_ID,
    content: {
      title: say(title), body: say(body),
      sticky, autoDismiss: !sticky, sound: false,
      ...(category ? { categoryIdentifier: category } : {}),
      data: { dharaFamilyJourney: true, action_url: '/family-journey/active' },
    },
    trigger: { channelId: FJ_CHANNEL } as any,
  });
}

function runningText(ctx: OngoingCtx, prefix?: string): { title: string; body: string } {
  const due = clock(ctx.deadline);
  const who = ctx.missedNames.length ? ` · ${joinNames(ctx.missedNames)} ${ctx.missedNames.length > 1 ? 'are' : 'is'} told if you miss it` : '';
  return {
    title: prefix || 'Family Journey running',
    body: due ? `Next check-in by ${due}${who}` : 'Tap Check in now and then, or I\'ve arrived when you get there.',
  };
}

/** Show (or refresh) the pinned notification. Never throws. */
export async function showOngoing(ctx: OngoingCtx, prefix?: string): Promise<void> {
  if (!ongoingSupported()) return;
  try {
    await AsyncStorage.setItem(K_CTX, JSON.stringify(ctx));
    const t = runningText(ctx, prefix);
    await post(t.title, t.body, CAT_RUNNING, true);
  } catch { /* a convenience: never break the journey */ }
}

/** Remove it (journey ended in the app). Never throws. */
export async function clearOngoing(): Promise<void> {
  if (!ongoingSupported()) return;
  try { await AsyncStorage.removeItem(K_CTX); } catch { /* ignore */ }
  try { await Notifications.dismissNotificationAsync(FJ_NOTIF_ID); } catch { /* ignore */ }
}

// ── Button taps (app open, background or closed) ────────────────────────────

async function readCtx(): Promise<OngoingCtx | null> {
  try { const raw = await AsyncStorage.getItem(K_CTX); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

/** Patch the journey saved on the phone (same key as store.ts). */
async function patchJourney(uid: string, patch: Record<string, unknown>, event?: string): Promise<void> {
  const key = `fj_journey_v1_${uid}`;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return;
    const j = JSON.parse(raw);
    const events = event ? [...(j.events ?? []), { t: Date.now(), kind: event }].slice(-40) : j.events;
    await AsyncStorage.setItem(key, JSON.stringify({ ...j, ...patch, events }));
  } catch { /* ignore */ }
}

async function server(path: string, method: string, body?: unknown): Promise<any> {
  const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
  if (!auth) throw new Error('signed out');
  const r = await fetch(`${API_BASE}/api/journey/status/${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json().catch(() => ({}));
}

/** Handles one response. Returns false when it is not ours. */
// 23 Dec 2026 (Callistus: notification buttons must stay in step with the
// app): an open Family Journey screen re-reads the trip after each tap,
// also when the app never left the front (pulling down the shade over it).
const tapListeners = new Set<() => void>();
export function onFamilyNotificationTap(fn: () => void): () => void {
  tapListeners.add(fn);
  return () => { tapListeners.delete(fn); };
}

export async function handleOngoingResponse(resp: Notifications.NotificationResponse | null | undefined): Promise<boolean> {
  if (!resp) return false;
  const data = (resp.notification?.request?.content?.data ?? {}) as Record<string, unknown>;
  if (!data.dharaFamilyJourney) return false;
  const action = resp.actionIdentifier;
  const ctx = await readCtx();

  if (action === Notifications.DEFAULT_ACTION_IDENTIFIER || !ctx) {
    setTimeout(() => { try { router.push('/family-journey/active'); } catch { /* not ready */ } }, 800);
    return true;
  }
  try {
    if (action === ACT_CHECKIN) {
      const mins = Math.min(360, ctx.checkinMins || 60);
      const r = await server(`${ctx.serverToken}/extend`, 'PATCH', { additional_mins: mins, from_now: true });
      const next = { ...ctx, deadline: r?.expected_checkin_at ?? ctx.deadline };
      await patchJourney(ctx.uid, { lastCheckinAt: Date.now(), serverDeadline: next.deadline }, 'checkin');
      await showOngoing(next, `✓ Checked in at ${clock(Date.now())}`);
    } else if (action === ACT_ARRIVED) {
      await post('Have you arrived?', ctx.arrivalNames.length
        ? `${joinNames(ctx.arrivalNames)} will be told you arrived, and the trip ends.` : 'This ends the trip.', CAT_ARRIVED, true);
    } else if (action === ACT_ARRIVED_YES) {
      const r = await server(`${ctx.serverToken}/safe`, 'PATCH', { reason: 'arrived' });
      const t = Date.now();
      await patchJourney(ctx.uid, { arrivedAt: t, status: 'ended', endedAt: t, endReason: 'arrived' }, 'arrived');
      await AsyncStorage.removeItem(K_CTX);
      const told = ctx.arrivalNames.length && r?.told !== 0 ? `${joinNames(ctx.arrivalNames)} ${ctx.arrivalNames.length > 1 ? 'have' : 'has'} been told.` : ctx.arrivalNames.length ? 'Your family could not be told. Please message them.' : 'Nobody needed to be told.';
      await post('✅ Arrived', `${told} Tap to see your trip summary.`, null, false);
    } else if (action === ACT_STOP) {
      await post('Stop this journey?', 'Nobody is messaged. Tap Stop again to confirm.', CAT_STOP, true);
    } else if (action === ACT_KEEP) {
      await showOngoing(ctx);
    } else if (action === ACT_STOP_YES) {
      await server(`${ctx.serverToken}/safe`, 'PATCH', { reason: 'stopped' }).catch(() => {});
      const t = Date.now();
      await patchJourney(ctx.uid, { status: 'ended', endedAt: t, endReason: 'stopped' }, 'stopped');
      await clearOngoing();
    }
  } catch {
    // Keep the buttons there, and say plainly that it did not go through.
    await showOngoing(ctx, "Couldn't reach DHARA. Try again or open the app").catch(() => {});
  }
  tapListeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  return true;
}

/** Build the notification's context from a running journey. */
export function ctxFromJourney(
  uid: string | null | undefined,
  j: { serverToken?: string | null; serverDeadline?: string | null; checkinMins: number | null; contacts: Array<{ name: string; arrival: boolean; missedCheckin: boolean }> },
): OngoingCtx | null {
  if (!uid || !j.serverToken) return null;
  const first = (n: string) => (n || '').trim().split(/\s+/)[0] || n;
  return {
    uid,
    serverToken: j.serverToken,
    checkinMins: j.checkinMins,
    deadline: j.serverDeadline ?? null,
    missedNames: j.contacts.filter(c => c.missedCheckin).map(c => first(c.name)),
    arrivalNames: j.contacts.filter(c => c.arrival).map(c => first(c.name)),
  };
}
