/**
 * useLivePosition — foreground-only, DISPLAY-ONLY live position.
 *
 * Contract (do not break):
 *  • Nothing is uploaded. The coordinates never leave this hook's consumer —
 *    they are drawn on the map on this device and used, only once permission
 *    is already granted, to bias address suggestions.
 *  • Foreground only: no background task, no geofence, no persistence. The
 *    watcher stops on unmount and whenever the app leaves the foreground.
 *  • Separate from the journey GPS upload flow (EXPO_PUBLIC_GO1B_GPS) —
 *    this hook does not touch it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { webWatchPosition, webPermissionState, webGeolocationSupported } from '@/src/location/webGeolocation';
import { askWithWhy } from '../permissions/PermissionWhy';

const IS_WEB = Platform.OS === 'web';

export type LivePositionStatus =
  | 'idle'        // not asked yet
  | 'asking'      // permission dialog / first fix in flight
  | 'granted'     // watching
  | 'denied'      // refused, can ask again
  | 'blocked'     // refused and the OS will not ask again → Settings
  | 'unavailable';// no location service on this device/browser

export type LivePoint = { latitude: number; longitude: number; accuracy: number | null };

export function useLivePosition() {
  const [status, setStatus] = useState<LivePositionStatus>('idle');
  const [point, setPoint] = useState<LivePoint | null>(null);
  const subRef = useRef<{ remove: () => void } | null>(null);
  const hasFixRef = useRef(false);
  const aliveRef = useRef(true);

  const stop = useCallback(() => {
    // expo-location 19 on web throws "LocationEventEmitter.removeSubscription is
    // not a function" AFTER it has already cleared the browser watch — swallow it
    // so unmount/background never crashes the screen.
    try { subRef.current?.remove(); } catch { /* watch already cleared */ }
    subRef.current = null;
  }, []);

  const onFix = useCallback((loc: Location.LocationObject) => {
    if (!aliveRef.current) return;
    hasFixRef.current = true;
    setPoint({
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
      accuracy: typeof loc.coords.accuracy === 'number' ? loc.coords.accuracy : null,
    });
    setStatus('granted');
  }, []);

  const startWatching = useCallback(async () => {
    if (subRef.current) return;
    if (IS_WEB) {
      // Web: talk to the browser directly (see
      // src/location/webGeolocation.ts for why expo-location is not used on the web).
      subRef.current = webWatchPosition(onFix, (kind) => {
        if (!aliveRef.current) return;
        if (kind === 'denied') { stop(); setStatus('blocked'); }
        else if (kind === 'unsupported') setStatus('unavailable');
        else if (kind === 'unavailable' && !hasFixRef.current) setStatus('unavailable');
        // 'timeout': the browser keeps the watch running; just keep waiting.
      });
      return;
    }
    // 12 Dec 2026: the phone's last known position (usually instant) shows
    // her where she is straight away; the live watch below then refines it.
    Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000, requiredAccuracy: 500 })
      .then((last) => { if (last && !hasFixRef.current) onFix(last); })
      .catch(() => { /* none cached: wait for the watch */ });
    try {
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 3000, distanceInterval: 5 },
        onFix,
      );
      // The screen may have closed while the watcher was starting.
      if (!aliveRef.current) { try { sub.remove(); } catch {} return; }
      subRef.current = sub;
    } catch {
      if (aliveRef.current) setStatus('unavailable');
    }
  }, [onFix, stop]);

  /** Call only after the user has tapped something that asks for their location. */
  // skipWhy: the caller already showed its own reason (DestinationPicker's LocationIntroModal).
  const request = useCallback(async (opts?: { skipWhy?: boolean }) => {
    const why = opts?.skipWhy ? async () => true : askWithWhy;
    setStatus('asking');
    if (IS_WEB) {
      if (!webGeolocationSupported()) { setStatus('unavailable'); return; }
      if ((await webPermissionState()) === 'denied') { setStatus('blocked'); return; }
      if ((await webPermissionState()) !== 'granted' && !(await why('location', { blockedCard: false }))) { setStatus('denied'); return; }
      // A tap is a retry: restart the watch so a fresh reading is asked for
      // (and the browser shows its prompt again if it was dismissed).
      stop();
      hasFixRef.current = false;
      await startWatching();
      return;
    }
    try {
      const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!enabled) { setStatus('unavailable'); return; }

      const current = await Location.getForegroundPermissionsAsync();
      let granted = current.granted;
      let canAskAgain = current.canAskAgain;
      // Batch B (20 Dec 2026): one DHARA line on why, before the phone asks.
      if (!granted && canAskAgain && !(await why('location'))) { setStatus('denied'); return; }
      if (!granted && canAskAgain) {
        const asked = await Location.requestForegroundPermissionsAsync();
        granted = asked.granted;
        canAskAgain = asked.canAskAgain;
      }
      if (!granted) { setStatus(canAskAgain ? 'denied' : 'blocked'); return; }

      // A tap while a watch is already running is a retry: restart it so a
      // fresh reading arrives and the status leaves 'asking'. (Without this
      // the old watch was kept, no new reading came, and after 10 s the
      // screen said "Could not get your location".)
      stop();
      await startWatching();
    } catch {
      setStatus('unavailable');
    }
  }, [startWatching, stop]);

  /** Start silently if permission was already granted earlier — no prompt. */
  const resumeIfAlreadyGranted = useCallback(async () => {
    if (IS_WEB) {
      if ((await webPermissionState()) === 'granted') await startWatching();
      return;
    }
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (current.granted) await startWatching();
    } catch { /* no location service — stay idle */ }
  }, [startWatching]);

  const openSettings = useCallback(() => { Linking.openSettings().catch(() => {}); }, []);

  // Foreground only: pause the watcher in the background, resume on return.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') stop();
      else if (status === 'granted') void startWatching();
    });
    return () => sub.remove();
  }, [status, stop, startWatching]);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; stop(); };
  }, [stop]);

  return {
    status,
    point,
    request,
    resumeIfAlreadyGranted,
    stop,
    openSettings,
    /** iOS has no app-settings deep link before the first prompt. */
    canOpenSettings: Platform.OS !== 'web',
  };
}
