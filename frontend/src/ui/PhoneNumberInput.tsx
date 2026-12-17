/**
 * 17 Dec 2026 (Callistus): phone box with +91 already filled in and a
 * small country-code button in front of it to change the code.
 *
 * value / onChangeText carry the whole number ("+91 98765 43210"), so the
 * screens and the server keep working with one text value.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, Modal, FlatList, StyleSheet, StyleProp, TextStyle, ViewStyle, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { Country, countryByIso, flagOf, searchCountries, splitPhone, DEFAULT_COUNTRY_ISO } from '@/src/phoneCountry';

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
  const [query, setQuery] = useState('');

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

  const list = useMemo(() => searchCountries(query), [query]);
  const pick = (c: Country) => {
    setCountry(c); setOpen(false); setQuery('');
    send(c, national);
  };

  return (
    <>
      <View style={[styles.box, boxOnly(boxStyle), styles.row, hasError && styles.boxError]} testID={`${testID}-box`}>
        <Pressable
          testID={`${testID}-country`}
          onPress={() => setOpen(true)}
          style={styles.codeBtn}
          accessibilityRole="button"
          accessibilityLabel={`Country code plus ${country.dial}, ${country.name}. Tap to change`}
          hitSlop={6}
        >
          <Text style={styles.flag}>{flagOf(country.iso)}</Text>
          <Text style={styles.code}>+{country.dial}</Text>
          <Ionicons name="chevron-down" size={14} color={theme.colors.onSurfaceSecondary} />
        </Pressable>
        <View style={styles.divider} />
        <TextInput
          ref={inputRef}
          testID={testID}
          style={styles.input}
          returnKeyType={returnKeyType}
          blurOnSubmit={!onSubmitEditing}
          value={national}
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

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} testID={`${testID}-country-backdrop`}>
          <Pressable style={styles.sheet} onPress={() => {}} testID={`${testID}-country-sheet`}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Country code</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" testID={`${testID}-country-close`}>
                <Ionicons name="close" size={20} color={theme.colors.onSurfaceSecondary} />
              </Pressable>
            </View>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={theme.colors.onSurfaceTertiary} />
              <TextInput
                testID={`${testID}-country-search`}
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search country or code"
                placeholderTextColor={theme.colors.onSurfaceTertiary}
                autoCorrect={false}
              />
            </View>
            <FlatList
              data={list}
              keyExtractor={(c) => c.iso}
              keyboardShouldPersistTaps="handled"
              style={styles.list}
              initialNumToRender={20}
              ListEmptyComponent={<Text style={styles.empty}>No country found.</Text>}
              renderItem={({ item }) => {
                const on = item.iso === country.iso;
                return (
                  <Pressable
                    testID={`${testID}-country-${item.iso}`}
                    onPress={() => pick(item)}
                    style={({ pressed }) => [styles.rowItem, on && styles.rowOn, pressed && styles.rowPressed]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={styles.flag}>{flagOf(item.iso)}</Text>
                    <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.rowDial}>+{item.dial}</Text>
                    {on && <Ionicons name="checkmark" size={16} color={theme.colors.brand} />}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export { countryByIso, DEFAULT_COUNTRY_ISO };

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, backgroundColor: theme.colors.paper, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 0, paddingVertical: 0 },
  boxError: { borderColor: '#C0392B' },
  codeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 12, paddingRight: 8, alignSelf: 'stretch' },
  flag: { fontSize: 16 },
  code: { fontFamily: 'InterSemiBold', fontSize: 14, color: theme.colors.onSurface },
  divider: { width: 1, alignSelf: 'stretch', marginVertical: 8, backgroundColor: theme.colors.border },
  input: {
    flex: 1, paddingHorizontal: 10, paddingVertical: 10, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null),
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(8,43,79,0.35)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  sheet: { width: '100%', maxWidth: 380, maxHeight: '75%', backgroundColor: theme.colors.background, borderRadius: 20, padding: 16 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sheetTitle: { fontFamily: 'InterSemiBold', fontSize: 15, color: theme.colors.onSurface },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, paddingHorizontal: 10, backgroundColor: theme.colors.paper, marginBottom: 8 },
  searchInput: { flex: 1, paddingVertical: 9, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null) },
  list: { flexGrow: 0 },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 8, borderRadius: 10 },
  rowOn: { backgroundColor: theme.colors.surfaceSecondary },
  rowPressed: { opacity: 0.7 },
  rowName: { flex: 1, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface },
  rowDial: { fontFamily: 'InterSemiBold', fontSize: 13, color: theme.colors.onSurfaceSecondary },
  empty: { textAlign: 'center', paddingVertical: 20, fontFamily: 'Inter', color: theme.colors.onSurfaceTertiary },
});
