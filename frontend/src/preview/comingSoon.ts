/**
 * Preview "coming soon" gate.
 *
 * The independent DHARA build (off Emergent) does not yet have every backend
 * piece: the notetaker and live translation are not moved, and the eCourts token
 * and in-app billing are missing. Scan a notice works but waits for a review of its
 * AI rules. In a preview build the unfinished screens would
 * only show errors, so they show a "Coming soon" screen instead.
 *
 * Turned on only by EXPO_PUBLIC_PREVIEW_COMING_SOON=true (the web preview).
 * Phone builds leave it unset, so only entries marked `everywhere` (Scan a
 * notice) are gated there.
 */

export const PREVIEW_COMING_SOON = process.env.EXPO_PUBLIC_PREVIEW_COMING_SOON === 'true';

export type ComingSoonEntry = {
  /** Route prefixes, matched as the whole path or the path plus "/…". */
  routes: string[];
  title: string;
  /** Plain reason shown under the title. */
  reason: string;
  /** Also gated in phone builds, not only in the web preview (owner, 28 Dec 2026). */
  everywhere?: boolean;
  /** Ionicons name. */
  icon: string;
};

export const COMING_SOON: ComingSoonEntry[] = [
  {
    routes: ['/session', '/history'],
    title: 'Ask DHARA (AI legal help)',
    reason: 'The AI assistant is being moved to our own servers.',
    icon: 'chatbubbles-outline',
  },
  {
    routes: ['/action-plan'],
    title: 'Action plan',
    reason: 'Step-by-step plans for your problem are being prepared.',
    icon: 'list-outline',
  },
  {
    routes: ['/scan'],
    title: 'Scan a notice',
    // 28 Dec 2026 (Callistus): Coming soon on phones too, and say nothing about
    // whether it works. Open it by removing this entry (and rebuild web + APK).
    reason: 'Coming soon',
    everywhere: true,
    icon: 'scan-outline',
  },
  {
    routes: ['/notetaker', '/intake', '/intake-view', '/intakes', '/lawyer-home', '/advocate-register'],
    title: 'Advocate tools',
    reason: 'Consultation notes and client intake are being moved to our own servers.',
    icon: 'briefcase-outline',
  },
  {
    routes: ['/lookup', '/lookup-results', '/lookup-webview'],
    title: 'Court case lookup',
    reason: 'The eCourts connection is being set up.',
    icon: 'search-outline',
  },
  {
    routes: ['/forgot-password'],
    title: 'Reset password by email',
    reason: 'Email sending is being set up. Use Continue with Google, or ask us to reset it.',
    icon: 'mail-outline',
  },
];

function matches(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

/** The entry for this path, or null when the screen works in this build. */
export function comingSoonFor(pathname: string | null | undefined, enabled = PREVIEW_COMING_SOON): ComingSoonEntry | null {
  if (!pathname) return null;
  const path = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  for (const entry of COMING_SOON) {
    if (!enabled && !entry.everywhere) continue;
    if (entry.routes.some((r) => matches(path, r))) return entry;
  }
  return null;
}
