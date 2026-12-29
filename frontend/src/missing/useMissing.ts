/**
 * The saved missing-person report: read when a screen opens, written on every
 * change. Answers and the map point stay on this device.
 */
import { noteSaved } from '../restore/changed';
import { useCallback, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../auth';
import { firstName, migrateAnswers, type Answers } from './model';
import { answersKey, loadSupport, saveSupport, type MissingSupport } from './support';
import { langOf, sayer } from './words';

/** One write at a time, so a slow write can never put back an older answer. */
let writes: Promise<unknown> = Promise.resolve();
function queue<T>(job: () => Promise<T>): Promise<T> {
  const next = writes.then(job, job);
  writes = next.catch(() => {});
  return next;
}

export function useMissing() {
  const { user, token, language } = useAuth();
  const userId = user?.id;
  const lang = langOf(language.code);
  const [answers, setAnswers] = useState<Answers>({});
  const [support, setSupport] = useState<MissingSupport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  const latest = useRef<Answers>({});
  const latestSupport = useRef<MissingSupport | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    if (!userId) { setLoading(false); return; }
    (async () => {
      await writes;
      const raw = await AsyncStorage.getItem(answersKey(userId));
      const stored = await loadSupport(userId);
      if (!active) return;
      latest.current = migrateAnswers(raw ? JSON.parse(raw) : {});
      latestSupport.current = stored;
      setAnswers(latest.current); setSupport(stored);
    })().catch(() => { if (active) setSaveError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]));

  const patch = useCallback((change: Answers) => {
    if (!userId) return;
    const next = { ...latest.current, ...change };
    // The "this is true" tick belongs to the answers it was given for.
    if (!('declaration' in change)) delete next.declaration;
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    latest.current = next;
    setAnswers(next);
    queue(() => AsyncStorage.setItem(answersKey(userId), JSON.stringify(next)).then(noteSaved))
      .then(() => setSaveError(false), () => setSaveError(true));
  }, [userId]);

  const patchSupport = useCallback((change: Partial<MissingSupport>) => {
    if (!userId || !latestSupport.current) return;
    const next = { ...latestSupport.current, ...change };
    latestSupport.current = next;
    setSupport(next);
    queue(() => saveSupport(userId, next)).then(() => setSaveError(false), () => setSaveError(true));
  }, [userId]);

  const say = useMemo(() => sayer(lang, firstName(answers)), [lang, answers]);
  return { user, userId, token, lang, voiceLang: language.code, answers, support, loading, saveError, patch, patchSupport, say };
}
