/**
 * D-42: Uber/Rapido-style live tracking for Head Out, behind
 * EXPO_PUBLIC_HEADOUT_BG_TRACKING (default OFF).
 *
 * While a journey is active — and ONLY then — an Android foreground service
 * with a visible notification keeps sending location updates to the existing
 * PATCH /api/journey/status/{token}/location endpoint, even with the app
 * closed or the screen off. The server throttles (8 s), keeps only
 * last_location + a short location_log, and the A12 retention tiers apply
 * unchanged: the live trail dies with the journey; nothing new is stored.
 *
 * Hard conditions (owner mandate, 26 Nov, recorded in D-42):
 *  - per-journey opt-in, after the Play "prominent disclosure" screen, BEFORE
 *    any OS permission ask (BgTrackingDisclosure.tsx renders it; this module
 *    refuses to start without `disclosureAgreed: true`);
 *  - auto-stop at arrival/check-in ("I'm safe"), stop-sharing, and timeout —
 *    the app stops it on those actions, and the background task itself
 *    self-stops past the journey's hard deadline, so a killed app can never
 *    leave tracking running;
 *  - Family Journey untouched: this module is only ever started from the Head
 *    Out active screen with a Head Out journey token.
 *
 * Android only. iOS background location is a separate ticket (needs its own
 * plist strings and review); on iOS/web every call here is a safe no-op.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { storage } from '@/src/utils/storage';
import { API_BASE } from '@/src/auth';
import { outsideWords } from '../lang/outside';
import { onJourneyFix, clearJourneyAlertTarget, heldRouteVersion, adoptServerRoute, askNotMoving, flushPendingAnswer } from '@/src/women/headOutJourneyAlerts';
import { parseServerRoute, withRouteVersion } from './serverRoute';
import { fetchWithTimeout, valueWithin } from '../utils/fetchTimeout';

export const HEADOUT_BG_TRACKING = process.env.EXPO_PUBLIC_HEADOUT_BG_TRACKING === 'true';

// 21 Dec 2026: v2 = new Android channel for the location-service notice at
// LOW importance (the v1 channel was MIN and Android won't raise a channel's
// importance once it exists on a phone).
export const BG_TASK = 'headout-journey-location-v2';
const OLD_SERVICE_CHANNEL_ID = 'com.msafesolutions.dhara:headout-journey-location';
const K_CTX = 'headout_bg_tracking_ctx_v1';
const K_LAST_SENT = 'headout_bg_last_sent_v1';
import { shouldSendFix, STILL_HEARTBEAT_MS } from './sendRule';
export { shouldSendFix, STILL_HEARTBEAT_MS };
/** 21 Dec 2026: no step of the pocket task may wait forever (a hung upload or
 * notification call in deep sleep would hold up every later fix). */
const UPLOAD_TIMEOUT_MS = 10_000;
const STEP_TIMEOUT_MS = 8_000;
const PENDING_TIMEOUT_MS = 14_000;
/** When the fix now being sent started, or null. Older than BUSY_MAX_MS = stuck: ignore it. */
let busySince: number | null = null;
const BUSY_MAX_MS = 30_000;
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> => valueWithin(p, ms, undefined);

// Same key auth.tsx uses (secure store) — read-only here, never copied out.
const AUTH_TOKEN_KEY = 'gk_token';

/** What the background task needs to know, written at start, removed at stop. */
export interface BgTrackingCtx {
  journeyToken: string;
  /** ISO time past which the task must stop itself even if the app never
   * comes back: the journey's deadline plus the grace below. */
  autoStopAt: string;
  startedAt: string;
}

/** Timeout guard: how long past the journey's expected check-in the service
 * may run before self-stopping.
 * 19 Dec 2026 (Callistus): a MISSED check-in is exactly when her circle needs
 * to see where she is, so sharing now keeps going after the check-in time
 * (was 45 min) until she ends the journey, for at most 3 hours. After that
 * her circle keeps seeing her last location. Same window as the Head Out
 * screen (SHARE_AFTER_MISSED_MS). */
