/**
 * The state the college is in, and what applies there.
 *
 * It starts as the state of the account and can be changed here, because many
 * people study away from home. The choice is kept per account on the phone.
 *
 * states.json is in the app, so the page works without internet. The server
 * has the same file (backend/data/campus_safety_states.json); when a law
 * changes, its newer copy is used without a new app build.
 */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { accountKey } from '../accountStorage';
import { API_BASE, useAuth } from '../auth';
import { INDIAN_STATES } from '../indianStates';
import seed from './states.json';

export type StateLaw = {
  name: string; punishment: string[]; college: string; also: string | null; note: string | null; source_url: string;
};
export type StateInfo = {
  law: StateLaw | null;
  commission: { number: string; kind: string } | null;
  helplines: { label: string; number: string; kind: string; about: string }[];
};

const STORE = 'dhara_campus_state_v1';
const STATES = seed.states as Record<string, StateInfo>;
const newer: Record<string, { info: StateInfo; checked_on: string }> = {};

export const infoFor = (code: string) => newer[code]?.info ?? STATES[code] ?? null;
export const checkedOn = (code: string) => newer[code]?.checked_on ?? seed.checked_on;
const known = (code: string | null | undefined) => (code && STATES[code] ? code : null);

export async function saveCollegeState(code: string): Promise<void> {
  try {
    const key = await accountKey(STORE);
    if (key) await AsyncStorage.setItem(key, code);
  } catch { /* the page still works for this visit */ }
}

let lastPick: { uid: string | undefined; code: string } | null = null;
export function pickCollegeState(uid: string | undefined, code: string) {
  lastPick = { uid, code };
  void saveCollegeState(code);
}

export function useCollegeState() {
  const { user } = useAuth();
  const uid = user?.id;
  const [picked, setPicked] = useState<string | null>(null);
  const [, refresh] = useState(0);

  useFocusEffect(useCallback(() => {
    let gone = false;
    if (lastPick && lastPick.uid === uid) { setPicked(lastPick.code); return undefined; }
    setPicked(null);
    accountKey(STORE)
      .then((key) => (key ? AsyncStorage.getItem(key) : null))
      .then((code) => { if (!gone && known(code)) setPicked(code); })
      .catch(() => {});
    return () => { gone = true; };
  }, [uid]));

  const code = known(picked) ?? known(user?.state);

  useEffect(() => {
    if (!code || newer[code]) return;
    let gone = false;
    fetch(`${API_BASE}/api/campus/states/${code}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.info && d.state === code && d.checked_on > seed.checked_on) {
          newer[code] = { info: d.info, checked_on: d.checked_on };
          if (!gone) refresh((n) => n + 1);
        }
      })
      .catch(() => {});
    return () => { gone = true; };
  }, [code]);

  return {
    code,
    name: INDIAN_STATES.find((x) => x.code === code)?.name ?? '',
    info: code ? infoFor(code) : null,
  };
}
