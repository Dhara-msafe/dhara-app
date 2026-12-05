/**
 * Full-screen "Coming soon" overlay for the web preview. Rendered once in the
 * root layout; it shows itself only on routes listed in ./comingSoon.ts and
 * only when EXPO_PUBLIC_PREVIEW_COMING_SOON=true.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { comingSoonFor, type ComingSoonEntry } from './comingSoon';

const NATIVE_DRIVER = Platform.OS !== 'web';

export function ComingSoonGate() {
  const pathname = usePathname();
  const entry = comingSoonFor(pathname);
  if (!entry || entry.inline) return null;
  return <ComingSoonScreen key={pathname} entry={entry} />;
}

/** The card inside a tab screen, so the tabs and sidebar stay visible. */
export function InlineComingSoon({ route }: { route: string }) {
  const entry = comingSoonFor(route);
  if (!entry) return null;
  return <ComingSoonScreen entry={entry} inline />;
}

export function ComingSoonScreen({ entry, inline = false }: { entry: ComingSoonEntry; inline?: boolean }) {
  const router = useRouter();
  const enter = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const dots = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];

  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start();
    const loops = [
      Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: NATIVE_DRIVER }),
      ])),
      Animated.loop(Animated.timing(spin, { toValue: 1, duration: 6000, easing: Easing.linear, useNativeDriver: NATIVE_DRIVER })),
      ...dots.map((d, i) => Animated.loop(Animated.sequence([
        Animated.delay(i * 180),
        Animated.timing(d, { toValue: 1, duration: 360, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(d, { toValue: 0, duration: 360, useNativeDriver: NATIVE_DRIVER }),
        Animated.delay((2 - i) * 180),
      ]))),
    ];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.15] });
  const iconScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  const goHome = () => router.replace('/(tabs)/home');
  const goBack = () => (router.canGoBack() ? router.back() : goHome());

  return (
    <View style={inline ? styles.inlineWrap : styles.overlay} testID="coming-soon">
      <Animated.View style={[styles.card, { opacity: enter, transform: [{ translateY: rise }] }]}>
        <View style={styles.badgeWrap}>
          <Animated.View style={[styles.orbit, { transform: [{ rotate }] }]}>
            <View style={styles.orbitDot} />
          </Animated.View>
          <Animated.View style={[styles.ring, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]} />
          <Animated.View style={[styles.iconCircle, { transform: [{ scale: iconScale }] }]}>
            <Ionicons name={entry.icon as any} size={38} color={theme.colors.navy} />
          </Animated.View>
        </View>

        <View style={styles.pill}>
          <Text style={styles.pillText}>COMING SOON</Text>
          <View style={styles.dotsRow}>
            {dots.map((d, i) => (
              <Animated.View
                key={i}
                style={[styles.dot, {
                  opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
                  transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }],
                }]}
              />
            ))}
          </View>
        </View>

        <Text style={styles.title}>{entry.title}</Text>
        <Text style={styles.reason}>{entry.reason}</Text>
        <Text style={styles.note}>This preview shows what already runs on DHARA's own servers.</Text>

        <View style={styles.actions}>
          {inline ? (
            <Pressable onPress={() => router.push('/all-help' as any)} style={[styles.btn, styles.btnPrimary]} accessibilityRole="button" testID="coming-soon-all-help">
              <Ionicons name="grid-outline" size={16} color="#FFFFFF" />
              <Text style={styles.btnPrimaryText}>See all help</Text>
            </Pressable>
          ) : (<>
          <Pressable onPress={goBack} style={[styles.btn, styles.btnGhost]} accessibilityRole="button" testID="coming-soon-back">
            <Ionicons name="arrow-back" size={16} color={theme.colors.navy} />
            <Text style={styles.btnGhostText}>Back</Text>
          </Pressable>
          <Pressable onPress={goHome} style={[styles.btn, styles.btnPrimary]} accessibilityRole="button" testID="coming-soon-home">
            <Ionicons name="home-outline" size={16} color="#FFFFFF" />
            <Text style={styles.btnPrimaryText}>Home</Text>
          </Pressable>
          </>)}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 9999,
    elevation: 50,
    backgroundColor: theme.colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  inlineWrap: {
    flex: 1,
    backgroundColor: theme.colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: theme.colors.lines,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  badgeWrap: { width: 128, height: 128, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  orbit: { position: 'absolute', width: 124, height: 124, borderRadius: 62, borderWidth: 1, borderColor: theme.colors.lines, borderStyle: 'dashed' },
  orbitDot: { position: 'absolute', top: -5, left: 57, width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.gold },
  ring: { position: 'absolute', width: 96, height: 96, borderRadius: 48, backgroundColor: theme.colors.goldSoft },
  iconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: theme.colors.goldMuted, borderWidth: 2, borderColor: theme.colors.gold, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.navy, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 14, marginBottom: 14 },
  pillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 },
  dotsRow: { flexDirection: 'row', marginLeft: 8 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: theme.colors.gold, marginHorizontal: 1.5 },
  title: { fontSize: 22, fontWeight: '700', color: theme.colors.ink, textAlign: 'center', marginBottom: 8 },
  reason: { fontSize: 15, lineHeight: 21, color: theme.colors.ink, textAlign: 'center', marginBottom: 10 },
  note: { fontSize: 13, lineHeight: 18, color: theme.colors.muted, textAlign: 'center', marginBottom: 22 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingVertical: 11, paddingHorizontal: 20 },
  btnGhost: { borderWidth: 1, borderColor: theme.colors.lines, backgroundColor: '#FFFFFF' },
  btnGhostText: { color: theme.colors.navy, fontWeight: '600', fontSize: 15 },
  btnPrimary: { backgroundColor: theme.colors.navy },
  btnPrimaryText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
});
