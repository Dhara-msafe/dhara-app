/**
 * Firebase Authentication, used only to prove who the user is.
 *
 * The app signs in with Firebase (email + password), then hands Firebase's
 * proof (an ID token) to the DHARA backend at /api/auth/firebase, which
 * returns the normal DHARA session. Nothing after sign-in changes.
 *
 * This talks to Firebase's public REST endpoints with fetch, so the same code
 * runs on web, Android and iOS with no native module and no extra package.
 *
 * Off by default: it is active only when EXPO_PUBLIC_FIREBASE_API_KEY is set
 * at build time. With it unset, the app uses the original sign-in unchanged.
 *
 * The Firebase web API key is an identifier, not a secret — it ships in every
 * Firebase web app. Access is controlled by Firebase's own sign-in rules.
 */

import { webRuntimeConfig } from '@/src/webRuntimeConfig';

// Build-time value first; on the web preview the backend can also serve it at
// runtime from its FIREBASE_WEB_API_KEY setting (see src/webRuntimeConfig.ts).
const API_KEY = (process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '').trim() || webRuntimeConfig('firebaseApiKey');
const BASE = 'https://identitytoolkit.googleapis.com/v1/accounts';

export const firebaseEnabled = (): boolean => API_KEY.length > 0;

/** "Continue with Google" goes through Firebase on our server (no Emergent),
 *  so it shows whenever Firebase sign-in is on. */
export const googleSignInHidden = (): boolean => !firebaseEnabled();

export type FbResult =
  | { ok: true; idToken: string }
  | { ok: false; code: string };

const NETWORK = 'NETWORK';

async function call(op: string, body: Record<string, unknown>, timeoutMs = 20000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${BASE}:${op}?key=${encodeURIComponent(API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      // Firebase messages look like "EMAIL_EXISTS" or
      // "TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been ...".
      const raw: string = data?.error?.message || 'UNKNOWN';
      return { __error: raw.split(' ')[0].split(':')[0].trim() || 'UNKNOWN' };
    }
    return data;
  } catch {
    return { __error: NETWORK };
  } finally {
    clearTimeout(timer);
  }
}

function toResult(data: any): FbResult {
  if (data?.__error) return { ok: false, code: data.__error };
  if (typeof data?.idToken === 'string' && data.idToken) return { ok: true, idToken: data.idToken };
  return { ok: false, code: 'UNKNOWN' };
}

export async function fbSignIn(email: string, password: string): Promise<FbResult> {
  return toResult(await call('signInWithPassword', { email, password, returnSecureToken: true }));
}

export async function fbSignUp(email: string, password: string): Promise<FbResult> {
  return toResult(await call('signUp', { email, password, returnSecureToken: true }));
}

/** Ask Firebase to email a "verify your address" link. Best effort. */
export async function fbSendVerifyEmail(idToken: string): Promise<boolean> {
  const d = await call('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken });
  return !d?.__error;
}

/** Ask Firebase to email a password-reset link. */
export async function fbSendPasswordReset(email: string): Promise<{ ok: boolean; code?: string }> {
  const d = await call('sendOobCode', { requestType: 'PASSWORD_RESET', email });
  return d?.__error ? { ok: false, code: d.__error } : { ok: true };
}

/** True when Firebase is saying "no such account / wrong password". */
export const isBadCredentials = (code: string): boolean =>
  code === 'INVALID_LOGIN_CREDENTIALS' || code === 'EMAIL_NOT_FOUND' ||
  code === 'INVALID_PASSWORD' || code === 'INVALID_EMAIL' || code === 'USER_DISABLED';

/** Plain-language message for a Firebase error code. */
export function fbMessage(code: string, fallback: string): string {
  switch (code) {
    case NETWORK:
      return 'Could not reach DHARA. Check your internet connection and try again.';
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'WEAK_PASSWORD':
      return 'Please choose a stronger password.';
    case 'OPERATION_NOT_ALLOWED':
      return 'Sign-in is temporarily unavailable. Please try again later.';
    default:
      return fallback;
  }
}

export const VERIFY_SENT_MSG =
  'We sent a verification link to your email. Open it, then sign in again.';
export const RESET_SENT_MSG =
  'If an account exists for that email, we have sent a link to reset your password. ' +
  'Open it, choose a new password, then sign in.';
