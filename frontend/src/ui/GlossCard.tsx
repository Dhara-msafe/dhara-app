/**
 * Button card for the Rights tab. Plain and flat (24 Dec 2026): a white card
 * with a thin border and a coloured icon, no shine. `solid` paints the whole
 * card in the tone (the main card); otherwise only the icon carries it.
 * The name is kept so the screens that use it need no change.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';

export type GlossTone = readonly [string, string];

type Props = {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: GlossTone;
  solid?: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
};

const DEFAULT_TONE: GlossTone = [theme.colors.primaryMid, theme.colors.navy];

export function GlossCard({ title, subtitle, icon, tone = DEFAULT_TONE, solid, onPress, testID, accessibilityLabel, accessibilityHint }: Props) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={(st) => [styles.shadow, solid && styles.shadowSolid, st.pressed && styles.pressed, focusRingStyle(st)]}
    >
      <View style={[styles.face, solid ? [styles.faceSolid, { backgroundColor: tone[1] }] : styles.faceLight]}>
        <View style={[styles.jewel, { backgroundColor: solid ? theme.colors.gold : tone[0] }]}>
          <Ionicons name={icon} size={24} color={solid ? theme.colors.deepNavy : '#FFFFFF'} />
        </View>
        <View style={styles.words}>
          <Text style={[styles.title, solid && styles.titleSolid]}>{title}</Text>
          <Text style={[styles.sub, solid && styles.subSolid]}>{subtitle}</Text>
        </View>
        <View style={[styles.go, solid && styles.goSolid]}>
          <Ionicons name="arrow-forward" size={16} color={solid ? '#FFFFFF' : theme.colors.goldText} />
        </View>
      </View>
    </Pressable>
  );
}

const RADIUS = 14;
const styles = StyleSheet.create({
  shadow: { borderRadius: RADIUS, marginBottom: theme.spacing.md },
  shadowSolid: {},
  pressed: { opacity: 0.85 },
  face: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, borderRadius: RADIUS, borderWidth: 1, padding: 14, minHeight: 78 },
  faceLight: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
  faceSolid: { borderColor: 'transparent', minHeight: 88 },
  jewel: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1 },
  title: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.ink },
  titleSolid: { color: '#FFFFFF', fontSize: 16 },
  sub: { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 17, color: theme.colors.muted, marginTop: 2 },
  subSolid: { color: 'rgba(255,255,255,0.88)' },
  go: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.goldMuted },
  goSolid: { backgroundColor: 'rgba(255,255,255,0.16)' },
});
