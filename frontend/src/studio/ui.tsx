/** The few building blocks every Advocate Studio screen is made of. */
import React, { useId, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/src/theme';
import { ADVOCATE_MODE_ENABLED } from '@/src/advocateMode/flags';
import { useAdvocateProfile } from '@/src/advocateMode/useAdvocateProfile';
import { KeyboardSafeView } from '@/src/components/KeyboardSafeView';
import { ScreenHeader } from '@/src/notetaker/ui';
import { fromIso, toIso } from './dates';
import { MicButton, VoiceProvider, VoiceStatus } from './voice';

const c = theme.colors;
const f = theme.fonts;

/** Shows its children to a registered advocate only (B-97, B-121). */
export function AdvocateOnly({ children }: { children: React.ReactNode }) {
  if (!ADVOCATE_MODE_ENABLED) return <Redirect href="/(tabs)/home" />;
  return <AdvocateGate>{children}</AdvocateGate>;
}

function AdvocateGate({ children }: { children: React.ReactNode }) {
  const advocateGate = useAdvocateProfile();
  if (advocateGate.status === 'none') return <Redirect href="/(tabs)/home" />;
  if (advocateGate.status === 'loading') return null;
  return <>{children}</>;
}

export function Screen({ title, subtitle, error, onBack, children }: {
  title: string; subtitle?: string; error?: string | null; onBack?: () => void; children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <VoiceProvider>
    <KeyboardSafeView style={[s.root, { paddingTop: insets.top }]}>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} />
      <VoiceStatus />
      {error ? (
        <View style={s.errorBar} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={18} color={c.error} />
          <Text style={s.errorText}>{error}</Text>
        </View>
      ) : null}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 96 }]}>
        {children}
      </ScrollView>
    </KeyboardSafeView>
    </VoiceProvider>
  );
}

export const Loading = () => <View style={s.loading}><ActivityIndicator color={c.navy} size="large" /></View>;

export function Card({ title, right, children, testID }: { title?: string; right?: React.ReactNode; children?: React.ReactNode; testID?: string }) {
  return (
    <View style={s.card} testID={testID}>
      {title ? <View style={s.cardHead}><Text style={s.cardTitle} accessibilityRole="header">{title}</Text>{right}</View> : null}
      {children}
    </View>
  );
}

type Tone = 'info' | 'warn' | 'good' | 'bad' | 'plain';
const TONE: Record<Tone, { bg: string; fg: string }> = {
  info: { bg: c.navySoft, fg: c.primaryMid }, warn: { bg: c.warnBg, fg: c.darkGold }, good: { bg: c.successBg, fg: c.success },
  bad: { bg: c.dangerBg, fg: c.softRedText }, plain: { bg: c.surfaceSecondary, fg: c.ink },
};

export function Pill({ tone = 'plain', children }: { tone?: Tone; children: React.ReactNode }) {
  return <View style={[s.pill, { backgroundColor: TONE[tone].bg }]}><Text style={[s.pillText, { color: TONE[tone].fg }]}>{children}</Text></View>;
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  return <View style={[s.notice, { backgroundColor: TONE[tone].bg }]}><Text style={[s.noticeText, { color: TONE[tone].fg }]}>{children}</Text></View>;
}

export const P = ({ children, muted, bold }: { children: React.ReactNode; muted?: boolean; bold?: boolean }) => (
  <Text style={[s.p, muted && s.muted, bold && s.bold]}>{children}</Text>
);

export function Bullets({ items }: { items: string[] }) {
  return <View style={{ gap: 6 }}>{items.map((t) => <View key={t} style={s.bullet}><Text style={s.p}>•</Text><Text style={[s.p, { flex: 1 }]}>{t}</Text></View>)}</View>;
}

export function Btn({ title, onPress, kind = 'main', busy, disabled, testID, label }: {
  title: string; onPress: () => void; kind?: 'main' | 'plain' | 'link' | 'danger'; busy?: boolean; disabled?: boolean; testID?: string; label?: string;
}) {
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress} disabled={off} testID={testID} accessibilityRole="button" accessibilityLabel={label || title}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [s.btn, kind === 'main' && s.btnMain, kind === 'plain' && s.btnPlain, (kind === 'link' || kind === 'danger') && s.btnLink, off && { opacity: 0.45 }, pressed && { opacity: 0.75 }]}
    >
      <Text style={[s.btnText, kind === 'main' && { color: '#fff' }, kind === 'danger' && { color: c.error }]}>{title}</Text>
    </Pressable>
  );
}

export const Row = ({ children }: { children: React.ReactNode }) => <View style={s.row}>{children}</View>;

