/**
 * Guardian screen — PR-1B full + Gate B area expansion + live location
 * ──────────────────────────────────────────────────────────────────────
 * Opens via the dhara://guardian/{token} deep link or direct navigation.
 *
 * Auth gate: viewer must be signed in to see any journey data.
 * Gate A:    viewer must be an accepted trusted_circle_link recipient for
 *            the specific journey identified by this token.
 * Gate B — HISTORICAL_ONLY (temp_location=false):
 *            traveller name, timestamps, status. No destination or area.
 * Gate B — HISTORICAL_WITH_APPROVED_CORRESPONDENCE (temp_location=true):
 *            Adds destination, last-known area, and live coordinates for map.
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { ageMinutes } from '@/src/safety/serverClock';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { useAuth } from '@/src/auth';
import { API_BASE } from '@/src/apiBase';

import { openExternal } from '@/src/outbound';
import { v22SectionLabel } from '@/src/v22SectionLabel';
import { ActiveJourneyMap } from '@/src/women/ActiveJourneyMap';
import { useLiveEta, useSmoothPosition } from '@/src/women/liveTracking';
import { formatTravelTime } from '@/src/women/formatTravelTime';
const c = theme.colors;

// Auto-refresh interval for active journeys. 5 s so the dot on the map moves
// like a ride-hailing app (7 Dec 2026, was 30 s). The traveller uploads about
// every 10 s; the server throttles at 8 s.
const REFRESH_MS = 2_000;   // 20 Dec 2026: matches the phone's 2 s updates (was 4 s)

// ── Types ─────────────────────────────────────────────────────────────────────

type LiveLocation = {
  lat: number;
  lng: number;
  accuracy?: number;
  area?: string;
  updated_at?: string;
  /** A28: how old this reading is, worked out by the server from the true
   *  capture time. Absent from older servers. */
  age_seconds?: number;
};

type GuardianData =
  | {
      kind: 'active';
      access_level: string;
      traveller_display: string;
      destination?: string;       // present only when temp_location permission granted
      area?: string;              // last-known area name; present at HISTORICAL_WITH_APPROVED_CORRESPONDENCE
      last_location?: LiveLocation; // coordinates; present when GPS data available + temp_location=true
      /** 7 Dec 2026: destination pin + saved route line (temp_location only). */
      destination_point?: { lat: number; lng: number; radius_m?: number };
      route?: {
        points: [number, number][];
        distance_m?: number;
        duration_s?: number;
        from_lat?: number;
        from_lng?: number;
        age_seconds?: number;
      } | null;
      started_at: string;
      expected_checkin_at: string;
      status: 'in_progress';
      safe_at: null;
    }
  | {
      kind: 'closed';
      access_level: string;
      traveller_display: string;
      status: 'safe' | string;
      closed_at: string | null;
      arrived?: boolean;
    };

type ScreenState =
  | { phase: 'loading' }
  | { phase: 'unauthenticated' }
  | { phase: 'error'; code: 403 | 404 | 410 | 0; message: string }
  | { phase: 'data'; data: GuardianData };

// ── Helpers ───────────────────────────────────────────────────────────────────

function _fmt(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  } catch { return iso.slice(0, 16); }
}

/** A28: the server's own answer when it sends one, so a wrong clock on the
 *  recipient's phone cannot make a stale position look fresh (or the
 *  reverse). Falls back to this device's clock for an older server. */
/** Minutes without a new position before the page says her location is quiet. */
const LOCATION_QUIET_MIN = 2;

function _ageMinutes(loc?: LiveLocation): number | null {
  return ageMinutes({
    serverAgeSeconds: loc?.age_seconds,
    capturedAtIso: loc?.updated_at,
    nowMs: Date.now(),
  });
}

/** Same wording as her own screen, e.g. "18 min" or "2 hr 30 min". */
function _etaText(seconds: number | null): string | null {
  if (seconds == null) return null;
  return formatTravelTime(seconds);
}

