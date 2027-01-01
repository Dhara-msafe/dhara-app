import { onCircle } from '@/src/restore/changed';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import * as Location from 'expo-location';
import { View, Text, Pressable, StyleSheet, ScrollView, Linking, Modal, AppState, TextInput, Image, ActivityIndicator, Platform, Vibration } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from '@/src/theme';
import { UI_V22_P9, headOutBottomGutter } from '@/src/uiV22Flags';
import {
  HEADOUT_BG_TRACKING,
  startJourneyBgTracking,
  stopJourneyBgTracking,
  reconcileBgTracking,
  isBgTrackingRunning,
  updateBgTrackingDeadline,
} from '@/src/women/headOutBgTracking';
import { BgTrackingDisclosure } from '@/src/women/BgTrackingDisclosure';
import { KeepSharingCard } from '@/src/women/KeepSharingCard';
import { fetchWithTimeout } from '@/src/utils/fetchTimeout';
import { setJourneyAlertTarget, journeyAlertsSupported, K_CLOSED_FROM_NOTIFICATION, reportDeviation, onJourneyNotificationAction, takeLastAction, answeredOkayInApp, keepSafeFromApp, helpSentFromApp, postImSafe, imSafeFromApp, keepImSafeFromApp, tapHeader, helpReply, type JourneyActionKind } from '@/src/women/headOutJourneyAlerts';
import {
  trackAway, DEVIATION_SNOOZE_MS, type AwayState,
  routeKey, progressAlongRoute, offRouteLately, REROUTE_OFF_M, AWAY_MARGIN_M, MAX_ACCURACY_FOR_DEVIATION_M,
} from '@/src/women/journeyAlertRules';
import { thinRoute } from '@/src/women/journeyAlertRules';
import { PENDING_TEXT } from '@/src/women/pendingAnswer';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { EmergencyWarning } from '@/src/components/EmergencyWarning';
import { getCircle, type Contact } from '@/src/women/api';
import { useAuth } from '@/src/auth';
import type { ServerRoute } from '@/src/women/serverRoute';
import { useJourneyGPS } from '@/src/hooks/useJourneyGPS';
import { API_BASE } from '@/src/apiBase';
import { getLastLocation, clearLocationCache } from '@/src/safety/locationCache';
import { isUploadableLastGaspFix } from '@/src/safety/lastGaspGuard';
import { alarmStatus, needsServerJourney, retryDelayMs, journeyClientRef, ALARM_COPY } from '@/src/safety/journeyAlarm';
import {
  IDLE_ALERT_REPORT, parseMissedCheckinReply, alertStatusText, recipientAlertLabel,
  closeOutcome, CLOSE_COPY, type AlertReportState,
} from '@/src/safety/journeyAlarm';
import { formatLocationFix } from '@/src/safety/locationPresentation';
import { useLocationUpload } from '@/src/hooks/useLocationUpload';
import { useLocationUploadQueue } from '@/src/safety/locationUploadQueue';
import {
  clockOffsetMs, secondsLeft, graceSecondsLeft, hasExpired,
  localDeadlineAtMs,
} from '@/src/safety/serverClock';
import { ActiveJourneyMap } from '@/src/women/ActiveJourneyMap';
import { SHARE_AFTER_MISSED_MS } from '@/src/women/headOutBgTracking';
import { DestinationMapPicker } from '@/src/women/DestinationMapPicker';
import { isValidCoord, isValidRadius, haversineMeters, distanceToPolylineMeters } from '@/src/utils/mapValidation';
import { listAcceptedRecipients, getPhotoViewToken, type InviteLink } from '@/src/trustedCircle/api';

import { openExternal } from '@/src/outbound';
// NF-UI-REV-13 (Group G follow-up, DHARA UI Revision v2.2.1): visible
// keyboard-focus ring only — accessibility roles/labels/touch-targets were
// already compliant on this screen. No journey/GPS/alert logic changes.
import { focusRingStyle } from '@/src/a11yFocus';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { useGuideScroll, ScreenGuide, type GuideStep } from '@/src/guide/ScreenGuide';
import { guideRef } from '@/src/guide/guideRegistry';
import { formatTravelTime, formatTravelTimeSpoken } from '@/src/women/formatTravelTime';
import { thinPolyline, useLiveEta, useSmoothPosition } from '@/src/women/liveTracking';
import { ALERTS_PUSH_ONLY } from '@/src/outbound';
const c = theme.colors;
// GO1B: Live GPS tracking — default OFF
const GO1B_GPS_ENABLED = process.env.EXPO_PUBLIC_GO1B_GPS === 'true';
const TRUSTED_CIRCLE_RECIPIENT = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_RECIPIENT === 'true';
// GO1C: live route map, ETA, arrival-zone detection, route-deviation
// detection. Independently gated from GO1B (raw GPS upload) — GO1C reuses
// GO1B's position stream but adds the Directions fetch + client-side
// geofence/deviation math, so an operator can keep GO1B (location sharing
// with the circle) on while leaving this heavier/newer layer off.
const GO1C_LIVE_ROUTE_ENABLED = process.env.EXPO_PUBLIC_GO1C_LIVE_ROUTE === 'true';
// Demo simulator — QA-only. When false (the default) this flag has zero
// effect on the production code path: all state/refs it uses are never
// allocated, all handlers are no-ops, and no JSX is rendered.
const HEADOUT_DEMO_ENABLED = process.env.EXPO_PUBLIC_HEADOUT_DEMO === 'true';
const DEFAULT_ARRIVAL_RADIUS_M = 200;
// GPS slack around the destination, same as the trip card (END_NEAR_EXTRA_M).
const ARRIVED_EXTRA_M = 150;
// Cost-saving route design (7 Dec 2026). The route + arrival time come from
// Google's traffic-aware Routes service ($3 per 1,000 in India after 35,000
// free a month). It used to be re-asked every 2 minutes (~21 requests per
// 40-minute journey). Now it is asked once at the start, when the
// destination changes, when she taps "I'm okay" after a deviation, and when
// she is more than ROUTE_DEVIATION_METERS off the line on screen, at most
// once per REROUTE_MIN_GAP_MS. Between route checks the arrival time counts
// down on the phone (etaSecondsNow). See the Maps cost report, 7 Dec 2026.
// 18 Dec 2026 (Callistus: "add auto routing"): off the line on screen, a
// fresh route from where she is comes within a minute (was 3 min).
const REROUTE_MIN_GAP_MS = 60 * 1000;
// After a failed Directions request, wait this long before asking again.
const ROUTE_RETRY_AFTER_FAIL_MS = 30 * 1000;
// "Outside the expected route" trigger: perpendicular distance from the route
// line. Wide enough to absorb ordinary GPS drift and minor path choices
// (crossing a street, the other side of a block) without false-alarming.
const ROUTE_DEVIATION_METERS = 150;
// "Moving away from your destination" trigger: this many consecutive GPS
// fixes with strictly increasing distance-to-destination, not just one noisy
// reading.
const MOVING_AWAY_STREAK = 3;
// How long a dismissed arrived/deviated prompt stays dismissed before it's
// eligible to reappear (it can still reappear sooner if the underlying
// condition clears and re-triggers, e.g. leaving and re-entering the zone).
const DISMISS_COOLDOWN_MS = 5 * 60 * 1000;
// Row 25 (21 Nov 2026): the 15-minute deviation auto-escalation to the
// trusted circle was REMOVED by owner decision. Deviation is now an in-app
// prompt only ("Off your usual route — are you okay?"); nothing is ever sent
// to the circle automatically because of a deviation. The circle is only
// contacted by the missed-check-in path (deadline_worker.py) or an explicit
// "Need help" from the traveller.

