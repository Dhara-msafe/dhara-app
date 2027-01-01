/**
 * The location notice ("Share your live journey?") and who has seen it.
 * 29 Dec 2026: Google Play wants this notice BEFORE the phone's own location
 * questions. It opens on the first set-up screen; if that was skipped, it
 * opens on Step 1 of Head Out, ahead of every ask.
 * Agreeing is remembered for each account on this phone. Declining lasts for
 * the trip being planned: that trip shares only while the app is open.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { HEADOUT_BG_TRACKING } from '@/src/women/headOutBgTracking';

export const BG_NOTICE_NEEDED = HEADOUT_BG_TRACKING && Platform.OS === 'android';
const KEY = 'headout_bg_notice_agreed_v1:';

let declined = false;

/** The answer given on the first set-up screen: before sign-in, so for this phone. */
const SETUP_KEY = 'headout_bg_notice_setup_v1';
export async function answerBgNoticeAtSetup(agreed: boolean): Promise<void> {
  await AsyncStorage.setItem(SETUP_KEY, agreed ? 'agreed' : 'declined').catch(() => {});
}
/** Said "only while the app is open" at set-up: keep to it, don't ask again. */
export async function bgNoticeDeclinedAtSetup(): Promise<boolean> {
  return (await AsyncStorage.getItem(SETUP_KEY).catch(() => null)) === 'declined';
}

export async function bgNoticeAgreed(userId: string | null | undefined): Promise<boolean> {
  if (await AsyncStorage.getItem(`${KEY}${userId ?? ''}`).catch(() => null)) return true;
  return (await AsyncStorage.getItem(SETUP_KEY).catch(() => null)) === 'agreed';
}

export async function agreeBgNotice(userId: string | null | undefined): Promise<void> {
  declined = false;
  await AsyncStorage.setItem(`${KEY}${userId ?? ''}`, new Date().toISOString()).catch(() => {});
}

export function declineBgNotice(): void { declined = true; }
export function bgNoticeDeclined(): boolean { return declined; }
/** The trip has started: the next one asks again. */
export function clearBgNoticeDecline(): void { declined = false; }

/** The reminder on Step 1 was answered "Not now" (or closed): the trip being
 * planned does not share location unless the person turns it on. */
let locationOff = false;
export function setTripLocationOff(off: boolean): void { locationOff = off; }
export function tripLocationOff(): boolean { return locationOff; }
