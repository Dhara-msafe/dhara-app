/**
 * Speak instead of typing, in any text box of Advocate Studio.
 *
 * One microphone is shared by the whole screen. The recording goes to DHARA's
 * speech route only to become words; the words are added to the box, where the
 * advocate can correct them before saving.
 */
import React, { createContext, useContext, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { useVoiceTyping, type VoiceTyping } from '@/src/missing/useVoiceTyping';
import { theme } from '@/src/theme';
import { LANGUAGES, type LangCode } from './labels';

const c = theme.colors;
interface Voice extends VoiceTyping { lang: LangCode; setLang: (l: LangCode) => void }
const VoiceContext = createContext<Voice | null>(null);

// Kept while the app is open, so the language is chosen once and not on every screen.
let remembered: LangCode | null = null;

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const { token, language } = useAuth();
  const [lang, choose] = useState<LangCode>(remembered ?? LANGUAGES.find((l) => l.value === language.code)?.value ?? 'en');
  const typing = useVoiceTyping(token, lang);
  const value = useMemo(() => ({ ...typing, lang, setLang: (l: LangCode) => { remembered = l; choose(l); } }), [typing, lang]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export const useVoice = () => useContext(VoiceContext);

export function MicButton({ id, label, onText }: { id: string; label: string; onText: (words: string) => void }) {
  const voice = useVoice();
  if (!voice) return null;
  const on = voice.listening === id;
  const working = voice.working === id;
  return (
    <Pressable onPress={() => voice.toggle(id, onText)} disabled={working} accessibilityRole="button" accessibilityState={{ busy: working, selected: on }}
      accessibilityLabel={on ? `Stop speaking: ${label}` : `Speak: ${label}`} style={[s.mic, on && s.on]}>
      {working ? <ActivityIndicator size="small" color={c.navy} /> : <Ionicons name={on ? 'stop' : 'mic-outline'} size={20} color={on ? '#fff' : c.navy} />}
    </Pressable>
  );
}

/** Says what the microphone is doing, right under the header. */
export function VoiceStatus() {
  const voice = useVoice();
  const name = LANGUAGES.find((l) => l.value === voice?.lang)?.label;
  const text = voice?.listening ? `Listening in ${name}. Tap the button again to stop. A speech service outside DHARA turns the sound into text.` : voice?.working ? 'Turning your words into text…' : voice?.notice;
  if (!text) return null;
  return <View style={s.bar} accessibilityLiveRegion="polite"><Text style={s.barText}>{text}</Text></View>;
}

const s = StyleSheet.create({
  mic: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: c.outlineBorder, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: c.error, borderColor: c.error },
  bar: { backgroundColor: c.navySoft, paddingHorizontal: 16, paddingVertical: 10 },
  barText: { fontFamily: theme.fonts.bodyMedium, fontSize: 13, color: c.primaryMid },
});
