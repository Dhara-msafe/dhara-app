/**
 * Asks once, on the pages whose content it is about, before anything private
 * leaves the phone (29 Dec 2026). The answer can be changed in Settings.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { shieldColors } from '../shieldTheme';
import { focusRingStyle } from '../a11yFocus';
import { useAccountCopy } from './useAccountCopy';

export const COPY_BODY = 'If you change or reset your phone, your safety plan, safety phrases, notices, missing person answers and fraud checklist come back when you sign in. The copy is locked (encrypted) on DHARA\'s server. You can turn it off in Settings any time, and the copy is deleted.';

export function AccountCopyCard({ dark = false }: { dark?: boolean }) {
  const { available, asked, choose } = useAccountCopy();
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [failed, setFailed] = useState(false);
  if (!available || asked) return null;
  const pick = async (on: boolean) => {
    if (busy) return;
    setBusy(on ? 'yes' : 'no'); setFailed(false);
    const ok = await choose(on);
    setBusy(null); setFailed(!ok);
  };
  const ink = dark ? shieldColors.text : theme.colors.navy;
  return (
    <View style={[s.card, dark && s.cardDark]} testID="account-copy-card">
      <View style={s.head}>
        <Ionicons name="lock-closed-outline" size={20} color={ink} />
        <Text style={[s.title, { color: ink }]}>Keep a copy in your account?</Text>
      </View>
      <Text style={[s.body, dark && { color: shieldColors.textMuted }]}>{COPY_BODY}</Text>
      {failed && <Text style={[s.failed, dark && { color: shieldColors.gold }]} accessibilityRole="alert">Could not save your choice. Check your internet and try again.</Text>}
      <Pressable testID="account-copy-yes" disabled={!!busy} onPress={() => { void pick(true); }} style={(st) => [s.yes, dark && s.yesDark, focusRingStyle(st)]} accessibilityRole="button" accessibilityLabel="Yes, keep a copy">
        {busy === 'yes' ? <ActivityIndicator color={dark ? theme.colors.navy : '#fff'} /> : <Text style={[s.yesTxt, dark && { color: theme.colors.navy }]}>Yes, keep a copy</Text>}
      </Pressable>
      <Pressable testID="account-copy-no" disabled={!!busy} onPress={() => { void pick(false); }} style={(st) => [s.no, focusRingStyle(st)]} accessibilityRole="button" accessibilityLabel="No, only on this phone">
        {busy === 'no' ? <ActivityIndicator color={ink} /> : <Text style={[s.noTxt, { color: ink }]}>No, only on this phone</Text>}
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.colors.surface, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.lines, padding: 16, marginBottom: 14 },
  cardDark: { backgroundColor: shieldColors.cardBg, borderColor: shieldColors.cardBorder },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  title: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21, color: theme.colors.ink },
  failed: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, lineHeight: 19, color: theme.colors.error, marginTop: 8 },
  yes: { minHeight: 48, borderRadius: 12, backgroundColor: theme.colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10, marginTop: 14 },
  yesDark: { backgroundColor: '#fff' },
  yesTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 15, textAlign: 'center' },
  no: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10, marginTop: 4 },
  noTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 15, textAlign: 'center' },
});
