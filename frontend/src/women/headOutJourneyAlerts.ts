/**
 * Head Out lock-screen prompts (12 Dec 2026, Callistus).
 *
 * While a journey's background tracking runs (headOutBgTracking.ts), every
 * fix is also judged by journeyAlertRules.evaluateFix(). When she reaches the
 * destination, or clearly goes a different way, the phone shows a local
 * notification with two buttons, so she can answer without opening DHARA:
 *
 *   "You've reached your destination"  [I've arrived safely] [Not yet]
 *   "You seem to be going a different way" [I'm safe] [I need help]
 *
 * - "I've arrived safely" closes the journey on the server with reason
 *   "arrived" (her circle gets "arrived safely"), stops tracking, and shows a
 *   short confirmation. No app opening needed (Android runs the action in the
 *   background through the notification task below).
 * - "Not yet" / "I'm safe" only quiet the prompt for 10 minutes.
 * - "I need help" OPENS the app on a help screen, so nothing is ever sent to
 *   anyone by an accidental tap on the lock screen.
 *
 * Lock-screen text never names the destination or a place (push.ts privacy rule).
 * Android only, like the background tracking itself; elsewhere a no-op.
 */
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { storage } from '@/src/utils/storage';
import { API_BASE } from '@/src/auth';
import {
  evaluateFix, emptyAlertState, snoozeArrived, acknowledgeDeviation,
  type AlertState, type AlertTarget, type Fix,
} from '@/src/women/journeyAlertRules';

const HEADOUT_BG_TRACKING = process.env.EXPO_PUBLIC_HEADOUT_BG_TRACKING === 'true';
// Same names as headOutBgTracking.ts / index.tsx (not imported, to keep this
// module free of an import cycle with the location task).
const BG_TASK = 'headout-journey-location';
const K_BG_CTX = 'headout_bg_tracking_ctx_v1';
const SESSION_KEY = 'ws_head_out_session';
const AUTH_TOKEN_KEY = 'gk_token';

const K_TARGET = 'headout_alert_target_v1';
const K_STATE = 'headout_alert_state_v1';
const K_HANDLED = 'headout_alert_handled_v1';
/** Read by the Head Out screen: the journey was closed from a notification. */
export const K_CLOSED_FROM_NOTIFICATION = 'headout_closed_from_notification_v1';

export const CHANNEL_ID = 'journey';
export const CAT_ARRIVED = 'headout-arrived';
export const CAT_DEVIATED = 'headout-deviated';
export const ACT_ARRIVED = 'arrived';
export const ACT_NOT_YET = 'not_yet';
export const ACT_SAFE = 'safe';
export const ACT_HELP = 'help';
export const NOTIFICATION_TASK = 'headout-journey-alert-actions';

export function journeyAlertsSupported(): boolean {
  return HEADOUT_BG_TRACKING && (Platform.OS === 'android' || Platform.OS === 'ios');
}

interface StoredTarget extends AlertTarget { journeyToken: string }

// ── Target (set by the Head Out screen) ─────────────────────────────────────

export async function setJourneyAlertTarget(t: StoredTarget): Promise<void> {
  if (!journeyAlertsSupported()) return;
  try {
    const prev = await readJson<StoredTarget>(K_TARGET);
    await AsyncStorage.setItem(K_TARGET, JSON.stringify(t));
    // A new journey (or a new destination) starts with a clean slate.
    if (!prev || prev.journeyToken !== t.journeyToken
        || prev.destLat !== t.destLat || prev.destLng !== t.destLng) {
      await AsyncStorage.setItem(K_STATE, JSON.stringify(emptyAlertState()));
    }
    await ensureJourneyAlertSetup();
  } catch { /* prompts are a convenience: never break the journey */ }
}

export async function clearJourneyAlertTarget(): Promise<void> {
  try { await AsyncStorage.multiRemove([K_TARGET, K_STATE]); } catch { /* ignore */ }
}

// ── Channel + buttons ───────────────────────────────────────────────────────

let setupDone = false;
export async function ensureJourneyAlertSetup(): Promise<void> {
  if (!journeyAlertsSupported() || setupDone) return;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Journey check-ins',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationCategoryAsync(CAT_ARRIVED, [
      { identifier: ACT_ARRIVED, buttonTitle: "I've arrived safely", options: { opensAppToForeground: false } },
      { identifier: ACT_NOT_YET, buttonTitle: 'Not yet', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_DEVIATED, [
      { identifier: ACT_SAFE, buttonTitle: "I'm safe", options: { opensAppToForeground: false } },
      { identifier: ACT_HELP, buttonTitle: 'I need help', options: { opensAppToForeground: true } },
    ]);
    setupDone = true;
  } catch { /* try again next time */ }
}

async function show(title: string, body: string, categoryIdentifier?: string, extra?: Record<string, unknown>) {
  await ensureJourneyAlertSetup();
  await Notifications.scheduleNotificationAsync({
    content: {
      title, body, sound: 'default',
      ...(categoryIdentifier ? { categoryIdentifier } : {}),
      data: { dharaJourney: true, ...(extra ?? {}) },
    },
    trigger: { channelId: CHANNEL_ID } as any,
  });
}

// ── Called by the background location task on every fix ────────────────────

