/**
 * Preview "coming soon" gate.
 *
 * The independent DHARA build (off Emergent) does not yet have every backend
 * piece: there is no AI key (chat, drafting, scan, notetaker, translation),
 * file storage still points at Emergent, email is not set up, and the eCourts
 * token and in-app billing are missing. In a preview build those screens would
 * only show errors, so they show a "Coming soon" screen instead.
 *
 * Turned on only by EXPO_PUBLIC_PREVIEW_COMING_SOON=true (the web preview).
 * Phone builds leave it unset, so nothing changes there.
 */

export const PREVIEW_COMING_SOON = process.env.EXPO_PUBLIC_PREVIEW_COMING_SOON === 'true';

export type ComingSoonEntry = {
  /** Route prefixes, matched as the whole path or the path plus "/…". */
  routes: string[];
  title: string;
  /** Plain reason shown under the title. */
  reason: string;
  /** Ionicons name. */
  icon: string;
  /**
   * Tab screens (Ask, My files) render the card inside the screen itself, so
   * the bottom tabs and the desktop sidebar stay visible. The full-screen
   * gate skips these.
   */
  inline?: boolean;
};

export const COMING_SOON: ComingSoonEntry[] = [
  {
    routes: ['/session', '/history', '/engine'],
    title: 'Ask DHARA (AI legal help)',
    reason: 'The AI assistant is being moved to our own servers.',
    icon: 'chatbubbles-outline',
  },
  {
    routes: ['/ask'],
    title: 'Ask DHARA (AI legal help)',
    reason: 'The AI assistant is being moved to our own servers. Meanwhile, Rights and All help have answers you can use now.',
    icon: 'chatbubbles-outline',
    inline: true,
  },
  {
    routes: ['/fir-draft', '/drafts'],
    title: 'FIR and legal drafts',
    reason: 'Drafting uses the AI assistant, which is being moved to our own servers.',
    icon: 'document-text-outline',
  },
  {
    routes: ['/scan'],
    title: 'Scan a notice',
    reason: 'Reading documents needs the AI assistant and file storage, both being moved.',
    icon: 'scan-outline',
  },
  {
    routes: ['/missing'],
    title: 'Report a missing person',
    reason: 'Photo upload and the guided interview are being moved to our own servers.',
    icon: 'person-outline',
  },
  {
    routes: ['/women/evidence-locker'],
    title: 'Evidence locker',
    reason: 'Secure file storage is being moved to our own servers.',
    icon: 'lock-closed-outline',
  },
  {
    routes: ['/myfiles'],
    title: 'My files',
    reason: 'Secure file storage is being moved to our own servers.',
    icon: 'folder-outline',
    inline: true,
  },
  {
    routes: ['/notetaker', '/intake', '/intake-view', '/intakes', '/lawyer-home', '/advocate-register'],
    title: 'Advocate tools',
    reason: 'Consultation notes and client intake are being moved to our own servers.',
    icon: 'briefcase-outline',
  },
  {
    routes: ['/visitor/interpreter'],
    title: 'Interpreter',
    reason: 'Live translation uses the AI assistant, which is being moved.',
    icon: 'language-outline',
  },
  {
    routes: ['/lookup', '/lookup-results', '/lookup-webview'],
    title: 'Court case lookup',
    reason: 'The eCourts connection is being set up.',
    icon: 'search-outline',
  },
  {
    routes: ['/upgrade', '/pay-upi', '/admin-upi-review'],
    title: 'DHARA Pro',
    reason: 'Payments are being set up.',
    icon: 'star-outline',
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

/** True when this route leads to a Coming soon screen in this build. */
export function isComingSoon(route: string): boolean {
  return comingSoonFor(route) !== null;
}

/** The entry for this path, or null when the screen works in this build. */
export function comingSoonFor(pathname: string | null | undefined, enabled = PREVIEW_COMING_SOON): ComingSoonEntry | null {
  if (!enabled || !pathname) return null;
  const path = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  for (const entry of COMING_SOON) {
    if (entry.routes.some((r) => matches(path, r))) return entry;
  }
  return null;
}
