/** Visitor help: the numbers and rules of the state the visitor is in. */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { openExternal, shouldDispatch } from '@/src/outbound';
import { openPhone } from '@/src/women/helpActions';
import { FRRO_URL, TOURIST_HELPLINE } from '@/src/visitor/embassies';
import { useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { stateRules } from '@/src/visitor/stateRules';
import { Banner, Body, Btn, Card, Small, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { wordsFor, type WordKey } from '@/src/visitor/words';

const C = theme.colors;
const RULES = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'] as const;

export default function VisitorStateRules() {
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);
  const rules = stateRules(session.indianState);
  const numbers: [string, WordKey][] = [['112', 'dialS'], [TOURIST_HELPLINE, 'p4b']];
  if (rules.womensHelpline) numbers.push(['181', 'n181']);
  if (rules.tourismNumber) numbers.push([rules.tourismNumber, 'nState']);
  // Opens the dialler where there is one; the person still presses call.
  const canDial = shouldDispatch('dialler');

  return (
    <VisitorPage t={t} title="st">
      <Banner icon="map-outline" title={session.indianStateName} sub={t('stS')} color={C.primary} />

      <Card title={t('n1')} icon="call-outline" color={C.primary}>
        {numbers.map(([number, label]) => (
          <Pressable
            key={number}
            style={s.row}
            disabled={!canDial}
            onPress={() => { openPhone(number.replace(/ /g, '')); }}
            accessibilityRole={canDial ? 'button' : 'text'}
            accessibilityLabel={`${number}. ${t(label)}`}
          >
            <Text style={s.number} selectable={!canDial}>{number}</Text>
            <Text style={s.label}>{t(label)}</Text>
            {canDial && <Ionicons name="call" size={18} color={C.primary} />}
          </Pressable>
        ))}
        {rules.touristPolice && <Body>{t('tp')}</Body>}
      </Card>

      <Card title={t('permT')} icon="document-text-outline" color={C.primary}>
        <Body>{t(rules.permit)}</Body>
        {rules.permitFromFrro && (
          <>
            <Body>{t('permHow')}</Body>
            <Btn label={t('frroBtn')} icon="globe-outline" color={C.primary} onPress={() => { openExternal(FRRO_URL).catch(() => {}); }} />
          </>
        )}
      </Card>

      <Card title={t('alcT')} icon="wine-outline" color={C.primary}>
        <Body>{t(rules.alcohol)}</Body>
      </Card>

      <Card title={t('ruT')} icon="list-outline" color={C.primary}>
        {RULES.map((key) => (
          <View key={key} style={s.rule}>
            <View style={s.dot} />
            <Text style={s.ruleText}>{t(key)}</Text>
          </View>
        ))}
      </Card>
      <Small>{t('stTop')}</Small>
    </VisitorPage>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: C.divider,
  },
  // Phone numbers read left to right in Arabic too.
  number: { minWidth: 118, fontFamily: 'InterExtraBold', fontSize: 16, color: C.primary, writingDirection: 'ltr' },
  label: { flex: 1, fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: C.onSurface },
  rule: { flexDirection: 'row', gap: 10, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary, marginTop: 7 },
  ruleText: { flex: 1, fontFamily: 'Inter', fontSize: 13, lineHeight: 20, color: C.onSurface },
});
