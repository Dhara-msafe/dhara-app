/** The fixed emergency warning on SOS, Head Out, Silent alert and Safety phrases. Keep the words exactly as they are. */
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';

export const EMERGENCY_WARNING =
  'In danger? Call 112 now. DHARA is not an emergency service, and nobody at DHARA is watching your journey. Alerts can be delayed or may fail.';

export function EmergencyWarning({ dark }: { dark?: boolean }) {
  const color = dark ? '#fff' : theme.colors.ink;
  return (
    <View style={[styles.box, dark && styles.dark]} testID="emergency-warning">
      <Ionicons name="warning-outline" size={20} color={color} />
      <Text style={[styles.text, { color }]}>{EMERGENCY_WARNING}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, marginBottom: 12, borderRadius: 12, borderWidth: 1.5, borderColor: theme.colors.navy, backgroundColor: theme.colors.surface },
  dark: { borderColor: 'rgba(255,255,255,0.75)', backgroundColor: 'rgba(0,0,0,0.22)' },
  text: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, lineHeight: 20 },
});
