/**
 * Battery "Unrestricted" (Android): may DHARA keep running in the background?
 *
 * Asked once on the first-run permissions screen, with the phone's own
 * one-tap Allow pop-up. Head Out never stops to ask for it; while sharing it
 * only shows one small line if the phone may still pause DHARA.
 *
 * The direct pop-up needs REQUEST_IGNORE_BATTERY_OPTIMIZATIONS in the
 * manifest. Google allows it for safety apps ("Apps that keep their users and
 * their families safe"):
 * developer.android.com/training/monitoring-device-state/doze-standby#exemption-cases
 */
import { Platform } from 'react-native';
import * as Battery from 'expo-battery';
import Constants from 'expo-constants';
import * as IntentLauncher from 'expo-intent-launcher';
import type { PermissionOutcome } from './core';

/** Current state, without prompting. */
export async function checkBattery(): Promise<PermissionOutcome> {
  if (Platform.OS !== 'android') return 'unavailable';
  try { return (await Battery.isBatteryOptimizationEnabledAsync()) ? 'denied' : 'granted'; } catch { return 'unavailable'; }
}

/** Shows the phone's own pop-up. 'unavailable' = this phone could not show it. */
export async function requestBattery(): Promise<PermissionOutcome> {
  const now = await checkBattery();
  const pkg = Constants.expoConfig?.android?.package;
  if (now !== 'denied') return now;
  if (!pkg) return 'unavailable';
  try {
    await IntentLauncher.startActivityAsync(
      IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
      { data: `package:${pkg}` },
    );
  } catch { return 'unavailable'; }
  return checkBattery();
}
