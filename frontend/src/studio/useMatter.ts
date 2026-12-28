/** One open matter: loads it, sends changes, and keeps what was typed when a
 *  change is refused (the caller's own fields are never reset from here). */
import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/src/auth';
import { StudioError, studio, type Matter } from './api';

export type Act = (method: string, path: string, body?: unknown) => Promise<Matter | null>;

export function useMatter(matterId: string) {
  const { token } = useAuth();
  const [matter, setMatter] = useState<Matter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rev = useRef(0);
  const working = useRef(false);

  const show = useCallback((m: Matter) => { rev.current = m.rev; setMatter(m); return m; }, []);

  const reload = useCallback(async () => {
    if (!token) return;
    try { show(await studio(token, 'GET', `/matters/${matterId}`)); setError(null); } catch (e: any) { setError(e.message); }
  }, [token, matterId, show]);

  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  /** Run one change at a time. Gives null, and shows why, if it was refused. */
  const run = useCallback(async <T,>(job: (token: string, rev: number) => Promise<T>): Promise<T | null> => {
    if (!token || working.current) return null;
    working.current = true; setBusy(true); setError(null);
    try {
      return await job(token, rev.current);
    } catch (e: any) {
      if (e instanceof StudioError && e.status === 409) {
        // Refused because something changed: show the file as it is now, and keep the reason on screen.
        await studio(token, 'GET', `/matters/${matterId}`).then(show).catch(() => {});
      }
      setError(e.message);
      return null;
    } finally {
      working.current = false; setBusy(false);
    }
  }, [token, matterId, show]);

  const act: Act = useCallback(
    (method, path, body) => run(async (t, r) => show(await studio(t, method, `/matters/${matterId}${path}`, body, r))),
    [run, show, matterId],
  );

  return { matter, error, busy, act, run, show, reload, setError, token };
}

export type MatterCtx = Omit<ReturnType<typeof useMatter>, 'matter'> & { matter: Matter };
