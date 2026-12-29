/**
 * One place that brings the Trusted circle to this phone (29 Dec 2026).
 *
 * The server's list is the circle; the phone's copy is what Home, Head Out,
 * Silent alert and Family Journey show. It used to be filled only by opening
 * the Trusted circle page, and a failed request was saved as "no one". Now it
 * is fetched right after sign-in, tried again until it works, and the phone's
 * copy is only ever replaced by a real answer.
 */
import { getActiveUserIdSync } from '../auth';
import { getCircle, saveCircle } from '../women/api';
import { mergeCircle } from '../women/circleSync';
import { noteCircle } from '../restore/changed';
import { listInvitations, type InviteLink } from './api';

/** loading: not asked yet or first try. retrying: failed, trying again by itself. */
export type CircleStatus = 'loading' | 'ok' | 'retrying';
let status: { uid: string | null; value: CircleStatus } = { uid: null, value: 'loading' };
export const circleStatus = (): CircleStatus => (status.uid === getActiveUserIdSync() ? status.value : 'loading');
function set(uid: string, value: CircleStatus) {
  if (status.uid === uid && status.value === value) return;
  status = { uid, value }; noteCircle();
}

const running = new Map<string, Promise<InviteLink[]>>();
const waiting = new Map<string, Promise<InviteLink[]>>();
/** Asks the server and updates the phone's copy. Throws when it could not. */
export function refreshCircle(token: string): Promise<InviteLink[]> {
  const uid = getActiveUserIdSync();
  if (!uid) return Promise.reject(new Error('signed out'));
  const already = running.get(uid);
  if (already) {
    // It may have been asked before the change the caller just made: ask once
    // more after it, one request for everyone who is waiting.
    let after = waiting.get(uid);
    if (!after) {
      after = already.catch(() => []).then(() => { waiting.delete(uid); return refreshCircle(token); });
      waiting.set(uid, after);
    }
    return after;
  }
  const run = (async () => {
    try {
      const links = await listInvitations(token, 'sent');
      if (getActiveUserIdSync() === uid) {   // another account may have signed in
        await saveCircle(mergeCircle(links as any, await getCircle()));
        set(uid, 'ok');
      }
      return links;
    } catch (e) {
      // A list that loaded before stays good; only a first load shows as failed.
      if (!(status.uid === uid && status.value === 'ok')) set(uid, 'retrying');
      throw e;
    } finally { running.delete(uid); }
  })();
  running.set(uid, run);
  return run;
}
