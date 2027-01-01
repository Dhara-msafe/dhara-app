/**
 * "I am under 18", remembered on this device (1 Jan 2027).
 *
 * While it is set, app/_layout.tsx keeps the app on the under-18 page,
 * emergency help and rights information: no Ask, drafts, account or Head Out.
 * It is cleared only after a date of birth of 18 or more is typed on the
 * under-18 page. The date itself is never saved or sent.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'dhara_age_under18_v1';

let value: boolean | null = null; // null = not read from the phone yet
const listeners = new Set<(on: boolean | null) => void>();
const emit = () => listeners.forEach((l) => l(value));

export async function loadUnder18(): Promise<boolean> {
  if (value === null) {
    const saved = await AsyncStorage.getItem(KEY).catch(() => null);
    if (value === null) { value = saved === 'true'; emit(); }
  }
  return value;
}

export async function setUnder18(on: boolean): Promise<void> {
  value = on;
  emit();
  try { if (on) await AsyncStorage.setItem(KEY, 'true'); else await AsyncStorage.removeItem(KEY); } catch { /* this opening still follows it */ }
}

/** true / false, or null while the phone is still being read. */
export function useUnder18(): boolean | null {
  const [on, setOn] = useState(value);
  useEffect(() => {
    listeners.add(setOn);
    void loadUnder18().then(setOn);
    return () => { listeners.delete(setOn); };
  }, []);
  return on;
}
