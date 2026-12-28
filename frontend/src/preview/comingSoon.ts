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
 * Phone builds leave it unset, so only entries marked `everywhere` are gated
 * there. 29 Dec 2026: Action plan and Court case lookup too, because Google
 * Play refuses screens that open but don't work.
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
  /** People may arrive here in danger: also show the 112 line. */
  danger?: boolean;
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
    everywhere: true,
    danger: true,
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
    everywhere: true,
    icon: 'search-outline',
  },
  {
    routes: ['/ipc-bns-lookup'],
    title: 'BNS section search',
    // 29 Dec 2026: no row is signed off yet, so the server hides every new
    // section number and a search can't answer. Open it by removing this entry.
    reason: 'Coming soon',
    everywhere: true,
    icon: 'library-outline',
  },
];

function matches(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

/** The entry for this path, or null when the screen works in this build. */
export function comingSoonFor(pathname: string | null | undefined, enabled = PREVIEW_COMING_SOON): ComingSoonEntry | null {
  if (!pathname) return null;
  // Links may carry the router's group, e.g. /(tabs)/lookup.
  const path = pathname.split('?')[0].replace(/\/\([^)]+\)/g, '').replace(/\/+$/, '') || '/';
  for (const entry of COMING_SOON) {
    if (!enabled && !entry.everywhere) continue;
    if (entry.routes.some((r) => matches(path, r))) return entry;
  }
  return null;
}
