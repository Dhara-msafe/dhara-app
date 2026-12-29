/**
 * "Head Out is on" card on Home (owner, 21 Dec 2026, design E): a small live
 * map beside the place she is going to, when the check-in is due, and two
 * buttons: "I'm safe" and "Open map".
 *
 * Rules:
 *  • Shown ONLY while a Head Out trip is on. No trip, no card.
 *  • The map is drawn only while location is working for that trip (she
 *    allowed it, the place has a map position, the phone has a live reading
 *    and the map itself loaded). Otherwise the card shows without the map.
 *  • Home only READS the saved trip. Ending it stays with the Head Out
 *    screen: "I'm safe" opens that screen, which closes the trip with the
 *    server exactly as its own "I'm safe" button does.
 *  • Her position is display only (useLivePosition): nothing is uploaded
 *    from here, and Home never shows a location prompt.
 *  • Nothing runs while Home is not the screen in front.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { GLASS_LITE } from '@/src/ui/glassGate';
import { useLivePosition } from '@/src/women/useLivePosition';
import { clockText } from '@/src/women/headOutLiveText';
import { HeadOutMiniMap } from './HeadOutMiniMap';
import { HEAD_OUT_SESSION_KEY, homeTrip, minutesLabel, parseSavedTrip, showTripMap, type SavedTrip } from './headOutHomeState';

const c = theme.colors;
const MAP_W = 112;
const MAP_H = 132;
/** How often the card re-reads the trip and the clock while Home is open. */
const REFRESH_MS = 15_000;

export function HeadOutHomeCard({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [saved, setSaved] = useState<SavedTrip | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [focused, setFocused] = useState(false);
  // null = not known yet, false = the map could not load.
  const [mapWorks, setMapWorks] = useState<boolean | null>(null);
  const live = useLivePosition();

  useFocusEffect(useCallback(() => {
    if (!enabled) return undefined;
    let alive = true;
    const read = () => {
      AsyncStorage.getItem(HEAD_OUT_SESSION_KEY)
        .then((raw) => { if (alive) { setSaved(parseSavedTrip(raw)); setNow(Date.now()); } })
        .catch(() => { if (alive) setSaved(null); });
    };
    read();
    setFocused(true);
    const timer = setInterval(read, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); setFocused(false); };
  }, [enabled]));

  const trip = homeTrip(saved, now, enabled);
  const wantPosition = focused && !!trip && trip.canShowPosition && !!trip.dest && !GLASS_LITE;

  // Watch her position only while the card needs it, and only if she already
  // allowed location: resumeIfAlreadyGranted never shows a prompt.
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    if (!wantPosition) return undefined;
    void liveRef.current.resumeIfAlreadyGranted();
    return () => { liveRef.current.stop(); };
  }, [wantPosition]);

  // A new trip gets a fresh try at the map.
  const tripStart = saved?.startTime ?? null;
  useEffect(() => { setMapWorks(null); }, [tripStart]);

  if (!trip) return null;

  const point = wantPosition ? live.point : null;
  const map = showTripMap(trip, point) && mapWorks !== false;
  const open = () => router.push('/women/head-out' as any);
  // 29 Dec 2026: "I'm safe" when she missed a check-in or asked for help (the
  // trip goes on); otherwise "I've arrived", which ends it.
  const sayWhat = trip.missed || trip.helpOpen ? 'safe' : 'arrived';
  const answer = () => router.push({ pathname: '/women/head-out', params: { [sayWhat]: String(Date.now()) } } as any);

  const title = trip.closing ? 'Ending your journey…' : trip.missed ? 'Check-in missed' : 'Head Out is on';
  const where = trip.destination ? `To ${trip.destination}` : 'Your trip is being watched';
  const due = trip.closing
    ? 'Telling your trusted circle'
    : trip.missed
      ? `Was due at ${clockText(trip.dueAtMs)}. Tell your circle you are safe.`
      : `Check-in due in ${minutesLabel(trip.minutesLeft)} · by ${clockText(trip.dueAtMs)}`;

  return (
    <View style={[s.card, trip.missed && s.cardMissed]} testID="home-headout-card">
      {map && trip.dest && point && (
        <Pressable onPress={open} style={s.mapBox} testID="home-headout-map-box" accessibilityRole="button" accessibilityLabel="Open the Head Out map">
          <HeadOutMiniMap
            currentLat={point.latitude} currentLng={point.longitude}
            destLat={trip.dest.lat} destLng={trip.dest.lng}
            width={MAP_W} height={MAP_H}
            onWorking={setMapWorks}
          />
        </Pressable>
      )}
      <View style={s.body}>
        <View style={s.titleRow}>
          <View style={[s.liveDot, trip.missed && s.liveDotMissed]} />
          <Text style={s.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
        </View>
        <Text style={s.where} numberOfLines={1} testID="home-headout-where">{where}</Text>
        <Text style={[s.due, trip.missed && s.dueMissed]} numberOfLines={2} testID="home-headout-due">{due}</Text>
        <View style={s.btnRow}>
          {!trip.closing && (
            <Pressable onPress={answer} style={(st) => [s.safeBtn, focusRingStyle(st)]} testID={`home-headout-${sayWhat}`} accessibilityRole="button" accessibilityLabel={sayWhat === 'safe' ? "I'm safe" : "I've arrived"}>
              <Ionicons name={sayWhat === 'safe' ? 'shield-checkmark-outline' : 'flag-outline'} size={15} color="#FFFFFF" />
              <Text style={s.safeTxt} numberOfLines={1}>{sayWhat === 'safe' ? "I'm safe" : "I've arrived"}</Text>
            </Pressable>
          )}
          <Pressable onPress={open} style={(st) => [s.openBtn, focusRingStyle(st)]} testID="home-headout-open" accessibilityRole="button" accessibilityLabel="Open Head Out">
            <Text style={s.openTxt} numberOfLines={1}>{map ? 'Open map' : 'Open'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'stretch', marginTop: 10, borderRadius: 22, overflow: 'hidden',
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(11,29,58,0.07)',
    ...Platform.select({
      web: { boxShadow: '0 8px 24px rgba(11,29,58,0.12)' } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
    }),
  },
  cardMissed: { borderColor: 'rgba(196,48,43,0.45)' },
  mapBox: { width: MAP_W, backgroundColor: '#E9EFE8', overflow: 'hidden' },
  body: { flex: 1, minWidth: 0, paddingVertical: 12, paddingHorizontal: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.verifiedGreen },
  liveDotMissed: { backgroundColor: c.error },
  title: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 15.5, color: c.ink },
  where: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 3 },
  due: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12.5, lineHeight: 17, color: c.goldText, marginTop: 4 },
  dueMissed: { color: c.error },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  safeBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: c.navy },
  safeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13.5, color: '#FFFFFF' },
  openBtn: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(11,29,58,0.07)', alignItems: 'center', justifyContent: 'center' },
  openTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13.5, color: c.navy },
});
