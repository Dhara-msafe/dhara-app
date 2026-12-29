/**
 * Visitor help: visa dates and overstay.
 * Amounts: Ministry of Home Affairs notification of 16 Sep 2025 under the
 * Immigration and Foreigners Act, 2025 (in force since 1 Sep 2025).
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { theme } from '@/src/theme';
import { openExternal } from '@/src/outbound';
import { FRRO_URL } from '@/src/visitor/embassies';
import { getStateLocalLang, useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { Banner, Body, Btn, Small, SpeakForMe, Step, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { wordsFor } from '@/src/visitor/words';

const C = theme.colors;
const VISA_URL = 'https://indianvisaonline.gov.in/evisa/';
const OVERSTAY = [
  ['d1', '₹10,000'],
  ['d2', '₹20,000'],
  ['d3', '₹50,000'],
  ['d4', '₹1,00,000'],
  ['d5', '₹2,00,000 – ₹3,00,000'],
] as const;

export default function VisitorVisaFRRO() {
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);
  const openFrro = () => { openExternal(FRRO_URL).catch(() => {}); };

  return (
    <VisitorPage t={t} title="visa">
      <Banner icon="calendar-outline" title={t('visa')} sub={t('visaS')} color={C.primary} />
      <Step n={1} title={t('v1')} color={C.primary}>
        <Body>{t('v1b')}</Body>
        <Btn label={t('v1btn')} icon="globe-outline" color={C.primary} onPress={() => { openExternal(VISA_URL).catch(() => {}); }} />
      </Step>
      <Step n={2} title={t('v2')} color={C.primary}>
        <Body>{t('v2b')}</Body>
      </Step>
      <Step n={3} title={t('v3')} color={C.primary}>
        <Body>{t('v3b')}</Body>
        <Btn label={t('frroBtn')} icon="globe-outline" color={C.primary} onPress={openFrro} />
      </Step>
      <Step n={4} title={t('v4')} color={C.primary}>
        <Body>{t('v4b')}</Body>
        <View style={s.table}>
          {OVERSTAY.map(([days, amount]) => (
            <View key={days} style={s.row}>
              <Text style={s.days}>{t(days)}</Text>
              <Text style={s.amount}>{amount}</Text>
            </View>
          ))}
        </View>
        <Small>{t('vnat')}</Small>
        <Body>{t('vset')}</Body>
        <SpeakForMe t={t} phrase="visa" lang={getStateLocalLang(session.indianState).code} />
      </Step>
    </VisitorPage>
  );
}

const s = StyleSheet.create({
  table: { marginTop: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.divider },
  days: { flex: 1, fontFamily: 'Inter', fontSize: 13, color: C.onSurface },
  amount: { fontFamily: 'InterBold', fontSize: 13, color: C.onSurface, writingDirection: 'ltr' },
});
