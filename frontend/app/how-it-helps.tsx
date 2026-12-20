/**
 * "How DHARA helps you" — screen 3 of the v2.2 design manifest (Welcome.dc.html).
 *
 * v2.2.1 Stage 4, Group D: this screen did not exist anywhere in the live
 * app — the real flow went Splash -> Language -> Login/Consent -> Home with
 * nothing in between. Built fresh from the handoff mockup
 * (memory/dhara_redesign/handoff/screens/Welcome.dc.html), per the owner's
 * explicit confirmation to build it now (new functionality, not a revision
 * of something that existed).
 *
 * Deliberately NOT built: the mockup's "Read this page to me" toggle. That
 * is a separate TTS feature, not covered by the manifest's change_summary
 * for this screen ("Copy correction" only) — adding it would be new
 * functionality beyond what was confirmed. Flagged for a separate decision.
 *
 * Copy is taken verbatim from the mockup — it already matches the
 * corrected-wording style in COPY_AND_CAPABILITY_AUDIT.csv (no pricing, no
 * encryption/offline overclaims, no compliance badges); there was no
 * "before" text in this repo to diff against.
 *
 * Only shown to users going through language selection for the first time:
 * language.tsx's "from=home" branch (changing language later, from
 * Settings) still skips straight back/home, same as before this screen
 * existed.
 */
import { useEffect, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Animated, AccessibilityInfo, Platform } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SosPill112 } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { goBackOr } from '@/src/goBackOr';
import { focusRingStyle } from '@/src/a11yFocus';

/**
 * v2.2 rollout phase 3 (presentation-only, reversible). ON: this screen
 * labels itself "Step 2 of 4" with a 4-segment progress bar, matching
 * language.tsx ("STEP 1 OF 4") and consent.tsx ("STEP 3 OF 4"). OFF (the
 * default, including when the env var is unset): the pre-phase-3 "Step 2
 * of 3" label and 3-segment bar. Same rollback pattern as designRevision.ts.
 */
const UI_V22_P3 = process.env.EXPO_PUBLIC_UI_V22_P3 === 'true';

const c = theme.colors;

const FEATURES: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBg: string;
  iconColor: string;
  title: string;
  body: string;
}[] = [
  {
    icon: 'mic-outline', iconBg: '#D4E8D9', iconColor: c.success,
    title: "Speak, don't type",
    body: "Tell DHARA what happened in the language you choose. No legal words needed.",
  },
  {
    icon: 'shield-checkmark-outline', iconBg: '#D4DEF0', iconColor: c.brand,
    title: 'Know your rights',
    body: 'Answers draw on current Indian law (BNS 2023, BNSS, Constitution). DHARA is not a substitute for legal advice.',
  },
  {
    icon: 'flash-outline', iconBg: '#FFE8C6', iconColor: c.darkGold,
    title: 'Take action',
    body: 'File complaints, draft legal notices, scan documents. DHARA guides you step by step.',
  },
  {
    icon: 'shield-half-outline', iconBg: '#F8C8D4', iconColor: c.emergencyRed,
    title: 'Stay safe',
    body: "Women's Shield, emergency SOS, trusted circle and discreet safety tools when you need them most.",
  },
];

