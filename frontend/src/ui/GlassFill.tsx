/**
 * Liquid-glass face for small surfaces (cards, tabs, buttons): a soft tint, a
 * light band across the top and a thin bright rim, drawn behind the content.
 *
 * It uses no live blur, so a long list scrolls smoothly, and the light look
 * for weak phones (glassGate) draws nothing: the parent's own flat colour
 * stays. Put it first inside a parent that has the same borderRadius.
 */
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GLASS_LITE } from './glassGate';

const TONES = {
  clear: { fill: ['#FFFFFF', '#FBF5E8'], sheen: ['rgba(255,255,255,1)', 'rgba(255,255,255,0.2)'], rim: 'rgba(255,255,255,0.95)' },
  navy: { fill: ['#1B4B80', '#082B4F'], sheen: ['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.03)'], rim: 'rgba(255,255,255,0.28)' },
  gold: { fill: ['#F4D084', '#E3AE45'], sheen: ['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.08)'], rim: 'rgba(255,255,255,0.6)' },
  red: { fill: ['#DE4B50', '#B01F27'], sheen: ['rgba(255,255,255,0.32)', 'rgba(255,255,255,0.03)'], rim: 'rgba(255,255,255,0.32)' },
  green: { fill: ['#1F8A62', '#0B5F41'], sheen: ['rgba(255,255,255,0.3)', 'rgba(255,255,255,0.03)'], rim: 'rgba(255,255,255,0.3)' },
  rose: { fill: ['#FFF1F1', '#FFDCDC'], sheen: ['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.15)'], rim: 'rgba(255,255,255,0.9)' },
  sand: { fill: ['#FFF3D9', '#FBE3B3'], sheen: ['rgba(255,255,255,0.8)', 'rgba(255,255,255,0.1)'], rim: 'rgba(255,255,255,0.85)' },
} as const;

export type GlassTone = keyof typeof TONES;

export function GlassFill({ radius, tone = 'clear' }: { radius: number; tone?: GlassTone }) {
  if (GLASS_LITE) return null;
  const t = TONES[tone];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <LinearGradient colors={t.fill} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={t.sheen} style={styles.sheen} />
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: t.rim }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheen: { position: 'absolute', top: 0, left: 0, right: 0, height: '46%', borderBottomLeftRadius: 22, borderBottomRightRadius: 22 },
});
