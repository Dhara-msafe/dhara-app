/**
 * Incoming links from outside the app (16 Dec 2026).
 *
 * The Family Journey OK button in WhatsApp / email points at
 * https://<host>/api/family/ok/<token> (the browser page when the app is not
 * installed). When the app IS installed, Android hands that link to us: open
 * the app's own OK page instead. Every other link is left as it is.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const m = /\/api\/family\/ok\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(path || '');
    if (m) return `/family-ok/${m[1]}`;
  } catch {
    // fall through
  }
  return path;
}
