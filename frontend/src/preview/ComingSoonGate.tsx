/**
 * Full-screen "We're building this" overlay for the web preview. Rendered once
 * in the root layout; it shows itself only on routes listed in ./comingSoon.ts:
 * all of them when EXPO_PUBLIC_PREVIEW_COMING_SOON=true, and the ones marked
 * `everywhere` in every build.
 *
 * Same look as the live app's app/coming-soon.tsx (construction animation,
 * striped "We're building this" sheet), so the copy and the live app match.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { AppHeader, Screen, Button } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { BuildingAnimation } from '@/src/comingSoon/BuildingAnimation';
import { CallBtn } from '@/src/missing/ui';
import { comingSoonFor, type ComingSoonEntry } from './comingSoon';

const c = theme.colors;

export function ComingSoonGate() {
  const pathname = usePathname();
  const entry = comingSoonFor(pathname);
  if (!entry) return null;
  return <ComingSoonScreen key={pathname} entry={entry} />;
}

export function ComingSoonScreen({ entry }: { entry: ComingSoonEntry }) {
  const router = useRouter();
  const goHome = () => router.replace('/(tabs)/home');
  const goBack = () => (router.canGoBack() ? router.back() : goHome());

  return (
    <View style={styles.overlay} testID="coming-soon">
      <Screen
        testID="coming-soon-screen"
        header={<AppHeader title={entry.title} onBack={goBack} backTestID="coming-soon-back" />}
        footer={
          <View style={styles.sheet} accessibilityRole="summary" testID="coming-soon-sheet">
            <View style={styles.stripes}>
              {Array.from({ length: 14 }).map((_, i) => (
                <View key={i} style={[styles.stripe, { backgroundColor: i % 2 ? c.navy : c.gold }]} />
              ))}
            </View>
            <Text style={styles.sheetTitle} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} accessibilityRole="header">Coming soon</Text>
            <Text style={styles.sheetBody} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>
              This part of DHARA will come in a later update.
            </Text>
            <Button label="Back to Home" full testID="coming-soon-home" onPress={goHome} />
          </View>
        }
      >
        <View style={styles.body}>
          <BuildingAnimation />
          <Text style={styles.feat} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{entry.title}</Text>
          {!!entry.reason && <Text style={styles.what} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{entry.reason}</Text>}
          {!!entry.calls && (
            <View style={styles.calls} testID="coming-soon-calls">
              {entry.calls.map((n) => <CallBtn key={n.number} number={n.number} label={n.label} red={n.red} />)}
            </View>
          )}
          {entry.danger && (
            <View style={styles.danger} testID="coming-soon-danger">
              <Button label="In danger now? Call 112" full testID="coming-soon-emergency" onPress={() => router.replace('/emergency' as any)} />
            </View>
          )}
        </View>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 9999,
    elevation: 50,
    backgroundColor: c.cream,
  },
  body: { alignItems: 'center', paddingTop: 12, paddingBottom: 8 },
  feat: { marginTop: 10, fontSize: 22, fontWeight: '700', color: c.ink, textAlign: 'center' },
  what: { marginTop: 10, fontSize: 15, lineHeight: 22, color: c.muted, textAlign: 'center', maxWidth: 340 },
  danger: { alignSelf: 'stretch', marginTop: 16 },
  calls: { alignSelf: 'stretch', flexDirection: 'row', marginTop: 16, gap: 10 },
  sheet: { paddingTop: 16 },
  stripes: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 14 },
  stripe: { flex: 1 },
  sheetTitle: { fontSize: 19, fontWeight: '700', color: c.ink, marginBottom: 6 },
  sheetBody: { fontSize: 15, lineHeight: 22, color: c.muted, marginBottom: 14 },
});
