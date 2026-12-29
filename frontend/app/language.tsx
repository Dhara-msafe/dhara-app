import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, FlatList, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { SosPill112 } from '@/src/ui/kit';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { backFromMe } from '@/src/meBack';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, Language } from '@/src/auth';
import { theme } from '@/src/theme';
import { trackEvent } from '@/src/analytics';
import { focusRingStyle } from '@/src/a11yFocus';
import { LANGUAGES, isOffered } from '@/src/languages';
import { v22SectionLabel } from '@/src/v22SectionLabel';
import { UI_V22_S10 } from '@/src/uiV22Flags';

// Mirrors backend /api/reference/languages — hardcoded so the screen works
// before login and without a network round-trip.

export default function LanguageSelect() {
  // Top inset read here: 0 under the shared header (signed in), the real
  // status-bar height on first launch (AutoHeader.tsx: AUTO_HEADER_SIGNED_IN).
  const insets = useSafeAreaInsets();
  const { language, setLanguage, user } = useAuth();
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  // 22 Nov: anyone already signed in (account or guest) is changing their
  // language, not doing first-time setup. The Home pill, Me > Language and the
  // desktop header open this screen without from=home, which used to send them
  // through "How it helps" to the sign-in page.
  const isChange = from === 'home' || !!user;
  const [selected, setSelected] = useState<Language>(language);
  const [tapped, setTapped] = useState(false);
  const [query,    setQuery]    = useState('');

  const normalise = (s: string) => s.toLowerCase().normalize('NFC');
  const q = normalise(query.trim());
  const offered = LANGUAGES.filter((l) => isOffered(l.code) || l.code === language.code);
  const filtered = q.length === 0
    ? offered
    : offered.filter(
        l =>
          normalise(l.name).includes(q) ||
          normalise(l.native).includes(q) ||
          normalise(l.code).includes(q),
      );

  const onContinue = async () => {
    if (selected.code !== language.code) {
      trackEvent('language_changed', { from_lang: language.code, to_lang: selected.code });
    }
    await setLanguage(selected, tapped);
    if (isChange) {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/home');
    } else router.replace('/how-it-helps');
  };

  return (
    <SafeAreaView style={[styles.safe, { paddingTop: insets.top }]} edges={['bottom', 'left', 'right']} testID="language-screen">
      {isChange ? (
        // 26 Nov: changing language (signed in, from Me or Home) uses the
        // shared title row like every other screen opened from Me.
        <PageTitleRow
          title="Choose language"
          subtitle="DHARA speaks in the language you prefer. Which features work in each language is shown after you choose."
          onBack={() => backFromMe(router, from, () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home')))}
          backTestID="language-back"
          testID="language-title"
        />
      ) : (
        <>
        {/* ── Top bar (first launch): title only; changing language uses the title row above ── */}
        <View style={styles.topbar}>
          <View style={styles.iconBtnPlaceholder} />
          <Text style={styles.topbarTitle} numberOfLines={1}>Choose language</Text>
          <SosPill112 testID="language-sos" />
        </View>
        {/* ── Step + heading + subtitle ── */}
        <View style={styles.header}>
          <Text style={styles.eyebrow}>STEP 1 OF 4</Text>
          <Text style={styles.title}>Choose your language</Text>
          <Text style={styles.sub}>
            DHARA speaks in the language you prefer. Which features work in each language is shown after you choose.
          </Text>
        </View>
        </>
      )}
      {/* ── Search field ── */}
      <View style={styles.searchWrap}>
        <Ionicons name="search-outline" size={18} color={theme.colors.muted} style={styles.searchIcon} />
        <TextInput
          testID="language-search"
          style={styles.searchInput}
          placeholder="Search language…"
          placeholderTextColor={theme.colors.muted}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search languages"
        />
        {query.length > 0 && (
          <Pressable
            onPress={() => setQuery('')}
            hitSlop={8}
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={theme.colors.muted} />
          </Pressable>
        )}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(l) => l.code}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyWrap} testID="language-no-results">
            <Text style={styles.emptyText}>{`No results for "${query}"`}</Text>
          </View>
        }
        renderItem={({ item }) => {
          const active = item.code === selected.code;
          return (
            <Pressable
              testID={`lang-${item.code}`}
              style={(s) => [styles.row, active && styles.rowActive, focusRingStyle(s)]}
              onPress={() => { setSelected(item); setTapped(true); }}
              accessibilityRole="radio"
              accessibilityLabel={`${item.native}, ${item.name}`}
              accessibilityState={{ checked: active }}
              // aria-checked is explicit because React Native Web does not
              // forward accessibilityState.checked to aria-checked on Pressable.
              aria-checked={active}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.native, active && styles.nativeActive]}>{item.native}</Text>
                <Text style={styles.name}>{item.name}</Text>
              </View>
              {active && (
                <View style={styles.selectedWrap}>
                  <Text style={styles.selectedLabel}>Selected</Text>
                  {UI_V22_S10 && (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color="#8A6A1E"
                      testID={`lang-${item.code}-check`}
                    />
                  )}
                </View>
              )}
            </Pressable>
          );
        }}
      />
      <View style={styles.footer}>
        <Pressable
          testID="language-continue"
          style={(s) => [styles.btn, focusRingStyle(s)]}
          onPress={onContinue}
          accessibilityRole="button"
          accessibilityLabel="Continue"
        >
          <Text style={styles.btnText}>Continue</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.cream },

  // ── Top bar ──────────────────────────────────────────────────────────────
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1.5,
    borderBottomColor: theme.colors.lines,
  },
  topbarTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.navy,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.lines,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPlaceholder: { width: 44, height: 44 },

  // ── Header (step + heading + subtitle) ───────────────────────────────────
  // 11 Dec (Callistus): a step smaller everywhere (looked zoomed in on the phone).
  header: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
    backgroundColor: theme.colors.cream,
  },
  eyebrow: v22SectionLabel({
    fontSize: 12,
    fontFamily: 'InterBold',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: theme.colors.muted,
    marginBottom: 4,
  }),
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    color: theme.colors.navy,
    marginBottom: 4,
  },
  // Descriptive subtitle replacing the multilingual hint
  sub: { color: theme.colors.muted, fontFamily: 'Inter', fontSize: 12, lineHeight: 17 },

  // ── Search field ─────────────────────────────────────────────────────────
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.lines,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    minHeight: 40,
    gap: 8,
  },
  searchIcon: { opacity: 0.7 },
  searchInput: {
    flex: 1, minWidth: 0,
    fontFamily: 'Inter', fontSize: 13,
    color: theme.colors.navy,
    paddingVertical: theme.spacing.sm,
    // No hardcoded height — flex fills available space naturally
  },

  // ── Empty state ───────────────────────────────────────────────────────────
  emptyWrap: {
    paddingVertical: theme.spacing.xxxl,
    alignItems: 'center',
  },
  emptyText: {
    fontFamily: 'Inter', fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
  },

  // ── Language list items ───────────────────────────────────────────────────
  list: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg, gap: 6 },  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 8,
    minHeight: 44,
    borderWidth: 1.5,
    borderColor: theme.colors.lines,
  },
  // Selected: gold border (#8A6A1E) + warm tinted background — matches design token
  rowActive: { borderWidth: 2.5, borderColor: '#8A6A1E', backgroundColor: '#FFF4E6' },
  // textAlign left: Urdu, Sindhi and Kashmiri names (right-to-left) were
  // pushed to the right edge of their row (11 Dec).
  native: { color: theme.dhara.textPrimary, fontSize: 14.5, fontFamily: 'InterSemiBold', textAlign: 'left'},
  nativeActive: { color: theme.colors.navy },
  // English translation: textSecondary on surface — 6.81:1 ✅; weight 500 for Indic script legibility
  name: { color: theme.dhara.textSecondary, fontSize: 11.5, marginTop: 1, fontFamily: 'InterMedium'},
  selectedWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectedLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: '#6B4F10',
  },

  // ── Sticky footer ─────────────────────────────────────────────────────────
  footer: { paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.sm + 2, borderTopWidth: 1.5, borderTopColor: theme.colors.lines, backgroundColor: theme.colors.cream },
  btn: {
    backgroundColor: theme.colors.navy,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    minHeight: 46,
    justifyContent: 'center',
  },
  btnText: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 14 },
});
