/**
 * Head Out lock-screen prompts (12 Dec 2026, Callistus).
 *
 * While a journey's background tracking runs (headOutBgTracking.ts), every
 * fix is also judged by journeyAlertRules.evaluateFix(). When she reaches the
 * destination, or clearly goes a different way, the phone shows a local
 * notification with two buttons, so she can answer without opening DHARA:
 *
 *   "You've reached your destination"  [I've arrived safely] [Not yet]
 *   "Are you okay? You seem to be going a different way" [I'm safe] [I need help]
 *   (18 Dec 2026: no answer in 5 min = the server tells her circle.)
 *
 * - "I've arrived safely" closes the journey on the server with reason
 *   "arrived" (her circle gets "arrived safely"), stops tracking, and shows a
 *   short confirmation. No app opening needed (Android runs the action in the
 *   background through the notification task below).
 * - "Not yet" quiets the prompt for 10 minutes; "I'm safe" for 15 and tells
 *   the server, so her circle is NOT told.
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
  evaluateFix, emptyAlertState, snoozeArrived, acknowledgeDeviation, needsReroute, thinRoute,
  type AlertState, type AlertTarget, type Fix, type LatLng,
} from '@/src/women/journeyAlertRules';
import { haversineMeters } from '@/src/utils/mapValidation';
import { liveNotificationText, nextSpeed, sameText, checkinStageText, deadlineAlertText } from '@/src/women/headOutLiveText';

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
/** Last automatic re-plan from the background task: { journeyToken, at }. */
const K_REROUTE = 'headout_bg_reroute_v1';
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

// 20 Dec 2026 (Callistus): after arrival the pinned notification keeps
// [I'm safe] in front of her until the check-in time; at the check-in time a
// loud "You haven't checked in" is scheduled on the phone itself (fires even
// with DHARA closed). Server grace before her circle is told: 2 minutes
// (deadline_worker._GRACE_MINUTES).
export const CHECKIN_GRACE_MIN = 2;
export const CAT_LIVE_CHECKIN = 'headout-live-checkin';
export const CAT_DEADLINE = 'headout-deadline';
export const ACT_CHECKIN_SAFE = 'checkin_safe';
export const DEADLINE_NOTIF_ID = 'headout-deadline';
const K_DEADLINE = 'headout_deadline_notif_v1';

// 17 Dec 2026 (Callistus, "like Uber"): one pinned notification for the whole
// journey that updates itself as she moves, with buttons. Its own quiet
// channel (no sound, no vibration, so updates never buzz); the wrong-way
// prompt gets a loud channel of its own.
export const LIVE_CHANNEL_ID = 'journey-live';
export const ALERT_CHANNEL_ID = 'journey-wrong-way';
export const LIVE_NOTIF_ID = 'headout-live';
export const CAT_LIVE = 'headout-live';
export const CAT_HELP_CONFIRM = 'headout-help-confirm';
export const ACT_LIVE_HELP = 'live_help';
export const ACT_HELP_YES = 'help_yes';
export const ACT_HELP_CANCEL = 'help_cancel';
const K_LIVE = 'headout_live_notif_v1';
/** Re-post at most this often, unless the text changed a lot (arrival). */
const LIVE_MIN_GAP_MS = 12_000;

interface LiveState {
  journeyToken: string;
  startDistM: number;
  lastLat: number; lastLng: number; lastAt: number;
  speedMps: number | null;
  lastBody: string | null;
  lastPostAt: number;
}

export function journeyAlertsSupported(): boolean {
  return HEADOUT_BG_TRACKING && Platform.OS === 'android';
}

interface StoredTarget extends AlertTarget {
  journeyToken: string;
  /** Check-in time on this phone's clock (ms), when known. */
  dueAtMs?: number | null;
  /** false = she chose "If I don't respond: do nothing". */
  autoNotify?: boolean;
}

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
    await scheduleDeadlineAlert(t);
  } catch { /* prompts are a convenience: never break the journey */ }
}

