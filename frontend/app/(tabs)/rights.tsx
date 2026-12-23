import { useFloatingBarSpace } from '@/src/ui/floatingTabBar';
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { API_BASE, useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { useUserProfile } from '@/src/userProfile';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

import { openExternal } from '@/src/outbound';
import { v22SectionLabel } from '@/src/v22SectionLabel';
import { FirstTip } from '@/src/guide/FirstTip';
import { tr } from '@/src/ui18n';
import { comingSoonFor } from '@/src/preview/comingSoon';
import { hasOwnRightsTopic, parseTopics, checkedOnLabel } from '@/src/rightsTopics';
type Citation = { label: string; url: string };
type Topic = {
  id: string; icon: string; title: string; summary: string; law: string; points: string[];
  citations?: Citation[]; verified_at?: string | null; review_note?: string;
  localized?: boolean; fallback_notice?: string | null;
};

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

// Last good copy per language, so the page still opens with no internet.
const TOPICS_CACHE = (lang: string) => `dhara_rights_topics_v1_${lang}`;
const LOAD_TIMEOUT_MS = 15000;

export default function Rights() {
  const barSpace = useFloatingBarSpace();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const cardTops = useRef<Record<string, number>>({});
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

  // Opening a card closes the one above it, which used to push the new card's
  // title off the top of the screen. Bring the opened card to the top instead.
  const scrollToCard = useCallback((id: string) => {
    setTimeout(() => {
      const y = cardTops.current[id];
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 80);
  }, []);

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
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: 32 + barSpace }]}>
        {/* Flagship feature — always shown first, above the topic cards */}
        {primaryInterest?.key === 'women' || primaryInterest?.key === 'domestic' ? (
          <Pressable
            testID="women-entry-card"
            style={(s) => [styles.firCard, { backgroundColor: primaryInterest.color }, focusRingStyle(s)]}
            onPress={() => router.push('/women-shield' as any)}
            accessibilityRole="button"
            accessibilityLabel="Women's Shield. Evidence locker, safe journey, trusted circle."
          >
            <View style={[styles.firIconWrap, { backgroundColor: 'rgba(255,255,255,0.25)' }]}>
              <Ionicons name="shield-checkmark" size={26} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.firCardTitle}>Women&apos;s Shield</Text>
              <Text style={styles.firCardSub}>Evidence locker · Safe journey · Trusted circle</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#fff" />
          </Pressable>
        ) : (
          <Pressable
            testID="fir-entry-card"
            style={(s) => [styles.firCard, focusRingStyle(s)]}
            onPress={() => router.push('/fir-draft' as any)}
            accessibilityRole="button"
            accessibilityLabel={`${tr('rights.fir', lang)}. ${firComingSoon ? tr('rights.soon', lang) : tr('rights.firSub', lang)}`}
          >
            <View style={styles.firIconWrap}>
              <Ionicons name="document-text" size={26} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.firCardTitle}>{tr('rights.fir', lang)}</Text>
              <Text style={styles.firCardSub}>{firComingSoon ? tr('rights.soon', lang) : tr('rights.firSub', lang)}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#fff" />
          </Pressable>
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
        {sortedTopics.map(t => {
          const open = expanded === t.id;
          return (
            // NF-UI-REV-02 (Group B): this card used to be ONE Pressable
            // wrapping both the header and, when expanded, further nested
            // Pressables (citation links, "Ask Dhara more"). A Pressable
            // inside a Pressable renders as <button><button/></button> on
            // web, which is invalid HTML and an accessibility-tree
            // violation. Now only the header toggles expand/collapse; the
            // body below is a plain View, so the inner links are proper
            // standalone buttons again.
            <View
              key={t.id}
              style={styles.card}
              testID={`topic-${t.id}`}
              onLayout={(e) => { cardTops.current[t.id] = e.nativeEvent.layout.y; }}
            >
              <Pressable
                onPress={() => { setExpanded(open ? null : t.id); if (!open) scrollToCard(t.id); }}
                style={(s) => [styles.cardHeadPressable, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${t.title}. ${t.summary}`}
                accessibilityHint={open ? 'Collapses this topic' : 'Expands to show your rights in detail'}
              >
                <View style={styles.cardHead}>
                  <View style={styles.iconWrap}>
                    <Ionicons name={ICON_MAP[t.icon] || 'library-outline'} size={24} color={theme.colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{t.title}</Text>
                    <Text style={styles.cardSummary}>{t.summary}</Text>
                  </View>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={theme.colors.onSurfaceSecondary} />
                </View>
              </Pressable>
              {open && (
                <View style={styles.body}>
                  <View style={styles.lawPill}>
                    <Ionicons name="book-outline" size={14} color={theme.colors.brandSecondary} />
                    <Text style={styles.lawText}>{t.law}</Text>
                  </View>
                  {!t.localized && !!t.fallback_notice && (
                    <View style={styles.noticeBox} testID={`notice-${t.id}`}>
                      <Ionicons name="language-outline" size={14} color={theme.colors.onSurfaceSecondary} />
                      <Text style={styles.noticeText}>{t.fallback_notice}</Text>
                    </View>
                  )}
                  {t.points.map((p, i) => (
                    <View key={i} style={styles.point}>
                      <Text style={styles.bullet}>•</Text>
                      <Text style={styles.pointText}>{p}</Text>
                    </View>
                  ))}
                  {!!t.citations?.length && (
                    <View style={styles.citeWrap}>
                      <Text style={styles.citeHeading}>{tr('rights.sources', lang)}</Text>
                      {t.citations.map((c, i) => (
                        <Pressable
                          key={i}
                          testID={`citation-${t.id}-${i}`}
                          onPress={() => openExternal(c.url)}
                          style={(s) => [styles.citeRow, focusRingStyle(s)]}
                          accessibilityRole="link"
                          accessibilityLabel={`${c.label}. Opens the source in your browser.`}
                          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
                        >
                          <Ionicons name="open-outline" size={13} color={theme.colors.brand} />
                          <Text style={styles.citeText}>{c.label}</Text>
                        </Pressable>
                      ))}
                      {t.verified_at ? (
                        <Text style={styles.verifiedText}>{tr('rights.checked', lang)}: {checkedOnLabel(t.verified_at)}</Text>
                      ) : (
                        <Text style={styles.verifiedText}>Source links added — full line-by-line check pending</Text>
                      )}
                    </View>
                  )}
                  <Pressable
                    testID={`ask-more-${t.id}`}
                    style={(s) => [styles.askBtn, focusRingStyle(s)]}
                    onPress={() => router.push({ pathname: '/(tabs)', params: { topicId: t.id } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${tr('rights.askMore', lang)}: ${t.title}`}
                  >
                    <Ionicons name="chatbubbles-outline" size={16} color={theme.colors.onBrandPrimary} />
                    <Text style={styles.askText}>{tr('rights.askMore', lang)}</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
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
  firCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.brand,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  firIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  firCardTitle: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 15 },
  firCardSub: { color: 'rgba(255,255,255,0.85)', fontFamily: theme.fonts.body, fontSize: 12, marginTop: 2, lineHeight: 17 },
  // Card is now a plain (non-pressable) container — only the header below
  // is interactive, so it owns no padding of its own (see cardHeadPressable).
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, marginBottom: theme.spacing.md, overflow: 'hidden' },
  // 48px-minimum touch target for the expand/collapse toggle (NF-UI-REV-02).
  cardHeadPressable: { padding: theme.spacing.lg, minHeight: UI_REVISION_V1 ? 48 : undefined },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  iconWrap: { width: 44, height: 44, borderRadius: 13, backgroundColor: theme.colors.tileBg, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.ink },
  cardSummary: { fontFamily: theme.fonts.body, color: theme.colors.muted, marginTop: 2, fontSize: 12, lineHeight: 17 },
  body: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg, paddingTop: theme.spacing.lg, borderTopWidth: 1, borderTopColor: theme.colors.divider },
  lawPill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: theme.colors.surfaceSecondary, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderRadius: theme.radius.pill, marginBottom: theme.spacing.md },
  lawText: { color: theme.colors.brandSecondary, fontFamily: theme.fonts.bodySemiBold, fontSize: 12 },
  point: { flexDirection: 'row', gap: theme.spacing.sm, marginBottom: theme.spacing.sm },
  bullet: { color: theme.colors.brandSecondary, fontFamily: 'Inter', fontSize: 16, lineHeight: 19 },
  pointText: { flex: 1, fontFamily: theme.fonts.body, color: theme.colors.ink, lineHeight: 19, fontSize: 13 },
  askBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, padding: theme.spacing.md, marginTop: theme.spacing.md, minHeight: UI_REVISION_V1 ? 48 : undefined },
  askText: { color: theme.colors.onBrandPrimary, fontFamily: theme.fonts.bodyBold, fontSize: 14 },
  failCard: { alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: theme.spacing.lg },
  failTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.ink, marginTop: theme.spacing.sm, textAlign: 'center' },
  failBody: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.muted, marginTop: 4, textAlign: 'center' },
  failBtn: { alignSelf: 'stretch' },
  noticeBox: { flexDirection: 'row', gap: theme.spacing.sm, backgroundColor: theme.colors.surfaceSecondary, borderRadius: theme.radius.md, padding: theme.spacing.md, marginBottom: theme.spacing.md },
  noticeText: { flex: 1, color: theme.colors.onSurfaceSecondary, fontFamily: 'Inter', fontSize: 13, lineHeight: 16 },
  citeWrap: { marginTop: theme.spacing.sm, paddingTop: theme.spacing.sm, borderTopWidth: 1, borderTopColor: theme.colors.divider },
  citeHeading: v22SectionLabel({ fontSize: 12, fontFamily: 'InterBold', color: theme.colors.onSurfaceSecondary, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 }),
  // 44px-minimum tap target via hitSlop above; visual row height stays
  // compact so the citation list doesn't balloon (NF-UI-REV-02).
  citeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, minHeight: 28 },
  citeText: { color: theme.colors.brand, fontFamily: 'Inter', fontSize: 12, textDecorationLine: 'underline', flex: 1 },
  verifiedText: { color: theme.colors.onSurfaceSecondary, fontFamily: 'Inter', fontSize: 12, marginTop: 4 },
});
