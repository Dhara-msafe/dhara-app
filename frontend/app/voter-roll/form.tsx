/**
 * Voter help: ask what the official form needs, show everything once more,
 * then write it into the Election Commission's own PDF on this device.
 * /voter-roll/form?kind=new|move|fix|card
 *
 * No sign-in: the answers are not saved and not sent. They are gone when the
 * person leaves this screen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardSafeView } from '@/src/components/KeyboardSafeView';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { openStaticPage } from '@/src/outbound';
import { INDIAN_STATES } from '@/src/indianStates';
import { Dial, LinkButton } from '@/src/cyber/ui';
import { byHand, hasCopies, LINKS, papers, signingMeans, whereToGive } from '@/src/voter/guide';
import { forgetForm, makeForm, saveForm, type FilledForm } from '@/src/voter/pdfFile';
import {
  type Answers, type Field, type FormKind, FORM_OF, listOf, problemOf, qualifyingDate, shown, stepsFor, usedAnswers,
} from '@/src/voter/questions';
import { longDate, useSay } from '@/src/voter/words';
import { Card, List, MainButton, OwnFormNote, StatePicker, v } from '@/src/voter/ui';

const c = theme.colors;
const KINDS: FormKind[] = ['new', 'move', 'fix', 'card'];

/** An answer as the person should read it: "Mother", not "mother". */
const readable = (f: Field, a: Answers, say: ReturnType<typeof useSay>) => {
  const value = a[f.key] || '';
  if (!f.options) return value;
  return listOf(value).map((x) => say(f.options!.find((o) => o.value === x)?.label ?? x)).join(', ');
};

