/**
 * Glossy button card for the Rights tab: a soft light band across the top, a
 * jewel-like icon, and a small press-in. `solid` paints the whole card in the
 * tone (the main card); otherwise only the icon carries it.
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
const DIAGONAL = { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } } as const;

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
      <View style={[styles.face, solid ? styles.faceSolid : styles.faceLight]}>
        <LinearGradient
          pointerEvents="none"
          colors={solid ? tone : ['#FFFFFF', '#F6EFDF']}
          {...(solid ? DIAGONAL : {})}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          pointerEvents="none"
          colors={solid ? ['rgba(255,255,255,0.30)', 'rgba(255,255,255,0.04)'] : ['rgba(255,255,255,1)', 'rgba(255,255,255,0.35)']}
          style={styles.sheen}
        />
        <View style={styles.jewel}>
          <LinearGradient
            pointerEvents="none"
            colors={solid ? ['#F6D78F', '#C9922B'] : tone}
            {...DIAGONAL}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.06)']} style={styles.jewelSheen} />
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

const RADIUS = 20;
const styles = StyleSheet.create({
  shadow: {
    borderRadius: RADIUS,
    marginBottom: theme.spacing.md,
    ...Platform.select({
      web: { boxShadow: '0px 6px 16px rgba(8,43,79,0.12)' } as object,
      ios: { shadowColor: '#082B4F', shadowOpacity: 0.14, shadowRadius: 10, shadowOffset: { width: 0, height: 5 } },
      // Android draws elevation from the background's outline.
      default: { elevation: 4, backgroundColor: '#FFFFFF' },
    }),
  },
  shadowSolid: Platform.select({
    web: { boxShadow: '0px 10px 22px rgba(8,43,79,0.30)' } as object,
    default: { elevation: 7 },
  }) as object,
  pressed: { transform: [{ scale: 0.975 }], opacity: 0.94 },
  face: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, borderRadius: RADIUS, borderWidth: 1, overflow: 'hidden', padding: 14, minHeight: 78 },
  faceLight: { borderColor: 'rgba(232,185,86,0.45)' },
  faceSolid: { borderColor: 'rgba(255,255,255,0.22)', minHeight: 88 },
  sheen: { position: 'absolute', top: 0, left: 0, right: 0, height: '48%', borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },
  jewel: { width: 48, height: 48, borderRadius: 15, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
  jewelSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: '46%', borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  words: { flex: 1 },
  title: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.ink },
  titleSolid: { color: '#FFFFFF', fontSize: 16 },
  sub: { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 17, color: theme.colors.muted, marginTop: 2 },
  subSolid: { color: 'rgba(255,255,255,0.88)' },
  go: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.goldMuted, borderWidth: 1, borderColor: 'rgba(232,185,86,0.55)' },
  goSolid: { backgroundColor: 'rgba(255,255,255,0.18)', borderColor: 'rgba(255,255,255,0.35)' },
});
