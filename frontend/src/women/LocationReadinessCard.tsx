/**
 * Head Out permission check (12 Dec 2026; pop-up version 14 Dec 2026).
 *
 * 14 Dec (Callistus): the old status list only showed
 * status and was easy to miss. Now, when something is missing, a pop-up opens
 * and asks for ONE thing at a time, with the button that fixes it. "Not now"
 * closes it and leaves a one-line reminder with a Fix button. When everything
 * is fine, only a small green "Location ready" line shows.
 * Reads the phone's location / notification state WITHOUT
 * prompting, shows what is missing, and gives each item its own fix:
 *  - location off      -> Android's own one-tap "Turn on" pop-up
 *  - not allowed       -> the OS ask, or Settings when it is blocked
 *  - approximate       -> the OS ask again (Android offers "precise")
 *  - not all the time  -> short reason sheet, then Android's settings page
 *  - notifications     -> the OS ask, or Settings when blocked
 * Re-checks whenever she comes back to the app (e.g. from Settings).
 * Native only; on web it renders nothing.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from '@/src/theme';
import { useAppLang } from '@/src/lang/store';
import { translate } from '@/src/lang/translate';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { focusRingStyle } from '@/src/a11yFocus';
import { HEADOUT_BG_TRACKING } from '@/src/women/headOutBgTracking';
import {
  readinessItems, allReady, nextToAsk, popupCopy,
  type Perm, type ReadinessItem, type ReadinessKey, type ReadinessSnapshot,
} from '@/src/women/locationReadiness';
import {
  brandFor, brandStepsDone, withoutBatteryStep, boldParts, BRAND_STEPS_DONE_KEY,
  type BrandGuide, type BrandStepsDone,
} from '@/src/women/phoneBrandSteps';

const c = theme.colors;

function perm(p: { granted?: boolean; canAskAgain?: boolean } | null | undefined): Perm {
  if (p?.granted) return 'granted';
  return p && p.canAskAgain === false ? 'blocked' : 'denied';
}

/** This phone's software build: brand steps are asked again after an update. */
function phoneBuild(): string {
  return Device.osBuildFingerprint || Device.osBuildId || Device.osVersion || 'unknown';
}

async function readBrandDone(guide: BrandGuide | null): Promise<boolean> {
  if (!guide) return true;
  try {
    const raw = await AsyncStorage.getItem(BRAND_STEPS_DONE_KEY);
    return brandStepsDone(raw ? JSON.parse(raw) as BrandStepsDone : null, guide, phoneBuild());
  } catch { return false; }
}

async function markBrandDone(guide: BrandGuide): Promise<void> {
  const v: BrandStepsDone = { brand: guide.key, build: phoneBuild() };
  try { await AsyncStorage.setItem(BRAND_STEPS_DONE_KEY, JSON.stringify(v)); } catch { /* ask again next time */ }
}

/** Tries the brand's own screen; DHARA's App info page if this phone hides it. */
async function openBrandScreen(guide: BrandGuide): Promise<void> {
  for (const sc of guide.screens) {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.MAIN', { packageName: sc.packageName, className: sc.className });
      return;
    } catch { /* not on this model/version: try the next */ }
  }
  await Linking.openSettings();
}

export async function readReadiness(askAllTheTime = true): Promise<ReadinessSnapshot> {
  const wantsBackground = askAllTheTime && HEADOUT_BG_TRACKING && Platform.OS === 'android';
  const [servicesOn, fg, bg, notif, batteryOptimized] = await Promise.all([
    Location.hasServicesEnabledAsync().catch(() => true),
    Location.getForegroundPermissionsAsync().catch(() => null),
    wantsBackground ? Location.getBackgroundPermissionsAsync().catch(() => null) : Promise.resolve(null),
    Notifications.getPermissionsAsync().catch(() => null),
    wantsBackground ? Battery.isBatteryOptimizationEnabledAsync().catch(() => null) : Promise.resolve(null),
  ]);
  const brand = wantsBackground ? brandFor(Device.manufacturer, Device.brand) : null;
  const brandGuide = brand && batteryOptimized === false ? withoutBatteryStep(brand) : brand;
  const brandDone = await readBrandDone(brandGuide);
  const acc = (fg as any)?.android?.accuracy as string | undefined;
  return {
    servicesOn,
    foreground: perm(fg),
    precise: acc ? acc === 'fine' : null,
    background: perm(bg),
    notifications: perm(notif),
    wantsBackground,
    batteryOptimized,
    brandGuide,
    brandDone,
  };
}

