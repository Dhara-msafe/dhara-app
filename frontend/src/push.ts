/**
 * Push notifications — client side. The backend sends through our own
 * Firebase Cloud Messaging project (backend/push.py, FCM HTTP v1).
 *
 * The OS permission is only ever REQUESTED from a user action (first-run
 * setup's "Allow", or Settings -> "Push notifications"). We never prompt on
 * cold start - see <handle_permissions_contract>.
 *
 * Registering this phone with the backend is separate: once the permission is
 * already granted, syncPushRegistration() registers silently whenever a
 * signed-in session starts (called from app/_layout.tsx). Without it, a
 * Trusted Circle member who allowed notifications at first run - before they
 * had an account - was never registered and got no alerts.
 *
 * Uses the NATIVE device push token (getDevicePushTokenAsync), not Expo's
 * own push-token abstraction - on Android that is an FCM registration
 * token the backend addresses directly, which is why an Android build needs
 * the google-services.json of the same Firebase project the backend's
 * service-account key belongs to. (iOS returns an APNs token; the backend
 * stores it but sends to Android only until the iOS follow-up.)
 */
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { API_BASE } from '@/src/auth';

export type PushPermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

// ── Notification-payload redaction ────────────────────────────────────────────
//
// DHARA must never reveal sensitive context on the lock screen.  We apply a
// two-layer redaction strategy:
//
//  LAYER 1 — Foreground interception (this file, all platforms):
//    When the app is open, we intercept every incoming notification, suppress
//    the original, and immediately re-schedule it with a generic title/body.
//    The original data payload is preserved so deep-links still work.
//
//  LAYER 2 — Server-side (required for lock-screen in background/killed state):
//    The FCM payload sent by the backend (backend/push.py) shows the
//    caller's title/message on the lock screen, so every send_push() caller
//    must keep them generic (audited by test_p1_notification_content_audit).
//    The actual action_url lives in the data payload.
//    → Backend send_push calls should pass, for anything sensitive:
//        title: "New message"
//        body:  "Tap to open."
//        data:  { action_url: "<real destination>" }
//
// LAYER 3 — App-switcher protection (expo-screen-capture, in _layout.tsx):
//    Prevents the OS from capturing a screenshot of sensitive screen content
//    when the user presses the home button or switches apps.

const REDACTED_TITLE = 'New message';
const REDACTED_BODY  = 'Tap to open.';

// Foreground behaviour: intercept, suppress original, re-schedule as generic.
// We set shouldShowBanner: false on the handler so the RAW notification is
// never displayed; then we fire our own generic scheduled notification below.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // Head Out's own on-phone prompts (headOutJourneyAlerts.ts) are written
    // without place names already, so they show as they are.
    const d = (n?.request?.content?.data ?? {}) as any;
    // ...and so does the generic replacement scheduled below.
    const own = !!(d.dharaJourney || d.__redacted);
    return {
      shouldShowBanner: own, // suppress raw notification — we re-schedule below
      shouldShowList:   own,
      shouldPlaySound:  own,
      shouldSetBadge:   false,
    };
  },
});

// Listener that fires the redacted replacement.
// The subscription is set up once at module load (same lifecycle as the handler).
Notifications.addNotificationReceivedListener((notification) => {
  // Preserve the original data payload so action_url tap-listeners still work.
  const originalData = notification.request.content.data ?? {};
  // Never re-schedule our own local prompts (they carry their own buttons)
  // or a replacement we scheduled ourselves (that would loop).
  if ((originalData as any).dharaJourney || (originalData as any).__redacted) return;
  Notifications.scheduleNotificationAsync({
    content: {
      title: REDACTED_TITLE,
      body:  REDACTED_BODY,
      data:  { ...originalData, __redacted: true },
      sound: true,
    },
    trigger: null, // fire immediately
  }).catch(() => {
    // Scheduling failure must never crash the app.
  });
});

export async function getPushPermissionState(): Promise<PushPermissionState> {
  if (Platform.OS === 'web') return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status as PushPermissionState;
}

/**
 * Call this ONLY from a direct user action (e.g. tapping the Settings
 * toggle). Requests the OS permission if needed, then registers the native
 * device token with our backend for this user. Returns the resulting
 * permission info so the caller can render every state correctly
 * (granted / denied-but-askable / permanently-blocked).
 */
export async function enablePushNotifications(
  token: string,
  userId: string,
): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (Platform.OS === 'web') return { granted: false, canAskAgain: false };

  let perm = await Notifications.getPermissionsAsync();
  if (perm.status !== 'granted') {
    if (perm.status === 'denied' && !perm.canAskAgain) {
      return { granted: false, canAskAgain: false };
    }
    perm = await Notifications.requestPermissionsAsync();
  }
  if (perm.status !== 'granted') {
    return { granted: false, canAskAgain: !!perm.canAskAgain };
  }

  await registerThisDevice(token, userId);
  return { granted: true, canAskAgain: true };
}

/** Registers this phone's push token for the signed-in user, WITHOUT asking
 * for permission. Does nothing unless notifications are already allowed.
 * Safe to call on every sign-in/app start: the backend upserts the token. */
export async function syncPushRegistration(token: string, userId: string): Promise<boolean> {
  if (Platform.OS === 'web' || !token || !userId) return false;
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return false;
  } catch {
    return false;
  }
  return registerThisDevice(token, userId);
}

async function registerThisDevice(token: string, userId: string): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      // backend/push.py targets this channel id. HIGH importance so a
      // missed-check-in alert makes a sound and shows as a heads-up banner.
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Safety alerts',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
      });
      // 18 Dec 2026 (Callistus): Help, silent alert and missed check-in must be
      // loud and clear: top priority, long vibration, full text on the lock
      // screen (the text never holds a location). backend/push.py targets it.
      await Notifications.setNotificationChannelAsync('safety-urgent', {
        name: 'Urgent safety alerts',
        description: 'Help, silent alert and missed check-in from your trusted circle',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 600, 250, 600, 250, 900],
        enableVibrate: true,
        lightColor: '#C62828',
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    }
    const devicePushToken = await Notifications.getDevicePushTokenAsync();
    await fetch(`${API_BASE}/api/register-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        user_id: userId,
        platform: Platform.OS,
        device_token: devicePushToken.data,
      }),
    });
    return true;
  } catch {
    // Registration hiccup shouldn't block the rest of the app - the OS
    // permission is still granted; the next app start or the Settings toggle
    // tries again.
    return false;
  }
}

/** Fires when the user taps a notification while the app is running
 * (foreground or background). A tap that launched the app from closed is
 * read once with takeColdStartActionUrl(). */
export function addNotificationTapListener(onTap: (actionUrl: string | null) => void) {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const url = (response.notification.request.content.data as any)?.action_url ?? null;
    onTap(url);
  });
}

/** The action_url of the notification tap that launched the app from closed,
 * or null. Returns each launch tap only once, so re-renders and later
 * sign-ins in the same run do not reopen it. */
let coldStartTaken = false;
export async function takeColdStartActionUrl(): Promise<string | null> {
  if (coldStartTaken || Platform.OS === 'web') return null;
  coldStartTaken = true;
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    return ((response?.notification.request.content.data as any)?.action_url as string) ?? null;
  } catch {
    return null;
  }
}
