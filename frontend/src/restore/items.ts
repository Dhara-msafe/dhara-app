/**
 * What the account copy holds (29 Dec 2026, Callistus: someone who signs in
 * again must find DHARA as they left it). Names match SETTINGS and PRIVATE in
 * backend/api/account_copy_router.py.
 *
 * Not here on purpose: evidence recordings (their own backup), a running
 * journey, places searched in Head Out (cleared at sign-out), phone
 * permissions, and "listen for my phrase" (needs the microphone allowed again
 * on the new phone, so it must not look switched on).
 *
 * read() throws when it cannot tell, so a read error is never taken for
 * "removed" and never clears the copy.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { readHistoryForCopy, writeHistoryFromCopy } from '../draftHistory';
import { readPhraseForCopy, writePhraseFromCopy } from '../women/codePhraseStore';
import { GUIDE_COPY_KEYS } from '../guide/guideRegistry';
import type { How } from './merge';

export type CopyItem = {
  name: string; private: boolean; how: How;
  read: (uid: string) => Promise<string | null>;
  write: (uid: string, value: string) => Promise<void>;
  /** Removed on another phone. */
  remove: (uid: string) => Promise<void>;
};

const one = (name: string, key: (uid: string) => string, how: How = 'local', isPrivate = false): CopyItem => ({
  name, private: isPrivate, how,
  read: (uid) => AsyncStorage.getItem(key(uid)),
  write: (uid, value) => AsyncStorage.setItem(key(uid), value),
  remove: (uid) => AsyncStorage.removeItem(key(uid)),
});

/** Several small keys kept as one file. */
const bundle = (name: string, keys: readonly string[], how: How): CopyItem => ({
  name, private: false, how,
  read: async () => {
    const out: Record<string, string> = {};
    for (const [k, v] of await AsyncStorage.multiGet([...keys])) if (v != null) out[k] = v;
    return Object.keys(out).length ? JSON.stringify(out) : null;
  },
  write: async (_uid, value) => {
    const saved = JSON.parse(value) ?? {};
    const rows = keys.filter((k) => typeof saved[k] === 'string').map((k) => [k, saved[k]] as [string, string]);
    if (rows.length) await AsyncStorage.multiSet(rows);
  },
  remove: async () => {},
});

export const READ_ALOUD_KEYS = [
  'dhara_auto_speak', 'dhara_tts_volume', 'dhara_tts_voice',
  'dhara_voice_quiet', 'dhara_voice_quiet_source', 'dhara_voice_pref_known',
] as const;

export const COPY_ITEMS: CopyItem[] = [
  one('interests', (u) => `dhara_user_interests_v1_${u}`),
  one('shield_checkin', (u) => `ws_checkin_enabled_${u}`),
  one('alert_recording', (u) => `ws_silent_alert_evidence_pref_${u}`),
  one('shake', (u) => `ws_shake_opt_in_${u}`),
  one('shield_discreet', (u) => `dhara_shield_discreet_v1_${u}`),
  one('family_journey_on', (u) => `fj_enabled_v1_${u}`),
  one('my_files_marks', (u) => `dhara_myfiles_states_${u}`, 'union'),
  one('language_asked', (u) => `lang_onboarded_v1_${u}`),
  bundle('read_aloud', READ_ALOUD_KEYS, 'server'),
  bundle('guide', GUIDE_COPY_KEYS, 'union'),

  one('safety_plan', (u) => `ws_safety_plan_${u}`, 'union', true),
  one('missing_answers', (u) => `missing_answers_${u}`, 'union', true),
  // 'server': a new install writes an empty one as soon as the page opens.
  one('missing_support', (u) => `missing_support_${u}`, 'server', true),
  one('fraud_checklist', (u) => `dhara_fraud_checklist_v1_${u}`, 'union', true),
  { name: 'notices', private: true, how: 'union', read: readHistoryForCopy, write: writeHistoryFromCopy, remove: (uid) => writeHistoryFromCopy(uid, '[]') },
  // The website cannot keep a phrase, so it neither reads nor clears it.
  ...(Platform.OS === 'web' ? [] : (['code_phrase', 'hide_phrase'] as const).map((name): CopyItem => ({
    name, private: true, how: 'local',
    read: (uid) => readPhraseForCopy(name, uid),
    write: (uid, value) => writePhraseFromCopy(name, uid, value),
    remove: (uid) => writePhraseFromCopy(name, uid, ''),
  }))),
];
