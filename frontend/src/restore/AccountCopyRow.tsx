/** Settings > the switch for the private copy in the account. Off asks first: it deletes the copy. */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { crossAlert } from '../utils/crossAlert';
import { COPY_BODY } from './AccountCopyCard';
import { useAccountCopy } from './useAccountCopy';

const FAILED = 'Could not save your choice. Check your internet and try again.';

export function AccountCopyRow() {
  const { available, on, choose } = useAccountCopy();
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  const set = async (v: boolean) => {
    setBusy(true);
    const ok = await choose(v);
    setBusy(false);
    if (!ok) crossAlert('Copy in your account', FAILED);
  };
  const change = (v: boolean) => {
    if (busy) return;
    if (v) crossAlert('Keep a copy in your account?', COPY_BODY, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes, keep a copy', onPress: () => { void set(true); } },
    ]);
    else crossAlert('Delete the copy in your account?', 'What is on this phone stays. If you change or reset your phone, these items will not come back.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete the copy', style: 'destructive', onPress: () => { void set(false); } },
    ]);
  };
  return (
    <View style={s.row} testID="row-account-copy">
      <View style={s.icon}><Ionicons name="lock-closed-outline" size={20} color={theme.colors.brand} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>Copy in your account</Text>
        <Text style={s.sub}>{on ? 'On · your safety plan, phrases and notices come back on a new phone' : 'Off · your safety plan, phrases and notices are only on this phone'}</Text>
      </View>
      {busy ? <ActivityIndicator color={theme.colors.brand} /> : (
        <Switch testID="account-copy-switch" accessibilityLabel="Copy in your account" accessibilityRole="switch" accessibilityState={{ checked: on }}
          value={on} onValueChange={change} trackColor={{ true: theme.colors.brandSecondary, false: theme.colors.borderStrong }} thumbColor={theme.colors.surface} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 12, paddingHorizontal: 14, backgroundColor: theme.colors.paper, borderRadius: theme.radius.md, marginBottom: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border },
  icon: { width: 40, height: 40, borderRadius: 11, backgroundColor: theme.colors.navySoft, alignItems: 'center', justifyContent: 'center' },
  title: { color: theme.colors.onSurface, fontFamily: 'InterSemiBold', fontSize: 14, lineHeight: 19 },
  sub: { color: theme.colors.onSurfaceSecondary, fontFamily: 'Inter', fontSize: 12, lineHeight: 17, marginTop: 2 },
});
