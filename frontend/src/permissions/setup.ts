/**
 * First-run permission setup — RN glue around src/permissions/core.ts.
 */
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AudioModule } from 'expo-audio';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import { HEADOUT_BG_TRACKING } from '@/src/women/headOutBgTracking';
import { checkBattery, requestBattery } from './battery';
import { BG_NOTICE_NEEDED } from '@/src/women/bgNotice';
import { setupItems, toOutcome, type PermissionItem, type PermissionKey, type PermissionOutcome } from './core';

/** Permission cards for the first opening. */
export function setupPermissionItems(): ReadonlyArray<PermissionItem> {
  // Every location question is asked here, so Head Out does not ask again.
  // "All the time" comes right after its own notice (Google Play's rule): the
  // set-up screen shows BgTrackingDisclosure just before that question.
  // Battery "Unrestricted" is asked here and only here, last.
  return setupItems(BG_NOTICE_NEEDED, Platform.OS === 'android' && HEADOUT_BG_TRACKING);
}

/** Device-level (not per-account): permissions belong to the phone. */
const K_SETUP_DONE = 'dhara_permission_setup_done_v1';

export async function isPermissionSetupDone(): Promise<boolean> {
  if (Platform.OS === 'web') return true; // the browser asks per feature; no setup screen on web
  try { return (await AsyncStorage.getItem(K_SETUP_DONE)) === 'true'; } catch { return false; }
}

export async function markPermissionSetupDone(): Promise<void> {
  try { await AsyncStorage.setItem(K_SETUP_DONE, 'true'); } catch {}
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch { return null; }
}

/** Current state, without prompting. */
export async function checkPermission(key: PermissionKey): Promise<PermissionOutcome> {
  if (key === 'microphone') return toOutcome(await safe(() => AudioModule.getRecordingPermissionsAsync()));
  if (key === 'camera') return toOutcome(await safe(() => ImagePicker.getCameraPermissionsAsync()));
  if (key === 'location') return toOutcome(await safe(() => Location.getForegroundPermissionsAsync()));
  if (key === 'background_location') return toOutcome(await safe(() => Location.getBackgroundPermissionsAsync()));
  if (key === 'battery') return checkBattery();
  return toOutcome(await safe(() => Notifications.getPermissionsAsync()));
}

/** Show the Android prompt for one permission (no-op when already granted or blocked). */
export async function requestPermission(key: PermissionKey): Promise<PermissionOutcome> {
  const now = await checkPermission(key);
  if (now === 'granted' || now === 'blocked') return now;
  if (key === 'microphone') return toOutcome(await safe(() => AudioModule.requestRecordingPermissionsAsync()));
  if (key === 'camera') return toOutcome(await safe(() => ImagePicker.requestCameraPermissionsAsync()));
  if (key === 'location') return toOutcome(await safe(() => Location.requestForegroundPermissionsAsync()));
  if (key === 'background_location') {
    // Android only offers "Allow all the time" after the while-open location is granted.
    if ((await checkPermission('location')) !== 'granted') return now;
    return toOutcome(await safe(() => Location.requestBackgroundPermissionsAsync()));
  }
  if (key === 'battery') return requestBattery();
  return toOutcome(await safe(() => Notifications.requestPermissionsAsync()));
}

/**
 * Explain a permission Android will no longer prompt for, with a button that
 * opens this app's page in phone Settings. Use wherever a feature finds its
 * permission permanently denied ("Don't allow" twice).
 */
export function alertPermissionBlocked(title: string, message: string): void {
  Alert.alert(title, message, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open settings', onPress: () => { void Linking.openSettings().catch(() => {}); } },
  ]);
}
