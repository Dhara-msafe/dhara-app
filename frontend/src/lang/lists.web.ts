/**
 * The web app's word lists (phones: ./lists.ts). All of them together are four
 * times the size of the app itself, so each language is its own file and is
 * downloaded when someone uses it.
 */
export type Words = Record<string, string>;
export const WORDS: Record<string, Words> = {};

const FILES: Record<string, () => Promise<unknown>> = {
  hi: () => import('./words/hi.json'),
  te: () => import('./words/te.json'),
  ta: () => import('./words/ta.json'),
  kn: () => import('./words/kn.json'),
  ml: () => import('./words/ml.json'),
  mr: () => import('./words/mr.json'),
  bn: () => import('./words/bn.json'),
  gu: () => import('./words/gu.json'),
  pa: () => import('./words/pa.json'),
  or: () => import('./words/or.json'),
  as: () => import('./words/as.json'),
  ne: () => import('./words/ne.json'),
  ur: () => import('./words/ur.json'),
  sd: () => import('./words/sd.json'),
  mai: () => import('./words/mai.json'),
  kok: () => import('./words/kok.json'),
  sa: () => import('./words/sa.json'),
  doi: () => import('./words/doi.json'),
  ks: () => import('./words/ks.json'),
  brx: () => import('./words/brx.json'),
  mni: () => import('./words/mni.json'),
  sat: () => import('./words/sat.json'),
};

/** A slow connection should not keep someone out of the app: it opens in English. */
const LONGEST_WAIT_MS = 15000;

const coming: Record<string, Promise<void>> = {};

/** Resolves once `code` can be used in translate(), or when it cannot be downloaded now. */
export function loadWords(code: string): Promise<void> {
  if (WORDS[code] || !Object.prototype.hasOwnProperty.call(FILES, code)) return Promise.resolve();
  coming[code] ??= FILES[code]()
    .then((file) => { WORDS[code] = (file as { default?: Words }).default ?? (file as Words); })
    .catch(() => { /* offline: English until the next try */ })
    .finally(() => { delete coming[code]; });
  return Promise.race([coming[code], new Promise<void>((done) => { setTimeout(done, LONGEST_WAIT_MS); })]);
}