export function LocationReadinessCard({ testID = 'headout-readiness', askAllTheTime = true, askNow = false }: {
  testID?: string;
  /** false = they chose "only while the app is open" on the notice. */
  askAllTheTime?: boolean;
  /** true = the full notice was just agreed to here (set-up was skipped). */
  askNow?: boolean;
}) {
  const lang = useAppLang();
  // Web preview/demo only: a fake phone state can be injected to show the pop-up.
  const demo: ReadinessSnapshot | undefined = Platform.OS === 'web' ? (globalThis as any).__DHARA_READINESS_DEMO__ : undefined;
  const native = Platform.OS === 'android' || Platform.OS === 'ios';
  const [snap, setSnap] = useState<ReadinessSnapshot | null>(demo ?? null);
  const [skipped, setSkipped] = useState<Set<ReadinessKey>>(() => new Set());
  const [popupOpen, setPopupOpen] = useState(false);
  const autoOpened = useRef(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!native) return null;
    try { const next = await readReadiness(askAllTheTime); setSnap(next); return next; } catch { return null; }
  }, [native, askAllTheTime]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);

  // Permissions are asked on the first set-up screen, so this opens by itself
  // only when that was skipped, or when the phone's location is switched off.
  // Anything else missing stays a quiet line with a Fix button.
  useEffect(() => {
    if (!snap || autoOpened.current) return;
    autoOpened.current = true;
    const open = readinessItems(snap).filter((i) => !i.ok);
    if (askNow && open.length) { setPopupOpen(true); return; }
    if (open.some((i) => i.key === 'location_on')) {
      setSkipped(new Set(open.map((i) => i.key).filter((k) => k !== 'location_on')));
      setPopupOpen(true);
    }
  }, [snap, askNow]);

  const items = snap ? readinessItems(snap) : [];
  const current = popupOpen ? nextToAsk(items, skipped) : null;

  const fix = useCallback(async (item: ReadinessItem) => {
    if (!snap) return;
    setBusy(true);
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
        case 'always': {
          let fg = await Location.getForegroundPermissionsAsync();
          if (!fg.granted && fg.canAskAgain) fg = await Location.requestForegroundPermissionsAsync();
          if (!fg.granted) { await Linking.openSettings(); break; }
          // Android 11+: opens DHARA's location page with "Allow all the time".
          const bg = await Location.requestBackgroundPermissionsAsync();
          if (!bg.granted && bg.canAskAgain === false) await Linking.openSettings();
          break;
        }
        case 'brand':
          await Linking.openSettings();
          break;
        case 'notifications':
          if (snap.notifications === 'blocked') await Linking.openSettings();
          else await Notifications.requestPermissionsAsync();
          break;
      }
    } catch { /* she said no, or the OS refused: re-read below */ }
    const after = await refresh();
    setBusy(false);
    // Still not fixed after the phone's own prompt: move on instead of asking
    // the same thing in a loop (the reminder line keeps it visible). If it just
    // became "blocked", stay on it: the pop-up now offers "Open settings".
    if (after) {
      const again = readinessItems(after).find((i) => i.key === item.key);
      const nowBlocked = (item.key === 'location_allowed' && after.foreground === 'blocked' && snap.foreground !== 'blocked')
        || (item.key === 'notifications' && after.notifications === 'blocked' && snap.notifications !== 'blocked');
      // Brand steps: she comes back from Settings to tick "I've done this".
      if (item.key === 'brand') return;
      if (again && !again.ok && !nowBlocked) setSkipped((prev) => new Set(prev).add(item.key));
    }
  }, [snap, refresh]);

  const notNow = useCallback(() => {
    if (current?.required) { setPopupOpen(false); return; }
    if (current) setSkipped((prev) => new Set(prev).add(current.key));
  }, [current]);

  const brandDone = useCallback(async () => {
    if (!snap?.brandGuide) return;
    await markBrandDone(snap.brandGuide);
    await refresh();
  }, [snap, refresh]);

  const reopen = useCallback(() => { setSkipped(new Set()); setPopupOpen(true); }, []);

  if (!snap || (!native && !demo)) return null;

  if (allReady(items)) {
    return (
      <View style={styles.readyLine} testID={`${testID}-ready`}>
        <Ionicons name="checkmark-circle" size={18} color={c.verifiedGreen} />
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.readyText}>Location ready for your journey</Text>
      </View>
    );
  }

  const missing = items.filter((i) => !i.ok);
  const first = nextToAsk(items) as ReadinessItem;
  const blocking = missing.some((i) => i.required);
  const copy = current ? popupCopy(current, snap, Platform.OS) : null;
  const stepNo = current ? missing.findIndex((i) => i.key === current.key) + 1 : 0;
  const order = [...missing.filter((i) => i.required), ...missing.filter((i) => !i.required)];
  const orderNo = current ? order.findIndex((i) => i.key === current.key) + 1 : stepNo;

  return (
    <>
      {/* One calm reminder line instead of the old five-row list. */}
      <Pressable
        testID={testID}
        onPress={reopen}
        style={(s) => [styles.remind, blocking ? styles.remindBad : styles.remindWarn, focusRingStyle(s)]}
        accessibilityRole="button"
        accessibilityLabel={`${first.title}. Fix`}
      >
        <Ionicons name="alert-circle" size={18} color={blocking ? c.emergencyRed : '#8A6A1E'} />
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.remindTitle}>
            {popupCopy(first, snap, Platform.OS).title}
          </Text>
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.remindSub}>
            {blocking ? 'Needed before your journey can be shared'
              : missing.length > 1 ? `${missing.length} things to fix for the best tracking` : 'Recommended for the best tracking'}
          </Text>
        </View>
        <View style={styles.fixBtn}><Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.fixText}>Fix</Text></View>
      </Pressable>

      <Modal visible={!!current} transparent animationType="fade" onRequestClose={notNow} statusBarTranslucent>
        <View style={styles.popBackdrop}>
          {current && copy && (
            <ScrollView style={styles.popScroll} contentContainerStyle={styles.pop} testID={`${testID}-popup`}>
              {missing.length > 1 && (
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.popStep} testID={`${testID}-popup-step`}>
                  {orderNo} of {missing.length}
                </Text>
              )}
              <View style={[styles.popIcon, current.required ? styles.iconBad : styles.iconWarn]}>
                <Ionicons
                  name={current.key === 'notifications' ? 'notifications' : current.key === 'brand' ? 'phone-portrait' : 'location'}
                  size={26}
                  color={current.required ? c.emergencyRed : '#8A6A1E'}
                />
              </View>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.popTitle} testID={`${testID}-popup-title`}>{copy.title}</Text>
              <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.popBody}>{copy.body}</Text>
              {current.key === 'brand' && snap.brandGuide && (
                <View style={styles.steps} testID={`${testID}-brand-steps`}>
                  {snap.brandGuide.steps.map((step, i) => (
                    <View key={i} style={styles.stepRow}>
                      <View style={styles.stepNo}><Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.stepNoText}>{i + 1}</Text></View>
                      <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.stepText}>
                        {boldParts(translate(step, lang)).map((p, j) => (
                          <Text key={j} style={p.bold ? styles.stepBold : undefined}>{p.text}</Text>
                        ))}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
              {!!copy.hint && (
                <View style={styles.popHint}>
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={styles.popHintText}>{copy.hint}</Text>
                </View>
              )}
              <Pressable
                testID={`${testID}-popup-fix`}
                disabled={busy}
                onPress={() => { void fix(current); }}
                style={(s) => [styles.popBtn, busy && { opacity: 0.6 }, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel={copy.primary}
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.popBtnText}>{copy.primary}</Text>
              </Pressable>
              {current.key === 'brand' && snap.brandGuide && snap.brandGuide.screens.length > 0 && (
                <Pressable
                  testID={`${testID}-brand-screen`}
                  disabled={busy}
                  onPress={() => { void openBrandScreen(snap.brandGuide!).catch(() => {}); }}
                  style={(s) => [styles.popBtn2, focusRingStyle(s)]}
                  accessibilityRole="button"
                  accessibilityLabel={snap.brandGuide.screens[0].label}
                >
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.popBtn2Text}>{snap.brandGuide.screens[0].label}</Text>
                </Pressable>
              )}
              {current.key === 'brand' && (
                <Pressable
                  testID={`${testID}-brand-done`}
                  onPress={() => { void brandDone(); }}
                  style={(s) => [styles.popBtn2, focusRingStyle(s)]}
                  accessibilityRole="button"
                  accessibilityLabel="I've done this"
                >
                  <Ionicons name="checkmark" size={16} color={c.verifiedGreen} />
                  <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={[styles.popBtn2Text, { color: c.verifiedGreen }]}>I've done this</Text>
                </Pressable>
              )}
              <Pressable
                testID={`${testID}-popup-not-now`}
                onPress={notNow}
                style={(s) => [styles.notNow, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel="Not now"
              >
                <Text maxFontSizeMultiplier={FONT_SCALE_CAP.chrome} style={styles.notNowText}>Not now</Text>
              </Pressable>
            </ScrollView>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  readyLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  readyText: { fontFamily: theme.fonts.bodyBold, fontSize: 12.5, color: c.verifiedGreen },
  remind: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 14 },
  remindBad: { backgroundColor: '#FDF0EE', borderColor: '#F2C9C4' },
  remindWarn: { backgroundColor: '#FFF7E6', borderColor: '#F0DDB0' },
  remindTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink },
  remindSub: { fontFamily: theme.fonts.body, fontSize: 11.5, color: c.muted, marginTop: 1 },
  fixBtn: { backgroundColor: c.navy, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 14, minHeight: 34, justifyContent: 'center' },
  fixText: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: '#fff' },
  iconBad: { backgroundColor: '#FBE7E7' },
  iconWarn: { backgroundColor: '#FFF1D6' },
  popBackdrop: { flex: 1, backgroundColor: 'rgba(8,20,40,0.5)', justifyContent: 'center', padding: 24 },
  popScroll: { backgroundColor: '#fff', borderRadius: 22, maxHeight: '92%', flexGrow: 0 },
  pop: { padding: 22, alignItems: 'center', gap: 8 },
  popStep: { alignSelf: 'flex-end', fontFamily: theme.fonts.bodyBold, fontSize: 11, color: c.muted },
  popIcon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  popTitle: { fontFamily: theme.fonts.displayBold, fontSize: 18, color: c.navy, textAlign: 'center' },
  popBody: { fontFamily: theme.fonts.body, fontSize: 13, color: '#4a5361', lineHeight: 19, textAlign: 'center' },
  popHint: { backgroundColor: '#FFF1D6', borderRadius: 10, padding: 10, marginTop: 2, alignSelf: 'stretch' },
  popHintText: { fontFamily: theme.fonts.body, fontSize: 12.5, color: '#6B4F10', textAlign: 'center' },
  popBtn: { backgroundColor: c.navy, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 8, alignSelf: 'stretch' },
  popBtnText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  steps: { alignSelf: 'stretch', gap: 8, marginTop: 4 },
  stepRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#EEF1F6', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNoText: { fontFamily: theme.fonts.bodyBold, fontSize: 11.5, color: c.navy },
  stepText: { flex: 1, fontFamily: theme.fonts.body, fontSize: 13, color: '#2f3744', lineHeight: 19 },
  stepBold: { fontFamily: theme.fonts.bodyBold, color: c.ink },
  popBtn2: { flexDirection: 'row', gap: 6, borderWidth: 1, borderColor: '#D9DEE7', borderRadius: 14, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  popBtn2Text: { fontFamily: theme.fonts.bodyBold, fontSize: 13.5, color: c.navy },
  notNow: { alignItems: 'center', paddingVertical: 8, alignSelf: 'stretch' },
  notNowText: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
});
