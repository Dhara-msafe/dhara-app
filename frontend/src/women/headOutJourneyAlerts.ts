/**
 * Head Out lock-screen prompts (12 Dec 2026, Callistus).
 *
 * While a journey's background tracking runs (headOutBgTracking.ts), every
 * fix is also judged by journeyAlertRules.evaluateFix(). When she reaches the
 * destination, or clearly goes a different way, the phone shows a local
 * notification with two buttons, so she can answer without opening DHARA:
 *
 *   "You've reached your destination"  [I've arrived safely] [Not yet]
 *   "Are you okay? You seem to be going a different way" [I'm okay] [I need help]
 *   (18 Dec 2026: no answer in 5 min = the server tells her circle.)
 *
 * - "I've arrived safely" closes the journey on the server with reason
 *   "arrived" (her circle gets "arrived safely"), stops tracking, and shows a
 *   short confirmation. No app opening needed (Android runs the action in the
 *   background through the notification task below).
 * - "Not yet" quiets the prompt for 10 minutes; "I'm okay" for 15 and tells
 *   the server, so her circle is NOT told. The journey carries on.
 * - "I need help" OPENS the app on a help screen, so nothing is ever sent to
 *   anyone by an accidental tap on the lock screen.
 *
 * 20 Dec 2026 (Callistus, "clean, Uber style"): all of this lives on ONE trip
 * card (the pinned notification). It changes in place: "6.2 km to go" ->
 * "You've arrived ✓" (one beep) -> "You haven't checked in" -> "Your trusted
 * circle was told", and "Are you okay?" (loud) when going a different way.
 * The only other one is the check-in-time alarm, scheduled so it beeps even
 * with DHARA closed; the next location fix folds it back into the card.
 *
 * 23 Dec 2026 (answering "Are you okay?" ended the journey): the
 * answer put the normal card back at once, with "I've arrived" exactly where
 * the answer button had been, so a second tap closed the trip. Now
 *   - "Are you okay?" is answered with "I'm okay", never the "I'm safe" that
 *     ends a journey, and the card says the journey continues;
 *   - for a few seconds after the buttons change, a tap on a button that ends
 *     the journey is not taken (END_TAP_GUARD_MS);
 *   - "I've arrived" and "I'm safe" away from the destination ask once more,
 *     with the harmless "No, keep sharing" first;
 *   - "arrived" is only ever sent from the destination itself. Ended anywhere
 *     else, her circle is told the journey ended, not that she arrived.
 *
 * 29 Dec 2026 (Callistus): "I'm safe" no longer ends anything. It tells her
 * circle she is safe, takes back an open help or missed check-in, moves a
 * check-in time that is due to 15 minutes from now, and the journey and the
 * live location go on. Only "I've arrived" ends it. After a help alert the
 * card keeps [I'm safe] [I've arrived] in front of her.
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
import { outsideWords } from '../lang/outside';
import { API_BASE } from '@/src/auth';
import { fetchWithTimeout } from '@/src/utils/fetchTimeout';
import { closeOutcome } from '@/src/safety/journeyAlarm';
import {
  evaluateFix, emptyAlertState, snoozeArrived, acknowledgeDeviation, needsReroute, thinRoute, routeKey,
  type AlertState, type AlertTarget, type Fix, type LatLng,
} from '@/src/women/journeyAlertRules';
import { haversineMeters } from '@/src/utils/mapValidation';
import type { ServerRoute } from '@/src/women/serverRoute';
import { tripEtaSeconds, pushPaceSample } from './etaMath';
import type { EtaRoute, PaceSample } from './etaMath';
import { mergePending, pendingFor, PENDING_TEXT, type PendingAnswer } from './pendingAnswer';
import { liveNotificationText, nextSpeed, sameText, checkinStageText, deadlineAlertText, clockText } from '@/src/women/headOutLiveText';

const HEADOUT_BG_TRACKING = process.env.EXPO_PUBLIC_HEADOUT_BG_TRACKING === 'true';
// Same names as headOutBgTracking.ts / index.tsx (not imported, to keep this
// module free of an import cycle with the location task).
const BG_TASK = 'headout-journey-location-v2';   // same as headOutBgTracking.BG_TASK
const K_BG_CTX = 'headout_bg_tracking_ctx_v1';
const SESSION_KEY = 'ws_head_out_session';
const AUTH_TOKEN_KEY = 'gk_token';

const K_TARGET = 'headout_alert_target_v1';
const K_STATE = 'headout_alert_state_v1';
/** A tap that has not reached the server yet (see pendingAnswer.ts). */
const K_PENDING = 'headout_pending_answer_v1';
/** When a tap (or the end of a question) last changed the card's buttons. */
const K_SWAPPED = 'headout_card_swapped_v1';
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
/** 29 Dec 2026: at the destination, before the check-in time. */
export const CAT_LIVE_THERE = 'headout-live-there';
/** After a help alert, or a missed check-in at the destination. */
export const CAT_LIVE_SAFE = 'headout-live-safe';
export const CAT_DEADLINE = 'headout-deadline';
export const ACT_CHECKIN_SAFE = 'checkin_safe';
/** 23 Dec 2026 (his pick): "+15 min" next to I'm safe, only on a tap. */
export const ACT_ADD15 = 'add15';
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
/** 23 Dec 2026: "I've arrived" away from the destination asks once more. */
export const CAT_END_CONFIRM = 'headout-end-confirm';
export const ACT_KEEP_SHARING = 'keep_sharing';
export const ACT_END_YES = 'end_yes';
/** After the buttons change, a tap that would end the journey is not taken. */
export const END_TAP_GUARD_MS = 6_000;
/** "I'm safe" ends nothing, so only a double tap is ignored. */
export const SAFE_TAP_GUARD_MS = 2_000;
/** How long "journey continues" / the "End your journey?" question stay. */
const OKAY_NOTE_MS = 10_000;
const END_CONFIRM_MS = 60_000;
/** GPS slack around the destination before ending asks once more. */
const END_NEAR_EXTRA_M = 150;
/** A place older than this no longer says she is at the destination. */
const END_PLACE_MAX_AGE_MS = 15 * 60_000;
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
  /** 20 Dec 2026: what the one trip card shows now. */
  lastTitle?: string | null;
  stage?: 'soon' | 'arrived' | 'missed' | 'told' | null;
  /** She is inside the arrival circle (which buttons the card needs). */
  near?: boolean;
  /** A help alert went out and she hasn't said she is safe since. */
  helpOpen?: boolean;
  /** "Are you okay?" stays on the card until answered or until this time. */
  holdUntil?: number | null;
  /** 22 Dec 2026: recent {t, d} readings for the real-pace arrival time. */
  pace?: PaceSample[];
}

