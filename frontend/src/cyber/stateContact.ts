/**
 * The state cyber officer's contact, for the one state the person chose.
 * The server sends that state only. The last answer is kept on the phone, so
 * the card opens at once and works without internet.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '../auth';

export type StateContact = {
  state: string;
  state_name: string;
  phone: string | null;
  email: string | null;
  grievance_email: string | null;
  checked_on: string;
  source_url: string;
};

const DAY = 24 * 60 * 60 * 1000;
const keyFor = (state: string) => `dhara_cyber_contact_v1_${state}`;

export type ContactResult = { contact: StateContact | null; loading: boolean };

export function useStateContact(state: string | null | undefined): ContactResult {
  const [result, setResult] = useState<ContactResult>({ contact: null, loading: !!state });

  useEffect(() => {
    if (!state) { setResult({ contact: null, loading: false }); return; }
    let gone = false;
    const show = (contact: StateContact | null, loading: boolean) => { if (!gone) setResult({ contact, loading }); };
    (async () => {
      let kept: { at: number; contact: StateContact } | null = null;
      try { kept = JSON.parse((await AsyncStorage.getItem(keyFor(state))) || 'null'); } catch {}
      show(kept?.contact ?? null, !kept);
      if (kept && Date.now() - kept.at < DAY) return;
      try {
        const res = await fetch(`${API_BASE}/api/cyber/contacts/${encodeURIComponent(state)}`);
        if (!res.ok) throw new Error(String(res.status));
        const contact: StateContact = await res.json();
        show(contact, false);
        await AsyncStorage.setItem(keyFor(state), JSON.stringify({ at: Date.now(), contact }));
      } catch {
        show(kept?.contact ?? null, false);
      }
    })();
    return () => { gone = true; };
  }, [state]);

  // Never show one state's officer while another state is loading.
  if (result.contact && result.contact.state !== state) return { contact: null, loading: true };
  return result;
}
