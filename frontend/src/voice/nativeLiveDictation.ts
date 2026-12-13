/**
 * Live words on the phone app (owner's APK test, 14 Dec 2026).
 *
 * The web app already shows the words while you speak (liveDictation.ts).
 * The phone app used to record the whole clip, then upload it after Done
 * ("Understanding..."). This uses the phone's own speech recogniser (on
 * Android, Google's, the one the keyboard mic uses) through
 * expo-speech-recognition, so the words appear while she talks and are ready
 * the moment she taps Done.
 *
 * On phones that can also save the audio (Android 13+), the clip is kept, so
 * if the recogniser heard nothing the clip is still sent to the server
 * (Google Speech-to-Text) as before. When the recogniser is missing or not
 * allowed, startNativeLiveDictation returns null and the Ask screen records
 * and uploads exactly as before.
 */
import { Platform } from 'react-native';
import { dictationLocale, type LiveDictation } from './liveDictation';
import { joinHeard, volumeToDb } from './nativeLiveDictationCore';

export { joinHeard, volumeToDb };

export type NativeLiveDictation = LiveDictation & {
  /** The saved clip of the last listening round, when the phone supports it. */
  audioUri: () => string | null;
};

// Errors after which restarting only holds the microphone in a loop.
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'network']);
let brokenThisRun = false;

function mod(): any {
  if (Platform.OS === 'web' || brokenThisRun) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-speech-recognition').ExpoSpeechRecognitionModule ?? null;
  } catch {
    return null;
  }
}

export async function startNativeLiveDictation(
  languageCode: string | null | undefined,
  onText: (text: string) => void,
  onLevelDb?: (db: number) => void,
): Promise<NativeLiveDictation | null> {
  const M = mod();
  if (!M) return null;
  try {
    if (!M.isRecognitionAvailable()) return null;
    let perm = await M.getPermissionsAsync();
    if (!perm?.granted) perm = await M.requestPermissionsAsync();
    if (!perm?.granted) return null;
  } catch {
    return null;
  }

  let committed = '';
  let finals = '';
  let interim = '';
  let stopping = false;
  let aborted = false;
  let ended = false;
  let fatal = false;
  let uri: string | null = null;
  let lastStart = Date.now();
  let heardThisRun = false;
  let quickEmptyEnds = 0;
  let waiters: Array<() => void> = [];
  const subs: Array<{ remove: () => void }> = [];
  const joined = () => joinHeard(committed, finals, interim);
  const cleanup = () => { subs.splice(0).forEach((s) => { try { s.remove(); } catch {} }); };

  const options: Record<string, unknown> = {
    lang: dictationLocale(languageCode),
    interimResults: true,
    continuous: true,            // Android 13+; older phones end after a pause and we restart
    maxAlternatives: 1,
    addsPunctuation: true,
    volumeChangeEventOptions: { enabled: !!onLevelDb, intervalMillis: 150 },
  };
  try { if (M.supportsRecording?.()) options.recordingOptions = { persist: true }; } catch {}

  subs.push(M.addListener('result', (ev: any) => {
    const t = String(ev?.results?.[0]?.transcript || '').trim();
    if (ev?.isFinal) { finals = joinHeard(finals, t, ''); interim = ''; }
    else interim = t;
    heardThisRun = true;
    quickEmptyEnds = 0;
    if (!aborted) onText(joined());
  }));
  subs.push(M.addListener('error', (ev: any) => {
    if (FATAL.has(String(ev?.error || ''))) { fatal = true; brokenThisRun = ev?.error !== 'network'; }
  }));
  subs.push(M.addListener('audioend', (ev: any) => { if (ev?.uri) uri = ev.uri; }));
  if (onLevelDb) subs.push(M.addListener('volumechange', (ev: any) => onLevelDb(volumeToDb(ev?.value))));
  subs.push(M.addListener('end', () => {
    if (!heardThisRun && Date.now() - lastStart < 1000) quickEmptyEnds += 1;
    if (!stopping && !aborted && !fatal && quickEmptyEnds < 3) {
      committed = joined(); finals = ''; interim = ''; heardThisRun = false;
      try { lastStart = Date.now(); M.start(options); return; } catch {}
    }
    ended = true;
    cleanup();
    waiters.forEach((fn) => fn());
    waiters = [];
  }));

  try {
    M.start(options);
  } catch {
    cleanup();
    return null;
  }

  return {
    audioUri: () => uri,
    stop: () => new Promise<string>((resolve) => {
      if (ended) { resolve(joined()); return; }
      stopping = true;
      const timer = setTimeout(() => { cleanup(); resolve(joined()); }, 2000);
      waiters.push(() => { clearTimeout(timer); resolve(joined()); });
      try { M.stop(); } catch { clearTimeout(timer); cleanup(); resolve(joined()); }
    }),
    abort: () => {
      aborted = true;
      stopping = true;
      try { M.abort(); } catch {}
      cleanup();
    },
  };
}
