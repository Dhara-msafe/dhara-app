/**
 * Head Out practice trip (Batch C, owner 20 Dec 2026).
 *
 * A 2-minute pretend trip so a woman can see what a real one looks like
 * before she relies on it: the check-in timer, the reminder, and
 * "You haven't checked in". Everything here is LOCAL: this screen never
 * calls the server, never starts location sharing, never sends a push,
 * WhatsApp, SMS or email, and saves nothing. Each button explains what it
 * would do on a real trip instead.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { EmergencyWarning } from '@/src/components/EmergencyWarning';
import { guideExtra } from '@/src/guide/guideExtra';
import { guideLang } from '@/src/guide/guideStrings';

const c = theme.colors;
/** Practice length and when the reminder shows (real trips: reminder 5 min before). */
export const PRACTICE_SECONDS = 120;
export const PRACTICE_REMIND_AT = 60;
const EXTEND_SECONDS = 30;

type Phase = 'running' | 'missed' | 'done';

function mmss(s: number) {
  const v = Math.max(0, s);
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
}

export default function HeadOutPractice() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { language } = useAuth();
  const X = guideExtra(language?.code);
  const rtl = guideLang(language?.code).rtl;
  const dir = rtl ? ({ textAlign: 'right', writingDirection: 'rtl' } as const) : null;

  const [left, setLeft] = useState(PRACTICE_SECONDS);
  const [phase, setPhase] = useState<Phase>('running');
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (phase !== 'running') return;
    timer.current = setInterval(() => setLeft((v) => v - 1), 1000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [phase]);
  useEffect(() => { if (phase === 'running' && left <= 0) setPhase('missed'); }, [left, phase]);

  const safe = () => { setNote(X.pSafeBody); setPhase('done'); };
  const help = () => setNote(X.pHelpBody);
  const extend = () => { setNote(X.pExtendBody); setLeft((v) => v + EXTEND_SECONDS); if (phase === 'missed') setPhase('running'); };
  const reminder = phase === 'running' && left <= PRACTICE_REMIND_AT;

  return (
    <View style={st.root} testID="headout-practice">
      <ScreenHeader title={X.pTitle} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}>
        <EmergencyWarning />
        <View style={[st.badgeRow, rtl && { flexDirection: 'row-reverse' }]}>
          <View style={st.badge}><Text style={st.badgeText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pBadge}</Text></View>
          <Text style={[st.nobody, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pNobody}</Text>
        </View>

        {/* Pretend map: no location is read or shared. */}
        <View style={st.map}>
          <View style={st.route} />
          <View style={[st.pin, { left: '18%', top: 92 }]}><View style={st.pinDot} /></View>
          <View style={[st.dest, { right: '16%', top: 34 }]}><Ionicons name="flag" size={16} color={c.navy} /></View>
          <Text style={[st.place, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pPlace}</Text>
          <Text style={[st.mapNote, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pSharing}</Text>
        </View>

        {reminder && (
          <View style={[st.banner, st.remind, rtl && { flexDirection: 'row-reverse' }]} testID="practice-reminder">
            <Ionicons name="alarm-outline" size={20} color="#7A5B17" />
            <Text style={[st.bannerText, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pReminder}</Text>
          </View>
        )}
        {phase === 'missed' && (
          <View style={[st.banner, st.missed]} testID="practice-missed">
            <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, rtl && { flexDirection: 'row-reverse' }]}>
              <Ionicons name="warning" size={20} color="#B42318" />
              <Text style={[st.missedTitle, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pMissed}</Text>
            </View>
            <Text style={[st.bannerText, dir, { marginTop: 6 }]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pMissedBody}</Text>
          </View>
        )}

        {phase !== 'done' ? (
          <View style={st.timerCard}>
            <Text style={[st.timerLabel, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pTimer}</Text>
            <Text style={[st.timer, phase === 'missed' && { color: '#B42318' }]} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} testID="practice-timer" accessibilityLiveRegion="polite">{mmss(left)}</Text>
            <Pressable onPress={safe} accessibilityRole="button" testID="practice-safe" style={[st.btn, st.safeBtn]}>
              <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
              <Text style={st.safeText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pSafe}</Text>
            </Pressable>
            <View style={[st.row, rtl && { flexDirection: 'row-reverse' }]}>
              <Pressable onPress={extend} accessibilityRole="button" testID="practice-extend" style={[st.btn, st.ghost, { flex: 1 }]}>
                <Text style={st.ghostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pExtend}</Text>
              </Pressable>
              <Pressable onPress={help} accessibilityRole="button" testID="practice-help" style={[st.btn, st.helpBtn, { flex: 1 }]}>
                <Text style={st.helpText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pHelp}</Text>
              </Pressable>
            </View>
            {note && (
              <View style={[st.note, rtl && { flexDirection: 'row-reverse' }]} testID="practice-note">
                <Ionicons name="information-circle-outline" size={18} color={c.navy} />
                <Text style={[st.noteText, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{note}</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={st.timerCard} testID="practice-done">
            <View style={st.doneIcon}><Ionicons name="checkmark" size={30} color="#FFFFFF" /></View>
            <Text style={[st.doneTitle, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pDoneTitle}</Text>
            {note && <Text style={[st.doneBody, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{note}</Text>}
            <Text style={[st.doneBody, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.pDoneBody}</Text>
            <Pressable onPress={() => router.replace('/women/head-out' as any)} accessibilityRole="button" testID="practice-start-real" style={[st.btn, st.mainBtn]}>
              <Text style={st.safeText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pStartReal}</Text>
            </Pressable>
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/women-shield' as any))} accessibilityRole="button" testID="practice-close" style={[st.btn, st.ghost]}>
              <Text style={st.ghostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{X.pClose}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const shadow = Platform.select({
  web: { boxShadow: '0 6px 20px rgba(8,43,79,0.10)' } as any,
  default: { shadowColor: '#082B4F', shadowOpacity: 0.1, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
});

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  badge: { backgroundColor: c.gold, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '900', color: c.navy, letterSpacing: 1 },
  nobody: { flex: 1, fontSize: 13, lineHeight: 18, color: '#5C6B7A' },
  map: { minHeight: 190, paddingTop: 120, borderRadius: 18, backgroundColor: '#E8EEF4', overflow: 'hidden', paddingHorizontal: 14, paddingBottom: 14, justifyContent: 'flex-end', borderWidth: 2, borderColor: c.gold, borderStyle: 'dashed' },
  route: { position: 'absolute', left: '20%', right: '18%', top: 60, height: 44, borderTopWidth: 4, borderRightWidth: 4, borderColor: '#2F6FED', borderTopRightRadius: 30 },
  pin: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(47,111,237,0.25)', alignItems: 'center', justifyContent: 'center' },
  pinDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#2F6FED', borderWidth: 2, borderColor: '#FFFFFF' },
  dest: { position: 'absolute', width: 30, height: 30, borderRadius: 15, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  place: { fontSize: 15, fontWeight: '800', color: c.navy },
  mapNote: { fontSize: 12.5, color: '#5C6B7A', marginTop: 2 },
  banner: { borderRadius: 14, padding: 12, marginTop: 12 },
  remind: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFF4D6', borderWidth: 1, borderColor: c.gold },
  missed: { backgroundColor: '#FDECEC', borderWidth: 1, borderColor: '#F3B5B0' },
  missedTitle: { fontSize: 16, fontWeight: '800', color: '#B42318' },
  bannerText: { flex: 1, fontSize: 14, lineHeight: 20, color: '#33475B' },
  timerCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, marginTop: 14, alignItems: 'stretch', ...shadow },
  timerLabel: { fontSize: 14, color: '#5C6B7A', textAlign: 'center' },
  timer: { fontSize: 52, fontWeight: '800', color: c.navy, textAlign: 'center', marginVertical: 6, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 14, marginTop: 10 },
  safeBtn: { backgroundColor: '#1E7F4F' },
  safeText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  mainBtn: { backgroundColor: c.navy },
  ghost: { borderWidth: 1.5, borderColor: c.navy, backgroundColor: '#FFFFFF' },
  ghostText: { fontSize: 15, fontWeight: '700', color: c.navy },
  helpBtn: { backgroundColor: '#B42318' },
  helpText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: '#EEF3F8', borderRadius: 12, padding: 12, marginTop: 12 },
  noteText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: c.navy },
  doneIcon: { alignSelf: 'center', width: 56, height: 56, borderRadius: 28, backgroundColor: '#1E7F4F', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  doneTitle: { fontSize: 20, fontWeight: '800', color: c.navy, textAlign: 'center' },
  doneBody: { fontSize: 14.5, lineHeight: 21, color: '#33475B', textAlign: 'center', marginTop: 8 },
});
