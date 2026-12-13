// Pure helpers for nativeLiveDictation.ts (kept import-free so tests can load them).

/** Pure helper (tested): full text = earlier rounds + finals + in-progress words. */
export function joinHeard(committed: string, finals: string, interim: string): string {
  return `${committed} ${finals} ${interim}`.replace(/\s+/g, ' ').trim();
}

/** Map the recogniser's volume (-2..10) to the dB-like scale the voice sheet animates. */
export function volumeToDb(value: number): number {
  const v = Math.max(-2, Math.min(10, Number(value) || -2));
  return -60 + (v + 2) * 5;
}
