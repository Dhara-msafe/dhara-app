/**
 * One simple screen just before the phone's battery pop-up (1 Jan 2027), for
 * people who are not sure what to tap: one line in big text, a picture of the
 * pop-up with the right button marked, and Listen to hear it.
 *
 * Android does not let an app change this setting by itself, so one tap on the
 * phone's own pop-up is the least there can be.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { getLocales } from 'expo-localization';
import { TextAsWritten } from '@/src/lang/components';
import { isRtlLanguage } from '@/src/lang/rtl';
import { useAppLang } from '@/src/lang/store';
import { translate } from '@/src/lang/translate';
import { theme } from '@/src/theme';
import { SosPill112 } from '@/src/ui/kit';
import { focusRingStyle } from '@/src/a11yFocus';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { BATTERY_CLIPS } from './batteryClips';
import { systemWords } from './batteryWords';

const c = theme.colors;
const cap = FONT_SCALE_CAP.body;

function phoneLanguage(): string {
  try { return getLocales()[0]?.languageCode ?? 'en'; } catch { return 'en'; }
}

export function BatteryHelper({ busy, onOpen, onNotNow }: {
  /** The phone's pop-up is open. */
  busy: boolean;
  onOpen: () => void;
  onNotNow: () => void;
}) {
  const lang = useAppLang();
  const phone = phoneLanguage();
  const sys = systemWords(phone);
  // The button's word is filled in after translating, so it stays the phone's word.
  const line = translate('A small box will open. Tap "{0}".', lang).replace('{0}', () => sys.allow);

  const clip = BATTERY_CLIPS[lang];
  const player = useRef<AudioPlayer | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const quiet = useCallback(() => {
    try { player.current?.remove(); } catch { /* already gone */ }
    player.current = null;
    setSpeaking(false);
  }, []);
  useEffect(() => quiet, [quiet, lang]);

  const listen = useCallback(async () => {
    if (player.current) { quiet(); return; }
    try {
      const p = createAudioPlayer(clip);
      player.current = p;
      setSpeaking(true);
      p.addListener('playbackStatusUpdate', (st) => { if (st.didJustFinish && player.current === p) quiet(); });
      await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
      if (player.current === p) p.play();
    } catch { quiet(); }
  }, [clip, quiet]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) onNotNow(); return true; });
    return () => sub.remove();
  }, [busy, onNotNow]);

  return (
    <View style={{ flex: 1 }} testID="battery-helper">
      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content}>
        <View style={s.top}><SosPill112 testID="battery-helper-sos" /></View>
        <Text maxFontSizeMultiplier={cap} style={s.title} accessibilityRole="header">One last step</Text>
        <Text maxFontSizeMultiplier={cap} style={s.line} testID="battery-helper-line">{line}</Text>

        {/* The phone's pop-up, drawn. Its words and sides follow the phone's language. */}
        <View style={s.picture} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[s.box, { direction: isRtlLanguage(phone) ? 'rtl' : 'ltr' }]}>
            <View style={[s.bar, { width: '85%' }]} />
            <View style={[s.bar, { width: '60%' }]} />
            <View style={s.boxBtns}>
              <TextAsWritten maxFontSizeMultiplier={1} style={s.deny}>{sys.deny}</TextAsWritten>
              <View style={s.allow}><TextAsWritten maxFontSizeMultiplier={1} style={s.allowText}>{sys.allow}</TextAsWritten></View>
            </View>
          </View>
        </View>

        {!!clip && (
          <Pressable testID="battery-helper-listen" accessibilityRole="button" onPress={() => { void listen(); }}
            style={(st) => [s.listen, focusRingStyle(st)]}>
            <Ionicons name={speaking ? 'stop' : 'volume-high'} size={22} color={c.navy} />
            <Text maxFontSizeMultiplier={cap} style={s.listenText}>{speaking ? 'Stop' : 'Listen'}</Text>
          </Pressable>
        )}

        <Text maxFontSizeMultiplier={cap} style={s.why}>This helps your live location keep working when your phone is locked.</Text>
      </ScrollView>

      <View style={s.footer}>
        <Pressable testID="battery-helper-open" accessibilityRole="button" disabled={busy}
          onPress={() => { quiet(); onOpen(); }}
          style={(st) => [s.primary, (st.pressed || busy) && { opacity: 0.85 }, focusRingStyle(st)]}>
          <Text maxFontSizeMultiplier={cap} style={s.primaryText}>OK, open the box</Text>
        </Pressable>
        <Pressable testID="battery-helper-not-now" accessibilityRole="button" disabled={busy} onPress={onNotNow}
          style={(st) => [s.notNow, focusRingStyle(st)]}>
          <Text maxFontSizeMultiplier={cap} style={s.notNowText}>Not now</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingBottom: 24, width: '100%', maxWidth: 680, alignSelf: 'center', alignItems: 'center' },
  top: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'flex-end', minHeight: 48 },
  title: { fontFamily: theme.fonts.display, fontSize: 28, lineHeight: 38, color: c.navy, textAlign: 'center' },
  line: { fontFamily: theme.fonts.bodyBold, fontSize: 21, lineHeight: 31, color: c.ink, textAlign: 'center', marginTop: 8 },
  picture: { alignSelf: 'stretch', backgroundColor: c.navy, borderRadius: 20, padding: 16, marginTop: 16 },
  box: { backgroundColor: '#F1F3F9', borderRadius: 18, padding: 16 },
  bar: { height: 9, borderRadius: 5, backgroundColor: '#C9CFDB', marginBottom: 9 },
  boxBtns: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 14, marginTop: 14 },
  deny: { fontSize: 16, lineHeight: 24, color: '#6F7A8C' },
  allow: { backgroundColor: '#FFFFFF', borderWidth: 4, borderColor: c.gold, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 14 },
  allowText: { fontSize: 18, lineHeight: 27, fontWeight: '700', color: c.navy },
  why: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 25, color: c.ink, textAlign: 'center', marginTop: 16 },
  listen: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, borderRadius: 25, borderWidth: 1.5, borderColor: c.navy, backgroundColor: c.surface, paddingHorizontal: 24, marginTop: 16 },
  listenText: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: c.navy },
  footer: { padding: 16, paddingTop: 8, width: '100%', maxWidth: 680, alignSelf: 'center' },
  primary: { minHeight: 60, borderRadius: 16, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primaryText: { fontFamily: theme.fonts.bodyBold, fontSize: 19, lineHeight: 28, color: c.surface, textAlign: 'center' },
  notNow: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  notNowText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.navy, textDecorationLine: 'underline' },
});
