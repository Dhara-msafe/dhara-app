/**
 * "Under 18?" page (14 Dec 2026, Callistus).
 *
 * People under 18 can't create an account yet (the server refuses it and the
 * Terms say a parent/guardian option may come later). This page gives them a
 * clear place to land from Create account, the age step and Sign in:
 * what they can use right now without an account, and that an account with a
 * parent or guardian is coming. Open to everyone: no sign-in, no consent gate.
 */
import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { ConsentPublicHelp } from '@/src/components/ConsentPublicHelp';
import { consentCopy } from '@/src/consentCopy';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;

export default function UnderEighteen() {
  const router = useRouter();
  const { language } = useAuth();
  const lang = consentCopy[language?.code] ? language.code : 'en';
  const copy = consentCopy[lang];
  const [help, setHelp] = useState<'emergency' | 'rights' | null>(null);

  const Row = ({ icon, title, sub, onPress, testID }: { icon: any; title: string; sub: string; onPress: () => void; testID: string }) => (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={(s) => [styles.row, focusRingStyle(s)]}>
      <View style={styles.rowIcon}><Ionicons name={icon} size={20} color={c.navy} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']} testID="under18-screen">
      <ScreenHeader title="Under 18?" subtitle="What you can use today" />
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.lead}>
          You don't need an account to stay safe or to learn your rights. These are open to everyone, of any age.
        </Text>

        <Text style={styles.section}>USE NOW, NO ACCOUNT NEEDED</Text>
        <Row testID="under18-sos" icon="alert-circle-outline" title="SOS and emergency numbers"
          sub="Call 112, women's and child helplines in one tap" onPress={() => router.push('/emergency' as any)} />
        <Row testID="under18-helplines" icon="call-outline" title="Helplines"
          sub="Police, women, children, cyber crime and more" onPress={() => setHelp('emergency')} />
        <Row testID="under18-children" icon="heart-outline" title="Is someone hurting you?"
          sub="What you can do, and who to call" onPress={() => router.push('/children/under-18' as any)} />
        <Row testID="under18-rights" icon="book-outline" title="Know your rights"
          sub="Simple guides to the law, in your language" onPress={() => setHelp('rights')} />

        <View style={styles.soon} testID="under18-account-soon">
          <View style={styles.soonHead}>
            <Ionicons name="people-outline" size={20} color={c.navy} />
            <Text style={styles.soonTitle}>Account with a parent or guardian</Text>
            <View style={styles.badge}><Text style={styles.badgeText}>Coming soon</Text></View>
          </View>
          <Text style={styles.soonBody}>
            Soon you'll be able to create your own DHARA account with a parent or guardian. They will confirm it with a
            code sent to their phone or email. Until then, everything above works without an account.
          </Text>
        </View>

        <Text style={styles.note}>
          If you're 18 or older and typed the wrong date of birth, go back and correct it.
        </Text>
        <Pressable testID="under18-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/login' as any))}
          style={(s) => [styles.backBtn, focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel="Go back">
          <Text style={styles.backText}>Go back</Text>
        </Pressable>
      </ScrollView>
      <ConsentPublicHelp mode={help} onClose={() => setHelp(null)} copy={copy} lang={lang} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  body: { padding: 16, paddingBottom: 32, gap: 10 },
  lead: { fontFamily: theme.fonts.body, fontSize: 13.5, color: c.ink, lineHeight: 20 },
  section: { fontFamily: theme.fonts.bodyBold, fontSize: 11, letterSpacing: 0.6, color: c.muted, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines, borderRadius: 14, padding: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  rowSub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 1 },
  soon: { marginTop: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines, borderRadius: 14, padding: 14, gap: 6 },
  soonHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  soonTitle: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  badge: { backgroundColor: '#FFF1D6', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontFamily: theme.fonts.bodyBold, fontSize: 10.5, color: '#6B4F10' },
  soonBody: { fontFamily: theme.fonts.body, fontSize: 12.5, color: c.muted, lineHeight: 18 },
  note: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, textAlign: 'center', marginTop: 10 },
  backBtn: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 20 },
  backText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
});
