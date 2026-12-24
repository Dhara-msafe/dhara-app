/**
 * Missing Person: the questions, one short page at a time.
 *
 * Who, when and where come first and are enough for a complaint. Looks,
 * clothes, health and phone are optional, and each of those pages can go
 * straight to the complaint.
 *
 * DATA POLICY: answers are saved only on this device (src/missing/useMissing).
 * Route: /missing/interview?step=who&from=check
 */
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import {
  DETAIL_STEPS, hasChoice, isChild, missingBasics, QUICK_STEPS, stepById, stepFields, toggleChoice, type Field, type StepId,
} from '@/src/missing/model';
import { PlaceBox } from '@/src/missing/PlaceBox';
import { Body, Btn, CallBtn, Card, Choices, DateBox, Gate, H1, LinkRow, Notice, Page, Progress, TextBox, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { useVoiceTyping } from '@/src/missing/useVoiceTyping';

const NAVY = theme.colors.primary;
const RED = theme.colors.error;
const BG = theme.colors.background;

export default function MissingInterviewScreen() {
  const params = useLocalSearchParams<{ step?: string; from?: string }>();
  const step = stepById(params.step);
  const editing = params.from === 'check';
  const router = useRouter();
  const m = useMissing();
  const { answers, support, say } = m;
  const voice = useVoiceTyping(m.token, m.voiceLang);
  const [tried, setTried] = useState(false);
  const [mapActive, setMapActive] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const hasPin = !!support?.location;
  const quick = QUICK_STEPS.includes(step.id);
  const order: StepId[] = quick ? QUICK_STEPS : DETAIL_STEPS;
  const at = order.indexOf(step.id);
  const need = missingBasics(answers, hasPin, step.id);
  const answered = stepFields(step).some((f) => answers[f.key]);
  const moreOpen = showMore || !!step.more?.fields.some((f) => answers[f.key]);

  // Safe when this page was opened directly: go to the page before, not out.
  const back = () => {
    if (router.canGoBack()) { router.back(); return; }
    router.replace(at > 0 ? `/missing/interview?step=${order[at - 1]}` : quick ? '/missing' : '/missing/choose');
  };

  const next = () => {
    if (need.length) { setTried(true); return; }
    if (editing) { back(); return; }
    if (at + 1 < order.length) router.push(`/missing/interview?step=${order[at + 1]}`);
    else router.push(quick ? '/missing/choose' : '/missing/attachments');
  };

  const field = (f: Field) => {
    if (f.when && !f.when(answers)) return null;
    const label = say(f.label);
    const bad = tried && need.includes(f.key);
    const value = answers[f.key] ?? '';
    if (f.kind === 'choice') {
      return <Choices key={f.key} testID={`missing-field-${f.key}`} label={label} say={say} bad={bad} options={f.options!}
        value={f.options!.filter((o) => hasChoice(answers, f.key, o))} onPick={(o) => m.patch({ [f.key]: toggleChoice(answers[f.key], o, f.multi) })} />;
    }
    if (f.kind === 'date') return <DateBox key={f.key} id={f.key} label={label} say={say} bad={bad} value={value} onChange={(v) => m.patch({ [f.key]: v })} />;
    if (f.kind === 'place') {
      return <PlaceBox key={f.key} label={label} say={say} bad={bad} voice={voice} token={m.token} value={value} location={support?.location}
        onText={(v) => m.patch({ [f.key]: v })} onLocation={(location) => m.patchSupport({ location })} onMapTouch={setMapActive} />;
    }
    return <TextBox key={f.key} id={f.key} label={label} say={say} bad={bad} voice={voice} value={value} onChange={(v) => m.patch({ [f.key]: v })}
      hint={f.hint && say(f.hint)} number={f.number} long={f.long} />;
  };

  return (
    <Page testID="missing-interview-screen" title={say(quick ? 'Missing person' : 'More details')} onBack={back} backTestID="missing-interview-back" scrollEnabled={!mapActive}
      alert={tried && need.length > 0 && <Notice testID="missing-need">{say('Please fill the parts marked in red. The police need them to start.')}</Notice>}
      footer={!!m.token && !m.loading && (editing
        ? <Btn testID="missing-done" label={say('Done')} onPress={next} grow />
        : <>
          <Btn testID="missing-step-back" kind="light" icon="chevron-back" label={say('Back')} onPress={back} />
          <Btn testID="missing-next" label={say(quick || answered ? 'Next' : 'Skip')} onPress={next} grow />
        </>)}>
      <Gate loading={m.loading} signedIn={!!m.token} say={say}>
        {!editing && <Progress part={(at + 1) / (quick ? order.length : order.length + 1)}
          text={say(quick ? 'Step {a} of {b}' : 'Extra {a} of {b}', { a: at + 1, b: quick ? order.length : order.length + 1 })} />}
        <View style={s.heading}><H1 testID="missing-step-title">{say(step.title)}</H1>{!!step.sub && <Body>{say(step.sub)}</Body>}</View>
        {m.saveError && <Notice testID="missing-save-error">{say('Your last answer could not be saved on this device. Please try again.')}</Notice>}
        {!!voice.notice && <Notice testID="missing-voice-notice">{say(voice.notice)}</Notice>}
        {step.fields.map(field)}
        {step.id === 'who' && isChild(answers) && (
          <View style={ui.warn} testID="missing-child-note">
            <Text style={ui.warnText}>{say('{name} is under 18. Please also call Childline.')}</Text>
            <View style={ui.row}><CallBtn number="1098" label={say('Childline, for a missing child')} red /></View>
          </View>
        )}
        {(answers.threat === 'Yes' && step.id === 'when') && <Danger text={say('This may be a crime. Please call the police now and tell them this.')} label={say('Police and emergency')} />}
        {step.id === 'health' && (answers.self_harm === 'Yes' || hasChoice(answers, 'health', 'Needs daily medicine')) && <Danger label={say('Police and emergency')}
          text={say(answers.self_harm === 'Yes' ? '{name} may be in danger. Please call the police now and tell them this.' : '{name} needs medicine every day. Please call the police now and tell them this.')} />}
        {!!step.more && (moreOpen
          ? <Card testID="missing-more-open" style={s.extra}><Body>{say('All of these are optional.')}</Body>{step.more.fields.map(field)}</Card>
          : <LinkRow testID="missing-more" title={say(step.more.label)} sub={say(step.more.hint)} onPress={() => setShowMore(true)} />)}
        {!quick && !editing && <Btn testID="missing-make-now" kind="light" icon="document-text-outline" label={say('Make my complaint now')} onPress={() => router.push('/missing/station')} />}
      </Gate>
    </Page>
  );
}

const Danger = ({ text, label }: { text: string; label: string }) => (
  <View style={ui.warn}><Text style={[ui.warnText, s.danger]}>{text}</Text><View style={ui.row}><CallBtn number="112" label={label} red /></View></View>
);

const s = StyleSheet.create({
  heading: { gap: 2, backgroundColor: BG },
  extra: { borderColor: NAVY },
  danger: { color: RED },
});
