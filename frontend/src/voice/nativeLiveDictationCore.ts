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
