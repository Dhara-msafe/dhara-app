/**
 * Live dictation — words appear on screen while the user speaks.
 *
 * Uses the speech recognizer that is already built into the browser
 * (Chrome / Edge / Android Chrome use Google's recognizer, Safari uses
 * Apple's). It is free and needs no key. The Ask screen still records the
 * clip at the same time, so if live recognition is not available, fails, or
 * hears nothing, the recording is sent to the server (Google Speech-to-Text)
 * exactly as before.
 *
 * Web only for now. On the native app this returns null; live words there
 * need an on-device recognizer module and a new app build.
 */
import { Platform } from 'react-native';

/** Our short language codes → BCP-47 tags the recognizers understand. */
const LOCALES: Record<string, string> = {
  en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN',
  gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', pa: 'pa-IN', or: 'or-IN', as: 'as-IN',
  ur: 'ur-IN', ne: 'ne-NP', sd: 'sd-IN', sa: 'sa-IN', kok: 'kok-IN',
  mai: 'mai-IN', mni: 'mni-IN', ks: 'ks-IN',
};

export function dictationLocale(code?: string | null): string {
  const c = (code || 'en').toLowerCase();
  return LOCALES[c] || `${c}-IN`;
}

export type LiveDictation = {
  /** Stop listening and resolve with everything heard ('' if nothing). */
  stop: () => Promise<string>;
  /** Stop and throw away the result (Cancel). */
  abort: () => void;
};

function recognizerClass(): any {
  if (Platform.OS !== 'web') return null;
  const w = globalThis as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function liveDictationAvailable(): boolean {
  return !!recognizerClass();
}

/**
 * Start live dictation. `onText` gets the full text heard so far (final +
 * in-progress words) every time it changes. Returns null when the browser
 * has no recognizer or it refuses to start.
 */
export function startLiveDictation(
  languageCode: string | null | undefined,
  onText: (text: string) => void,
): LiveDictation | null {
  const Rec = recognizerClass();
  if (!Rec) return null;
  let rec: any;
  try {
    rec = new Rec();
  } catch {
    return null;
  }
  rec.lang = dictationLocale(languageCode);
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  let committed = ''; // text from earlier listening rounds (after auto-restart)
  let finalText = '';
  let interim = '';
  let ended = false;
  let stopping = false;
  let aborted = false;
  let endWaiters: Array<() => void> = [];
  const joined = () => `${committed} ${finalText} ${interim}`.replace(/\s+/g, ' ').trim();

  rec.onresult = (ev: any) => {
    let fin = '';
    let mid = '';
    for (let i = 0; i < ev.results.length; i += 1) {
      const r = ev.results[i];
      const t = r?.[0]?.transcript || '';
      if (r.isFinal) fin += `${t} `;
      else mid += `${t} `;
    }
    finalText = fin.trim();
    interim = mid.trim();
    if (!aborted) onText(joined());
  };
  rec.onerror = () => { /* the recording fallback covers every error */ };
  rec.onend = () => {
    // Some browsers stop on their own after a pause; keep listening until
    // the user presses Done or Cancel.
    if (!stopping && !aborted) {
      committed = `${committed} ${finalText} ${interim}`.trim();
      finalText = ''; interim = '';
      try { rec.start(); return; } catch {}
    }
    ended = true;
    endWaiters.forEach((fn) => fn());
    endWaiters = [];
  };

  try {
    rec.start();
  } catch {
    return null;
  }

  return {
    stop: () => new Promise<string>((resolve) => {
      if (ended) { resolve(joined()); return; }
      stopping = true;
      const timer = setTimeout(() => resolve(joined()), 1500);
      endWaiters.push(() => { clearTimeout(timer); resolve(joined()); });
      try { rec.stop(); } catch { clearTimeout(timer); resolve(joined()); }
    }),
    abort: () => {
      aborted = true;
      stopping = true;
      try { rec.abort(); } catch {}
    },
  };
}
