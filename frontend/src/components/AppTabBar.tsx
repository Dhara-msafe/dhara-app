import { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { theme } from '../theme';
import { useAuth } from '../auth';
import { tr } from '../ui18n';
import { FONT_SCALE_CAP } from '../ui/sizeClass';
import { useFontScale } from '../hooks/useFontScale';
import { createScaledStyles } from '../fontScaling';

const c = theme.colors;

// expo-router 58 passes `navigateToTab` instead of `navigation` on its tabBar callback.
// Use a loose structural type so the assignment is compatible with any tabBar prop signature.
type TabBarProps = {
  state: {
    routes: Array<{ key: string; name: string; params?: object }>;
    index: number;
  };
  navigateToTab: (routeKey: string) => void;
  insets: EdgeInsets;
};

type Slot = { name: string; key: string; icon: any; activeIcon: any };
const LEFT: Slot[] = [
  { name: 'home',   key: 'nav.home',   icon: 'home-outline',   activeIcon: 'home' },
  { name: 'rights', key: 'nav.rights', icon: 'book-outline',   activeIcon: 'book' },
];
const RIGHT: Slot[] = [
  { name: 'myfiles', key: 'nav.myfiles', icon: 'folder-outline', activeIcon: 'folder' },
  { name: 'me',      key: 'nav.me',      icon: 'person-outline', activeIcon: 'person' },
];

export function AppTabBar({ state, navigateToTab }: TabBarProps) {
  // Text follows the phone's font size setting (PR 108).
  const fontScale = useFontScale();
  const styles = useMemo(() => StyleSheet.create(createScaledStyles(baseStyles, fontScale) as any), [fontScale]);
  const router = useRouter();
  const { language } = useAuth();
  const { width } = useWindowDimensions();
  const lang = language.code;
  const activeName = state.routes[state.index].name;
  const askFocused = activeName === 'index';

  // On wide web the DesktopFrame sidebar handles navigation — hide the bar.
  // 1200 matches isWideWeb in app/_layout.tsx: at 768 the bar and headers
  // vanished while the sidebar only appeared at 1200, leaving 768–1199 with
  // no navigation and no brand.
  if (Platform.OS === 'web' && width >= 1200) return null;

  const renderTab = (slot: Slot) => {
    const route = state.routes.find((r) => r.name === slot.name);
    if (!route) return null;
    const focused = state.routes[state.index].key === route.key;
    return (
      <Pressable
        key={slot.name}
        testID={`tab-${slot.name}`}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={tr(slot.key, lang)}
        style={({ pressed }) => [styles.tab, pressed && { opacity: 0.65 }]}
        onPress={() => { if (!focused) navigateToTab(route.key); }}
      >
        <Ionicons name={focused ? slot.activeIcon : slot.icon} size={23} color={focused ? c.blue : c.tabInactive} />
        <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{tr(slot.key, lang)}</Text>
      </Pressable>
    );
  };

  return (
    <View testID="app-bottom-navigation" style={styles.wrap}>
      {/* Owner, 5 Dec: the Ask disclaimer moved to the light red strip at the
          top of the Ask screen, so nothing sits above the tab bar. */}
      <View style={styles.tabs}>
        {LEFT.map(renderTab)}
        {/* Redesign v3: Ask is a flat tab like the others (was a raised gold
            circle). Same behaviour: opens Ask and starts the mic. */}
        <Pressable
          testID="tab-ask"
          accessibilityRole="tab"
          accessibilityState={{ selected: askFocused }}
          accessibilityLabel={tr('nav.ask', lang)}
          style={({ pressed }) => [styles.tab, pressed && { opacity: 0.65 }]}
          onPress={() => router.push({ pathname: '/(tabs)', params: { autostartMic: Date.now().toString() } })}
        >
          <Ionicons name={askFocused ? 'mic' : 'mic-outline'} size={23} color={askFocused ? c.blue : c.tabInactive} />
          <Text style={[styles.label, askFocused && styles.labelActive]} numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{tr('nav.ask', lang)}</Text>
        </Pressable>
        {RIGHT.map(renderTab)}
      </View>
    </View>
  );
}

const baseStyles = {
  wrap: { backgroundColor: c.surface, flexShrink: 0 },
  // Redesign v3: five flat tabs, 58 tall (prototype .footer-nav).
  tabs: { flexDirection: 'row', alignItems: 'stretch', minHeight: 50, paddingHorizontal: 6, paddingVertical: 3, borderTopWidth: 1, borderColor: '#E6DFD1' },
  tab: { flex: 1, minHeight: 52, justifyContent: 'center', alignItems: 'center', gap: 2, paddingHorizontal: 2 },
  label: { color: c.tabInactive, fontSize: theme.type.tab, lineHeight: 16, fontFamily: theme.fonts.bodyMedium, textAlign: 'center' },
  labelActive: { color: c.blue, fontFamily: theme.fonts.bodyBold },
};
/** Unscaled styles for helpers outside the component. */
const styles = StyleSheet.create(baseStyles as any);
