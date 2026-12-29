/**
 * What a person ticked and the complaint numbers they saved, kept on the
 * phone per account (src/accountStorage.ts), and in the account's locked copy
 * when they said yes to it (src/restore/).
 */
import { noteSaved, onRestored } from '../restore/changed';
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { accountKey } from '../accountStorage';

const STORE = 'dhara_fraud_checklist_v1';

export type NumberKey = 'cyber_no' | 'bank_no' | 'fir_no';
export type Progress = {
  v: 2;
  /** Case id to the step ids that are done. */
  cases: Record<string, string[]>;
  numbers: Partial<Record<NumberKey, string>>;
};

export const EMPTY: Progress = { v: 2, cases: {}, numbers: {} };

/** Anything that is not the current shape (the old 7-step list) starts empty. */
export function readProgress(raw: string | null): Progress {
  try {
    const p = raw ? JSON.parse(raw) : null;
    if (p?.v === 2 && p.cases && p.numbers) return p;
  } catch {}
  return EMPTY;
}

export function toggled(p: Progress, caseId: string, stepId: string): Progress {
  const done = p.cases[caseId] ?? [];
  const next = done.includes(stepId) ? done.filter((s) => s !== stepId) : [...done, stepId];
  return { ...p, cases: { ...p.cases, [caseId]: next } };
}

export function useFraudProgress() {
  const [progress, setProgress] = useState<Progress>(EMPTY);
  const latest = useRef<Progress>(EMPTY);

  const load = useCallback(async () => {
    try {
      const key = await accountKey(STORE);
      latest.current = readProgress(key ? await AsyncStorage.getItem(key) : null);
      setProgress(latest.current);
    } catch {}
  }, []);
  useEffect(() => { load(); return onRestored(() => { void load(); }); }, [load]);

  const save = useCallback(async (change: (p: Progress) => Progress) => {
    latest.current = change(latest.current);
    setProgress(latest.current);
    try {
      const key = await accountKey(STORE);
      if (key) { await AsyncStorage.setItem(key, JSON.stringify(latest.current)); noteSaved(); }
    } catch {}
  }, []);

  return { progress, save, reload: load };
}
