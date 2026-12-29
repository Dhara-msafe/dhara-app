/** Runs a job now and, while it fails, again after 2 s, 5 s, 15 s, 30 s, then every minute. */
const WAITS = [2_000, 5_000, 15_000, 30_000, 60_000];

export function keepTrying(job: () => Promise<unknown>) {
  let stopped = false, busy = false, redo = false, ok = false, tries = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = async () => {
    if (stopped) return;
    if (busy) { redo = true; return; }
    if (timer) { clearTimeout(timer); timer = null; }
    busy = true;
    try { await job(); ok = true; tries = 0; }
    catch { ok = false; }
    busy = false;
    if (stopped) return;
    if (redo) { redo = false; void run(); return; }
    if (!ok) timer = setTimeout(() => { void run(); }, WAITS[Math.min(tries++, WAITS.length - 1)]);
  };
  void run();
  return {
    again: () => { tries = 0; void run(); },
    done: () => ok,
    stop: () => { stopped = true; if (timer) clearTimeout(timer); },
  };
}