function _mapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function GuardianScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token: string }>();
  const { token: authToken } = useAuth() as any;

  const [state, setState] = useState<ScreenState>({ phase: 'loading' });
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  // 7 Dec 2026: with a 5 s refresh, one dropped request on a phone network
  // used to replace the whole page with an error and stop the refresh. A
  // background refresh that fails for a passing reason now keeps the last
  // known journey on screen and just says it is reconnecting.
  const [reconnecting, setReconnecting] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Live map inputs (hooks must run on every render, so worked out here).
  const activeData = state.phase === 'data' && state.data.kind === 'active' ? state.data : null;
  const live = activeData?.last_location ?? null;
  const smooth = useSmoothPosition(live?.lat ?? null, live?.lng ?? null);
  const destPt = activeData?.destination_point ?? null;
  const routeInfo = activeData?.route ?? null;
  const etaRoute = useMemo(
    () => (routeInfo?.duration_s != null
      ? { durationSeconds: routeInfo.duration_s, fromLat: routeInfo.from_lat ?? NaN, fromLng: routeInfo.from_lng ?? NaN }
      : null),
    [routeInfo?.duration_s, routeInfo?.from_lat, routeInfo?.from_lng],
  );
  // Same arrival time as her own screen: route estimate + her real pace.
  const etaSeconds = useLiveEta(
    destPt ? etaRoute : null, live?.lat ?? null, live?.lng ?? null,
    destPt?.lat ?? null, destPt?.lng ?? null,
  );

  const fetchJourney = useCallback(async (silent = false) => {
    if (!authToken) {
      setState({ phase: 'unauthenticated' });
      return;
    }
    if (!silent) setState({ phase: 'loading' });
    try {
      const resp = await fetch(`${API_BASE}/api/journey/${token}/guardian`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      if (resp.status === 410) {
        setState({ phase: 'error', code: 410, message: 'This journey link has expired (links are valid for 24 hours).' });
        return;
      }
      if (resp.status === 404) {
        setState({ phase: 'error', code: 404, message: 'Journey not found. This link may no longer exist.' });
        return;
      }
      if (resp.status === 403) {
        setState({ phase: 'error', code: 403, message: 'You are not listed as a trusted recipient for this journey.' });
        return;
      }
      if (!resp.ok) {
        if (silent) { setReconnecting(true); return; }
        setState({ phase: 'error', code: 0, message: 'Could not load journey details. Please try again.' });
        return;
      }

      const json = await resp.json();
      // A revoked journey keeps status 'in_progress' but is closed — deciding
      // from status alone showed "LIVE" for a journey the owner had stopped.
      const isClosed = json.status !== 'in_progress' || !!json.closed_at || !!json.safe_at;
      if (!isClosed) {
        setState({
          phase: 'data',
          data: { kind: 'active', ...json },
        });
      } else {
        setState({
          phase: 'data',
          data: { kind: 'closed', ...json },
        });
      }
      setLastRefreshed(new Date());
      setReconnecting(false);
    } catch {
      if (silent) { setReconnecting(true); return; }
      setState({ phase: 'error', code: 0, message: 'Could not reach server. Please check your connection.' });
    }
  }, [authToken, token]);

  // Start / stop auto-refresh for active journeys
  useEffect(() => {
    if (state.phase === 'data' && (state.data as GuardianData & { kind: string }).kind === 'active') {
      intervalRef.current = setInterval(() => fetchJourney(true), REFRESH_MS);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [state.phase, fetchJourney]);

  useEffect(() => {
    if (authToken === undefined) return; // auth not yet resolved
    if (!authToken) {
      setState({ phase: 'unauthenticated' });
      return;
    }
    fetchJourney();
  }, [authToken, fetchJourney]);

  // ── Render ────────────────────────────────────────────────────────────────

  const renderBody = () => {
    switch (state.phase) {

      case 'loading':
        return (
          <View style={styles.centeredBlock}>
            <ActivityIndicator size="large" color={c.navy} />
            <Text style={styles.loadingTxt}>Loading journey details…</Text>
          </View>
        );

      case 'unauthenticated':
        return (
          <View style={styles.centeredBlock} testID="guardian-unauthenticated">
            <View style={styles.iconWrap}>
              <Ionicons name="lock-closed-outline" size={40} color={c.navy} />
            </View>
            <Text style={styles.cardTitle}>Sign in to view</Text>
            <Text style={styles.cardBody}>
              This is a private journey link. Sign in to DHARA to see the details shared with you.
            </Text>
            <Pressable
              testID="guardian-signin-btn"
              style={styles.primaryBtn}
              onPress={() => router.push({ pathname: '/login', params: { returnTo: `/guardian/${token}` } })}
              accessibilityRole="button"
              accessibilityLabel="Sign in to DHARA"
            >
              <Ionicons name="person-circle-outline" size={18} color="#fff" />
              <Text style={styles.primaryBtnTxt}>Sign in to DHARA</Text>
            </Pressable>
          </View>
        );

      case 'error':
        return (
          <View style={styles.centeredBlock} testID={`guardian-error-${state.code}`}>
            <View style={styles.iconWrap}>
              <Ionicons
                name={state.code === 410 ? 'time-outline' : state.code === 403 ? 'shield-outline' : 'alert-circle-outline'}
                size={40}
                color={state.code === 403 ? c.emergencyRed : c.darkGold}
              />
            </View>
            <Text style={styles.cardTitle}>
              {state.code === 410 ? 'Link expired' : state.code === 403 ? 'Not authorized' : 'Journey not found'}
            </Text>
            <Text style={styles.cardBody}>{state.message}</Text>
            {state.code === 0 && (
              <Pressable style={styles.outlineBtn} onPress={() => fetchJourney()} accessibilityRole="button">
                <Ionicons name="refresh-outline" size={16} color={c.navy} />
                <Text style={styles.outlineBtnTxt}>Try again</Text>
              </Pressable>
            )}
          </View>
        );

      case 'data': {
        const { data } = state;

        if (data.kind === 'closed') {
          // 23 Dec 2026: "safe" only means they ended it; arrival is its own flag.
          const isSafe = data.arrived === true;
          const endedByThem = !isSafe && data.status === 'safe';
          return (
            <View
              testID="guardian-closed-card"
              style={[styles.journeyCard, isSafe ? styles.cardSafe : styles.cardRevoked]}
            >
              <View style={styles.cardHeaderRow}>
                <Ionicons
                  name={isSafe ? 'checkmark-circle' : 'information-circle-outline'}
                  size={28}
                  color={isSafe ? c.verifiedGreen : c.muted}
                />
                <Text style={[styles.cardStatusLabel, isSafe && styles.safeTxt]}>
                  {isSafe ? 'Arrived safely' : endedByThem ? 'Journey ended' : 'Sharing has ended'}
                </Text>
              </View>

              <Text style={styles.fieldLabel}>Traveller</Text>
              <Text style={styles.fieldValue}>{data.traveller_display || '—'}</Text>

              {data.closed_at && (
                <>
                  <Text style={styles.fieldLabel}>{isSafe ? 'Arrived at' : endedByThem ? 'Ended at' : 'Sharing ended at'}</Text>
                  <Text style={styles.fieldValue}>{_fmt(data.closed_at)}</Text>
                </>
              )}

              <Text style={styles.disclosureNote}>
                {isSafe
                  ? 'The traveller confirmed they arrived safely. No further updates will be shared.'
                  : endedByThem
                  ? 'The traveller ended this journey from their phone. DHARA has not confirmed that they reached the destination.'
                  : 'Location sharing for this journey has been withdrawn.'}
              </Text>
            </View>
          );
        }

        // Active journey — access level determined by backend Gate B
        return (
          <View testID="guardian-active-card" style={styles.journeyCard}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="navigate-circle-outline" size={28} color={c.navy} />
              <Text style={styles.cardStatusLabel}>Journey in progress</Text>
              {(() => {
                // 17 Dec 2026: an old position must never look live.
                const quietAge = _ageMinutes(data.last_location ?? undefined);
                const quiet = quietAge !== null && quietAge >= LOCATION_QUIET_MIN;
                return (
                  <View style={[styles.liveBadge, quiet && styles.liveBadgeQuiet]} testID={quiet ? 'guardian-badge-quiet' : 'guardian-badge-live'}>
                    <View style={[styles.liveDot, quiet && styles.liveDotQuiet]} />
                    <Text style={[styles.liveTxt, quiet && styles.liveTxtQuiet]}>{quiet ? 'NO NEW UPDATE' : 'LIVE'}</Text>
                  </View>
                );
              })()}
            </View>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Traveller</Text>
              <Text style={styles.fieldValue}>{data.traveller_display || '—'}</Text>
            </View>

            {data.destination != null && (
              <>
                <View style={styles.divider} />
                <View style={styles.fieldRow}>
                  <Text style={styles.fieldLabel}>Destination</Text>
                  <Text style={styles.fieldValue}>{data.destination || '—'}</Text>
                </View>
              </>
            )}

            {/* ── Live location block ──────────────────────────────────── */}
            {data.last_location != null ? (
              <>
                <View style={styles.divider} />
                <View style={styles.locationBlock}>
                  <View style={styles.locationHeader}>
                    <Ionicons name="location" size={18} color={c.emergencyRed} />
                    <Text style={styles.locationTitle}>Live location</Text>
                    {(() => {
                      const age = _ageMinutes(data.last_location);
                      return age !== null && (
                        <Text style={[styles.locationAge, age >= LOCATION_QUIET_MIN && styles.locationAgeStale]}>
                          {age === 0 ? 'just now' : `${age} min ago`}
                        </Text>
                      );
                    })()}
                  </View>

                  {destPt && (
                    <View style={styles.liveMapWrap} testID="guardian-live-map">
                      <ActiveJourneyMap
                        currentLat={smooth.lat}
                        currentLng={smooth.lng}
                        destLat={destPt.lat}
                        destLng={destPt.lng}
                        radiusMeters={destPt.radius_m ?? 200}
                        routePolyline={routeInfo?.points ?? null}
                        mapHeight={280}
                        testID="guardian-active-map"
                      />
                    </View>
                  )}

                  {(() => {
                    // Her phone stopped sending (offline, battery, app closed):
                    // say so plainly instead of an arrival time that would
                    // keep counting down from an old position.
                    const age = _ageMinutes(data.last_location);
                    if (age !== null && age >= LOCATION_QUIET_MIN) {
                      return (
                        <Text style={styles.quietTxt} testID="guardian-location-quiet">
                          No new location for {age} min. {data.traveller_display || 'Their'}{data.traveller_display ? "'s" : ''} phone may be offline, out of battery or have location paused. This is the last place we know.
                        </Text>
                      );
                    }
                    return _etaText(etaSeconds) ? (
                      <Text style={styles.etaTxt} testID="guardian-eta">
                        Arriving in about {_etaText(etaSeconds)}
                      </Text>
                    ) : null;
                  })()}

                  {data.last_location.area && (
                    <Text style={styles.locationArea}>{data.last_location.area}</Text>
                  )}

                  <Text style={styles.locationCoords}>
                    {data.last_location.lat.toFixed(5)}, {data.last_location.lng.toFixed(5)}
                    {data.last_location.accuracy != null
                      ? `  ±${Math.round(data.last_location.accuracy)} m`
                      : ''}
                  </Text>

                  <Pressable
                    style={styles.mapsBtn}
                    onPress={() => openExternal(_mapsUrl(data.last_location!.lat, data.last_location!.lng))}
                    accessibilityRole="link"
                    accessibilityLabel="Open in Google Maps"
                  >
                    <Ionicons name="map-outline" size={16} color="#fff" />
                    <Text style={styles.mapsBtnTxt}>Open in Google Maps</Text>
                  </Pressable>
                </View>
              </>
            ) : data.area != null ? (
              <>
                <View style={styles.divider} />
                <View style={styles.fieldRow}>
                  <Text style={styles.fieldLabel}>Last known area</Text>
                  <Text style={styles.fieldValue}>{data.area}</Text>
                </View>
              </>
            ) : null}
            {/* ── End live location block ──────────────────────────────── */}

            <View style={styles.divider} />

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Journey started</Text>
              <Text style={styles.fieldValue}>{_fmt(data.started_at)}</Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Expected check-in by</Text>
              <Text style={styles.fieldValue}>{_fmt(data.expected_checkin_at)}</Text>
            </View>

            <Pressable
              style={styles.outlineBtn}
              onPress={() => fetchJourney()}
              accessibilityRole="button"
              accessibilityLabel="Refresh journey status"
            >
              <Ionicons name="refresh-outline" size={16} color={c.navy} />
              <Text style={styles.outlineBtnTxt}>Refresh now</Text>
            </Pressable>

            {lastRefreshed && (
              <Text style={styles.refreshedTxt}>
                Updated {lastRefreshed.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
                {reconnecting ? ' · reconnecting… showing the last known position' : ' · live, updates every 5 s'}
              </Text>
            )}

            <Text style={styles.disclosureNote}>
              You can see this journey because {data.traveller_display} added you to their trusted circle.
            </Text>
          </View>
        );
      }
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Guardian view"
        subtitle="Journey details shared with you"
      />
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
      testID="guardian-screen"
    >
      {renderBody()}
    </ScrollView>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  liveMapWrap: { marginTop: 10, marginBottom: 6, borderRadius: 14, overflow: 'hidden' },
  etaTxt: { fontSize: 15, fontWeight: '700', color: c.navy, marginTop: 4, marginBottom: 2 },
  root:           { flex: 1, backgroundColor: c.background },
  content:        { padding: 16, gap: 16 },

  centeredBlock: {
    backgroundColor: c.surface, borderRadius: 18, borderWidth: 1,
    borderColor: c.lines, padding: 28, alignItems: 'center', gap: 12,
  },
  iconWrap:   { marginBottom: 4 },
  loadingTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 8 },
  cardTitle:  { fontFamily: theme.fonts.displayBold, fontSize: 17, color: c.ink, textAlign: 'center' },
  cardBody:   { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, textAlign: 'center', lineHeight: 18 },

  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: c.navy, borderRadius: 14,
    paddingVertical: 14, paddingHorizontal: 18, marginTop: 4,
  },
  primaryBtnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },

  outlineBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1.5, borderColor: c.navy, borderRadius: 12,
    paddingVertical: 10, paddingHorizontal: 16, alignSelf: 'center', marginTop: 8,
  },
  outlineBtnTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.navy },

  journeyCard: {
    backgroundColor: c.surface, borderRadius: 18, borderWidth: 1,
    borderColor: c.lines, padding: 16, gap: 4,
  },
  cardSafe:    { borderColor: c.verifiedGreen, backgroundColor: '#F0FAF4' },
  cardRevoked: { borderColor: c.lines },

  cardHeaderRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12,
  },
  cardStatusLabel: {
    fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.navy,
  },
  safeTxt: { color: c.verifiedGreen },

  fieldRow:   { gap: 2, marginVertical: 2 },
  fieldLabel: v22SectionLabel({
    fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.muted,
    textTransform: 'uppercase', letterSpacing: 0.5,
  }),
  fieldValue: { fontFamily: theme.fonts.bodyMedium, fontSize: 14, color: c.ink },

  divider: { height: 1, backgroundColor: c.lines, marginVertical: 8 },

  disclosureNote: {
    fontFamily: theme.fonts.body, fontSize: 12, color: c.muted,
    lineHeight: 17, marginTop: 12, textAlign: 'center',
  },

  // ── Live badge ──────────────────────────────────────────────────────────────
  liveBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#FFF0F0', borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 3, marginLeft: 'auto',
  },
  liveDot: {
    width: 7, height: 7, borderRadius: 4,
    backgroundColor: c.emergencyRed,
  },
  liveTxt: {
    fontFamily: theme.fonts.bodyBold, fontSize: 11,
    color: c.emergencyRed, letterSpacing: 0.8,
  },

  // ── Live location block ─────────────────────────────────────────────────────
  locationBlock: {
    backgroundColor: '#FFF8F8', borderRadius: 12, borderWidth: 1,
    borderColor: '#FFCCCC', padding: 14, gap: 6,
  },
  locationHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
  },
  locationTitle: {
    fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink,
  },
  locationAge: {
    marginLeft: 'auto', fontFamily: theme.fonts.body, fontSize: 12,
    color: c.verifiedGreen,
  },
  locationAgeStale: { color: '#8A5A00', fontFamily: theme.fonts.bodyBold },
  liveBadgeQuiet: { backgroundColor: '#FFF4DC' },
  liveDotQuiet: { backgroundColor: '#C08A1E' },
  liveTxtQuiet: { color: '#8A5A00' },
  quietTxt: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: '#8A5A00', backgroundColor: '#FFF4DC', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 8 },
  locationArea: {
    fontFamily: theme.fonts.bodyMedium, fontSize: 13, color: c.ink,
  },
  locationCoords: {
    fontFamily: theme.fonts.body, fontSize: 12, color: c.muted,
    letterSpacing: 0.3,
  },
  mapsBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#E53935', borderRadius: 10,
    paddingVertical: 9, paddingHorizontal: 16, alignSelf: 'flex-start', marginTop: 4,
  },
  mapsBtnTxt: {
    fontFamily: theme.fonts.bodyBold, fontSize: 12, color: '#fff',
  },

  refreshedTxt: {
    fontFamily: theme.fonts.body, fontSize: 12, color: c.muted,
    textAlign: 'center', marginTop: 4,
  },
});
