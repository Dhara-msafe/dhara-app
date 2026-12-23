/**
 * fetch that always comes back (23 Dec 2026).
 *
 * On a weak signal a request can hang with no answer and no error. Anything
 * waiting on it (a button, the next location) then waits too. This gives up
 * after `ms` and throws, like being offline, so the caller's normal retry
 * runs. It aborts the request AND races it, because an abort alone is not
 * always answered when the connection is already dead.
 */
export async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 12_000): Promise<Response> {
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error('timeout')); ac?.abort(); }, ms);
  });
  try {
    return await Promise.race([fetch(url, { ...init, ...(ac ? { signal: ac.signal } : {}) }), gaveUp]);
  } finally {
    clearTimeout(timer);
  }
}

/** The promise's value, or `fallback` once `ms` has passed. Rejects if it rejects first. */
export function valueWithin<T, F>(p: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p, new Promise<F>((r) => { timer = setTimeout(() => r(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}
