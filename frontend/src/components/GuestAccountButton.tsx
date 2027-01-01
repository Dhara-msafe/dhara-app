/** "Create Free Account": shown to guests wherever something needs an account. */
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { focusRingStyle } from '@/src/a11yFocus';
import { theme } from '@/src/theme';

/** What a guest sees in place of an email address. The server gives each guest a
 * made-up one (…@guest.dhara.local); it is not theirs, so it is never shown. */
export const GUEST_EMAIL_TEXT = 'No email. You are using DHARA as a guest.';

/** Asked before a guest signs out, on Me and in Settings. */
export const GUEST_SIGN_OUT_TEXT = 'You cannot come back to these guest questions after this. To erase them from DHARA too, use "Delete my questions" first.';

export function GuestAccountButton({ gold, testID }: { gold?: boolean; testID: string }) {
  const router = useRouter();
  return (
    <Pressable
      testID={testID}
      style={(s) => [styles.btn, gold && styles.gold, focusRingStyle(s)]}
      onPress={() => router.push('/signup')}
      accessibilityRole="button"
      accessibilityLabel="Create Free Account"
    >
      <Text style={[styles.txt, gold && styles.goldTxt]}>Create Free Account</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: theme.colors.navy, alignItems: 'center', justifyContent: 'center' },
  txt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  gold: { alignSelf: 'flex-start', minHeight: 44, marginTop: 10, paddingVertical: 10, backgroundColor: theme.colors.gold },
  goldTxt: { color: theme.colors.navy },
});
