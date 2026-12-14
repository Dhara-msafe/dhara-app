/**
 * Opening animation shown when the app starts (app/index.tsx), before the
 * language / sign-in screens. Calm and short (~2.4 s):
 *   1. soft gold glow opens up behind the DHARA mark and it gently "breathes"
 *      (on the phone the mark is already showing: the native splash screen is
 *      the same mark, same size, dead centre on navy, so the hand-over is
 *      seamless; on web it fades in),
 *   2. the mic "listens": three gold sound rings ripple out from it,
 *   3. the DHARA wordmark and tagline rise in under it,
 * then onDone() is called. With reduce-motion on, it just fades in and
 * finishes quickly. Pure RN Animated with the native driver (transform +
 * opacity only), so it is light on low-end Android phones.
 */
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/src/theme';

export const INTRO_MS = 2400;

const LOGO = 132;
const RING = 150;

export default function IntroAnimation({ onDone }: { onDone?: () => void }) {
  const glow = useRef(new Animated.Value(0)).current;
  // Native: the splash already shows the mark, so start visible.
  const mark = useRef(new Animated.Value(Platform.OS === 'web' ? 0 : 1)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const word = useRef(new Animated.Value(0)).current;
  const tag = useRef(new Animated.Value(0)).current;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let alive = true;
    let anim: Animated.CompositeAnimation | null = null;
    const finish = () => { if (alive) doneRef.current?.(); };

    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!alive) return;
        if (reduce) {
          anim = Animated.parallel(
            [glow, mark, word, tag].map((v) => Animated.timing(v, { toValue: 1, duration: 300, useNativeDriver: true })),
          );
          anim.start(() => setTimeout(finish, 500));
          return;
        }
        const ease = Easing.out(Easing.cubic);
        const ripple = (v: Animated.Value, delay: number) =>
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(v, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]);
        anim = Animated.parallel([
          Animated.timing(glow, { toValue: 1, duration: 900, easing: ease, useNativeDriver: true }),
          Animated.timing(mark, { toValue: 1, duration: 500, easing: ease, useNativeDriver: true }),
          Animated.sequence([
            Animated.delay(250),
            Animated.timing(pulse, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(pulse, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          ]),
          ripple(rings[0], 450),
          ripple(rings[1], 800),
          ripple(rings[2], 1150),
          Animated.sequence([Animated.delay(900), Animated.timing(word, { toValue: 1, duration: 600, easing: ease, useNativeDriver: true })]),
          Animated.sequence([Animated.delay(1250), Animated.timing(tag, { toValue: 1, duration: 600, easing: ease, useNativeDriver: true })]),
        ]);
        anim.start(() => setTimeout(finish, 250));
      });
    return () => { alive = false; anim?.stop(); };
  }, [glow, mark, pulse, rings, word, tag]);

  const rise = (v: Animated.Value, px: number) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [px, 0] }) }],
  });

  return (
    <View style={styles.c} testID="intro-animation" accessibilityLabel="DHARA is starting">
      <View style={styles.stage}>
        {/* Soft glow: three faint gold discs stacked = a gentle falloff, no blur needed. */}
        <Animated.View
          style={[styles.glowWrap, {
            opacity: glow,
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }],
          }]}
        >
          {[1.4, 1.2, 1.0].map((k) => (
            <View key={k} style={[styles.glow, { width: RING * k, height: RING * k, borderRadius: (RING * k) / 2 }]} />
          ))}
        </Animated.View>
        {rings.map((v, i) => (
          <Animated.View
            key={i}
            style={[styles.ring, {
              opacity: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
              transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.1] }) }],
            }]}
          />
        ))}
        <Animated.Image
          source={require('../../assets/images/dhara_mark.png')}
          resizeMode="contain"
          style={[styles.logo, {
            opacity: mark,
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }],
          }]}
        />
      </View>
      <View style={styles.words} pointerEvents="none">
        <Animated.View style={rise(word, 14)}>
          <Text style={styles.word}>DHARA</Text>
        </Animated.View>
        <Animated.View style={rise(tag, 10)}>
          <Text style={styles.tag}>Know your rights. Speak them.</Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The mark sits at the exact centre (matches the native splash in app.json);
  // the words hang below it without moving it.
  c: { flex: 1, backgroundColor: theme.colors.brand, alignItems: 'center', justifyContent: 'center' },
  stage: { width: RING * 2, height: RING * 2, alignItems: 'center', justifyContent: 'center' },
  glowWrap: { position: 'absolute', width: RING * 2, height: RING * 2, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', backgroundColor: theme.dhara.gold, opacity: 0.07 },
  ring: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2.5, borderColor: theme.dhara.gold },
  logo: { width: LOGO, height: LOGO },
  words: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: RING * 0.7 + 18, alignItems: 'center' },
  word: { color: '#FFFCF8', fontFamily: theme.fonts.brand, fontSize: 30, letterSpacing: 4, textAlign: 'center' },
  tag: { color: theme.dhara.gold, fontFamily: 'InterSemiBold', fontSize: 13, marginTop: 6, textAlign: 'center' },
});
