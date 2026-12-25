/** Pieces shared by the Cyber fraud list and the page of one fraud. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';
import { useAuth } from '../auth';
import { openExternal, openStaticPage, shouldDispatch } from '../outbound';
import { useStateContact } from './stateContact';

const c = theme.colors;
const CAN_CALL = shouldDispatch('dialler');

/** A call button where the app can really call. Elsewhere (the website, test
 *  builds) the number to dial, never a button that does nothing. */
export function Dial({ number, urgent = false, testID }: { number: string; urgent?: boolean; testID?: string }) {
  if (!CAN_CALL) {
    return (
      <View testID={testID} style={[s.dialText, urgent && s.dialTextUrgent]}>
        <Ionicons name="call-outline" size={18} color={urgent ? c.error : c.navy} />
        <Text style={[s.dialLabel, urgent && { color: c.error }]} selectable>{`Dial ${number} from any phone`}</Text>
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Call ${number}`}
      onPress={() => { openExternal(`tel:${number.replace(/[^\d+]/g, '')}`).catch(() => {}); }}
      style={(st) => [s.dialBtn, urgent && { backgroundColor: c.error }, st.pressed && s.pressed, focusRingStyle(st)]}
    >
      <Ionicons name="call" size={18} color="#FFFFFF" />
      <Text style={s.dialBtnText}>{`Call ${number}`}</Text>
    </Pressable>
  );
}

export function LinkButton({ label, onPress, icon = 'open-outline', testID }: {
  label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap; testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={(st) => [s.linkBtn, st.pressed && s.pressed, focusRingStyle(st)]}
    >
      <Text style={s.linkText}>{label}</Text>
      <Ionicons name={icon} size={18} color={c.navy} />
    </Pressable>
  );
}

const longDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** The officer of the state chosen at sign-up. Only for a complaint that is
 *  already filed: new complaints go to 1930 and the website. */
export function StateCard() {
  const router = useRouter();
  const from = usePathname();
  const { user } = useAuth();
  const { contact, loading } = useStateContact(user?.state);
  const change = () => router.push({ pathname: '/state', params: { from } } as never);

  if (!user?.state) {
    return (
      <View style={s.card} testID="cyber-state-card">
        <Text style={s.cardTitle}>Your state cyber officer</Text>
        <Text style={s.body}>Choose your state to see the right phone number and email.</Text>
        <LinkButton label="Choose my state" icon="chevron-forward" onPress={change} testID="cyber-choose-state" />
      </View>
    );
  }
  return (
    <View style={s.card} testID="cyber-state-card">
      <View style={s.rowBetween}>
        <Text style={[s.cardTitle, s.flex]}>{contact?.state_name || user.state_name || user.state}</Text>
        <Pressable testID="cyber-change-state" accessibilityRole="button" onPress={change} hitSlop={12} style={focusRingStyle}>
          <Text style={s.change}>Change state</Text>
        </Pressable>
      </View>
      <Text style={s.body}>
        State cyber officer. Use this only if you already filed a complaint and nothing is happening. For a new complaint use 1930.
      </Text>
      {contact ? (
        <>
          {contact.phone
            ? <Dial number={contact.phone} testID="cyber-state-phone" />
            : <Text style={s.body}>The phone number on the official page looks wrong, so we do not show it. Use the email.</Text>}
          {!!contact.email && (
            <View style={s.emailRow}>
              <Ionicons name="mail-outline" size={18} color={c.navy} />
              <Text style={s.email} selectable testID="cyber-state-email">{contact.email}</Text>
            </View>
          )}
          <Text style={s.small}>{`From cybercrime.gov.in, checked on ${longDay(contact.checked_on)}.`}</Text>
        </>
      ) : (
        <>
          <Text style={s.body}>{loading ? 'Getting the contact…' : 'We could not get the contact now. It is on the official page.'}</Text>
          {!loading && (
            <LinkButton label="Open the official contact page" onPress={() => openStaticPage('https://cybercrime.gov.in/contactus')} />
          )}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  dialText: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: theme.radius.md, backgroundColor: c.navySoft,
  },
  dialTextUrgent: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.error },
  dialLabel: { flex: 1, minWidth: 0, fontFamily: 'InterBold', fontSize: 15, color: c.navy },
  dialBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48,
    borderRadius: theme.radius.md, backgroundColor: c.navy, paddingHorizontal: 14,
  },
  dialBtnText: { color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 15 },
  linkBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong,
    backgroundColor: c.surface,
  },
  linkText: { flex: 1, minWidth: 0, color: c.navy, fontFamily: 'InterBold', fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border,
    padding: theme.spacing.lg, gap: 10,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cardTitle: { fontFamily: 'InterExtraBold', fontSize: 16, lineHeight: 22, color: c.ink },
  change: { fontFamily: 'InterBold', fontSize: 13, color: c.navy, textDecorationLine: 'underline', paddingVertical: 4 },
  body: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: c.ink },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.onSurfaceSecondary },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, minHeight: 40 },
  email: { flex: 1, minWidth: 0, fontFamily: 'InterBold', fontSize: 14, color: c.navy },
});