export const AUTO_STOP_GRACE_MS = 3 * 60 * 60 * 1000;
export const SHARE_AFTER_MISSED_MS = AUTO_STOP_GRACE_MS;

/** Pure: compute the task's self-stop time from the journey's deadline. */
export function computeAutoStopAt(expectedCheckinAtIso: string | null, nowIso: string): string {
  const base = expectedCheckinAtIso ? Date.parse(expectedCheckinAtIso) : NaN;
  const now = Date.parse(nowIso);
  const from = Number.isFinite(base) ? base : now;
  return new Date(from + AUTO_STOP_GRACE_MS).toISOString();
}

/** Pure: should the background task stop itself? */
export function shouldAutoStop(ctx: Pick<BgTrackingCtx, 'autoStopAt'> | null, nowIso: string): boolean {
  if (!ctx) return true;             // no context = no journey = nothing to track
  const stopAt = Date.parse(ctx.autoStopAt);
  return !Number.isFinite(stopAt) || Date.parse(nowIso) >= stopAt;
}

/** Pure: the upload body for one fix — same shape useJourneyGPS sends, so the
 * server's A07 rules (true capture time, source must be 'gps') hold. */
export function buildLocationBody(loc: { coords: { latitude: number; longitude: number; accuracy: number | null }; timestamp: number }, nowMs: number) {
  return {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? undefined,
    area: '',                                   // reverse-geocoding stays on-device, foreground only
    source: 'gps' as const,
    age_seconds: Math.max(0, Math.round((nowMs - loc.timestamp) / 1000)),
  };
}

const bgSupported = () => HEADOUT_BG_TRACKING && Platform.OS === 'android';

async function readCtx(): Promise<BgTrackingCtx | null> {
  try {
    const raw = await AsyncStorage.getItem(K_CTX);
    return raw ? (JSON.parse(raw) as BgTrackingCtx) : null;
  } catch { return null; }
}

async function stopUpdates(): Promise<void> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) {
      await Location.stopLocationUpdatesAsync(BG_TASK);
    }
  } catch { /* already stopped or task never registered */ }
  AsyncStorage.removeItem(K_CTX).catch(() => {});
  void clearJourneyAlertTarget();   // no journey: no arrival / different-way prompts
}

// ── The background task ──────────────────────────────────────────────────────
// Defined at module scope (TaskManager requirement) and registered on app
// start via the import in app/_layout.tsx, so fixes delivered to a cold,
// headless process still reach the handler.
if (bgSupported()) {
  TaskManager.defineTask(BG_TASK, async ({ data, error }) => {
    if (error) return;
    // 23 Dec 2026: one location at a time. On a weak signal each one can take
    // seconds; letting them pile up made them all go out in one late burst.
    // The next fix is 2 s away, so skipping one loses nothing. Judged by the
    // clock, not a timer: timers can be paused in the pocket.
    const startedAt = Date.now();
    if (busySince != null && startedAt - busySince < BUSY_MAX_MS) return;
    busySince = startedAt;
    try { await handleFix(data); } finally { if (busySince === startedAt) busySince = null; }
  });
}