/** Schedules (or moves, after Extend time) the loud check-in-time alert. */
async function scheduleDeadlineAlert(t: StoredTarget): Promise<void> {
  const due = t.dueAtMs != null && Number.isFinite(t.dueAtMs) ? Math.round(t.dueAtMs / 1000) * 1000 : null;
  const prev = await readJson<{ journeyToken: string; dueAtMs: number }>(K_DEADLINE);
  if (prev && prev.journeyToken === t.journeyToken && prev.dueAtMs === due) return;
  await cancelDeadlineAlert();
  if (due == null || due <= Date.now() + 5_000) return;
  const text = deadlineAlertText({ dueAtMs: due, graceMin: CHECKIN_GRACE_MIN, autoNotify: t.autoNotify });
  await Notifications.scheduleNotificationAsync({
    identifier: DEADLINE_NOTIF_ID,
    content: {
      title: text.title, body: text.body, sound: 'default',
      categoryIdentifier: CAT_DEADLINE,
      data: { dharaJourney: true, journeyToken: t.journeyToken, deadline: true, n: due },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(due), channelId: ALERT_CHANNEL_ID } as any,
  });
  await AsyncStorage.setItem(K_DEADLINE, JSON.stringify({ journeyToken: t.journeyToken, dueAtMs: due }));
}

async function cancelDeadlineAlert(): Promise<void> {
  try { await AsyncStorage.removeItem(K_DEADLINE); } catch { /* ignore */ }
  try { await Notifications.cancelScheduledNotificationAsync(DEADLINE_NOTIF_ID); } catch { /* ignore */ }
  try { await Notifications.dismissNotificationAsync(DEADLINE_NOTIF_ID); } catch { /* ignore */ }
}

