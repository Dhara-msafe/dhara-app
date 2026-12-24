/**
 * The look of the missing person screens: the app's plain cream page, with
 * liquid glass only on cards, buttons, boxes and the bar at the bottom.
 * The glass is GlassFill, the same as My files. The flat colours set on each
 * surface here are what a weak phone shows instead.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardSafeView } from '@/src/components/KeyboardSafeView';
import { focusRingStyle } from '../a11yFocus';
import { openExternal } from '../outbound';
import { theme } from '../theme';
import { GlassFill, type GlassTone } from '../ui/GlassFill';
import { PageTitleRow } from '../ui/PageTitleRow';
import { SafeAreaView } from '../ui/SafeAreaView';
import { formatDate, monthGrid, parseDate } from './model';
import type { Say } from './words';
import type { VoiceTyping } from './useVoiceTyping';

const c = theme.colors;
export type IconName = keyof typeof Ionicons.glyphMap;
/** Under every clear glass surface: its flat colour, fine edge and soft lift. */
const glass: ViewStyle = {
  backgroundColor: '#FFFDF8', borderWidth: 1, borderColor: 'rgba(8,43,79,0.14)',
  shadowColor: '#0B1D3A', shadowOpacity: 0.11, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2,
};

/** A whole page: title in the shared bar, scrolling content, buttons at the bottom. */
export function Page({ title, onBack, backTestID, testID, children, footer, alert, scrollEnabled = true }: {
  title: string; onBack: () => void; backTestID: string; testID: string; children: React.ReactNode;
  footer?: React.ReactNode; scrollEnabled?: boolean;
  /** What stopped the button from working. Sits right above it, so it is always seen. */
  alert?: React.ReactNode;
}) {
  return (
    <SafeAreaView testID={testID} style={s.safe} edges={['bottom']}>
      <PageTitleRow title={title} onBack={onBack} backTestID={backTestID} testID={`${testID}-title-row`} />
      <KeyboardSafeView style={s.flex} behavior="padding">
        <ScrollView scrollEnabled={scrollEnabled} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.column}>{children}</View>
        </ScrollView>
        {!!footer && <View style={s.footerWrap}>{alert}<View style={[glass, s.footer]}><GlassFill radius={28} />{footer}</View></View>}
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

export const Card = ({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) =>
  <View testID={testID} style={[glass, s.card, style]}><GlassFill radius={20} />{children}</View>;
export const H1 = ({ children, testID }: { children: React.ReactNode; testID?: string }) => <Text testID={testID} accessibilityRole="header" style={s.h1}>{children}</Text>;
export const H2 = ({ children }: { children: React.ReactNode }) => <Text accessibilityRole="header" style={s.h2}>{children}</Text>;
export const Body = ({ children, testID }: { children: React.ReactNode; testID?: string }) => <Text testID={testID} style={s.body}>{children}</Text>;
export const Notice = ({ children, testID }: { children: React.ReactNode; testID?: string }) =>
  <View style={s.notice} accessibilityRole="alert"><GlassFill radius={14} tone="sand" /><Text testID={testID} style={s.noticeText}>{children}</Text></View>;

/** A red warning. */
export const Warn = ({ children, testID }: { children: React.ReactNode; testID?: string }) =>
  <View testID={testID} style={s.warn}><GlassFill radius={18} tone="rose" />{children}</View>;
/** A small navy glass tile behind an icon. */
export const IconTile = ({ name }: { name: IconName }) =>
  <View style={s.tile}><GlassFill radius={13} tone="navy" /><Ionicons name={name} size={20} color="#FFFFFF" /></View>;

export type BtnKind = 'navy' | 'light' | 'red' | 'green';
const BTN_TONE: Record<BtnKind, GlassTone> = { navy: 'navy', light: 'clear', red: 'red', green: 'green' };
export function Btn({ label, onPress, kind = 'navy', icon, disabled = false, busy = false, testID, grow = false }: {
  label: string; onPress: () => void; kind?: BtnKind; icon?: IconName; disabled?: boolean; busy?: boolean; testID: string; grow?: boolean;
}) {
  const ink = kind === 'light' ? c.navy : '#FFFFFF';
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy} onPress={onPress}
      style={(st) => [s.btn, kind === 'light' ? glass : { backgroundColor: kind === 'red' ? c.error : kind === 'green' ? c.success : c.navy },
        grow && s.flex, (disabled || st.pressed) && s.dim, focusRingStyle(st)]}>
      <GlassFill radius={24} tone={BTN_TONE[kind]} />
      {busy ? <ActivityIndicator color={ink} /> : <>
        {!!icon && <Ionicons name={icon} size={19} color={ink} />}
        <Text style={[s.btnText, { color: ink }]}>{label}</Text>
      </>}
    </Pressable>
  );
}

