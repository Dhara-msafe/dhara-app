/**
 * Voice pop-up for Ask DHARA (redesign v3, stage 8).
 *
 * Replaces the red recording bar. Tap the mic once and the chat blurs softly
 * behind a floating gold orb (owner, 6 Dec, "Option F"): the orb drifts up
 * and down, breathes, and swells and glows with the voice. Under it:
 * "I'm listening", the language and a timer, and Cancel / Done. After Done it shows "Understanding what you
 * said…" until the speech has been turned into text, then closes.
 *
 * Ways out while listening (all discard the recording):
 *   - the back arrow at the top left of the sheet,
 *   - the Cancel button,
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
  AccessibilityInfo, ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { theme } from '@/src/theme';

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
  visible, phase, elapsedSeconds, level, languageName, onDone, onCancel,
}: {
  visible: boolean;
  phase: VoiceSheetPhase;
  elapsedSeconds: number;
  /** 0…1, driven by driveVoiceLevel. */
  level: Animated.Value;
  languageName: string;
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
    const turn = Animated.loop(Animated.timing(swirl, { toValue: 1, duration: listening ? 9000 : 2600, easing: Easing.linear, useNativeDriver: NATIVE }));
    drift.start(); turn.start();
    return () => { drift.stop(); turn.stop(); };
  }, [visible, listening, reduceMotion, float, swirl]);

  useEffect(() => {
    if (!visible) { rise.setValue(0); return; }
    Animated.timing(rise, { toValue: 1, duration: reduceMotion ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  }, [visible, reduceMotion, rise]);

  // Each glow ring: its own share of the voice level plus the idle pulse.
  const rings = useMemo(() => [0.55, 0.38, 0.22].map((gain) => Animated.add(
    Animated.add(new Animated.Value(0.86), Animated.multiply(level, gain)),
    Animated.multiply(idle, 0.05),
  )), [level, idle]);
  // The orb itself: breathes when quiet, swells with the voice.
  const orbScale = useMemo(() => Animated.add(
    Animated.add(new Animated.Value(1), Animated.multiply(level, 0.16)),
    Animated.multiply(idle, 0.035),
  ), [level, idle]);
  const floatY = float.interpolate({ inputRange: [0, 1], outputRange: [7, -7] });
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
        <BlurView intensity={22} tint="light" style={StyleSheet.absoluteFill} />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,250,242,0.30)', 'rgba(255,250,242,0.94)', c.background]}
          locations={[0, 0.62, 1]}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          testID="voice-sheet"
          accessibilityViewIsModal
          style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 22 }, {
            opacity: rise,
            transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
          }]}
        >
          <View style={s.stage}>
            <Animated.View style={[s.floater, { transform: [{ translateY: floatY }] }]}>
            {/* Glow: three soft rings that open with the voice. */}
            <Animated.View style={[s.ring, s.ring3, { transform: [{ scale: rings[0] }] }]} />
            <Animated.View style={[s.ring, s.ring2, { transform: [{ scale: rings[1] }] }]} />
            <Animated.View style={[s.ring, s.ring1, { transform: [{ scale: rings[2] }] }]} />
            <Animated.View testID="voice-orb" style={[s.orb, { transform: [{ scale: orbScale }] }]}>
              <LinearGradient colors={['#FFE9B0', '#E8B956', '#D9822B']} start={{ x: 0.15, y: 0.1 }} end={{ x: 0.9, y: 0.95 }} style={StyleSheet.absoluteFill} />
              <Animated.View style={[s.swirl, { transform: [{ rotate: turnA }] }]}>
                <LinearGradient colors={['rgba(255,246,220,0.95)', 'rgba(255,246,220,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.75, y: 0.75 }} style={s.swirlBlobA} />
              </Animated.View>
              <Animated.View style={[s.swirl, { transform: [{ rotate: turnB }] }]}>
                <LinearGradient colors={['rgba(201,106,24,0)', 'rgba(201,106,24,0.55)']} start={{ x: 0.2, y: 0.2 }} end={{ x: 1, y: 1 }} style={s.swirlBlobB} />
              </Animated.View>
              <LinearGradient colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']} style={s.shine} />
              {!listening && <ActivityIndicator color={c.navy} />}
            </Animated.View>
            </Animated.View>
            {/* The orb's shadow on the "floor": smaller when the orb is higher. */}
            <View style={s.floorWrap} pointerEvents="none">
              <Animated.View style={[s.floor, { transform: [{ scale: float.interpolate({ inputRange: [0, 1], outputRange: [1.08, 0.84] }) }], opacity: float.interpolate({ inputRange: [0, 1], outputRange: [0.30, 0.16] }) }]} />
            </View>
          </View>

          <Text style={s.title} accessibilityLiveRegion="polite" accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            {listening ? 'I\u2019m listening' : 'Understanding what you said…'}
          </Text>
          <View style={s.eyebrowRow}>
            {listening && <View style={s.recDot} />}
            <Text style={s.sub} maxFontSizeMultiplier={1.3} testID="voice-sheet-timer" accessibilityLabel={listening ? `Recording in ${languageName}. ${elapsedSeconds} seconds recorded` : undefined}>
              {listening ? `${languageName} · ${mm}:${ss}` : 'Turning your voice into text. This takes a moment.'}
            </Text>
          </View>

          {listening && (
            <View style={s.actions}>
              <Pressable
                testID="voice-sheet-back"
                accessibilityRole="button"
                accessibilityLabel="Back. Stop without sending"
                hitSlop={8}
                onPress={onCancel}
                style={({ pressed }) => [s.backBtn, pressed && s.pressed]}
              >
                <Ionicons name="chevron-down" size={22} color={c.navy} />
              </Pressable>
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
                <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                <Text style={[s.btnText, { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.15}>Done</Text>
              </Pressable>
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const ORB = 132;
// Web can soften edges with a real blur; phones get the plain gradient shapes.
const soft = (px: number) => (Platform.OS === 'web' ? ({ filter: `blur(${px}px)` } as object) : null);
const s = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { paddingHorizontal: 24, alignItems: 'center' },
  pressed: { opacity: 0.7 },
  stage: { width: 260, height: 230, alignItems: 'center', justifyContent: 'center' },
  floater: { width: 260, height: 230, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderRadius: 999, backgroundColor: c.gold },
  ring3: { width: 250, height: 250, opacity: 0.08 },
  ring2: { width: 206, height: 206, opacity: 0.12 },
  ring1: { width: 166, height: 166, opacity: 0.20 },
  orb: {
    width: ORB, height: ORB, borderRadius: ORB / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.gold,
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 0 46px rgba(232,185,86,0.75), inset 0 -10px 26px rgba(122,71,10,0.28)' } as object)
      : { shadowColor: '#E8B956', shadowOpacity: 0.8, shadowRadius: 24, shadowOffset: { width: 0, height: 0 }, elevation: 12 }),
  },
  swirl: { position: 'absolute', width: ORB, height: ORB },
  swirlBlobA: { position: 'absolute', width: ORB * 0.8, height: ORB * 0.8, borderRadius: ORB, left: -ORB * 0.12, top: -ORB * 0.1, ...soft(10) },
  swirlBlobB: { position: 'absolute', width: ORB * 0.85, height: ORB * 0.85, borderRadius: ORB, right: -ORB * 0.15, bottom: -ORB * 0.15, ...soft(12) },
  shine: { position: 'absolute', width: ORB * 0.5, height: ORB * 0.26, borderRadius: ORB, left: ORB * 0.16, top: ORB * 0.09, transform: [{ rotate: '-20deg' }], opacity: 0.8, ...soft(5) },
  floorWrap: { position: 'absolute', bottom: -34, width: 100, height: 100, alignItems: 'center', justifyContent: 'center', transform: [{ scaleY: 0.13 }] },
  floor: { width: 100, height: 100, borderRadius: 50, backgroundColor: '#7A5B17', ...soft(8) },
  title: { fontFamily: f.brand, fontSize: 24, lineHeight: 30, color: c.navy, textAlign: 'center', marginTop: 6 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.emergencyRed },
  sub: { fontFamily: f.bodyMedium, fontSize: 13.5, lineHeight: 19, color: c.muted, textAlign: 'center', fontVariant: ['tabular-nums'] },
  actions: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  backBtn: { width: 44, height: 52, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnCancel: { width: 104, backgroundColor: c.paper, borderWidth: 1.5, borderColor: c.borderStrong },
  btnDone: { flex: 1, backgroundColor: c.navy },
  btnText: { fontFamily: f.bodyBold, fontSize: 15 },
});
