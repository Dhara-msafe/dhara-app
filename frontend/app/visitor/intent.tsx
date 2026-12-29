/** Visitor help: the menu. Pick what happened. */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { interpreterLang, useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { Dial, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { langName, wordsFor } from '@/src/visitor/words';

const C = theme.colors;

const MENU = [
  { title: 'emg', sub: 'emgS', icon: 'alert-circle', route: '/visitor/emergency' },
  { title: 'pass', sub: 'passS', icon: 'document-outline', route: '/visitor/lost-passport' },
  { title: 'visa', sub: 'visaS', icon: 'calendar-outline', route: '/visitor/visa-frro' },
  { title: 'fraud', sub: 'fraudS', icon: 'shield-outline', route: '/visitor/cyber-fraud' },
  { title: 'st', sub: 'stS', icon: 'map-outline', route: '/visitor/state-rules' },
  { title: 'interp', sub: 'interpS', icon: 'language-outline', route: '/visitor/interpreter' },
] as const;

export default function VisitorIntent() {
  const router = useRouter();
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);
  const officerLang = langName(t, interpreterLang(session).code);

  return (
    <VisitorPage t={t} title="title">
      <Pressable
        style={s.badge}
        onPress={() => router.replace('/visitor')}
        accessibilityRole="button"
        accessibilityLabel={`${session.indianStateName}, ${session.touristLang.native}. ${t('change')}`}
      >
        <Ionicons name="location-outline" size={14} color={C.primary} />
        <Text style={s.badgeText}>{session.indianStateName} · {session.touristLang.native}</Text>
        <Text style={s.badgeChange}>{t('change')}</Text>
      </Pressable>

      <Text style={s.heading} accessibilityRole="header">{t('howHelp')}</Text>
      <Text style={s.sub}>{t('choose')}</Text>

      {MENU.map((m) => (
        <Pressable
          key={m.title}
          style={({ pressed }) => [s.card, pressed && s.pressed]}
          onPress={() => router.push(m.route as any)}
          accessibilityRole="button"
          testID={`visitor-menu-${m.title}`}
        >
          <View style={s.icon}>
            <Ionicons name={m.icon} size={24} color={C.primary} />
          </View>
          <View style={s.cardText}>
            <Text style={s.cardTitle}>{t(m.title)}</Text>
            <Text style={s.cardSub}>{t(m.sub, officerLang)}</Text>
          </View>
          <Ionicons name={t.rtl ? 'chevron-back' : 'chevron-forward'} size={20} color={C.primary} />
        </Pressable>
      ))}

      <View style={s.dial}>
        <Dial t={t} number="112" note={t('dialS')} testID="visitor-intent-call-112" />
      </View>
    </VisitorPage>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 40,
    backgroundColor: C.navySoft, borderRadius: 20, paddingHorizontal: 14, marginBottom: 16,
  },
  badgeText: { fontSize: 13, color: C.primary, fontFamily: 'InterSemiBold', flexShrink: 1 },
  badgeChange: { fontSize: 13, color: C.primary, fontFamily: 'InterBold', textDecorationLine: 'underline', marginStart: 4 },
  heading: { fontSize: 21, fontFamily: 'InterExtraBold', color: C.primary, marginBottom: 4 },
  sub: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: C.onSurfaceSecondary, marginBottom: 16 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface, marginBottom: 10 },
  pressed: { opacity: 0.8 },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.navySoft, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 15, fontFamily: 'InterBold', color: C.primary, marginBottom: 2 },
  cardSub: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: C.onSurfaceSecondary },
  dial: { marginBottom: 12 },
});
