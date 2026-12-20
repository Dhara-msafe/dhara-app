/**
 * Home mic orb (owner, 20 Dec 2026): the big mic on Home is a smaller copy of
 * the Ask DHARA listening orb (src/chat/VoiceSheet.tsx), so tapping it feels
 * like the same orb opening.
 *
 * Motion: instead of floating, the orb slowly comes closer and moves back
 * (one breath every 4.6 s, sine easing so there is no jerk at the turn).
 * The glow follows a moment behind, the shadow underneath spreads as the orb
 * comes closer, and the colours inside turn at two different speeds so the
 * pattern never looks like it repeats. A fixed shine on top (orb_shine.png)
 * gives it a real glass-ball look.
 *
 * All motion runs on the native driver (UI thread) on phones. It stops when
 * Home is not on screen, and holds still when "reduce motion" is on.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, AccessibilityInfo } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';

const ORB_BASE = require('../../assets/images/voice/orb_base.png');
const ORB_FLOW_A = require('../../assets/images/voice/orb_flowA.png');
const ORB_FLOW_B = require('../../assets/images/voice/orb_flowB.png');
const ORB_HALO = require('../../assets/images/voice/orb_halo.png');
const ORB_SHINE = require('../../assets/images/voice/orb_shine.png');
const ORB_SHADOW = require('../../assets/images/voice/orb_shadow.png');

const NATIVE = Platform.OS !== 'web';
const BREATH_MS = 2300; // half a breath: closer, then back
const SINE = Easing.bezier(0.37, 0, 0.63, 1);

export function HomeMicOrb({ size = 156, iconSize = 34 }: { size?: number; iconSize?: number }) {
  const c = theme.colors;
  const breath = useRef(new Animated.Value(0)).current;  // 0 = far, 1 = close
  const glow = useRef(new Animated.Value(0)).current;    // same, a moment later
  const turnA = useRef(new Animated.Value(0)).current;
  const turnB = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const [focused, setFocused] = useState(true);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduceMotion(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setReduceMotion(!!v));
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));

  useEffect(() => {
    const all = [breath, glow, turnA, turnB];
    if (reduceMotion || !focused) {
      all.forEach((v) => v.stopAnimation());
      if (reduceMotion) { breath.setValue(0.5); glow.setValue(0.5); }
      return undefined;
    }
    const wave = (v: Animated.Value) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: BREATH_MS, easing: SINE, useNativeDriver: NATIVE }),
      Animated.timing(v, { toValue: 0, duration: BREATH_MS, easing: SINE, useNativeDriver: NATIVE }),
    ]));
    const spin = (v: Animated.Value, ms: number) => {
      v.setValue(0);
      return Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: NATIVE }));
    };
    const loops = [wave(breath), spin(turnA, 10000), spin(turnB, 14000)];
    loops.forEach((l) => l.start());
    // The glow trails the orb by a quarter of a second.
    const lag = setTimeout(() => { const l = wave(glow); loops.push(l); l.start(); }, 250);
    return () => { clearTimeout(lag); loops.forEach((l) => l.stop()); };
  }, [reduceMotion, focused, breath, glow, turnA, turnB]);

  const orbScale = breath.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.1] });
  const haloScale = glow.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1.06] });
  const haloOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  const shadowScale = breath.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.3] });
  const shadowOpacity = breath.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.55] });
  const rotA = turnA.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const rotB = turnB.interpolate({ inputRange: [0, 1], outputRange: ['360deg', '0deg'] });

  const halo = Math.round(size * 1.8);
  const bubble = Math.round(size * 1.04);
  const shine = Math.round(size * 0.96);

  return (
    <View style={{ width: size, height: size + 18, alignItems: 'center' }} pointerEvents="none" testID="home-mic-orb">
      <Animated.Image source={ORB_SHADOW} style={[st.shadow, { width: size * 0.7, height: size * 0.14, top: size - 2, opacity: shadowOpacity, transform: [{ scaleX: shadowScale }, { scaleY: shadowScale }] }]} />
      <Animated.View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ scale: orbScale }] }}>
        <View style={[st.bubble, { width: bubble, height: bubble, borderRadius: bubble / 2 }]} />
        <Animated.Image source={ORB_HALO} style={{ position: 'absolute', width: halo, height: halo, opacity: haloOpacity, transform: [{ scale: haloScale }] }} />
        <Animated.Image source={ORB_BASE} style={[st.layer, { width: size, height: size }]} />
        <Animated.Image source={ORB_FLOW_A} style={[st.layer, { width: size, height: size, transform: [{ rotate: rotA }] }]} />
        <Animated.Image source={ORB_FLOW_B} style={[st.layer, { width: size, height: size, transform: [{ rotate: rotB }, { scaleX: 1.06 }, { scaleY: 0.96 }] }]} />
        <Animated.Image source={ORB_SHINE} style={{ position: 'absolute', width: shine, height: shine }} />
        <Ionicons name="mic" size={iconSize} color={c.navy} />
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  layer: { position: 'absolute' },
  bubble: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' },
  shadow: { position: 'absolute' },
});