export async function clearJourneyAlertTarget(): Promise<void> {
  try { await AsyncStorage.multiRemove([K_TARGET, K_STATE]); } catch { /* ignore */ }
  await cancelDeadlineAlert();
  await clearLiveNotification();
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
    await Notifications.setNotificationChannelAsync(LIVE_CHANNEL_ID, {
      name: 'Live journey (pinned)',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: null,
      enableVibrate: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync(ALERT_CHANNEL_ID, {
      name: 'Going a different way',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 500, 200, 500, 200, 700],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationCategoryAsync(CAT_LIVE, [
      { identifier: ACT_ARRIVED, buttonTitle: "I've arrived", options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: 'I need help', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_HELP_CONFIRM, [
      { identifier: ACT_HELP_YES, buttonTitle: 'Yes, send help', options: { opensAppToForeground: false } },
      { identifier: ACT_HELP_CANCEL, buttonTitle: 'Cancel', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_ARRIVED, [
      { identifier: ACT_ARRIVED, buttonTitle: "I've arrived safely", options: { opensAppToForeground: false } },
      { identifier: ACT_NOT_YET, buttonTitle: 'Not yet', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_DEVIATED, [
      { identifier: ACT_SAFE, buttonTitle: "I'm safe", options: { opensAppToForeground: false } },
      { identifier: ACT_HELP, buttonTitle: 'I need help', options: { opensAppToForeground: true } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_LIVE_CHECKIN, [
      { identifier: ACT_CHECKIN_SAFE, buttonTitle: "I'm safe", options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: 'I need help', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_DEADLINE, [
      { identifier: ACT_CHECKIN_SAFE, buttonTitle: "I'm safe", options: { opensAppToForeground: false } },
      { identifier: ACT_HELP, buttonTitle: 'I need help', options: { opensAppToForeground: true } },
    ]);
    setupDone = true;
  } catch { /* try again next time */ }
}

async function show(title: string, body: string, categoryIdentifier?: string, extra?: Record<string, unknown>, channelId = CHANNEL_ID) {
  await ensureJourneyAlertSetup();
  await Notifications.scheduleNotificationAsync({
    content: {
      title, body, sound: 'default',
      ...(categoryIdentifier ? { categoryIdentifier } : {}),
      data: { dharaJourney: true, ...(extra ?? {}) },
    },
    trigger: { channelId } as any,
  });
}

// ── Pinned live notification ────────────────────────────────────────────────

async function postLive(journeyToken: string, title: string, body: string, category: string = CAT_LIVE): Promise<void> {
  await ensureJourneyAlertSetup();
  await Notifications.scheduleNotificationAsync({
    identifier: LIVE_NOTIF_ID,
    content: {
      title, body, sticky: true, autoDismiss: false, sound: false,
      categoryIdentifier: category,
      // n: a fresh id per post, so a button on a later journey is never
      // mistaken for one already handled.
      data: { dharaJourney: true, journeyToken, live: true, n: Date.now() },
    },
    trigger: { channelId: LIVE_CHANNEL_ID } as any,
  });
}

/** Updates the pinned notification from one fix. Quiet, never throws. */
async function updateLive(journeyToken: string, target: StoredTarget, fix: Fix, nowMs: number): Promise<void> {
  if (fix.lat == null || fix.lng == null) return;
  const leftM = haversineMeters(fix.lat, fix.lng, target.destLat, target.destLng);
  let st = await readJson<LiveState>(K_LIVE);
  if (!st || st.journeyToken !== journeyToken) {
    st = { journeyToken, startDistM: Math.max(leftM, target.radiusM + 1), lastLat: fix.lat, lastLng: fix.lng, lastAt: nowMs, speedMps: null, lastBody: null, lastPostAt: 0 };
  } else {
    const moved = haversineMeters(st.lastLat, st.lastLng, fix.lat, fix.lng);
    const secs = (nowMs - st.lastAt) / 1000;
    st = { ...st, speedMps: moved < 5 && secs > 0 ? (st.speedMps ?? 0) * 0.7 : nextSpeed(st.speedMps, moved, secs), lastLat: fix.lat, lastLng: fix.lng, lastAt: nowMs };
    if (leftM > st.startDistM) st.startDistM = leftM;    // she went further away first
  }
  const live = liveNotificationText({ startDistM: st.startDistM, leftM, speedMps: st.speedMps, arrivalRadiusM: target.radiusM });
  const stage = checkinStageText({ near: live.done >= 1, dueAtMs: target.dueAtMs, nowMs, autoNotify: target.autoNotify });
  const text = stage ? { title: stage.title, body: stage.body, done: 1 } : live;
  const shown = stage ? `${stage.title}\n${stage.body}` : text.body;
  const due = !sameText(st.lastBody ? { body: st.lastBody } : null, { body: shown })
    && (nowMs - st.lastPostAt >= LIVE_MIN_GAP_MS || text.done >= 1 || !!stage);
  if (due) {
    await postLive(journeyToken, text.title, text.body, stage ? CAT_LIVE_CHECKIN : CAT_LIVE);
    st.lastBody = shown; st.lastPostAt = nowMs;
  }
  await AsyncStorage.setItem(K_LIVE, JSON.stringify(st));
}

/** Removes the pinned notification (journey over). Never throws. */
export async function clearLiveNotification(): Promise<void> {
  try { await AsyncStorage.removeItem(K_LIVE); } catch { /* ignore */ }
  try { await Notifications.dismissNotificationAsync(LIVE_NOTIF_ID); } catch { /* ignore */ }
}

async function restoreLive(journeyToken: string, note?: string): Promise<void> {
  const st = await readJson<LiveState>(K_LIVE);
  const last = st?.lastBody ?? 'Your trusted circle can see where you are.';
  // A check-in stage was stored as "title\nbody": put it back with its I'm safe button.
  const target = await readJson<StoredTarget>(K_TARGET);
  const stage = target && target.journeyToken === journeyToken
    ? checkinStageText({ near: !!st && haversineMeters(st.lastLat, st.lastLng, target.destLat, target.destLng) <= target.radiusM, dueAtMs: target.dueAtMs, nowMs: Date.now(), autoNotify: target.autoNotify })
    : null;
  if (stage && !note) { await postLive(journeyToken, stage.title, stage.body, CAT_LIVE_CHECKIN).catch(() => {}); return; }
  const body = stage ? stage.body : last;
  await postLive(journeyToken, note ?? 'Head Out · sharing your live location', body, stage ? CAT_LIVE_CHECKIN : CAT_LIVE).catch(() => {});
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
    await updateLive(journeyToken, target, fix, nowMs).catch(() => {});
    await maybeReroute(journeyToken, target, fix, nowMs).catch(() => {});
    // With the Head Out screen open she already sees the same question there.
    if (!prompt || AppState.currentState === 'active') return;
    if (prompt === 'arrived') {
      await show("You've reached your destination",
        'Let your trusted circle know you arrived safely?', CAT_ARRIVED, { journeyToken });
    } else {
      await show('Are you okay? You seem to be going a different way',
        "You're moving away from your destination. Tap I'm safe, or your trusted circle is told in 5 minutes.",
        CAT_DEVIATED, { journeyToken }, ALERT_CHANNEL_ID);
      // The server starts the 5-minute clock; no answer = her circle is told.
      await reportDeviation(journeyToken, 'asked');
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
  if (await alreadyHandled(`${id}:${action}:${data.n ?? ''}`)) return;
  const journeyToken = typeof data.journeyToken === 'string' ? data.journeyToken : null;
  const fromLive = !!data.live;
  // The pinned live notification stays: only its buttons change below.
  if (!fromLive || action === ACT_ARRIVED) { try { await Notifications.dismissNotificationAsync(id); } catch { /* ignore */ } }

  // Live notification: "I need help" asks once more right there, so a
  // pocket tap never alerts anyone; "Yes, send help" alerts her circle
  // without opening the app (same server call as the Help button).
  if (fromLive && journeyToken && action === ACT_LIVE_HELP) {
    await postLive(journeyToken, 'Send a help alert to your trusted circle?',
      'They get your live location. Tap "Yes, send help" to confirm.', CAT_HELP_CONFIRM).catch(() => {});
    return;
  }
  if (fromLive && journeyToken && action === ACT_HELP_CANCEL) {
    await restoreLive(journeyToken);
    return;
  }
  if (fromLive && journeyToken && action === ACT_HELP_YES) {
    const sent = await sendHelp(journeyToken);
    await restoreLive(journeyToken, sent
      ? '🆘 Help alert sent · your circle can see you live'
      : "Couldn't send help. Open DHARA or call 112");
    if (!sent) openHeadOut({ help: '1' });
    return;
  }

  const now = Date.now();
  if (action === ACT_NOT_YET || action === ACT_SAFE) {
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    const next = action === ACT_NOT_YET ? snoozeArrived(state, now) : acknowledgeDeviation(state, now);
    await AsyncStorage.setItem(K_STATE, JSON.stringify(next)).catch(() => {});
    if (action === ACT_SAFE && journeyToken) await reportDeviation(journeyToken, 'fine');
    return;
  }
  if (action === ACT_ARRIVED && journeyToken) {
    await closeArrived(journeyToken);
    return;
  }
  // 20 Dec 2026: "I'm safe" on the pinned check-in notification or the
  // check-in-time alert = check in (same as the app's I'm safe button).
  if (action === ACT_CHECKIN_SAFE && journeyToken) {
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    await closeArrived(journeyToken, state.arrivedNotifiedAtMs != null ? 'arrived' : null);
    return;
  }
  if (action === ACT_HELP) {
    openHeadOut({ help: '1' });
    return;
  }
  // A tap on the notification itself (or the "couldn't reach" note).
  openHeadOut(data.openHelp ? { help: '1' } : {});
}

// ── Off the drawn road: plan a fresh route (18 Dec 2026, Callistus) ────────
// "Auto routing": when she leaves the road she was shown (a detour, a short
// cut, a closed street), the phone asks for a new route from where she is,
// at most once a minute, and saves it on the journey so her trusted circle's
// map shows the new line too. With the Head Out screen open, the screen does
// the same itself, so this runs only when DHARA is in the background.
async function maybeReroute(journeyToken: string, target: StoredTarget, fix: Fix, nowMs: number): Promise<void> {
  if (AppState.currentState === 'active') return;
  const last = await readJson<{ journeyToken: string; at: number }>(K_REROUTE);
  const lastAt = last && last.journeyToken === journeyToken ? last.at : null;
  if (!needsReroute(target.route, fix, lastAt, nowMs)) return;
  await AsyncStorage.setItem(K_REROUTE, JSON.stringify({ journeyToken, at: nowMs }));
  const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
  if (!auth) return;
  const { destLat, destLng } = target;
  const r = await fetch(
    `${API_BASE}/api/geo/directions?origin_lat=${fix.lat}&origin_lng=${fix.lng}`
    + `&dest_lat=${destLat}&dest_lng=${destLng}`,
    { headers: { Authorization: `Bearer ${auth}` } },
  );
  if (!r.ok) return;
  const data = await r.json().catch(() => null);
  // Only a real road route: a straight "approximate" line would re-plan again
  // every minute without ever matching the road she is on.
  if (!data || data.provider !== 'google' || !Array.isArray(data.polyline) || data.polyline.length < 2) return;
  const points = data.polyline as LatLng[];
  const current = await readJson<StoredTarget>(K_TARGET);
  if (!current || current.journeyToken !== journeyToken
      || current.destLat !== target.destLat || current.destLng !== target.destLng) return;
  await AsyncStorage.setItem(K_TARGET, JSON.stringify({ ...current, route: thinRoute(points, 300) }));
  await fetch(`${API_BASE}/api/journey/status/${journeyToken}/route`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
    body: JSON.stringify({
      points: thinRoute(points, 1500),
      distance_m: data.distance_meters ?? null,
      duration_s: data.duration_seconds ?? null,
      from_lat: fix.lat, from_lng: fix.lng,
    }),
  }).catch(() => {});
}

/**
 * Tell the server about the "Are you okay?" question (18 Dec 2026).
 * 'asked': the 5-minute clock starts; no answer = her circle is told
 * (deadline_worker). 'fine': she answered, nothing is sent. Never throws.
 */
export async function reportDeviation(journeyToken: string, state: 'asked' | 'fine', auth?: string | null): Promise<boolean> {
  try {
    const token = auth ?? await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (!token) return false;
    const r = await fetch(`${API_BASE}/api/journey/status/${journeyToken}/deviation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ state }),
    });
    return r.ok;
  } catch { return false; }
}

function openHeadOut(params: Record<string, string>) {
  // A short wait: on a cold start the router mounts after this module runs.
  setTimeout(() => {
    try { router.push({ pathname: '/women/head-out', params }); } catch { /* app not ready: it opens on Home */ }
  }, 800);
}

async function sendHelp(journeyToken: string): Promise<boolean> {
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (!auth) return false;
    const r = await fetch(`${API_BASE}/api/journey/status/${journeyToken}/help`, {
      method: 'POST', headers: { Authorization: `Bearer ${auth}` },
    });
    return r.ok;
  } catch { return false; }
}

async function closeArrived(journeyToken: string, reason: 'arrived' | null = 'arrived'): Promise<void> {
  let ok = false;
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (auth) {
      const r = await fetch(`${API_BASE}/api/journey/status/${journeyToken}/safe`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify(reason ? { reason } : {}),
      });
      ok = r.ok;
    }
  } catch { /* ok stays false */ }
  if (!ok) {
    await show("Couldn't reach DHARA",
      "Your circle hasn't been told yet. Tap to open DHARA and confirm you arrived.").catch(() => {});
    return;
  }
  await clearLiveNotification();
  await cancelDeadlineAlert();
  // Same clean-up the app does after "I arrived": tracking off, journey gone
  // from this phone; the screen shows "You're marked safe" when next opened.
  try { await Location.stopLocationUpdatesAsync(BG_TASK); } catch { /* not running */ }
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || saved.journeyToken === journeyToken) await AsyncStorage.removeItem(SESSION_KEY);
    await AsyncStorage.multiRemove([K_BG_CTX, K_TARGET, K_STATE, K_REROUTE]);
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
