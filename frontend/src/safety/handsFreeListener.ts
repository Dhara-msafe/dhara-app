/**
 * handsFreeListener.ts — 18 Dec 2026, voice safety.
 *
 * Listens for the safety phrase while DHARA is open, using the phone's own
 * speech recogniser (expo-speech-recognition, already in the app for Ask's
 * live words). It holds the microphone only while handsFreeState says
 * 'listening' and lets go the moment anything else needs it.
 *
 * Privacy: nothing is recorded or stored here. Each recognised chunk of text
 * is handed to onHeard() (which only checks it against the phrase) and then
 * dropped. On-device recognition is requested where the phone supports it.
 * Native (Android / iOS) only; on web this module never starts.
 */
import { Platform } from 'react-native';
import { dictationLocale } from '../voice/liveDictation';
import * as S from './handsFreeState';

type Heard = (text: string) => void;

let onHeard: Heard | null = null;
let languageCode: string | null = null;
let running = false;          // a recogniser session is (or should be) live
let ending: Promise<void> | null = null;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let quickEnds = 0;
let lastStart = 0;
const subs: Array<{ remove: () => void }> = [];

function mod(): any {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-speech-recognition').ExpoSpeechRecognitionModule ?? null;
  } catch {
    return null;
  }
}

function clearSubs() { subs.splice(0).forEach((s) => { try { s.remove(); } catch {} }); }

function options(M: any): Record<string, unknown> {
  const o: Record<string, unknown> = {
    lang: dictationLocale(languageCode),
    interimResults: true,   // catch the phrase as it is said, not after a pause
    continuous: true,       // Android 13+ / iOS; older phones end and we restart
    maxAlternatives: 1,
    addsPunctuation: false,
  };
  try { if (M.supportsOnDeviceRecognition?.()) o.requiresOnDeviceRecognition = true; } catch {}
  return o;
}

function startSession(): void {
  const M = mod();
  if (!M || running) return;
  running = true;
  clearSubs();
  subs.push(M.addListener('result', (ev: any) => {
    const t = String(ev?.results?.[0]?.transcript || '').trim();
    if (t && running && S.getStatus() === 'listening') { quickEnds = 0; try { onHeard?.(t); } catch {} }
  }));
  subs.push(M.addListener('error', (ev: any) => {
    const e = String(ev?.error || '');
    if (e === 'not-allowed' || e === 'service-not-allowed' || e === 'audio-capture' || e === 'language-not-supported') {
      S.setInputs({ available: false });   // stop trying; the switch shows why
    }
  }));
  subs.push(M.addListener('end', () => {
    if (Date.now() - lastStart < 1500) quickEnds += 1;
    if (!running || S.getStatus() !== 'listening') return;
    // Older phones end after each pause: start again, backing off if the
    // recogniser keeps ending at once (so it never spins the CPU or the mic).
    const wait = quickEnds >= 5 ? 5000 : quickEnds >= 2 ? 1000 : 150;
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!running || S.getStatus() !== 'listening') return;
      try { lastStart = Date.now(); M.start(options(M)); } catch { running = false; }
    }, wait);
  }));
  try { lastStart = Date.now(); M.start(options(M)); } catch { running = false; clearSubs(); }
}

/** Abort the session and give the phone a moment to free the microphone. */
function stopSession(): Promise<void> {
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  if (!running) return ending ?? Promise.resolve();
  running = false;
  const M = mod();
  try { M?.abort(); } catch {}
  clearSubs();
  ending = new Promise<void>((r) => setTimeout(() => { ending = null; r(); }, 350));
  return ending;
}

function apply(status: S.ListenStatus): void {
  if (status === 'listening') startSession();
  else void stopSession();
}

let unsubscribe: (() => void) | null = null;

/** Start following the shared state. Called once by <HandsFreeSafety />. */
export function attachListener(heard: Heard, lang: string | null): () => void {
  onHeard = heard;
  languageCode = lang;
  if (!unsubscribe) {
    unsubscribe = S.subscribe(apply);
    apply(S.getStatus());
  }
  return () => {
    unsubscribe?.(); unsubscribe = null;
    onHeard = null;
    void stopSession();
  };
}

export function setListenerLanguage(lang: string | null): void {
  if (lang === languageCode) return;
  languageCode = lang;
  if (running) { void stopSession().then(() => apply(S.getStatus())); }
}

/**
 * Pause for a reason and wait until the recogniser has really let go of the
 * microphone. The Ask screen awaits this before it starts its own recording.
 */
export async function pauseAndWait(reason: S.PauseReason): Promise<void> {
  S.pause(reason);
  await stopSession();
}

/** True when the phone has a speech recogniser this module can use. */
export async function recogniserAvailable(): Promise<boolean> {
  const M = mod();
  if (!M) return false;
  try { return !!M.isRecognitionAvailable(); } catch { return false; }
}

/** Ask for microphone + speech permission (shown when she turns the switch on). */
export async function requestListenPermission(): Promise<boolean> {
  const M = mod();
  if (!M) return false;
  try {
    let p = await M.getPermissionsAsync();
    if (!p?.granted) p = await M.requestPermissionsAsync();
    return !!p?.granted;
  } catch {
    return false;
  }
}
