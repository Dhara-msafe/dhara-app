import Constants from 'expo-constants';
import { Platform } from 'react-native';

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i;

/**
 * Where the app sends its API calls.
 *
 * Phones (Android/iOS): the backend address baked in at build time.
 *
 * Web: the web app is served BY the DHARA backend itself (server.py serves
 * backend/webdist), so the API always lives on the same address the page was
 * opened from. Using that address means one web build works on every server
 * (Railway preview, AWS Lightsail, a custom domain) and a build made with a
 * wrong or local backend address (13 Dec bug: http://localhost:8099 baked in,
 * web sign-in showed "Could not reach DHARA") can no longer break sign-in.
 * Only when the page itself is opened from this computer (local development,
 * e.g. the Expo dev server on localhost:8081) is the baked address used.
 */
export function resolveApiBase(platform: string, currentHost: string, backend: string, _preview: string, currentOrigin = '') {
  const base = backend.replace(/\/+$/, '');
  if (platform === 'web' && currentHost && !LOCAL_HOST.test(currentHost)) {
    return (currentOrigin || '').replace(/\/+$/, '');
  }
  return base;
}
const extra = Constants.expoConfig?.extra;

/**
 * Web served by our own backend (server.py serves backend/webdist and adds
 * /api/web-config.js with `sameOrigin: true`): talk to the server the page
 * was opened from. One web build then works on any server (Railway, AWS, a
 * new domain) and a wrong address baked in at build time can't break it.
 * 13 Dec 2026: a rebuild had baked "http://localhost:8099" and web sign-in
 * failed with "Could not reach DHARA".
 */
export function servedOrigin(): string {
  try {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location) return '';
    const cfg = (globalThis as { __DHARA_WEB_CONFIG__?: { sameOrigin?: boolean } }).__DHARA_WEB_CONFIG__;
    if (cfg?.sameOrigin !== true) return '';
    return /^https?:/.test(window.location.origin) ? window.location.origin : '';
  } catch {
    return '';
  }
}

export const API_BASE = servedOrigin() || resolveApiBase(
  Platform.OS,
  // On native, `window` exists but `window.location` is undefined — reading .host crashed the APK at launch.
  Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? window.location.host : '',
  extra?.backendUrl ?? process.env.EXPO_PUBLIC_BACKEND_URL ?? '',
  extra?.packagerHostname ?? '',
  Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? window.location.origin : '',
);