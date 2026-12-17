/**
 * 18 Dec 2026 (Callistus): WhatsApp "View live journey" links open the app
 * when it is installed. Pure helpers so they can be tested.
 */
const TOKEN_RE = /^[A-Za-z0-9_-]{8,200}$/;

/** "/api/guardian/live/<token>" (from Android) -> "/guardian/live/<token>", else null. */
export function liveLinkToAppPath(path: string): string | null {
  const m = /\/api\/guardian\/live\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(path || '');
  return m && TOKEN_RE.test(m[1]) ? `/guardian/live/${m[1]}` : null;
}

/** The live page the app shows inside itself. '' for a bad token. */
export function liveJourneyUrl(apiBase: string, token: string): string {
  if (!TOKEN_RE.test(token || '')) return '';
  return `${(apiBase || '').replace(/\/$/, '')}/api/guardian/live/${encodeURIComponent(token)}`;
}
