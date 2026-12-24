import { View, Text, Pressable, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { guideRef } from '@/src/guide/guideRegistry';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useGlassLevel, LITE_SURFACE } from '../ui/glassGate';
import { useTabBlurTarget } from '../ui/tabBlurTarget';
import { FLOAT_BAR_HEIGHT, floatingBarSide, floatingBarBottom, useKeyboardOpen } from '../ui/floatingTabBar';
import { theme } from '../theme';
import { useAuth } from '../auth';
import { tr } from '../ui18n';
import { FONT_SCALE_CAP } from '../ui/sizeClass';

const c = theme.colors;
// A touch darker than the old flat bar's grey, so labels read on glass.
const INACTIVE = '#43566B';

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
  const router = useRouter();
  const { language } = useAuth();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const lite = useGlassLevel() === 'lite';
  const lang = language.code;
  const activeName = state.routes[state.index].name;
  const askFocused = activeName === 'index';
  // Android: the screen showing behind the bar, which the glass really blurs.
  const blurTarget = useTabBlurTarget(state.routes[state.index].key);

  // On wide web the DesktopFrame sidebar handles navigation — hide the bar.
  // 1200 matches isWideWeb in app/_layout.tsx: at 768 the bar and headers
  // vanished while the sidebar only appeared at 1200, leaving 768–1199 with
  // no navigation and no brand.
  if (Platform.OS === 'web' && width >= 1200) return null;
  // The floating bar steps aside while the keyboard is open.
  if (keyboardOpen) return null;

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
        style={({ pressed }) => [styles.tab, focused && styles.tabActive, pressed && { opacity: 0.65 }]}
        onPress={() => { if (!focused) navigateToTab(route.key); }}
      >
        <Ionicons name={focused ? slot.activeIcon : slot.icon} size={23} color={focused ? c.blue : INACTIVE} />
        <Text style={[styles.label, focused && styles.labelActive, isWide(tr(slot.key, lang)) && styles.labelWide]} numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{tr(slot.key, lang)}</Text>
      </Pressable>
    );
  };

  return (
    <View
      testID="app-bottom-navigation"
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: floatingBarBottom(insets.bottom), left: floatingBarSide(width) + insets.left, right: floatingBarSide(width) + insets.right }]}
    >
      {/* Owner, 6 Dec: a floating glass pill. The screen behind shows through
          softly blurred; a light veil keeps the labels readable on any page. */}
      <View ref={guideRef('tabbar')} style={styles.pill}>
      {lite ? (
        // Light look for weak phones: solid frosted colour, no live blur.
        <View style={[styles.veil, { backgroundColor: LITE_SURFACE }]} pointerEvents="none" />
      ) : (
        <>
      {/* 11 Dec (owner: "more glassy, like a liquid glass"): a real blur on
          Android too (blurTarget = the screen behind), a thinner veil so the
          page shows through, a bright sheen on the upper half and a light
          rim, like a glass lens. */}
      <BlurView
        intensity={40}
        tint={Platform.OS === 'ios' ? 'systemUltraThinMaterialLight' : 'light'}
        blurMethod="dimezisBlurViewSdk31Plus"
        blurTarget={blurTarget}
        style={[StyleSheet.absoluteFill, styles.glass]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.26)']}
        locations={[0, 0.55, 1]}
        style={styles.veil}
      />
      {/* Sheen: light catching the top of the glass. */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.0)']}
        style={styles.sheen}
      />
      {/* Rim: a thin bright edge inside the pill. */}
      <View pointerEvents="none" style={styles.rim} />
        </>
      )}
      <View style={styles.tabs}>
        {LEFT.map(renderTab)}
        {/* Redesign v3: Ask is a flat tab like the others (was a raised gold
            circle). Same behaviour: opens Ask and starts the mic. */}
        <Pressable
          ref={guideRef('tab.ask')}
          testID="tab-ask"
          accessibilityRole="tab"
          accessibilityState={{ selected: askFocused }}
          accessibilityLabel={tr('nav.ask', lang)}
          style={({ pressed }) => [styles.tab, askFocused && styles.tabActive, pressed && { opacity: 0.65 }]}
          onPress={() => router.push({ pathname: '/(tabs)', params: { autostartMic: Date.now().toString() } })}
        >
          <Ionicons name={askFocused ? 'mic' : 'mic-outline'} size={23} color={askFocused ? c.blue : INACTIVE} />
          <Text style={[styles.label, askFocused && styles.labelActive, isWide(tr('nav.ask', lang)) && styles.labelWide]} numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{tr('nav.ask', lang)}</Text>
        </Pressable>
        {RIGHT.map(renderTab)}
      </View>
      </View>
    </View>
  );
}

/** Tamil and Malayalam words are wide: the longer ones go down a size so the tab shows the whole word. */
function isWide(label: string): boolean {
  return label.length > 5 && /[\u0B80-\u0BFF\u0D00-\u0D7F]/.test(label);
}

const baseStyles = {
  wrap: { position: 'absolute', alignItems: 'center' },
  pill: {
    width: '100%', maxWidth: 520, height: FLOAT_BAR_HEIGHT, borderRadius: FLOAT_BAR_HEIGHT / 2, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.75)',
    ...Platform.select({
      web: { boxShadow: '0 12px 32px rgba(11,29,58,0.18), 0 2px 6px rgba(11,29,58,0.08), inset 0 1px 0 rgba(255,255,255,0.9), inset 0 -1px 0 rgba(255,255,255,0.35)' } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
    }),
  },
  // Web: richer colour behind the glass, as real glass bends what is under it.
  glass: Platform.select({ web: { backdropFilter: 'blur(12px) saturate(220%) brightness(1.08)', WebkitBackdropFilter: 'blur(12px) saturate(220%) brightness(1.08)', backgroundColor: 'rgba(255,255,255,0.06)' } as any, default: {} }) as any,
  sheen: { position: 'absolute', top: 0, left: 0, right: 0, height: '52%', borderTopLeftRadius: FLOAT_BAR_HEIGHT / 2, borderTopRightRadius: FLOAT_BAR_HEIGHT / 2 },
  rim: { position: 'absolute', top: 1, left: 1, right: 1, bottom: 1, borderRadius: FLOAT_BAR_HEIGHT / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', borderBottomColor: 'rgba(255,255,255,0.2)' },
  veil: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,  },
  tabs: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  tab: { flex: 1, minHeight: 52, justifyContent: 'center', alignItems: 'center', gap: 0, paddingHorizontal: 2, borderRadius: 26 },
  // Selected tab: a small glass drop inside the bar.
  tabActive: { backgroundColor: 'rgba(255,255,255,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
  label: { color: INACTIVE, fontSize: theme.type.tab, lineHeight: 16, fontFamily: theme.fonts.bodyMedium, textAlign: 'center', textShadowColor: 'rgba(255,255,255,0.85)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 0 } },
  labelWide: { fontSize: 10.5, maxWidth: 80, marginHorizontal: -8 },
  labelActive: { color: c.blue, fontFamily: theme.fonts.bodyBold },
};
/** Text size follows the phone setting app-wide (src/ui/fontScaleCap.ts). */
const styles = StyleSheet.create(baseStyles as any);
