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
  /** One line on what it will do, or empty. Never say why it is not open yet. */
  reason: string;
  /** Also gated in phone builds, not only in the web preview (owner, 28 Dec 2026). */
  everywhere?: boolean;
  /** People may arrive here in danger: also show the 112 line. */
  danger?: boolean;
  /** Helplines that stay one tap away on the Coming soon screen. */
  calls?: { number: string; label: string; red?: boolean }[];
  /** Ionicons name. */
  icon: string;
};

export const COMING_SOON: ComingSoonEntry[] = [
  {
    // 1 Jan 2027: the children pages wait for a lawyer to read the wording.
    // Open them by removing this entry. The All help card then moves back to Safety.
    routes: ['/children'],
    title: 'Children',
    reason: 'Call Childline 1098 or 112 immediately if a child is in danger.',
    everywhere: true,
    calls: [{ number: '112', label: 'Police and emergency', red: true }, { number: '1098', label: 'Childline' }],
    icon: 'heart-outline',
  },
  {
    routes: ['/action-plan'],
    title: 'Action plan',
    reason: '',
    everywhere: true,
    danger: true,
    icon: 'list-outline',
  },
  {
    routes: ['/scan'],
    title: 'Scan a notice',
    // 28 Dec 2026 (Callistus): Coming soon on phones too, and say nothing about
    // whether it works. Open it by removing this entry (and rebuild web + APK).
    reason: '',
    everywhere: true,
    icon: 'scan-outline',
  },
  {
    routes: ['/notetaker', '/intake', '/intake-view', '/intakes', '/lawyer-home', '/advocate-register'],
    title: 'Advocate tools',
    reason: 'Tools for advocates: clients, consultation notes and secure client forms.',
    icon: 'briefcase-outline',
  },
  {
    routes: ['/lookup', '/lookup-results', '/lookup-webview'],
    title: 'Court case lookup',
    reason: '',
    everywhere: true,
    icon: 'search-outline',
  },
  {
    routes: ['/ipc-bns-lookup'],
    title: 'BNS section search',
    // 29 Dec 2026: no row is signed off yet, so the server hides every new
    // section number and a search can't answer. Open it by removing this entry.
    reason: '',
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
