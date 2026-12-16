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

/**
 * iPhone/iPad (every browser there is Safari underneath, including in-app
 * browsers) and Safari on the Mac: the built-in recognizer fights the
 * recording for the microphone. The first question works, then the
 * recording comes back silent or empty (seen on the preview, 8 Dec). There
 * we only record, and the server (Google Speech-to-Text) writes the words.
 */
export function recognizerConflictsWithRecording(ua?: string, touchPoints?: number): boolean {
  const nav = (globalThis as any).navigator || {};
  const agent = ua ?? String(nav.userAgent || '');
  const touch = touchPoints ?? Number(nav.maxTouchPoints || 0);
  if (/iPhone|iPad|iPod/i.test(agent)) return true;
  if (/Macintosh/i.test(agent) && touch > 1) return true; // iPad asking for the desktop site
  const isSafari = /Safari\//.test(agent) && !/Chrome\/|Chromium\/|CriOS\/|Edg\/|OPR\/|Android/i.test(agent);
  if (isSafari) return true;
  // Desktop apps built on Chromium (Electron, e.g. an app's built-in browser)
  // have the recognizer object but no Google speech service behind it: it
  // fails with "network" and restarts over and over on the microphone.
  return /Electron\//i.test(agent);
}

// Set once the recognizer fails for good on this device (no service, no
// permission); after that we only record, until the page is reloaded.
let recognizerBroken = false;
const FATAL_ERRORS = new Set(['network', 'not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);

function recognizerClass(): any {
  if (Platform.OS !== 'web') return null;
  if (recognizerBroken || recognizerConflictsWithRecording()) return null;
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
  let fatal = false;
  let gaveUp = false;      // recognizer quit on its own: use the recording
  let lastStart = Date.now();
  let heardThisRun = false;
  let quickEmptyEnds = 0;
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
    heardThisRun = true;
    quickEmptyEnds = 0;
    if (!aborted) onText(joined());
  };
  rec.onerror = (ev: any) => {
    // The recording keeps running as the backup, so no error loses words.
    // A fatal error must not be retried, or the restart loop keeps the
    // microphone busy and the backup recording comes back silent.
    if (FATAL_ERRORS.has(String(ev?.error || ''))) { fatal = true; recognizerBroken = true; }
  };
  rec.onend = () => {
    // Some browsers stop on their own after a pause; keep listening until
    // the user presses Done or Cancel.
    // Never restart after a fatal error, or after it keeps ending at once
    // without hearing anything (a broken recognizer would otherwise hold the
    // mic in a loop and the backup recording would come back silent).
    if (!heardThisRun && Date.now() - lastStart < 1000) quickEmptyEnds += 1;
    if (!stopping && !aborted && !fatal && quickEmptyEnds < 3) {
      committed = `${committed} ${finalText} ${interim}`.trim();
      finalText = ''; interim = ''; heardThisRun = false;
      try { lastStart = Date.now(); rec.start(); return; } catch {}
    }
    // It stopped by itself before the user pressed Done: the words may be
    // incomplete, so let the full recording be transcribed instead.
    if (!stopping && !aborted) gaveUp = true;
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
      if (gaveUp || fatal) { try { rec.abort(); } catch {} resolve(''); return; }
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
