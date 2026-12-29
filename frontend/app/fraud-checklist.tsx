/**
 * Cyber fraud: what to do first, the 25 kinds of fraud, the state officer and
 * the person's own complaint numbers. The steps of one fraud are on
 * app/fraud-checklist/[case].tsx, the content in src/cyber/cases.ts.
 */
import { AccountCopyCard } from '@/src/restore/AccountCopyCard';
import { useAccountCopy } from '@/src/restore/useAccountCopy';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { openStaticPage } from '@/src/outbound';
import { GROUPS, searchCases } from '@/src/cyber/cases';
import { useFraudProgress, type NumberKey } from '@/src/cyber/progress';
import { Dial, DraftNote, HonestNote, LinkButton, StateCard } from '@/src/cyber/ui';

const c = theme.colors;

const NUMBERS: { key: NumberKey; label: string }[] = [
  { key: 'cyber_no', label: '1930 or cybercrime.gov.in number' },
  { key: 'bank_no', label: 'Bank complaint number' },
  { key: 'fir_no', label: 'FIR number' },
];

export default function CyberFraud() {
  const copy = useAccountCopy();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const { progress, save, reload } = useFraudProgress();
  // Ticks made on a fraud's own page show here on the way back.
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  const found = useMemo(() => searchCases(query), [query]);

  return (
    <SafeAreaView style={styles.safe} edges={[]} testID="fraud-checklist-screen">
      <PageTitleRow title="Cyber fraud" onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} backTestID="fraud-back" testID="fraud-title-row" />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.urgent}>
          <Text style={styles.urgentTitle}>Lost money? Call 1930 now</Text>
          <Text style={styles.body}>
            Free, in every state. The banks can hold the money only if it is still in the account, so call at once. Then call your bank.
          </Text>
          <Dial number="1930" urgent testID="fraud-call-1930" />
          <LinkButton label="File on cybercrime.gov.in" onPress={() => openStaticPage('https://cybercrime.gov.in/')} testID="fraud-open-portal" />
        </View>

        <HonestNote testID="fraud-honest-note" />

        <Text style={styles.h2} accessibilityRole="header">What happened?</Text>
        <View style={[styles.search, searching && styles.searchOn]}>
          <Ionicons name="search" size={18} color={c.onSurfaceSecondary} />
          <TextInput
            testID="fraud-search"
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearching(true)}
            onBlur={() => setSearching(false)}
            placeholder="Search: UPI, loan app, job, parcel"
            placeholderTextColor={c.onSurfaceSecondary}
            accessibilityLabel="Search the kinds of fraud"
            autoCorrect={false}
          />
          {!!query && (
            <Pressable testID="fraud-search-clear" accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')} hitSlop={12} style={focusRingStyle}>
              <Ionicons name="close-circle" size={20} color={c.onSurfaceSecondary} />
            </Pressable>
          )}
        </View>

        {found.length === 0 && (
          <Text style={styles.body} testID="fraud-none">
            Nothing found with those words. Try another word. For any kind of cyber fraud you can call 1930 and file on cybercrime.gov.in.
          </Text>
        )}
        {GROUPS.map((g) => {
          const list = found.filter((f) => f.group === g.id);
          if (!list.length) return null;
          return (
            <View key={g.id} style={styles.group}>
              <Text style={styles.groupTitle} accessibilityRole="header">{g.title}</Text>
              <View style={styles.list}>
                {list.map((f, i) => {
                  const ids = f.steps.map((step) => step.id);
                  const done = (progress.cases[f.id] ?? []).filter((id) => ids.includes(id)).length;
                  return (
                    <Pressable
                      key={f.id}
                      testID={`fraud-case-${f.id}`}
                      accessibilityRole="button"
                      onPress={() => router.push(`/fraud-checklist/${f.id}` as never)}
                      style={(st) => [styles.row, i > 0 && styles.rowLine, st.pressed && styles.pressed, focusRingStyle(st)]}
                    >
                      <View style={styles.flex}>
                        <Text style={styles.rowTitle}>{f.title}</Text>
                        <Text style={styles.rowShort}>{f.short}</Text>
                        {done > 0 && <Text style={styles.rowDone}>{`${done} of ${ids.length} steps done`}</Text>}
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={c.onSurfaceSecondary} />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}

        <DraftNote lead="Open your kind of fraud above to get drafts that help you write." testID="fraud-draft-note" />

        <Text style={styles.h2} accessibilityRole="header">Already filed a complaint?</Text>
        <StateCard />
        <AccountCopyCard />
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Your complaint numbers</Text>
          {copy.on && <Text style={styles.body}>A locked copy is in your account.</Text>}
          <Text style={styles.body}>{copy.on
            ? 'We add your 1930 and FIR numbers to your drafts.'
            : 'Saved on this phone only. We add your 1930 and FIR numbers to your drafts.'}</Text>
          {NUMBERS.map((n) => (
            <View key={n.key} style={styles.field}>
              <Text style={styles.label}>{n.label}</Text>
              <TextInput
                testID={`fraud-number-${n.key}`}
                style={styles.input}
                value={progress.numbers[n.key] ?? ''}
                onChangeText={(t) => save((p) => ({ ...p, numbers: { ...p.numbers, [n.key]: t } }))}
                accessibilityLabel={n.label}
                autoCorrect={false}
                autoCapitalize="characters"
                maxLength={60}
              />
            </View>
          ))}
        </View>
        <Text style={styles.small}>
          This is general information, not legal advice. DHARA is not the police, a bank or a government office. For free legal help, call 15100.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  scroll: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl, width: '100%', maxWidth: 760, alignSelf: 'center' },
  urgent: {
    backgroundColor: '#FFF1F1', borderWidth: 1, borderColor: c.error, borderRadius: theme.radius.md,
    padding: theme.spacing.lg, gap: 10,
  },
  urgentTitle: { fontFamily: 'InterExtraBold', fontSize: 18, lineHeight: 24, color: c.error },
  h2: { fontFamily: 'InterExtraBold', fontSize: 18, lineHeight: 24, color: c.ink, marginTop: 8 },
  body: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: c.ink },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.onSurfaceSecondary },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14,
    borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  // The whole box shows the focus, so the browser's own inner outline is off.
  searchOn: { borderColor: c.navy, borderWidth: 2, paddingHorizontal: 13 },
  searchInput: { flex: 1, minWidth: 0, outlineWidth: 0, fontFamily: 'Inter', fontSize: 16, color: c.ink, minHeight: 46 },
  group: { gap: 8 },
  groupTitle: { fontFamily: 'InterBold', fontSize: 14, lineHeight: 20, color: c.darkGold },
  list: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 },
  rowLine: { borderTopWidth: 1, borderTopColor: c.divider },
  rowTitle: { fontFamily: 'InterBold', fontSize: 15, lineHeight: 21, color: c.ink },
  rowShort: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: c.onSurfaceSecondary },
  rowDone: { fontFamily: 'InterBold', fontSize: 12, lineHeight: 18, color: c.success },
  card: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: theme.spacing.lg, gap: 10 },
  cardTitle: { fontFamily: 'InterExtraBold', fontSize: 16, lineHeight: 22, color: c.ink },
  field: { gap: 4 },
  label: { fontFamily: 'InterSemiBold', fontSize: 13, lineHeight: 18, color: c.ink },
  input: {
    minHeight: 48, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
    paddingHorizontal: 14, fontFamily: 'Inter', fontSize: 16, color: c.ink,
  },
});
