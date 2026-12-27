/**
 * Voter help: pick the problem, check your name, see your state's dates.
 * The steps of one problem are on app/voter-roll/help.tsx, the questions for
 * the official form on app/voter-roll/form.tsx. Content: src/voter/guide.ts.
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { useAuth } from '@/src/auth';
import { openStaticPage } from '@/src/outbound';
import { INDIAN_STATES } from '@/src/indianStates';
import { Dial, LinkButton } from '@/src/cyber/ui';
import { LINKS, PROBLEMS } from '@/src/voter/guide';
import { useListDates, type DateKey } from '@/src/voter/listDates';
import { longDate, useSay } from '@/src/voter/words';
import { Card, OwnFormNote, StatePicker, v } from '@/src/voter/ui';

const c = theme.colors;

const ROWS: { key: DateKey; label: string }[] = [
  { key: 'draft', label: 'First list shown to the public' },
  { key: 'claims_to', label: 'Last day to ask for a change or a missing name' },
  { key: 'left_out_to', label: 'Last day for left-out people to give the enumeration form' },
  { key: 'decide_by', label: 'Officers decide by' },
  { key: 'final', label: 'Final list' },
];

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function StateDates() {
  const say = useSay();
  const { user, language } = useAuth();
  const [picked, setPicked] = useState<string | null>(null);
  const code = picked ?? user?.state ?? null;
  const { info, loading } = useListDates(code);
  const today = isoToday();
  const last = info?.dates.claims_to ?? info?.dates.left_out_to;
  const hasDates = !!info && Object.keys(info.dates).length > 0;

  return (
    <Card title={say('Voter list dates in your state')} testID="voter-dates">
      <StatePicker
        label={say('State or union territory')}
        value={INDIAN_STATES.find((s) => s.code === code)?.name}
        onPick={(_name, picking) => setPicked(picking)}
        testID="voter-dates-state"
      />
      {!!code && !info && <Text style={v.body}>{say(loading ? 'Getting the dates…' : 'We could not get the dates now. Call 1950 to ask.')}</Text>}
      {info && !hasDates && (
        <Text style={v.body} testID="voter-no-dates">{say('We found no dates for this state on the official pages. Call 1950 to ask.')}</Text>
      )}
      {info && hasDates && (
        <>
          {ROWS.filter((r) => info.dates[r.key]).map((r) => {
            const day = info.dates[r.key]!;
            return (
              <View key={r.key} style={s.dateRow} testID={`voter-date-${r.key}`}>
                <Text style={[v.body, v.flex]}>{say(r.label)}</Text>
                <View style={s.dateRight}>
                  <Text style={[v.label, day < today && { color: c.muted }]}>{longDate(day, language.code)}</Text>
                  {day <= today && <Text style={v.small}>{say(day === today ? 'Today' : 'Over')}</Text>}
                </View>
              </View>
            );
          })}
          {info.dates.final! <= today
            ? <Text style={v.body}>{say('The final list should be out. Search your name to be sure.')}</Text>
            : !!last && last < today && <Text style={v.body}>{say('The last day is over, but you can still apply. The officer then decides it as a separate change to the list.')}</Text>}
        </>
      )}
      {!!info && (
        <>
          <Text style={v.small}>
            {`${say('Source: {0}.', info.source)} ${say('Checked on {0}. Dates can move, so ask 1950 before you rely on one.', longDate(info.checked_on, language.code))}`}
          </Text>
          <LinkButton label={say('Open the source')} onPress={() => openStaticPage(info.source_url)} testID="voter-dates-source" />
        </>
      )}
    </Card>
  );
}

export default function VoterHelp() {
  const say = useSay();
  const router = useRouter();
  return (
    <SafeAreaView testID="voter-roll-screen" style={v.safe} edges={[]}>
      <PageTitleRow
        title={say('Voter help')}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))}
        backTestID="voter-roll-back"
        testID="voter-roll-title-row"
      />
      <ScrollView contentContainerStyle={v.scroll}>
        <Text style={v.h2} accessibilityRole="header">{say('What do you need help with?')}</Text>
        <View style={s.rows}>
          {PROBLEMS.map((q, i) => (
            <Pressable
              key={q.id}
              testID={`voter-problem-${q.id}`}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/voter-roll/help', params: { id: q.id } } as never)}
              style={(st) => [s.row, i > 0 && s.rowLine, st.pressed && v.pressed, focusRingStyle(st)]}
            >
              <View style={s.icon}><Ionicons name={q.icon} size={20} color={c.navy} /></View>
              <View style={v.flex}>
                <Text style={s.rowTitle}>{say(q.title)}</Text>
                <Text style={s.rowShort}>{say(q.short)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={c.onSurfaceSecondary} />
            </Pressable>
          ))}
        </View>
        <OwnFormNote testID="voter-own-form-note" />

        <Card title={say('Check it yourself')}>
          <LinkButton label={say('Is my name on the voter list?')} onPress={() => openStaticPage(LINKS.search)} testID="voter-search" />
          <LinkButton label={say('I already applied: follow my application')} onPress={() => openStaticPage(LINKS.track)} testID="voter-track" />
          <Text style={v.body}>{say('Questions? 1950 is the free voter helpline. On voters.eci.gov.in you can also book a call with your booth officer (BLO).')}</Text>
          <Dial number="1950" say={say} testID="voter-call-1950" />
        </Card>

        <StateDates />
        <Text style={v.small}>{say('This is general information, not legal advice. The links open the Election Commission’s own websites.')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  rows: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10 },
  rowLine: { borderTopWidth: 1, borderTopColor: c.border },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: 'InterBold', fontSize: 15, lineHeight: 21, color: c.ink },
  rowShort: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: c.onSurfaceSecondary },
  dateRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  dateRight: { alignItems: 'flex-end', maxWidth: '50%' },
});
