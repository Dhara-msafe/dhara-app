/**
 * Head Out journey screen: makes sure live sharing keeps going when the app
 * is closed or the phone is locked (17 Dec 2026, Callistus). Android only.
 *
 * - "Allow all the time" missing -> a clear card saying what it is for, with
 *   a button to the phone's own setting.
 * - Allowed but the background service is not running (allowed later, app
 *   was killed, phone restarted) -> starts it by itself, no question.
 * - Phone may pause DHARA to save battery -> one card with a button to the
 *   app's settings ("Unrestricted"); "Not now" hides it for this journey.
 * Re-checks every time she comes back to the app (e.g. from Settings).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Battery from 'expo-battery';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { focusRingStyle } from '@/src/a11yFocus';
import { HEADOUT_BG_TRACKING, isBgTrackingRunning, startJourneyBgTracking } from '@/src/women/headOutBgTracking';
import { FadeIn } from '@/src/ui/FadeIn';
import { keepSharingState, KEEP_SHARING_COPY as T, type KeepSharingInput } from '@/src/women/keepSharing';

const c = theme.colors;

export function KeepSharingCard({ journeyActive, journeyToken, expectedCheckinAt, testID = 'headout-keep-sharing' }: {
  journeyActive: boolean;
  journeyToken: string | null;
  expectedCheckinAt: string | null;
  testID?: string;
}) {
  const supported = HEADOUT_BG_TRACKING && Platform.OS === 'android';
  const [input, setInput] = useState<KeepSharingInput | null>(null);
  const [batteryDismissed, setBatteryDismissed] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);

  const refresh = useCallback(async () => {
    if (!supported) return;
    let background: KeepSharingInput['background'] = 'unknown';
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      const bg = await Location.getBackgroundPermissionsAsync();
      background = fg.granted && bg.granted ? 'granted' : bg.canAskAgain === false ? 'blocked' : 'denied';
    } catch { /* unknown */ }
    let batteryOptimized: boolean | null = null;
    try { batteryOptimized = await Battery.isBatteryOptimizationEnabledAsync(); } catch { /* unknown */ }
    const running = await isBgTrackingRunning();
    setInput({ journeyActive, background, batteryOptimized, running, batteryDismissed });
  }, [supported, journeyActive, batteryDismissed]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const state = input ? keepSharingState({ ...input, journeyActive, batteryDismissed, startFailed }) : 'hidden';

  // Allowed but not running: start it by itself (no question).
  useEffect(() => {
    if (state !== 'start' || !journeyToken || starting.current || startFailed) return;
    starting.current = true;
    (async () => {
      const result = await startJourneyBgTracking({ journeyToken, expectedCheckinAt, disclosureAgreed: true });
      setStartFailed(result !== 'started');
      starting.current = false;
      await refresh();
    })();
  }, [state, journeyToken, expectedCheckinAt, refresh]);

  const askAlways = useCallback(async () => {
    setBusy(true);
    try {
      let fg = await Location.getForegroundPermissionsAsync();
      if (!fg.granted && fg.canAskAgain !== false) fg = await Location.requestForegroundPermissionsAsync();
      if (!fg.granted) { await Linking.openSettings(); return; }
      // Android 11+: opens DHARA's location page where she taps "Allow all the time".
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (!bg.granted && bg.canAskAgain === false) await Linking.openSettings();
    } catch {
      try { await Linking.openSettings(); } catch { /* nothing more we can do */ }
    } finally {
      setBusy(false);
      void refresh();
    }
  }, [refresh]);

  const openBattery = useCallback(async () => {
    try { await Linking.openSettings(); } catch { /* ignore */ }
  }, []);

  if (!supported || state === 'hidden') return null;

  if (state === 'on' || (state === 'start' && !startFailed)) {
    return (
      <FadeIn animKey="on"><View style={styles.okLine} testID={`${testID}-on`}>
        <Ionicons name="lock-closed" size={14} color={c.verifiedGreen} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.okText}>{T.on}</Text>
      </View></FadeIn>
    );
  }

  if (state === 'start' && startFailed) {
    return (
      <FadeIn animKey="failed"><View style={[styles.card, styles.cardWarn]} testID={`${testID}-failed`}>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.title}>Background sharing did not start</Text>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.body}>{T.onlyOpen}</Text>
        <Pressable
          testID={`${testID}-retry`}
          onPress={() => { setStartFailed(false); starting.current = false; void refresh(); }}
          style={(s) => [styles.btn, focusRingStyle(s)]}
          accessibilityRole="button"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.btnText}>Try again</Text>
        </Pressable>
      </View></FadeIn>
    );
  }

  if (state === 'ask_always') {
    const blocked = input?.background === 'blocked';
    return (
      <FadeIn animKey="always"><View style={[styles.card, styles.cardBad]} testID={`${testID}-always`}>
        <View style={styles.head}>
          <Ionicons name="location" size={18} color={c.emergencyRed} />
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.title}>{T.alwaysTitle}</Text>
        </View>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.body}>{T.alwaysBody}</Text>
        <View style={styles.hint}>
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.hintText}>{blocked ? T.alwaysBlockedHint : T.alwaysHint}</Text>
        </View>
        <Pressable
          testID={`${testID}-always-btn`}
          disabled={busy}
          onPress={() => { void askAlways(); }}
          style={(s) => [styles.btn, busy && { opacity: 0.6 }, focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel={T.alwaysButton}
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.btnText}>{blocked ? 'Open settings' : T.alwaysButton}</Text>
        </Pressable>
      </View></FadeIn>
    );
  }

  // ask_battery
  return (
    <FadeIn animKey="battery"><View style={[styles.card, styles.cardWarn]} testID={`${testID}-battery`}>
      <View style={styles.head}>
        <Ionicons name="battery-half" size={18} color="#8A6A1E" />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.title}>{T.batteryTitle}</Text>
      </View>
      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.body}>{T.batteryBody}</Text>
      <View style={styles.hint}>
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.hintText}>{T.batteryHint}</Text>
      </View>
      <Pressable
        testID={`${testID}-battery-btn`}
        onPress={() => { void openBattery(); }}
        style={(s) => [styles.btn, focusRingStyle(s)]}
        accessibilityRole="button"
        accessibilityLabel={T.batteryButton}
      >
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.btnText}>{T.batteryButton}</Text>
      </Pressable>
      <Pressable
        testID={`${testID}-battery-not-now`}
        onPress={() => setBatteryDismissed(true)}
        style={(s) => [styles.notNow, focusRingStyle(s)]}
        accessibilityRole="button"
      >
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.notNowText}>Not now</Text>
      </Pressable>
    </View></FadeIn>
  );
}

const styles = StyleSheet.create({
  okLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 },
  okText: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12.5, lineHeight: 17, color: c.verifiedGreen },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 8, marginTop: 10 },
  cardBad: { backgroundColor: '#FDF0EE', borderColor: '#F2C9C4' },
  cardWarn: { backgroundColor: '#FFF7E6', borderColor: '#F0DDB0' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  body: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: '#4a5361' },
  hint: { backgroundColor: '#FFF1D6', borderRadius: 10, padding: 9 },
  hintText: { fontFamily: theme.fonts.body, fontSize: 12.5, color: '#6B4F10' },
  btn: { backgroundColor: c.navy, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  notNow: { alignItems: 'center', paddingVertical: 6 },
  notNowText: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
});
