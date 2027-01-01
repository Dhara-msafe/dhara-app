/**
 * Help & Support (Me > Help & Support). 15 Dec 2026, Callistus: this row used
 * to open Settings; it now has its own page: emergency helplines, short
 * answers on how DHARA works, contact, privacy concern and the legal pages.
 */
import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { openExternal, openStaticPage } from '@/src/outbound';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { tabBackTarget } from '@/src/tabBackTarget';
import { useAndroidBack } from '@/src/useAndroidBack';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { privacyPolicyUrl } from '@/src/operatorIdentity';

/** Support inbox shown under "Contact us". Empty = row hidden (no invented address). */
export const SUPPORT_EMAIL = '';

export const HELPLINES: { label: string; number: string }[] = [
  { label: 'Police / Emergency', number: '112' },
  { label: "Women's Helpline", number: '181' },
  { label: 'Cyber Fraud (report fast)', number: '1930' },
  { label: 'Legal Aid (NALSA)', number: '15100' },
  { label: 'Child Helpline', number: '1098' },
  { label: 'Human Rights Commission', number: '14433' },
];

export const FAQS: { q: string; a: string }[] = [
  { q: 'How do I ask a legal question?', a: 'Open the Ask tab and type or tap the mic. DHARA answers in your language with the law sections it used. Tap Stop if you want to cancel an answer.' },
  { q: 'Is this legal advice?', a: 'No. DHARA gives legal information from official texts. For serious matters talk to a lawyer, or call NALSA on 15100 for free legal aid.' },
  { q: 'How does Head Out work?', a: 'Pick where you are going, choose who in your trusted circle should know, and start. They can follow your live location until you arrive, and are alerted if you ask for help or miss a check-in.' },
  { q: 'Who is in my trusted circle?', a: 'Up to 3 people you invite from Me > Trusted circle. They get your alerts only after they accept your invitation.' },
  { q: 'What is the Evidence Locker?', a: 'A PIN-locked place on your phone for photos, videos and recordings. Files are encrypted on your phone and nothing is uploaded unless you choose to.' },
  { q: 'How do I change the language?', a: 'Go to Me > Language and pick one. Answers and voice follow your choice.' },
  { q: 'Is my data safe?', a: 'Your data is encrypted and stored in India. You can see or download it in Me > Privacy & Security > My Data, and delete your account in Settings > Delete my account.' },
];

export default function HelpSupport() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const back = () => router.navigate(tabBackTarget(from) as any);
  useAndroidBack(back);
  const [open, setOpen] = useState<number | null>(null);

  return (
    <SafeAreaView style={styles.safe} edges={['bottom', 'left', 'right']} testID="help-support-screen">
      <PageTitleRow title="Help & Support" subtitle="Get help fast, or learn how DHARA works" onBack={back} backTestID="help-back" testID="help-title" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.section}>Emergency</Text>
        <Pressable testID="help-sos" onPress={() => router.push('/emergency')} style={(s) => [styles.sos, focusRingStyle(s)]} accessibilityRole="button">
          <Ionicons name="alert-circle" size={22} color="#fff" />
          <Text style={styles.sosText}>Emergency SOS: call 112 and helplines</Text>
          <Ionicons name="chevron-forward" size={18} color="#fff" />
        </Pressable>
        <View style={styles.card}>
          {HELPLINES.map((h, i) => (
            <Pressable
              key={h.number}
              testID={`help-call-${h.number}`}
              onPress={() => void openExternal(`tel:${h.number}`)}
              style={(s) => [styles.row, i > 0 && styles.rowBorder, focusRingStyle(s)]}
              accessibilityRole="button"
              accessibilityLabel={`Call ${h.label}, ${h.number}`}
            >
              <Text style={styles.rowTitle}>{h.label}</Text>
              <View style={styles.numBadge}>
                <Ionicons name="call" size={13} color={theme.colors.brand} />
                <Text style={styles.num}>{h.number}</Text>
              </View>
            </Pressable>
          ))}
        </View>

        <Text style={styles.section}>How DHARA works</Text>
        <View style={styles.card}>
          {FAQS.map((f, i) => (
            <Pressable
              key={f.q}
              testID={`help-faq-${i}`}
              onPress={() => setOpen(open === i ? null : i)}
              style={(s) => [styles.faq, i > 0 && styles.rowBorder, focusRingStyle(s)]}
              accessibilityRole="button"
              accessibilityState={{ expanded: open === i }}
            >
              <View style={styles.faqHead}>
                <Text style={styles.faqQ}>{f.q}</Text>
                <Ionicons name={open === i ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.onSurfaceTertiary} />
              </View>
              {open === i && <Text style={styles.faqA}>{f.a}</Text>}
            </Pressable>
          ))}
        </View>

        <Text style={styles.section}>Contact & privacy</Text>
        <View style={styles.card}>
          {!!SUPPORT_EMAIL && (
            <LinkRow testID="help-email" icon="mail-outline" title="Email support" sub={SUPPORT_EMAIL} onPress={() => void openExternal(`mailto:${SUPPORT_EMAIL}`)} />
          )}
          <LinkRow testID="help-grievance" icon="flag-outline" title="Privacy concern" sub="Ask to see, correct or delete your data" onPress={() => router.push('/grievance' as any)} first={!SUPPORT_EMAIL} />
          <LinkRow testID="help-data-privacy" icon="shield-outline" title="Data & Privacy" sub="What we collect and why" onPress={() => router.push('/settings/data-privacy' as any)} />
          <LinkRow testID="help-privacy-policy" icon="open-outline" title="Privacy policy" sub="Opens in your browser" onPress={() => void openStaticPage(privacyPolicyUrl)} />
        </View>

        <Text style={styles.note}>DHARA gives legal information, not legal advice. For free legal aid call NALSA on 15100.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function LinkRow({ icon, title, sub, onPress, testID, first }: { icon: any; title: string; sub: string; onPress: () => void; testID: string; first?: boolean }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={(s) => [styles.row, !first && styles.rowBorder, focusRingStyle(s)]} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={theme.colors.brand} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.colors.onSurfaceTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 120 },
  section: { fontFamily: theme.fonts.display, fontSize: 14, color: theme.colors.brand, marginTop: 18, marginBottom: 8, fontWeight: '700' },
  sos: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.colors.error, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 10 },
  sosText: { flex: 1, color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 14 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.divider, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, minHeight: 48 },
  rowBorder: { borderTopWidth: 1, borderTopColor: theme.colors.divider },
  rowTitle: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.onSurface },
  rowSub: { fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  numBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: theme.colors.background, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  num: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: theme.colors.brand },
  faq: { paddingVertical: 12, paddingHorizontal: 14 },
  faqHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  faqQ: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.onSurface },
  faqA: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.onSurfaceSecondary, marginTop: 6 },
  note: { fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.onSurfaceSecondary, marginTop: 18, textAlign: 'center' },
});
