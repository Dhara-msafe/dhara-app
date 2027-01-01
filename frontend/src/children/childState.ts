/**
 * The state the child is in, and what that state has of its own.
 *
 * It starts as the state of the account. A change is kept only while the app is
 * open: nothing about a child is written to the phone. states.json is in the
 * app, so the page works without internet; the server's copy is used when it
 * is newer.
 */
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { API_BASE, useAuth } from '../auth';
import { INDIAN_STATES } from '../indianStates';
import seed from './states.json';

export type ChildStateInfo = {
  commission?: { number: string; source: string };
  /** The national commission's own form for this place. */
  form_url?: string;
  /** Where the law on child marriage differs. */
  marriage?: string;
};
type Facts = { checked_on: string; states: Record<string, ChildStateInfo> };

let facts: Facts = seed;
let asked = false;
let picked: { uid: string | undefined; code: string } | null = null;

export function pickChildState(uid: string | undefined, code: string) {
  picked = { uid, code };
}

export function useChildState() {
  const { user } = useAuth();
  const [, refresh] = useState(0);
  // Back from the list of states.
  useFocusEffect(useCallback(() => { refresh((n) => n + 1); }, []));

  useEffect(() => {
    if (asked) return;
    asked = true;
    fetch(`${API_BASE}/api/children/states`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.states && d.checked_on > facts.checked_on) { facts = d; refresh((n) => n + 1); }
      })
      .catch(() => { asked = false; });
  }, []);

  const own = picked && picked.uid === user?.id ? picked.code : user?.state;
  const state = INDIAN_STATES.find((x) => x.code === own);
  return {
    code: state?.code ?? null,
    name: state?.name ?? '',
    info: (state && facts.states[state.code]) || {},
    checkedOn: facts.checked_on,
  };
}
