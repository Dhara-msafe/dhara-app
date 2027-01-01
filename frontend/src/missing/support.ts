import { noteSaved } from '../restore/changed';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { API_BASE } from '../auth';
import { closeShare } from './share';

export type MissingLocation = { latitude: number; longitude: number; accuracy?: number; source: 'gps' | 'manual' };
/** What happened after the letter was handed in. Kept on the device. */
export type MissingFollowUp = {
  firNumber?: string; firOfficer?: string; firSavedAt?: string;
  notes?: { at: string; text: string }[];
};
export type MissingSupport = {
  draftId: string; location?: MissingLocation; photosAttached?: boolean; firPhoto?: boolean;
  station?: { name: string; phone?: string | null };
  followUp?: MissingFollowUp;
};
export type MissingPhoto = { file_id: string; filename: string; size: number };
export const answersKey = (userId: string) => `missing_answers_${userId}`;
const supportKey = (userId: string) => `missing_support_${userId}`;
export const mapUrl = (location: MissingLocation) => `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`;

/** Reads only: null when no report was started on this device. */
export async function readSupport(userId: string): Promise<MissingSupport | null> {
  const raw = await AsyncStorage.getItem(supportKey(userId));
  return raw ? JSON.parse(raw) : null;
}
export async function loadSupport(userId: string): Promise<MissingSupport> {
  const saved = await readSupport(userId);
  if (saved) return saved;
  const support = { draftId: `missing-${Date.now()}-${Math.random().toString(36).slice(2, 12)}` };
  await saveSupport(userId, support);
  return support;
}
export const saveSupport = (userId: string, data: MissingSupport) => AsyncStorage.setItem(supportKey(userId), JSON.stringify(data)).then(noteSaved);
export const clearSupport = (userId: string) => AsyncStorage.multiRemove([supportKey(userId), answersKey(userId)]).then(noteSaved);
/** The photo of the FIR is kept apart, so it never goes into the complaint. */
export const firBundle = (draftId: string) => `${draftId}-fir`;
export const photoUrl = (draftId: string, id?: string) => `${API_BASE}/api/missing/${draftId}/photos${id ? '/' + id : ''}`;
export async function photoRequest(draftId: string, token: string, id?: string, init?: RequestInit) {
  const response = await fetch(photoUrl(draftId, id), { ...init, headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Could not load photos. Please try again.');
  }
  return response;
}

/** Takes every photo of this report out of the app, then clears the answers.
 *  Photos first: if that fails, the report stays so it can be tried again. */
export async function closeReport(userId: string, token: string): Promise<void> {
  const support = await loadSupport(userId);
  const bundles = [support.photosAttached && support.draftId, support.firPhoto && firBundle(support.draftId)].filter(Boolean) as string[];
  for (const bundle of bundles) {
    const photos: MissingPhoto[] = await (await photoRequest(bundle, token)).json();
    for (const photo of photos) await photoRequest(bundle, token, photo.file_id, { method: 'DELETE' });
  }
  // Anyone who was told stops seeing the details, whether or not they heard the news.
  await closeShare(token, support.draftId, false);
  await clearSupport(userId);
}

// Temporary in-memory representation for PDF rendering, never persisted as base64.
/** The person's photos, ready to print in a letter. `most` stops early when only the first is needed. */
export async function letterPhotos(support: MissingSupport | null | undefined, token: string, most = 3): Promise<string[]> {
  if (!support?.photosAttached) return [];
  try {
    const files: MissingPhoto[] = await (await photoRequest(support.draftId, token)).json();
    return await Promise.all(files.slice(0, most).map((photo) => photoForPdf(support.draftId, photo, token)));
  } catch {
    throw new Error('The photos could not be loaded. Check your internet and try again, or make the letter without them.');
  }
}

export const photoForPdf = (draftId: string, photo: MissingPhoto, token: string) =>
  pictureData(photoUrl(draftId, photo.file_id), { Authorization: `Bearer ${token}` });

/** A stored picture as a data address. */
export async function pictureData(url: string, headers: Record<string, string> = {}): Promise<string> {
  if (Platform.OS === 'web') {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error('A photo could not be loaded. Please retry.');
    const blob = await response.blob();
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob); });
  }
  const fs = await import('expo-file-system/legacy');
  const uri = `${fs.cacheDirectory}missing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  try {
    const result = await fs.downloadAsync(url, uri, { headers });
    if (result.status !== 200) throw new Error('A photo could not be loaded. Please retry.');
    return 'data:image/jpeg;base64,' + await fs.readAsStringAsync(uri, { encoding: fs.EncodingType.Base64 });
  } finally { await fs.deleteAsync(uri, { idempotent: true }).catch(() => {}); }
}
