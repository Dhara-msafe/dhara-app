import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { UI_V22_S2 } from '../../uiV22Flags';
import { AppHeader, useLightStatusBar } from '../../ui/kit';
import { useAutoHeaderShown } from '../../ui/AutoHeader';
import { PageTitleRow } from '../../ui/PageTitleRow';
import { FONT_SCALE_CAP } from '../../ui/sizeClass';

const c = theme.colors;

/** Shared navy screen header with a back button + title. */
export function ScreenHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const router = useRouter();
  useLightStatusBar();
  // 26 Nov: under the shared DHARA header (AutoHeader.tsx list) this becomes
  // a light title row: back + title, no second navy bar and no second SOS.
  // 26 Nov: under the shared DHARA header this becomes the shared light
  // title row (src/ui/PageTitleRow.tsx): no second navy bar, no second SOS.
  if (useAutoHeaderShown()) {
    return <PageTitleRow title={title} subtitle={subtitle} backTestID="screen-back" testID="screen-title-row" />;
  }
  // 21 Dec 2026 (owner): the same navy bar as every other screen (gradient,
  // height, SOS). The subtitle sits under the bar so the bar never grows.
  return (
    <>
      <AppHeader showBack onBack={() => router.back()} title={title} backTestID="screen-back" testID="screen-header" />
      {subtitle ? (
        <View style={styles.subRow}>
          <Text style={styles.subUnder} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{subtitle}</Text>
        </View>
      ) : null}
    </>
  );
}

const baseStyles = {
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.navy, paddingLeft: 8, paddingRight: 14, paddingBottom: 12 },
  // v2.2 (UI_V22_S2): component-specifications.md's "Min 48px target" —
  // the shared back button was 40x40 across every screen that uses it.
  back: { width: UI_V22_S2 ? 48 : 40, height: UI_V22_S2 ? 48 : 40, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 17, lineHeight: 21 },
  subRow: { backgroundColor: c.cream, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
  subUnder: { color: c.muted ?? c.navy, fontFamily: theme.fonts.body, fontSize: 12.5, lineHeight: 17 },
  sub: { color: c.onNavyMuted, fontFamily: theme.fonts.body, fontSize: 12, marginTop: 2 },
};
/** Text size follows the phone setting app-wide (src/ui/fontScaleCap.ts). */
const styles = StyleSheet.create(baseStyles as any);
