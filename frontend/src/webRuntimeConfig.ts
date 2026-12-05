/**
 * Web-only runtime settings, served by the backend instead of baked into the
 * JS bundle at build time.
 *
 * The backend injects `<script src="/api/web-config.js">` into every page it
 * serves from backend/webdist (see server.py). That script sets
 * `window.__DHARA_WEB_CONFIG__` from the backend's own environment
 * (Railway settings), before the app bundle runs. So a key can be added,
 * rotated or removed on Railway without rebuilding the web app, and no key
 * value ever has to be committed to git.
 *
 * A value set at build time (process.env.EXPO_PUBLIC_*) still wins, so
 * phone builds and local runs behave exactly as before. On native there is
 * no `window.__DHARA_WEB_CONFIG__`, so this always returns ''.
 *
 * These are browser keys (Maps JavaScript API, Firebase web API key): they
 * are public by design and must be locked down with HTTP-referrer / API
 * restrictions in Google Cloud, not by hiding them.
 */
type WebRuntimeConfig = {
  mapsWebKey?: string;
  firebaseApiKey?: string;
};

export function webRuntimeConfig(name: keyof WebRuntimeConfig): string {
  try {
    const cfg = (globalThis as { __DHARA_WEB_CONFIG__?: WebRuntimeConfig }).__DHARA_WEB_CONFIG__;
    const v = cfg?.[name];
    return typeof v === 'string' ? v.trim() : '';
  } catch {
    return '';
  }
}

/** Google Maps JavaScript API key for the web maps. Build-time value first. */
export const GOOGLE_MAPS_WEB_API_KEY: string =
  (process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY || '').trim() || webRuntimeConfig('mapsWebKey');
