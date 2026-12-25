/**
 * Visitor help: "Which passport do you have?" and that embassy's number.
 * The country is always asked, never guessed from the language (DHARA-B020):
 * someone who reads English is not always British.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { shouldDispatch } from '@/src/outbound';
import { openPhone } from '@/src/women/helpActions';
import { EMBASSIES, EMBASSY_KEYS, type EmbassyKey } from '@/src/visitor/embassies';
import { PickerSheet } from '@/src/visitor/PickerSheet';
import { Btn } from '@/src/visitor/ui';
import type { Words } from '@/src/visitor/words';

const C = theme.colors;
const EMBASSY_KEY_STORAGE = 'dhara_visitor_embassy_key';

export function EmbassyCard({ t, buttonLabel, color }: { t: Words; buttonLabel: string; color?: string }) {
  const [country, setCountry] = useState<EmbassyKey | null>(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(EMBASSY_KEY_STORAGE).then((v) => {
      if (v && v in EMBASSIES) setCountry(v as EmbassyKey);
    });
  }, []);

  const pick = (key: string) => {
    setCountry(key as EmbassyKey);
    setPicking(false);
    AsyncStorage.setItem(EMBASSY_KEY_STORAGE, key).catch(() => {});
  };

  return (
    <View>
      {country ? (
        <View style={s.card} testID="visitor-embassy">
          <View style={s.row}>
            <Ionicons name="flag" size={18} color={C.gold} />
            <Text style={s.country}>{t(`c_${country}`)}</Text>
            <Pressable style={s.change} onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={t('change')}>
              <Text style={s.changeText}>{t('change')}</Text>
            </Pressable>
          </View>
          <Text style={s.label}>{t('yourEmb')}</Text>
          {shouldDispatch('dialler') ? (
            <Pressable
              style={s.call}
              onPress={() => { openPhone(EMBASSIES[country]); }}
              accessibilityRole="button"
              accessibilityLabel={t('dialApp', EMBASSIES[country])}
            >
              <Ionicons name="call" size={16} color={C.gold} />
              <Text style={s.phone}>{EMBASSIES[country]}</Text>
            </Pressable>
          ) : <Text style={s.phone} selectable>{EMBASSIES[country]}</Text>}
        </View>
      ) : (
        <Btn label={buttonLabel} icon="flag" color={color} onPress={() => setPicking(true)} testID="visitor-pick-embassy" />
      )}
      <PickerSheet
        t={t}
        visible={picking}
        title={t('whichPass')}
        items={EMBASSY_KEYS.map((key) => ({ key, label: t(`c_${key}`), side: EMBASSIES[key] }))}
        selected={country}
        search
        note={t('notListed')}
        onPick={pick}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.primary, borderRadius: 14, padding: 16, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  country: { flex: 1, fontSize: 15, fontFamily: 'InterExtraBold', color: '#fff' },
  change: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  changeText: { fontSize: 13, fontFamily: 'InterBold', color: C.gold, textDecorationLine: 'underline' },
  label: { fontFamily: 'Inter', fontSize: 13, color: '#D7E5F5' },
  call: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  // Phone numbers read left to right in Arabic too.
  phone: { fontSize: 17, fontFamily: 'InterBold', color: C.gold, marginTop: 4, writingDirection: 'ltr' },
});