/** A row that opens another page. */
export function LinkRow({ title, sub, onPress, testID, icon }: { title: string; sub?: string; onPress: () => void; testID: string; icon?: IconName }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={sub ? `${title}. ${sub}` : title} onPress={onPress}
      style={(st) => [glass, s.link, st.pressed && s.dim, focusRingStyle(st)]}>
      <GlassFill radius={20} />
      {!!icon && <IconTile name={icon} />}
      <View style={s.flex}><Text style={s.h2}>{title}</Text>{!!sub && <Text style={s.body}>{sub}</Text>}</View>
      <Ionicons name="chevron-forward" size={20} color={c.navy} />
    </Pressable>
  );
}

export function CallBtn({ number, label, red = false }: { number: string; label: string; red?: boolean }) {
  return (
    <Pressable testID={`missing-call-${number}`} accessibilityRole="button" accessibilityLabel={`${number}, ${label}`}
      onPress={() => { openExternal(`tel:${number}`).catch(() => {}); }}
      style={(st) => [s.call, { backgroundColor: red ? c.error : c.navy }, st.pressed && s.dim, focusRingStyle(st)]}>
      <GlassFill radius={20} tone={red ? 'red' : 'navy'} />
      <Ionicons name="call" size={20} color="#FFFFFF" />
      <View style={s.flex}><Text style={s.callNumber}>{number}</Text><Text style={s.callLabel}>{label}</Text></View>
    </Pressable>
  );
}

export function Tick({ label, on, onPress, testID, disabled }: { label: string; on: boolean; onPress: () => void; testID: string; disabled?: boolean }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on, disabled }} aria-checked={on}
      disabled={disabled} onPress={onPress} style={(st) => [s.tick, focusRingStyle(st)]}>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={c.navy} />
      <Text style={s.tickText}>{label}</Text>
    </Pressable>
  );
}

export const Steps = ({ items }: { items: string[] }) => <View style={s.steps}>{items.map((item, i) => (
  <View key={item} style={s.step}><View style={s.stepNo}><GlassFill radius={12} tone="gold" /><Text style={s.stepNoText}>{i + 1}</Text></View><Text style={s.stepText}>{item}</Text></View>
))}</View>;

