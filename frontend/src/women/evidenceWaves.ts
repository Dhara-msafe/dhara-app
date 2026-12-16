/**
 * Sound picture + length for saved voice notes (17 Dec 2026).
 *
 * Stored on this device only, next to the locker list, keyed by item id:
 * 48 loudness numbers (0..1) and the length in ms. No audio is stored here.
 * Notes saved before this existed simply have no entry and show plain bars.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type WaveInfo = { l: number[]; d: number };
const key = (scope: string) => `dhara_evidence_waves_${scope}`;

export async function loadWaves(scope: string): Promise<Record<string, WaveInfo>> {
  try {
    const raw = await AsyncStorage.getItem(key(scope));
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export async function saveWave(scope: string, id: string, info: WaveInfo): Promise<void> {
  try {
    const all = await loadWaves(scope);
    all[id] = info;
    await AsyncStorage.setItem(key(scope), JSON.stringify(all));
  } catch {}
}

export async function removeWave(scope: string, id: string): Promise<void> {
  try {
    const all = await loadWaves(scope);
    if (!(id in all)) return;
    delete all[id];
    await AsyncStorage.setItem(key(scope), JSON.stringify(all));
  } catch {}
}

export function formatLen(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
