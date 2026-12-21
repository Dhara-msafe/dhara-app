/**
 * Head Out first-open card, "How a safe trip works" (Batch C, owner 20 Dec 2026).
 * Replaces most of the Head Out guide boxes: three short lines, then
 * Start a trip or Try a practice trip; the X closes it (21 Dec). Shown once (guide key headout.card);
 * Me > Take the app tour > Head Out shows it again. Skip tour turns it off.
 */
import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { guideExtra } from '@/src/guide/guideExtra';
import { guideLang } from '@/src/guide/guideStrings';
import { guideShouldShow, markGuideSeen, useGuideBlocker } from '@/src/guide/guideRegistry';

const c = theme.colors;
const KEY = 'headout.card';

export function HeadOutIntroCard() {
  const focused = useIsFocused();
  const router = useRouter();
  const { language } = useAuth();
  const X = guideExtra(language?.code);
  const rtl = guideLang(language?.code).rtl;
  const [show, setShow] = useState(false);
  // Claim the screen straight away so the step's own guide box waits for the card.
  const [checking, setChecking] = useState(true);
  useGuideBlocker('ho-card', show || checking);

  useEffect(() => {
    if (!focused) return;
    let off = false;
    (async () => {
      if (!(await guideShouldShow(KEY))) { if (!off) setChecking(false); return; }
      // Wait for the Shield PIN or a permission card to close first (they are other blockers).
      await new Promise((r) => setTimeout(r, 600));
      if (!off) setShow(true);
      if (!off) setChecking(false);
    })();
    return () => { off = true; };
  }, [focused]);

  const close = (practice: boolean) => {
    markGuideSeen(KEY);
    setShow(false);
    if (practice) router.push('/women/head-out/practice' as any);
  };
  if (!show || !focused) return null;
  const dir = rtl ? ({ textAlign: 'right', writingDirection: 'rtl' } as const) : null;
  const lines: { icon: any; text: string }[] = [
    { icon: 'navigate-outline', text: X.how1 },
    { icon: 'people-outline', text: X.how2 },
    { icon: 'notifications-outline', text: X.how3 },
  ];
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => close(false)}>
      <View style={st.backdrop}>
        <View style={st.card} testID="headout-intro-card" accessibilityViewIsModal>
          <View style={[st.head, rtl && { flexDirection: 'row-reverse' }]}>
            <View style={st.mark}><Text style={st.markText} maxFontSizeMultiplier={1}>D</Text></View>
            {/* 21 Dec (Callistus): a clear X so she can just close the card. */}
            <Pressable
              onPress={() => close(false)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={X.close}
              testID="headout-intro-close"
              style={st.closeBtn}
            >
              <Ionicons name="close" size={20} color={c.navy} />
            </Pressable>
          </View>
          <Text style={[st.title, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body} accessibilityRole="header">{X.howTitle}</Text>
          {lines.map((l, i) => (
            <View key={i} style={[st.line, rtl && { flexDirection: 'row-reverse' }]}>
              <View style={st.icon}><Ionicons name={l.icon} size={18} color={c.darkGold} /></View>
              <Text style={[st.lineText, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{l.text}</Text>
            </View>
          ))}
          <Pressable onPress={() => close(false)} accessibilityRole="button" testID="headout-intro-start" style={[st.btn, st.main]}>
            <Text style={st.mainText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.startTrip}</Text>
          </Pressable>
          <Pressable onPress={() => close(true)} accessibilityRole="button" testID="headout-intro-practice" style={[st.btn, st.ghost]}>
            <Ionicons name="play-circle-outline" size={18} color={c.navy} />
            <Text style={st.ghostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.practiceBtn}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4, 18, 36, 0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: {
    width: '100%', maxWidth: 390, backgroundColor: '#FFFFFF', borderRadius: 22, padding: 22,
    borderTopWidth: 4, borderTopColor: c.gold,
    ...Platform.select({
      web: { boxShadow: '0 14px 40px rgba(0,0,0,0.3)' } as any,
      default: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 14 },
    }),
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center', marginRight: -6, marginTop: -6 },
  mark: { width: 20, height: 20, borderRadius: 6, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  markText: { color: c.gold, fontSize: 11, fontWeight: '900' },
  title: { fontSize: 20, fontWeight: '800', color: c.navy, marginBottom: 14 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  icon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFF4D6', alignItems: 'center', justifyContent: 'center' },
  lineText: { flex: 1, fontSize: 15, lineHeight: 22, color: '#33475B', paddingTop: 5 },
  btn: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 10, paddingHorizontal: 16 },
  main: { backgroundColor: c.navy, marginTop: 8 },
  mainText: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
  ghost: { borderWidth: 1.5, borderColor: c.gold, backgroundColor: '#FFFBF0' },
  ghostText: { fontSize: 15, fontWeight: '700', color: c.navy },
});
