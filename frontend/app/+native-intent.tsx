/**
 * Incoming links from outside the app (16 Dec 2026).
 *
 * The Family Journey OK button in WhatsApp / email points at
 * https://<host>/api/family/ok/<token> (the browser page when the app is not
 * installed). When the app IS installed, Android hands that link to us: open
 * the app's own OK page instead. 18 Dec 2026: the live journey link
 * (/api/guardian/live/<token>) opens the live map inside the app. Every other
 * link is left as it is.
 */
import { liveLinkToAppPath } from '@/src/guardianLiveLink';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const m = /\/api\/family\/ok\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(path || '');
    if (m) return `/family-ok/${m[1]}`;
    // 18 Dec 2026: WhatsApp "View live journey" -> the live map inside the app.
    const live = liveLinkToAppPath(path);
    if (live) return live;
  } catch {
    // fall through
  }
  return path;
}
