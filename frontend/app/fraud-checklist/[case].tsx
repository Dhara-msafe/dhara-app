/** One kind of fraud: how it looks, what to do in order, proof and letters. */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { openStaticPage } from '@/src/outbound';
import { draftByType } from '@/src/drafts';
import { handOver } from '@/src/fir/complaintLetters';
import { caseById, type StepAction } from '@/src/cyber/cases';
import { toggled, useFraudProgress } from '@/src/cyber/progress';
import { Dial, DraftNote, HonestNote, LinkButton, StateCard } from '@/src/cyber/ui';

const c = theme.colors;

export default function FraudCaseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ case: string }>();
  const item = caseById(params.case);
  const { progress, save } = useFraudProgress();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/fraud-checklist'));

  if (!item) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <PageTitleRow title="Cyber fraud" onBack={goBack} />
        <View style={styles.scroll}>
          <Text style={styles.body}>This page is not available.</Text>
          <LinkButton label="See all kinds of fraud" icon="chevron-forward" onPress={() => router.replace('/fraud-checklist')} />
        </View>
      </SafeAreaView>
    );
  }

  const done = progress.cases[item.id] ?? [];
  const count = item.steps.filter((step) => done.includes(step.id)).length;

  const openLetter = (type: string) => {
    const boxes = new Set(draftByType(type)?.fields.map((f) => f.key));
    const known = Object.fromEntries(
      Object.entries(progress.numbers).filter(([key, value]) => boxes.has(key) && value?.trim()),
    ) as Record<string, string>;
    handOver(type, known);
    router.push(`/drafts/${type}` as never);
  };

  const action = (a: StepAction, stepId: string) => {
    if (a.kind === 'call') return <Dial number={a.number} urgent={a.number === '1930' || a.number === '112'} testID={`fraud-action-${stepId}`} />;
    if (a.kind === 'link') return <LinkButton label={a.label} onPress={() => openStaticPage(a.url)} testID={`fraud-action-${stepId}`} />;
    return <LinkButton label={a.label} icon="chevron-forward" onPress={() => router.push(a.route as never)} testID={`fraud-action-${stepId}`} />;
  };

  return (
    <SafeAreaView style={styles.safe} edges={[]} testID="fraud-case-screen">
      <PageTitleRow title={item.title} onBack={goBack} backTestID="fraud-case-back" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>How it usually happens</Text>
          <Bullets lines={item.signs} />
        </View>

        <View style={styles.head}>
          <Text style={[styles.h2, styles.flex]} accessibilityRole="header">What to do, in this order</Text>
          <Text style={styles.count} testID="fraud-case-count">{`${count} of ${item.steps.length} done`}</Text>
        </View>
        {item.steps.some((step) => step.id === 'call1930') && <HonestNote testID="fraud-honest-note" />}
        {item.steps.map((step, i) => {
          const isDone = done.includes(step.id);
          return (
            <View key={step.id} style={[styles.card, isDone && styles.cardDone]}>
              <Pressable
                testID={`fraud-step-${step.id}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isDone }}
                accessibilityLabel={`${i + 1}. ${step.title}. ${step.detail}`}
                onPress={() => save((p) => toggled(p, item.id, step.id))}
                style={(st) => [styles.step, focusRingStyle(st)]}
              >
                <Ionicons name={isDone ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={isDone ? c.success : c.navy} />
                <View style={styles.flex}>
                  <Text style={[styles.stepTitle, isDone && { color: c.success }]}>{`${i + 1}. `}<Text style={[styles.stepTitle, isDone && { color: c.success }]}>{step.title}</Text></Text>
                  <Text style={styles.body}>{step.detail}</Text>
                </View>
              </Pressable>
              {!!step.action && action(step.action, step.id)}
            </View>
          );
        })}
        {count > 0 && (
          <Pressable
            testID="fraud-case-reset" accessibilityRole="button" style={(st) => [styles.reset, focusRingStyle(st)]}
            onPress={() => save((p) => ({ ...p, cases: { ...p.cases, [item.id]: [] } }))}
          >
            <Ionicons name="refresh" size={16} color={c.navy} />
            <Text style={styles.resetText}>Start again</Text>
          </Pressable>
        )}

        <View style={[styles.card, styles.dont]}>
          <Text style={[styles.cardTitle, { color: c.error }]}>What not to do</Text>
          <Bullets lines={item.donts} icon="close" color={c.error} />
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Keep this proof</Text>
          <Bullets lines={item.proof} icon="checkmark" color={c.success} />
        </View>

        <Text style={styles.h2} accessibilityRole="header">Drafts you can use</Text>
        <Text style={styles.body}>Not sure how to write it? Fill in a few boxes and we make a draft for you to copy or print.</Text>
        <DraftNote testID="fraud-draft-note" />
        {item.letters.map((type) => (
          <LinkButton key={type} label={`Draft: ${draftByType(type)!.title}`} icon="create-outline" onPress={() => openLetter(type)} testID={`fraud-letter-${type}`} />
        ))}
        {item.police && (
          <LinkButton
            label="Draft: Police complaint for a cyber crime" icon="create-outline" testID="fraud-fir"
            onPress={() => router.push({ pathname: '/fir-draft', params: { module: 'cybercrime' } } as never)}
          />
        )}

        <Text style={styles.h2} accessibilityRole="header">Already filed a complaint?</Text>
        <StateCard />
        <Text style={styles.small}>This is general information, not legal advice. DHARA is not the police, a bank or a government office. For free legal help, call 15100.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Bullets({ lines, icon = 'ellipse', color = c.navy }: {
  lines: string[]; icon?: keyof typeof Ionicons.glyphMap; color?: string;
}) {
  return (
    <>
      {lines.map((line) => (
        <View key={line} style={styles.bullet}>
          <View style={styles.bulletIcon}><Ionicons name={icon} size={icon === 'ellipse' ? 7 : 17} color={color} /></View>
          <Text style={[styles.body, styles.flex]}>{line}</Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  flex: { flex: 1, minWidth: 0 },
  scroll: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl, width: '100%', maxWidth: 760, alignSelf: 'center' },
  card: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: theme.spacing.lg, gap: 10 },
  cardDone: { borderColor: c.success, backgroundColor: c.successSoft },
  dont: { backgroundColor: '#FFF1F1', borderColor: '#F0C9C9' },
  cardTitle: { fontFamily: 'InterExtraBold', fontSize: 16, lineHeight: 22, color: c.ink },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  h2: { fontFamily: 'InterExtraBold', fontSize: 18, lineHeight: 24, color: c.ink, marginTop: 8 },
  count: { fontFamily: 'InterBold', fontSize: 13, color: c.darkGold, marginTop: 8 },
  body: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: c.ink },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.onSurfaceSecondary },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', minHeight: 48 },
  stepTitle: { fontFamily: 'InterExtraBold', fontSize: 15, lineHeight: 21, color: c.ink, marginBottom: 4, marginTop: 2 },
  bullet: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  bulletIcon: { width: 18, height: 20, alignItems: 'center', justifyContent: 'center' },
  reset: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48 },
  resetText: { fontFamily: 'InterBold', fontSize: 14, color: c.navy },
});
