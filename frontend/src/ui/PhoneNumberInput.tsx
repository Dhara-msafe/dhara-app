/**
 * 17 Dec 2026 (Callistus): phone box with +91 already filled in and a
 * small country-code button in front of it to change the code.
 *
 * value / onChangeText carry the whole number ("+91 98765 43210"), so the
 * screens and the server keep working with one text value.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, Modal, SectionList, StyleSheet, StyleProp, TextStyle, ViewStyle, Platform, Animated, Easing } from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { GLASS_LITE } from '@/src/ui/glassGate';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { Country, countryByIso, flagOf, searchCountries, splitPhone, DEFAULT_COUNTRY_ISO, SUGGESTED_COUNT } from '@/src/phoneCountry';

type Props = {
  value: string;
  onChangeText: (full: string) => void;
  testID?: string;
  /** Style of the outer box (border, radius, background), taken from the screen's own input style. */
  boxStyle?: StyleProp<ViewStyle | TextStyle>;
  placeholderTextColor?: string;
  hasError?: boolean;
  onSubmitEditing?: () => void;
  /** Ref to the number box (so a previous field can move focus here). */
  inputRef?: React.Ref<any>;
  placeholder?: string;
  returnKeyType?: 'next' | 'done';
};

function emit(country: Country, national: string): string {
  const n = national.replace(/^\s+/, '');
  return n ? `+${country.dial} ${n}` : '';
}

const BOX_KEYS = ['borderWidth', 'borderColor', 'borderRadius', 'backgroundColor', 'minHeight'];
function boxOnly(style: Props['boxStyle']): ViewStyle {
  const flat = (StyleSheet.flatten(style as any) || {}) as Record<string, any>;
  const out: Record<string, any> = {};
  for (const k of BOX_KEYS) if (flat[k] != null) out[k] = flat[k];
  return out;
}