export function Choices({ label, options, value, onPick, say, testID, bad }: {
  label?: string; options: readonly string[]; value: readonly string[]; onPick: (option: string) => void; say: Say; testID: string; bad?: boolean;
}) {
  return (
    <View testID={testID}>
      {!!label && <Text style={[s.label, bad && s.labelBad]}>{label}</Text>}
      <View style={s.chips}>{options.map((o) => {
        const on = value.includes(o);
        return (
          <Pressable key={o} testID={`${testID}-${o.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on}
            onPress={() => onPick(o)} style={(st) => [glass, s.chip, on && s.chipOn, focusRingStyle(st)]}>
            <GlassFill radius={22} tone={on ? 'navy' : 'clear'} />
            <Text style={[s.chipText, on && s.chipTextOn]}>{say(o)}</Text>
          </Pressable>
        );
      })}</View>
    </View>
  );
}

export function TextBox({ id, label, value, onChange, voice, say, hint, number = false, long = false, bad = false, onSubmit }: {
  id: string; label: string; value: string; onChange: (v: string) => void; voice?: VoiceTyping; say: Say;
  hint?: string; number?: boolean; long?: boolean; bad?: boolean; onSubmit?: () => void;
}) {
  // The words arrive after the recording ends; add them to what is there then.
  const now = useRef(value);
  useEffect(() => { now.current = value; }, [value]);
  const listening = voice?.listening === id;
  return (
    <View>
      <Text style={[s.label, bad && s.labelBad]}>{label}</Text>
      <View style={[glass, s.box, long && s.boxLong, bad && s.boxBad, listening && s.boxOn]}>
        <GlassFill radius={16} />
        <TextInput testID={`missing-field-${id}`} accessibilityLabel={label} value={value} onChangeText={onChange} style={[s.input, long && s.inputLong]}
          multiline={long} placeholder={hint} placeholderTextColor={c.muted} keyboardType={number ? 'phone-pad' : 'default'}
          maxLength={long ? 2000 : 300} onSubmitEditing={onSubmit} returnKeyType={onSubmit ? 'search' : 'default'} />
        {!!voice && !number && (
          <Pressable testID={`missing-mic-${id}`} accessibilityRole="button" accessibilityLabel={`${say(listening ? 'Stop and write it' : 'Speak')}: ${label}`}
            onPress={() => voice.toggle(id, (words) => onChange(now.current ? `${now.current.trim()} ${words}` : words))}
            style={(st) => [s.mic, long && s.micLong, listening && s.micOn, focusRingStyle(st)]}>
            {voice.working === id ? <ActivityIndicator size="small" color={c.navy} />
              : <Ionicons name={listening ? 'stop' : 'mic'} size={20} color={listening ? '#FFFFFF' : c.navy} />}
          </Pressable>
        )}
      </View>
      {listening && <Text style={s.listening}>{say('Listening. Tap the square when you finish.')}</Text>}
    </View>
  );
}

/** Today, Yesterday, or a small calendar. Days that have not come yet cannot be picked. */
export function DateBox({ id, label, value, onChange, say, bad }: {
  id: string; label: string; value: string; onChange: (v: string) => void; say: Say; bad?: boolean;
}) {
  const now = new Date();
  const today = formatDate(now);
  const yesterday = formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const picked = parseDate(value);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ y: (picked ?? now).getFullYear(), m: (picked ?? now).getMonth() });
  const weeks = useMemo(() => monthGrid(view.y, view.m), [view]);
  const move = (by: number) => setView((v) => { const d = new Date(v.y, v.m + by, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const latest = view.y === now.getFullYear() && view.m === now.getMonth();
  const other = !!value && value !== today && value !== yesterday;
  const chip = (key: string, text: string, on: boolean, press: () => void) => (
    <Pressable key={key} testID={`missing-date-${id}-${key}`} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} onPress={press}
      style={(st) => [glass, s.chip, on && s.chipOn, focusRingStyle(st)]}><GlassFill radius={22} tone={on ? 'navy' : 'clear'} /><Text style={[s.chipText, on && s.chipTextOn]}>{text}</Text></Pressable>
  );
  return (
    <View>
      <Text style={[s.label, bad && s.labelBad]}>{label}</Text>
      <View style={s.chips}>
        {chip('today', say('Today'), value === today, () => { onChange(today); setOpen(false); })}
        {chip('yesterday', say('Yesterday'), value === yesterday, () => { onChange(yesterday); setOpen(false); })}
        {chip('pick', other ? value : say('Pick a date'), other, () => setOpen((o) => !o))}
      </View>
      {open && (
        <View testID={`missing-calendar-${id}`} style={[glass, s.card, s.calendar]}>
          <GlassFill radius={20} />
          <View style={s.calHead}>
            <Pressable testID={`missing-calendar-${id}-prev`} accessibilityRole="button" accessibilityLabel={say('Month before')} onPress={() => move(-1)} style={s.calMove}><Ionicons name="chevron-back" size={20} color={c.navy} /></Pressable>
            <Text style={s.h2}>{`${String(view.m + 1).padStart(2, '0')} / ${view.y}`}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={say('Month after')} disabled={latest} onPress={() => move(1)} style={[s.calMove, latest && s.dim]}><Ionicons name="chevron-forward" size={20} color={c.navy} /></Pressable>
          </View>
          {weeks.map((week, i) => <View key={i} style={s.week}>{week.map((d, j) => {
            const date = d ? new Date(view.y, view.m, d) : null;
            const future = !!date && date > now;
            const on = !!date && formatDate(date) === value;
            return d && date ? (
              <Pressable key={j} testID={`missing-day-${d}`} accessibilityRole="button" accessibilityLabel={formatDate(date)} accessibilityState={{ selected: on, disabled: future }} disabled={future}
                onPress={() => { onChange(formatDate(date)); setOpen(false); }} style={[s.day, on && s.chipOn, future && s.dayOff]}>
                <Text style={[s.chipText, on && s.chipTextOn]}>{d}</Text>
              </Pressable>
            ) : <View key={j} style={s.day} />;
          })}</View>)}
        </View>
      )}
    </View>
  );
}

export function Progress({ text, part }: { text: string; part: number }) {
  return (
    <View style={s.progress} accessibilityRole="progressbar" accessibilityLabel={text}>
      <View style={s.track}><View style={[s.fill, { width: `${Math.round(part * 100)}%` }]} /></View>
      <Text style={s.progressText}>{text}</Text>
    </View>
  );
}

/** Loading, and "please sign in", shown in place of a page's content. */
export function Gate({ loading, signedIn, say, children }: { loading: boolean; signedIn: boolean; say: Say; children: React.ReactNode }) {
  const router = useRouter();
  if (!signedIn) {
    return <Card>
      <H2>{say('Please sign in first')}</H2>
      <Body>{say('Your answers are saved for your account on this device. In danger, call 112 now.')}</Body>
      <Btn testID="missing-login" label={say('Sign in')} onPress={() => router.push('/login')} />
    </Card>;
  }
  if (loading) return <ActivityIndicator testID="missing-loading" size="large" color={c.navy} style={s.loading} />;
  return <>{children}</>;
}

export const ui = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flex: { flex: 1 },
  warnText: { color: '#94191E', fontFamily: 'InterSemiBold', fontSize: 15, lineHeight: 21 },
  small: { color: c.muted, fontFamily: 'Inter', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  answer: { gap: 1, paddingVertical: 5 },
  answerLabel: { color: c.muted, fontFamily: 'Inter', fontSize: 13, lineHeight: 18 },
  answerValue: { color: c.ink, fontFamily: 'InterMedium', fontSize: 15, lineHeight: 21 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  change: { minHeight: 44, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  changeText: { color: c.info, fontFamily: 'InterBold', fontSize: 15 },
});

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 14 },
  footerWrap: { gap: 8, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, width: '100%', maxWidth: 664, alignSelf: 'center' },
  footer: { flexDirection: 'row', gap: 8, padding: 8, borderRadius: 28 },
  card: { borderRadius: 20, padding: 14, gap: 10 },
  h1: { color: c.navy, fontFamily: 'InterExtraBold', fontSize: 24, lineHeight: 30, letterSpacing: -0.4 },
  h2: { color: c.navy, fontFamily: 'InterBold', fontSize: 16, lineHeight: 22 },
  body: { color: '#44566A', fontFamily: 'Inter', fontSize: 15, lineHeight: 21 },
  notice: { backgroundColor: c.goldMuted, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: 'rgba(200,150,50,0.3)' },
  warn: { backgroundColor: '#FFECEC', borderRadius: 18, padding: 14, gap: 10, borderWidth: 1, borderColor: '#F3C4C4' },
  tile: { width: 38, height: 38, borderRadius: 13, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  noticeText: { color: c.ink, fontFamily: 'InterMedium', fontSize: 15, lineHeight: 21 },
  btn: { minHeight: 50, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnText: { fontFamily: 'InterBold', fontSize: 16, textAlign: 'center', flexShrink: 1 },
  dim: { opacity: 0.5 },
  link: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 13, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  call: { flexGrow: 1, flexBasis: 150, minHeight: 60, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  callNumber: { color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 22, lineHeight: 27 },
  callLabel: { color: '#FFFFFF', fontFamily: 'Inter', fontSize: 13, lineHeight: 17 },
  tick: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  tickText: { flex: 1, color: c.ink, fontFamily: 'Inter', fontSize: 15, lineHeight: 21 },
  steps: { gap: 10 }, step: { flexDirection: 'row', gap: 10 },
  stepNo: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  stepNoText: { color: c.navy, fontFamily: 'InterExtraBold', fontSize: 13 },
  stepText: { flex: 1, color: c.ink, fontFamily: 'Inter', fontSize: 15, lineHeight: 22 },
  label: { color: c.navy, fontFamily: 'InterSemiBold', fontSize: 15, lineHeight: 20, marginBottom: 7 },
  labelBad: { color: c.error },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 15, justifyContent: 'center' },
  chipOn: { backgroundColor: c.navy, borderColor: c.navy },
  chipText: { color: c.navy, fontFamily: 'InterMedium', fontSize: 15 },
  chipTextOn: { color: '#FFFFFF' },
  box: { minHeight: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 4 },
  boxLong: { alignItems: 'flex-end', paddingRight: 6, paddingBottom: 6 },
  boxBad: { borderColor: c.error, borderWidth: 1.5 },
  boxOn: { borderColor: c.gold, borderWidth: 1.5 },
  // zIndex keeps the typed words above the glass on the web.
  input: { position: 'relative', zIndex: 1, flex: 1, minWidth: 0, minHeight: 48, color: c.ink, fontFamily: 'Inter', fontSize: 16, paddingVertical: 10, ...Platform.select({ web: { outlineStyle: 'none' } as object, default: {} }) },
  inputLong: { minHeight: 104, textAlignVertical: 'top' },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  micLong: { backgroundColor: c.goldSoft },
  micOn: { backgroundColor: c.error },
  listening: { color: c.error, fontFamily: 'InterMedium', fontSize: 14, marginTop: 6 },
  calendar: { marginTop: 10, gap: 4 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calMove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  day: { flex: 1, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dayOff: { opacity: 0.3 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: c.gold },
  progressText: { color: '#44566A', fontFamily: 'InterMedium', fontSize: 14 },
  loading: { marginTop: 60 },
});
