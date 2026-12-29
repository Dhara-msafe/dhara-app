/**
 * Evidence proof at capture (17 Dec 2026, Callistus).
 *
 * Every photo, video and voice note (including code-phrase recordings) gets:
 *  - the location where it was taken, saved ON THE PHONE only (encrypted in
 *    the evidence manifest, see evidenceManifest.ts);
 *  - a seal: SHA-256 of "file fingerprint | phone time | location";
 *  - a server-confirmed time: only the seal and the phone time are sent to
 *    DHARA, which stamps its OWN clock time on it, so changing the phone's
 *    date can't change when the item is shown as taken. Card pick
 *    "Fingerprint + time, location sealed": the file, the location and any
 *    text never leave the phone.
 * With no signal the seal waits on the phone and is sent the next time the
 * locker or Ask opens with signal (confirmPendingProofs).
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { API_BASE } from '../apiBase';
import { readEncryptedBytes, loadSegments, type RecordingItem } from './evidenceStore';
import {
  appendToChain, getManifestEntry, listManifestEntries, saveAnchorReceipt, saveSealHash, sha256Hex,
  type GpsPoint, type ManifestEntry,
} from './evidenceManifest';

const ASKED_KEY = 'dhara_evidence_location_asked_v1';

/** "lat,lng,accuracy" with fixed decimals, or "none". Part of the seal. */
export function gpsSealText(gps: GpsPoint | null | undefined): string {
  if (!gps) return 'none';
  return `${gps.lat.toFixed(6)},${gps.lng.toFixed(6)},${Math.round(gps.accuracy ?? 0)}`;
}

/** The text that is hashed into the seal (pure; tested). */
export function sealInput(fileHash: string, phoneTime: string, gps: GpsPoint | null | undefined): string {
  return `${fileHash}|${phoneTime}|${gpsSealText(gps)}`;
}

/**
 * Where the phone is now. Never blocks long: last known position first, then
 * a fresh fix for up to 6 s. `mayAsk` lets the locker ask for permission once
 * per phone (with the system prompt); a code-phrase recording never asks,
 * because a pop-up would give it away.
 */
export async function captureLocation(mayAsk: boolean): Promise<GpsPoint | null> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && mayAsk && perm.canAskAgain !== false) {
      const asked = await AsyncStorage.getItem(ASKED_KEY).catch(() => null);
      if (!asked) {
        await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
        perm = await Location.requestForegroundPermissionsAsync();
      }
    }
    if (!perm.granted) return null;
    let best: Location.LocationObject | null = null;
    try { best = await Location.getLastKnownPositionAsync({ maxAge: 120_000 }); } catch { /* none */ }
    try {
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<null>((r) => setTimeout(() => r(null), 6000)),
      ]);
      if (fresh && (!best || (fresh.coords.accuracy ?? 9e9) <= (best.coords.accuracy ?? 9e9) * 1.5)) best = fresh;
    } catch { /* keep last known */ }
    if (!best) return null;
    return { lat: best.coords.latitude, lng: best.coords.longitude, accuracy: best.coords.accuracy ?? undefined };
  } catch {
    return null;
  }
}

/** Fingerprint bytes of an item: its encrypted file, or for a segmented
 * recording the joined fingerprints of its parts. */
async function fingerprintBytes(scope: string, item: RecordingItem): Promise<Uint8Array> {
  if (item.recording_format_version === 2 && item.session_id) {
    const segs = await loadSegments(scope, item.session_id);
    const parts: string[] = [];
    for (const seg of segs) parts.push(await sha256Hex(await readEncryptedBytes(seg)));
    return new TextEncoder().encode(parts.join('|'));
  }
  return readEncryptedBytes(item);
}

/** Saves location + seal for a just-captured item, on the phone only.
 * Safe to call twice (the second call does nothing). */