async function handleFix(data: unknown): Promise<void> {
  const ctx = await readCtx();
  const now = Date.now();
  if (shouldAutoStop(ctx, new Date(now).toISOString())) {
    await stopUpdates();                       // timeout / no journey: self-stop
    return;
  }
  const locations = (data as { locations?: Array<any> } | undefined)?.locations ?? [];
  const latest = locations[locations.length - 1];
  if (!latest) return;
  let authToken: string | null = null;
  try { authToken = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null); } catch { /* stay null */ }
  if (!authToken || !ctx) return;              // signed out mid-journey: upload nothing
  // 23 Dec 2026: a tap made with no signal goes first. After "I'm safe" no
  // location leaves the phone any more, told or not (same as in the app).
  const pending = await withTimeout(flushPendingAnswer(ctx.journeyToken).catch(() => 'none' as const), PENDING_TIMEOUT_MS);
  if (pending === undefined || pending === 'safe') return;   // no answer in time: the next fix asks again
  const lat = latest.coords?.latitude, lng = latest.coords?.longitude;
  let lastSent: { lat: number; lng: number; at: number; t?: string } | null = null;
  try { lastSent = JSON.parse((await AsyncStorage.getItem(K_LAST_SENT)) ?? 'null'); } catch { /* none */ }
  if (lastSent && lastSent.t !== ctx.journeyToken) lastSent = null;
  if (typeof lat === 'number' && typeof lng === 'number' && !shouldSendFix(lastSent, lat, lng, now)) return;
  try {
    // 21 Dec 2026: say which route this phone holds; the server sends back
    // the one it re-planned, so the lock-screen checks follow it too.
    const routeV = (await withTimeout(heldRouteVersion(ctx.journeyToken), STEP_TIMEOUT_MS)) ?? '';
    const resp = await fetchWithTimeout(withRouteVersion(`${API_BASE}/api/journey/status/${ctx.journeyToken}/location`, routeV), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ ...buildLocationBody(latest, now), heartbeat: true }),
    }, UPLOAD_TIMEOUT_MS);
    if (typeof lat === 'number' && typeof lng === 'number') {
      AsyncStorage.setItem(K_LAST_SENT, JSON.stringify({ lat, lng, at: now, t: ctx.journeyToken })).catch(() => {});
    }
    if (resp.ok) {
      const answer = await withTimeout(resp.json().catch(() => null), STEP_TIMEOUT_MS);
      const sr = parseServerRoute(answer);
      if (sr) await withTimeout(adoptServerRoute(ctx.journeyToken, sr, now), STEP_TIMEOUT_MS);
      // 21 Dec 2026: the server asks "Are you okay?" (not moving): loud on
      // the trip card in the pocket, once per question.
      const chk = (answer as { check?: { kind?: string; asked_at?: string } } | null)?.check;
      if (chk?.kind === 'not_moving' && typeof chk.asked_at === 'string') {
        await withTimeout(askNotMoving(ctx.journeyToken, chk.asked_at), STEP_TIMEOUT_MS);
      }
    }
  } catch { /* offline: the next fix retries; nothing is queued on-device */ }
  // A waiting "help" keeps the trip card to itself until it is sent.
  if (pending === 'help_waiting') return;
  // 12 Dec 2026: arrival / different-way prompts on the lock screen. Judged
  // on the phone from the same fix, so it works offline too.
  await withTimeout(onJourneyFix(ctx.journeyToken, {
    lat: latest.coords?.latitude, lng: latest.coords?.longitude,
    accuracy: latest.coords?.accuracy ?? null,
  }), STEP_TIMEOUT_MS);
}

/**
 * Start the foreground-service tracking for one journey. Refuses unless the
 * per-journey disclosure was agreed (Play prominent disclosure comes BEFORE
 * any OS permission ask). Returns what happened so the screen can say it.
 */
export async function startJourneyBgTracking(opts: {
  journeyToken: string;
  expectedCheckinAt: string | null;
  disclosureAgreed: boolean;
}): Promise<'started' | 'unsupported' | 'no_disclosure' | 'fg_denied' | 'bg_denied' | 'failed'> {
  if (!bgSupported()) return 'unsupported';
  if (!opts.disclosureAgreed) return 'no_disclosure';
  try {
    let fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') return 'fg_denied';
    // 21 Dec 2026 (Callistus: "no live location when the app is in the
    // background"): this used to stop here unless "Allow all the time" was
    // set, so most phones (which only get "While using the app") never shared
    // from the pocket. A location foreground service started while DHARA is
    // on screen keeps getting location with the app closed or the phone
    // locked under "While using the app" too (expo-location: "a user-initiated
    // foreground service with notification does NOT require the background
    // location permission"). "Allow all the time" stays an optional extra,
    // asked by KeepSharingCard only if this fails.
    const ctx: BgTrackingCtx = {
      journeyToken: opts.journeyToken,
      autoStopAt: computeAutoStopAt(opts.expectedCheckinAt, new Date().toISOString()),
      startedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(K_CTX, JSON.stringify(ctx));
    await quietLocationServiceNotice();
    const { say } = await outsideWords();
    await Location.startLocationUpdatesAsync(BG_TASK, {
      // 20 Dec 2026 (Callistus: "very very precise"): navigation-grade GPS,
      // every 2 s / 3 m (server accepts one every 1 s). Standing still sends
      // nothing (3 m rule), which saves battery.
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 2_000,
      // 21 Dec 2026: 0 m so a still phone still gets a fix every few seconds;
      // the task sends one only on 3 m of movement or every 15 s (heartbeat).
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        // The visible notification D-42 requires: honest about what runs and why.
        notificationTitle: say('DHARA — journey sharing is on'),
        notificationBody: say('Your trusted circle can see where you are. Sharing stops when you arrive or end the journey.'),
        notificationColor: '#0B2545',
        killServiceOnDestroy: false,             // keep tracking with the app swiped away
      },
    });
    return 'started';
  } catch {
    await stopUpdates();
    return 'failed';
  }
}

