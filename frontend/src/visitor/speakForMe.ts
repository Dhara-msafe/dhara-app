/**
 * Visitor help: reads a line aloud, for the visitor or the officer.
 *
 * Cloud voice first when there is an account, then the browser's own voice.
 * Resolves true once the line has been read, false when no voice could play,
 * so the screen can ask the visitor to show the text instead.
 */
import { Platform } from 'react-native';
import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { API_BASE } from '@/src/auth';
import { primeWebSpeech, speakNative, stopNativeTTS } from '@/src/voice/native-tts';

/** Languages an officer may speak that no voice can read yet. */
const NO_VOICE = new Set(['as', 'or', 'kok']);
export const hasVoice = (code: string) => !NO_VOICE.has(code);

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const MAX_MS = 30000;

let webAudio: any = null;
let stopCurrent: (() => void) | null = null;
/** Goes up on every play and stop, so a voice that arrives late stays silent. */
let latest = 0;

/** Call inside a tap: phone browsers only play sound the person asked for,
 * and the voice arrives a moment after the tap. */
export function primeVoice(): void {
  if (Platform.OS !== 'web') return;
  primeWebSpeech();
  try {
    webAudio = webAudio || new (window as any).Audio();
    webAudio.src = SILENCE;
    webAudio.play().catch(() => {});
  } catch {}
}

/** Stops whatever is being read. */
export function stopVoice(): void {
  latest += 1;
  stopCurrent?.();
}

/** Runs one playback; a new one, stopVoice() or the time limit ends it. */
function playOnce(start: (done: (ok: boolean) => void) => () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let release = () => {};
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stopCurrent === stop) stopCurrent = null;
      release();
      resolve(ok);
    };
    const stop = () => done(true);
    const timer = setTimeout(stop, MAX_MS);
    stopCurrent = stop;
    release = start(done);
    if (settled) release();
  });
}

async function cloudVoice(
  text: string, lang: string, token: string, turn: number, freeReason?: 'fixed_screen' | 'replay',
): Promise<boolean> {
  const res = await fetch(`${API_BASE}/api/voice/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text, language: lang, voice: 'alloy', ...(freeReason ? { free_reason: freeReason } : {}) }),
  });
  if (!res.ok) return false;
  const body = await res.arrayBuffer();
  if (turn !== latest) return true;

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([body], { type: 'audio/mpeg' }));
    return playOnce((done) => {
      const audio = webAudio || new (window as any).Audio();
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      audio.src = url;
      audio.play().catch(() => done(false));
      return () => {
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        URL.revokeObjectURL(url);
      };
    });
  }

  // Native: the player needs a file, not raw bytes.
  const file = new File(Paths.cache, `dhara-visitor-${Date.now()}.mp3`);
  file.writeSync(new Uint8Array(body));
  return playOnce((done) => {
    const player = createAudioPlayer({ uri: file.uri });
    const sub = player.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) done(true);
    });
    player.play();
    return () => {
      sub.remove();
      player.remove();
      try { file.delete(); } catch {}
    };
  });
}

async function deviceVoice(text: string, lang: string): Promise<boolean> {
  return playOnce((done) => {
    let started = false;
    // speakNative also calls onDone when it has no voice; its result says which.
    speakNative(text, lang, 'female', () => { if (started) done(true); })
      .then((ok) => { started = ok; if (!ok) done(false); })
      .catch(() => done(false));
    return stopNativeTTS;
  });
}

export async function playVoice(
  text: string, lang: string, token: string | null, freeReason?: 'fixed_screen' | 'replay',
): Promise<boolean> {
  stopVoice();
  const turn = latest;
  if (token) {
    try {
      if (await cloudVoice(text, lang, token, turn, freeReason)) return true;
    } catch {}
    if (turn !== latest) return true;
  }
  return deviceVoice(text, lang);
}
