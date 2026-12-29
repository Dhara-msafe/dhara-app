/** Which copy wins, the phone's or the account's. Pure, so it is easy to test. */
export type How = 'local' | 'server' | 'union';

/** Short fingerprint of a saved text (cyrb53). Only for "did it change". */
export function mark(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Both kept; where the two disagree, the phone's value stands. */
export function union(server: unknown, local: unknown): unknown {
  if (Array.isArray(server) && Array.isArray(local)) {
    const id = (v: any) => (isObj(v) && 'id' in v ? String(v.id) : JSON.stringify(v));
    const mine = new Set(local.map(id));
    return [...local, ...server.filter((v) => !mine.has(id(v)))];
  }
  if (isObj(server) && isObj(local)) {
    const out: Record<string, unknown> = { ...server };
    for (const k of Object.keys(local)) out[k] = k in server ? union(server[k], local[k]) : local[k];
    return out;
  }
  return local;
}

export type Step = { value: string | null; write: boolean; push: boolean };

/**
 * `known`: fingerprint of what phone and account last agreed on; undefined on
 * a new install. `removed`: the account says it was removed on another phone.
 * Without that, nothing on the phone is ever removed because the account has
 * nothing: a missing row could also mean it could not be opened.
 */
export function decide(local: string | null, server: string | null, known: string | undefined, how: How, removed = false): Step {
  if (local === server) return { value: local, write: false, push: false };
  const serverIsOld = server !== null && known !== undefined && mark(server) === known;
  if (local === null) {
    // Removed on this phone since the last time: remove it from the copy too.
    if (known !== undefined && (server === null || serverIsOld)) return { value: null, write: false, push: server !== null };
    return { value: server, write: true, push: false };
  }
  if (server === null) {
    if (removed && known !== undefined && mark(local) === known) return { value: null, write: true, push: false };
    return { value: local, write: false, push: true };
  }
  if (known !== undefined && mark(local) === known) return { value: server, write: true, push: false };
  if (serverIsOld) return { value: local, write: false, push: true };
  // Both changed, or a new install where something was already saved again.
  if (how === 'server') return { value: server, write: true, push: false };
  if (how === 'union') {
    try {
      const both = JSON.stringify(union(JSON.parse(server), JSON.parse(local)));
      return { value: both, write: both !== local, push: both !== server };
    } catch { /* not JSON: the phone's stands */ }
  }
  return { value: local, write: false, push: true };
}