/**
 * 20 Dec 2026 (Callistus, "one clean notification"): Android makes every app
 * that uses location in the background show its own notice, and it can't be
 * removed. Its channel (expo-location names it "<package>:<task>") is created
 * here first at MIN importance, so the notice folds into one quiet line at
 * the bottom with no sound and no status-bar icon, and DHARA's own trip card
 * is the one she sees. Lowering works on phones that already have the channel
 * unless she changed it herself. Never throws.
 */
export const LOCATION_SERVICE_CHANNEL_ID = `com.msafesolutions.dhara:${BG_TASK}`;
async function quietLocationServiceNotice(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const N = await import('expo-notifications');
    const { say } = await outsideWords();
    await N.setNotificationChannelAsync(LOCATION_SERVICE_CHANNEL_ID, {
      name: say('Location service (required by Android)'),
      description: say("Android shows this while DHARA shares your journey. Your trip card shows the details."),
      // 21 Dec 2026 (Callistus: live location stopped in the pocket after a
      // while): LOW, not MIN. Still silent and collapsed, but a fully hidden
      // service notice lets some phones (vivo, OPPO, Xiaomi...) treat the
      // trip as unimportant and pause its location sooner.
      importance: N.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      showBadge: false,
    });
    await N.deleteNotificationChannelAsync(OLD_SERVICE_CHANNEL_ID).catch(() => {});
  } catch { /* the notice still works, just less quiet */ }
}

/** 21 Dec 2026: Extend time moved the check-in; the running service keeps
 * sharing until 3 h after the NEW check-in time. Never throws. */
export async function updateBgTrackingDeadline(journeyToken: string, expectedCheckinAt: string | null): Promise<void> {
  try {
    const ctx = await readCtx();
    if (!ctx || ctx.journeyToken !== journeyToken || !expectedCheckinAt) return;
    const autoStopAt = computeAutoStopAt(expectedCheckinAt, new Date().toISOString());
    if (Date.parse(autoStopAt) > Date.parse(ctx.autoStopAt)) {
      await AsyncStorage.setItem(K_CTX, JSON.stringify({ ...ctx, autoStopAt }));
    }
  } catch { /* the service keeps its old stop time */ }
}

/** Stop tracking (arrival / "I'm safe" / check-in close / stop sharing / journey gone). */
export async function stopJourneyBgTracking(): Promise<void> {
  if (!HEADOUT_BG_TRACKING || Platform.OS === 'web') return;
  await stopUpdates();
}

/** Safety net for app launches: if the service is running but the given
 * journey is no longer the active one (or none is), stop it. */
export async function reconcileBgTracking(activeJourneyToken: string | null): Promise<void> {
  if (!bgSupported()) return;
  const ctx = await readCtx();
  if (!ctx) { await stopUpdates(); return; }
  if (!activeJourneyToken || ctx.journeyToken !== activeJourneyToken
      || shouldAutoStop(ctx, new Date().toISOString())) {
    await stopUpdates();
  }
}

/** For the active screen's status line. */
export async function isBgTrackingRunning(): Promise<boolean> {
  if (!bgSupported()) return false;
  try { return await Location.hasStartedLocationUpdatesAsync(BG_TASK); } catch { return false; }
}
