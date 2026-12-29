/**
 * Activity trace (12 Dec 2026, admin dashboard).
 *
 * Tags every call this app makes to the DHARA server with:
 *   X-Dhara-Screen   the screen that was open (route path)
 *   X-Dhara-Action   the button/link tapped just before the call (web: its
 *                    visible label or accessibility label; native: "tap")
 *   X-Dhara-Session  a random id for this app opening (not tied to a person)
 *   X-Request-Id     a random id for this one call
 *   X-Dhara-Platform web / ios / android, and X-Dhara-App-Version
 *
 * The server only stores these when request logging is switched on, and
 * scrubs emails/phone numbers out of labels. Nothing typed by the person is
 * ever sent here: only button labels and screen names.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_BASE } from './apiBase';

const ACTION_WINDOW_MS = 6000;

function rid(): string {
  const c: any = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const SESSION = rid();
let screen = '';
let lastAction: { label: string; at: number } | null = null;

export function setTraceScreen(path: string | null | undefined) {
  screen = (path || '').slice(0, 120);
}

/** Note a tap. Labels are trimmed to 60 characters. */
export function noteTraceAction(label: string) {
  const clean = (label || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  lastAction = { label: clean || 'tap', at: Date.now() };
}

function currentAction(): string {
  if (!lastAction || Date.now() - lastAction.at > ACTION_WINDOW_MS) return '';
  return lastAction.label;
}

function labelOf(el: any): string {
  let n = el;
  for (let i = 0; n && i < 8; i++, n = n.parentElement) {
    const role = n.getAttribute?.('role');
    const tag = (n.tagName || '').toLowerCase();
    if (role === 'button' || role === 'link' || role === 'tab' || role === 'switch' || role === 'checkbox'
        || tag === 'button' || tag === 'a' || n.onclick || n.getAttribute?.('tabindex') === '0') {
      if (n.type === 'password') return 'tap';
      return n.getAttribute?.('aria-label') || (n.innerText || n.textContent || '').split('\n')[0] || 'tap';
    }
  }
  return '';
}

function isOurServer(url: string): boolean {
  return !!API_BASE && url.startsWith(API_BASE);
}

let installed = false;

export function installActivityTrace() {
  if (installed) return;
  installed = true;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      try {
        const label = labelOf(e.target);
        if (label) noteTraceAction(label);
      } catch {}
    }, true);
  }

  const orig = (globalThis as any).fetch;
  if (typeof orig !== 'function') return;
  const version = String(Constants.expoConfig?.version ?? '');

  (globalThis as any).fetch = function tracedFetch(input: any, init?: any) {
    try {
      const url = typeof input === 'string' ? input : (input && typeof input.href === 'string' ? input.href : '');
      if (url && isOurServer(url)) {
        const h = new Headers(init?.headers || undefined);
        if (!h.has('X-Request-Id')) h.set('X-Request-Id', rid());
        h.set('X-Dhara-Session', SESSION);
        if (screen) h.set('X-Dhara-Screen', screen);
        const act = currentAction();
        // A call that says itself which button and when (Head Out) keeps that.
        if (act && !h.has('X-Dhara-Action')) h.set('X-Dhara-Action', act);
        h.set('X-Dhara-Platform', Platform.OS);
        if (version) h.set('X-Dhara-App-Version', version);
        return orig(input, { ...(init || {}), headers: h });
      }
    } catch {}
    return orig(input, init);
  };
}

/**
 * Step notes for flows that run only on the phone (17 Dec 2026: code phrase ->
 * Evidence Locker). Sends just the step name to /api/trace/event/<name> so it
 * appears in the admin Activity trace. Never sends audio, text or the phrase.
 * Only in builds with EXPO_PUBLIC_TRACE_SAFETY_EVENTS=true (test APKs);
 * switch it off before the public release.
 */
export function traceEvent(name: string) {
  try {
    if (process.env.EXPO_PUBLIC_TRACE_SAFETY_EVENTS !== 'true') return;
    if (!API_BASE || !/^[a-z_]{3,60}$/.test(name)) return;
    void (globalThis as any).fetch(`${API_BASE}/api/trace/event/${name}`, { method: 'POST' }).catch(() => {});
  } catch {}
}
