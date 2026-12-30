/**
 * shieldPin.ts — Women's Shield PIN (16 Dec 2026).
 *
 * One 4-digit PIN per account, kept on the server as a bcrypt hash
 * (backend/api/shield_pin_router.py). It is asked before any Women's
 * Shield screen opens, from every way in (Home block, Women's Shield tile,
 * Rights card, All help, links). Forgot it? A code goes to the account's
 * email and WhatsApp.
 *
 * NEVER behind the PIN (see isShieldPinRoute): SOS 112, the Emergency
 * screen and the screens it opens (Silent alert, Officer card, Nearest
 * help), a Head Out journey already running, the panic lesson, and the
 * Evidence Locker (it has its own PIN, and Emergency "Record now" opens it).
 *
 * WHEN IT IS ASKED (17 Dec 2026, Callistus): the PIN is set once, the first
 * time a Shield screen opens. After that it is asked ONLY to come back out of
 * Discreet mode (Hide), once; the right PIN turns Discreet mode off and the
 * Shield opens normally again with no more PINs. See shieldNeedsPin().
 */
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '../apiBase';

const base = `${API_BASE}/api/shield-pin`;
export const UNLOCK_MS = 5 * 60 * 1000;

// ── Which screens ask ────────────────────────────────────────────────────

/** Paths under /women that stay open without the PIN. */
const OPEN_WOMEN_PATHS = new Set([
  'silent-alert', 'officer-card', 'nearest-help', 'panic-lesson', 'evidence-locker',
  'head-out', // the index is the running journey; with none it moves on to step 1, which asks
]);

export function isShieldPinRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const p = pathname.split('?')[0].replace(/\/+$/, '');
  if (p === '/women-shield') return true;
  if (p === '/family-journey' || p.startsWith('/family-journey/')) return true;
  if (p.startsWith('/women/')) {
    const rest = p.slice('/women/'.length);
    if (OPEN_WOMEN_PATHS.has(rest)) return false;
    return true; // trusted-circle, code-phrase, safety-plan, head-out/destination|radius|circle
  }
  return false;
}

// ── When the gate shows ─────────────────────────────────────────────────

/** Accounts known to have a PIN already (memory; seeded from the phone's copy). */
const _pinKnown = new Set<string>();
export function markPinKnown(userId: string): void {
  if (_pinKnown.has(userId)) return;
  _pinKnown.add(userId);
  _emit(); // a Shield screen waiting for this opens now (ShieldScreenLock)
}
export function isPinKnown(userId: string): boolean { return _pinKnown.has(userId); }

export { shieldNeedsPin } from './shieldPinRule';

// ── Unlock state (memory only) ──────────────────────────────────────────

let _unlockedUntil = 0;
let _unlockedFor: string | null = null;
const _listeners = new Set<() => void>();
function _emit() { _listeners.forEach((fn) => { try { fn(); } catch { /* never break the gate */ } }); }

export function isShieldUnlocked(userId: string | null | undefined): boolean {
  return !!userId && _unlockedFor === userId && Date.now() < _unlockedUntil;
}
export function unlockShield(userId: string): void {
  _unlockedFor = userId; _unlockedUntil = Date.now() + UNLOCK_MS; _emit();
}
/** Called while a Shield screen is showing, so the 5 minutes count from the last one. */
export function touchShieldUnlock(userId: string | null | undefined): void {
  if (isShieldUnlocked(userId)) _unlockedUntil = Date.now() + UNLOCK_MS;
}
export function lockShield(): void {
  if (!_unlockedUntil && !_unlockedFor) return;
  _unlockedUntil = 0; _unlockedFor = null; _emit();
}
export function onShieldLockChange(fn: () => void): () => void {
  _listeners.add(fn); return () => { _listeners.delete(fn); };
}

/** "Your PIN" (Change / Reset) asked from the hub's Change PIN line. */
let _manageRequested = false;
export function requestManagePin(): void { _manageRequested = true; _emit(); }
export function takeManageRequest(): boolean { const v = _manageRequested; _manageRequested = false; return v; }

// ── Offline check ────────────────────────────────────────────────────────
// After the server accepts a PIN, a salted SHA-256 of it is kept on the
// phone, so the Shield still opens with the right PIN when there is no
// network. The server stays the one place a PIN is set or reset.

const LOCAL_KEY = (uid: string) => `dhara_shield_pin_local_v1_${uid}`;

async function digest(uid: string, pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${uid}:${pin}`);
}
export async function rememberPinLocally(uid: string, pin: string): Promise<void> {
  try {
    const salt = Crypto.randomUUID();
    await AsyncStorage.setItem(LOCAL_KEY(uid), JSON.stringify({ salt, h: await digest(uid, pin, salt) }));
  } catch { /* offline check is a convenience only */ }
}
export async function checkPinLocally(uid: string, pin: string): Promise<boolean | null> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_KEY(uid));
    if (!raw) return null;
    const { salt, h } = JSON.parse(raw);
    return (await digest(uid, pin, salt)) === h;
  } catch { return null; }
}
export async function hasLocalPin(uid: string): Promise<boolean> {
  try { return !!(await AsyncStorage.getItem(LOCAL_KEY(uid))); } catch { return false; }
}

// ── Server calls ─────────────────────────────────────────────────────────

export type PinStatus = { has_pin: boolean; wait_seconds: number; email_hint: string; whatsapp_hint: string };
export type PinError = { status: number; code?: string; message: string; wait_seconds?: number; tries_left?: number; offline?: boolean };

async function call<T>(token: string, path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw { status: 0, offline: true, message: "No internet. Check your connection and try again." } as PinError;
  }
  let data: any = null;
  try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) {
    const d = data?.detail;
    const err: PinError = typeof d === 'object' && d
      ? { status: r.status, code: d.code, message: d.message || 'Something went wrong.', wait_seconds: d.wait_seconds, tries_left: d.tries_left }
      : { status: r.status, message: typeof d === 'string' ? d : 'Something went wrong. Please try again.' };
    throw err;
  }
  return data as T;
}

export const pinApi = {
  status: (t: string) => call<PinStatus>(t, '/status', 'GET'),
  set: (t: string, pin: string) => call<{ ok: boolean }>(t, '/set', 'POST', { pin }),
  verify: (t: string, pin: string) => call<{ ok: boolean }>(t, '/verify', 'POST', { pin }),
  change: (t: string, current_pin: string, new_pin: string) => call<{ ok: boolean }>(t, '/change', 'POST', { current_pin, new_pin }),
  resetRequest: (t: string) => call<{ sent: boolean; channels: { email: boolean; whatsapp: boolean }; expires_in_minutes: number }>(t, '/reset/request', 'POST', {}),
  resetVerify: (t: string, code: string) => call<{ ok: boolean; reset_token: string }>(t, '/reset/verify', 'POST', { code }),
  resetComplete: (t: string, reset_token: string, new_pin: string) => call<{ ok: boolean }>(t, '/reset/complete', 'POST', { reset_token, new_pin }),
};