export function PhoneNumberInput({ value, onChangeText, testID = 'phone', boxStyle, placeholderTextColor, hasError, onSubmitEditing, inputRef, placeholder, returnKeyType }: Props) {
  const first = useMemo(() => splitPhone(value), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [country, setCountry] = useState<Country>(first.country);
  const [national, setNational] = useState(first.national);
  const lastEmitted = useRef(value);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);

  // The screen changed the value itself (e.g. user data arrived): read it again.
  useEffect(() => {
    if (value === lastEmitted.current) return;
    const s = splitPhone(value, country.iso);
    setCountry(s.country); setNational(s.national);
    lastEmitted.current = value;
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (c: Country, n: string) => {
    const full = emit(c, n);
    lastEmitted.current = full;
    onChangeText(full);
  };

  const pick = (c: Country) => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    setCountry(c);
    send(c, national);
  };

  // Soft press on the code chip.
  const press = useRef(new Animated.Value(1)).current;
  const nativeDriver = Platform.OS !== 'web';
  const squeeze = (to: number) => Animated.spring(press, { toValue: to, useNativeDriver: nativeDriver, speed: 40, bounciness: 6 }).start();

  return (
    <>
      <View style={[styles.box, boxOnly(boxStyle), styles.row, focused && styles.boxFocused, hasError && styles.boxError]} testID={`${testID}-box`}>
        <Animated.View style={{ transform: [{ scale: press }] }}>
          <Pressable
            testID={`${testID}-country`}
            onPress={() => setOpen(true)}
            onPressIn={() => squeeze(0.95)}
            onPressOut={() => squeeze(1)}
            style={styles.codeChip}
            accessibilityRole="button"
            accessibilityLabel={`Country code plus ${country.dial}, ${country.name}. Tap to change`}
            hitSlop={6}
          >
            <View style={styles.flagDot}><Text style={styles.flagSmall}>{flagOf(country.iso)}</Text></View>
            <Text style={styles.code}>+{country.dial}</Text>
            <Ionicons name="chevron-down" size={13} color={theme.colors.darkGold} />
          </Pressable>
        </Animated.View>
        <TextInput
          ref={inputRef}
          testID={testID}
          style={styles.input}
          returnKeyType={returnKeyType}
          blurOnSubmit={!onSubmitEditing}
          value={national}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={(t) => {
            // Someone pasted a whole "+44 ..." number: switch the code for them.
            if (/^\s*(\+|00)\d/.test(t)) {
              const s = splitPhone(t, country.iso);
              setCountry(s.country); setNational(s.national); send(s.country, s.national);
              return;
            }
            setNational(t); send(country, t);
          }}
          placeholder={placeholder || (country.iso === 'IN' ? '98765 43210' : 'Phone number')}
          placeholderTextColor={placeholderTextColor || theme.colors.onSurfaceTertiary}
          keyboardType="phone-pad"
          autoComplete="tel-national"
          textContentType="telephoneNumber"
          maxLength={18}
          accessibilityLabel="Phone number"
          onSubmitEditing={onSubmitEditing}
        />
      </View>

      <CountrySheet visible={open} selected={country} testID={testID} onPick={pick} onClose={() => setOpen(false)} />
    </>
  );
}

/** 17 Dec 2026 (Callistus: "a classy touch"): frosted glass card that
 *  fades + rises in, suggested countries first, round flags, code tags. */
function CountrySheet({ visible, selected, testID, onPick, onClose }: {
  visible: boolean; selected: Country; testID: string; onPick: (c: Country) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [mounted, setMounted] = useState(visible);
  const a = useRef(new Animated.Value(0)).current;
  const nativeDriver = Platform.OS !== 'web';
  useEffect(() => {
    if (visible) {
      setMounted(true); setQuery('');
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = useCallback((then?: () => void) => {
    Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: nativeDriver })
      .start(() => { setMounted(false); then?.(); onClose(); });
  }, [a, nativeDriver, onClose]);

  const sections = useMemo(() => {
    const list = searchCountries(query);
    if (query.trim()) return [{ title: list.length ? 'Results' : '', data: list }];
    return [
      { title: 'Suggested', data: list.slice(0, SUGGESTED_COUNT) },
      { title: 'All countries', data: list.slice(SUGGESTED_COUNT) },
    ];
  }, [query]);

  const cardAnim = {
    opacity: a,
    transform: [
      { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
      { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
    ],
  };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={() => leave()}>
      <View style={styles.backdropWrap}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: a }]}>
          {!GLASS_LITE && <BlurView intensity={14} tint="light" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, styles.backdropTint]} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => leave()} testID={`${testID}-country-backdrop`} accessibilityLabel="Close country list" />
        <Animated.View style={[styles.sheet, cardAnim]} testID={`${testID}-country-sheet`}>
          {!GLASS_LITE && <View pointerEvents="none" style={styles.sheen} />}
          <View style={styles.sheetHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>Country code</Text>
              <Text style={styles.sheetSub}>
                Now <Text style={styles.sheetSubStrong}>{flagOf(selected.iso)} {selected.name} · +{selected.dial}</Text>
              </Text>
            </View>
            <Pressable onPress={() => leave()} hitSlop={10} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close" testID={`${testID}-country-close`}>
              <Ionicons name="close" size={16} color={theme.colors.onSurface} />
            </Pressable>
          </View>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={15} color={theme.colors.onSurfaceTertiary} />
            <TextInput
              testID={`${testID}-country-search`}
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search country or code"
              placeholderTextColor={theme.colors.onSurfaceTertiary}
              autoCorrect={false}
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={16} color={theme.colors.onSurfaceTertiary} />
              </Pressable>
            )}
          </View>
          <SectionList
            sections={sections}
            keyExtractor={(c) => c.iso}
            keyboardShouldPersistTaps="handled"
            stickySectionHeadersEnabled={false}
            style={styles.list}
            initialNumToRender={20}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={<Text style={styles.empty}>No country found.</Text>}
            renderSectionHeader={({ section }) => (section.title ? <Text style={styles.sectionHead}>{section.title}</Text> : null)}
            renderItem={({ item }) => {
              const on = item.iso === selected.iso;
              return (
                <Pressable
                  testID={`${testID}-country-${item.iso}`}
                  onPress={() => { onPick(item); leave(); }}
                  style={({ pressed }) => [styles.rowItem, on && styles.rowOn, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${item.name}, plus ${item.dial}`}
                >
                  <View style={[styles.flagBubble, on && styles.flagBubbleOn]}><Text style={styles.flagBig}>{flagOf(item.iso)}</Text></View>
                  <Text style={[styles.rowName, on && styles.rowNameOn]} numberOfLines={1}>{item.name}</Text>
                  <View style={[styles.dialTag, on && styles.dialTagOn]}>
                    <Text style={[styles.rowDial, on && styles.rowDialOn]}>+{item.dial}</Text>
                  </View>
                  {on && <View style={styles.checkDot}><Ionicons name="checkmark" size={12} color="#FFFFFF" /></View>}
                </Pressable>
              );
            }}
          />
        </Animated.View>
      </View>
    </Modal>
  );
}

export { countryByIso, DEFAULT_COUNTRY_ISO };

const ink = theme.colors.onSurface;
const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, backgroundColor: theme.colors.paper, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 0, paddingVertical: 0, paddingLeft: 5 },
  boxFocused: { borderColor: '#C9A75A' },
  boxError: { borderColor: '#C0392B' },
  codeChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingLeft: 5, paddingRight: 9, paddingVertical: 5, borderRadius: 999,
    backgroundColor: theme.colors.surfaceSecondary, borderWidth: 1, borderColor: '#EADFC8',
  },
  flagDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  flagSmall: { fontSize: 14, lineHeight: 18 },
  code: { fontFamily: 'InterSemiBold', fontSize: 14, color: ink, letterSpacing: 0.2 },
  input: {
    flex: 1, paddingHorizontal: 10, paddingVertical: 10, fontFamily: 'Inter', fontSize: 14, color: ink, letterSpacing: 0.3,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null),
  },

  backdropWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 },
  backdropTint: { backgroundColor: GLASS_LITE ? 'rgba(14,39,64,0.45)' : 'rgba(14,39,64,0.16)' },
  sheet: {
    width: '100%', maxWidth: 380, height: '72%', maxHeight: 620, borderRadius: 28, padding: 18, paddingBottom: 8, overflow: 'hidden',
    backgroundColor: GLASS_LITE ? 'rgba(255,253,248,0.98)' : 'rgba(255,253,248,0.90)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    ...Platform.select({
      web: {
        backdropFilter: 'blur(18px) saturate(160%)', WebkitBackdropFilter: 'blur(18px) saturate(160%)',
        boxShadow: '0 24px 60px rgba(11,29,58,0.22), inset 0 1px 0 rgba(255,255,255,1)',
      } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.2, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
    }),
  },
  sheen: {
    position: 'absolute', left: 0, right: 0, top: 0, height: 90,
    ...Platform.select({
      web: { backgroundImage: 'linear-gradient(rgba(255,255,255,0.7), rgba(255,255,255,0))' } as any,
      default: { backgroundColor: 'rgba(255,255,255,0.35)', height: 40 },
    }),
  },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12, gap: 10 },
  sheetTitle: { fontFamily: theme.fonts.displayBold, fontSize: 18, color: ink, letterSpacing: -0.2 },
  sheetSub: { fontFamily: 'Inter', fontSize: 12, color: theme.colors.onSurfaceTertiary, marginTop: 3 },
  sheetSubStrong: { fontFamily: 'InterSemiBold', color: theme.colors.darkGold },
  closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(16,42,69,0.06)', alignItems: 'center', justifyContent: 'center' },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingHorizontal: 14,
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECE4D4', marginBottom: 6,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontFamily: 'Inter', fontSize: 14, color: ink, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null) },
  list: { flex: 1 },
  sectionHead: {
    fontFamily: 'InterSemiBold', fontSize: 10.5, letterSpacing: 1.2, textTransform: 'uppercase',
    color: theme.colors.darkGold, marginTop: 12, marginBottom: 4, marginLeft: 6,
  },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 14, marginVertical: 1 },
  rowOn: { backgroundColor: 'rgba(232,185,86,0.16)' },
  rowPressed: { backgroundColor: 'rgba(16,42,69,0.05)' },
  flagBubble: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EFE8D8', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  flagBubbleOn: { borderColor: '#E8B956' },
  flagBig: { fontSize: 18, lineHeight: 22 },
  rowName: { flex: 1, fontFamily: 'Inter', fontSize: 14, color: ink },
  rowNameOn: { fontFamily: 'InterSemiBold' },
  dialTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(16,42,69,0.05)' },
  dialTagOn: { backgroundColor: '#FFFFFF' },
  rowDial: { fontFamily: 'InterSemiBold', fontSize: 12, color: theme.colors.onSurfaceSecondary, letterSpacing: 0.2 },
  rowDialOn: { color: ink },
  checkDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: ink, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', paddingVertical: 24, fontFamily: 'Inter', color: theme.colors.onSurfaceTertiary },
});