function Question({ f, a, error, onChange }: { f: Field; a: Answers; error?: string; onChange: (value: string) => void }) {
  const say = useSay();
  const value = a[f.key] || '';
  const label = say(f.label) + (f.optional ? ` (${say('optional')})` : '');
  const chosen = f.type === 'multi' ? listOf(value) : [value];
  const pick = (x: string) => {
    if (f.type !== 'multi') { onChange(x); return; }
    // Kept in the order of the list, which is the order of the ticks on the form.
    const next = chosen.includes(x) ? chosen.filter((y) => y !== x) : [...chosen, x];
    onChange(f.options!.map((o) => o.value).filter((o) => next.includes(o)).join(','));
  };
  return (
    <View style={s.field} testID={`voter-field-${f.key}`}>
      <Text style={v.label}>{label}</Text>
      {!!f.help && <Text style={v.small}>{say(f.help)}</Text>}
      {f.type === 'text' && (
        <TextInput
          testID={`voter-input-${f.key}`}
          style={[v.input, v.inputText, !!error && s.inputWrong]}
          value={value}
          onChangeText={onChange}
          accessibilityLabel={label}
          keyboardType={f.keyboard === 'number' ? 'number-pad' : f.keyboard === 'email' ? 'email-address' : 'default'}
          autoCapitalize={f.keyboard === 'email' ? 'none' : f.key.includes('epic') ? 'characters' : 'words'}
          autoCorrect={false}
          autoComplete="off"
        />
      )}
      {f.type === 'state' && <StatePicker label={label} value={value} onPick={onChange} testID={`voter-input-${f.key}`} />}
      {(f.type === 'choice' || f.type === 'multi') && f.options!.map((o) => {
        const on = chosen.includes(o.value);
        const round = f.type === 'choice';
        return (
          <Pressable
            key={o.value}
            testID={`voter-${f.key}-${o.value}`}
            accessibilityRole={round ? 'radio' : 'checkbox'}
            accessibilityState={round ? { selected: on, checked: on } : { checked: on }}
            onPress={() => pick(o.value)}
            style={(st) => [s.option, on && s.optionOn, focusRingStyle(st)]}
          >
            <Ionicons name={round ? (on ? 'radio-button-on' : 'radio-button-off') : (on ? 'checkbox' : 'square-outline')} size={20} color={c.navy} />
            <Text style={[v.body, v.flex]}>{say(o.label)}</Text>
          </Pressable>
        );
      })}
      {!!error && <Text style={v.error} testID={`voter-error-${f.key}`} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
}

export default function VoterFormScreen() {
  const say = useSay();
  const router = useRouter();
  const { user, language } = useAuth();
  const params = useLocalSearchParams<{ kind?: string; form_type?: string }>();
  // Older links carry form_type=form6 or form8.
  const kind: FormKind = KINDS.find((k) => k === params.kind) ?? (params.form_type === 'form8' ? 'move' : 'new');
  const form = FORM_OF[kind];

  const [answers, setAnswers] = useState<Answers>({});
  const [at, setAt] = useState(0);
  const [page, setPage] = useState<'ask' | 'review' | 'ready'>('ask');
  const [fromReview, setFromReview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [filled, setFilled] = useState<FilledForm | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const filledRef = useRef<FilledForm | null>(null);
  useEffect(() => () => { if (filledRef.current) forgetForm(filledRef.current); }, []);

  // The state chosen in the account, until the person picks another here.
  const homeState = INDIAN_STATES.find((x) => x.code === user?.state)?.name;
  const a: Answers = homeState && answers.state === undefined ? { ...answers, state: homeState } : answers;
  const steps = stepsFor(kind, a);
  const step = steps[Math.min(at, steps.length - 1)];

  const go = (next: typeof page, index = at) => {
    setPage(next); setAt(index); setErrors({}); setFailed('');
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const wrongIn = (index: number) => {
    const found: Record<string, string> = {};
    for (const f of shown(steps[index], a)) {
      const wrong = problemOf(f, a, new Date());
      if (wrong) found[f.key] = say(wrong.line, wrong.value);
    }
    return found;
  };

  const next = () => {
    const found = wrongIn(at);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!fromReview && at + 1 < steps.length) { go('ask', at + 1); return; }
    // A change can open new questions on another step: ask those first.
    const open = steps.findIndex((_, i) => Object.keys(wrongIn(i)).length > 0);
    if (open >= 0) { go('ask', open); return; }
    setFromReview(true);
    go('review');
  };

  const back = useCallback(() => {
    if (page === 'ready') go('review');
    else if (page === 'review') { setFromReview(false); go('ask', steps.length - 1); }
    else if (fromReview) go('review');
    else if (at > 0) go('ask', at - 1);
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/voter-roll');
  }, [page, at, fromReview, steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);

  const used = usedAnswers(kind, a);
  const make = async () => {
    setBusy(true); setFailed('');
    try {
      if (filledRef.current) await forgetForm(filledRef.current);
      const made = await makeForm(kind, used);
      filledRef.current = made;
      setFilled(made);
      go('ready');
    } catch {
      setFailed(say('We could not make the form. Check your internet and try again, or open the blank form.'));
    } finally {
      setBusy(false);
    }
  };
  const save = () => { if (filled) saveForm(filled).catch(() => setFailed(say('This phone could not save the file. Please try again.'))); };
  const early = kind === 'new' && used.dob ? qualifyingDate(used.dob, new Date()) : null;

  return (
    <SafeAreaView style={v.safe} edges={[]} testID={`voter-form-${page}`}>
      <PageTitleRow title={form === 'Form 6' ? say('Fill Form 6') : say('Fill Form 8')} onBack={back} backTestID="voter-form-back" testID="voter-form-title-row" />
      <KeyboardSafeView style={v.flex} behavior="padding" keyboardVerticalOffset={80}>
        <ScrollView ref={scroll} contentContainerStyle={v.scroll} keyboardShouldPersistTaps="handled">
          {page === 'ask' && (
            <>
              <View style={s.progress} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: steps.length, now: at + 1 }}>
                <View style={s.track}><View style={[s.done, { width: `${((at + 1) / steps.length) * 100}%` }]} /></View>
                <Text style={v.small}>{`${at + 1} / ${steps.length}`}</Text>
              </View>
              {at === 0 && !fromReview && (
                <Text style={v.body}>{say('Answer in English letters, because the form is filled in English. Your answers stay on this phone. They are not saved and not sent to us.')}</Text>
              )}
              <Card title={say(step.title)}>
                {!!step.note && <Text style={v.body}>{say(step.note)}</Text>}
                {shown(step, a).map((f) => (
                  <Question
                    key={f.key}
                    f={f}
                    a={a}
                    error={errors[f.key]}
                    onChange={(value) => {
                      setAnswers((p) => ({ ...p, [f.key]: value }));
                      if (errors[f.key]) setErrors(({ [f.key]: _gone, ...rest }) => rest);
                    }}
                  />
                ))}
              </Card>
              <MainButton label={say(fromReview ? 'Save the change' : 'Next')} onPress={next} testID="voter-next" />
            </>
          )}

          {page === 'review' && (
            <>
              <Text style={v.h2} accessibilityRole="header">{say('Check every line')}</Text>
              <Text style={v.body}>{say('This is what goes on the form. A wrong detail can delay it or get it refused.')}</Text>
              {steps.map((st, i) => (
                <Card key={st.id}>
                  <View style={s.reviewHead}>
                    <Text style={[v.cardTitle, v.flex]}>{say(st.title)}</Text>
                    <Pressable testID={`voter-change-${st.id}`} accessibilityRole="button" accessibilityLabel={`${say('Change')}: ${say(st.title)}`} hitSlop={12} onPress={() => go('ask', i)} style={focusRingStyle}>
                      <Text style={v.textBtn}>{say('Change')}</Text>
                    </Pressable>
                  </View>
                  {shown(st, a).map((f) => (
                    <View key={f.key} testID={`voter-review-${f.key}`}>
                      <Text style={v.small}>{say(f.label)}</Text>
                      <Text style={v.label}>{used[f.key] ? readable(f, used, say) : say('Left empty')}</Text>
                    </View>
                  ))}
                </Card>
              ))}
              {early && !early.adult && (
                <Card title={say('You are not 18 yet')} testID="voter-early">
                  <Text style={v.body}>
                    {say('You can apply now. Your name can be added from {0}, the first counting date after you turn 18.', longDate(`${early.from.getFullYear()}-${early.from.getMonth() + 1}-${early.from.getDate()}`, language.code))}
                  </Text>
                </Card>
              )}
              {!!failed && <Text style={v.error} testID="voter-failed">{failed}</Text>}
              {busy ? <ActivityIndicator color={c.navy} /> : <MainButton label={say('Everything is right: make my form')} onPress={make} testID="voter-make" />}
            </>
          )}

          {page === 'ready' && filled && (
            <>
              <Card title={say('Your form is filled, but not filed')} testID="voter-ready">
                <Text style={v.body}>{say('This is a draft on the official form. It counts only after you sign it and hand it in.')}</Text>
                <MainButton label={say(Platform.OS === 'web' ? 'Download the form' : 'Save, print or share the form')} onPress={save} testID="voter-save" />
                {Platform.OS === 'web' && <LinkButton label={say('Open it to read or print')} onPress={() => { window.open(filled.uri, '_blank'); }} testID="voter-open" />}
                {!!failed && <Text style={v.error}>{failed}</Text>}
              </Card>
              <Card title={say('1. Finish it by hand')} testID="voter-by-hand"><List items={byHand(kind, used).map((x) => say(x))} /></Card>
              <Card title={say('2. Add these papers')} testID="voter-papers">
                <List items={papers(kind, used).map((x) => say(x))} />
                {hasCopies(kind, used) && <Text style={v.small}>{say('Sign each copy yourself.')}</Text>}
              </Card>
              <Card title={say('3. Read before you sign')} testID="voter-signing">
                <Text style={v.body}>{say('With your signature you say:')}</Text>
                <List items={signingMeans(kind).map((x) => say(x))} />
              </Card>
              <Card title={say('4. Hand it in')} testID="voter-hand-in">
                <List items={whereToGive(kind).map((x) => say(x))} />
                {(kind === 'new' || kind === 'move') && (
                  <>
                    <Text style={v.body}>{say('During a special revision (SIR) the officer may also ask for a Declaration Form, if you are a new voter or come from another state.')}</Text>
                    <LinkButton label={say('Open the Declaration Form')} onPress={() => openStaticPage(LINKS.declaration)} testID="voter-declaration" />
                  </>
                )}
                <LinkButton label={say('I already applied: follow my application')} onPress={() => openStaticPage(LINKS.track)} testID="voter-ready-track" />
                <Dial number="1950" say={say} />
              </Card>
              <OwnFormNote />
              <Text style={v.small}>{say('When you leave this page, your answers are gone. Save the form first.')}</Text>
              <LinkButton label={say('Back to Voter help')} icon="chevron-forward" onPress={() => router.replace('/(tabs)/voter-roll')} testID="voter-finish" />
            </>
          )}
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  field: { gap: 6, marginTop: 4 },
  inputWrong: { borderColor: c.error },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  optionOn: { borderColor: c.navy, backgroundColor: c.navySoft },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.lines, overflow: 'hidden' },
  done: { height: 6, borderRadius: 3, backgroundColor: c.navy },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
