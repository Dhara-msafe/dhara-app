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
import { outsideWords } from './lang/outside';
import { emitNotificationsChanged } from '@/src/notifications/api';

export type PushPermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

// ── Notification-payload redaction ────────────────────────────────────────────
//
// DHARA must never reveal sensitive context on the lock screen.  We apply a
// two-layer redaction strategy:
//
//  LAYER 1 — (until 21 Dec 2026) the app swapped every foreground push for
//    "New message / Tap to open." It now shows the real text: see below.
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


// Foreground behaviour, 21 Dec 2026 (Callistus: "it shows a notification on
// top but nothing in it is clear"): with the app open we now show the real
// title and message. Before, every push was swapped for "New message / Tap to
// open.", which told the person nothing. The server's text never holds a
// place or a location (LAYER 2 above, audited by
// test_p1_notification_content_audit), so it is safe to show as sent.
// Head Out's own on-phone prompts (dharaJourney) show as they are too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList:   true,
    shouldPlaySound:  true,
    shouldSetBadge:   false,
  }),
});

// A notification arrived while the app is open: the bell's number on Home
// refreshes at once (src/notifications/api.ts).
Notifications.addNotificationReceivedListener((notification) => {
  const data = (notification.request.content.data ?? {}) as any;
  if (data.dharaJourney) return;
  emitNotificationsChanged();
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
      const { say } = await outsideWords();
      // backend/push.py targets this channel id. HIGH importance so a
      // missed-check-in alert makes a sound and shows as a heads-up banner.
      await Notifications.setNotificationChannelAsync('default', {
        name: say('Safety alerts'),
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
      });
      // 18 Dec 2026 (Callistus): Help, silent alert and missed check-in must be
      // loud and clear: top priority, long vibration, full text on the lock
      // screen (the text never holds a location). backend/push.py targets it.
      await Notifications.setNotificationChannelAsync('safety-urgent', {
        name: say('Urgent safety alerts'),
        description: say('Help, silent alert and missed check-in from your trusted circle'),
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
export function addNotificationTapListener(onTap: (actionUrl: string | null, inboxKey: string | null) => void) {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    // 23 Dec 2026: only a tap on the notification itself opens its page. A
    // button (Accept, Check in...) does its own job and must not also open it.
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = (response.notification.request.content.data as any) ?? {};
    onTap(data.action_url ?? null, data.inbox_key ?? null);
  });
}

/** 21 Dec 2026: the saved copy (bell > Notifications) of the push that
 *  launched the app from closed, so it can be marked opened too. */
let coldStartInboxKey: string | null = null;
export function takeColdStartInboxKey(): string | null {
  const k = coldStartInboxKey;
  coldStartInboxKey = null;
  return k;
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
    if (response && response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
    coldStartInboxKey = ((response?.notification.request.content.data as any)?.inbox_key as string) ?? null;
    return ((response?.notification.request.content.data as any)?.action_url as string) ?? null;
  } catch {
    return null;
  }
}
