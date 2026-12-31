import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '@/src/auth';
import { guideTopicFor, parseTopics, officerPoints, type GuideTopic } from '@/src/rightsTopics';

export type RightsGuide = { title: string; law: string; points: string[] };

/** The Rights tab's own list (same copy, same saved file), so it also opens without internet. */
async function topic(id: string, lang: string): Promise<RightsGuide | null> {
  const saved = `dhara_rights_topics_v1_${lang}`;
  let list: GuideTopic[] | null = null;
  try {
    const res = await fetch(`${API_BASE}/api/reference/topics?lang=${lang}`);
    list = res.ok ? parseTopics<GuideTopic>(await res.json()) : null;
    if (list) AsyncStorage.setItem(saved, JSON.stringify(list)).catch(() => {});
  } catch { /* offline: use the saved copy */ }
  if (!list) {
    try { list = parseTopics<GuideTopic>(JSON.parse((await AsyncStorage.getItem(saved)) || 'null')); } catch { list = null; }
  }
  const found = list?.find((t) => t.id === id);
  return found ? { title: found.title, law: found.law, points: officerPoints(found) } : null;
}

/** What the Rights tab says about a situation, in the person's language and in English for the officer. */
export function useRightsGuide(scenario: string, lang: string, wanted: boolean, attempt = 0) {
  const [state, setState] = useState<{ loading: boolean; guide: RightsGuide | null; english: RightsGuide | null }>({ loading: true, guide: null, english: null });
  useEffect(() => {
    const id = guideTopicFor(scenario);
    if (!wanted || !id) { setState({ loading: false, guide: null, english: null }); return; }
    let alive = true;
    setState({ loading: true, guide: null, english: null });
    Promise.all([topic(id, lang), lang === 'en' ? Promise.resolve(null) : topic(id, 'en')]).then(([guide, english]) => {
      if (alive) setState({ loading: false, guide: guide ?? english, english: guide ? english : null });
    });
    return () => { alive = false; };
  }, [scenario, lang, wanted, attempt]);
  return state;
}
