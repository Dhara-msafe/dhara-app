// The logic behind nativeLiveDictation.ts (kept import-free so tests can load it).

/** Pure helper (tested): full text = earlier rounds + finals + in-progress words. */
export function joinHeard(committed: string, finals: string, interim: string): string {
  return `${committed} ${finals} ${interim}`.replace(/\s+/g, ' ').trim();
}

/** Map the recogniser's volume (-2..10) to the dB-like scale the voice sheet animates. */
export function volumeToDb(value: number): number {
  const v = Math.max(-2, Math.min(10, Number(value) || -2));
  return -60 + (v + 2) * 5;
}

// Errors after which restarting only holds the microphone in a loop.
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'network']);

export type RecogniserSession = {
  /** Stop listening and resolve with everything heard ('' if nothing). */
  stop: () => Promise<string>;
  /** Stop and throw away the result (Cancel). */
  abort: () => void;
  /** Every clip the phone saved (one per listening round), oldest first. */
  clips: () => string[];
};

/**
 * One tap of the mic, on top of the phone's recogniser module `M`.
 *
 * The recogniser often ends by itself (a pause, an error) and is started
 * again, and each round saves its own clip. All clips are kept: before
 * 23 Dec 2026 only the last one was, so when the live words failed the server
 * could be sent a clip from after she had stopped talking. When it cannot be
 * started again, onGaveUp fires so the caller can record the rest.
 */
export function startRecogniserSession(
  M: any,
  options: Record<string, unknown>,
  cb: {
    onText: (text: string) => void;
    onLevelDb?: (db: number) => void;
    onGaveUp?: () => void;
    /** The recogniser will not work again on this phone until the app restarts. */
    onBroken?: () => void;
  },
  stopTimeoutMs = 2000,
): RecogniserSession | null {
  let committed = '';
  let finals = '';
  let interim = '';
  let stopping = false;
  let aborted = false;
  let ended = false;
  let fatal = false;
  let lastStart = Date.now();
  let heardThisRun = false;
  let quickEmptyEnds = 0;
  const uris: string[] = [];
  let waiters: Array<() => void> = [];
  const subs: Array<{ remove: () => void }> = [];
  const joined = () => joinHeard(committed, finals, interim);
  const cleanup = () => { subs.splice(0).forEach((s) => { try { s.remove(); } catch {} }); };
  const finish = () => {
    ended = true;
    cleanup();
    waiters.forEach((fn) => fn());
    waiters = [];
  };

  subs.push(M.addListener('result', (ev: any) => {
    const t = String(ev?.results?.[0]?.transcript || '').trim();
    if (ev?.isFinal) { finals = joinHeard(finals, t, ''); interim = ''; }
    else interim = t;
    if (t) { heardThisRun = true; quickEmptyEnds = 0; }
    if (!aborted) cb.onText(joined());
  }));
  subs.push(M.addListener('error', (ev: any) => {
    const e = String(ev?.error || '');
    if (!FATAL.has(e)) return;
    fatal = true;
    if (e !== 'network') cb.onBroken?.();
  }));
  subs.push(M.addListener('audioend', (ev: any) => { if (ev?.uri && !uris.includes(ev.uri)) uris.push(ev.uri); }));
  if (cb.onLevelDb) subs.push(M.addListener('volumechange', (ev: any) => cb.onLevelDb?.(volumeToDb(ev?.value))));
  subs.push(M.addListener('end', () => {
    if (!heardThisRun && Date.now() - lastStart < 1000) quickEmptyEnds += 1;
    if (!stopping && !aborted && !fatal && quickEmptyEnds < 3) {
      committed = joined(); finals = ''; interim = ''; heardThisRun = false;
      try { lastStart = Date.now(); M.start(options); return; } catch {}
    }
    const gaveUp = !stopping && !aborted;
    finish();
    if (gaveUp) cb.onGaveUp?.();
  }));

  try {
    M.start(options);
  } catch {
    cleanup();
    return null;
  }

  return {
    clips: () => [...uris],
    stop: () => new Promise<string>((resolve) => {
      if (ended) { resolve(joined()); return; }
      stopping = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      waiters.push(() => { if (timer) clearTimeout(timer); resolve(joined()); });
      timer = setTimeout(() => {
        // It never answered. Abort it: that frees the microphone and is what
        // makes the phone save this round's clip.
        try { M.abort(); } catch {}
        timer = setTimeout(finish, 500);
      }, stopTimeoutMs);
      try { M.stop(); } catch { finish(); }
    }),
    abort: () => {
      aborted = true;
      stopping = true;
      try { M.abort(); } catch {}
      finish();
    },
  };
}

/**
 * Send several clips of one question and join the words. A clip with nothing
 * in it (HTTP 400: silent, empty or too short) is skipped; when every clip is
 * like that, its error is thrown so the caller can say "we didn't catch that".
 */
export async function transcribeClips<T extends { text: string }>(
  uris: string[],
  send: (uri: string) => Promise<T>,
): Promise<T> {
  let last: T | null = null;
  let all = '';
  let nothingHeard: unknown = new Error('__no_recording__');
  for (const uri of uris) {
    try {
      const r = await send(uri);
      const text = (r.text || '').trim();
      if (text) { last = r; all = joinHeard(all, text, ''); }
    } catch (e) {
      if (!isNothingHeard(e)) throw e;
      nothingHeard = e;
    }
  }
  if (!last) throw nothingHeard;
  return Object.assign({}, last, { text: all });
}

/** True when the recording had no usable words in it (not a fault of the
 * connection or the server), so sending it again cannot help. */
export function isNothingHeard(err: unknown): boolean {
  const e = err as any;
  return String(e?.message || '') === '__no_recording__' || e?.status === 400;
}
