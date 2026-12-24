/** The chosen language, readable outside React (alerts) and by every Text. */
import { useSyncExternalStore } from 'react';

let current = 'en';
const listeners = new Set<() => void>();

export function getAppLang(): string {
  return current;
}

/** Called by AuthProvider whenever the chosen language changes. */
export function setAppLang(code: string): void {
  if (code === current) return;
  current = code;
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useAppLang(): string {
  return useSyncExternalStore(subscribe, getAppLang, getAppLang);
}