// "Check-in not received" screen (shown once the check-in timer expires).
// GRACE_MINUTES must match deadline_worker.py's _GRACE_MINUTES on the
// backend — this is purely a DISPLAY countdown to the same server-side grace
// window that already exists; it does not independently control when the
// server actually escalates (changing one without the other would make this
// countdown lie about when the circle actually gets notified).
const GRACE_MINUTES = 2;
// A GPS fix older than this is shown as "looks offline" — this can't know
// the phone's actual network state, only that we haven't heard a new
// position in a while, which is the honest signal actually available here.
const OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;
/** " · ±12 m · updated 8 s ago" — so she can see tracking is really live. */
function gpsFixDetail(accuracy: number | null, lastFixAt: number | null): string {
  const parts: string[] = [];
  if (accuracy != null && Number.isFinite(accuracy)) parts.push(`±${Math.round(accuracy)} m`);
  if (lastFixAt != null) {
    const sec = Math.max(0, Math.round((Date.now() - lastFixAt) / 1000));
    parts.push(sec < 60 ? `updated ${sec} s ago` : `updated ${Math.round(sec / 60)} min ago`);
  }
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

interface RouteInfo {
  polyline: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
  provider: string;
  fetchedAt: number;
  /** Where she was when this route was fetched (scales the countdown). */
  fromLat: number;
  fromLng: number;
}

// Must match head-out/destination.tsx, radius.tsx and circle.tsx's own
// SESSION_KEY literal exactly — those screens write a session here; this one
// only ever reads it. Setup itself now lives in the 3-step wizard
// (app/women/head-out/*) — this screen redirects there when no session exists.
const SESSION_KEY = 'ws_head_out_session';

interface HeadOutSession {
  destination: string;
  startTime: number;
  durationMins: number;
  radiusMeters?: number;   // GO1A: optional, undefined in sessions created before GO1A
  savedPlaceId?: string;   // GO1A: optional reference to a saved place
  latitude?: number | null;  // GO1A map pilot: manual pin position, never device GPS
  longitude?: number | null;
  /** Trusted Circle link ids to notify for this journey — persisted (unlike
   * the old selectedRecipients React state) so a journey record can still be
   * created/recreated for this session after a remount, e.g. when the Head
   * Out wizard hands off a freshly created session that hasn't gotten its
   * journey token yet. Undefined for sessions created before this field existed. */
  recipientLinkIds?: string[];
  /** Minutes before expected_checkin_at the OWNER gets a reminder push.
   * null/undefined = no reminder. Undefined for sessions created before this
   * field existed. See deadline_worker.py's _run_reminders. */
  remindBeforeMins?: number | null;
  /** Whether a missed check-in should actually escalate to the trusted
   * circle. Undefined is treated as true (matches the backend's default —
   * sessions created before this field existed keep the original always-notify
   * behaviour). See deadline_worker.py's auto_notify_on_no_response gate. */
  autoNotifyOnNoResponse?: boolean;
  /** A35: she tapped "I'm safe" but the server has not confirmed it yet.
   * Persisted so the retry resumes if the app is closed and reopened. */
  pendingSafe?: boolean;
  /** With pendingSafe: 'arrived' when she said she arrived, so her circle
   * still gets "arrived safely" when the retry goes through. */
  pendingReason?: 'arrived' | null;
  /** 29 Dec 2026: "I'm safe" (journey goes on) the server hasn't confirmed yet. */
  pendingImSafe?: boolean;
  /** When her last help alert went out; null once she has said she is safe. */
  helpSentAt?: number | null;
  /** A35: she tapped "Stop sharing" but the server has not confirmed it yet. */
  pendingRevoke?: boolean;
  /** Server journey token, persisted so a remount never creates a second journey. */
  journeyToken?: string | null;
  /** She tapped "Allow for this journey". Persisted with the journey so
   * reopening the app mid-journey keeps sharing instead of silently stopping
   * until she taps Allow again. Cleared with the session when it ends. */
  locationConsent?: boolean;
  /** She chose "Not now" on the location reminder: nothing is shared until
   * she taps Allow on the trip screen. */
  locationOff?: boolean;
  /** 29 Dec 2026: she said no to sharing with the app closed, so this journey
   * shares only while DHARA is open. */
  bgDeclined?: boolean;
  /** A28: the check-in deadline as the SERVER holds it. The countdown follows
   * this, so a wrong phone clock or a time-zone change mid-journey cannot make
   * the screen disagree with the moment her circle is actually alerted.
   * Undefined until the server confirms the journey (or for older sessions),
   * and the phone's own deadline is used until then. */
  serverDeadlineAt?: string | null;
  /** A28: milliseconds to add to this phone's clock to get the server's,
   * measured when that deadline arrived. */
  clockOffsetMs?: number;
}

function formatCountdown(secs: number): string {
  if (secs <= 0) return '0:00';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ── Demo simulator coordinates (University of Hyderabad, Gachibowli) ──────────
// Dead code when EXPO_PUBLIC_HEADOUT_DEMO is absent or false.
const DEMO_ROUTE_WAYPOINTS = [
  { lat: 17.4652, lng: 78.3488 }, // Main Gate — departure
  { lat: 17.4645, lng: 78.3498 },
  { lat: 17.4635, lng: 78.3510 },
  { lat: 17.4625, lng: 78.3520 }, // near Hostel, still outside 200 m zone
];
const DEMO_OFF_ROUTE_POINTS = [
  { lat: 17.4680, lng: 78.3450 },
  { lat: 17.4700, lng: 78.3430 },
  { lat: 17.4720, lng: 78.3415 },
  { lat: 17.4740, lng: 78.3400 }, // clearly moving away
];

export default function HeadOut() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token: authToken, user } = useAuth() as any;

  const [session, setSession] = useState<HeadOutSession | null>(null);
  const gs = useGuideScroll();
  const [secsLeft, setSecsLeft] = useState(0);
  const [expired, setExpired] = useState(false);
  // 19 Dec 2026 (Callistus): after a missed check-in, live sharing keeps going
  // (her circle sees where she is, then her last location) until she ends the
  // journey or SHARE_AFTER_MISSED_MS has passed since the check-in time.
  const [sharingOver, setSharingOver] = useState(false);
  // Seconds remaining in the post-expiry grace window before the server's
  // own deadline_worker would auto-notify the circle — null until expired.
  const [graceSecsLeft, setGraceSecsLeft] = useState<number | null>(null);
  const [circle, setCircle] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  // GO1B: journey token created when session starts (so GPS can start immediately)
  const [journeyToken, setJourneyToken] = useState<string | null>(null);
  // GPS permission-contract states (handle_permissions_contract)
  // locationConsentGiven: user tapped "Allow location" on the pre-OS rationale card
  const [locationConsentGiven, setLocationConsentGiven] = useState(false);
  // Consent is for THIS journey: remember it on the saved journey so a
  // reopened app resumes sharing on its own (it used to need a second tap,
  // and until then her circle saw an old position).
  const giveLocationConsent = useCallback(() => {
    setLocationConsentGiven(true);
    setSession(prev => (prev && !prev.locationConsent ? { ...prev, locationConsent: true } : prev));
    AsyncStorage.getItem(SESSION_KEY).then(raw => {
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.locationConsent) return;
      return AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ ...saved, locationConsent: true }));
    }).catch(() => {});
  }, []);
  // D-42 live tracking: per-journey disclosure + what the service is doing.
  const bgTrackingOffered = HEADOUT_BG_TRACKING && Platform.OS === 'android';
  const [showBgDisclosure, setShowBgDisclosure] = useState(false);
  const [bgTracking, setBgTracking] = useState<'off' | 'on' | 'bg_denied' | 'fg_denied' | 'failed'>('off');
  // showPermDeniedSettings: hook reported canAskAgain=false — show "Open Settings" prompt
  const [showPermDeniedSettings, setShowPermDeniedSettings] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // A30: registering the journey with the server is retried until it works.
  // createInFlightRef stops two requests overlapping; createFailures drives
  // the retry timing and what the screen tells her (see src/safety/journeyAlarm.ts).
  const createInFlightRef = useRef(false);
  const [createFailures, setCreateFailures] = useState(0);
  const [creatingJourney, setCreatingJourney] = useState(false);
  // A35: "I'm safe" and "Stop sharing" wait for the server's answer and are
  // retried until it comes. closeInFlightRef stops two "safe" requests overlapping.
  const closeInFlightRef = useRef(false);
  const [closingJourney, setClosingJourney] = useState(false);
  const [closeFailures, setCloseFailures] = useState(0);
  const [revokeFailures, setRevokeFailures] = useState(0);
  // Who to notify for this journey now comes from the session itself (set by
  // the Head Out wizard's Trusted Circle step), not from a checkbox list on
  // this screen — this screen no longer has one.
  // useMemo (not a plain `?? []`) so this is the SAME array reference across
  // renders when recipientLinkIds is absent — otherwise every render would
  // hand effects/deps a fresh empty-array identity and re-run them needlessly.
  const selectedRecipients = useMemo(() => session?.recipientLinkIds ?? [], [session?.recipientLinkIds]);

  // "Check-in not received" screen: who specifically will be notified, with
  // their name/photo — reuses the same Trusted Circle API circle.tsx already
  // uses, fetched only once we actually need it (the journey has expired),
  // not on every Head Out screen load.
  const [notifyRecipients, setNotifyRecipients] = useState<InviteLink[]>([]);
  const [notifyPhotoToken, setNotifyPhotoToken] = useState<string | null>(null);
  const [failedNotifyPhotos, setFailedNotifyPhotos] = useState<Record<string, boolean>>({});
  const notifyFetchedRef = useRef(false);
  useEffect(() => {
    if (!expired || notifyFetchedRef.current || !authToken || selectedRecipients.length === 0) return;
    notifyFetchedRef.current = true;
    Promise.all([listAcceptedRecipients(authToken), getPhotoViewToken(authToken)])
      .then(([all, token]) => {
        setNotifyRecipients(all.filter(l => selectedRecipients.includes(l.id)));
        setNotifyPhotoToken(token);
      })
      .catch(() => {});
  }, [expired, authToken, selectedRecipients]);
  useEffect(() => { if (!expired) notifyFetchedRef.current = false; }, [expired]);

  const notifyPhotoUri = (ownerId: string | null) =>
    ownerId && notifyPhotoToken ? `${API_BASE}/api/profile/photo/${ownerId}?token=${encodeURIComponent(notifyPhotoToken)}` : null;

  // GO1C: live route / ETA / arrival / deviation
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const distanceHistoryRef = useRef<number[]>([]);   // recent distance-to-destination readings, oldest first
  const [arrivedDismissedAt, setArrivedDismissedAt] = useState<number | null>(null);
  const [deviatedDismissedAt, setDeviatedDismissedAt] = useState<number | null>(null);
  const [extending, setExtending] = useState(false);
  // Fix 6 (21 Nov): after "I'm safe" is confirmed by the server, show a
  // "You're marked safe" screen instead of silently bouncing to wizard step 1.
  const [safeConfirmed, setSafeConfirmed] = useState(false);
  const [closedAsArrived, setClosedAsArrived] = useState(false);
  // 12 Dec 2026: "I need help" on the lock-screen prompt opens this screen
  // with ?help=1. Nothing is sent until she taps a choice below.
  const params = useLocalSearchParams<{ help?: string; safe?: string; arrived?: string }>();
  const [helpChoiceOpen, setHelpChoiceOpen] = useState(false);
  useEffect(() => { if (params?.help === '1') setHelpChoiceOpen(true); }, [params?.help]);
  // 21 Dec 2026 (owner): "I'm safe" on the Home card opens this screen with
  // ?safe=<tap time>. Each tap is acted on once, by the effect below.
  const safeFromHomeDone = useRef<string | null>(null);
  // Set further down, once what they use exists.
  const sayImSafeRef = useRef<() => Promise<void>>(async () => {});
  const arrivedTapRef = useRef<() => void>(() => {});
  const handleCheckInNowRef = useRef<() => Promise<void>>(async () => {});
  // 29 Dec 2026: help tapped on a journey that had already ended. She must
  // know at once that nobody was told.
  const [helpRefused, setHelpRefused] = useState(false);
  const [endAsk, setEndAsk] = useState<'end' | 'away' | null>(null);
  const [extendError, setExtendError] = useState<string | null>(null);
  const [showChangeDest, setShowChangeDest] = useState(false);
  const [changeDestLabel, setChangeDestLabel] = useState('');
  const [changeDestCoord, setChangeDestCoord] = useState<{ lat: number; lng: number } | null>(null);
  const [changingDest, setChangingDest] = useState(false);
  const [changeDestError, setChangeDestError] = useState<string | null>(null);

  // Load persisted session + circle every time this screen gains focus —
  // NOT just on first mount. A mount-only effect would never see a session
  // written moments earlier by the Head Out wizard's last step (circle.tsx,
  // which does router.replace('/women/head-out') after writing it) and
  // would keep showing stale state. Re-running on every focus also means
  // ending a session and starting a fresh one immediately picks up
  // correctly without needing a full remount.
  //
  // NOTE: this file lives at app/women/head-out/index.tsx (not a sibling
  // app/women/head-out.tsx file next to the head-out/ folder) specifically
  // to avoid a file+folder name collision at the router level for the
  // exact path "/women/head-out" — see git history around Nov 2026 for the
  // routing bug that motivated this move.
  // 22 Dec 2026 (Callistus: "I've arrived" on the notification must end the
  // whole trip, in sync with the app): the same read also runs when DHARA
  // comes back to the front and the moment a notification button ends the
  // trip while the app is alive, so the screen never keeps a finished trip.
  // The Trusted circle arrives a moment after a new sign-in.
  useEffect(() => onCircle(() => { getCircle().then(setCircle).catch(() => {}); }), []);
  const loadSavedRef = useRef<(isActive: () => boolean) => Promise<void>>(async () => {});
  // Set further down, once the states it touches exist.
  const notifActionRef = useRef<(kind: JourneyActionKind) => void>(() => {});
  loadSavedRef.current = async (isActive: () => boolean) => {
    try {
      const [raw, contacts, closedByTap] = await Promise.all([
        AsyncStorage.getItem(SESSION_KEY),
        getCircle(),
        AsyncStorage.getItem(K_CLOSED_FROM_NOTIFICATION),
      ]);
      if (!isActive()) return;
      setCircle(contacts);
      const saved = raw ? JSON.parse(raw) : null;
      // 12 Dec 2026: she tapped "I've arrived safely" on the lock-screen
      // prompt; show the same "You're marked safe" screen as in the app.
      if (closedByTap) {
        AsyncStorage.removeItem(K_CLOSED_FROM_NOTIFICATION).catch(() => {});
        if (!saved) {
          try { setClosedAsArrived(!!JSON.parse(closedByTap)?.arrived); } catch { setClosedAsArrived(false); }
          setSafeConfirmed(true);
        }
      }
      setSession(saved);
      // A help alert still open from before DHARA was closed keeps I'm safe on screen.
      if (saved?.helpSentAt) setHelpReqState((v) => (v === 'idle' ? 'sent' : v));
      // 23 Dec 2026: a notification button tapped while this screen was not
      // listening (app closed or in the background) is applied now.
      if (saved?.journeyToken) {
        const last = await takeLastAction(saved.journeyToken).catch(() => null);
        if (last && last !== 'closed' && last !== 'extended' && last !== 'safe_pending' && isActive()) notifActionRef.current(last);
      }
      if (saved?.journeyToken) setJourneyToken(saved.journeyToken);
      else if (!saved) setJourneyToken(null);   // trip ended elsewhere
      if (saved?.locationConsent) setLocationConsentGiven(true);
    } catch {}
    if (isActive()) setLoading(false);
  };
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadSavedRef.current(() => active);
      const sub = AppState.addEventListener('change', (st) => {
        if (st === 'active') void loadSavedRef.current(() => active);
      });
      const off = onJourneyNotificationAction((kind) => {
        if (kind === 'closed' || kind === 'extended' || kind === 'safe_pending' || kind === 'said_safe' || kind === 'im_safe_pending') void loadSavedRef.current(() => active);
        if (kind === 'extended') setArrivedDismissedAt(Date.now());
        else notifActionRef.current(kind);
      });
      return () => { active = false; sub.remove(); off(); };
    }, []),
  );

  // Journey-token recovery: creates the backend journey record for a session
  // that doesn't have one yet — the ONLY journey-creation path now that the
  // Head Out wizard (app/women/head-out/*) writes the session directly and
  // hands off here. Also covers this screen remounting after the app was
  // closed and reopened mid-session, since journeyToken has never been
  // persisted — only the session itself is.
  //
  // A30: this used to be ONE silent attempt. If it failed, the server never
  // learned about the journey, so no server alarm existed, yet the screen
  // still showed a running timer and she was not told. Now:
  //   - the attempt is retried (2 s, 5 s, 10 s, then every 30 s) for as long
  //     as the journey is active on this screen and no token has come back;
  //   - every attempt carries the same client_ref, so the server returns the
  //     same journey if an earlier attempt got through but its reply was lost;
  //   - the screen says plainly whether the server alarm is armed (see the
  //     "headout-alarm-*" blocks in the render below).
  const serverJourneyNeeded = !!session &&
    needsServerJourney(GO1B_GPS_ENABLED, session.recipientLinkIds?.length ?? 0);

  // Read the session and user through refs so createJourney keeps one
  // identity while the journey runs. Otherwise any session update (extend
  // time, change destination) would restart the retry wait from the top.
  const createSessionRef = useRef(session);
  useEffect(() => { createSessionRef.current = session; }, [session]);
  const userIdForRef = useRef<string | null>(null);
  useEffect(() => { userIdForRef.current = (user as any)?.id ?? null; }, [user]);

  const createJourney = useCallback(async (): Promise<boolean> => {
    const session = createSessionRef.current;
    if (!session || !authToken || journeyToken || createInFlightRef.current) return false;
    createInFlightRef.current = true;
    setCreatingJourney(true);
    try {
      const sentAt = Date.now();
      const r = await fetch(`${API_BASE}/api/journey/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          destination: session.destination,
          // Send the time actually LEFT so the server deadline matches the on-screen timer.
          duration_mins: Math.max(1, Math.ceil((session.startTime + session.durationMins * 60000 - Date.now()) / 60000)),
          recipient_link_ids: session.recipientLinkIds ?? [],
          remind_before_mins: session.remindBeforeMins ?? null,
          auto_notify_on_no_response: session.autoNotifyOnNoResponse ?? true,
          destination_lat: session.latitude ?? null,
          destination_lng: session.longitude ?? null,
          radius_meters: session.radiusMeters ?? null,
          client_ref: journeyClientRef(userIdForRef.current, session.startTime),
        }),
      });
      if (!r.ok) throw new Error(`journey create failed: ${r.status}`);
      const data = await r.json();
      if (!data?.token) throw new Error('journey create returned no token');
      // She may have ended this journey (or started another) while the
      // request was in flight. The server now holds a journey the phone has
      // already finished with: close it straight away, or its alarm would
      // fire later and alert her circle for a journey she ended safely.
      const latest = createSessionRef.current;
      if (!latest || latest.startTime !== session.startTime) {
        fetch(`${API_BASE}/api/journey/status/${data.token}/safe`, {
          method: 'PATCH', headers: { Authorization: `Bearer ${authToken}` },
        }).catch(() => {});
        return false;
      }
      setJourneyToken(data.token);
      setCreateFailures(0);
      // A28: from here the countdown follows the server's deadline, measured
      // against the server's clock rather than this phone's.
      const updated = {
        ...latest,
        journeyToken: data.token,
        serverDeadlineAt: data.expected_checkin_at ?? null,
        clockOffsetMs: clockOffsetMs({
          serverTimeIso: data.server_time,
          sentAtMs: sentAt,
          receivedAtMs: Date.now(),
        }),
      };
      setSession(updated);
      AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
      return true;
    } catch {
      setCreateFailures(n => n + 1);
      return false;
    } finally {
      createInFlightRef.current = false;
      setCreatingJourney(false);
    }
  }, [authToken, journeyToken]);

  useEffect(() => {
    if (!serverJourneyNeeded || expired || !authToken || journeyToken) return;
    const timer = setTimeout(() => { void createJourney(); }, retryDelayMs(createFailures));
    return () => clearTimeout(timer);
  }, [serverJourneyNeeded, expired, authToken, journeyToken, createFailures, createJourney]);

  const journeyAlarm = alarmStatus({
    needsServerJourney: serverJourneyNeeded,
    hasJourneyToken: !!journeyToken,
    failedAttempts: createFailures,
  });

  // Tick the countdown whenever session changes. Keeps running past the main
  // deadline (instead of stopping dead at 0) so it can also surface a live
  // "time until the server actually notifies your circle" grace countdown —
  // only stops once BOTH the check-in deadline AND the grace window have
  // fully elapsed, since nothing on this screen needs to keep updating after that.
  useEffect(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (!session) { setSecsLeft(0); setExpired(false); setSharingOver(false); setGraceSecsLeft(null); return; }

    // A28: the deadline the server holds wins; the phone's own is the
    // fallback until the server has confirmed the journey.
    const clock = {
      serverDeadlineAt: session.serverDeadlineAt,
      clockOffsetMs: session.clockOffsetMs,
      localDeadlineMs: session.startTime + session.durationMins * 60 * 1000,
    };

    const tick = () => {
      const now = Date.now();
      if (!hasExpired(clock, now)) {
        setSecsLeft(secondsLeft(clock, now));
        setExpired(false);
        setSharingOver(false);
        setGraceSecsLeft(null);
        return;
      }
      setSecsLeft(0);
      setExpired(true);
      const graceLeft = graceSecondsLeft(clock, GRACE_MINUTES * 60 * 1000, now);
      setGraceSecsLeft(graceLeft);
      const over = graceSecondsLeft(clock, SHARE_AFTER_MISSED_MS, now) === 0;
      setSharingOver(over);
      if (graceLeft === 0 && over && timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    };
    tick();
    timerRef.current = setInterval(tick, 1000);
    return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };
  }, [session]);

  // No session → nothing to do here anymore; send the user into the wizard's
  // first step instead of rendering an inline form (that form now lives at
  // app/women/head-out/destination.tsx, as Step 1 of 3).
  useEffect(() => {
    if (!loading && !session && !safeConfirmed && !helpRefused) router.replace('/women/head-out/destination');
  }, [loading, session, safeConfirmed, helpRefused, router]);

  // 12 Dec 2026: "I arrived" tells her circle she ARRIVED SAFELY; every other
  // close ("I'm safe") says the journey was completed. Kept in a ref so an
  // automatic retry of a failed close still sends the same reason.
  const closeReasonRef = useRef<'arrived' | null>(null);
  // 29 Dec 2026: what she taps goes to the server in the order she tapped it:
  // each call waits until the one before it has been answered.
  const tapQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(send: () => Promise<T>): Promise<T> => {
    const mine = tapQueueRef.current.then(send, send);
    tapQueueRef.current = mine.catch(() => {});
    return mine;
  }, []);
  // 23 Dec 2026: never carried over, so an "I arrived" that was still waiting
  // when one journey closed can't mark the next journey as arrived.
  useEffect(() => { closeReasonRef.current = null; }, [journeyToken]);
  const endSession = useCallback(async (reason?: unknown) => {
    if (reason === 'arrived' || createSessionRef.current?.pendingReason === 'arrived') closeReasonRef.current = 'arrived';
    // A35: this used to send "safe" once and clear the journey on the phone
    // whatever happened. If the request failed, the server's alarm kept
    // running and could alert her circle after she had said she was safe.
    // Now the journey is cleared here only once the server has confirmed.
    // Until then it is marked pendingSafe, shown as pending, and retried.
    // A10: she has said she is safe, so location readings still waiting on
    // this phone to be sent must not go out afterwards.
    try { useLocationUploadQueue.getState().clearAll(); } catch { /* non-blocking */ }
    if (authToken && journeyToken) {
      if (closeInFlightRef.current) return;
      closeInFlightRef.current = true;
      setClosingJourney(true);
      let status: number | null = null;
      const tappedAt = Date.now();
      try {
        const r = await inTurn(() => fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/safe`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json', Authorization: `Bearer ${authToken}`,
            ...tapHeader(closeReasonRef.current === 'arrived' ? "I've arrived" : 'End journey', tappedAt),
          },
          body: JSON.stringify(closeReasonRef.current === 'arrived'
            ? { reason: 'arrived', at_destination: true } : { reason: 'safe' }),
        }));
        status = r.status;
        if (r.ok) setClosedAsArrived(!!(await r.json().catch(() => null))?.arrived);
      } catch { /* no reply: stays null and is retried */ }
      closeInFlightRef.current = false;
      setClosingJourney(false);
      if (closeOutcome(status) !== 'done') {
        setCloseFailures(n => n + 1);
        const current = createSessionRef.current;
        if (current && !current.pendingSafe) {
          const updated = { ...current, pendingSafe: true, pendingReason: closeReasonRef.current ?? null };
          setSession(updated);
          await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
          // The pocket service retries too, so she can lock the phone.
          void keepSafeFromApp(journeyToken, closeReasonRef.current ?? null);
        }
        return;
      }
    }
    setCloseFailures(0);
    closeReasonRef.current = null;
    setRevokeFailures(0);
    setSafeConfirmed(true);   // fix 6: show the confirmation instead of jumping to step 1
    void stopJourneyBgTracking();   // D-42 auto-stop: she is safe
    await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
    // A40: the journey is over, so the location remembered on this phone for
    // it must not stay behind. (Not cleared on a missed check-in: she may
    // still need the Plus Code for her own alert SMS.)
    await clearLocationCache(((user as any)?.id) ?? 'anon');
    setSession(null);
    setExpired(false);
    setJourneyToken(null);
    setSharingRevoked(false);
    setRouteInfo(null);
    referenceRouteRef.current = null;
    referenceRouteProviderRef.current = null;
    distanceHistoryRef.current = [];
    setHelpReqState('idle'); setSafeState('idle'); setSafeFailures(0);
    setCreateFailures(0); // A30: a future session starts its own create attempts from zero
  }, [authToken, journeyToken, user, inTurn]);

  // A35: keep trying a pending "I'm safe" until the server confirms. Starts
  // straight away when the screen reopens with a pending one saved.
  // A14: the server closed this journey (it expired, was completed, or
  // sharing was withdrawn — from another device, say). The phone must stop
  // tracking something nobody is watching, and she must be told why her
  // journey ended, rather than the screen simply emptying.
  const [closedByServer, setClosedByServer] = useState(false);

  const handleJourneyClosedByServer = useCallback(() => {
    setClosedByServer(true);
    setJourneyToken(null);
    setSession(null);
    setExpired(false);
    setSharingRevoked(false);
    setRouteInfo(null);
    setHelpReqState('idle'); setSafeState('idle'); setSafeFailures(0);
    setCreateFailures(0);
    // Not marked "safe": the server ended the journey, she did not say so.
    try { useLocationUploadQueue.getState().clearAll(); } catch { /* non-blocking */ }
    AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
  }, []);

  // A14: a new journey clears the notice from the last one.
  useEffect(() => { if (session) setClosedByServer(false); }, [session]);

  // "I'm safe" or "I've arrived" tapped on the Home card: does exactly what
  // the button on this screen does. It waits until the saved journey (and its
  // server token) has loaded here, so the server is always told; closing
  // before the token is in place would clear the phone and leave the server
  // alarm running.
  useEffect(() => {
    const safe = typeof params?.safe === 'string' ? params.safe : '';
    const tap = safe || (typeof params?.arrived === 'string' ? params.arrived : '');
    if (!tap || safeFromHomeDone.current === tap) return;
    if (loading || !session || session.pendingSafe) return;
    if (session.journeyToken && journeyToken !== session.journeyToken) return;
    safeFromHomeDone.current = tap;
    if (safe) void sayImSafeRef.current(); else arrivedTapRef.current();
  }, [params?.safe, params?.arrived, loading, session, journeyToken]);

  const pendingSafe = !!session?.pendingSafe;
  useEffect(() => {
    if (!pendingSafe || !authToken || !journeyToken) return;
    const timer = setTimeout(() => { void endSession(); }, retryDelayMs(closeFailures));
    return () => clearTimeout(timer);
  }, [pendingSafe, authToken, journeyToken, closeFailures, endSession]);

  // Part B/P4: report a missed check-in to the backend — waits out the SAME
  // grace window shown on the "Check-in not received" screen (GRACE_MINUTES)
  // rather than firing the instant the timer hits zero, so "Will notify your
  // circle in X" on that screen is an honest countdown, not a lie about a
  // notification that already went out. "Raise alert now" (below) is the
  // only way to skip this wait deliberately. Idempotent either way —
  // deadline_worker.py's own server-side grace period (independent of this
  // client-driven call) would eventually fire the same alert if this device
  // goes offline/backgrounded before the countdown finishes; both paths
  // share one idempotency key per journey+recipient, so the circle is never
  // double-notified regardless of which path actually fires first.
  const missedReportedRef = useRef(false);
  // A31: what the server said happened to the alert. The screen wording
  // follows this, never the phone's own countdown.
  const [alertReport, setAlertReport] = useState<AlertReportState>(IDLE_ALERT_REPORT);
  const [alertReportFailures, setAlertReportFailures] = useState(0);
  const alertTriggerRef = useRef<'auto' | 'manual' | null>(null);

  // ── Demo simulator state (allocated only when HEADOUT_DEMO_ENABLED) ────────
  // When the flag is off every ref/state here stays at its initial value and
  // has no observable effect on the production render path.
  const [demoGpsPoint, setDemoGpsPoint] = useState<{
    latitude: number; longitude: number; accuracy: number; lastFixAt: number;
  } | null>(null);
  const demoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Cleanup on unmount
  useEffect(() => () => {
    if (demoIntervalRef.current) clearInterval(demoIntervalRef.current);
  }, []);
  const reportMissedCheckin = useCallback(async (trigger: 'auto' | 'manual') => {
    if (!authToken || !journeyToken) return;
    setAlertReport(prev => ({ ...prev, report: 'sending' }));
    try {
      const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/missed-checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ trigger }),
      });
      if (!r.ok) throw new Error(`missed-checkin failed: ${r.status}`);
      setAlertReport(parseMissedCheckinReply(await r.json()));
      setAlertReportFailures(0);
    } catch {
      setAlertReport(prev => ({ ...prev, report: 'failed' }));
      setAlertReportFailures(n => n + 1);
    }
  }, [authToken, journeyToken]);

  const autoNotifyOff = session?.autoNotifyOnNoResponse === false;
  useEffect(() => {
    if (!expired) {
      missedReportedRef.current = false;
      alertTriggerRef.current = null;
      setAlertReport(IDLE_ALERT_REPORT);
      setAlertReportFailures(0);
      return;
    }
    // Automatic report when the grace countdown ends. Not sent when she chose
    // "Do nothing" for missed check-ins (her choice was being overridden
    // here before), and not sent while an "I'm safe" is waiting to reach the
    // server (she has told us she is safe).
    if (
      graceSecsLeft === 0 && authToken && journeyToken && !missedReportedRef.current &&
      !autoNotifyOff && !pendingSafe
    ) {
      missedReportedRef.current = true;
      alertTriggerRef.current = 'auto';
      void reportMissedCheckin('auto');
    }
  }, [expired, graceSecsLeft, authToken, journeyToken, autoNotifyOff, pendingSafe, reportMissedCheckin]);

  // A31: a report that could not reach the server is retried, on the same
  // timing as journey registration. The server will not raise a second alert
  // for the same journey and person, so repeating it is safe.
  useEffect(() => {
    if (alertReport.report !== 'failed' || !expired || !alertTriggerRef.current || pendingSafe) return;
    const trigger = alertTriggerRef.current;
    const timer = setTimeout(() => { void reportMissedCheckin(trigger); }, retryDelayMs(alertReportFailures));
    return () => clearTimeout(timer);
  }, [alertReport.report, expired, alertReportFailures, pendingSafe, reportMissedCheckin]);

  const raiseAlertNow = useCallback(() => {
    if (!authToken || !journeyToken || missedReportedRef.current) return;
    missedReportedRef.current = true;
    alertTriggerRef.current = 'manual';
    void reportMissedCheckin('manual');
  }, [authToken, journeyToken, reportMissedCheckin]);

  // "Stop sharing" — withdraws location/status sharing without claiming
  // arrival (distinct from endSession/"I'm home safely"), via the journey's
  // /revoke endpoint. The check-in timer keeps running —
  // revoking sharing stops what your circle can see, it doesn't end the journey.
  const [sharingRevoked, setSharingRevoked] = useState(false);
  const [revokingShare, setRevokingShare] = useState(false);
  const stopSharing = useCallback(async () => {
    if (!journeyToken || !authToken || revokingShare) return;
    setRevokingShare(true);
    // A10: she asked to stop sharing, so drop readings still waiting to be sent.
    try { useLocationUploadQueue.getState().clearAll(); } catch { /* non-blocking */ }
    // A35: a failed request used to do nothing and show nothing, so she could
    // believe sharing had stopped when it had not. Now it is marked
    // pendingRevoke, shown as pending, and retried until the server confirms.
    let status: number | null = null;
    try {
      const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/revoke`, {
        method: 'POST', headers: { Authorization: `Bearer ${authToken}` },
      });
      status = r.status;
    } catch { /* no reply: stays null and is retried */ }
    setRevokingShare(false);
    const current = createSessionRef.current;
    if (closeOutcome(status) === 'done') {
      setSharingRevoked(true);
      void stopJourneyBgTracking();   // D-42 auto-stop: sharing withdrawn
      setRevokeFailures(0);
      if (current?.pendingRevoke) {
        const updated = { ...current, pendingRevoke: false };
        setSession(updated);
        AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
      }
      return;
    }
    setRevokeFailures(n => n + 1);
    if (current && !current.pendingRevoke) {
      const updated = { ...current, pendingRevoke: true };
      setSession(updated);
      AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
    }
  }, [journeyToken, authToken, revokingShare]);

  const pendingRevoke = !!session?.pendingRevoke && !sharingRevoked;
  useEffect(() => {
    if (!pendingRevoke || pendingSafe || !authToken || !journeyToken) return;
    const timer = setTimeout(() => { void stopSharing(); }, retryDelayMs(revokeFailures));
    return () => clearTimeout(timer);
  }, [pendingRevoke, pendingSafe, authToken, journeyToken, revokeFailures, stopSharing]);

  // L2 (21 Nov, A31 rule): the screen only claims the circle was asked for
  // help once the SERVER confirmed it. While in flight it says sending; a
  // failure says plainly that nobody was told and points at 112. The send
  // path itself is unchanged (existing help_requested flow); retry = press
  // the button again.
  const [helpReqState, setHelpReqState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const helpInFlightRef = useRef(false);
  const requestHelp = useCallback(async () => {
    if (!authToken || !journeyToken || helpInFlightRef.current) return;
    helpInFlightRef.current = true;
    setHelpReqState('sending');
    setSafeState('idle');
    // Asking for help takes back an "end" that hasn't reached the server yet.
    const cur = createSessionRef.current;
    if (cur?.pendingSafe) {
      const open = { ...cur, pendingSafe: false, pendingReason: null };
      setSession(open);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(open)).catch(() => {});
    }
    const tappedAt = Date.now();
    let got: ReturnType<typeof helpReply> = 'failed';
    try {
      const r = await inTurn(() => fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/help`, {
        method: 'POST', headers: { Authorization: `Bearer ${authToken}`, ...tapHeader('Need help', tappedAt) },
      }));
      // told = 0: the server has it, but there was no one it could tell.
      if (r.ok) got = helpReply(await r.json().catch(() => null));
    } catch { /* stays failed */ }
    helpInFlightRef.current = false;
    if (got === 'closed') { setHelpReqState('failed'); setHelpRefused(true); return; }
    setHelpReqState(got === 'sent' ? 'sent' : 'failed');
    if (got === 'sent') {
      await helpSentFromApp(journeyToken);
      const now = createSessionRef.current;
      if (now) setSession({ ...now, helpSentAt: Date.now() });
    }
  }, [authToken, journeyToken, inTurn]);

  // 29 Dec 2026 (Callistus): "I'm safe" tells her circle and the journey goes
  // on, live location too. Only "I've arrived" (or End journey) ends it.
  const [safeState, setSafeState] = useState<'idle' | 'sending' | 'told' | 'noted' | 'failed'>('idle');
  const [safeFailures, setSafeFailures] = useState(0);
  const safeInFlightRef = useRef(false);
  const sayImSafe = useCallback(async () => {
    if (safeInFlightRef.current) return;
    if (!authToken || !journeyToken) {       // no server journey: only this phone's timer
      await handleCheckInNowRef.current();
      setSafeState('noted');
      return;
    }
    safeInFlightRef.current = true;
    setSafeState('sending');
    const tappedAt = Date.now();
    const r = await inTurn(() => postImSafe(journeyToken, tappedAt, authToken));
    safeInFlightRef.current = false;
    if (r.status === 'closed') { handleJourneyClosedByServer(); return; }
    if (r.status === 'failed') {
      setSafeState('failed');
      setSafeFailures((n) => n + 1);
      await keepImSafeFromApp(journeyToken, tappedAt);
    } else {
      setSafeFailures(0);
      setHelpReqState('idle');
      setSafeState(r.told > 0 ? 'told' : 'noted');
      setStopCheck((prev) => { if (prev) stopAnsweredRef.current = prev.askedAt; return null; });
      setDeviatedDismissedAt(Date.now());
      await imSafeFromApp(journeyToken, r);
    }
    const raw = await AsyncStorage.getItem(SESSION_KEY).catch(() => null);
    if (raw) { try { setSession(JSON.parse(raw)); } catch { /* keep what is shown */ } }
  }, [authToken, journeyToken, inTurn, handleJourneyClosedByServer]);
  sayImSafeRef.current = sayImSafe;
  const pendingImSafe = !!session?.pendingImSafe && !pendingSafe;
  useEffect(() => {
    if (!pendingImSafe || !authToken || !journeyToken) return;
    const timer = setTimeout(() => { void sayImSafe(); }, retryDelayMs(Math.max(1, safeFailures)));
    return () => clearTimeout(timer);
  }, [pendingImSafe, authToken, journeyToken, safeFailures, sayImSafe]);

  // GO1C: "Extend time" — pushes the check-in deadline forward without
  // ending the session. Updates the LOCAL session too (startTime/durationMins
  // math) so the on-device countdown stays in sync with the server's new
  // expected_checkin_at rather than drifting until the next recovery effect run.
  const handleExtendTime = useCallback(async (additionalMins: number) => {
    if (!authToken || !journeyToken || !session || extending) return;
    setExtending(true);
    setExtendError(null);
    try {
      const extendSentAt = Date.now();
      const r = await fetchWithTimeout(`${API_BASE}/api/journey/status/${journeyToken}/extend`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ additional_mins: additionalMins }),
      });
      if (!r.ok) throw new Error();
      const data = await r.json().catch(() => ({} as any));
      // A28: take the server's new deadline and re-measure the offset, so the
      // countdown lands on the same moment the server will act on.
      const updated = {
        ...session,
        durationMins: session.durationMins + additionalMins,
        serverDeadlineAt: data?.expected_checkin_at ?? session.serverDeadlineAt ?? null,
        clockOffsetMs: data?.server_time
          ? clockOffsetMs({ serverTimeIso: data.server_time, sentAtMs: extendSentAt, receivedAtMs: Date.now() })
          : session.clockOffsetMs,
      };
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
      setSession(updated);
      setArrivedDismissedAt(Date.now());   // the prompt that led here shouldn't immediately reappear
    } catch {
      setExtendError('Could not extend your check-in time. Try again.');
    } finally {
      setExtending(false);
    }
  }, [authToken, journeyToken, session, extending]);

  const handleDismissArrived = useCallback(() => setArrivedDismissedAt(Date.now()), []);

  // ── Demo auto-consent: skip the GPS rationale card in demo mode ────────────
  useEffect(() => { if (HEADOUT_DEMO_ENABLED) setLocationConsentGiven(true); }, []);

  // ── Demo simulator handlers ────────────────────────────────────────────────
  // Each handler is a no-op when HEADOUT_DEMO_ENABLED is false (the guard at
  // the top means the entire block is unreachable in production).
  const handleDemoStartRoute = useCallback(() => {
    if (!HEADOUT_DEMO_ENABLED) return;
    if (demoIntervalRef.current) clearInterval(demoIntervalRef.current);
    let idx = 0;
    const advance = () => {
      const pt = DEMO_ROUTE_WAYPOINTS[idx];
      setDemoGpsPoint({ latitude: pt.lat, longitude: pt.lng, accuracy: 12, lastFixAt: Date.now() });
      idx++;
      if (idx >= DEMO_ROUTE_WAYPOINTS.length) {
        if (demoIntervalRef.current) clearInterval(demoIntervalRef.current);
        demoIntervalRef.current = null;
      }
    };
    advance();
    demoIntervalRef.current = setInterval(advance, 1500);
  }, []);

  const handleDemoEnterZone = useCallback(() => {
    if (!HEADOUT_DEMO_ENABLED || !session?.latitude || !session?.longitude) return;
    if (demoIntervalRef.current) { clearInterval(demoIntervalRef.current); demoIntervalRef.current = null; }
    // Place the simulated GPS exactly on the destination so distanceToDestination ≈ 0,
    // which makes the real hasArrived logic evaluate to true.
    setDemoGpsPoint({ latitude: session.latitude, longitude: session.longitude, accuracy: 10, lastFixAt: Date.now() });
  }, [session]);

  const handleDemoGoOffRoute = useCallback(() => {
    if (!HEADOUT_DEMO_ENABLED) return;
    if (demoIntervalRef.current) { clearInterval(demoIntervalRef.current); demoIntervalRef.current = null; }
    // Fire four positions with strictly increasing distance from destination to
    // fill distanceHistoryRef (MOVING_AWAY_STREAK=3) so the real movingAway
    // logic evaluates to true without needing a live route reference.
    DEMO_OFF_ROUTE_POINTS.forEach((pt, i) => {
      setTimeout(() => {
        setDemoGpsPoint({ latitude: pt.lat, longitude: pt.lng, accuracy: 15, lastFixAt: Date.now() });
      }, i * 300);
    });
  }, []);

  const handleDemoMissCheckIn = useCallback(() => {
    if (!HEADOUT_DEMO_ENABLED || !session) return;
    if (demoIntervalRef.current) { clearInterval(demoIntervalRef.current); demoIntervalRef.current = null; }
    // Backdate the session so the timer reads 0 — the real expired logic fires
    // unchanged. Nothing is persisted to AsyncStorage so the session restores
    // normally if the user refreshes.
    // A28: the demo moves the phone's own deadline, so the server's deadline
    // has to go with it or the countdown would ignore the simulated expiry.
    setSession({
      ...session,
      startTime: Date.now() - (session.durationMins * 60000 + 10000),
      serverDeadlineAt: null,
    });
  }, [session]);

  // "Check in now" (post-expiry): handleExtendTime ADDS minutes to the
  // existing deadline, which is correct for the 'arrived' screen (deadline is
  // still in the future there). Here, the deadline may already be well in the
  // past (the whole point of this screen), so a flat +15 could still land in
  // the past if more than 15 minutes have elapsed since expiry. This instead
  // computes however many minutes are needed to land the deadline at
  // "now + 15 min" specifically, then reuses handleExtendTime with THAT value.
  const handleCheckInNow = useCallback(async () => {
    if (!session || extending) return;
    const desiredDeadline = Date.now() + 15 * 60 * 1000;
    const currentDeadline = session.startTime + session.durationMins * 60 * 1000;
    const additionalMins = Math.max(1, Math.ceil((desiredDeadline - currentDeadline) / 60000));
    if (authToken && journeyToken) {
      handleExtendTime(additionalMins);   // keeps the server record (and its grace/reminder tracking) in sync too
      return;
    }
    // No backend journey record at all (GO1B_GPS_ENABLED off) — "check in"
    // still means something locally: reset the on-device timer.
    const updated = { ...session, durationMins: session.durationMins + additionalMins };
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
    setSession(updated);
  }, [session, extending, authToken, journeyToken, handleExtendTime]);
  handleCheckInNowRef.current = handleCheckInNow;

  // "I'm okay" acknowledges the deviation AND re-plans from here — forcing a
  // fresh Directions fetch (rather than waiting for the next re-route check)
  // so the reference route the next deviation check runs against reflects
  // where the traveller actually is now, not the path they already left.
  const handleOkayDeviated = useCallback(() => {
    setDeviatedDismissedAt(Date.now());
    setRouteInfo(null);
    // Judge "moving away" again from where she is now (she may have changed plan).
    awayRef.current = { minDistM: null, awaySinceMs: null };
    setAwayHeld(false);
    // Stops the 5-minute clock on the server: her circle is not told.
    if (journeyToken && authToken) void reportDeviation(journeyToken, 'fine', authToken);
    // 23 Dec 2026: and the trip card drops its "Are you okay?" too.
    if (journeyToken) void answeredOkayInApp(journeyToken);
  }, [journeyToken, authToken]);

  // GO1C: "Change destination" — a lightweight inline picker rather than
  // re-entering the full 3-step wizard (which is designed for first-time
  // setup, not editing a journey already in progress).
  const handleOpenChangeDestination = useCallback(() => {
    setChangeDestLabel(session?.destination ?? '');
    setChangeDestCoord(
      isValidCoord(session?.latitude ?? null, session?.longitude ?? null)
        ? { lat: session!.latitude!, lng: session!.longitude! } : null,
    );
    setChangeDestError(null);
    setShowChangeDest(true);
  }, [session]);

  const handleSaveChangeDestination = useCallback(async () => {
    if (!session || !changeDestLabel.trim() || changingDest) return;
    setChangingDest(true);
    setChangeDestError(null);
    try {
      if (authToken && journeyToken) {
        const r = await fetch(`${API_BASE}/api/journey/status/${journeyToken}/destination`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
          body: JSON.stringify({
            destination: changeDestLabel.trim(),
            lat: changeDestCoord?.lat ?? null,
            lng: changeDestCoord?.lng ?? null,
          }),
        });
        if (!r.ok) throw new Error();
      }
      const updated: HeadOutSession = {
        ...session,
        destination: changeDestLabel.trim(),
        latitude: changeDestCoord?.lat ?? session.latitude ?? null,
        longitude: changeDestCoord?.lng ?? session.longitude ?? null,
      };
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated)).catch(() => {});
      setSession(updated);
      setRouteInfo(null);                // force a fresh Directions fetch for the new destination
      referenceRouteRef.current = null;  // old route is meaningless against a different destination
      referenceRouteProviderRef.current = null;
      distanceHistoryRef.current = [];   // old trend data no longer means anything against a new destination
      setDeviatedDismissedAt(null);
      setShowChangeDest(false);
    } catch {
      setChangeDestError('Could not update your destination. Try again.');
    } finally {
      setChangingDest(false);
    }
  }, [session, changeDestLabel, changeDestCoord, changingDest, authToken, journeyToken]);

  // GO1B: GPS tracking — active only when session running, flag on, AND user
  // has seen the pre-permission rationale (handle_permissions_contract).
  // Fix 2 (21 Nov): stable callback — an inline arrow here is a new function
  // every render, which (before the hook's own ref-guard) recreated
  // requestPermission and re-ran the GPS start/stop effect in a loop
  // ('Maximum update depth exceeded' after Allow for this journey).
  const handlePermDenied = useCallback(() => setShowPermDeniedSettings(true), []);

  // D-42: she agreed to the prominent disclosure for THIS journey. Ask the OS
  // (foreground, then Android's separate "Allow all the time") and start the
  // foreground-service tracking; whatever the OS answers, in-app sharing
  // continues exactly as before.
  const handleBgDisclosureAgree = useCallback(async () => {
    setShowBgDisclosure(false);
    const result = await startJourneyBgTracking({
      journeyToken: journeyToken ?? '',
      expectedCheckinAt: session?.serverDeadlineAt ?? null,
      disclosureAgreed: true,
    });
    setBgTracking(result === 'started' ? 'on'
      : result === 'bg_denied' ? 'bg_denied'
      : result === 'fg_denied' ? 'fg_denied'
      : result === 'failed' ? 'failed' : 'off');
    giveLocationConsent();
  }, [journeyToken, session?.serverDeadlineAt, giveLocationConsent]);

  // 14 Dec 2026 (owner's APK test): live sharing starts on its own when the
  // journey starts. Starting the journey is the consent (the recap above
  // "Start journey" says so), so the "Allow for this journey" card is gone.
  // Android's own permission pop-ups can't be skipped: foreground location
  // is asked once if needed; "all the time" is only used when she already
  // allowed it on the readiness card, so no Settings page jumps up here.
  const autoConsentTried = useRef(false);
  useEffect(() => {
    if (!GO1B_GPS_ENABLED || !session || expired || session.pendingSafe) return;
    if (locationConsentGiven || session.locationOff || autoConsentTried.current) return;
    if (bgTrackingOffered && !journeyToken) return;   // wait for the server journey
    autoConsentTried.current = true;
    (async () => {
      if (bgTrackingOffered && !session.bgDeclined) {
        // 21 Dec 2026: started with "While using the app" too (see
        // startJourneyBgTracking), so sharing keeps going in the pocket.
        const result = await startJourneyBgTracking({
          journeyToken: journeyToken ?? '',
          expectedCheckinAt: session?.serverDeadlineAt ?? null,
          disclosureAgreed: true,
        });
        setBgTracking(result === 'started' ? 'on'
          : result === 'bg_denied' ? 'bg_denied'
          : result === 'fg_denied' ? 'fg_denied'
          : result === 'failed' ? 'failed' : 'off');
      }
      giveLocationConsent();
    })();
  }, [session, expired, locationConsentGiven, bgTrackingOffered, journeyToken, giveLocationConsent]);

  // 21 Dec 2026 (Callistus: live location must keep updating in the
  // background, also after a missed check-in): whenever she opens DHARA while
  // the journey is still being shared (before OR after the check-in time),
  // make sure the pocket service is running, and start it again if the phone
  // stopped it. Only from the open screen: Android allows starting it then.
  useEffect(() => {
    if (!bgTrackingOffered || !session || sharingOver || session.pendingSafe || session.bgDeclined) return;
    if (!locationConsentGiven || !journeyToken) return;
    let busy = false;
    const ensure = async () => {
      if (busy || AppState.currentState !== 'active') return;
      busy = true;
      try {
        if (await isBgTrackingRunning()) {
          // Extend time moved the check-in: keep sharing 3 h past the new one.
          await updateBgTrackingDeadline(journeyToken, session.serverDeadlineAt ?? null);
        } else {
          const result = await startJourneyBgTracking({
            journeyToken, expectedCheckinAt: session.serverDeadlineAt ?? null, disclosureAgreed: true,
          });
          setBgTracking(result === 'started' ? 'on' : result === 'fg_denied' ? 'fg_denied' : result === 'failed' ? 'failed' : 'off');
        }
      } finally { busy = false; }
    };
    void ensure();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void ensure(); });
    return () => sub.remove();
  }, [bgTrackingOffered, session, sharingOver, locationConsentGiven, journeyToken]);

  const handleBgDisclosureDecline = useCallback(() => {
    setShowBgDisclosure(false);
    setBgTracking('off');
    setSession(prev => (prev ? { ...prev, bgDeclined: true } : prev));
    AsyncStorage.getItem(SESSION_KEY)
      .then(raw => (raw ? AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ ...JSON.parse(raw), bgDeclined: true })) : undefined))
      .catch(() => {})
      .finally(giveLocationConsent);   // today's in-app-only sharing
  }, [giveLocationConsent]);
  // D-42 safety net: on every (re)open, stop a service left over from a
  // journey that no longer exists, is not this one, or has timed out. The
  // task also self-stops past its deadline, so a killed app can't track on.
  useEffect(() => {
    if (!bgTrackingOffered) return;
    void reconcileBgTracking(sharingOver ? null : (journeyToken ?? null));
  }, [bgTrackingOffered, journeyToken, sharingOver]);

  // 21 Dec 2026 (Callistus: re-routing quick + precise): the server re-plans
  // the route from her uploads; the screen takes that route, so her map and
  // the "Are you okay?" check follow the same line her circle sees. Adopted
  // routes are not saved back (that would re-stamp it and echo forever).
  const [serverRouteV, setServerRouteV] = useState<string>('');
  const adoptedRouteKeyRef = useRef<string | null>(null);
  const handleServerRoute = useCallback((r: ServerRoute) => {
    setServerRouteV(r.computedAt);
    if (!journeyToken || sharingOver) return;
    const now = Date.now();
    adoptedRouteKeyRef.current = `${journeyToken}:${now}`;
    // 22 Dec 2026: a traffic refresh (source "eta") is the same road with a
    // fresh arrival time, not a re-plan: keep the triangle rule's memory.
    if (r.source === 'eta' && r.points.length >= 2) {
      followRef.current = { ...followRef.current, key: `${journeyToken}:${routeKey(r.points)}`, bestAlongM: null };
    }
    setRouteInfo(prev => ({
      polyline: r.points,
      distanceMeters: r.distanceM ?? prev?.distanceMeters ?? 0,
      durationSeconds: r.durationS ?? prev?.durationSeconds ?? 0,
      provider: 'google',
      fetchedAt: now,
      fromLat: r.fromLat ?? r.points[0][0],
      fromLng: r.fromLng ?? r.points[0][1],
    }));
  }, [journeyToken, sharingOver]);

  // 21 Dec 2026 (Callistus: tell when she has stopped moving): the server
  // asks "Are you okay?" after she hasn't moved for a while (it judges it
  // from her uploads, app open or not). The answer is sent with each upload.
  const [stopCheck, setStopCheck] = useState<{ askedAt: string; since: string | null } | null>(null);
  const stopAnsweredRef = useRef<string | null>(null);
  const handleServerCheck = useCallback((chk: { kind: string; asked_at: string; since?: string | null } | null) => {
    if (!chk || chk.kind !== 'not_moving') { setStopCheck(null); return; }
    if (stopAnsweredRef.current === chk.asked_at) return;
    setStopCheck((prev) => (prev?.askedAt === chk.asked_at ? prev : { askedAt: chk.asked_at, since: chk.since ?? null }));
  }, []);
  // 23 Dec 2026: what a notification button did, mirrored on this screen.
  notifActionRef.current = (kind: JourneyActionKind) => {
    if (kind === 'fine') {
      setDeviatedDismissedAt(Date.now());
      awayRef.current = { minDistM: null, awaySinceMs: null };
      setAwayHeld(false);
      setStopCheck((prev) => { if (prev) stopAnsweredRef.current = prev.askedAt; return null; });
    } else if (kind === 'not_yet') {
      setArrivedDismissedAt(Date.now());
    } else if (kind === 'help_sent') {
      setHelpReqState('sent');
      setSafeState('idle');
    } else if (kind === 'help_refused') {
      setHelpRefused(true);
    } else if (kind === 'said_safe') {
      setHelpReqState('idle');
      setSafeState('told');
      setSafeFailures(0);
      setStopCheck((prev) => { if (prev) stopAnsweredRef.current = prev.askedAt; return null; });
      setDeviatedDismissedAt(Date.now());
    } else if (kind === 'im_safe_pending') {
      setSafeState('failed');
    } else if (kind === 'ended_elsewhere') {
      handleJourneyClosedByServer();
    }
  };

  const realGps = useJourneyGPS(
    journeyToken,
    // A35: once she has tapped "I'm safe", stop reading and sending location,
    // even while that request is still waiting to reach the server.
    GO1B_GPS_ENABLED && !!session && !sharingOver && locationConsentGiven && !session.pendingSafe,
    handlePermDenied,
    // A10b: a reading still waiting on this phone must still be sent after
    // sharing stops. Same conditions as above, without `!sharingOver`.
    {
      keepRetryingHeld: GO1B_GPS_ENABLED && !!session && locationConsentGiven && !session.pendingSafe,
      onJourneyClosed: handleJourneyClosedByServer,
      routeVersion: serverRouteV,
      onServerRoute: handleServerRoute,
      onServerCheck: handleServerCheck,
    },
  );
  // Demo simulator: when HEADOUT_DEMO_ENABLED and a demo control button has
  // been pressed, replace the GPS values with the simulated point. Every
  // downstream calculation (hasArrived, hasDeviated, offRoute, distanceToDestination)
  // runs against this data unchanged — the REAL screen logic determines what
  // is shown, not a shortcut. When the flag is off, realGps flows through
  // unchanged so this whole block is unreachable at runtime.
  const gps = (HEADOUT_DEMO_ENABLED && demoGpsPoint)
    ? {
        ...realGps,
        latitude:  demoGpsPoint.latitude,
        longitude: demoGpsPoint.longitude,
        accuracy:  demoGpsPoint.accuracy,
        tracking:  true,
        granted:   true,
        denied:    false,
        lastFixAt: demoGpsPoint.lastFixAt,
      }
    : realGps;

  const hasDestCoord = isValidCoord(session?.latitude ?? null, session?.longitude ?? null);

  // GO1C: fetch the route line + ETA. Runs once a live fix is available,
  // then only when the destination changed or "I'm okay" was tapped
  // (routeInfo reset to null), or when she is off the line on screen and
  // REROUTE_MIN_GAP_MS has passed since the last fetch (cost-saving design).
  // One request at a time, and a 30 s pause after a failed one: a GPS
  // update must never start a second paid Directions call while the first is
  // still on its way (slow network) or straight after one failed.
  const routeInFlightRef = useRef(false);
  const routeFailedAtRef = useRef(0);
  const routeSavedRef = useRef<string | null>(null);   // "token:fetchedAt" last saved
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  // The destination right now: an answer for an old destination (she changed
  // it while the request was on its way) is dropped.
  const destKeyRef = useRef('');
  destKeyRef.current = `${session?.latitude ?? ''},${session?.longitude ?? ''}`;
  useEffect(() => {
    if (!GO1C_LIVE_ROUTE_ENABLED || sharingOver || !hasDestCoord || !isValidCoord(gps.latitude, gps.longitude)) return;
    if (routeInFlightRef.current) return;
    if (Date.now() - routeFailedAtRef.current < ROUTE_RETRY_AFTER_FAIL_MS) return;
    if (routeInfo) {
      if (Date.now() - routeInfo.fetchedAt < REROUTE_MIN_GAP_MS) return;
      const offShownRoute = routeInfo.polyline.length >= 2
        && distanceToPolylineMeters(gps.latitude!, gps.longitude!, routeInfo.polyline) > ROUTE_DEVIATION_METERS;
      if (!offShownRoute) return;
    }
    if (!authToken) return; // N-02: directions now requires an authenticated session
    const fromLat = gps.latitude!, fromLng = gps.longitude!;
    const destLat = session!.latitude!, destLng = session!.longitude!;
    routeInFlightRef.current = true;
    fetch(
      `${API_BASE}/api/geo/directions?origin_lat=${fromLat}&origin_lng=${fromLng}` +
      `&dest_lat=${destLat}&dest_lng=${destLng}`,
      { headers: { Authorization: `Bearer ${authToken}` } },
    )
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!mountedRef.current) return;
        if (destKeyRef.current !== `${destLat},${destLng}`) return;
        if (!data || !Array.isArray(data.polyline)) { routeFailedAtRef.current = Date.now(); return; }
        setRouteInfo({
          polyline: data.polyline, distanceMeters: data.distance_meters,
          durationSeconds: data.duration_seconds, provider: data.provider,
          fetchedAt: Date.now(), fromLat, fromLng,
        });
      })
      .catch(() => { routeFailedAtRef.current = Date.now(); })   // non-fatal — map/ETA keeps the previous (or no) route
      .finally(() => { routeInFlightRef.current = false; });
  }, [gps.latitude, gps.longitude, hasDestCoord, sharingOver, routeInfo, session, authToken]);

  // Live tracking: save the route on the journey so her trusted person's map
  // draws the same line and arrival time without a second paid request. Runs
  // separately so a route fetched before the server confirmed the journey is
  // still saved once the journey token arrives.
  useEffect(() => {
    if (!routeInfo || !journeyToken || !authToken || routeInfo.polyline.length < 2) return;
    const key = `${journeyToken}:${routeInfo.fetchedAt}`;
    if (routeSavedRef.current === key) return;
    if (adoptedRouteKeyRef.current === key) return;   // came from the server
    routeSavedRef.current = key;
    fetch(`${API_BASE}/api/journey/status/${journeyToken}/route`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        points: thinPolyline(routeInfo.polyline, 1500),
        distance_m: routeInfo.distanceMeters ?? null,
        duration_s: routeInfo.durationSeconds ?? null,
        from_lat: routeInfo.fromLat, from_lng: routeInfo.fromLng,
      }),
    }).then(r => { if (!r.ok) routeSavedRef.current = null; })
      .catch(() => { routeSavedRef.current = null; });   // retried on the next change; her own map already has it
  }, [routeInfo, journeyToken, authToken]);

  // GO1C: arrival-zone + route-deviation detection — pure client-side math on
  // data already being collected (no extra network calls beyond the
  // Directions fetch above). Recomputes on every GPS fix.
  const distanceToDestination = useMemo(() => {
    if (!hasDestCoord || !isValidCoord(gps.latitude, gps.longitude)) return null;
    return haversineMeters(gps.latitude!, gps.longitude!, session!.latitude!, session!.longitude!);
  }, [gps.latitude, gps.longitude, hasDestCoord, session]);

  // The map dot glides between readings instead of jumping.
  const smoothPos = useSmoothPosition(gps.latitude, gps.longitude);

  // Arrival time between route checks: the route's time, scaled by how much
  // of the straight-line distance is left since the route was fetched.
  // 7 Dec 2026: also follows her real pace (useLiveEta), so a long stop
  // pushes the time up and moving faster brings it down. No Google calls.
  const etaRoute = useMemo(
    () => (routeInfo ? { durationSeconds: routeInfo.durationSeconds, fromLat: routeInfo.fromLat, fromLng: routeInfo.fromLng } : null),
    [routeInfo],
  );
  const gpsOk = isValidCoord(gps.latitude, gps.longitude);
  const etaNowSeconds = useLiveEta(
    hasDestCoord ? etaRoute : null,
    gpsOk ? gps.latitude : null, gpsOk ? gps.longitude : null,
    hasDestCoord ? session!.latitude! : null, hasDestCoord ? session!.longitude! : null,
  );

  useEffect(() => {
    if (distanceToDestination == null) return;
    const hist = distanceHistoryRef.current;
    hist.push(distanceToDestination);
    if (hist.length > MOVING_AWAY_STREAK) hist.shift();
  }, [distanceToDestination]);

  const arrivalRadius = session?.radiusMeters && isValidRadius(session.radiusMeters)
    ? session.radiusMeters : DEFAULT_ARRIVAL_RADIUS_M;

  // 12 Dec 2026: tell the background task what to watch for, so the phone can
  // ask "You've reached your destination" / "different way?" on the lock
  // screen. Re-sent when the destination, radius or shown route changes.
  const alertRoute = routeInfo?.polyline ?? null;
  // 20 Dec 2026: also the check-in time, so the phone can keep "I'm safe" on
  // the pinned notification after arrival and beep loudly at the check-in time.
  const alertDueAtMs = session
    ? localDeadlineAtMs({
        serverDeadlineAt: session.serverDeadlineAt,
        clockOffsetMs: session.clockOffsetMs,
        localDeadlineMs: session.startTime + session.durationMins * 60 * 1000,
      }, Date.now())
    : null;
  const alertDueKey = alertDueAtMs != null ? Math.round(alertDueAtMs / 10_000) : null;
  useEffect(() => {
    if (!journeyAlertsSupported() || !journeyToken || sharingOver || !hasDestCoord) return;
    void setJourneyAlertTarget({
      journeyToken,
      destLat: session!.latitude!, destLng: session!.longitude!,
      radiusM: arrivalRadius,
      route: thinRoute(alertRoute, 300),
      eta: etaRoute,
      remindMin: session?.remindBeforeMins ?? null,
      dueAtMs: alertDueAtMs,
      autoNotify: session?.autoNotifyOnNoResponse !== false && selectedRecipients.length > 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyToken, sharingOver, hasDestCoord, session?.latitude, session?.longitude, arrivalRadius, alertRoute, etaRoute, alertDueKey, session?.autoNotifyOnNoResponse, selectedRecipients.length, session?.remindBeforeMins]);

  // Only trust a fix that is recent AND at least as precise as the arrival radius.
  const fixIsFresh = gps.lastFixAt != null && Date.now() - gps.lastFixAt < OFFLINE_THRESHOLD_MS;
  const fixIsAccurate = gps.accuracy != null && gps.accuracy <= arrivalRadius;
  // "I've arrived" is on screen the whole journey. It ends with one tap at the
  // destination; anywhere else it asks once more, and her circle is told the
  // journey ended, never that she arrived.
  arrivedTapRef.current = () => {
    if (distanceToDestination != null && fixIsFresh && distanceToDestination <= arrivalRadius + ARRIVED_EXTRA_M) {
      void endSession('arrived');
    } else setEndAsk(distanceToDestination != null && fixIsFresh ? 'away' : 'end');
  };
  const hasArrived = GO1C_LIVE_ROUTE_ENABLED && distanceToDestination != null
    && fixIsFresh && fixIsAccurate && distanceToDestination <= arrivalRadius;

  // Deviation must be checked against a STABLE reference route, not whatever
  // routeInfo happens to be this instant. routeInfo refreshes every 2 min
  // from the traveller's CURRENT position — if deviation math used routeInfo
  // directly, every refresh would silently clear an active deviation (a route
  // recalculated from where you already are always has ~0 distance to you).
  // referenceRouteRef only adopts a new route while the traveller is NOT
  // currently flagged as deviated, so a genuine deviation persists until the
  // user acknowledges it (handleOkayDeviated / handleSaveChangeDestination),
  // not until the next unrelated ETA refresh happens to fire.
  const referenceRouteRef = useRef<[number, number][] | null>(null);
  const referenceRouteProviderRef = useRef<string | null>(null);

  // 18 Dec 2026 (Callistus): "a different way" now means moving AWAY from
  // the destination (300 m past her closest point, for 2 minutes), the same
  // rule as the lock-screen prompt (journeyAlertRules.trackAway). Leaving the
  // drawn road alone only re-plans the route (above), so a detour or short
  // cut never asks her anything.
  const awayRef = useRef<AwayState>({ minDistM: null, awaySinceMs: null });
  const awayKeyRef = useRef('');
  const [awayHeld, setAwayHeld] = useState(false);
  useEffect(() => {
    const key = `${journeyToken ?? ''}:${destKeyRef.current}`;
    if (awayKeyRef.current !== key) {
      awayKeyRef.current = key;
      awayRef.current = { minDistM: null, awaySinceMs: null };
      setAwayHeld(false);
    }
    if (distanceToDestination == null) return;
    const r = trackAway(awayRef.current, distanceToDestination, gps.accuracy ?? null, Date.now());
    awayRef.current = { minDistM: r.minDistM, awaySinceMs: r.awaySinceMs };
    setAwayHeld(r.held);
  }, [distanceToDestination, gps.accuracy, journeyToken]);

  // 19 Dec 2026 (Callistus, "the triangle"): A -> C -> B on another road is
  // fine, the route re-plans from C and she follows it. Only "moving away"
  // while ALSO not following the current route (off it, or back along it)
  // in the last 90 s counts as going off to D. Same rule as the lock screen.
  const followRef = useRef<{ key: string; bestAlongM: number | null; lastOffAtMs: number | null }>({ key: '', bestAlongM: null, lastOffAtMs: null });
  const [offLately, setOffLately] = useState(true);
  useEffect(() => {
    const route = routeInfo && routeInfo.polyline.length >= 2 ? routeInfo.polyline as [number, number][] : null;
    const f = followRef.current;
    const t = Date.now();
    if (route && isValidCoord(gps.latitude, gps.longitude)
        && gps.accuracy != null && gps.accuracy <= MAX_ACCURACY_FOR_DEVIATION_M) {
      const key = `${journeyToken ?? ''}:${routeKey(route)}`;
      if (f.key !== key) {
        // 21 Dec 2026: the server now re-plans within seconds of her leaving
        // the line, so she is rarely 150 m off any one route. A re-plan
        // itself counts as "left the route": going to D keeps causing them,
        // A -> C -> B causes one and then she follows it.
        if (f.key.startsWith(`${journeyToken ?? ''}:`) && f.key !== '') f.lastOffAtMs = t;
        f.key = key; f.bestAlongM = null;
      }
      const p = progressAlongRoute(gps.latitude!, gps.longitude!, route);
      f.bestAlongM = f.bestAlongM == null ? p.alongM : Math.max(f.bestAlongM, p.alongM);
      if (p.offM > REROUTE_OFF_M || p.alongM < f.bestAlongM - AWAY_MARGIN_M) f.lastOffAtMs = t;
    }
    setOffLately(offRouteLately(route, f.lastOffAtMs, t));
  }, [routeInfo, gps.latitude, gps.longitude, gps.accuracy, gps.lastFixAt, journeyToken]);

  const hasDeviated = GO1C_LIVE_ROUTE_ENABLED && !hasArrived && awayHeld && offLately;

  useEffect(() => {
    if (!routeInfo) return;
    if (!hasDeviated) {
      referenceRouteRef.current = routeInfo.polyline;
      referenceRouteProviderRef.current = routeInfo.provider;
    }
    // else: leave the existing reference route in place — see comment above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeInfo]);

  const now = Date.now();
  const arrivedDismissed = !!arrivedDismissedAt && now - arrivedDismissedAt < DISMISS_COOLDOWN_MS;
  const deviatedDismissed = !!deviatedDismissedAt && now - deviatedDismissedAt < DEVIATION_SNOOZE_MS;

  const journeyPhase: 'normal' | 'arrived' | 'deviated' =
    hasArrived && !arrivedDismissed ? 'arrived'
    : hasDeviated && !deviatedDismissed ? 'deviated'
    : 'normal';

  // Reset dismissals once their underlying condition clears, so a genuinely
  // new arrival/deviation later in the same journey isn't silently suppressed
  // by an old dismissal that never gets cleared otherwise.
  useEffect(() => { if (!hasArrived) setArrivedDismissedAt(null); }, [hasArrived]);
  useEffect(() => { if (!hasDeviated) setDeviatedDismissedAt(null); }, [hasDeviated]);

  // 18 Dec 2026 (Callistus): "Are you okay?" on screen = a strong buzz, and
  // the server starts a 5-minute clock. "I'm okay" stops it; "Need help"
  // alerts her circle at once; no answer = her circle is told (urgent app
  // alert + WhatsApp with the live map), unless she chose "Do nothing".
  const deviationAskedRef = useRef(false);
  useEffect(() => {
    if (journeyPhase !== 'deviated') { deviationAskedRef.current = false; return; }
    if (deviationAskedRef.current) return;
    deviationAskedRef.current = true;
    if (Platform.OS !== 'web') { try { Vibration.vibrate([0, 500, 200, 500, 200, 700]); } catch { /* no vibrator */ } }
    if (journeyToken && authToken) void reportDeviation(journeyToken, 'asked', authToken);
  }, [journeyPhase, journeyToken, authToken]);

  // Row 25: the deviation → trusted-circle auto-escalation that lived here
  // (15-minute episode timer + POST /journey/status/{token}/route-deviation)
  // was removed by owner decision, 21 Nov 2026. hasDeviated now drives the
  // in-app prompt only.

  // F2b / F2c: battery-aware upload hook + stable refs for the AppState handler
  const { lastGaspUpload } = useLocationUpload(authToken, GO1B_GPS_ENABLED ? journeyToken : null);
  const lastGaspUploadRef  = useRef(lastGaspUpload);
  useEffect(() => { lastGaspUploadRef.current = lastGaspUpload; }, [lastGaspUpload]);
  const sessionRef  = useRef<HeadOutSession | null>(null);
  const expiredRef  = useRef(false);
  const userRef     = useRef<unknown>(user);
  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { expiredRef.current = expired; }, [expired]);
  useEffect(() => { userRef.current    = user; },    [user]);
  const lastGaspFiredRef = useRef(false);

  // F2c: fire a last-gasp location upload when the app moves to background/inactive.
  // Registered once; reads dynamic values via refs to avoid stale closures.
  // - Only fires when a session is active and not yet expired.
  // - Guard (lastGaspFiredRef) prevents duplicate uploads per backgrounding event.
  // - Reset when the app returns to the foreground.
  // - When GO1B_GPS_ENABLED is OFF, journeyToken is null so lastGaspUpload is a no-op.
  // - A09: skipped unless the cached fix is a real, recent device fix
  //   (see src/safety/lastGaspGuard.ts).
  useEffect(() => {
    let prevState = AppState.currentState;
    const sub = AppState.addEventListener('change', async (nextState) => {
      const wasActive = prevState === 'active';
      prevState = nextState;
      if (nextState === 'active') {
        // Returned to foreground — reset guard for next backgrounding
        lastGaspFiredRef.current = false;
        return;
      }
      // Only fire once, on an active→background/inactive transition, during a live session
      if (
        !wasActive ||
        lastGaspFiredRef.current ||
        !sessionRef.current ||
        sessionRef.current.pendingSafe ||   // A35: she has said she is safe
        expiredRef.current
      ) return;
      lastGaspFiredRef.current = true;
      try {
        const uid: string = ((userRef.current as any)?.id) ?? 'anon';
        const cached = await getLastLocation(uid);
        // A09: getLastLocation() falls back to a hardcoded demo coordinate when
        // the cache is empty. Never upload that, or a stale fix, to the
        // trusted circle. Sending nothing is safer than sending a false place.
        if (!isUploadableLastGaspFix(cached)) return;
        await lastGaspUploadRef.current(
          cached.lat,
          cached.lng,
          cached.accuracyM,
          cached.plusCode || 'Unknown area',
          cached.capturedAt,   // A06: the fix's own capture time, not "now"
        );
      } catch { /* non-fatal */ }
    });
    return () => sub.remove();
  }, []); // mount-only; dynamic values accessed via refs

  const prepareAlertSMS = useCallback(async () => {
    const notifyContacts = circle.filter(ct => ct.notify !== false && !!ct.phone?.trim());
    let body = `I was heading to ${session?.destination ?? 'a location'} and my check-in timer has expired. Please check on me.`;

    // F3: append Plus Code only for GPS or server-sourced location.
    // Demo fallback is intentionally omitted — a fabricated coordinate in an
    // emergency SMS could misdirect first responders.
    try {
      const uid: string = (user as any)?.id ?? 'anon';
      const cached = await getLastLocation(uid);
      if (cached.source !== 'demo' && cached.plusCode) {
        const { age } = formatLocationFix(
          {
            latitude:   cached.lat,
            longitude:  cached.lng,
            accuracyM:  cached.accuracyM,
            capturedAt: cached.capturedAt,
          },
          new Date(),
        );
        body += `\nPlus Code: ${cached.plusCode} · ${age}`;
      }
    } catch {}

    if (notifyContacts.length > 0) {
      const phones = notifyContacts.map(ct => ct.phone).join(',');
      openExternal(`sms:${phones}?body=${encodeURIComponent(body)}`).catch(() => {});
    } else {
      openExternal(`sms:&body=${encodeURIComponent(body)}`).catch(() => {});
    }
  }, [circle, session, user]);

  // Loading: show a spinner instead of a blank white screen while AsyncStorage
  // is read. This takes < 300 ms on most devices but is visually noticeable
  // without a placeholder.
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface }}>
        <ActivityIndicator size="large" color={c.navy} />
      </View>
    );
  }
  // Help tapped after the journey had ended: nobody was told. Say so plainly.
  if (helpRefused) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, padding: 18, gap: 10 }} testID="headout-help-refused" accessibilityRole="alert">
        <Ionicons name="alert-circle" size={56} color={c.emergencyRed} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.activeTitle, { color: c.emergencyRed, textAlign: 'center' }]}>Help was NOT sent. Call 112</Text>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.note, { textAlign: 'center' }]}>This journey had already ended, so nobody was told.</Text>
        <Pressable
          testID="headout-help-refused-112"
          style={(s) => [styles.button, styles.alertButton, { alignSelf: 'stretch', marginTop: 8 }, focusRingStyle(s)]}
          onPress={() => router.push('/emergency')}
          accessibilityRole="button"
          accessibilityLabel="Open emergency numbers"
        >
          <Ionicons name="call-outline" size={18} color="#fff" />
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Open emergency numbers</Text>
        </Pressable>
        <Pressable
          testID="headout-help-refused-done"
          style={(s) => [focusRingStyle(s)]}
          onPress={() => { handleJourneyClosedByServer(); setHelpReqState('idle'); setHelpRefused(false); if (router.canGoBack()) router.back(); else router.replace('/(tabs)/home'); }}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>Done</Text>
        </Pressable>
      </View>
    );
  }
  // 29 Dec 2026: the tap to end shows at once, and nothing else can be tapped
  // by mistake while the server is told. 112 stays one tap away.
  if (session && closingJourney && !session.pendingSafe) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, padding: 18, gap: 12 }} testID="headout-ending" accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={c.verifiedGreen} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>Ending your journey…</Text>
        <Pressable
          testID="headout-ending-emergency"
          style={(s) => [focusRingStyle(s)]}
          onPress={() => router.push('/emergency')}
          accessibilityRole="button"
          accessibilityLabel="Open emergency numbers"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline, { color: c.emergencyRed }]}>Open emergency numbers</Text>
        </Pressable>
      </View>
    );
  }
  // Fix 6: "I'm safe" just succeeded — confirm it calmly instead of
  // teleporting the user back into wizard step 1 with no acknowledgement.
  if (!session && safeConfirmed) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, padding: 18, gap: 10 }} testID="headout-marked-safe">
        <Ionicons name="checkmark-circle" size={56} color={c.verifiedGreen} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>{closedAsArrived ? "You've arrived ✓" : 'Journey ended ✓'}</Text>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.note, { textAlign: 'center' }]}>
          Your journey has ended. If your Trusted Circle was following it, they can no longer see your location.
        </Text>
        <Pressable
          testID="headout-safe-done"
          style={(s) => [styles.button, styles.safeButton, { alignSelf: 'stretch', marginTop: 8 }, focusRingStyle(s)]}
          // 22 Nov (Vivek): Done returns to where the journey was started
          // (Home, or Women's Shield). Starting the journey already cleared the
          // setup steps, so one step back is that screen. Nothing to go back to
          // (opened straight onto the journey): go Home.
          onPress={() => { setSafeConfirmed(false); if (router.canGoBack()) router.back(); else router.replace('/(tabs)/home'); }}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Done</Text>
        </Pressable>
        <Pressable
          testID="headout-safe-new-journey"
          style={(s) => [focusRingStyle(s)]}
          onPress={() => { setSafeConfirmed(false); router.replace('/women/head-out/destination'); }}
          accessibilityRole="button"
          accessibilityLabel="Plan another journey"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>Plan another journey</Text>
        </Pressable>
      </View>
    );
  }
  // No session yet — the redirect effect above is about to send the user into
  // the wizard. Return null so there is nothing to flash before the transition.
  if (!session) return null;

  // Fix 5/7 (21 Nov): several actions only make sense when somebody is in the
  // journey's circle; with nobody there, show a way to add someone instead.
  const hasCircleRecipients = (session.recipientLinkIds?.length ?? 0) > 0;

  // 29 Dec 2026 (Callistus): after Need help, and when a check-in is close,
  // "I'm safe" is right there. It tells her circle; the journey goes on.
  const helpOpen = helpReqState === 'sending' || helpReqState === 'sent';
  const safeWanted = helpOpen || (secsLeft > 0 && secsLeft <= 5 * 60);
  const safeBlock = expired || pendingSafe ? null : (
    <>
      {(safeState === 'told' || safeState === 'noted') && !helpOpen && (
        <View style={styles.saidSafeCard} testID="headout-said-safe" accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={22} color={c.verifiedGreen} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.saidSafeTitle}>{safeState === 'told' ? 'Your circle was told you are safe' : 'Marked safe. Your journey continues'}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.saidSafeBody}>Your journey is still on. Tap "I've arrived" when you reach.</Text>
          </View>
        </View>
      )}
      {safeState === 'failed' && (
        <View style={styles.alarmOffBanner} testID="headout-im-safe-pending" accessibilityRole="alert">
          <Ionicons name="warning-outline" size={20} color={c.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.alarmBannerTitle, { color: c.emergencyRed }]}>{PENDING_TEXT.im_safe.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{PENDING_TEXT.im_safe.body}</Text>
          </View>
        </View>
      )}
      {(safeWanted || safeState === 'sending' || safeState === 'failed') && (
        <>
          <Pressable
            testID="headout-im-safe"
            disabled={safeState === 'sending'}
            style={(s) => [styles.button, styles.safeButton, { marginTop: 10 }, safeState === 'sending' && { opacity: 0.6 }, focusRingStyle(s)]}
            onPress={() => { void sayImSafe(); }}
            accessibilityRole="button"
            accessibilityLabel="I'm safe"
          >
            {safeState === 'sending'
              ? <ActivityIndicator size="small" color="#fff" />
              : <Ionicons name="shield-checkmark-outline" size={20} color="#fff" />}
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{"I'm safe"}</Text>
          </Pressable>
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
            {safeState === 'sending' ? 'Telling your circle you are safe…' : 'Tells your circle you are safe. Your journey and live location stay on.'}
          </Text>
        </>
      )}
    </>
  );

  return (
    <View style={styles.root}>
      {/* 26 Nov: the header stays fixed above the scroll, edge to edge, so
          content never slides under the status bar. */}
      <ScreenHeader
        title="Head out safely"
        subtitle={authToken ? 'Your trusted circle is told only as per your settings' : 'Set a check-in timer — nothing is sent automatically'}
      />
    <ScrollView
      ref={gs.ref}
      onScroll={gs.onScroll}
      scrollEventThrottle={64}
      style={{ flex: 1 }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + headOutBottomGutter(32) }]}
      keyboardShouldPersistTaps="handled"
      testID="head-out-screen"
    >

        <EmergencyWarning />
      {/* ── Demo controller banner — QA only, never shown in production ──── */}
      {HEADOUT_DEMO_ENABLED && (
        <View style={styles.demoBanner} testID="headout-demo-banner">
          <View style={styles.demoBannerHeader}>
            <Ionicons name="flask-outline" size={14} color="#8A6A1E" />
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.demoBannerTitle}>Demo mode · simulated location, nothing is sent</Text>
          </View>
          <View style={styles.demoBtnRow}>
            <Pressable
              testID="headout-demo-start-route"
              style={styles.demoBtn}
              onPress={handleDemoStartRoute}
              accessibilityRole="button"
              accessibilityLabel="Demo: start simulated route"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.demoBtnTxt}>Start route</Text>
            </Pressable>
            <Pressable
              testID="headout-demo-enter-zone"
              style={styles.demoBtn}
              onPress={handleDemoEnterZone}
              accessibilityRole="button"
              accessibilityLabel="Demo: enter arrival zone"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.demoBtnTxt}>Enter arrival zone</Text>
            </Pressable>
            <Pressable
              testID="headout-demo-off-route"
              style={styles.demoBtn}
              onPress={handleDemoGoOffRoute}
              accessibilityRole="button"
              accessibilityLabel="Demo: go off route"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.demoBtnTxt}>Go off route</Text>
            </Pressable>
            <Pressable
              testID="headout-demo-miss-checkin"
              style={styles.demoBtn}
              onPress={handleDemoMissCheckIn}
              accessibilityRole="button"
              accessibilityLabel="Demo: miss check-in"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.demoBtnTxt}>Miss check-in</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* A30: tell her plainly whether the server-held alarm is armed. */}
      {!expired && journeyAlarm === 'connecting' && (
        <View style={styles.alarmPendingBanner} testID="headout-alarm-connecting" accessibilityLiveRegion="polite">
          <Ionicons name="sync-outline" size={18} color="#8A6A1E" />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerTitle}>{ALARM_COPY.connecting.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{ALARM_COPY.connecting.body}</Text>
          </View>
        </View>
      )}
      {!expired && journeyAlarm === 'not_active' && (
        <View style={styles.alarmOffBanner} testID="headout-alarm-not-active" accessibilityRole="alert">
          <Ionicons name="warning-outline" size={20} color={c.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.alarmBannerTitle, { color: c.emergencyRed }]}>{ALARM_COPY.not_active.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{ALARM_COPY.not_active.body}</Text>
            <Pressable
              testID="headout-alarm-retry"
              disabled={creatingJourney}
              onPress={() => { void createJourney(); }}
              style={(st) => [styles.alarmRetryBtn, focusRingStyle(st)]}
              accessibilityRole="button"
              accessibilityLabel="Try again to reach DHARA's server"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmRetryTxt}>
                {creatingJourney ? ALARM_COPY.not_active.retrying : ALARM_COPY.not_active.retry}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* A14: the server ended this journey, so the phone stopped sending. */}
      {closedByServer && (
        <View style={styles.alarmOffBanner} testID="headout-journey-closed" accessibilityRole="alert">
          <Ionicons name="information-circle-outline" size={20} color={c.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.alarmBannerTitle, { color: c.emergencyRed }]}>This journey has ended</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>
              DHARA&apos;s server closed it, so your location is no longer being shared and no one will
              be alerted for it. Start a new journey if you are still on your way.
            </Text>
          </View>
        </View>
      )}

      {/* A35: a request she made that the server has not confirmed yet. */}
      {pendingSafe && (
        <View style={styles.alarmOffBanner} testID="headout-safe-pending" accessibilityRole="alert">
          <Ionicons name="warning-outline" size={20} color={c.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.alarmBannerTitle, { color: c.emergencyRed }]}>{CLOSE_COPY.safe_pending.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{CLOSE_COPY.safe_pending.body}</Text>
            <Pressable
              testID="headout-safe-retry"
              disabled={closingJourney}
              onPress={() => { void endSession(); }}
              style={(st) => [styles.alarmRetryBtn, focusRingStyle(st)]}
              accessibilityRole="button"
              accessibilityLabel="Try again to tell DHARA's server you are safe"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmRetryTxt}>{closingJourney ? CLOSE_COPY.retrying : CLOSE_COPY.retry}</Text>
            </Pressable>
          </View>
        </View>
      )}
      {pendingRevoke && !pendingSafe && (
        <View style={styles.alarmOffBanner} testID="headout-revoke-pending" accessibilityRole="alert">
          <Ionicons name="warning-outline" size={20} color={c.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.alarmBannerTitle, { color: c.emergencyRed }]}>{CLOSE_COPY.revoke_pending.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{CLOSE_COPY.revoke_pending.body}</Text>
            <Pressable
              testID="headout-revoke-retry"
              disabled={revokingShare}
              onPress={() => { void stopSharing(); }}
              style={(st) => [styles.alarmRetryBtn, focusRingStyle(st)]}
              accessibilityRole="button"
              accessibilityLabel="Try again to stop sharing"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmRetryTxt}>{revokingShare ? CLOSE_COPY.retrying : CLOSE_COPY.retry}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {stopCheck && !session.pendingSafe && (
            <View style={[styles.activeCard, styles.deviatedCard]} testID="headout-stopped-card">
              <Ionicons name="pause-circle-outline" size={28} color="#8A6A1E" />
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>{"You haven't moved for a while"}</Text>
              {!!stopCheck.since && (
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>
                  {`In the same place since ${new Date(stopCheck.since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`}
                </Text>
              )}
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.note, styles.areYouOkayTxt]}>Are you okay?</Text>
              <Pressable
                testID="headout-stopped-okay"
                style={(s) => [styles.button, styles.safeButton, focusRingStyle(s)]}
                onPress={() => {
                  stopAnsweredRef.current = stopCheck.askedAt;
                  setStopCheck(null);
                  if (journeyToken && authToken) void reportDeviation(journeyToken, 'fine', authToken);
                  if (journeyToken) void answeredOkayInApp(journeyToken);
                }}
                accessibilityRole="button"
                accessibilityLabel="I'm okay"
              >
                <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{"I'm okay"}</Text>
              </Pressable>
              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && selectedRecipients.length > 0 && (
                <Pressable
                  testID="headout-stopped-need-help"
                  style={(s) => [styles.button, styles.alertButton, focusRingStyle(s)]}
                  onPress={requestHelp}
                  accessibilityRole="button"
                  accessibilityLabel="Request help from your Trusted Circle"
                >
                  <Ionicons name="warning-outline" size={18} color="#fff" />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Need help</Text>
                </Pressable>
              )}
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
                {selectedRecipients.length === 0
                  ? 'No one is following this journey, so nobody will be told. In danger, call 112.'
                  : session.autoNotifyOnNoResponse === false
                  ? 'Your Trusted Circle is not told about this automatically. They\'re only notified if you tap "Need help".'
                  : 'If you don\'t answer in 5 minutes, your Trusted Circle is told you haven\'t moved, with your live location. Moving on or tapping "I\'m okay" stops that.'}
              </Text>
            </View>
      )}

      {expired ? (
            <View style={[styles.activeCard, styles.expiredCard]} testID="headout-expired-card">
              {/* 19 Dec 2026 (Callistus): keep the live map after a missed
                  check-in: where she is now, the route and where she chose to go. */}
              {hasDestCoord && (
                <ActiveJourneyMap
                  testID="headout-expired-map"
                  currentLat={smoothPos.lat} currentLng={smoothPos.lng}
                  destLat={session.latitude!} destLng={session.longitude!}
                  radiusMeters={arrivalRadius} routePolyline={routeInfo?.polyline ?? null}
                />
              )}
              <Ionicons name="cloud-offline-outline" size={32} color={c.emergencyRed} />
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.expiredTitle}>Check-in not received</Text>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>{"We haven't received your check-in."}</Text>
              {GO1B_GPS_ENABLED && locationConsentGiven && !session.pendingSafe && (
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note} testID="headout-expired-sharing">
                  {sharingOver
                    ? 'Live sharing has stopped. Your trusted circle can still see your last location.'
                    : 'Your trusted circle can still see your live location until you check in or end the journey.'}
                </Text>
              )}

              {GO1B_GPS_ENABLED && (
                <View style={styles.statusCard} testID="headout-phone-status">
                  <Ionicons
                    name={gps.lastFixAt && Date.now() - gps.lastFixAt < OFFLINE_THRESHOLD_MS ? 'wifi-outline' : 'cloud-offline-outline'}
                    size={20} color={gps.lastFixAt && Date.now() - gps.lastFixAt < OFFLINE_THRESHOLD_MS ? c.verifiedGreen : '#8A6A1E'}
                  />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.statusCardLabel}>Phone status</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.statusCardValue}>
                      {gps.lastFixAt == null
                        ? 'No location received yet'
                        : Date.now() - gps.lastFixAt < OFFLINE_THRESHOLD_MS
                          ? 'Looks online'
                          : `Looks offline (last location ${Math.round((Date.now() - gps.lastFixAt) / 60000)} min ago)`}
                    </Text>
                  </View>
                </View>
              )}

              {/* A30: the server never accepted this journey, so no automatic
                  alert exists. Say so, instead of showing nothing. */}
              {serverJourneyNeeded && !journeyToken && (
                <View style={[styles.statusCard, styles.alarmOffCard]} testID="headout-alarm-not-active-expired" accessibilityRole="alert">
                  <Ionicons name="warning-outline" size={20} color={c.emergencyRed} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.statusCardValue, { color: c.emergencyRed }]}>{ALARM_COPY.expired_not_active.title}</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmBannerBody}>{ALARM_COPY.expired_not_active.body}</Text>
                  </View>
                </View>
              )}

              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && selectedRecipients.length > 0 && (
                <View style={styles.statusCard} testID="headout-server-alert-status">
                  <Ionicons name="time-outline" size={20} color={c.navy} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.statusCardLabel}>Server alert status</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.statusCardValue} testID="headout-server-alert-text">
                      {alertStatusText({
                        state: alertReport, autoNotifyOff, pendingSafe,
                        graceCountdown: formatCountdown(graceSecsLeft ?? 0),
                      })}
                    </Text>
                  </View>
                </View>
              )}

              {notifyRecipients.length > 0 && (
                <View style={styles.notifyListBlock} testID="headout-notify-list">
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.togglesHeader}>Your Trusted Circle</Text>
                  {notifyRecipients.map(link => {
                    const uri = !failedNotifyPhotos[link.id] ? notifyPhotoUri(link.invitee_user_id) : null;
                    return (
                      <View key={link.id} style={styles.notifyRow}>
                        {uri ? (
                          <Image source={{ uri }} style={styles.avatar} onError={() => setFailedNotifyPhotos(f => ({ ...f, [link.id]: true }))} />
                        ) : (
                          <View style={styles.avatarFallback}><Ionicons name="person" size={16} color={c.muted} /></View>
                        )}
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.notifyName}>{link.contact_name}</Text>
                        <View style={{ flex: 1 }} />
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.notifyEta}>
                          {recipientAlertLabel({
                            state: alertReport, linkId: link.id, autoNotifyOff, pendingSafe,
                            graceCountdown: formatCountdown(graceSecsLeft ?? 0),
                          })}
                        </Text>
                        <Ionicons name="time-outline" size={14} color={c.muted} />
                      </View>
                    );
                  })}
                </View>
              )}

              {/* 23 Dec 2026 (Callistus: "check in" kept adding 15 minutes):
                  the main button now really checks in (I'm safe ends the
                  trip and tells her circle); more time is a small, separate
                  choice she has to tap on purpose. 29 Dec 2026: I'm safe tells
                  her circle and the trip goes on; I've arrived ends it. */}
              <Pressable
                testID="headout-check-in-now"
                disabled={pendingSafe || safeState === 'sending'}
                style={(s) => [styles.button, styles.safeButton, { marginTop: 14 }, focusRingStyle(s)]}
                onPress={() => { void sayImSafe(); }}
                accessibilityRole="button"
                accessibilityLabel="I'm safe, check in"
              >
                <Ionicons name="checkmark-done-outline" size={18} color="#fff" />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{safeState === 'sending' ? 'Checking in…' : "I'm safe, check in"}</Text>
              </Pressable>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
                {safeState === 'failed' ? PENDING_TEXT.im_safe.body : 'Tells your circle you are safe. Your journey and live location stay on.'}
              </Text>
              <Pressable
                testID="headout-more-time"
                disabled={extending || pendingSafe}
                onPress={handleCheckInNow}
                style={(s) => [{ alignSelf: 'center', marginTop: 10, paddingVertical: 6 }, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel="Not there yet, add 15 minutes"
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>{extending ? 'Adding time…' : 'Not there yet? +15 min'}</Text>
              </Pressable>
              {!!extendError && <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.inlineError}>{extendError}</Text>}

              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && selectedRecipients.length > 0 && alertReport.report === 'idle' && graceSecsLeft !== 0 && !pendingSafe && (
                <Pressable testID="headout-raise-alert-now" onPress={raiseAlertNow} style={(s) => [focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel="Raise alert now">
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>Raise alert now</Text>
                </Pressable>
              )}

              {/* Distinct, older, local-device-only system — NOT the same
                  "Trusted Circle" shown above. Kept visually secondary
                  (outline, not solid) and clearly separated so it doesn't
                  read as a duplicate of the automated flow above it. */}
{!ALERTS_PUSH_ONLY && (
              <>
              <View style={styles.smsDivider}>
                <View style={styles.smsDividerLine} />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.smsDividerTxt}>or text someone directly</Text>
                <View style={styles.smsDividerLine} />
              </View>
              <Pressable
                testID="headout-alert-circle"
                style={(s) => [styles.button, styles.outlineAlertBtn, focusRingStyle(s)]}
                onPress={prepareAlertSMS}
                accessibilityRole="button"
                accessibilityLabel="Text my emergency contacts"
              >
                <Ionicons name="chatbubble-outline" size={18} color={c.emergencyRed} />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.emergencyRed }]}>Text my emergency contacts</Text>
              </Pressable>
              </>
              )}
            </View>
      ) : journeyPhase === 'arrived' ? (
            <View style={styles.activeCard} testID="headout-arrived-card">
              {hasDestCoord && (
                <ActiveJourneyMap
                  testID="headout-arrived-map"
                  currentLat={smoothPos.lat} currentLng={smoothPos.lng}
                  destLat={session.latitude!} destLng={session.longitude!}
                  radiusMeters={arrivalRadius} routePolyline={routeInfo?.polyline ?? null}
                />
              )}
              <Ionicons name="checkmark-circle-outline" size={28} color={c.verifiedGreen} />
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>{"You're at your destination"}</Text>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>
                {`We've detected you're within the arrival zone (${Math.round(arrivalRadius)} m) of "${session.destination}". This doesn't automatically mean you're safe — confirm below.`}
              </Text>
              {/* Arrived action row — two equal buttons side by side */}
              <View style={styles.arrivedBtnRow}>
                <Pressable
                  testID="headout-i-arrived"
                  style={(s) => [styles.button, styles.safeButton, styles.arrivedHalf, focusRingStyle(s)]}
                  onPress={() => { void endSession('arrived'); }}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm I arrived"
                >
                  <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>I arrived</Text>
                </Pressable>
                <Pressable
                  testID="headout-not-here-yet"
                  style={(s) => [styles.button, styles.outlineNavyBtn, styles.arrivedHalf, focusRingStyle(s)]}
                  onPress={handleDismissArrived}
                  accessibilityRole="button"
                  accessibilityLabel="Not there yet"
                >
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.navy }]}>Not there yet</Text>
                </Pressable>
              </View>
              <Pressable
                testID="headout-extend-time"
                disabled={extending}
                onPress={() => handleExtendTime(15)}
                style={(s) => [focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel="Extend check-in time by 15 minutes"
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>{extending ? 'Extending…' : 'Extend time (+15 min)'}</Text>
              </Pressable>
              {!!extendError && <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.inlineError}>{extendError}</Text>}
            </View>
      ) : journeyPhase === 'deviated' ? (
            <View style={[styles.activeCard, styles.deviatedCard]} testID="headout-deviated-card">
              {hasDestCoord && (
                <ActiveJourneyMap
                  testID="headout-deviated-map"
                  currentLat={smoothPos.lat} currentLng={smoothPos.lng}
                  destLat={session.latitude!} destLng={session.longitude!}
                  radiusMeters={arrivalRadius} routePolyline={routeInfo?.polyline ?? null}
                />
              )}
              <Ionicons name="warning-outline" size={28} color="#8A6A1E" />
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>You seem to be going a different way</Text>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>You are moving away from your destination.</Text>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.note, styles.areYouOkayTxt]}>Are you okay?</Text>
              <Pressable
                testID="headout-im-okay"
                style={(s) => [styles.button, styles.safeButton, focusRingStyle(s)]}
                onPress={handleOkayDeviated}
                accessibilityRole="button"
                accessibilityLabel="I'm okay"
              >
                <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{"I'm okay"}</Text>
              </Pressable>
              <Pressable
                testID="headout-change-destination"
                style={(s) => [styles.button, styles.outlineBtn, focusRingStyle(s)]}
                onPress={handleOpenChangeDestination}
                accessibilityRole="button"
                accessibilityLabel="Change destination"
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.navy }]}>Change destination</Text>
              </Pressable>
              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && selectedRecipients.length > 0 && (
                <Pressable
                  testID="headout-deviated-need-help"
                  style={(s) => [styles.button, styles.alertButton, focusRingStyle(s)]}
                  onPress={requestHelp}
                  accessibilityRole="button"
                  accessibilityLabel="Request help from your Trusted Circle"
                >
                  <Ionicons name="warning-outline" size={18} color="#fff" />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Need help</Text>
                </Pressable>
              )}
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
                {selectedRecipients.length === 0
                  ? 'No one is following this journey, so nobody will be told. In danger, call 112.'
                  : session.autoNotifyOnNoResponse === false
                  ? 'Your Trusted Circle is not told about this automatically — you chose "Do nothing" for missed responses in Step 3. They\'re only notified if you tap "Need help" above.'
                  : 'If you don\'t answer in 5 minutes, your Trusted Circle is told you may be off route, with your live location. Tap "I\'m okay" to stop that.'}
              </Text>
            </View>
      ) : (
          <>
            <BgTrackingDisclosure
              visible={showBgDisclosure}
              onAgree={() => { void handleBgDisclosureAgree(); }}
              onDecline={handleBgDisclosureDecline}
            />
            <Modal
              visible={helpChoiceOpen}
              transparent
              animationType="fade"
              onRequestClose={() => setHelpChoiceOpen(false)}
            >
              <View style={styles.helpChoiceBackdrop}>
                <View style={styles.helpChoiceCard} testID="headout-help-choice">
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>Do you need help?</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>Choose what to do. Nothing is sent until you tap.</Text>
                  <Pressable
                    testID="headout-help-choice-alert"
                    style={(s) => [styles.button, styles.helpChoiceRed, focusRingStyle(s)]}
                    onPress={() => { setHelpChoiceOpen(false); void requestHelp(); }}
                    accessibilityRole="button"
                    accessibilityLabel="Alert my trusted circle"
                  >
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Alert my trusted circle</Text>
                  </Pressable>
                  <Pressable
                    testID="headout-help-choice-112"
                    style={(s) => [styles.button, styles.helpChoiceRedOutline, focusRingStyle(s)]}
                    onPress={() => { setHelpChoiceOpen(false); router.push('/emergency'); }}
                    accessibilityRole="button"
                    accessibilityLabel="Call 112"
                  >
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.emergencyRed }]}>Call 112</Text>
                  </Pressable>
                  <Pressable
                    testID="headout-help-choice-okay"
                    style={(s) => [styles.button, styles.outlineNavyBtn, focusRingStyle(s)]}
                    onPress={() => setHelpChoiceOpen(false)}
                    accessibilityRole="button"
                    accessibilityLabel="I'm okay, it was a mistake"
                  >
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.navy }]}>{"I'm okay, it was a mistake"}</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
            {/* 22 Dec 2026 (test report #4): the old on-screen "Are you okay?
                You haven't moved for about 10 minutes … nobody is told" card is
                gone. Stillness is now judged once, on the server (ask at 10 min,
                circle told 5 min later unless she answers or moves), and shown
                in the "headout-stopped-card" above, with honest wording. */}
            <View style={styles.activeCard} testID="headout-active-card">
              {/* P9 (v2.2 'On the way'): say plainly when the chosen people
                  can see the journey. Reads existing state only — shown
                  only while the server journey exists, someone is picked and
                  sharing has not been stopped. */}
              {UI_V22_P9 && journeyToken && hasCircleRecipients && !sharingRevoked && !pendingRevoke && (
                <View style={styles.sharingOnBanner} testID="headout-sharing-on" ref={guideRef('ho.sharing')} collapsable={false} accessibilityRole="text">
                  <View style={styles.sharingOnDot} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.sharingOnTitle}>Sharing is on</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.sharingOnBody}>The people you chose can see this journey.</Text>
                  </View>
                </View>
              )}
              <View style={styles.activeHeader}>
                <Ionicons name="navigate-circle-outline" size={26} color={c.navy} />
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>Journey active</Text>
              </View>
              {/* Polish (reference design): map first, then arrival time, then
                  where from and where to, then the check-in timer. */}
              {GO1C_LIVE_ROUTE_ENABLED && hasDestCoord && (
                <ActiveJourneyMap
                  testID="headout-active-map"
                  currentLat={smoothPos.lat} currentLng={smoothPos.lng}
                  destLat={session.latitude!} destLng={session.longitude!}
                  radiusMeters={arrivalRadius} routePolyline={routeInfo?.polyline ?? null}
                />
              )}
              {!!routeInfo && (
                <View style={styles.etaRow} testID="headout-eta">
                  <View style={styles.etaCell}>
                    <Ionicons name="time-outline" size={20} color={c.navy} />
                    <View>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.etaLbl}>Arriving in</Text>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.etaVal} accessibilityLabel={`${routeInfo.provider === 'approximate' ? 'About ' : ''}${formatTravelTimeSpoken(etaNowSeconds ?? routeInfo.durationSeconds)}`}>{routeInfo.provider === 'approximate' ? '~' : ''}{formatTravelTime(etaNowSeconds ?? routeInfo.durationSeconds)}</Text>
                    </View>
                  </View>
                  <View style={styles.etaDivider} />
                  <View style={styles.etaCell}>
                    <View>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.etaLbl}>{routeInfo.provider === 'approximate' ? 'ETA (estimated)' : 'ETA'}</Text>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.etaVal}>{new Date(Date.now() + (etaNowSeconds ?? routeInfo.durationSeconds) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
                    </View>
                  </View>
                </View>
              )}
              <View style={styles.fromToCard} testID="headout-from-to">
                <View style={styles.fromToRow}>
                  <View style={styles.fromDot} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.fromToLbl}>From</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.fromToVal}>Your current location</Text>
                  </View>
                </View>
                <View style={styles.fromToLine} />
                <View style={styles.fromToRow}>
                  <Ionicons name="location" size={16} color={c.emergencyRed} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.fromToLbl}>To</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.fromToVal} numberOfLines={2}>{session.destination}</Text>
                  </View>
                </View>
              </View>
              {journeyAlarm === 'active' && (
                <View style={styles.alarmOnRow} testID="headout-alarm-active">
                  <Ionicons name="shield-checkmark-outline" size={14} color={c.verifiedGreen} />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.alarmOnTxt}>{ALARM_COPY.active.body}</Text>
                </View>
              )}
              {GO1C_LIVE_ROUTE_ENABLED && gps.tracking && !(fixIsFresh && fixIsAccurate) && (
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note} testID="headout-location-uncertain">
                  {"Location uncertain — DHARA can't confirm your arrival from this reading. Tap \"I've arrived\" or \"Need help\" yourself."}
                </Text>
              )}
              {!!session.radiusMeters && (
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.radiusTxt}>
                  {GO1B_GPS_ENABLED
                    // GPS row below already states the real tracking status — don't
                    // also assert "not active" here, that would contradict it.
                    ? `Planned area: ${session.radiusMeters} m`
                    : `Planned area: ${session.radiusMeters} m · Monitoring not active`}
                </Text>
              )}
              <View ref={guideRef('ho.checkin')} collapsable={false} style={styles.checkinBox}>
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.timerLbl}>Next check-in in</Text>
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} testID="headout-timer" style={styles.timerDisplay} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatCountdown(secsLeft)}</Text>
              </View>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>{'Tap "I\'ve arrived" when you reach. DHARA will help you alert your circle if this timer runs out.'}</Text>
              {ALERTS_PUSH_ONLY && hasCircleRecipients && (
                // Push-only: her circle already got an app notification when
                // the journey started, and gets one for a missed check-in or
                // a help request. No SMS screen, so nothing is sent twice.
                <View style={styles.pushOnlyNote} testID="headout-push-only-note">
                  <Ionicons name="notifications-outline" size={16} color={c.navy} />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.pushOnlyNoteTxt}>
                    Your trusted circle gets a DHARA app notification if you miss your check-in or ask for help.
                  </Text>
                </View>
              )}
              {/* GO1B: GPS permission-contract UI (handle_permissions_contract) */}
              {GO1B_GPS_ENABLED && !!session && !expired && (
                <>
                  {/* Step 1: pre-OS rationale — shown before any permission is requested */}
                  {!locationConsentGiven && !gps.denied && (
                    <View style={styles.gpsRationaleCard} testID="gps-rationale-card">
                      <Ionicons name="location-outline" size={18} color="#1E5BD0" />
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsRationaleTitle}>Share your location with your guardian?</Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsRationaleBody}>
                          DHARA shares your live location with your Trusted Circle during this journey. Sharing stops when you arrive or end the journey.
                        </Text>
                        <Pressable
                          testID="gps-allow-btn"
                          style={(s) => [styles.gpsAllowBtn, focusRingStyle(s)]}
                          onPress={() => {
                            // D-42: the Play prominent disclosure comes BEFORE
                            // any OS permission dialog. Decline falls back to
                            // today's in-app-only sharing.
                            if (bgTrackingOffered) setShowBgDisclosure(true);
                            else giveLocationConsent();
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Allow location sharing for this journey"
                        >
                          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsAllowBtnText}>Allow for this journey</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {/* Step 2: tracking indicator — shown once consent given.
                      gps.error is set once and only for the known, permanent
                      "web doesn't support this" case (see useJourneyGPS's web
                      branch) — distinct from "still starting up", which is
                      transient and resolves within a second or two on native. */}
                  {locationConsentGiven && !showPermDeniedSettings && (
                    <View style={styles.gpsRow} accessibilityLabel={gps.tracking ? `GPS tracking active, last area: ${gps.area}` : (gps.error ?? 'GPS starting')}>
                      <Ionicons
                        name={gps.tracking ? 'location' : gps.error ? 'information-circle-outline' : 'location-outline'}
                        size={14}
                        color={gps.tracking ? '#087951' : c.muted}
                      />
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.gpsLabel, gps.tracking && { color: '#087951' }]}>
                        {gps.denied
                          ? 'Location access denied — guardian page will not show your area'
                          : gps.error
                            ? gps.error
                            : gps.tracking
                              ? `Tracking active${gps.area ? ` · ${gps.area}` : ''}${gpsFixDetail(gps.accuracy, gps.lastFixAt)}`
                              : 'Starting location tracking…'}
                      </Text>
                    </View>
                  )}
                  {/* 17 Dec 2026 (Callistus): live sharing must keep going with the
                      app closed or the phone locked. Asks for "Allow all the
                      time" with plain reasons (battery is asked at first opening),
                      and starts background sharing by itself once allowed. */}
                  {bgTrackingOffered && locationConsentGiven && !session?.bgDeclined && (
                    <KeepSharingCard
                      journeyActive={!!session && !sharingOver && !session.pendingSafe && !!journeyToken}
                      journeyToken={journeyToken ?? null}
                      expectedCheckinAt={session?.serverDeadlineAt ?? null}
                    />
                  )}

                  {/* Step 3: permanent denial — canAskAgain=false — show Settings path */}
                  {(showPermDeniedSettings || (gps.denied && !gps.canAskAgain)) && (
                    <View style={styles.gpsDeniedCard} testID="gps-denied-settings-card">
                      <Ionicons name="location-outline" size={18} color="#C73236" />
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsDeniedTitle}>Location permission blocked</Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsDeniedBody}>
                          Your device has blocked location access for DHARA. Your guardian&apos;s page will not show your area during this journey. To enable it, open Settings and allow location access.
                        </Text>
                        <Pressable
                          testID="gps-open-settings-btn"
                          style={(s) => [styles.gpsSettingsBtn, focusRingStyle(s)]}
                          onPress={() => Linking.openSettings()}
                          accessibilityRole="button"
                          accessibilityLabel="Open device Settings to allow location access"
                        >
                          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsSettingsBtnText}>Open Settings</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </>
              )}
              {/* Fix 7: Extend is available on the normal active card too,
                  not only on the arrived card. */}
              <Pressable
                ref={guideRef('ho.extend')}
                testID="headout-active-extend-time"
                disabled={extending}
                onPress={() => handleExtendTime(15)}
                style={(s) => [focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel="Extend check-in time by 15 minutes"
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>{extending ? 'Extending…' : 'Extend time (+15 min)'}</Text>
              </Pressable>
              {!!extendError && <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.inlineError}>{extendError}</Text>}
              {/* Fix 5: with nobody in the circle, prompt to add a person
                  instead of silently hiding every circle action. */}
              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && !hasCircleRecipients && (
                <View style={styles.gpsRationaleCard} testID="headout-empty-circle-prompt">
                  <Ionicons name="people-outline" size={18} color={c.navy} />
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsRationaleTitle}>No one is in your Trusted Circle</Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsRationaleBody}>
                      Nobody will be told if you need help on this journey. Add a person so someone has your back.
                    </Text>
                    <Pressable
                      testID="headout-add-circle-person"
                      style={(s) => [styles.gpsAllowBtn, focusRingStyle(s)]}
                      onPress={() => router.push('/women/trusted-circle')}
                      accessibilityRole="button"
                      accessibilityLabel="Add a person to your Trusted Circle"
                    >
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.gpsAllowBtnText}>Add a person</Text>
                    </Pressable>
                  </View>
                </View>
              )}
              {/* L2 (21 Nov): a clear Need help action is ALWAYS on the active
                  card. With people in the circle it uses the existing
                  help_requested flow; otherwise it opens the existing
                  emergency screen (the same place the global Help pill goes).
                  No new send path. */}
              {TRUSTED_CIRCLE_RECIPIENT && GO1B_GPS_ENABLED && journeyToken && selectedRecipients.length > 0 ? (
                <>
                  <Pressable
                    ref={guideRef('ho.help')}
                    testID="headout-need-help"
                    disabled={helpReqState === 'sending'}
                    style={(s) => [styles.button, styles.alertButton, { marginTop: 10 }, helpReqState === 'sending' && { opacity: 0.6 }, focusRingStyle(s)]}
                    onPress={() => { void requestHelp(); }}
                    accessibilityRole="button"
                    accessibilityLabel={helpReqState === 'failed' ? 'Retry asking your Trusted Circle for help' : 'Request help from your Trusted Circle'}
                  >
                    {helpReqState === 'sending'
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Ionicons name="warning-outline" size={18} color="#fff" />}
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{helpReqState === 'failed' ? 'Need help — try again' : 'Need help'}</Text>
                  </Pressable>
                  {helpReqState === 'failed' ? (
                    <>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.disclosureNote, { color: '#C73236' }]} testID="headout-help-failed-note">
                        Your circle was NOT told. Call 112 now, or try again.
                      </Text>
                      <Pressable
                        testID="headout-help-failed-emergency"
                        style={(s) => [styles.button, styles.alertButton, { marginTop: 6 }, focusRingStyle(s)]}
                        onPress={() => router.push('/emergency')}
                        accessibilityRole="button"
                        accessibilityLabel="Open emergency numbers"
                      >
                        <Ionicons name="call-outline" size={18} color="#fff" />
                        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Open emergency numbers</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
                      {helpReqState === 'sent'
                        ? 'Your Trusted Circle has been asked for help with your latest shared location.'
                        : helpReqState === 'sending'
                          ? 'Sending…'
                          : 'Sends a help alert to the people you picked for this journey.'}
                    </Text>
                  )}
                </>
              ) : (
                <>
                  <Pressable
                    ref={guideRef('ho.help')}
                    testID="headout-need-help-emergency"
                    style={(s) => [styles.button, styles.alertButton, { marginTop: 10, alignSelf: 'stretch' }, focusRingStyle(s)]}
                    onPress={() => router.push('/emergency')}
                    accessibilityRole="button"
                    accessibilityLabel="Need help — open emergency numbers"
                  >
                    <Ionicons name="warning-outline" size={18} color="#fff" />
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>Need help</Text>
                  </Pressable>
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
                    Opens emergency help with numbers like 112 and 181. No one in your Trusted Circle is alerted — nobody is selected for this journey.
                  </Text>
                </>
              )}
              {safeBlock}
              {journeyToken && hasCircleRecipients && (
                sharingRevoked ? (
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote} testID="headout-sharing-revoked-note">
                    {"Sharing stopped. Your trusted circle can no longer see this journey's location or status."}
                  </Text>
                ) : (
                  <Pressable
                    testID="headout-stop-sharing"
                    disabled={revokingShare}
                    style={(s) => [styles.button, styles.stopSharingBtn, { marginTop: 10 }, focusRingStyle(s)]}
                    onPress={stopSharing}
                    accessibilityRole="button"
                    accessibilityLabel="Stop sharing this journey with your trusted circle"
                  >
                    <Ionicons name="stop-circle-outline" size={18} color={c.muted} />
                    <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.muted }]}>{revokingShare ? 'Stopping…' : 'Stop sharing'}</Text>
                  </Pressable>
                )
              )}
            </View>
          </>
      )}

          {!expired && journeyPhase !== 'normal' && safeBlock}
          {/* 29 Dec 2026 (Callistus): only "I've arrived" completes the journey,
              so it is here from start to end. The arrival card has its own. */}
          {(expired || journeyPhase !== 'arrived') && !pendingSafe && (
            <Pressable
              testID="headout-arrived"
              style={(s) => [styles.button, styles.arrivedButton, focusRingStyle(s)]}
              onPress={() => arrivedTapRef.current()}
              accessibilityRole="button"
              accessibilityLabel="I've arrived"
            >
              <Ionicons name="flag-outline" size={20} color="#fff" />
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{"I've arrived"}</Text>
            </Pressable>
          )}
          {!pendingSafe && (
            <Pressable
              testID="headout-end"
              style={(s) => [{ alignSelf: 'center', paddingVertical: 8, minHeight: 48, justifyContent: 'center' }, focusRingStyle(s)]}
              onPress={() => setEndAsk('end')}
              accessibilityRole="button"
              accessibilityLabel="End journey"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={[styles.linkTxt, styles.linkTxtUnderline]}>End journey</Text>
            </Pressable>
          )}
      <Modal visible={!!endAsk} transparent animationType="fade" onRequestClose={() => setEndAsk(null)}>
        <View style={styles.helpChoiceBackdrop}>
          <View style={styles.helpChoiceCard} testID="headout-end-ask">
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.activeTitle}>End your journey now?</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.note}>
              {endAsk === 'away'
                ? "You don't seem to be at your destination yet. If you end it, live sharing stops and your circle is told it ended, not that you arrived."
                : 'Live location stops, and your circle is told you are safe and ended the journey.'}
            </Text>
            <Pressable
              testID="headout-end-keep"
              style={(s) => [styles.button, styles.safeButton, focusRingStyle(s)]}
              onPress={() => setEndAsk(null)}
              accessibilityRole="button"
              accessibilityLabel="No, keep sharing"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>No, keep sharing</Text>
            </Pressable>
            <Pressable
              testID="headout-end-yes"
              style={(s) => [styles.button, styles.outlineNavyBtn, focusRingStyle(s)]}
              onPress={() => { setEndAsk(null); void endSession(); }}
              accessibilityRole="button"
              accessibilityLabel="Yes, end it"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.buttonText, { color: c.navy }]}>Yes, end it</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.disclosureNote}>
        {journeyToken && (session.recipientLinkIds?.length ?? 0) > 0
          ? (session.autoNotifyOnNoResponse === false
              ? 'Your selected trusted circle was told this journey started. They are not alerted automatically if you miss a check-in.'
              : 'Your selected trusted circle was told this journey started. If you miss your check-in, they are alerted 2 minutes after the timer ends.')
          : journeyToken
              ? 'No alerts have been sent. Your journey timer runs on DHARA\u2019s server, but no Trusted Circle was selected, so nobody is told automatically.'
              : 'Nothing has been sent and DHARA\u2019s server could not record this journey \u2014 your session is saved on this device only, and no alerts can be sent.'}
      </Text>

      {/* GO1C: Change destination — a lightweight inline picker, not the full
          first-time-setup wizard (see handleOpenChangeDestination). */}
      <Modal
        visible={showChangeDest}
        transparent
        animationType="fade"
        onRequestClose={() => setShowChangeDest(false)}
      >
        <View style={styles.simOverlay}>
          <View style={styles.simBox} testID="headout-change-dest-modal">
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.simTitle}>Change destination</Text>
            <TextInput
              testID="headout-change-dest-input"
              value={changeDestLabel}
              onChangeText={setChangeDestLabel}
              placeholder="Where are you heading now?"
              placeholderTextColor={c.muted}
              style={styles.changeDestInput}
            />
            <DestinationMapPicker
              testID="headout-change-dest-map"
              latitude={changeDestCoord?.lat ?? null}
              longitude={changeDestCoord?.lng ?? null}
              radiusMeters={arrivalRadius}
              onPositionChange={(lat, lng) => setChangeDestCoord({ lat, lng })}
              mapHeight={180}
            />
            {!!changeDestError && <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.inlineError}>{changeDestError}</Text>}
            <Pressable
              testID="headout-change-dest-save"
              disabled={changingDest || !changeDestLabel.trim()}
              style={(s) => [styles.button, (changingDest || !changeDestLabel.trim()) && styles.buttonDisabled, { marginTop: 8 }, focusRingStyle(s)]}
              onPress={handleSaveChangeDestination}
              accessibilityRole="button"
              accessibilityLabel="Save new destination"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.buttonText}>{changingDest ? 'Saving…' : 'Save new destination'}</Text>
            </Pressable>
            <Pressable
              testID="headout-change-dest-cancel"
              style={(s) => [{ marginTop: 10, alignItems: 'center' }, focusRingStyle(s)]}
              onPress={() => setShowChangeDest(false)}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.linkTxt}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </ScrollView>
    <ScreenGuide screen="headout.trip" steps={TRIP_GUIDE} scrollRef={gs.ref} scrollYRef={gs.y} />
    </View>
  );
}

