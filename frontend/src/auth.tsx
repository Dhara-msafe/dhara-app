import { noteSaved, onRestored } from './restore/changed';
import { rereadVoiceChoice } from './voice/speechGate';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { API_BASE as API } from './apiBase';
import {
  firebaseEnabled, fbSignIn, fbSignUp, fbSendVerifyEmail, fbMessage, isBadCredentials,
  VERIFY_SENT_MSG,
} from './firebaseAuth';
import {
  setPendingEmailCode, getPendingEmailCode, clearPendingEmailCode,
  codeRequiredDetail, codeRequiredError,
} from './emailCodePending';
// B-25: the sign-in token is a bearer credential (anyone holding it can act as
// the user) and used to be written with a plain AsyncStorage.setItem(), which
// on Android/iOS is an unencrypted file on disk -- readable by anything with
// filesystem access to the app's sandbox (a rooted/jailbroken device, a backup
// extraction tool, another app via a misconfigured content provider). The
// `storage` helper already exists for exactly this (secureGet/secureSet/
// secureRemove -> Keychain on iOS, EncryptedSharedPreferences on Android; falls
// back to AsyncStorage on web, which has no OS keychain anyway) but auth.tsx
// wasn't using it for the token. See storage/index.ts's own "AUTH TOKENS" note.
import { storage } from '@/src/utils/storage';
// B002 fix: keep cover state clean across sign-in / sign-out transitions
import { deactivateCover } from './women/coverState';
import { useHeadOutWizard } from './women/headOutWizardStore';
import { CONSENT_ANON_KEY, migrateAnonConsentToUser } from './consentStorage';
import { useLocationUploadQueue } from './safety/locationUploadQueue';
import { registerGuestScope, touchGuestScope } from './women/guestScopeRegistry';
import { clearLocationCache } from './safety/locationCache';
import { languageForCode } from './languages';
import { RETRY_MS, keepPick, pickFor, pickSaved, readPick, sendLanguage } from './languagePick';
import { languageFromAddress } from './messageLanguage';
import { applyDirection } from './lang/direction';
import { loadWords } from './lang/lists';
import { setAppLang } from './lang/store';
import { rememberAppLang } from './lang/outside';
import { crossAlert } from './utils/crossAlert';

// Required for iOS to properly complete the auth session
WebBrowser.maybeCompleteAuthSession();

// Routing is shared; all credential and session handling below stays unchanged.
const TOKEN_KEY = 'gk_token';
const USER_KEY = 'gk_user';
const LANG_KEY = 'gk_lang';
const MODEL_KEY = 'gk_model';
const AUTO_SPEAK_KEY = 'dhara_auto_speak';
const TTS_VOLUME_KEY = 'dhara_tts_volume';
const TTS_VOICE_KEY  = 'dhara_tts_voice';

export type User = { id: string; dhara_id?: string | null; email: string; name: string; phone?: string; gender?: string | null; dob?: string | null; language: string; state?: string | null; state_name?: string; is_grandfathered?: boolean; is_pro?: boolean; pro_since?: string | null; pro_samples_used?: number; pro_samples_limit?: number; pro_samples_remaining?: number; drafts_used?: number; drafts_free_limit?: number; drafts_remaining?: number; daily_queries_cap?: number | null; daily_queries_left?: number | null; daily_questions_cap?: number | null; daily_questions_left?: number | null; daily_voice_cap?: number | null; daily_voice_left?: number | null; terms_accepted?: boolean; terms_version?: string; legal_terms_version?: string | null; terms_accepted_at?: string; is_guest?: boolean; guest_question_count?: number; guest_question_limit?: number; guest_expires_at?: string; photo_url?: string | null; has_password?: boolean; has_firebase?: boolean; consent_purposes?: { core?: boolean; analytics?: boolean; updates?: boolean; review?: boolean } };
export type Language = { code: string; name: string; native: string; tts: string };
export type ModelChoice = { label: string; recommended?: boolean };

type AuthCtx = {
  token: string | null;
  user: User | null;
  loading: boolean;
  language: Language;
  setLanguage: (l: Language, picked?: boolean) => Promise<void>;
  autoSpeak: boolean;
  setAutoSpeak: (v: boolean) => Promise<void>;
  /** Playback loudness for spoken answers, 0.0–1.0. Persisted across sessions. */
  ttsVolume: number;
  setTtsVolume: (v: number) => Promise<void>;
  /** Voice engine for spoken answers: cloud TTS or a free native Indian accent. */
  ttsVoiceMode: TtsVoiceMode;
  setTtsVoiceMode: (v: TtsVoiceMode) => Promise<void>;
  setUserState: (code: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string, phone: string, terms_accepted: boolean, terms_version: string, extra?: { dob?: string; gender?: string; referral_code?: string }) => Promise<void>;
  /** 12 Dec: check the 6-digit email code of a new account and sign it in. */
  verifyEmailCode: (code: string) => Promise<void>;
  /** 12 Dec: email a new code. Resolves to a message for the screen. */
  resendEmailCode: () => Promise<string>;
  /** Anonymous trial — no email/phone/password. Server enforces a 5-question quota + 24h expiry. */
  continueAsGuest: (language?: string) => Promise<void>;
  loginWithGoogle: () => Promise<boolean>;
  googleError: { message: string; minor: boolean } | null;
  clearGoogleError: () => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hydrateSession: (token: string, user: User) => Promise<void>;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  forceLogout: () => Promise<void>;
  // B-91: true right after this phone's signed-in account was deleted, so the
  // login screen says "Your account has been deleted" however it is reached.
  // 'guest' = a guest erased their questions (gone at once, no 30 days).
  accountDeletedNotice: boolean | 'guest';
  logoutAfterAccountDeletion: (guest?: boolean) => Promise<void>;
};