export function journeyAlertsSupported(): boolean {
  return HEADOUT_BG_TRACKING && Platform.OS === 'android';
}

interface StoredTarget extends AlertTarget {
  journeyToken: string;
  /** Check-in time on this phone's clock (ms), when known. */
  dueAtMs?: number | null;
  /** false = she chose "If I don't respond: do nothing", or no one follows this trip. */
  autoNotify?: boolean;
  /** 21 Dec 2026: computed_at of the server route held in `route`. */
  routeV?: string | null;
  /** 22 Dec 2026: the route's time and where she stood when it was planned,
   *  so the trip card shows the same arrival time as the screen. */
  eta?: EtaRoute | null;
  /** Minutes before the check-in time that the card asks her to check in. */
  remindMin?: number | null;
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
  const { say } = await outsideWords();
  await Notifications.scheduleNotificationAsync({
    identifier: DEADLINE_NOTIF_ID,
    content: {
      title: say(text.title), body: say(text.body), sound: 'default',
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
  try { await AsyncStorage.multiRemove([K_TARGET, K_STATE, K_PENDING]); } catch { /* ignore */ }
  await cancelDeadlineAlert();
  await clearLiveNotification();
}

// ── Channel + buttons ───────────────────────────────────────────────────────

/** The language the channels and buttons were last written in. */
let setupLang: string | null = null;
export async function ensureJourneyAlertSetup(): Promise<void> {
  if (!journeyAlertsSupported()) return;
  const { lang, say } = await outsideWords();
  if (setupLang === lang) return;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: say('Journey check-ins'),
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync(LIVE_CHANNEL_ID, {
      name: say('Live journey (pinned)'),
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: null,
      enableVibrate: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync(ALERT_CHANNEL_ID, {
      name: say('Going a different way'),
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 500, 200, 500, 200, 700],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationCategoryAsync(CAT_LIVE, [
      { identifier: ACT_ARRIVED, buttonTitle: say("I've arrived"), options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_HELP_CONFIRM, [
      { identifier: ACT_HELP_YES, buttonTitle: say('Yes, send help'), options: { opensAppToForeground: false } },
      { identifier: ACT_HELP_CANCEL, buttonTitle: say('Cancel'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_ARRIVED, [
      { identifier: ACT_ARRIVED, buttonTitle: say("I've arrived safely"), options: { opensAppToForeground: false } },
      { identifier: ACT_NOT_YET, buttonTitle: say('Not yet'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_DEVIATED, [
      { identifier: ACT_SAFE, buttonTitle: say("I'm okay"), options: { opensAppToForeground: false } },
      { identifier: ACT_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: true } },
    ]);
    // The harmless answer first: it lands where "I've arrived" just was.
    await Notifications.setNotificationCategoryAsync(CAT_END_CONFIRM, [
      { identifier: ACT_KEEP_SHARING, buttonTitle: say('No, keep sharing'), options: { opensAppToForeground: false } },
      { identifier: ACT_ADD15, buttonTitle: say('+15 min'), options: { opensAppToForeground: false } },
      { identifier: ACT_END_YES, buttonTitle: say('Yes, end it'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_LIVE_THERE, [
      { identifier: ACT_ARRIVED, buttonTitle: say("I've arrived"), options: { opensAppToForeground: false } },
      { identifier: ACT_ADD15, buttonTitle: say('+15 min'), options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_LIVE_SAFE, [
      { identifier: ACT_CHECKIN_SAFE, buttonTitle: say("I'm safe"), options: { opensAppToForeground: false } },
      { identifier: ACT_ARRIVED, buttonTitle: say("I've arrived"), options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: false } },
    ]);
    // 23 Dec 2026 (Callistus's pick): I'm safe first (checks in; the trip goes
    // on), "+15 min" only moves the check-in time when tapped, I need help.
    await Notifications.setNotificationCategoryAsync(CAT_LIVE_CHECKIN, [
      { identifier: ACT_CHECKIN_SAFE, buttonTitle: say("I'm safe"), options: { opensAppToForeground: false } },
      { identifier: ACT_ADD15, buttonTitle: say('+15 min'), options: { opensAppToForeground: false } },
      { identifier: ACT_LIVE_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync(CAT_DEADLINE, [
      { identifier: ACT_CHECKIN_SAFE, buttonTitle: say("I'm safe"), options: { opensAppToForeground: false } },
      { identifier: ACT_ADD15, buttonTitle: say('+15 min'), options: { opensAppToForeground: false } },
      { identifier: ACT_HELP, buttonTitle: say('I need help'), options: { opensAppToForeground: true } },
    ]);
    setupLang = lang;
  } catch { /* try again next time */ }
}

async function show(title: string, body: string, categoryIdentifier?: string, extra?: Record<string, unknown>, channelId = CHANNEL_ID) {
  await ensureJourneyAlertSetup();
  const { say } = await outsideWords();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: say(title), body: say(body), sound: 'default',
      ...(categoryIdentifier ? { categoryIdentifier } : {}),
      data: { dharaJourney: true, ...(extra ?? {}) },
    },
    trigger: { channelId } as any,
  });
}

// ── Pinned live notification ────────────────────────────────────────────────

/** Which buttons the trip card needs right now. */
function cardButtons(st: Pick<LiveState, 'stage' | 'near' | 'helpOpen'> | null | undefined): string {
  if (!st) return CAT_LIVE;
  if (st.helpOpen) return CAT_LIVE_SAFE;
  if (st.stage === 'arrived') return CAT_LIVE_THERE;
  if (st.stage === 'missed' || st.stage === 'told') return st.near ? CAT_LIVE_SAFE : CAT_LIVE_CHECKIN;
  return st.stage ? CAT_LIVE_CHECKIN : CAT_LIVE;
}

let postSeq = 0;
async function postLive(journeyToken: string, title: string, body: string, category: string = CAT_LIVE, channelId: string = LIVE_CHANNEL_ID): Promise<void> {
  await ensureJourneyAlertSetup();
  const { say } = await outsideWords();
  await Notifications.scheduleNotificationAsync({
    identifier: LIVE_NOTIF_ID,
    content: {
      title: say(title), body: say(body), sticky: true, autoDismiss: false, sound: false,
      categoryIdentifier: category,
      // n: a fresh id per post, so a button on a later journey is never
      // mistaken for one already handled.
      data: { dharaJourney: true, journeyToken, live: true, n: `${Date.now()}-${++postSeq}` },
    },
    // 20 Dec 2026: same id on a louder channel = the ONE trip card beeps once
    // (arrival, "Are you okay?"); the next quiet update goes back to silent.
    trigger: { channelId } as any,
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
  st.pace = pushPaceSample(st.pace ?? [], nowMs, leftM);
  const etaSec = tripEtaSeconds(target.eta, st.pace, fix.lat, fix.lng, target.destLat, target.destLng);
  const live = liveNotificationText({ startDistM: st.startDistM, leftM, speedMps: st.speedMps, arrivalRadiusM: target.radiusM, etaSec });
  // "Are you okay?" stays on the card until she answers (or the server told her circle).
  if (st.holdUntil && nowMs < st.holdUntil) {
    const now = await readJson<LiveState>(K_LIVE);
    if (now && now.holdUntil !== st.holdUntil) return;   // answered meanwhile
    await AsyncStorage.setItem(K_LIVE, JSON.stringify(st));
    return;
  }
  // A question or note just ran out: put the normal card back even if its
  // words are the same as before.
  const wasHeld = !!st.holdUntil;
  st.holdUntil = null;
  const stage = checkinStageText({
    near: live.done >= 1, dueAtMs: target.dueAtMs, nowMs, autoNotify: target.autoNotify, graceMin: CHECKIN_GRACE_MIN,
    remindMin: target.remindMin ?? undefined, leftText: live.body.split('\n')[1] ?? '',
  });
  // After a help alert the card keeps saying so until she taps I'm safe.
  const title = st.helpOpen ? HELP_SENT_TITLE : stage ? stage.title : live.title;
  const body = stage ? stage.body : live.body;
  const stageNow = stage?.stage ?? null;
  st.near = live.done >= 1;
  const changedStage = stageNow !== (st.stage ?? null);
  // Something (a question, a tap) took the card while this ran: leave it.
  const latest = await readJson<LiveState>(K_LIVE);
  if (latest && latest.journeyToken === journeyToken && ((latest.holdUntil && nowMs < latest.holdUntil) || !!latest.helpOpen !== !!st.helpOpen)) return;
  const due = (wasHeld || title !== st.lastTitle || body !== st.lastBody)
    && (wasHeld || changedStage || nowMs - st.lastPostAt >= LIVE_MIN_GAP_MS || live.done >= 1);
  if (due) {
    // One beep when she arrives (the check-in-time alarm beeps for "missed").
    // 22 Dec 2026: "Check in by T" also beeps once (it replaces the server reminder).
    const loud = changedStage && (stageNow === 'arrived' || stageNow === 'soon') && AppState.currentState !== 'active';
    if (wasHeld) await markSwapped(journeyToken, nowMs);
    await postLive(journeyToken, title, body, cardButtons({ stage: stageNow, near: st.near, helpOpen: st.helpOpen }), loud ? CHANNEL_ID : LIVE_CHANNEL_ID);
    // The check-in-time alarm folds back into the one trip card.
    if (changedStage && (stageNow === 'missed' || stageNow === 'told')) {
      try { await Notifications.dismissNotificationAsync(DEADLINE_NOTIF_ID); } catch { /* ignore */ }
    }
    st.lastTitle = title; st.lastBody = body; st.lastPostAt = nowMs; st.stage = stageNow;
  }
  await AsyncStorage.setItem(K_LIVE, JSON.stringify(st));
}

/** Removes the pinned notification (journey over). Never throws. */
export async function clearLiveNotification(): Promise<void> {
  try { await AsyncStorage.removeItem(K_LIVE); } catch { /* ignore */ }
  try { await Notifications.dismissNotificationAsync(LIVE_NOTIF_ID); } catch { /* ignore */ }
}

/** The card's buttons changed under her finger (see END_TAP_GUARD_MS). */
async function markSwapped(journeyToken: string, at = Date.now()): Promise<void> {
  try { await AsyncStorage.setItem(K_SWAPPED, JSON.stringify({ journeyToken, at })); } catch { /* ignore */ }
}
async function justSwapped(journeyToken: string, nowMs: number, guardMs = END_TAP_GUARD_MS): Promise<boolean> {
  const x = await readJson<{ journeyToken: string; at: number }>(K_SWAPPED);
  return !!x && x.journeyToken === journeyToken && nowMs - x.at >= 0 && nowMs - x.at < guardMs;
}

/** Is she at the place she was going to? Unknown counts as no: then ending
 *  asks once more, and her circle is never told she arrived. */
async function atDestination(journeyToken: string, nowMs = Date.now()): Promise<boolean> {
  const t = await readJson<StoredTarget>(K_TARGET);
  const st = await readJson<LiveState>(K_LIVE);
  if (!t || t.journeyToken !== journeyToken || !st || st.journeyToken !== journeyToken) return false;
  if (nowMs - st.lastAt > END_PLACE_MAX_AGE_MS) return false;
  const radius = Number.isFinite(t.radiusM) && t.radiusM > 0 ? t.radiusM : 200;
  return haversineMeters(st.lastLat, st.lastLng, t.destLat, t.destLng) <= radius + END_NEAR_EXTRA_M;
}

async function askBeforeEnding(journeyToken: string, nowMs: number): Promise<void> {
  const st = await readJson<LiveState>(K_LIVE);
  if (st && st.journeyToken === journeyToken) {
    st.holdUntil = nowMs + END_CONFIRM_MS;
    await AsyncStorage.setItem(K_LIVE, JSON.stringify(st)).catch(() => {});
  }
  await postLive(journeyToken, 'End your journey now?',
    "You don't seem to be at your destination yet. If you end it, live sharing stops and your circle is told it ended, not that you arrived.",
    CAT_END_CONFIRM).catch(() => {});
}

async function restoreLive(journeyToken: string, note?: string, holdMs = 0): Promise<void> {
  await markSwapped(journeyToken);
  const st = await readJson<LiveState>(K_LIVE);
  if (st) { st.holdUntil = holdMs > 0 ? Date.now() + holdMs : null; await AsyncStorage.setItem(K_LIVE, JSON.stringify(st)).catch(() => {}); }
  const body = st?.lastBody ?? 'Your trusted circle can see where you are.';
  const title = note ?? (st?.helpOpen ? HELP_SENT_TITLE : st?.lastTitle) ?? 'Head Out · sharing your live location';
  await postLive(journeyToken, title, body, cardButtons(st)).catch(() => {});
}

/** 21 Dec 2026: the server says she hasn't moved for a while. Puts "Are you
 * okay?" on the trip card, loud, once per question (I'm okay = reportDeviation
 * 'fine', which the server also takes as the answer). Skipped with DHARA on
 * screen: the screen shows its own card. */
/** Only says her circle will be told when it really will be. */
async function okayLine(journeyToken: string): Promise<string> {
  const t = await readJson<StoredTarget>(K_TARGET);
  return t && t.journeyToken === journeyToken && t.autoNotify === false
    ? "Tap I'm okay, or I need help."
    : "Tap I'm okay, or your trusted circle is told in 5 minutes.";
}
const K_STOP_ASKED = 'headout_stop_asked_v1';
export async function askNotMoving(journeyToken: string, askedAt: string, nowMs = Date.now()): Promise<void> {
  if (!journeyAlertsSupported() || AppState.currentState === 'active') return;
  try {
    const seen = await readJson<{ journeyToken: string; askedAt: string }>(K_STOP_ASKED);
    if (seen && seen.journeyToken === journeyToken && seen.askedAt === askedAt) return;
    await AsyncStorage.setItem(K_STOP_ASKED, JSON.stringify({ journeyToken, askedAt }));
    const st = await readJson<LiveState>(K_LIVE);
    if (st && st.journeyToken === journeyToken) {
      st.holdUntil = nowMs + 5 * 60_000 + 30_000;
      await AsyncStorage.setItem(K_LIVE, JSON.stringify(st));
    }
    await postLive(journeyToken, 'Are you okay?',
      `You haven't moved for a while. ${await okayLine(journeyToken)}`,
      CAT_DEVIATED, ALERT_CHANNEL_ID);
  } catch { /* never break location upload */ }
}

/** Puts "Are you okay?" on the one trip card, loud, until answered. */
async function holdDeviation(journeyToken: string, nowMs: number): Promise<void> {
  const st = await readJson<LiveState>(K_LIVE);
  if (st && st.journeyToken === journeyToken) {
    st.holdUntil = nowMs + 5 * 60_000 + 30_000;
    await AsyncStorage.setItem(K_LIVE, JSON.stringify(st));
  }
  await postLive(journeyToken, 'Are you okay?',
    `You seem to be going a different way. ${await okayLine(journeyToken)}`,
    CAT_DEVIATED, ALERT_CHANNEL_ID);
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
    // 20 Dec 2026 (Callistus, "one clean notification"): arrival shows on the
    // trip card itself (updateLive: "You've arrived ✓", one beep).
    if (prompt === 'deviated') {
      await holdDeviation(journeyToken, nowMs);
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
  if (!fromLive) { try { await Notifications.dismissNotificationAsync(id); } catch { /* ignore */ } }

  // Live notification: "I need help" asks once more right there, so a
  // pocket tap never alerts anyone; "Yes, send help" alerts her circle
  // without opening the app (same server call as the Help button).
  if (fromLive && journeyToken && action === ACT_LIVE_HELP) {
    await postLive(journeyToken, 'Send a help alert to your trusted circle?',
      'They get your live location. Tap "Yes, send help" to confirm.', CAT_HELP_CONFIRM).catch(() => {});
    return;
  }
  if (fromLive && journeyToken && (action === ACT_HELP_CANCEL || action === ACT_KEEP_SHARING)) {
    const waiting = pendingFor(await readJson<PendingAnswer>(K_PENDING), journeyToken, Date.now());
    if (waiting) await postPending(waiting); else await restoreLive(journeyToken);
    return;
  }
  if (fromLive && journeyToken && action === ACT_HELP_YES) {
    const sent = await sendHelp(journeyToken);
    if (sent !== 'failed') {
      await afterHelp(journeyToken, sent);
      return;
    }
    // No signal: keep it and send it the moment the phone is back online.
    await keepPending({ journeyToken, kind: 'help', at: Date.now() });
    openHeadOut({ help: '1' });
    return;
  }

  const now = Date.now();
  // A second tap that landed on the card's new buttons must not end the
  // journey. The card is posted again so a real tap still counts later.
  if (fromLive && journeyToken && (action === ACT_ARRIVED || action === ACT_CHECKIN_SAFE)
      && await justSwapped(journeyToken, now, action === ACT_ARRIVED ? END_TAP_GUARD_MS : SAFE_TAP_GUARD_MS)) {
    await postLive(journeyToken, content?.title ?? 'Head Out · sharing your live location', content?.body ?? '',
      cardButtons(await readJson<LiveState>(K_LIVE))).catch(() => {});
    return;
  }
  if (action === ACT_NOT_YET || action === ACT_SAFE) {
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    const next = action === ACT_NOT_YET ? snoozeArrived(state, now) : acknowledgeDeviation(state, now);
    await AsyncStorage.setItem(K_STATE, JSON.stringify(next)).catch(() => {});
    if (action === ACT_SAFE && journeyToken) {
      // Answer her at once: on a weak signal the server can take many seconds,
      // and a card that doesn't react gets tapped again.
      if (fromLive) await restoreLive(journeyToken, "Glad you're okay ✓ Your journey continues", OKAY_NOTE_MS);
      await emitAction('fine', journeyToken);
      if (!await reportFineWithRetry(journeyToken)) await keepPending({ journeyToken, kind: 'fine', at: Date.now() });
    }
    if (action === ACT_NOT_YET && journeyToken) await emitAction('not_yet', journeyToken);
    return;
  }
  if (action === ACT_ARRIVED && journeyToken && fromLive && !await atDestination(journeyToken)) {
    await askBeforeEnding(journeyToken, now);
    return;
  }
  if ((action === ACT_ARRIVED || action === ACT_END_YES) && journeyToken) {
    if (fromLive) { try { await Notifications.dismissNotificationAsync(id); } catch { /* ignore */ } }
    await closeJourney(journeyToken, await atDestination(journeyToken, now) ? 'arrived' : null);
    return;
  }
  // "I'm safe" on the trip card or the check-in-time alert = the app's own
  // I'm safe button: her circle is told, the journey goes on (29 Dec 2026).
  if (action === ACT_CHECKIN_SAFE && journeyToken) {
    // Answer her at once; the server can take seconds on a weak signal.
    await restoreLive(journeyToken, 'Telling your circle you are safe…', OKAY_NOTE_MS);
    const r = await postImSafe(journeyToken, now);
    if (r.status === 'failed') { await keepPending({ journeyToken, kind: 'im_safe', at: now }); return; }
    await afterImSafe(journeyToken, r);
    return;
  }
  if (action === ACT_ADD15 && journeyToken) {
    await addFifteenMinutes(journeyToken);
    return;
  }
  if (action === ACT_HELP) {
    if (fromLive && journeyToken) await restoreLive(journeyToken);
    openHeadOut({ help: '1' });
    return;
  }
  if (data.openEmergency) {
    setTimeout(() => { try { router.push('/emergency' as any); } catch { /* app not ready */ } }, 800);
    return;
  }
  // A tap on the notification itself (or the "couldn't reach" note).
  openHeadOut(data.openHelp ? { help: '1' } : {});
}

// ── The route the server re-planned (21 Dec 2026) ───────────────────────────

/** computed_at of the server route this phone holds for the journey ("" = none). */
export async function heldRouteVersion(journeyToken: string): Promise<string> {
  const t = await readJson<StoredTarget>(K_TARGET).catch(() => null);
  return t && t.journeyToken === journeyToken ? t.routeV ?? '' : '';
}

/** Take the server's route as the line the lock-screen checks follow, and
 * count it as a fresh plan so this phone doesn't ask Google again itself. */
export async function adoptServerRoute(journeyToken: string, r: ServerRoute, nowMs = Date.now()): Promise<void> {
  try {
    const cur = await readJson<StoredTarget>(K_TARGET);
    if (!cur || cur.journeyToken !== journeyToken) return;
    await AsyncStorage.setItem(K_TARGET, JSON.stringify({
      ...cur, route: thinRoute(r.points, 300), routeV: r.computedAt,
      eta: r.durationS != null && r.fromLat != null && r.fromLng != null
        ? { durationSeconds: r.durationS, fromLat: r.fromLat, fromLng: r.fromLng } : cur.eta ?? null,
    }));
    await AsyncStorage.setItem(K_REROUTE, JSON.stringify({ journeyToken, at: nowMs }));
    // 22 Dec 2026: a traffic refresh of the same road is not a re-plan, so it
    // must not count as "left the route" for the triangle rule.
    const thinned = thinRoute(r.points, 300);
    if (r.source === 'eta' && thinned && thinned.length >= 2) {
      const st = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
      await AsyncStorage.setItem(K_STATE, JSON.stringify({ ...st, routeKey: routeKey(thinned), bestAlongM: null }));
    }
  } catch { /* never break location upload */ }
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
  const r = await fetchWithTimeout(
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
  // 23 Dec 2026: the new route's own time, so the trip card's arrival time
  // is right straight after a re-route (it kept the old route's time before).
  const durS = typeof data.duration_seconds === 'number' && data.duration_seconds > 0 ? data.duration_seconds : null;
  await AsyncStorage.setItem(K_TARGET, JSON.stringify({
    ...current, route: thinRoute(points, 300),
    eta: durS != null ? { durationSeconds: durS, fromLat: fix.lat, fromLng: fix.lng } : current.eta ?? null,
  }));
  await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/route`, {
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
    const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/deviation`, {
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

/** For the activity log: which button, and when it was tapped on this phone
 *  (a slow network can make the call arrive much later than the tap). */
export function tapHeader(button: string, atMs: number): Record<string, string> {
  const d = new Date(atMs);
  const two = (n: number) => String(n).padStart(2, '0');
  return { 'X-Dhara-Action': `${button} (tapped ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())})` };
}

export type HelpReply = 'sent' | 'nobody' | 'closed' | 'failed';
/** 'nobody' = the server has it, but there was no one it could tell.
 *  'closed' = the journey had already ended, so nobody was told. */
export function helpReply(data: any): HelpReply {
  if (data?.closed) return 'closed';
  return data?.told === 0 ? 'nobody' : 'sent';
}

async function sendHelp(journeyToken: string, atMs = Date.now()): Promise<HelpReply> {
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (!auth) return 'failed';
    const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/help`, {
      method: 'POST', headers: { Authorization: `Bearer ${auth}`, ...tapHeader('Need help', atMs) },
    });
    if (!r.ok) return 'failed';
    return helpReply(await r.json().catch(() => null));
  } catch { return 'failed'; }
}

/** The trip card and the app after the server answered a help alert. */
async function afterHelp(journeyToken: string, sent: Exclude<HelpReply, 'failed'>): Promise<void> {
  await clearPending(journeyToken);
  if (sent === 'closed') {
    // Never let her think help is on its way.
    await clearLiveNotification();
    await emitAction('help_refused', journeyToken);
    await show('Help was NOT sent. Call 112', 'This journey had already ended, so nobody was told.', undefined, { openEmergency: true }, ALERT_CHANNEL_ID).catch(() => {});
    return;
  }
  if (sent === 'sent') {
    await noteHelp(journeyToken, true);
    await emitAction('help_sent', journeyToken);
  }
  await restoreLive(journeyToken, sent === 'sent' ? HELP_SENT_TITLE : HELP_NOBODY_TITLE);
}

/** Remember (or forget) an open help alert: on the trip card and in the saved
 *  journey, so the I'm safe button is still there after the app is reopened. */
export async function noteHelp(journeyToken: string, open: boolean): Promise<void> {
  try {
    const st = await readJson<LiveState>(K_LIVE);
    if (st && st.journeyToken === journeyToken) await AsyncStorage.setItem(K_LIVE, JSON.stringify({ ...st, helpOpen: open }));
    await patchSession(journeyToken, { helpSentAt: open ? Date.now() : null });
  } catch { /* the server knows; this is only what the phone shows */ }
}

async function patchSession(journeyToken: string, patch: Record<string, unknown>): Promise<void> {
  const saved = await readJson<Record<string, unknown>>(SESSION_KEY);
  if (saved && saved.journeyToken === journeyToken) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ ...saved, ...patch }));
}

// ── "I'm safe", the journey goes on (29 Dec 2026, Callistus) ────────────────

export type ImSafeReply = { status: 'ok' | 'closed' | 'failed'; told: number; dueIso: string | null };
/** Same call for the button in the app and on the notification. Never throws. */
export async function postImSafe(journeyToken: string, atMs = Date.now(), auth?: string | null): Promise<ImSafeReply> {
  const failed: ImSafeReply = { status: 'failed', told: 0, dueIso: null };
  try {
    const token = auth ?? await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (!token) return failed;
    const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/im-safe`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, ...tapHeader("I'm safe", atMs) },
    });
    // The server has no open journey of hers under this token.
    if (r.status === 403 || r.status === 404 || r.status === 410) return { status: 'closed', told: 0, dueIso: null };
    if (!r.ok) return failed;
    const d = (await r.json().catch(() => null)) ?? {};
    return { status: d.closed ? 'closed' : 'ok', told: Number(d.told) || 0, dueIso: d.expected_checkin_at ?? null };
  } catch { return failed; }
}

/** What this phone keeps after the server took "I'm safe": no open help, the
 *  new check-in time, nothing waiting. The app and the card both use it. */
export async function applyImSafe(journeyToken: string, r: ImSafeReply): Promise<void> {
  const p = await readJson<PendingAnswer>(K_PENDING);
  if (p?.journeyToken === journeyToken && p.kind !== 'safe') await clearPending(journeyToken);
  await noteHelp(journeyToken, false);
  await patchSession(journeyToken, { pendingImSafe: false });
  if (r.dueIso) await moveDeadline(journeyToken, r.dueIso);
}

async function afterImSafe(journeyToken: string, r: ImSafeReply): Promise<void> {
  if (r.status === 'closed') {
    await clearPending(journeyToken);
    await clearLiveNotification();
    await show('This journey has ended', 'It was already closed. Location sharing has stopped.').catch(() => {});
    await emitAction('ended_elsewhere', journeyToken);
    return;
  }
  await applyImSafe(journeyToken, r);
  await restoreLive(journeyToken, r.told > 0 ? SAFE_TOLD_TITLE : SAFE_NOTED_TITLE, OKAY_NOTE_MS);
  await emitAction('said_safe', journeyToken);
}

/** "I'm safe" tapped in the app: the trip card follows. */
export async function imSafeFromApp(journeyToken: string, r: ImSafeReply): Promise<void> {
  await applyImSafe(journeyToken, r);
  if (journeyAlertsSupported() && await readJson<LiveState>(K_LIVE)) {
    await restoreLive(journeyToken, r.told > 0 ? SAFE_TOLD_TITLE : SAFE_NOTED_TITLE, OKAY_NOTE_MS);
  }
}

/** No signal for "I'm safe" in the app: the pocket service sends it too. */
export async function keepImSafeFromApp(journeyToken: string, atMs = Date.now()): Promise<void> {
  await patchSession(journeyToken, { pendingImSafe: true });
  if (journeyAlertsSupported()) await keepPending({ journeyToken, kind: 'im_safe', at: atMs });
}

// 22-23 Dec 2026 (Callistus: every notification button must be "responsive
// with the application"): each button tap is told to an open Head Out screen
// at once, and saved so a screen opened later (or brought back to the front)
// applies it too.
export type JourneyActionKind = 'closed' | 'fine' | 'help_sent' | 'not_yet' | 'extended' | 'safe_pending'
  // 29 Dec 2026: I'm safe sent / waiting for signal, help refused, journey already over.
  | 'said_safe' | 'im_safe_pending' | 'help_refused' | 'ended_elsewhere';
export const K_LAST_ACTION = 'headout_last_notification_action_v1';
const actionListeners = new Set<(kind: JourneyActionKind, journeyToken: string) => void>();
export function onJourneyNotificationAction(fn: (kind: JourneyActionKind, journeyToken: string) => void): () => void {
  actionListeners.add(fn);
  return () => { actionListeners.delete(fn); };
}
export function onJourneyClosedFromNotification(fn: () => void): () => void {
  return onJourneyNotificationAction((kind) => { if (kind === 'closed') fn(); });
}
async function emitAction(kind: JourneyActionKind, journeyToken: string): Promise<void> {
  try { await AsyncStorage.setItem(K_LAST_ACTION, JSON.stringify({ kind, journeyToken, at: Date.now() })); } catch { /* ignore */ }
  actionListeners.forEach((fn) => { try { fn(kind, journeyToken); } catch { /* ignore */ } });
}
/** The last button tap, if it was for this trip and recent (then forgotten). */
export async function takeLastAction(journeyToken: string | null, nowMs = Date.now()): Promise<JourneyActionKind | null> {
  const a = await readJson<{ kind: JourneyActionKind; journeyToken: string; at: number }>(K_LAST_ACTION);
  if (!a) return null;
  await AsyncStorage.removeItem(K_LAST_ACTION).catch(() => {});
  return a.journeyToken === journeyToken && nowMs - a.at < 15 * 60_000 ? a.kind : null;
}

/** "I'm okay" answered IN THE APP: the trip card drops its "Are you okay?"
 *  at once and the lock-screen check counts it as answered (23 Dec 2026). */
export async function answeredOkayInApp(journeyToken: string, nowMs = Date.now()): Promise<void> {
  if (!journeyAlertsSupported()) return;
  try {
    const state = (await readJson<AlertState>(K_STATE)) ?? emptyAlertState();
    await AsyncStorage.setItem(K_STATE, JSON.stringify(acknowledgeDeviation(state, nowMs)));
    const st = await readJson<LiveState>(K_LIVE);
    if (st && st.journeyToken === journeyToken && st.holdUntil) await restoreLive(journeyToken);
  } catch { /* ignore */ }
}

/** "I'm okay" on "Are you okay?": a pocket tap may be on a weak signal, and a
 *  lost answer would wrongly alert her circle, so try three times. */
async function reportFineWithRetry(journeyToken: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    if (await reportDeviation(journeyToken, 'fine')) return true;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return false;
}

/** The new check-in time on this phone: alarm, trip card, saved journey. */
async function moveDeadline(journeyToken: string, newIso: string, nowMs = Date.now()): Promise<void> {
  const newDue = Date.parse(newIso);
  if (!Number.isFinite(newDue)) return;
  try {
    const target = await readJson<StoredTarget>(K_TARGET);
    if (target && target.journeyToken === journeyToken) {
      const next = { ...target, dueAtMs: newDue };
      await AsyncStorage.setItem(K_TARGET, JSON.stringify(next));
      await scheduleDeadlineAlert(next);
    }
    const saved = await readJson<any>(SESSION_KEY);
    if (saved && saved.journeyToken === journeyToken) {
      const mins = Math.max(saved.durationMins ?? 0, Math.ceil((newDue - (saved.startTime ?? nowMs)) / 60000));
      await patchSession(journeyToken, { durationMins: mins, serverDeadlineAt: newIso });
    }
    const st = await readJson<LiveState>(K_LIVE);
    if (st && st.journeyToken === journeyToken) {
      await AsyncStorage.setItem(K_LIVE, JSON.stringify({ ...st, stage: null, holdUntil: null, lastTitle: null, lastBody: null }));
    }
    if (journeyAlertsSupported()) await Notifications.dismissNotificationAsync(DEADLINE_NOTIF_ID).catch(() => {});
    const bg = await import('./headOutBgTracking');
    await bg.updateBgTrackingDeadline(journeyToken, newIso);
  } catch { /* the server already has the new time */ }
}

/** "+15 min" on the trip card / check-in alarm: the new check-in time is 15
 *  minutes after the later of now and the old time. Server first; then this
 *  phone's copies (trip card, alarm, saved journey) follow, and an open
 *  screen is told. Nothing is ended and nobody is messaged. */
async function addFifteenMinutes(journeyToken: string, nowMs = Date.now()): Promise<void> {
  const target = await readJson<StoredTarget>(K_TARGET);
  const due = target?.journeyToken === journeyToken && target.dueAtMs != null ? target.dueAtMs : null;
  const fromNow = due == null || due < nowMs;
  let newIso: string | null = null;
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (auth) {
      const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/extend`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify({ additional_mins: 15, from_now: fromNow }),
      });
      if (r.ok) newIso = ((await r.json().catch(() => ({}))) as any)?.expected_checkin_at ?? null;
    }
  } catch { /* newIso stays null */ }
  const newDue = newIso ? Date.parse(newIso) : NaN;
  if (!newIso || !Number.isFinite(newDue)) {
    await restoreLive(journeyToken, "Couldn't add time. Open DHARA or tap I'm safe").catch(() => {});
    return;
  }
  await moveDeadline(journeyToken, newIso, nowMs);
  await postLive(journeyToken, `New check-in time ${clockText(newDue)} ✓`,
    'Your trusted circle can still see where you are.', CAT_LIVE).catch(() => {});
  await emitAction('extended', journeyToken);
}

/** Ends the journey. 'arrived' only when she is at the destination. */
async function closeJourney(journeyToken: string, reason: 'arrived' | null, atMs = Date.now()): Promise<void> {
  let status: number | null = null;
  let reply: { arrived?: boolean; told?: number } = {};
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (auth) {
      const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/safe`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}`, ...tapHeader(reason ? "I've arrived" : 'End journey', atMs) },
        body: JSON.stringify(reason ? { reason, at_destination: true } : {}),
      });
      status = r.status;
      if (r.ok) reply = (await r.json().catch(() => null)) ?? {};
    }
  } catch { /* no answer: stays null */ }
  if (closeOutcome(status) !== 'done') {
    await keepPending({ journeyToken, kind: 'safe', reason, at: Date.now() });
    return;
  }
  const closedNow = status != null && status < 300;
  await clearLiveNotification();
  await cancelDeadlineAlert();
  // Same clean-up the app does after "I arrived": tracking off, journey gone
  // from this phone; the screen shows "You're marked safe" when next opened.
  try { await Location.stopLocationUpdatesAsync(BG_TASK); } catch { /* not running */ }
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || saved.journeyToken === journeyToken) await AsyncStorage.removeItem(SESSION_KEY);
    await AsyncStorage.multiRemove([K_BG_CTX, K_TARGET, K_STATE, K_REROUTE, K_PENDING]);
    await AsyncStorage.setItem(K_CLOSED_FROM_NOTIFICATION, JSON.stringify({ journeyToken, at: new Date().toISOString(), arrived: !!reply.arrived }));
  } catch { /* ignore */ }
  await emitAction('closed', journeyToken);
  // Says only what the server confirmed, never "your circle knows" on a guess.
  const toldCircle = (reply.told ?? 0) > 0;
  await show(closedNow ? 'Journey ended ✓' : 'This journey has ended',
    !closedNow ? 'It was already closed. Location sharing has stopped.'
      : !toldCircle ? 'Location sharing has stopped.'
      : reply.arrived ? 'Your circle was told you arrived. Location sharing has stopped.'
      : 'Your circle was told the journey ended. Location sharing has stopped.').catch(() => {});
}

// ── Taps made with no signal (23 Dec 2026) ──────────────────────────────────

const HELP_SENT_TITLE = '🆘 Help alert sent to your circle';
const SAFE_TOLD_TITLE = '✅ Your circle was told you are safe';
const SAFE_NOTED_TITLE = '✅ Marked safe. Your journey continues';
const HELP_NOBODY_TITLE = 'Nobody was told: no one is following this trip. Call 112';

async function postPending(p: PendingAnswer): Promise<void> {
  const t = PENDING_TEXT[p.kind];
  await markSwapped(p.journeyToken);
  await postLive(p.journeyToken, t.title, t.body, p.kind === 'help' ? CAT_LIVE_SAFE : CAT_LIVE).catch(() => {});
}

/** Keep a tap the server didn't get. The card says so once; the pocket
 *  service (flushPendingAnswer) sends it when the phone is back online. */
async function keepPending(next: PendingAnswer): Promise<void> {
  const prev = await readJson<PendingAnswer>(K_PENDING);
  const keep = mergePending(prev, next);
  const again = prev?.journeyToken === keep.journeyToken && prev?.kind === keep.kind;
  if (!again) {
    await AsyncStorage.setItem(K_PENDING, JSON.stringify(keep)).catch(() => {});
    if (journeyAlertsSupported()) await postPending(keep);
  }
  if (keep.kind === 'im_safe') {
    await cancelDeadlineAlert();
    await patchSession(keep.journeyToken, { pendingImSafe: true });
    if (!again) await emitAction('im_safe_pending', keep.journeyToken);
  }
  if (keep.kind !== 'safe') return;
  // She has said she is safe: no "You haven't checked in" alarm, and the
  // Head Out screen shows "not confirmed yet" and retries too when opened.
  await cancelDeadlineAlert();
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (saved && saved.journeyToken === keep.journeyToken && !saved.pendingSafe) {
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ ...saved, pendingSafe: true, pendingReason: keep.reason ?? null }));
      await emitAction('safe_pending', keep.journeyToken);
    }
  } catch { /* the pocket service still retries */ }
}

async function clearPending(journeyToken: string): Promise<void> {
  const p = await readJson<PendingAnswer>(K_PENDING);
  if (p && p.journeyToken === journeyToken) await AsyncStorage.removeItem(K_PENDING).catch(() => {});
}

/** "I'm safe" tapped IN THE APP with no signal: the pocket service sends it
 *  too, so she can lock the phone and put it away. */
export async function keepSafeFromApp(journeyToken: string, reason: 'arrived' | null): Promise<void> {
  if (journeyAlertsSupported()) await keepPending({ journeyToken, kind: 'safe', reason, at: Date.now() });
}

/** Help went out from the app: nothing left to retry. */
export async function helpSentFromApp(journeyToken: string): Promise<void> {
  await noteHelp(journeyToken, true);
  const p = await readJson<PendingAnswer>(K_PENDING);
  if (p?.kind === 'help' && p.journeyToken === journeyToken) await clearPending(journeyToken);
  if (journeyAlertsSupported() && await readJson<LiveState>(K_LIVE)) await restoreLive(journeyToken, HELP_SENT_TITLE);
}

/**
 * Called by the pocket service before each location. Sends a waiting tap.
 * 'safe' = she has said she is safe, so no location may be sent any more
 * (whether or not the server has been told yet). 'help_waiting' = help is
 * still unsent, so the card must keep saying so.
 */
export async function flushPendingAnswer(journeyToken: string, nowMs = Date.now()): Promise<'none' | 'safe' | 'help_waiting'> {
  const p = pendingFor(await readJson<PendingAnswer>(K_PENDING), journeyToken, nowMs);
  if (!p) return 'none';
  if (p.kind === 'safe') {
    await closeJourney(journeyToken, p.reason ?? null, p.at);
    return 'safe';
  }
  if (p.kind === 'im_safe') {
    const r = await postImSafe(journeyToken, p.at);
    if (r.status === 'failed') return 'help_waiting';   // the card keeps saying it isn't sent
    const now = await readJson<PendingAnswer>(K_PENDING);
    if (now && (now.kind !== p.kind || now.at !== p.at)) return 'none';   // she tapped something newer
    await afterImSafe(journeyToken, r);
    return r.status === 'closed' ? 'safe' : 'none';
  }
  const help = p.kind === 'help' ? await sendHelp(journeyToken, p.at) : null;
  const ok = help ? help !== 'failed' : await reportDeviation(journeyToken, 'fine');
  if (!ok) return p.kind === 'help' ? 'help_waiting' : 'none';
  // She may have tapped something newer while this was on its way.
  const cur = await readJson<PendingAnswer>(K_PENDING);
  if (cur && (cur.kind !== p.kind || cur.at !== p.at)) return 'none';
  if (help) { await afterHelp(journeyToken, help as Exclude<HelpReply, 'failed'>); return help === 'closed' ? 'safe' : 'none'; }
  await clearPending(journeyToken);
  await restoreLive(journeyToken);
  return 'none';
}

// Android hands one tap to both the background task and the listener when the
// app is alive in the background; both can pass the saved list at once.
const handledNow = new Set<string>();
async function alreadyHandled(key: string): Promise<boolean> {
  if (handledNow.has(key)) return true;
  handledNow.add(key);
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
  // 22 Dec 2026: Accept / Decline on a Trusted Circle invite notification.
  try {
    const { handleInviteResponse } = await import('@/src/trustedCircle/inviteNotification');
    if (await handleInviteResponse(resp)) return;
  } catch { /* fall through */ }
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
    // The invite buttons must exist before an invite push arrives.
    import('@/src/trustedCircle/inviteNotification').then((m) => m.ensureInviteCategory()).catch(() => {});
    Notifications.addNotificationResponseReceivedListener((resp) => { void handleAnyJourneyResponse(resp); });
    // Opened from a tap while the app was closed.
    Notifications.getLastNotificationResponseAsync().then((r) => { void handleAnyJourneyResponse(r); }).catch(() => {});
  } catch { /* never block app start */ }
}
