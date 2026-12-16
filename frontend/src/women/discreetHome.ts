/**
 * discreetHome.ts — Discreet mode "Hide" (16 Dec 2026).
 *
 * Tapping Hide on the Women's Shield hub leaves the hub at once and opens
 * Home with every Women's Shield entry point taken off it, so someone
 * looking at the phone sees an ordinary legal-help app.
 *
 * The flag lives in memory only: it is cleared when the app is closed and
 * opened again (or the web page is reloaded). Nothing is written to storage,
 * nothing is deleted and nobody is told.
 */

let _hidden = false;
const _listeners = new Set<(hidden: boolean) => void>();

export function isShieldHiddenOnHome(): boolean {
  return _hidden;
}

export function setShieldHiddenOnHome(hidden: boolean): void {
  if (_hidden === hidden) return;
  _hidden = hidden;
  _listeners.forEach((fn) => {
    try { fn(hidden); } catch { /* a listener must never break Hide */ }
  });
}

export function onShieldHiddenChange(fn: (hidden: boolean) => void): () => void {
  _listeners.add(fn);
  return () => { _listeners.delete(fn); };
}
