/**
 * Archived / Trash marks for complaints. They live on this device, per
 * account. One shared copy, so a complaint moved to Trash in My files also
 * leaves Home and "Start a complaint" at once.
 */
import { noteSaved, onRestored } from '../restore/changed';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** 'deleted' was set by older versions, which only hid the complaint. */
export type ItemState = 'active' | 'archived' | 'trashed' | 'deleted';
type Snapshot = { userId: string; states: Record<string, ItemState>; ready: boolean };

const keyFor = (userId: string) => `dhara_myfiles_states_${userId}`;
let current: Snapshot = { userId: '', states: {}, ready: false };
const listeners = new Set<() => void>();
const publish = (next: Snapshot) => { current = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function load(userId: string) {
  if (current.userId === userId) return;
  publish({ userId, states: {}, ready: false });
  const done = (states: Snapshot['states']) => { if (current.userId === userId && !current.ready) publish({ userId, states, ready: true }); };
  AsyncStorage.getItem(keyFor(userId)).then((raw) => done(raw ? JSON.parse(raw) : {})).catch(() => done({}));
}

onRestored(() => {
  const userId = current.userId;
  if (!userId) return;
  AsyncStorage.getItem(keyFor(userId)).then((raw) => { if (raw && current.userId === userId) publish({ userId, states: JSON.parse(raw), ready: true }); }).catch(() => {});
});

export function useFileStates(userId = 'guest') {
  const snap = useSyncExternalStore(subscribe, () => current, () => current);
  useEffect(() => load(userId), [userId]);
  const setState = useCallback((id: string, state: ItemState) => {
    if (current.userId !== userId || !current.ready) return;
    const states = { ...current.states, [id]: state };
    publish({ ...current, states });
    AsyncStorage.setItem(keyFor(userId), JSON.stringify(states)).then(noteSaved).catch(() => {});
  }, [userId]);
  const mine = snap.userId === userId;
  return { states: mine ? snap.states : {}, ready: mine && snap.ready, setState };
}

/** True unless the complaint was archived, moved to Trash or deleted. */
export const inUse = (state?: ItemState) => !state || state === 'active';
