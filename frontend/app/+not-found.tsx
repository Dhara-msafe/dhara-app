import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Button } from '@/src/ui/kit';
import { theme } from '@/src/theme';

/** Any address that is not a DHARA page: an old or mistyped link. */
export default function NotFound() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.root} testID="not-found">
      <View style={styles.body}>
        <Ionicons name="compass-outline" size={44} color={theme.colors.navy} />
        <Text style={styles.title} accessibilityRole="header">Page not found</Text>
        <Text style={styles.text}>The link may be old or typed wrong.</Text>
        <Button label="Back to Home" full testID="not-found-home" onPress={() => router.replace('/(tabs)/home' as any)} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 21, color: theme.colors.ink, textAlign: 'center' },
  text: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.muted, textAlign: 'center', marginBottom: 8 },
});