export async function onJourneyFix(journeyToken: string, fix: Fix, nowMs = Date.now()): Promise<void> {
  if (!journeyAlertsSupported()) return;
  try {
    const target = await readJson<StoredTarget>(K_TARGET);
    if (!target || target.journeyToken !== journeyToken) return;
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    const { state: next, prompt } = evaluateFix(target, state, fix, nowMs);
    await AsyncStorage.setItem(K_STATE, JSON.stringify(next));
    // With the Head Out screen open she already sees the same question there.
    if (!prompt || AppState.currentState === 'active') return;
    if (prompt === 'arrived') {
      await show("You've reached your destination",
        'Let your trusted circle know you arrived safely?', CAT_ARRIVED, { journeyToken });
    } else {
      await show('You seem to be going a different way',
        "You're moving away from your destination. Is everything okay?", CAT_DEVIATED, { journeyToken });
    }
  } catch { /* never break location upload */ }
}

// ── Button taps ─────────────────────────────────────────────────────────────

/** Handles one tap. Safe to call twice for the same notification. */
export async function handleJourneyAlertResponse(resp: Notifications.NotificationResponse | null | undefined): Promise<void> {
  if (!resp) return;
  const content = resp.notification?.request?.content;
  const data = (content?.data ?? {}) as Record<string, unknown>;
  if (!data.dharaJourney) return;
  const id = resp.notification.request.identifier;
  const action = resp.actionIdentifier;
  if (await alreadyHandled(`${id}:${action}`)) return;
  const journeyToken = typeof data.journeyToken === 'string' ? data.journeyToken : null;
  try { await Notifications.dismissNotificationAsync(id); } catch { /* ignore */ }

  const now = Date.now();
  if (action === ACT_NOT_YET || action === ACT_SAFE) {
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    const next = action === ACT_NOT_YET ? snoozeArrived(state, now) : acknowledgeDeviation(state, now);
    await AsyncStorage.setItem(K_STATE, JSON.stringify(next)).catch(() => {});
    return;
  }
  if (action === ACT_ARRIVED && journeyToken) {
    await closeArrived(journeyToken);
    return;
  }
  if (action === ACT_HELP) {
    openHeadOut({ help: '1' });
    return;
  }
  // A tap on the notification itself (or the "couldn't reach" note).
  openHeadOut(data.openHelp ? { help: '1' } : {});
}

function openHeadOut(params: Record<string, string>) {
  // A short wait: on a cold start the router mounts after this module runs.
  setTimeout(() => {
    try { router.push({ pathname: '/women/head-out', params }); } catch { /* app not ready: it opens on Home */ }
  }, 800);
}

async function closeArrived(journeyToken: string): Promise<void> {
  let ok = false;
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (auth) {
      const r = await fetch(`${API_BASE}/api/journey/status/${journeyToken}/safe`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify({ reason: 'arrived' }),
      });
      ok = r.ok;
    }
  } catch { /* ok stays false */ }
  if (!ok) {
    await show("Couldn't reach DHARA",
      "Your circle hasn't been told yet. Tap to open DHARA and confirm you arrived.").catch(() => {});
    return;
  }
  // Same clean-up the app does after "I arrived": tracking off, journey gone
  // from this phone; the screen shows "You're marked safe" when next opened.
  try { await Location.stopLocationUpdatesAsync(BG_TASK); } catch { /* not running */ }
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || saved.journeyToken === journeyToken) await AsyncStorage.removeItem(SESSION_KEY);
    await AsyncStorage.multiRemove([K_BG_CTX, K_TARGET, K_STATE]);
    await AsyncStorage.setItem(K_CLOSED_FROM_NOTIFICATION, JSON.stringify({ journeyToken, at: new Date().toISOString() }));
  } catch { /* ignore */ }
  await show("Your circle knows you're safe ✓", 'Journey ended and location sharing stopped.').catch(() => {});
}

async function alreadyHandled(key: string): Promise<boolean> {
  try {
    const list = (await readJson<string[]>(K_HANDLED)) ?? [];
    if (list.includes(key)) return true;
    await AsyncStorage.setItem(K_HANDLED, JSON.stringify([...list, key].slice(-30)));
  } catch { /* fall through: handle it */ }
  return false;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

// ── Registration (module scope, imported early from app/_layout.tsx) ───────
// Android runs NOTIFICATION_TASK for a button tap while the app is in the
// background or closed; with the app open the response listener handles it.
// 16 Dec 2026: the same task also carries Family Journey's pinned "trip
// running" notification buttons (src/familyJourney/ongoing.ts), so it is
// registered on every Android build, not only with Head Out tracking on.
async function handleAnyJourneyResponse(resp: Notifications.NotificationResponse | null | undefined): Promise<void> {
  if (!resp) return;
  try {
    const { handleOngoingResponse } = await import('@/src/familyJourney/ongoing');
    if (await handleOngoingResponse(resp)) return;
  } catch { /* fall through to Head Out */ }
  if (journeyAlertsSupported()) await handleJourneyAlertResponse(resp);
}

if (Platform.OS === 'android' || Platform.OS === 'ios') {
  try {
    TaskManager.defineTask(NOTIFICATION_TASK, async ({ data }) => {
      const d = data as any;
      if (d && typeof d === 'object' && 'actionIdentifier' in d) {
        await handleAnyJourneyResponse(d as Notifications.NotificationResponse);
      }
    });
    Notifications.registerTaskAsync(NOTIFICATION_TASK).catch(() => {});
    Notifications.addNotificationResponseReceivedListener((resp) => { void handleAnyJourneyResponse(resp); });
    // Opened from a tap while the app was closed.
    Notifications.getLastNotificationResponseAsync().then((r) => { void handleAnyJourneyResponse(r); }).catch(() => {});
  } catch { /* never block app start */ }
}
