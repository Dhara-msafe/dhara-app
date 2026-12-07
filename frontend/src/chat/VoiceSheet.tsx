/**
 * Voice pop-up for Ask DHARA (redesign v3, stage 8).
 *
 * Replaces the red recording bar. Tap the mic once and a clean, near-empty
 * screen covers the chat with one soft colour orb (owner, 6 Dec): gold with
 * warm and blue light flowing slowly inside it, no gloss and no hard rings.
 * It drifts, breathes, and swells and glows with the voice. Under it:
 * "Listening", the language and a timer; at the bottom Cancel / Done.
 * The orb is four soft-edged pictures (assets/images/voice) that only turn
 * and scale, so it looks the same on web, Android and iOS. After Done it shows "Understanding what you
 * said…" until the speech has been turned into text, then closes.
 *
 * Ways out while listening (both discard the recording):
 *   - the Cancel button (owner, 6 Dec: no arrow buttons on this screen),
 *   - the phone's own Back button or gesture.
 * Tapping the dimmed area does nothing on purpose: a stray touch must not
 * throw away what someone has just said.
 *
 * Motion: everything moves by transform (scale, translate, rotate) and
 * opacity only, on the native driver, so it keeps moving while the app is
 * busy. With "reduce motion" on, the orb holds still.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

/* eslint-disable @typescript-eslint/no-require-imports */
const ORB_BASE = require('../../assets/images/voice/orb_base.png');
const ORB_FLOW_A = require('../../assets/images/voice/orb_flowA.png');
const ORB_FLOW_B = require('../../assets/images/voice/orb_flowB.png');
const ORB_HALO = require('../../assets/images/voice/orb_halo.png');
/* eslint-enable @typescript-eslint/no-require-imports */
import { theme } from '@/src/theme';
import { glassSurface } from '@/src/ui/glass';
import { useGlassLevel, LITE_SURFACE } from '@/src/ui/glassGate';

const c = theme.colors;
const f = theme.fonts;
const NATIVE = Platform.OS !== 'web';

