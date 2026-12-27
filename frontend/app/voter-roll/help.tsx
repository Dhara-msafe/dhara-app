/** Voter help: the steps for one problem. /voter-roll/help?id=moved */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { openStaticPage } from '@/src/outbound';
import { theme } from '@/src/theme';
import { Dial, LinkButton } from '@/src/cyber/ui';
import { LINKS, problemById, PROBLEMS } from '@/src/voter/guide';
import { FORM_OF } from '@/src/voter/questions';
import { useSay } from '@/src/voter/words';
import { Card, MainButton, OwnFormNote, v } from '@/src/voter/ui';

export default function VoterProblemScreen() {
  const say = useSay();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = problemById(id) ?? PROBLEMS[0];
  const home = () => router.replace('/(tabs)/voter-roll');

  return (
    <SafeAreaView style={v.safe} edges={[]} testID={`voter-help-${q.id}`}>
      <PageTitleRow title={say(q.title)} onBack={() => (router.canGoBack() ? router.back() : home())} backTestID="voter-help-back" testID="voter-help-title-row" />
      <ScrollView contentContainerStyle={v.scroll}>
        <Card>
          {q.steps.map((step, i) => (
            <View key={step.title} style={s.step}>
              <View style={s.number}><Text style={s.numberText}>{i + 1}</Text></View>
              <View style={[v.flex, s.stepText]}>
                <Text style={v.cardTitle}>{say(step.title)}</Text>
                <Text style={v.body}>{say(step.body)}</Text>
                {step.link && <LinkButton label={say(step.link.label)} onPress={() => openStaticPage(step.link!.url)} testID={`voter-step-link-${i}`} />}
              </View>
            </View>
          ))}
        </Card>
        {!!q.care && (
          <Card title={say('Please note')} testID="voter-care"><Text style={v.body}>{say(q.care)}</Text></Card>
        )}
        {q.forms.length > 0 && (
          <>
            <OwnFormNote />
            {q.forms.map((f) => (
              <MainButton
                key={f.kind}
                label={say(f.label)}
                testID={`voter-start-${f.kind}`}
                onPress={() => router.push({ pathname: '/voter-roll/form', params: { kind: f.kind } } as never)}
              />
            ))}
            {[...new Set(q.forms.map((f) => FORM_OF[f.kind]))].map((name) => (
              <LinkButton
                key={name}
                label={say(name === 'Form 6' ? 'Open the blank Form 6' : 'Open the blank Form 8')}
                onPress={() => openStaticPage(name === 'Form 6' ? LINKS.form6 : LINKS.form8)}
                testID={`voter-blank-${name === 'Form 6' ? 6 : 8}`}
              />
            ))}
          </>
        )}
        <Dial number="1950" say={say} testID="voter-help-1950" />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12, paddingVertical: 4 },
  stepText: { gap: 6 },
  number: { width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.navy, alignItems: 'center', justifyContent: 'center' },
  numberText: { color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 14 },
});
