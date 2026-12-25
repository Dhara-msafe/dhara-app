/**
 * Visitor help: the parts every visitor screen is built from.
 * Nothing here opens a pop-up: Alert shows nothing in a browser, so every
 * message is written on the screen, in the visitor's language.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { shouldDispatch } from '@/src/outbound';
import { openPhone } from '@/src/women/helpActions';
import { hasVoice, playVoice, primeVoice, stopVoice } from '@/src/visitor/speakForMe';
import { langName, officerPhrase, type PhraseId, type WordKey, type Words } from '@/src/visitor/words';

const C = theme.colors;
type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Arabic reads from the right. */
export const readingDirection = (t: Words) => ({ direction: t.rtl ? 'rtl' : 'ltr' } as const);

export function VisitorLoading() {
  return (
    <SafeAreaView style={s.loading}>
      <ActivityIndicator size="large" color={C.primary} />
    </SafeAreaView>
  );
}

/** Page frame: translated title, scrolling content, the short note at the end. */
export function VisitorPage({ t, title, children }: { t: Words; title: WordKey; children: React.ReactNode }) {
  useEffect(() => stopVoice, []);
  return (
    <SafeAreaView style={[s.safe, readingDirection(t)]} edges={['bottom']}>
      <Stack.Screen options={{ title: t(title) }} />
      <ScrollView contentContainerStyle={s.content}>
        {children}
        <Text style={s.foot}>{t('foot')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Banner({ icon, title, sub, color }: { icon: IconName; title: string; sub: string; color: string }) {
  return (
    <View style={[s.banner, { backgroundColor: color }]}>
      <Ionicons name={icon} size={34} color="#fff" />
      <View style={s.flex}>
        <Text style={s.bannerTitle}>{title}</Text>
        <Text style={s.bannerSub}>{sub}</Text>
      </View>
    </View>
  );
}

export function Step({ n, title, children, color = C.primary }: {
  n: number; title: string; children: React.ReactNode; color?: string;
}) {
  return (
    <View style={s.card}>
      <View style={s.stepRow}>
        <View style={[s.stepNum, { backgroundColor: color }]}><Text style={s.stepNumText}>{n}</Text></View>
        <Text style={s.stepTitle} accessibilityRole="header">{title}</Text>
      </View>
      {children}
    </View>
  );
}

/** A card with a title, for things to know rather than steps to do. */
export function Card({ title, icon, color, children }: {
  title: string; icon: IconName; color: string; children: React.ReactNode;
}) {
  return (
    <View style={s.card}>
      <View style={s.stepRow}>
        <Ionicons name={icon} size={20} color={color} />
        <Text style={s.stepTitle} accessibilityRole="header">{title}</Text>
      </View>
      {children}
    </View>
  );
}

export const Body = ({ children, strong }: { children: React.ReactNode; strong?: boolean }) => (
  <Text style={[s.body, strong && s.bodyStrong]}>{children}</Text>
);

export const Small = ({ children }: { children: React.ReactNode }) => <Text style={s.small}>{children}</Text>;

export function Btn({ label, icon, onPress, color = C.primary, textColor = '#fff', busy, testID }: {
  label: string; icon: IconName; onPress: () => void; color?: string; textColor?: string; busy?: boolean; testID?: string;
}) {
  return (
    <Pressable
      style={({ pressed }) => [s.btn, { backgroundColor: color }, pressed && s.pressed]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      testID={testID}
    >
      {busy ? <ActivityIndicator size="small" color={textColor} /> : <Ionicons name={icon} size={18} color={textColor} />}
      <Text style={[s.btnText, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A number to call. Where the dialler can open (the phone app) this is a
 * button that opens it; the person still presses call. Anywhere else it is a
 * plain "Dial 112 from any phone" note, never a button that does nothing.
 */
export function Dial({ t, number, note, testID }: { t: Words; number: string; note?: string; testID?: string }) {
  const [opened, setOpened] = useState(false);
  const real = shouldDispatch('dialler');
  return (
    <View>
      {real && (
        <Btn
          label={t('dialApp', number)}
          icon="call"
          color={C.error}
          testID={testID}
          onPress={() => { openPhone(number); setOpened(true); }}
        />
      )}
      {(!real || opened) && (
        <View style={s.dial} accessibilityLiveRegion="polite" testID="visitor-dial-note">
          <Ionicons name="call" size={20} color={C.error} />
          <View style={s.flex}>
            <Text style={s.dialText} selectable>{t('dialWeb', number)}</Text>
            {!!note && <Text style={s.dialNote}>{note}</Text>}
          </View>
        </View>
      )}
    </View>
  );
}

/** A ready line for the officer, in the language of the state, with its meaning. */
export function SpeakForMe({ t, phrase, lang }: { t: Words; phrase: PhraseId; lang: string }) {
  const { token } = useAuth();
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const voiced = hasVoice(lang);

  const play = async () => {
    primeVoice();
    setFailed(false);
    setPlaying(true);
    const voice = voiced ? lang : 'hi';
    // "fixed_screen": a fixed safety line never uses up a free question.
    const ok = await playVoice(officerPhrase(phrase, voice), voice, token, 'fixed_screen');
    setPlaying(false);
    setFailed(!ok);
  };

  return (
    <View>
      <Text style={s.speakLabel}>{t('speak', langName(t, lang))}</Text>
      <View style={s.speakBox}>
        <Text style={[s.speakText, { writingDirection: lang === 'ur' ? 'rtl' : 'ltr' }]} selectable>{officerPhrase(phrase, lang)}</Text>
        {lang !== t.code && <Text style={s.means}>{`${t('means')} ${t(`ph_${phrase}`)}`}</Text>}
      </View>
      {!voiced && <Small>{t('noVoice')}</Small>}
      <Btn
        label={playing ? t('playing') : t(voiced ? 'play' : 'playHi')}
        icon="volume-high-outline"
        busy={playing}
        onPress={play}
        testID={`visitor-play-${phrase}`}
      />
      {failed && <Text style={s.failed} accessibilityLiveRegion="polite">{t('voiceFail')}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: C.background },
  safe: { flex: 1, backgroundColor: C.background },
  content: { padding: 16, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0 },
  foot: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: C.onSurfaceSecondary, textAlign: 'center', marginTop: 6 },
  pressed: { opacity: 0.8 },

  banner: { borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  bannerTitle: { fontSize: 16, fontFamily: 'InterExtraBold', color: '#fff' },
  bannerSub: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: '#fff', marginTop: 3 },

  card: { backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.divider },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: '#fff', fontFamily: 'InterExtraBold', fontSize: 13 },
  stepTitle: { flex: 1, fontSize: 15, fontFamily: 'InterBold', color: C.onSurface },
  body: { fontFamily: 'Inter', fontSize: 13, lineHeight: 19, color: C.onSurfaceSecondary, marginTop: 8 },
  bodyStrong: { fontFamily: 'InterBold', color: C.error },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: C.onSurfaceSecondary, marginTop: 8 },

  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 10, minHeight: 48, paddingVertical: 12, paddingHorizontal: 12, marginTop: 10,
  },
  btnText: { fontSize: 14, fontFamily: 'InterBold', flexShrink: 1, textAlign: 'center' },

  dial: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, borderRadius: 12,
    paddingVertical: 12, paddingHorizontal: 14, backgroundColor: '#FDF0EE', borderWidth: 1.5, borderColor: '#EFC7C7',
  },
  dialText: { fontSize: 14, fontFamily: 'InterExtraBold', color: C.error },
  dialNote: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: C.onSurfaceSecondary, marginTop: 2 },

  speakLabel: { fontSize: 13, fontFamily: 'InterBold', color: C.primary, marginTop: 14, marginBottom: 6 },
  speakBox: { backgroundColor: C.navySoft, borderRadius: 10, padding: 12 },
  speakText: { fontFamily: 'InterSemiBold', fontSize: 15, lineHeight: 24, color: C.primary },
  means: { fontFamily: 'Inter', fontSize: 12, lineHeight: 18, color: C.onSurfaceSecondary, marginTop: 6 },
  failed: { fontFamily: 'InterSemiBold', fontSize: 13, lineHeight: 18, color: C.error, marginTop: 8 },
});
