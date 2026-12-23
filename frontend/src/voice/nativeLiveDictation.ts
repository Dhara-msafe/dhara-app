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
import type { MicStatus } from './voiceProblem';
import { joinHeard, joinWavs, preferredRecogniser, volumeToDb, startRecogniserSession } from './nativeLiveDictationCore';

export { joinHeard, volumeToDb };

export type NativeLiveDictation = LiveDictation & {
  /** Every clip the phone saved (one per listening round), oldest first. */
  clips: () => string[];
  /** The recogniser went dead before Done: the clips say more than the live words. */
  stalled: () => boolean;
  /** What the recogniser did, for the server log (no words). */
  story: () => string;
};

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

/** One question's clips as one file where possible (see joinWavs). */
export async function joinClips(uris: string[], maxBytes: number): Promise<string[]> {
  if (uris.length < 2) return uris;
  try {
    const { File, Paths } = await import('expo-file-system');
    const files = uris.map((u) => new File(u));
    const joined = joinWavs(await Promise.all(files.map((f) => f.bytes())), maxBytes);
    if (!joined) return uris;
    const out = new File(Paths.cache, `ask_${Date.now()}.wav`);
    out.write(joined);
    files.forEach((f) => { try { f.delete(); } catch {} });
    return [out.uri];
  } catch {
    return uris;
  }
}

/** What Android says about the microphone right now; null on iPhone, the web
 * and older builds (patches/expo-speech-recognition). */
export function readMicStatus(): MicStatus | null {
  if (Platform.OS !== 'android') return null;
  try {
    return require('expo-speech-recognition').ExpoSpeechRecognitionModule?.getMicrophoneStatus?.() ?? null;
  } catch {
    return null;
  }
}

export async function startNativeLiveDictation(
  languageCode: string | null | undefined,
  onText: (text: string) => void,
  onLevelDb?: (db: number) => void,
  /** The recogniser quit by itself while she may still be talking: the caller
   * must start recording, or nothing she says from here on is kept. */
  onGaveUp?: () => void,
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

  const options: Record<string, unknown> = {
    lang: dictationLocale(languageCode),
    interimResults: true,
    continuous: true,            // Android 13+; older phones end after a pause and we restart
    maxAlternatives: 1,
    addsPunctuation: true,
    volumeChangeEventOptions: { enabled: !!onLevelDb, intervalMillis: 150 },
  };
  try { if (M.supportsRecording?.()) options.recordingOptions = { persist: true }; } catch {}
  try {
    if (Platform.OS === 'android' && options.recordingOptions) {
      const pick = preferredRecogniser(M.getDefaultRecognitionService()?.packageName || '', M.getSpeechRecognitionServices() || []);
      if (pick) options.androidRecognitionServicePackage = pick;
    }
  } catch {}

  return startRecogniserSession(M, options, {
    onText,
    onLevelDb,
    onGaveUp,
    onBroken: () => { brokenThisRun = true; },
  });
}
