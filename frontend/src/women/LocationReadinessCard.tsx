/**
 * "Ready to track your journey?" card at the top of Head Out's first screen
 * (12 Dec 2026). Reads the phone's location / notification state WITHOUT
 * prompting, shows what is missing, and gives each item its own fix:
 *  - location off      -> Android's own one-tap "Turn on" pop-up
 *  - not allowed       -> the OS ask, or Settings when it is blocked
 *  - approximate       -> the OS ask again (Android offers "precise")
 *  - not all the time  -> short reason sheet, then Android's settings page
 *  - notifications     -> the OS ask, or Settings when blocked
 * Re-checks whenever she comes back to the app (e.g. from Settings).
 * Native only; on web it renders nothing.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { focusRingStyle } from '@/src/a11yFocus';
import { HEADOUT_BG_TRACKING } from '@/src/women/headOutBgTracking';
import {
  readinessItems, allReady, type Perm, type ReadinessItem, type ReadinessSnapshot,
} from '@/src/women/locationReadiness';

const c = theme.colors;

function perm(p: { granted?: boolean; canAskAgain?: boolean } | null | undefined): Perm {
  if (p?.granted) return 'granted';
  return p && p.canAskAgain === false ? 'blocked' : 'denied';
}

export async function readReadiness(): Promise<ReadinessSnapshot> {
  const wantsBackground = HEADOUT_BG_TRACKING && Platform.OS === 'android';
  const [servicesOn, fg, bg, notif] = await Promise.all([
    Location.hasServicesEnabledAsync().catch(() => true),
    Location.getForegroundPermissionsAsync().catch(() => null),
    wantsBackground ? Location.getBackgroundPermissionsAsync().catch(() => null) : Promise.resolve(null),
    Notifications.getPermissionsAsync().catch(() => null),
  ]);
  const acc = (fg as any)?.android?.accuracy as string | undefined;
  return {
    servicesOn,
    foreground: perm(fg),
    precise: acc ? acc === 'fine' : null,
    background: perm(bg),
    notifications: perm(notif),
    wantsBackground,
  };
}

export function LocationReadinessCard({ testID = 'headout-readiness' }: { testID?: string }) {
  const [snap, setSnap] = useState<ReadinessSnapshot | null>(null);
  const [alwaysSheet, setAlwaysSheet] = useState(false);
  const native = Platform.OS === 'android' || Platform.OS === 'ios';

  const refresh = useCallback(async () => {
    if (!native) return;
    try { setSnap(await readReadiness()); } catch { /* keep the last answer */ }
  }, [native]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const fix = useCallback(async (item: ReadinessItem) => {
    if (!snap) return;
    try {
      switch (item.key) {
        case 'location_on':
          if (Platform.OS === 'android') await Location.enableNetworkProviderAsync();
          else await Linking.openSettings();
          break;
        case 'location_allowed':
        case 'precise':
          if (snap.foreground === 'blocked') await Linking.openSettings();
          else await Location.requestForegroundPermissionsAsync();
          break;
        case 'always':
          setAlwaysSheet(true);
          return;
        case 'notifications':
          if (snap.notifications === 'blocked') await Linking.openSettings();
          else await Notifications.requestPermissionsAsync();
          break;
      }
    } catch { /* she said no, or the OS refused: just re-read below */ }
    await refresh();
  }, [snap, refresh]);

  const openAlwaysSettings = useCallback(async () => {
    setAlwaysSheet(false);
    try {
      let fg = await Location.getForegroundPermissionsAsync();
      if (!fg.granted && fg.canAskAgain) fg = await Location.requestForegroundPermissionsAsync();
      if (!fg.granted) { await Linking.openSettings(); return; }
      // Android 11+: this opens DHARA's location page with "Allow all the time".
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (!bg.granted && bg.canAskAgain === false) await Linking.openSettings();
    } catch {
      await Linking.openSettings().catch(() => {});
    }
    await refresh();
  }, [refresh]);

  if (!native || !snap) return null;
  const items = readinessItems(snap);

  if (allReady(items)) {
    return (
      <View style={styles.readyLine} testID={`${testID}-ready`}>
        <Ionicons name="checkmark-circle" size={18} color={c.verifiedGreen} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.readyText}>Location ready for your journey</Text>
      </View>
    );
  }

  const blocking = items.some((i) => !i.ok && i.required);
  const alwaysMissing = items.some((i) => i.key === 'always' && !i.ok);

  return (
    <View style={styles.card} testID={testID}>
      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.title}>Ready to track your journey?</Text>
      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.lead}>
        To keep your trusted circle updated, DHARA needs a few things from your phone.
      </Text>
      {items.map((i) => (
        <View key={i.key} style={styles.row} testID={`${testID}-${i.key}`}>
          <View style={[styles.icon, i.ok ? styles.iconOk : i.required ? styles.iconBad : styles.iconWarn]}>
            <Ionicons name={i.ok ? 'checkmark' : 'alert'} size={15} color={i.ok ? c.verifiedGreen : i.required ? c.emergencyRed : '#8A6A1E'} />
          </View>
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.rowTitle}>{i.title}</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.rowDetail}>{i.detail}</Text>
          </View>
          {!i.ok && (
            <Pressable
              testID={`${testID}-${i.key}-fix`}
              onPress={() => { void fix(i); }}
              style={(s) => [styles.fixBtn, focusRingStyle(s)]}
              accessibilityRole="button"
              accessibilityLabel={`${i.fixLabel}: ${i.title}`}
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.fixText}>{i.fixLabel}</Text>
            </Pressable>
          )}
        </View>
      ))}
      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.foot}>
        {blocking
          ? 'Location must be on and allowed before your journey can be shared.'
          : alwaysMissing
            ? 'You can still go, but tracking pauses when the screen is off.'
            : 'You can still go without these.'}
      </Text>

      <Modal visible={alwaysSheet} transparent animationType="slide" onRequestClose={() => setAlwaysSheet(false)}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet} testID={`${testID}-always-sheet`}>
            <Ionicons name="location" size={28} color={c.emergencyRed} />
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.sheetTitle}>Allow location all the time</Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.sheetBody}>
              This lets DHARA share your journey with your trusted circle even when your phone is locked or in your bag.
            </Text>
            <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.sheetBody}>
              We only use it during an active journey and stop the moment you mark yourself safe.
            </Text>
            <View style={styles.sheetHint}>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.sheetHintText}>
                On the next screen, tap <Text style={{ fontFamily: theme.fonts.bodyBold }}>Allow all the time</Text>.
              </Text>
            </View>
            <Pressable
              testID={`${testID}-always-open-settings`}
              onPress={() => { void openAlwaysSettings(); }}
              style={(s) => [styles.sheetBtn, focusRingStyle(s)]}
              accessibilityRole="button"
              accessibilityLabel="Open settings"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.sheetBtnText}>Open settings</Text>
            </Pressable>
            <Pressable
              testID={`${testID}-always-not-now`}
              onPress={() => setAlwaysSheet(false)}
              style={(s) => [styles.notNow, focusRingStyle(s)]}
              accessibilityRole="button"
              accessibilityLabel="Not now"
            >
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.notNowText}>Not now</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: '#EADFC9', padding: 14, marginBottom: 14, gap: 8 },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.navy },
  lead: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#EFE6D3', paddingVertical: 9, paddingHorizontal: 10 },
  icon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  iconOk: { backgroundColor: '#E3F2EA' },
  iconBad: { backgroundColor: '#FBE7E7' },
  iconWarn: { backgroundColor: '#FFF1D6' },
  rowTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink },
  rowDetail: { fontFamily: theme.fonts.body, fontSize: 11.5, color: c.muted, lineHeight: 15, marginTop: 1 },
  fixBtn: { backgroundColor: c.navy, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 12, minHeight: 34, justifyContent: 'center' },
  fixText: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: '#fff' },
  foot: { fontFamily: theme.fonts.body, fontSize: 11.5, color: c.muted, textAlign: 'center', marginTop: 2 },
  readyLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  readyText: { fontFamily: theme.fonts.bodyBold, fontSize: 12.5, color: c.verifiedGreen },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 26, gap: 8 },
  sheetTitle: { fontFamily: theme.fonts.displayBold, fontSize: 18, color: c.navy },
  sheetBody: { fontFamily: theme.fonts.body, fontSize: 13, color: '#4a5361', lineHeight: 19 },
  sheetHint: { backgroundColor: '#FFF1D6', borderRadius: 10, padding: 10, marginTop: 4 },
  sheetHintText: { fontFamily: theme.fonts.body, fontSize: 12.5, color: '#6B4F10' },
  sheetBtn: { backgroundColor: c.navy, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 6 },
  sheetBtnText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  notNow: { alignItems: 'center', paddingVertical: 10 },
  notNowText: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
});
