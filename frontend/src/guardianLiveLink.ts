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

/**
 * 19 Dec 2026 (Callistus): a trusted person who taps a DHARA notification
 * sees the same live page as the WhatsApp link. Asks the server for this
 * person's live page token (signed in). null = nothing to show; the caller
 * falls back to the app's own journey screen. Never throws.
 */
export async function fetchLiveToken(apiBase: string, authToken: string, journeyToken: string): Promise<string | null> {
  if (!authToken || !journeyToken) return null;
  try {
    const r = await fetch(`${(apiBase || '').replace(/\/$/, '')}/api/journey/${encodeURIComponent(journeyToken)}/live-link`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!r.ok) return null;
    const d = await r.json().catch(() => null);
    const t = d && typeof d.live_token === 'string' ? d.live_token : null;
    return t && TOKEN_RE.test(t) ? t : null;
  } catch {
    return null;
  }
}