// Screen guide for the trip in progress, first time only (owner, 20 Dec 2026).
// Batch C (20 Dec 2026): 2 boxes, the check-in timer and Need help.
const TRIP_GUIDE: GuideStep[] = [
  { target: 'ho.checkin', key: 'o9' },
  { target: 'ho.help', key: 'o11' },
];

const styles = StyleSheet.create({
  helpChoiceBackdrop: { flex: 1, backgroundColor: 'rgba(8,43,79,0.45)', justifyContent: 'center', padding: 22 },
  helpChoiceCard: { backgroundColor: c.surface, borderRadius: 22, padding: 18, gap: 10 },
  helpChoiceRed: { backgroundColor: c.emergencyRed },
  helpChoiceRedOutline: { backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.emergencyRed },
  pushOnlyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#EEF3FB', borderRadius: 12, padding: 12, marginTop: 10 },
  pushOnlyNoteTxt: { flex: 1, fontSize: 13, lineHeight: 18, color: c.navy },
  root: { flex: 1, backgroundColor: c.background },
  content: { padding: 16, gap: 16 },
  note: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, lineHeight: 18 },
  // 26 Nov: buttons fill the card (the cards centre their children, which
  // shrank each button to its label) and keep side padding, so long labels
  // wrap inside the button instead of running past its edges.
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, backgroundColor: c.navy, borderRadius: 14, paddingVertical: 14,
    paddingHorizontal: 16, minHeight: 52, alignSelf: 'stretch',
  },
  buttonText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff', textAlign: 'center', flexShrink: 1 },
  safeButton: { backgroundColor: c.verifiedGreen },
  arrivedButton: { backgroundColor: c.navy },
  saidSafeCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#E9F6EF', borderRadius: 14, padding: 12, marginTop: 10, alignSelf: 'stretch' },
  saidSafeTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14.5, color: c.ink },
  saidSafeBody: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: c.muted, marginTop: 2 },
  bgTrackingNote: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 17, marginTop: 4 },
  // P9 'Sharing is on' banner (v2.2 On the way header, green)
  sharingOnBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: c.verifiedGreen, borderRadius: 12,
    paddingVertical: 10, paddingHorizontal: 14, marginBottom: 12, minHeight: 48,
  },
  sharingOnDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.85)' },
  sharingOnTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: '#fff' },
  sharingOnBody: { fontFamily: theme.fonts.body, fontSize: 12, color: 'rgba(255,255,255,0.92)', marginTop: 1 },
  alertButton: { backgroundColor: c.emergencyRed },
  outlineBtn: { backgroundColor: c.navySoft, borderWidth: 1.5, borderColor: c.navy },
  activeCard: {
    backgroundColor: c.surface, borderRadius: 18, borderWidth: 1,
    borderColor: c.lines, padding: 16, gap: 8, alignItems: 'center', marginBottom: 4,
  },
  expiredCard: { borderColor: c.emergencyRed, backgroundColor: '#FFF0F0' },
  activeHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  activeTitle: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: c.navy },
  destTxt: {
    fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.ink,
    textAlign: 'center', paddingHorizontal: 8,
  },
  radiusTxt: {
    fontFamily: theme.fonts.body, fontSize: 12, color: c.muted,
    textAlign: 'center',
  },
  timerLbl: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 8 },
  timerDisplay: {
    fontFamily: theme.fonts.displayBold, fontSize: 40, color: c.navy,
    lineHeight: 48, textAlign: 'center', alignSelf: 'stretch', fontVariant: ['tabular-nums'],
  },
  expiredTitle: { fontFamily: theme.fonts.displayBold, fontSize: 19, color: c.emergencyRed },
  disclosureNote: {
    fontFamily: theme.fonts.body, fontSize: 12, color: c.muted,
    textAlign: 'center', marginTop: 8,
  },
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  gpsLabel: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, flex: 1, textAlign: 'center' },
  // handle_permissions_contract — pre-OS rationale card
  gpsRationaleCard: { flexDirection: 'row', gap: 10, backgroundColor: '#EEF5FF', borderRadius: 10, padding: 12, marginTop: 10, alignItems: 'flex-start' },
  gpsRationaleTitle: { fontFamily: theme.fonts.body, fontSize: 12, fontWeight: '600', color: '#1E3A8A', marginBottom: 3 },
  gpsRationaleBody: { fontFamily: theme.fonts.body, fontSize: 12, color: '#1E5BD0', lineHeight: 17 },
  gpsAllowBtn: { marginTop: 8, backgroundColor: c.navy, borderRadius: 8, minHeight: UI_V22_P9 ? 48 : 44, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 16, alignSelf: 'flex-start' },
  gpsAllowBtnText: { fontFamily: theme.fonts.body, fontSize: 12, color: '#fff', fontWeight: '600' },
  // handle_permissions_contract — permanent denial + Settings redirect
  gpsDeniedCard: { flexDirection: 'row', gap: 10, backgroundColor: '#FFF0F0', borderRadius: 10, padding: 12, marginTop: 10, alignItems: 'flex-start' },
  gpsDeniedTitle: { fontFamily: theme.fonts.body, fontSize: 12, fontWeight: '600', color: '#C73236', marginBottom: 3 },
  gpsDeniedBody: { fontFamily: theme.fonts.body, fontSize: 12, color: '#690F16', lineHeight: 17 },
  gpsSettingsBtn: { marginTop: 8, backgroundColor: '#C73236', borderRadius: 8, paddingVertical: 7, paddingHorizontal: 14, alignSelf: 'flex-start' },
  gpsSettingsBtnText: { fontFamily: theme.fonts.body, fontSize: 12, color: '#fff', fontWeight: '600' },
  simOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  simBox: { backgroundColor: '#fff', borderRadius: 18, padding: 22, width: '100%', maxWidth: 400, gap: 6 },
  simTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.ink },
  // GO1C: live route / arrival / deviation
  buttonDisabled: { opacity: 0.6 },
  stopSharingBtn: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.lines },
  // "Check-in not received" screen
  statusCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch',
    backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines,
    borderRadius: 12, padding: 12, marginTop: 10,
  },
  statusCardLabel: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.muted },
  statusCardValue: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, marginTop: 1 },
  togglesHeader: {
    fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy,
    textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2,
  },
  notifyListBlock: { alignSelf: 'stretch', marginTop: 14, gap: 6 },
  notifyRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines,
    borderRadius: 10, padding: 10,
  },
  notifyName: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.ink },
  notifyEta: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.navySoft },
  avatarFallback: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: c.navySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  smsDivider: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch', marginTop: 16, marginBottom: 2 },
  smsDividerLine: { flex: 1, height: 1, backgroundColor: c.lines },
  smsDividerTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  outlineAlertBtn: { backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.emergencyRed },
  deviatedCard: { borderColor: '#8A6A1E', backgroundColor: '#FFF4E6' },
  areYouOkayTxt: { fontFamily: theme.fonts.bodyBold, color: c.ink, fontSize: 14 },
  etaTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy, marginTop: 2 },
  etaRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', backgroundColor: c.soft, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  etaCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  etaDivider: { width: 1, alignSelf: 'stretch', backgroundColor: c.lines, marginHorizontal: 12 },
  etaLbl: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  etaVal: { fontFamily: theme.fonts.bodyBold, fontSize: 17, color: c.navy },
  fromToCard: { alignSelf: 'stretch', borderWidth: 1, borderColor: c.lines, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  fromToRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fromDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.blue, borderWidth: 2, borderColor: c.blueBorder, marginHorizontal: 2 },
  fromToLine: { width: 2, height: 14, backgroundColor: c.lines, marginLeft: 7, marginVertical: 2 },
  fromToLbl: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  fromToVal: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  checkinBox: { alignSelf: 'stretch', alignItems: 'center', borderTopWidth: 1, borderTopColor: c.lines, paddingTop: 8, marginTop: 4 },
  linkTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.navy, paddingVertical: 6 },
  linkTxtUnderline: { textDecorationLine: 'underline' },
  inlineError: { fontFamily: theme.fonts.body, fontSize: 12, color: c.emergencyRed, textAlign: 'center' },
  changeDestInput: {
    backgroundColor: c.background, borderWidth: 1, borderColor: c.lines, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontFamily: theme.fonts.body, fontSize: 13,
    color: c.ink, marginTop: 10, marginBottom: 10,
  },
  // ── Arrived card — side-by-side action buttons ──────────────────────────────
  arrivedBtnRow: { flexDirection: 'row', gap: 10, marginTop: 4, alignSelf: 'stretch' },
  arrivedHalf: { flex: 1 },
  outlineNavyBtn: { backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.navy },
  // ── Demo simulator banner ────────────────────────────────────────────────────
  // A30: server-alarm state
  alarmPendingBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: '#FFF4E6', borderWidth: 1, borderColor: '#E8B956',
    borderRadius: 12, padding: 12, marginBottom: 10,
  },
  alarmOffBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: '#FFF0F0', borderWidth: 1.5, borderColor: c.emergencyRed,
    borderRadius: 12, padding: 12, marginBottom: 10,
  },
  alarmOffCard: { alignItems: 'flex-start', backgroundColor: '#FFF0F0', borderColor: c.emergencyRed },
  alarmBannerTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: '#8A6A1E' },
  alarmBannerBody: { fontFamily: theme.fonts.body, fontSize: 12, color: c.ink, lineHeight: 17, marginTop: 2 },
  alarmRetryBtn: {
    alignSelf: 'flex-start', marginTop: 8, paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: 10, borderWidth: 1.5, borderColor: c.navy, backgroundColor: c.surface, minHeight: UI_V22_P9 ? 48 : 44, justifyContent: 'center',
  },
  alarmRetryTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.navy },
  alarmOnRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch' },
  alarmOnTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  demoBanner: {
    backgroundColor: '#FFF4E6', borderWidth: 1, borderColor: '#E8B956',
    borderRadius: 12, padding: 12, marginBottom: 10,
  },
  demoBannerHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  demoBannerTitle: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: '#8A6A1E', flex: 1 },
  demoBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  demoBtn: {
    backgroundColor: '#E8B956', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 7,
  },
  demoBtnTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: '#78350f' },
});