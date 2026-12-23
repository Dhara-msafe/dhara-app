/**
 * Family Journey — create / change the plan (Phase 1: Preview).
 * Route: /family-journey/new
 *
 * Plain text timings on purpose: Phase 1 runs no timers on any server and
 * collects no location, so nothing here needs a precise timestamp.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { JourneyHeader, JourneyHelpRow, PhaseBadge, FamilyJourneyOff, fjStyles } from '@/src/familyJourney/ui';
import { TimeField, parseWheelTime, addToWheelTime, wheelTimeFromNow, type WheelTime } from '@/src/familyJourney/TimeWheelPicker';

const minsOf = (t: WheelTime) => ((t.hour % 12) + (t.pm ? 12 : 0)) * 60 + t.minute;

/** "about 30 min later" / "about 1 hr 15 min later" between leave and arrive. */
function tripLengthLabel(depart: string, arrive: string): string | null {
  const d = parseWheelTime(depart); const a = parseWheelTime(arrive);
  if (!d || !a) return null;
  const diff = (((minsOf(a) - minsOf(d)) % 1440) + 1440) % 1440;
  if (diff === 0) return null;
  const h = Math.floor(diff / 60); const m = diff % 60;
  return `about ${h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`} later`;
}
import { CHECKIN_OPTIONS, emptyJourney, loadJourney, saveJourney, useFamilyJourneyEnabled, type Journey } from '@/src/familyJourney/store';
// NF-UI-REV-10 (Group I, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring + missing a11y labels. No
// journey-save logic changes.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;

export default function NewJourney() {
  const router = useRouter();
  const [j, setJ] = useState<Journey>(emptyJourney());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const { enabled, loaded: switchLoaded } = useFamilyJourneyEnabled();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(existing => {
        if (!alive) return;
        if (existing) setJ(existing);
        setReady(true);
      });
      return () => { alive = false; };
    }, []),
  );

  const set = (patch: Partial<Journey>) => setJ(prev => ({ ...prev, ...patch }));

  /** Keep what she has typed so far, then open the place search. */
  const openPlace = async () => {
    if (error) setError('');
    await saveJourney(j);
    router.push('/family-journey/place');
  };

  const onContinue = async () => {
    if (!j.destination.trim()) {
      setError('Choose where you are going first.');
      return;
    }
    setError('');
    await saveJourney(j);
    router.push('/family-journey/contacts');
  };

  if (switchLoaded && !enabled) return <FamilyJourneyOff />;

  return (
    <View style={fjStyles.root} testID="fj-new-screen">
      <JourneyHeader title={j.status === 'active' ? 'Change the plan' : 'Plan a journey'} subtitle="Your family hears only what you choose" />
      <KeyboardAwareScrollView
        // Android: the app's root already stops above the keyboard (keyboardPad.ts).
        enabled={Platform.OS !== 'android'}
        contentContainerStyle={fjStyles.body}
        bottomOffset={24}
        showsVerticalScrollIndicator={false}
      >
        {/* 15 Dec 2026 (Callistus): the place is chosen with Head Out's own
            search — address search, map pin, current location, Saved places
            and Recent — on /family-journey/place. */}
        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>Where are you going?</Text>
          <Pressable
            testID="fj-destination"
            style={(s) => [styles.placeRow, focusRingStyle(s)]}
            onPress={openPlace}
            accessibilityRole="button"
            accessibilityLabel={j.destination.trim() ? `Destination: ${j.destination.trim()}. Change place` : 'Choose a place'}
          >
            <View style={styles.placeIcon}>
              <Ionicons name={j.destination.trim() ? 'location' : 'search'} size={18} color={c.navy} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={j.destination.trim() ? styles.placeLabel : styles.placeHint} numberOfLines={2}>
                {j.destination.trim() || 'Search a place or pick it on the map'}
              </Text>
              {j.destination.trim() ? (
                <Text style={styles.placeMeta}>
                  {j.destLat != null && j.destLng != null ? 'Pinned on the map' : 'Typed place, no map pin'}
                </Text>
              ) : null}
            </View>
            <Text style={styles.placeAction}>{j.destination.trim() ? 'Change' : 'Choose'}</Text>
          </Pressable>
          <Text style={fjStyles.cardSub}>Same search as Head Out: type an address, drop a pin on the map, use where you are now, or pick a saved place.</Text>
        </View>

        {/* 16 Dec 2026 (Callistus picked option B): the trip as a timeline —
            Leave → Arrive → Back — with glass time pills that open the
            clear-glass wheels. */}
        <View style={fjStyles.card} testID="fj-timeline">
          <Text style={fjStyles.cardTitle}>Your trip</Text>
          <View style={styles.tl}>
            <View pointerEvents="none" style={styles.tlLine} />
            <View style={styles.tlRow}>
              <View style={[styles.tlDot, styles.tlDotNavy]} />
              <View style={styles.tlText}>
                <Text style={styles.tlTitle}>Leave</Text>
                <Text style={styles.tlSub}>From where you are</Text>
              </View>
              <TimeField
                variant="pill"
                testID="fj-depart"
                label="Leaving around"
                value={j.departAt}
                placeholder="+ Add time"
                onChange={t => set({ departAt: t })}
                defaultTime={() => wheelTimeFromNow(0)}
              />
            </View>
            <View style={styles.tlRow}>
              <View style={[styles.tlDot, styles.tlDotGold]} />
              <View style={styles.tlText}>
                <Text style={styles.tlTitle} numberOfLines={2}>{j.destination.trim() ? `Arrive at ${j.destination.trim()}` : 'Arrive'}</Text>
                <Text style={styles.tlSub}>{tripLengthLabel(j.departAt, j.arriveAt) ?? 'When you expect to get there'}</Text>
              </View>
              <TimeField
                variant="pill"
                testID="fj-arrive"
                label="Expect to arrive around"
                value={j.arriveAt}
                placeholder="+ Add time"
                onChange={t => set({ arriveAt: t })}
                defaultTime={() => { const d = parseWheelTime(j.departAt); return d ? addToWheelTime(d, 30) : wheelTimeFromNow(30); }}
              />
            </View>
            <View style={styles.tlRow}>
              <View style={[styles.tlDot, j.returnAt.trim() ? styles.tlDotNavy : styles.tlDotFaint]} />
              <View style={styles.tlText}>
                <Text style={styles.tlTitle}>Back</Text>
                <Text style={styles.tlSub}>Optional</Text>
              </View>
              <TimeField
                variant="pill"
                testID="fj-return"
                label="Expect to be back around"
                value={j.returnAt}
                placeholder="+ Add time"
                onChange={t => set({ returnAt: t })}
                defaultTime={() => { const a = parseWheelTime(j.arriveAt); return a ? addToWheelTime(a, 120) : wheelTimeFromNow(150); }}
                optional
              />
            </View>
          </View>
        </View>

        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>Check-in reminder</Text>
          <Text style={fjStyles.cardSub}>
            How often you tap Check in during the trip. If you miss one, the people you chose for missed
            check-ins are told. You get a reminder 5 minutes before. With No reminders, DHARA only checks that
            you arrive by your arrival time.
          </Text>
          <View style={styles.chips}>
            {CHECKIN_OPTIONS.map(opt => {
              const on = j.checkinMins === opt.mins;
              return (
                <Pressable
                  key={opt.label}
                  testID={`fj-checkin-${opt.mins ?? 'none'}`}
                  onPress={() => set({ checkinMins: opt.mins })}
                  style={(s) => [styles.chip, on && styles.chipOn, focusRingStyle(s)]}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.chipTxt, on && styles.chipTxtOn]}>{opt.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <PhaseBadge testID="fj-new-preview-badge" />
        </View>

        {error ? <Text style={styles.error} testID="fj-new-error">{error}</Text> : null}

        <Pressable style={(s) => [fjStyles.primary, focusRingStyle(s)]} onPress={onContinue} disabled={!ready} testID="fj-new-continue" accessibilityRole="button" accessibilityLabel="Choose contacts" accessibilityState={{ disabled: !ready }}>
          <Text style={fjStyles.primaryTxt}>Choose contacts</Text>
        </Pressable>

        <JourneyHelpRow />
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tl: { position: 'relative', paddingLeft: 28, marginTop: 4 },
  tlLine: { position: 'absolute', left: 9, top: 22, bottom: 22, width: 2, backgroundColor: c.borderStrong, borderRadius: 1 },
  tlRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, minHeight: 60 },
  tlDot: { position: 'absolute', left: -26, width: 16, height: 16, borderRadius: 8, borderWidth: 3, backgroundColor: c.surface },
  tlDotNavy: { borderColor: c.navy },
  tlDotGold: { borderColor: c.gold },
  tlDotFaint: { borderColor: c.borderStrong },
  tlText: { flex: 1 },
  tlTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  tlSub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 2 },
  placeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, marginTop: 6,
    paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14,
    borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  placeIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3EBDD' },
  placeLabel: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  placeHint: { fontFamily: theme.fonts.body, fontSize: 14, color: c.muted },
  placeMeta: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 2 },
  placeAction: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    minHeight: UI_REVISION_V1 ? 48 : 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: theme.radius.pill,
    borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  chipOn: { backgroundColor: c.navy, borderColor: c.navy },
  chipTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy },
  chipTxtOn: { color: '#fff' },
  error: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.warning },
});
