import { useCallback, useSyncExternalStore } from 'react';
import { useAuth } from '../auth';
import { chooseCopy, copyState, watchCopyState } from './accountCopy';
import { noteSaved } from './changed';

/** `on`: this person's private items also have a locked copy in their account. */
export function useAccountCopy() {
  const { user, token, language } = useAuth();
  const s = useSyncExternalStore(watchCopyState, copyState, copyState);
  const mine = !!user && !user.is_guest && !!token && s.uid === user.id && s.ready;
  const uid = user?.id;
  /** Resolves false when it could not be saved; nothing has changed then. */
  const choose = useCallback(async (on: boolean): Promise<boolean> => {
    if (!token || !uid) return false;
    try { await chooseCopy(token, uid, on, language?.code || 'en'); } catch { return false; }
    if (on) noteSaved();   // carry over what is already on this phone
    return true;
  }, [token, uid, language?.code]);
  return { available: mine, asked: mine && s.choice !== 'not_asked', on: mine && s.choice === 'yes', choose };
}