export default function HowItHelps() {
  const router = useRouter();
  const anims = useRef(FEATURES.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (!alive) return;
      if (reduce) { anims.forEach((a) => a.setValue(1)); return; }
      Animated.stagger(90, anims.map((a) => Animated.timing(a, {
        toValue: 1, duration: 320, useNativeDriver: Platform.OS !== 'web',
      }))).start();
    });
    return () => { alive = false; };
  }, [anims]);

  return (
    <SafeAreaView style={styles.safe} testID="how-it-helps-screen">
      <View style={styles.header}>
        <Pressable
          testID="how-it-helps-back"
          style={(s) => [styles.backBtn, focusRingStyle(s)]}
          onPress={() => goBackOr(router, '/language')}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={c.brand} />
        </Pressable>
        <View style={{ flex: 1 }} />
        {/* v2.2 phase 3: onboarding is 4 steps (Language 1, How it helps 2,
            Consent 3, State 4). language.tsx says "STEP 1 OF 4" and
            consent.tsx "STEP 3 OF 4"; this screen said "of 3", so the count
            jumped. Flag-gated for rollback (EXPO_PUBLIC_UI_V22_P3, default
            OFF keeps the old label and 3-segment bar). */}
        <Text style={styles.step}>{UI_V22_P3 ? 'Step 2 of 4' : 'Step 2 of 3'}</Text>
        <SosPill112 testID="how-it-helps-sos" />
      </View>

      <View style={styles.progressRow}>
        <View style={[styles.progressSeg, styles.progressSegDone]} />
        <View style={[styles.progressSeg, styles.progressSegDone]} />
        <View style={styles.progressSeg} />
        {UI_V22_P3 && <View style={styles.progressSeg} />}
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* 20 Dec (Callistus, change 8): same page, same words, nicer look.
            Navy welcome panel on top, each point in its own card, and the
            cards fade up one after another (instant under reduce motion). */}
        <View style={styles.hero}>
          <View style={styles.heroMark}>
            <Text style={styles.heroMarkText}>D</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} accessibilityRole="header">How DHARA helps you</Text>
            <Text style={styles.sub}>Your personal legal guide, available 24/7.</Text>
          </View>
        </View>

        {FEATURES.map((f, i) => (
          <Animated.View
            key={f.title}
            testID={`how-it-helps-card-${i + 1}`}
            style={[styles.feat, {
              opacity: anims[i],
              transform: [{ translateY: anims[i].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
            }]}
          >
            <View style={[styles.ficon, { backgroundColor: f.iconBg }]}>
              <Ionicons name={f.icon} size={22} color={f.iconColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featTitle}>{f.title}</Text>
              <Text style={styles.featBody}>{f.body}</Text>
            </View>
          </Animated.View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          testID="how-it-helps-next"
          style={(s) => [styles.nextBtn, focusRingStyle(s)]}
          // 22 Nov (Vivek): first install goes straight to the privacy notice
          // (Step 3 of 4). The sign-in page no longer forces it for a device
          // that is already set up.
          onPress={() => router.replace('/consent')}
          accessibilityRole="button"
          accessibilityLabel="Next"
        >
          <Text style={styles.nextBtnText}>Next</Text>
          <Ionicons name="arrow-forward" size={18} color={c.brand} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

// Redesign v3: compact sizes on the prototype's scale, so all four points and
// the Next button fit a 360 x 800 phone without scrolling, and nothing floats
// over the text (SOS now sits in the header row).
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 4, gap: 10 },
  backBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface,
    borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center',
  },
  step: { fontSize: 12, color: c.onSurfaceSecondary, fontFamily: theme.fonts.bodyMedium },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: 16, paddingTop: 8 },
  progressSeg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: c.border },
  progressSegDone: { backgroundColor: c.gold },
  // 11 Dec (Callistus): a step smaller everywhere (looked zoomed in on the phone).
  scroll: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  hero: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: c.navy, borderRadius: 16, padding: 16, marginBottom: 12,
  },
  heroMark: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: c.gold,
    alignItems: 'center', justifyContent: 'center',
  },
  heroMarkText: { fontFamily: theme.fonts.displayBold, fontSize: 22, color: c.navy },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 20, color: '#FFFFFF', lineHeight: 25, letterSpacing: -0.3 },
  sub: { fontFamily: theme.fonts.body, fontSize: 12.5, color: 'rgba(255,255,255,0.82)', marginTop: 3, lineHeight: 17 },
  feat: {
    flexDirection: 'row', gap: 12, alignItems: 'center',
    backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.border,
    paddingVertical: 12, paddingHorizontal: 12, marginBottom: 10,
    shadowColor: '#082B4F', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  ficon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  featTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  featBody: { fontFamily: theme.fonts.body, fontSize: 12, color: c.onSurfaceSecondary, lineHeight: 17, marginTop: 2 },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  nextBtn: {
    minHeight: 46, borderRadius: 12, backgroundColor: c.gold, borderWidth: 1, borderColor: '#D6AC51',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  nextBtnText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.onGold },
});