export type TtsVoiceMode = 'cloud' | 'device-female' | 'device-male';
const DEFAULT_LANG: Language = { code: 'en', name: 'English', native: 'English', tts: 'en-IN' };

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [sessionLoading, setLoading] = useState(true);
  const [pickedLanguage, setLanguageState] = useState<Language>(DEFAULT_LANG);
  // The screens change language once its words are here (the web downloads
  // them), and the app opens in the saved language, not in English first.
  const [language, setShownLanguage] = useState<Language>(DEFAULT_LANG);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    let latest = true;
    void loadWords(pickedLanguage?.code || 'en').then(() => {
      if (!latest) return;
      setShownLanguage(pickedLanguage);
      if (!sessionLoading) setOpened(true);
    });
    return () => { latest = false; };
  }, [pickedLanguage, sessionLoading]);
  const loading = sessionLoading || !opened;
  // Every Text and button in the app follows this language (src/lang).
  useEffect(() => {
    setAppLang(language?.code || 'en');
    applyDirection(language?.code || 'en');
  }, [language?.code]);
  // So do notifications the phone draws while the app is closed.
  useEffect(() => { if (!loading) void rememberAppLang(language?.code || 'en'); }, [loading, language?.code]);
  // Keep <html lang> in step with the selected language so screen readers pronounce web content correctly.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined' && language?.code) {
      document.documentElement.lang = language.code;
    }
  }, [language?.code]);
  const [autoSpeak, setAutoSpeakState] = useState<boolean>(true);
  const [ttsVolume, setTtsVolumeState] = useState<number>(1.0);
  const [ttsVoiceMode, setTtsVoiceModeState] = useState<TtsVoiceMode>('cloud');
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [accountDeletedNotice, setAccountDeletedNotice] = useState<boolean | 'guest'>(false);
  // W1-J04: a failed Google sign-in on the web (the page returns from Google)
  // used to fail silently; the login screen now shows why.
  const [googleError, setGoogleError] = useState<{ message: string; minor: boolean } | null>(null);
  // A Google one-time code is used once, even if the link arrives twice.
  const usedGoogleCodes = useRef<Set<string>>(new Set());
  // Language per account (22 Nov): callbacks below need the CURRENT session
  // and language without being re-created, so mirror them in refs.
  const tokenRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);
  const languageRef = useRef<Language>(DEFAULT_LANG);
  useEffect(() => { tokenRef.current = token; }, [token]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { languageRef.current = pickedLanguage; }, [pickedLanguage]);

  useEffect(() => {
    (async () => {
      // ── Web: back from Google with a one-time code (or an error) ──
      if (Platform.OS === 'web' && typeof window !== 'undefined'
          && /[?&](google_code|google_error)=/.test(window.location.search)) {
        const href = window.location.href;
        window.history.replaceState(window.history.state, '', window.location.pathname);
        try {
          // The language used before leaving for Google, also when sign-in fails.
          const dev = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
          if (dev) setLanguageState(JSON.parse(dev));
          await _finishGoogle(href);
        } catch (e: any) {
          setGoogleError({ message: e?.message || 'Google sign-in failed. Please try again.', minor: e?.code === 'minor_blocked' });
        }
        setLoading(false);
        _resolveHydration();
        return;
      }

      const [secureT, legacyT, u, l, a, v, vm] = await Promise.all([
        storage.secureGet<string | null>(TOKEN_KEY, null),
        // B-25: before this fix, the token was written as a raw (non-JSON)
        // string straight into AsyncStorage. Check for it once so an app
        // already installed on someone's phone doesn't get silently signed
        // out the moment this ships -- migrate it into the secure store and
        // remove the plaintext copy, rather than forcing a fresh login.
        AsyncStorage.getItem(TOKEN_KEY),
        AsyncStorage.getItem(USER_KEY),
        AsyncStorage.getItem(LANG_KEY),
        AsyncStorage.getItem(AUTO_SPEAK_KEY),
        AsyncStorage.getItem(TTS_VOLUME_KEY),
        AsyncStorage.getItem(TTS_VOICE_KEY),
      ]);
      let t = secureT;
      if (!t && legacyT) {
        t = legacyT;
        try {
          await storage.secureSet(TOKEN_KEY, legacyT);
          // B-25 web fix (17 Nov 2026): on web the "secure" store is this same
          // AsyncStorage slot (browsers have no Keychain; see
          // src/utils/storage/index.web.ts), so secureSet above has already
          // replaced the plaintext value in place. Removing the key here
          // deleted the token it had just migrated and signed every pre-B-25
          // web session out on its next reload. On phones the secure store is
          // separate, so the plaintext copy is still removed there.
          if (Platform.OS !== 'web') await AsyncStorage.removeItem(TOKEN_KEY);
        } catch { /* best-effort migration; keep using the legacy token this session */ }
      }
      if (t) setToken(t);
      let hydratedUser: User | null = null;
      if (u) { hydratedUser = JSON.parse(u); setUser(hydratedUser); }
      _setActiveUserIdCache(hydratedUser);
      // Language per account (22 Nov): gk_lang is one value per device, so a
      // previous account's choice leaked into the next one. A signed-in
      // account uses its own saved profile language; the device value is
      // only for guests and before sign-in.
      // A newer pick not yet saved to the account comes first (src/languagePick.ts).
      const profileLang = hydratedUser && !hydratedUser.is_guest
        ? languageForCode(await pickFor(hydratedUser.id)) ?? languageForCode(hydratedUser.language) : null;
      if (profileLang) setLanguageState(profileLang);
      else if (l) setLanguageState(JSON.parse(l));
      // Opened from a link someone shared in this language (?lang=te).
      else if (Platform.OS === 'web') {
        const linkLang = languageForCode(languageFromAddress(window.location?.search));
        if (linkLang) setLanguageState(linkLang);
      }
      if (a !== null) setAutoSpeakState(a === '1');
      if (v !== null) {
        const n = parseFloat(v);
        if (!Number.isNaN(n)) setTtsVolumeState(Math.min(1, Math.max(0, n)));
      }
      if (vm === 'cloud' || vm === 'device-female' || vm === 'device-male') {
        setTtsVoiceModeState(vm);
      }
      setLoading(false);
      _resolveHydration();
      // W1-J06 (12 Nov 2026): the saved session was trusted without asking the
      // server, so an expired or revoked token still showed the signed-in app.
      // Check it once in the background: 401 -> sign out with "session expired";
      // OK -> refresh the saved profile; no network -> keep the saved session.
      if (t) {
        try {
          const r = await fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${t}` } });
          if (r.status === 401) {
            setSessionExpired(true);
            await logout();
          } else if (r.ok && _activeUserIdCache) {
            const fresh = await r.json();
            await AsyncStorage.setItem(USER_KEY, JSON.stringify(fresh));
            setUser(fresh);
            const waiting = !fresh.is_guest ? await pickFor(fresh.id) : null;
            const freshLang = !fresh.is_guest ? languageForCode(waiting) ?? languageForCode(fresh.language) : null;
            if (freshLang) setLanguageState(freshLang);
            if (waiting) void saveProfileLanguage(t, fresh.id, waiting);
          }
        } catch { /* offline: keep the saved session */ }
      }
    })();
  }, []);

  // Saves a language to the signed-in account's profile and to the cached
  // user. Not saved (no signal, server down): it applies on this phone now,
  // stays in src/languagePick.ts and is sent again until it is saved.
  const langRetry = useRef<{ timer: ReturnType<typeof setTimeout> | null; tries: number }>({ timer: null, tries: 0 });
  const saveProfileLanguage = async (t: string, uid: string, code: string, again = false) => {
    if (langRetry.current.timer) clearTimeout(langRetry.current.timer);
    langRetry.current = { timer: null, tries: again ? langRetry.current.tries : 0 };
    await keepPick(code, uid);
    const sent = await sendLanguage(`${API}/api/auth/language`, t, code);
    if (sent === 'failed') {
      const wait = RETRY_MS[langRetry.current.tries];
      if (wait != null && !langRetry.current.timer) {
        langRetry.current.tries += 1;
        langRetry.current.timer = setTimeout(() => { void retryLanguage(); }, wait);
      }
      return;
    }
    await pickSaved(code, uid);
    if (sent === 'refused') return;
    setUser((prev) => {
      if (prev && prev.id !== uid) return prev;   // another account is signed in by now
      const next = prev ? { ...prev, language: code } : prev;
      if (next) AsyncStorage.setItem(USER_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const retryLanguage = async () => {
    const t = tokenRef.current; const u = userRef.current;
    if (!t || !u || u.is_guest) return;
    const waiting = await readPick();
    if (waiting && waiting.uid === u.id) await saveProfileLanguage(t, u.id, waiting.code, true);
  };
  // Back in the app: send a language that is still waiting.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void retryLanguage(); });
    return () => { sub.remove(); if (langRetry.current.timer) clearTimeout(langRetry.current.timer); };
  }, []);

  const persist = async (t: string, u: User, opts: { isNew?: boolean } = {}) => {
    // B-91: a new sign-in ends the "account deleted" notice.
    setAccountDeletedNotice(false);
    // 30-day cool-off (17 Dec 2026): this sign-in cancelled a pending account
    // deletion. Tell the person once; never keep the flag in the saved user.
    if (u && (u as any).account_restored) {
      const { account_restored: _r, ...rest } = u as any;
      u = rest as User;
      setTimeout(() => crossAlert(
        'Welcome back',
        'You signed in, so we have cancelled the deletion of your account. Your account is active again.',
      ), 600);
    }
    // B002 fix: clear the *previous* session's cover flag before switching
    // identity. Handles guest→auth, auth→guest, and auth-A→auth-B transitions.
    // Uses _activeUserIdCache (synchronous, always current) to avoid any
    // async gap where a concurrent session-switch could read a stale value.
    const prevScope = _activeUserIdCache || 'device';
    const newScope  = u.id  || 'device';
    if (prevScope !== newScope) {
      try { await deactivateCover(prevScope); } catch { /* best-effort */ }
    }
    // Update the synchronous identity cache FIRST, before any async
    // AsyncStorage I/O — see its own doc comment for why this ordering
    // matters (atomic capture for any concurrent on-device-storage read).
    _setActiveUserIdCache(u);
    // B-25: the token is a bearer credential -- store it in the Keychain /
    // EncryptedSharedPreferences, not a plain AsyncStorage file.
    await storage.secureSet(TOKEN_KEY, t);
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(u));
    // B-90: copy the anonymous (pre-login) local consent flag onto this
    // user's own key BEFORE setUser() below triggers ConsentGuard's
    // immediate re-check. Pure on-device AsyncStorage, so this is already
    // done by the time setUser() runs -- it can't lose a race against the
    // network-bound /api/consent/link call further down, which is what
    // caused consent to be re-asked right after guest-start/sign-up.
    if (u.id) await migrateAnonConsentToUser(u.id);
    setToken(t);
    setUser(u);
    // Language per account (22 Nov). Guests keep the device language.
    // 29 Dec 2026 (Callistus): a language picked just before signing in is the
    // newest choice, so it wins over the account's older one and is saved to
    // it. No pick: an existing account opens in its own saved language, and a
    // just-created one (server default "en") gets the one used so far.
    if (!u.is_guest) {
      let code = await pickFor(u.id);
      if (!code && opts.isNew) {
        // Read from the device: the web Google redirect lands here before the
        // stored language is loaded.
        code = languageRef.current.code;
        try { const dev = await AsyncStorage.getItem(LANG_KEY); if (dev) code = JSON.parse(dev).code || code; } catch { /* keep current */ }
      }
      const opensIn = languageForCode(code) ?? languageForCode(u.language);
      if (opensIn) setLanguageState(opensIn);
      if (code && languageForCode(code)) void saveProfileLanguage(t, u.id, code);
    }
    // W1-J01 / B-67: the consent given before sign-in was logged under an
    // anonymous id. Attach it to this account once, then forget the id so a
    // later account on this phone never claims it. Best-effort, never blocks.
    void (async () => {
      try {
        const anonId = await AsyncStorage.getItem(CONSENT_ANON_KEY);
        if (!anonId) return;
        const r = await fetch(`${API}/api/consent/link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
          body: JSON.stringify({ anon_id: anonId }),
        });
        if (r.ok) await AsyncStorage.removeItem(CONSENT_ANON_KEY);
      } catch { /* best-effort */ }
    })();
  };

  /** Safely extract a human-readable error message from any fetch Response.
   *  Handles: JSON string detail, JSON array detail (Pydantic v2), plain text,
   *  and non-parseable bodies (e.g. HTML error pages from proxies).        */
  const _extractError = async (r: Response, fallback: string): Promise<string> => {
    try {
      const ct = r.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const err = await r.json();
        if (typeof err?.detail === 'string' && err.detail) return err.detail;
        // Structured detail object (e.g. B-16 login lockout: { code, message,
        // retry_after_seconds }) — show its message verbatim.
        if (err?.detail && typeof err.detail === 'object' && !Array.isArray(err.detail)
            && typeof err.detail.message === 'string' && err.detail.message) {
          return err.detail.message;
        }
        if (Array.isArray(err?.detail) && err.detail.length > 0) {
          const first = err.detail[0];
          const field = Array.isArray(first?.loc) ? String(first.loc[first.loc.length - 1] ?? '') : '';
          const msg   = typeof first?.msg === 'string' ? first.msg : '';
          return field && msg ? `${field}: ${msg}` : msg || fallback;
        }
        if (typeof err?.message === 'string' && err.message) return err.message;
      } else {
        // Non-JSON body (e.g. plain text or HTML from proxy) — discard it
        await r.text().catch(() => {});
      }
    } catch {
      // r.json() / r.text() itself threw (body already consumed or malformed)
    }
    // B-69: a server or gateway error with no readable reason (e.g. an HTML
    // 502/503 page while the backend restarts) used to show only the bare
    // fallback ("Registration failed"). Say what happened and what to do.
    if (r.status >= 500) {
      return `${fallback}. DHARA's server had a problem (error ${r.status}). Please try again in a moment.`;
    }
    return fallback;
  };

  // B-24: sign-in calls must not spin forever on a bad network.
  const NETWORK_MSG = 'Could not reach DHARA. Check your internet connection and try again.';
  const _fetchAuth = async (url: string, init: RequestInit, timeoutMs = 20000): Promise<Response> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: ctrl.signal });
    } catch {
      throw new Error(NETWORK_MSG);
    } finally {
      clearTimeout(timer);
    }
  };

  // B-35: an under-18 account gets 403 minor_blocked on every call. Detect it
  // before signing in, so the user sees the guardian message instead of an app
  // where nothing works.
  const _minorBlockedMessage = async (tok: string): Promise<string | null> => {
    try {
      const r = await _fetchAuth(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${tok}` } });
      if (r.status !== 403) return null;
      const body = await r.json().catch(() => null);
      const d = body?.detail;
      return d?.code === 'minor_blocked'
        ? (d.message || 'Please ask a parent or guardian to help you set up Dhara.')
        : null;
    } catch {
      return null;
    }
  };

  // Original sign-in against DHARA's own password check. Still used when
  // Firebase is off, and as the fallback for accounts created before Firebase.
  // 30 Dec 2026: it asks for an emailed code too; `onSession` runs after it.
  const _legacyLogin = async (
    email: string, password: string, onSession?: (token: string) => Promise<void>,
  ): Promise<{ token: string; user: any }> => {
    const r = await _fetchAuth(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, code_step: true }),
    });
    if (r.status === 403) await _throwIfCodeRequired(r.clone(), '', onSession);
    if (!r.ok) throw new Error(await _extractError(r, 'Login failed'));
    return r.json();
  };

  // Hand Firebase's proof to the backend and get the normal DHARA session.
  // `sessionToken` (optional) proves the caller already signed in the original
  // way, which lets the backend link the two without an email-verification step.
  const _exchangeFirebase = async (
    idToken: string, extra: Record<string, unknown> = {}, sessionToken?: string,
  ): Promise<Response> => _fetchAuth(`${API}/api/auth/firebase`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    },
    body: JSON.stringify({ id_token: idToken, ...extra }),
  });

  const _finishSignIn = async (data: { token: string; user: any }, opts?: { isNew?: boolean }) => {
    const minorMsg = await _minorBlockedMessage(data.token);
    if (minorMsg) {
      const err: any = new Error(minorMsg);
      err.code = 'minor_blocked';
      throw err;
    }
    await persist(data.token, data.user, opts);
  };

  // 12 Dec: a new email + password account must enter the 6-digit code the
  // server emailed. Keeps Firebase's proof in memory for the code screen.
  // Reads the body, so call it only on a 403 that is not used afterwards.
  const _throwIfCodeRequired = async (
    r: Response, idToken: string, onSession?: (token: string) => Promise<void>,
  ): Promise<void> => {
    const body = await r.json().catch(() => null);
    const d = codeRequiredDetail(body);
    if (!d) return;
    setPendingEmailCode({
      idToken: d.ticket || idToken, emailHint: d.email_hint, sent: d.sent,
      resendAfterSeconds: d.resend_after_seconds, login: d.login, onSession,
    });
    throw codeRequiredError(d.message);
  };

  const verifyEmailCode = async (code: string) => {
    const p = getPendingEmailCode();
    if (!p) throw new Error('Please sign in again with your email and password.');
    const r = await _fetchAuth(`${API}/api/auth/email-code/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: p.idToken, code }),
    });
    if (!r.ok) throw new Error(await _extractError(r, 'That code did not work. Please try again.'));
    const data = await r.json();
    await _finishSignIn(data, { isNew: data.is_new !== false });
    clearPendingEmailCode();
    if (p.onSession) void p.onSession(data.token);
  };

  const resendEmailCode = async (): Promise<string> => {
    const p = getPendingEmailCode();
    if (!p) throw new Error('Please sign in again with your email and password.');
    const r = await _fetchAuth(`${API}/api/auth/email-code/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: p.idToken }),
    });
    if (!r.ok) throw new Error(await _extractError(r, 'Could not send a new code. Please try again.'));
    const d = await r.json().catch(() => ({}));
    if (d?.already_verified) return 'Your email is already confirmed. Please sign in.';
    return `We sent a new code to ${d?.email_hint || p.emailHint}.`;
  };

  const login = async (email: string, password: string) => {
    if (!firebaseEnabled()) {
      await _finishSignIn(await _legacyLogin(email, password));
      return;
    }

    const fb = await fbSignIn(email, password);
    if (fb.ok) {
      const r = await _exchangeFirebase(fb.idToken);
      if (r.status === 403) {
        await _throwIfCodeRequired(r, fb.idToken);
        // Existing account, email not yet confirmed with Firebase.
        await fbSendVerifyEmail(fb.idToken);
        throw new Error(VERIFY_SENT_MSG);
      }
      if (!r.ok) throw new Error(await _extractError(r, 'Login failed'));
      await _finishSignIn(await r.json());
      return;
    }
    if (!isBadCredentials(fb.code)) throw new Error(fbMessage(fb.code, 'Login failed'));

    // Firebase does not know this email + password. It may be an account made
    // before Firebase, so try the original sign-in (same lockout rules apply).
    // The password is proven then, so move the account to Firebase quietly.
    // Best effort: a failure here never blocks the sign-in that just worked.
    const moveToFirebase = async (sessionToken: string) => {
      try {
        const made = await fbSignUp(email, password);
        if (made.ok) await _exchangeFirebase(made.idToken, {}, sessionToken);
      } catch { /* ignore */ }
    };
    const data = await _legacyLogin(email, password, moveToFirebase);
    await _finishSignIn(data);
    await moveToFirebase(data.token);
  };

  const register = async (email: string, password: string, name: string, phone: string, terms_accepted: boolean, terms_version: string, extra: { dob?: string; gender?: string; referral_code?: string } = {}) => {
    if (!firebaseEnabled()) {
      const r = await _fetchAuth(`${API}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name, phone, terms_accepted, terms_version, ...extra }),
      });
      if (!r.ok) throw new Error(await _extractError(r, 'Registration failed'));
      const data = await r.json();
      await persist(data.token, data.user, { isNew: true });
      return;
    }

    // Owner decision, 21 Dec 2026: say plainly that the account exists
    // (same words as the server's ACCOUNT_EXISTS_MSG in auth_router.py).
    const NEUTRAL = 'An account with this email already exists. Please sign in instead, or use Forgot password if you do not remember it.';
    const fb = await fbSignUp(email, password);
    if (!fb.ok) {
      if (fb.code === 'EMAIL_EXISTS') throw new Error(NEUTRAL);
      throw new Error(fbMessage(fb.code, 'Registration failed'));
    }
    const r = await _exchangeFirebase(fb.idToken, {
      name, phone, terms_accepted, terms_version, language: languageRef.current.code, ...extra,
    });
    if (r.status === 403) {
      await _throwIfCodeRequired(r, fb.idToken);
      await fbSendVerifyEmail(fb.idToken);
      throw new Error(VERIFY_SENT_MSG);
    }
    if (!r.ok) throw new Error(await _extractError(r, 'Registration failed'));
    const data = await r.json();
    await persist(data.token, data.user, { isNew: data.is_new !== false });
    fbSendVerifyEmail(fb.idToken).catch(() => {});
  };

  const continueAsGuest = async (langCode?: string) => {
    const r = await _fetchAuth(`${API}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Only reached after "I am 18 or older" on the privacy notice.
      body: JSON.stringify({ language: langCode || language.code || 'en', age_confirmed_18: true }),
    });
    if (!r.ok) throw new Error(await _extractError(r, 'Could not start guest session'));
    const data = await r.json();
    await persist(data.token, data.user);
    // Guest scope lifecycle: register this scope in the deferred-GC registry.
    // Best-effort — a failure here must not block the guest session from starting.
    if (data.user?.id) {
      registerGuestScope(data.user.id).catch(() => {});
    }
  };

  // Stable identity (17 Dec 2026): refreshUser used to be a new function on
  // every render. Screens that list it in an effect's deps (Me/Settings) then
  // re-ran the effect after every setUser, calling /auth/me, /legal/terms and
  // /reference/languages about twice a second, forever. The latest body lives
  // in a ref; the function handed to screens never changes.
  const refreshUserImpl = useRef<() => Promise<void>>(async () => {});
  const refreshUser = useCallback(() => refreshUserImpl.current(), []);
  refreshUserImpl.current = async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401) {
        await forceLogout();
        return;
      }
      if (r.ok) {
        const u = await r.json();
        // W1-J07: if the user signed out while this request was in flight, do
        // not write their profile back onto the device.
        if (!_activeUserIdCache) return;
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(u));
        setUser(u);
      }
    } catch {}
  };

  const logout = async () => {
    // B002 fix: capture the departing user's scope BEFORE clearing the cache,
    // then deactivate their cover flag so it does not persist to the next session.
    const prevScope = _activeUserIdCache || 'device';
    // Update the synchronous identity cache FIRST (see its doc comment) —
    // any on-device storage read/write that starts AFTER this line sees
    // "nobody signed in" immediately, even before the AsyncStorage
    // multiRemove below actually finishes.
    _setActiveUserIdCache(null);
    // Best-effort: clear the departing user's cover flag (B002 fix)
    try { await deactivateCover(prevScope); } catch { /* non-blocking */ }
    // P0-Fix1e: clear FIR session data on logout
    // B-60: Head Out data must not carry over to the next account on this phone.
    try { useHeadOutWizard.getState().reset(); } catch { /* non-blocking */ }
    // W1-J08 (12 Nov 2026): data that belongs to the departing account and
    // would otherwise reach the next account on this phone:
    //  - unsent Head Out location points (they hold this person's positions and
    //    retry forever with the next account's sign-in, getting 403);
    //  - unsent issue reports (they would be filed under the next account);
    //  - the pointer to an in-progress FIR draft and its module/language.
    try { useLocationUploadQueue.getState().clearAll(); } catch { /* non-blocking */ }
    // A40: the last real location remembered on this phone belongs to the
    // departing account. Remove it (and the signed-out fallback slot) so the
    // next account on this phone can never read it.
    try {
      if (user?.id) await clearLocationCache(user.id);
      await clearLocationCache('anon');
    } catch { /* non-blocking */ }
    // B-25: the token lives in the secure store now, not AsyncStorage.
    await storage.secureRemove(TOKEN_KEY);
    // Also clear any pre-migration plaintext copy, in case this device never
    // ran the hydration migration above (e.g. signed out before its next launch).
    await AsyncStorage.removeItem(TOKEN_KEY);
    await AsyncStorage.multiRemove([
      USER_KEY, 'fir_draft_state', 'gk_fir_session',
      'ws_head_out_session', 'dhara_head_out_recents_v1', 'dhara_head_out_wizard_draft',
      'dhara_loc_queue', 'issue_reports_pending_v1',
      'fir_active_session_v3', 'fir_selected_module_v1', 'fir_draft_lang_v3',
      // B-76 (24 Nov): device-wide keys (not per account) that hold something
      // about the person who just used the app, so they must not outlive the
      // session on a shared phone. Also runs on account deletion
      // (logoutAfterAccountDeletion calls logout):
      //  - Women's Shield privacy log: timestamps of silent alerts, code-phrase
      //    triggers and evidence recordings (src/women/privacyAuditLog.ts;
      //    local-only, nothing in the app reads it);
      //  - visitor mode: the visitor's own language and Indian state, and the
      //    embassy they picked (reveals their nationality).
      'ws_privacy_audit_v1', 'dhara_visitor_session', 'dhara_visitor_embassy_key',
    ]);
    // Guest scope lifecycle: touch lastSeenAt so the 30-day GC grace window
    // runs from the actual logout moment, not from an earlier cold start.
    // This must run BEFORE setUser(null) while `user` still holds the guest data.
    if (user?.is_guest && user?.id) {
      touchGuestScope(user.id).catch(() => {}); // best-effort, non-blocking
    }
    setToken(null);
    setUser(null);
    // Language per account (22 Nov): signed out, the device language applies
    // again (the account's own language stays on its profile).
    try {
      const dev = await AsyncStorage.getItem(LANG_KEY);
      setLanguageState(dev ? JSON.parse(dev) : DEFAULT_LANG);
    } catch { setLanguageState(DEFAULT_LANG); }
  };

  // Any authenticated fetch call site should call this the moment it sees a
  // 401 — logs the user out AND flags sessionExpired (distinct from a plain
  // logout) so the login screen can show "Your session has expired" instead
  // of a bare form, per the "never dead-end the user" rule for auth failures.
  const forceLogout = useCallback(async () => {
    setSessionExpired(true);
    await logout();
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  // B-91 (17 Nov): signing out after a deletion wakes the tabs layout's own
  // "no token -> /login" redirect, which can win over the caller's
  // /login?accountDeleted=1, and a late 401 on the deleted token then flags
  // sessionExpired. Keep the reason in auth state instead of only in the URL.
  const logoutAfterAccountDeletion = useCallback(async (guest?: boolean) => {
    setAccountDeletedNotice(guest ? 'guest' : true);
    setSessionExpired(false);
    await logout();
    setSessionExpired(false);
  }, []);

  // Language per account (22 Nov): signed in to an account -> save to that
  // account's profile (PATCH /api/auth/language); guest or signed out ->
  // the device value (gk_lang), as before. Does not navigate (97ac37d).
  // `picked` false: the preselected language was only passed over ("Continue"
  // without choosing), so it must not replace an account's saved language.
  const setLanguage = useCallback(async (l: Language, picked = true) => {
    setLanguageState(l);
    const t = tokenRef.current;
    const u = userRef.current;
    if (t && u && !u.is_guest) {
      await saveProfileLanguage(t, u.id, l.code);
    } else {
      if (picked) await keepPick(l.code, null);
      await AsyncStorage.setItem(LANG_KEY, JSON.stringify(l));
    }
    // The next screen should open in the new language.
    await loadWords(l.code);
  }, []);

  // The account copy (src/restore/) put the read-aloud choices back.
  useEffect(() => onRestored(() => {
    void rereadVoiceChoice();
    AsyncStorage.multiGet([AUTO_SPEAK_KEY, TTS_VOLUME_KEY, TTS_VOICE_KEY]).then((rows) => {
      const [a, v, vm] = rows.map((r) => r[1]);
      if (a != null) setAutoSpeakState(a === '1');
      const n = v != null ? parseFloat(v) : NaN;
      if (!Number.isNaN(n)) setTtsVolumeState(Math.min(1, Math.max(0, n)));
      if (vm === 'cloud' || vm === 'device-female' || vm === 'device-male') setTtsVoiceModeState(vm);
    }).catch(() => {});
  }), []);

  const setAutoSpeak = useCallback(async (v: boolean) => {
    setAutoSpeakState(v);
    await AsyncStorage.setItem(AUTO_SPEAK_KEY, v ? '1' : '0'); noteSaved();
  }, []);

  const setTtsVolume = useCallback(async (v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    setTtsVolumeState(clamped);
    await AsyncStorage.setItem(TTS_VOLUME_KEY, String(clamped)); noteSaved();
  }, []);

  const setTtsVoiceMode = useCallback(async (v: TtsVoiceMode) => {
    setTtsVoiceModeState(v);
    await AsyncStorage.setItem(TTS_VOICE_KEY, v); noteSaved();
  }, []);

  // "Continue with Google" through Firebase, done on our server (see
  // backend/api/google_signin_router.py). The server sends the browser back to
  // this app with a one-time code, which we swap for the normal session.
  const _finishGoogle = async (callbackUrl: string): Promise<boolean> => {
    const err = callbackUrl.match(/[?#&]google_error=([^&#]+)/);
    if (err) {
      const msg = decodeURIComponent(err[1].replace(/\+/g, ' '));
      if (msg === 'cancelled') return false;
      throw new Error(msg);
    }
    const m = callbackUrl.match(/[?#&]google_code=([^&#]+)/);
    if (!m) return false;
    const code = decodeURIComponent(m[1]);
    if (usedGoogleCodes.current.has(code)) return false;
    usedGoogleCodes.current.add(code);
    const r = await _fetchAuth(`${API}/api/auth/google/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!r.ok) throw new Error(await _extractError(r, 'Google sign-in failed. Please try again.'));
    const data = await r.json();
    const minorMsg = await _minorBlockedMessage(data.token);
    if (minorMsg) {
      const e: any = new Error(minorMsg);
      e.code = 'minor_blocked';
      throw e;
    }
    await persist(data.token, data.user, { isNew: !!data.is_new });
    return true;
  };

  const loginWithGoogle = useCallback(async (): Promise<boolean> => {
    const returnUrl = Platform.OS === 'web'
      ? (typeof window !== 'undefined' ? window.location.origin + '/' : '')
      : Linking.createURL('login');
    const startUrl = `${API}/api/auth/google/start?return=${encodeURIComponent(returnUrl)}`;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.location.href = startUrl;
      return false; // the page leaves for Google; sign-in finishes on return
    }

    // Listen for the app link too: on Android the browser result is sometimes
    // 'dismiss' even when Google sent the person back successfully.
    let linked: string | null = null;
    const sub = Linking.addEventListener('url', (e) => { linked = e.url; });
    let result: any;
    try {
      result = await WebBrowser.openAuthSessionAsync(startUrl, returnUrl);
    } finally {
      sub.remove();
    }
    const callbackUrl: string | null = result?.url || linked;
    if (!callbackUrl) return false; // closed without finishing
    return _finishGoogle(callbackUrl);
  }, []);

  // Jurisdiction — state / UT decides rent, liquor, stamp duty and traffic fine
  // amounts, so the server needs it to serve the local rule with the answer.
  const setUserState = useCallback(async (code: string) => {
    if (!token) return;
    const r = await fetch(`${API}/api/auth/state`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ state: code }),
    });
    if (r.status === 401) {
      await forceLogout();
      throw new Error('Your session has expired — please sign in again');
    }
    if (!r.ok) throw new Error('Could not save your state');
    const data = await r.json();
    setUser((prev) => {
      const next = prev ? { ...prev, state: data.state, state_name: data.state_name } : prev;
      if (next) AsyncStorage.setItem(USER_KEY, JSON.stringify(next));
      return next;
    });
  }, [token, forceLogout]);

  return (
    <Ctx.Provider value={{ token, user, loading, language, setLanguage, autoSpeak, setAutoSpeak, ttsVolume, setTtsVolume, ttsVoiceMode, setTtsVoiceMode, setUserState, login, register, verifyEmailCode, resendEmailCode, continueAsGuest, loginWithGoogle, logout, refreshUser, hydrateSession: persist, sessionExpired, clearSessionExpired, forceLogout, accountDeletedNotice, logoutAfterAccountDeletion, googleError, clearGoogleError: () => setGoogleError(null) }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AuthProvider missing');
  return c;
}

/**
 * Fire-and-forget structured error report — captures the REAL error so a
 * failure gives a real diagnosis next time instead of another guessing
 * round, without ever surfacing the raw error to the user (callers keep
 * showing their own friendly message regardless of what this does).
 * Deliberately swallows its own failures — logging must never itself
 * become a second point of failure.
 */
export function logClientError(
  token: string | null,
  context: string,
  err: unknown,
  extra?: { retried?: boolean },
): void {
  if (!token) return;
  const e = err as any;
  const body = {
    context,
    error_name: e?.name ? String(e.name) : undefined,
    error_message: e?.message ? String(e.message).slice(0, 1000) : String(err ?? '').slice(0, 1000),
    platform: Platform.OS,
    retried: extra?.retried,
  };
  fetch(`${API}/api/client-error-log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }).catch(() => {});
}

export const API_BASE = API;

/**
 * Synchronous, in-memory mirror of "who is signed in right now" — updated
 * the INSTANT persist()/logout() run (before their own AsyncStorage I/O),
 * so any code that reads it captures the exact identity active at the
 * moment it was called, with no async gap during which a concurrent
 * login/logout could change the answer mid-read. This is what
 * src/women/api.ts uses to namespace on-device data per account: reading
 * a plain in-memory variable is atomic in JS's single-threaded model
 * (no other code runs between "the function starts" and "it reads this
 * variable" unless THAT function itself awaits first) — the previous
 * design (re-reading AsyncStorage's USER_KEY async, on every call) had a
 * real race where a save initiated as Account A could finish writing
 * under Account B's key if an account switch landed in the gap.
 */
let _activeUserIdCache: string | null = null;
let _hydrationResolve: (() => void) | null = null;
let _hydrationDone = false;
const _hydrationPromise: Promise<void> = new Promise((resolve) => { _hydrationResolve = resolve; });

function _setActiveUserIdCache(u: User | null) {
  _activeUserIdCache = u?.id ?? null;
}
function _resolveHydration() {
  if (_hydrationDone) return;
  _hydrationDone = true;
  _hydrationResolve?.();
  _hydrationResolve = null;
}

/** Synchronous read of the active account id — null if nobody is signed in
 * (not even a guest session). Safe to call before hydration resolves (will
 * correctly return null, matching "missing identity" semantics); callers
 * that need to wait for the real persisted session first should await
 * whenAuthHydrated() before calling this. */
export function getActiveUserIdSync(): string | null {
  return _activeUserIdCache;
}
/** Resolves once the initial session-restore effect has run (or immediately
 * if it already has). Lets non-component modules avoid a brief false
 * "nobody is signed in" read on cold app start, before AsyncStorage's
 * persisted token/user has had a chance to load into memory. */
export function whenAuthHydrated(): Promise<void> {
  return _hydrationPromise;
}

/** @deprecated kept for any other remaining caller; prefer
 * getActiveUserIdSync() + whenAuthHydrated() for new code — this async
 * version re-reads AsyncStorage on every call and does not capture
 * identity atomically relative to a concurrent login/logout. */
export async function getActiveUserId(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw);
    return u?.id ?? null;
  } catch {
    return null;
  }
}