/** dBFS from the recorder (about -60 quiet … 0 loud) → 0…1. */
export function levelFromDb(db: number | null | undefined): number {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 0;
  const v = (db + 55) / 45; // -55 dB → 0, -10 dB → 1
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Ease the shared level value toward a new reading, so the rings glide. */
export function driveVoiceLevel(level: Animated.Value, db: number | null | undefined): void {
  Animated.timing(level, {
    toValue: levelFromDb(db), duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE,
  }).start();
}

export type VoiceSheetPhase = 'listening' | 'understanding';

export function VoiceSheet({
  visible, phase, elapsedSeconds, level, languageName, liveText, onDone, onCancel,
}: {
  visible: boolean;
  phase: VoiceSheetPhase;
  elapsedSeconds: number;
  /** 0…1, driven by driveVoiceLevel. */
  level: Animated.Value;
  languageName: string;
  /** Words heard so far, shown live while listening (web live dictation). */
  liveText?: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [reduceMotion, setReduceMotion] = useState(false);
  const idle = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const float = useRef(new Animated.Value(0)).current;
  const swirl = useRef(new Animated.Value(0)).current;
  const listening = phase === 'listening';
  const lite = useGlassLevel() === 'lite';

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduceMotion(!!v); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // A slow, calm pulse underneath the voice level, so the mic never looks dead
  // in a quiet moment (and on web, where there is no loudness reading).
  useEffect(() => {
    if (!visible || !listening || reduceMotion) { idle.stopAnimation(); idle.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(idle, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(idle, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [visible, listening, reduceMotion, idle]);

  // The orb drifts up and down, and the colours inside it turn slowly.
  useEffect(() => {
    if (!visible || reduceMotion) { float.stopAnimation(); float.setValue(0); swirl.stopAnimation(); swirl.setValue(0); return undefined; }
    const drift = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
      Animated.timing(float, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
    ]));
    const turn = Animated.loop(Animated.timing(swirl, { toValue: 1, duration: listening ? 11000 : 3200, easing: Easing.linear, useNativeDriver: NATIVE }));
    drift.start(); turn.start();
    return () => { drift.stop(); turn.stop(); };
  }, [visible, listening, reduceMotion, float, swirl]);

  useEffect(() => {
    if (!visible) { rise.setValue(0); return; }
    Animated.timing(rise, { toValue: 1, duration: reduceMotion ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  }, [visible, reduceMotion, rise]);

  // Each glow ring: its own share of the voice level plus the idle pulse.
  const rings = useMemo(() => [0.42, 0.26].map((gain) => Animated.add(
    Animated.add(new Animated.Value(0.9), Animated.multiply(level, gain)),
    Animated.multiply(idle, 0.06),
  )), [level, idle]);
  // The orb itself: breathes when quiet, swells with the voice.
  const orbScale = useMemo(() => Animated.add(
    Animated.add(new Animated.Value(1), Animated.multiply(level, 0.14)),
    Animated.multiply(idle, 0.04),
  ), [level, idle]);
  const floatY = float.interpolate({ inputRange: [0, 1], outputRange: [3, -9] });
  const turnA = swirl.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const turnB = swirl.interpolate({ inputRange: [0, 1], outputRange: ['360deg', '0deg'] });

  const mm = String(Math.floor(elapsedSeconds / 60)).padStart(2, '0');
  const ss = String(elapsedSeconds % 60).padStart(2, '0');

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      // The phone's Back button or gesture: leave without sending.
      onRequestClose={() => { if (listening) onCancel(); }}
    >
      <View style={s.scrim} testID="voice-sheet-scrim">
        {/* Owner, 6 Dec: the top of the chat stays visible; the cover fades in
            from clear at the top to solid cream in the lower half. */}
        {!lite && <BlurView intensity={10} tint="light" style={StyleSheet.absoluteFill} />}
        <LinearGradient
          pointerEvents="none"
          // Light look: no blur behind, so the cover is a little stronger instead.
          colors={lite
            ? ['rgba(255,250,242,0.30)', 'rgba(255,250,242,0.62)', 'rgba(255,250,242,0.86)', 'rgba(255,250,242,0.92)']
            : ['rgba(255,250,242,0.04)', 'rgba(255,250,242,0.22)', 'rgba(255,250,242,0.5)', 'rgba(255,250,242,0.62)']}
          locations={[0, 0.34, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          testID="voice-sheet"
          accessibilityViewIsModal
          style={[s.sheet, { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom - 24, 10), opacity: rise }]}
        >
          {/* Owner, 6 Dec: one floating glass panel holds the orb, the words
              and the buttons, like the menu bar and the chat cards. */}
          <Animated.View style={[s.panel, { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }] }]} testID="voice-glass-panel">
          {lite
            ? <View style={[s.panelBlur, { backgroundColor: LITE_SURFACE }]} />
            : <BlurView intensity={34} tint="light" style={s.panelBlur} />}
          <Animated.View style={[s.middle, { transform: [{ scale: rise.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
            <View style={s.stage}>
              {/* A clear glass bubble the orb floats in; it opens with the voice. */}
              <Animated.View style={[s.bubble, { transform: [{ scale: rings[1] }] }]} />
              {/* Glow: opens with the voice. */}
              <Animated.Image source={ORB_HALO} style={[s.halo, { transform: [{ scale: rings[0] }] }]} />
              <Animated.View style={[s.orbBox, { transform: [{ translateY: floatY }, { scale: orbScale }] }]} testID="voice-orb">
                <Animated.Image source={ORB_BASE} style={s.orbLayer} />
                <Animated.Image source={ORB_FLOW_A} style={[s.orbLayer, { transform: [{ rotate: turnA }] }]} />
                <Animated.Image source={ORB_FLOW_B} style={[s.orbLayer, { transform: [{ rotate: turnB }, { scaleX: 1.06 }, { scaleY: 0.96 }] }]} />
              </Animated.View>
            </View>

            <Text style={s.title} accessibilityLiveRegion="polite" accessibilityRole="header" maxFontSizeMultiplier={1.3}>
              {listening ? 'Listening' : 'Understanding…'}
            </Text>
            <Text style={s.sub} maxFontSizeMultiplier={1.3} testID="voice-sheet-timer" accessibilityLabel={listening ? `Recording in ${languageName}. ${elapsedSeconds} seconds recorded` : undefined}>
              {listening ? `${languageName} · ${mm}:${ss}` : 'Turning your voice into text'}
            </Text>
            {listening && !!liveText && (
              <Text style={s.live} numberOfLines={4} maxFontSizeMultiplier={1.3} accessibilityLiveRegion="polite" testID="voice-sheet-live-text">
                {liveText}
              </Text>
            )}
          </Animated.View>

          <View style={s.actions}>
            {listening && (
              <>
                <Pressable
                  testID="voice-sheet-cancel"
                  accessibilityRole="button"
                  accessibilityLabel="Cancel. Stop without sending"
                  onPress={onCancel}
                  style={({ pressed }) => [s.btn, s.btnCancel, pressed && s.pressed]}
                >
                  <Text style={[s.btnText, { color: c.navy }]} maxFontSizeMultiplier={1.15}>Cancel</Text>
                </Pressable>
                <Pressable
                  testID="voice-sheet-done"
                  accessibilityRole="button"
                  accessibilityLabel="Done. Send what I said"
                  onPress={onDone}
                  style={({ pressed }) => [s.btn, s.btnDone, pressed && s.pressed]}
                >
                  <Text style={[s.btnText, { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.15}>Done</Text>
                </Pressable>
              </>
            )}
          </View>
          </Animated.View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const ORB = 176;   // picture box; the visible orb is about 70% of it
const HALO = 310;
const BUBBLE = 168;
const s = StyleSheet.create({
  scrim: { flex: 1 },
  sheet: { flex: 1, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'flex-end' },
  pressed: { opacity: 0.7 },
  // Owner, 6 Dec: low on the screen, with corners that follow the phone's own.
  panel: { alignSelf: 'stretch', borderRadius: 44, paddingHorizontal: 20, paddingTop: 34, paddingBottom: 24, ...glassSurface(0.34, 26) },
  panelBlur: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 44, overflow: 'hidden' },
  bubble: { position: 'absolute', width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2, backgroundColor: 'rgba(255,255,255,0.20)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.75)' },
  middle: { alignItems: 'center', paddingBottom: 24 },
  stage: { width: ORB, height: ORB, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: HALO, height: HALO, left: (ORB - HALO) / 2, top: (ORB - HALO) / 2 },
  orbBox: { width: ORB, height: ORB },
  orbLayer: { position: 'absolute', width: ORB, height: ORB },
  title: { fontFamily: f.bodySemiBold, fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: c.navy, textAlign: 'center', marginTop: 22 },
  live: { fontFamily: f.body, fontSize: 17, lineHeight: 24, color: c.navy, textAlign: 'center', marginTop: 14, paddingHorizontal: 8 },
  sub: { fontFamily: f.body, fontSize: 14, lineHeight: 20, color: c.muted, textAlign: 'center', marginTop: 4, fontVariant: ['tabular-nums'] },
  actions: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  btn: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnCancel: { width: 112, ...glassSurface(0.5, 12) },
  btnDone: { flex: 1, backgroundColor: c.navy },
  btnText: { fontFamily: f.bodySemiBold, fontSize: 16 },
});
