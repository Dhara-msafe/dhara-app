/**
 * What My files shows from the missing person feature: the report kept on this
 * device, and the photos kept in the person's account.
 */
import { useCallback, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { API_BASE, useAuth } from '../auth';
import { migrateAnswers, reportProgress } from '../missing/model';
import { answersKey, firBundle, readSupport, saveSupport, type MissingPhoto } from '../missing/support';

export type MissingReport = { name: string; status: string; route: string; draftId?: string };
export type SavedMissingPhoto = MissingPhoto & { draft_id: string; added_at: string };
export const isFirPhoto = (p: SavedMissingPhoto) => p.draft_id.endsWith('-fir');

/** The report on this device, or null. Reads only: it never starts one. */
export function useMissingReport() {
  const { user } = useAuth();
  const userId = user?.id;
  const [report, setReport] = useState<MissingReport | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!userId) { setReport(null); return; }
    (async () => {
      const raw = await AsyncStorage.getItem(answersKey(userId));
      const answers = migrateAnswers(raw ? JSON.parse(raw) : {});
      const support = await readSupport(userId);
      if (active) setReport(answers.missing_name ? { name: answers.missing_name, draftId: support?.draftId, ...reportProgress(answers, !!support?.location, !!support?.followUp?.firNumber) } : null);
    })().catch(() => { if (active) setReport(null); });
    return () => { active = false; };
  }, [userId]));
  return { report, clear: () => setReport(null) };
}

export function useMissingPhotos() {
  const { user, token } = useAuth();
  const [items, setItems] = useState<SavedMissingPhoto[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!user?.id || !token) { setItems([]); return; }
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    setError(false);
    void fetch(`${API_BASE}/api/missing/photos`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((data) => { if (active && Array.isArray(data)) setItems(data); })
      .catch(() => { if (active) setError(true); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  // Retry deliberately changes the callback identity to restart the focused request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, token, attempt]));
  return {
    items, error, retry: () => setAttempt((v) => v + 1),
    remove: (fileId: string) => setItems((all) => all.filter((p) => p.file_id !== fileId)),
  };
}

/** After the last photo of a set is deleted, the report on this device must
 *  stop saying that photos are attached. */
export async function photosGone(userId: string, draftId: string): Promise<void> {
  const support = await readSupport(userId);
  if (!support) return;
  if (support.draftId === draftId) await saveSupport(userId, { ...support, photosAttached: false });
  else if (firBundle(support.draftId) === draftId) await saveSupport(userId, { ...support, firPhoto: false });
}