export async function sealCapturedItem(scope: string, item: RecordingItem, gps: GpsPoint | null): Promise<ManifestEntry | null> {
  try {
    const existing = await getManifestEntry(scope, item.id);
    if (existing?.sealHash) return existing;
    const entry = existing ?? await appendToChain(
      scope,
      { id: item.id, type: item.type, ext: item.ext, createdAt: item.createdAt },
      await fingerprintBytes(scope, item),
      gps,
    );
    const seal = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      sealInput(entry.sha256, entry.createdAt, entry.gps),
    );
    await saveSealHash(scope, item.id, seal);
    return { ...entry, sealHash: seal };
  } catch {
    return null;
  }
}

let flushing = false;
/** Sends every sealed-but-unconfirmed item's seal to the server (no file, no
 * location). Returns how many got a server time. Quietly stops when offline. */
export async function confirmPendingProofs(scope: string, token: string | null): Promise<number> {
  if (!token || !API_BASE || flushing) return 0;
  flushing = true;
  let done = 0;
  try {
    const pending = (await listManifestEntries(scope)).filter(e => e.sealHash && !e.anchor);
    for (const e of pending) {
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/api/evidence/anchor`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            item_id: e.id, scope, type: e.type,
            manifest_hash: e.sealHash, chain_hash: e.chainHash, prev_hash: e.prevHash,
            device_time: e.createdAt,
            gps: null,
          }),
        });
      } catch { break; } // offline: try again later
      if (!res.ok) { if (res.status >= 500 || res.status === 401) break; continue; }
      const data = await res.json().catch(() => null);
      if (!data?.server_time) continue;
      await saveAnchorReceipt(scope, e.id, { receiptId: data.receipt_id, serverTime: data.server_time, signature: data.signature });
      done++;
    }
  } catch { /* never break the locker over proof */ } finally {
    flushing = false;
  }
  return done;
}

/** Capture → location → seal → try to confirm now. Never throws. */
export async function proveCapture(scope: string, item: RecordingItem, opts: { mayAskLocation: boolean; token: string | null }): Promise<ManifestEntry | null> {
  const gps = Platform.OS === 'web' && !opts.mayAskLocation ? null : await captureLocation(opts.mayAskLocation);
  const entry = await sealCapturedItem(scope, item, gps);
  if (entry) await confirmPendingProofs(scope, opts.token);
  return entry ? (await getManifestEntry(scope, item.id)) : null;
}

/** Voice notes saved without a seal (recovered after a crash, or saved by an
 * older version) get one when the locker opens, without a location. Videos
 * and photos are skipped here (reading a big file just to fingerprint it
 * late is not worth it). Then pending seals are sent. */
export async function catchUpProofs(scope: string, items: RecordingItem[], token: string | null): Promise<void> {
  try {
    for (const it of items) {
      if (it.type !== 'audio' || it.is_segment) continue;
      const e = await getManifestEntry(scope, it.id);
      if (!e?.sealHash) await sealCapturedItem(scope, it, e?.gps ?? null);
    }
  } catch { /* best effort */ }
  await confirmPendingProofs(scope, token);
}

/** Within 10 min of the phone's own time = the server confirms the capture
 * time; later than that it only confirms the item existed by then. */
export function proofLine(entry: ManifestEntry | null | undefined, fmt: (iso: string) => string = (s) => new Date(s).toLocaleString('en-IN')): string {
  if (!entry) return 'Saved on this phone';
  if (entry.anchor?.serverTime) {
    const gap = Math.abs(Date.parse(entry.anchor.serverTime) - Date.parse(entry.createdAt));
    if (Number.isFinite(gap) && gap <= 10 * 60_000) return `✓ Time confirmed by DHARA: ${fmt(entry.anchor.serverTime)}`;
    return `Taken ${fmt(entry.createdAt)} (phone clock) · fingerprint confirmed by DHARA ${fmt(entry.anchor.serverTime)}`;
  }
  if (entry.sealHash) return `Taken ${fmt(entry.createdAt)} · waiting for signal to confirm the time`;
  return 'Saved on this phone';
}

export function locationLine(entry: ManifestEntry | null | undefined): string {
  const g = entry?.gps;
  if (!g) return 'Location not saved';
  const acc = g.accuracy ? ` (±${Math.round(g.accuracy)} m)` : '';
  return `📍 Near ${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}${acc}`;
}
