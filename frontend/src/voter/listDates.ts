/** The voter list dates of one state, from the server. Kept on the phone for a day. */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '../auth';

export type DateKey = 'draft' | 'claims_from' | 'claims_to' | 'left_out_to' | 'decide_by' | 'final';
export type ListDates = {
  state: string;
  state_name: string;
  dates: Partial<Record<DateKey, string>>;
  source: string;
  source_url: string;
  checked_on: string;
};

const DAY = 24 * 60 * 60 * 1000;

export function useListDates(state: string | null | undefined): { info: ListDates | null; loading: boolean } {
  const [result, setResult] = useState<{ info: ListDates | null; loading: boolean }>({ info: null, loading: !!state });

  useEffect(() => {
    if (!state) { setResult({ info: null, loading: false }); return; }
    let gone = false;
    const show = (info: ListDates | null, loading: boolean) => { if (!gone) setResult({ info, loading }); };
    const key = `dhara_voter_dates_v1_${state}`;
    (async () => {
      let kept: { at: number; info: ListDates } | null = null;
      try { kept = JSON.parse((await AsyncStorage.getItem(key)) || 'null'); } catch {}
      show(kept?.info ?? null, !kept);
      if (kept && Date.now() - kept.at < DAY) return;
      try {
        const res = await fetch(`${API_BASE}/api/voter/list-dates/${encodeURIComponent(state)}`);
        if (!res.ok) throw new Error(String(res.status));
        const info: ListDates = await res.json();
        show(info, false);
        await AsyncStorage.setItem(key, JSON.stringify({ at: Date.now(), info }));
      } catch {
        show(kept?.info ?? null, false);
      }
    })();
    return () => { gone = true; };
  }, [state]);

  // Never show one state's dates while another state is loading.
  return result.info && result.info.state !== state ? { info: null, loading: true } : result;
}
