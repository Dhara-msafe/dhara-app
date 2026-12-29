/**
 * Brings a returning person's setup back (29 Dec 2026, Callistus: "they are
 * returning onto something that they all are already set up"). Starts the
 * moment someone is signed in, keeps trying until each part is done, and runs
 * again quietly when the app comes back or something is saved. Shows nothing.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth';
import { API_BASE } from '../apiBase';
import { syncBookmarks } from '../bookmarks';
import { notifyPhraseChanged } from '../safety/prefs';
import { refreshCircle } from '../trustedCircle/circleStore';
import { loadCopyChoice, syncAccountCopy } from './accountCopy';
import { onRestored, onSaved } from './changed';
import { keepTrying } from './keepTrying';

const TRUSTED_CIRCLE = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_RECIPIENT === 'true';
const AGAIN_AFTER_MS = 5 * 60_000;
const SAVE_WAIT_MS = 4_000;

export function AccountRestore() {
  const { user, token } = useAuth();
  const uid = user && !user.is_guest ? user.id : null;

  useEffect(() => { void loadCopyChoice(uid); }, [uid]);
  useEffect(() => onRestored(notifyPhraseChanged), []);

  useEffect(() => {
    if (!uid || !token) return;
    const jobs = [
      ...(TRUSTED_CIRCLE ? [keepTrying(() => refreshCircle(token))] : []),
      keepTrying(() => syncAccountCopy(token, uid)),
      keepTrying(() => syncBookmarks(API_BASE as string, token)),
    ];
    let last = Date.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const copy = jobs[TRUSTED_CIRCLE ? 1 : 0];
    const offSaved = onSaved(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; copy.again(); }, SAVE_WAIT_MS);
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        const due = Date.now() - last > AGAIN_AFTER_MS;
        if (due) last = Date.now();
        jobs.forEach((j) => { if (due || !j.done()) j.again(); });
      } else if (s === 'background' && timer) {
        clearTimeout(timer); timer = null; copy.again();   // saved a moment ago: send it before the app sleeps
      }
    });
    return () => { offSaved(); sub.remove(); if (timer) clearTimeout(timer); jobs.forEach((j) => j.stop()); };
  }, [uid, token]);

  return null;
}
