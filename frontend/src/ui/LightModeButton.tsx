/**
 * "Light mode" button at the top of Home (owner, 6 Dec). For people on
 * low-memory phones: one tap swaps live glass for the light look (same layout,
 * solid frosted colour, no live blur) on every screen; another tap swaps back.
 */
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { GLASS_LITE, canSwitchGlass, switchGlassLevel } from './glassGate';

const c = theme.colors;

export function LightModeButton({ compact }: { compact?: boolean }) {
  if (!canSwitchGlass) return null;
  const on = GLASS_LITE;
  return (
    <Pressable
      testID="light-mode-button"
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={on ? 'Light mode is on. Tap to turn on full glass' : 'Light mode for low memory phones. Tap to turn on'}
      onPress={() => switchGlassLevel(on ? 'full' : 'lite')}
      style={({ pressed }) => [s.pill, on && s.pillOn, compact && s.compact, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={on ? 'flash' : 'flash-outline'} size={15} color={on ? '#FFFFFF' : c.navy} />
      {!compact && <Text style={[s.txt, on && s.txtOn]} numberOfLines={1}>Light mode</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 40, paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.paper, borderWidth: 1, borderColor: c.outlineBorder },
  pillOn: { backgroundColor: c.navy, borderColor: c.navy },
  compact: { width: 40, paddingHorizontal: 0, justifyContent: 'center' },
  txt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.navy },
  txtOn: { color: '#FFFFFF' },
});
