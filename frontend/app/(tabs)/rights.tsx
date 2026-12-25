import { useFloatingBarSpace } from '@/src/ui/floatingTabBar';
import { useEffect, useState, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { API_BASE, useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { useUserProfile } from '@/src/userProfile';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

import { FirstTip } from '@/src/guide/FirstTip';
import { tr } from '@/src/ui18n';
import { GlossCard, type GlossTone } from '@/src/ui/GlossCard';
import { comingSoonFor } from '@/src/preview/comingSoon';
import { hasOwnRightsTopic, parseTopics } from '@/src/rightsTopics';
import { RightsTopicSheet } from '@/src/ui/RightsTopicSheet';
type Topic = { id: string; icon: string; title: string; summary: string; points: string[]; localized?: boolean; fallback_notice?: string | null };

const ICON_MAP: Record<string, keyof typeof Ionicons.glyphMap> = {
  shield: 'shield-half-outline',       // Rights during a police stop — authority + protection
  handcuffs: 'lock-closed-outline',    // Rights when arrested — detained/locked
  'file-text': 'document-text-outline', // How to file an FIR — filing a document
  heart: 'heart-outline',              // Women's safety — care and protection
  car: 'car-outline',                  // Traffic law — vehicles
  info: 'eye-outline',                 // RTI — right to *see* information
  'shopping-bag': 'receipt-outline',   // Consumer rights — purchase receipts
  home: 'home-outline',                // Domestic violence — home context
};

// Icon colours, one per topic so the cards are easy to tell apart.
const TONES: Record<string, GlossTone> = {
  'police-stop': ['#3B82D6', '#123F78'],
  arrest: ['#7C6BD6', '#3A2C86'],
  fir: ['#2F9E9A', '#0E5557'],
  'women-safety': ['#E0689A', '#8E2356'],
  traffic: ['#F0A044', '#A2560D'],
  rti: ['#4C9BE0', '#1C5590'],
  consumer: ['#46AE78', '#13623B'],
  'domestic-violence': ['#E27A63', '#94311E'],
};

// Last good copy per language, so the page still opens with no internet.
const TOPICS_CACHE = (lang: string) => `dhara_rights_topics_v1_${lang}`;
const LOAD_TIMEOUT_MS = 15000;

export default function Rights() {
  const barSpace = useFloatingBarSpace();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<Topic | null>(null);
  const router = useRouter();
  const { language } = useAuth();
  const { primaryInterest: savedInterest } = useUserProfile();
  const lang = language.code;
  // Cyber fraud and salary have no card here yet, so they keep the general
  // heading and order instead of promising rights the page doesn't list.
  const primaryInterest = savedInterest && hasOwnRightsTopic(savedInterest.key) ? savedInterest : null;
  // The interest names are English only.
  const headingInterest = lang === 'en' ? primaryInterest : null;
  const firComingSoon = !!comingSoonFor('/fir-draft');

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LOAD_TIMEOUT_MS);
    setLoading(true);
    setFailed(false);
    (async () => {
      let shown = false;
      try {
        const saved = parseTopics<Topic>(JSON.parse((await AsyncStorage.getItem(TOPICS_CACHE(lang))) || 'null'));
        if (saved && alive) { setTopics(saved); setLoading(false); shown = true; }
      } catch { /* a damaged copy is ignored; the server copy replaces it */ }
      if (alive && !shown) setTopics([]);
      try {
        const res = await fetch(`${API_BASE}/api/reference/topics?lang=${lang}`, { signal: ctrl.signal });
        const fresh = res.ok ? parseTopics<Topic>(await res.json()) : null;
        if (!fresh) throw new Error('topics unavailable');
        if (!alive) return;
        setTopics(fresh);
        AsyncStorage.setItem(TOPICS_CACHE(lang), JSON.stringify(fresh)).catch(() => {});
      } catch {
        if (alive && !shown) setFailed(true);
      } finally {
        clearTimeout(timer);
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; clearTimeout(timer); ctrl.abort(); };
  }, [lang, attempt]);

  // Sort topics so the user's primary-interest topic comes first, followed by
  // related topics, then everything else in their original backend order.
  const sortedTopics = useMemo(() => {
    if (!primaryInterest || topics.length === 0) return topics;
    const primary = primaryInterest.rightsTopicId;
    const related = primaryInterest.relatedTopicIds;
    return [...topics].sort((a, b) => {
      const scoreA = a.id === primary ? 2 : related.includes(a.id) ? 1 : 0;
      const scoreB = b.id === primary ? 2 : related.includes(b.id) ? 1 : 0;
      return scoreB - scoreA;
    });
  }, [topics, primaryInterest]);

  return (
    <SafeAreaView style={styles.safe} edges={[]} testID="rights-screen">
      <View style={styles.header}>
        <Text style={styles.eyebrow}>{tr('rights.eyebrow', lang)}</Text>
        <Text style={styles.h1}>
          {/* DEF-008 fix: labels like "Women's Rights" / "Consumer Rights"
              already end in "Rights" — appending " Rights" unconditionally
              produced "Your Women's Rights Rights". Only append it when the
              label doesn't already end with it, so this stays correct for
              every current and future interest label. */}
          {headingInterest
            ? `Your ${headingInterest.label}${/rights$/i.test(headingInterest.label) ? '' : ' Rights'}`
            : tr('rights.title', lang)}
        </Text>
        <Text style={styles.h2}>
          {headingInterest ? headingInterest.chatSubline : tr('rights.sub', lang)}
        </Text>
      </View>
      {/* Batch A (20 Dec 2026): one-time tip instead of a Home guide box. */}
      <FirstTip name="rights" text="tipRights" />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 32 + barSpace }]}>
        {/* Flagship feature — always shown first, above the topic cards */}
        {primaryInterest?.key === 'women' || primaryInterest?.key === 'domestic' ? (
          <GlossCard
            solid
            testID="women-entry-card"
            tone={[primaryInterest.color, primaryInterest.color]}
            icon="shield-checkmark"
            title="Women's Shield"
            subtitle="Evidence locker · Safe journey · Trusted circle"
            onPress={() => router.push('/women-shield' as any)}
            accessibilityLabel="Women's Shield. Evidence locker, safe journey, trusted circle."
          />
        ) : (
          <GlossCard
            solid
            testID="fir-entry-card"
            tone={[theme.colors.primaryMid, theme.colors.deepNavy]}
            icon="document-text"
            title={tr('rights.fir', lang)}
            subtitle={firComingSoon ? tr('rights.soon', lang) : tr('rights.firSub', lang)}
            onPress={() => router.push('/fir-draft' as any)}
            accessibilityLabel={`${tr('rights.fir', lang)}. ${firComingSoon ? tr('rights.soon', lang) : tr('rights.firSub', lang)}`}
          />
        )}

        {loading && <ActivityIndicator color={theme.colors.brand} accessibilityLabel="Loading" />}
        {failed && !loading && (
          <View style={styles.failCard} testID="rights-load-failed" accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={28} color={theme.colors.brand} />
            <Text style={styles.failTitle}>{tr('rights.failTitle', lang)}</Text>
            <Text style={styles.failBody}>{tr('rights.failBody', lang)}</Text>
            <Pressable
              testID="rights-retry"
              style={(st) => [styles.askBtn, styles.failBtn, focusRingStyle(st)]}
              onPress={() => setAttempt((n) => n + 1)}
              accessibilityRole="button"
            >
              <Ionicons name="refresh" size={16} color={theme.colors.onBrandPrimary} />
              <Text style={styles.askText}>{tr('rights.retry', lang)}</Text>
            </Pressable>
          </View>
        )}
        {sortedTopics.map((t) => (
          <GlossCard
            key={t.id}
            testID={`topic-${t.id}`}
            tone={TONES[t.id]}
            icon={ICON_MAP[t.icon] || 'library-outline'}
            title={t.title}
            subtitle={t.summary}
            onPress={() => setOpen(t)}
            accessibilityLabel={`${t.title}. ${t.summary}`}
            accessibilityHint={tr('rights.askHint', lang)}
          />
        ))}
      </ScrollView>
      <RightsTopicSheet
        topic={open}
        lang={lang}
        icon={(open && ICON_MAP[open.icon]) || 'library-outline'}
        color={(open && TONES[open.id]?.[0]) || theme.colors.brand}
        onClose={() => setOpen(null)}
        onAskMore={(topicId) => {
          setOpen(null);
          // A new `ask` value each tap; Ask sends this card's question once.
          router.push({ pathname: '/(tabs)', params: { topicId, ask: String(Date.now()) } });
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  header: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  eyebrow: { fontFamily: theme.fonts.bodyBold, fontSize: 12, letterSpacing: 1, color: theme.colors.goldText, marginBottom: 6 },
  h1: { fontFamily: theme.fonts.displayBold, fontSize: 24, lineHeight: 29, color: theme.colors.ink },
  h2: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.muted, marginTop: 4 },
  scroll: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 28 },
  askBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, padding: theme.spacing.md, marginTop: theme.spacing.md, minHeight: UI_REVISION_V1 ? 48 : undefined },
  askText: { color: theme.colors.onBrandPrimary, fontFamily: theme.fonts.bodyBold, fontSize: 14 },
  failCard: { alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: theme.spacing.lg },
  failTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.ink, marginTop: theme.spacing.sm, textAlign: 'center' },
  failBody: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.muted, marginTop: 4, textAlign: 'center' },
  failBtn: { alignSelf: 'stretch' },
});