export function Field({ label, hint, multiline, tall, ...rest }: { label: string; hint?: string; tall?: boolean } & TextInputProps) {
  const id = useId();
  // Words arrive a moment after speaking, so add them to what is in the box by then.
  const now = useRef(rest);
  now.current = rest;
  const add = (words: string) => {
    const { value = '', maxLength, onChangeText } = now.current;
    const text = value.trim() ? `${value.trimEnd()} ${words}` : words;
    onChangeText?.(maxLength ? text.slice(0, maxLength) : text);
  };
  // Dates, emails and links are safer typed.
  const speakable = rest.editable !== false && !!rest.onChangeText && !rest.inputMode && !rest.keyboardType;
  return (
    <View style={{ gap: 5 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.inputRow}>
        <TextInput
          accessibilityLabel={label} placeholderTextColor={c.muted} multiline={multiline}
          style={[s.input, multiline && s.inputTall, tall && s.inputPage]} {...rest}
        />
        {speakable ? <MicButton id={id} label={label} onText={add} /> : null}
      </View>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

/** A date typed as day/month/year. `value` and `onChange` use year-month-day;
 *  while what is typed is not a real date, `onChange` gets undefined. */
export function DateField({ label, value, onChange, hint, editable }: {
  label: string; value: string | null | undefined; onChange: (iso: string | null | undefined) => void; hint?: string; editable?: boolean;
}) {
  const [text, setText] = useState(fromIso(value));
  const wrong = !!text.trim() && !toIso(text);
  return (
    <Field
      label={label} value={text} editable={editable} placeholder="DD/MM/YYYY" inputMode="numeric" keyboardType="numbers-and-punctuation" maxLength={10}
      hint={wrong ? 'Type a real date, such as 15/11/2026.' : hint}
      onChangeText={(t) => { setText(t); onChange(t.trim() ? toIso(t) ?? undefined : null); }}
    />
  );
}

export function Choice<T extends string>({ label, options, value, onChange, disabled }: {
  label?: string; options: readonly { value: T; label: string }[]; value: T | null | undefined; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} disabled={disabled} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityLabel={o.label}
              accessibilityState={{ checked: on, disabled }} aria-checked={on} style={[s.chip, on && s.chipOn]}>
              <Text style={[s.chipText, on && { color: '#fff' }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Tick({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable style={[s.tick, disabled && { opacity: 0.5 }]} disabled={disabled} onPress={() => onChange(!value)} accessibilityRole="checkbox"
      accessibilityLabel={label} accessibilityState={{ checked: value, disabled }} aria-checked={value}>
      <Ionicons name={value ? 'checkbox' : 'square-outline'} size={24} color={c.navy} />
      <Text style={[s.p, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

export function Quote({ where, children }: { where?: string; children: React.ReactNode }) {
  return <View style={s.quote}>{where ? <Text style={s.hint}>{where}</Text> : null}<Text style={s.quoteText} selectable>{children}</Text></View>;
}

export function LinkRow({ icon, title, sub, right, onPress, testID }: {
  icon?: React.ComponentProps<typeof Ionicons>['name']; title: string; sub?: string; right?: React.ReactNode; onPress: () => void; testID?: string;
}) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={sub ? `${title}. ${sub}` : title}
      style={({ pressed }) => [s.linkRow, pressed && { opacity: 0.7 }]}>
      {icon ? <Ionicons name={icon} size={22} color={c.navy} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={s.linkTitle}>{title}</Text>
        {sub ? <Text style={s.hint}>{sub}</Text> : null}
      </View>
      {right ? <View style={{ alignSelf: 'center' }}>{right}</View> : null}
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 860, alignSelf: 'center' },
  loading: { padding: 60, alignItems: 'center' },
  errorBar: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: c.dangerBg, paddingHorizontal: 16, paddingVertical: 12 },
  errorText: { flex: 1, fontFamily: f.bodyMedium, fontSize: 13, lineHeight: 18, color: c.softRedText },
  card: { backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 16, gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  cardTitle: { fontFamily: f.bodySemiBold, fontSize: 15, color: c.navy, flexShrink: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  pillText: { fontFamily: f.bodySemiBold, fontSize: 12 },
  notice: { borderRadius: 10, padding: 12 },
  noticeText: { fontFamily: f.body, fontSize: 13, lineHeight: 19 },
  p: { fontFamily: f.body, fontSize: 14, lineHeight: 20, color: c.ink },
  muted: { color: c.muted }, bold: { fontFamily: f.bodySemiBold },
  bullet: { flexDirection: 'row', gap: 8 },
  btn: { minHeight: 44, borderRadius: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnMain: { backgroundColor: c.navy }, btnPlain: { borderWidth: 1.5, borderColor: c.outlineBorder, backgroundColor: c.surface },
  btnLink: { paddingHorizontal: 6 },
  btnText: { fontFamily: f.bodySemiBold, fontSize: 14, color: c.navy },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  label: { fontFamily: f.bodyMedium, fontSize: 13, color: c.ink },
  hint: { fontFamily: f.body, fontSize: 12, lineHeight: 17, color: c.muted },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  input: { flex: 1, minWidth: 0, borderWidth: 1.5, borderColor: c.fieldBorder, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontFamily: f.body, fontSize: 14, color: c.ink, backgroundColor: c.surface },
  inputTall: { minHeight: 92, textAlignVertical: 'top' },
  inputPage: { minHeight: 520, lineHeight: 21 },
  chip: { minHeight: 40, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1.5, borderColor: c.outlineBorder, backgroundColor: c.surface },
  chipOn: { backgroundColor: c.navy, borderColor: c.navy },
  chipText: { fontFamily: f.bodyMedium, fontSize: 13, color: c.navy },
  tick: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 44 },
  quote: { borderLeftWidth: 3, borderLeftColor: c.gold, backgroundColor: c.surfaceSecondary, padding: 12, borderRadius: 6, gap: 4 },
  quoteText: { fontFamily: f.body, fontSize: 14, lineHeight: 21, color: c.ink },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 6 },
  linkTitle: { fontFamily: f.bodySemiBold, fontSize: 14, color: c.navy },
});
