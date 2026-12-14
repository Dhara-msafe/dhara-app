import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { useFontScale } from '../../hooks/useFontScale';
import { createScaledStyles } from '../../fontScaling';

const c = theme.colors;

/**
 * Base styles for ScreenHeader (before font scaling)
 */
const baseScreenHeaderStyles = {
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.navy, paddingHorizontal: 12, paddingBottom: 16 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 22 },
  sub: { color: c.onNavyMuted, fontFamily: theme.fonts.body, fontSize: 13, marginTop: 2 },
};

/**
 * Get ScreenHeader styles with font scaling applied
 * @param fontScale - System font scale factor (from useFontScale hook)
 */
function getScreenHeaderStyles(fontScale: number) {
  const scaledStyles = createScaledStyles(baseScreenHeaderStyles, fontScale);
  return StyleSheet.create(scaledStyles);
}

/** Shared navy screen header with a back button + title. */
export function ScreenHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const fontScale = useFontScale();
  const styles = getScreenHeaderStyles(fontScale);

  return (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      <Pressable onPress={() => router.back()} style={styles.back} testID="screen-back">
        <Ionicons name="chevron-back" size={24} color="#fff" />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.sub} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}
