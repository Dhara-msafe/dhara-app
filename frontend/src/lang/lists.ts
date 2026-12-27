/**
 * The word list of every language. Phones carry them all, so the app speaks the
 * person's language without internet. The web app has ./lists.web.ts instead,
 * which downloads only the languages that are used.
 */
import bn from './words/bn.json';
import gu from './words/gu.json';
import hi from './words/hi.json';
import kn from './words/kn.json';
import ml from './words/ml.json';
import mr from './words/mr.json';
import ta from './words/ta.json';
import te from './words/te.json';
import pa from './words/pa.json';
import orWords from './words/or.json';
import asWords from './words/as.json';
import ne from './words/ne.json';
import ur from './words/ur.json';
import sd from './words/sd.json';
import mai from './words/mai.json';
import kok from './words/kok.json';
import sa from './words/sa.json';
import doi from './words/doi.json';
import ks from './words/ks.json';
import brx from './words/brx.json';
import mni from './words/mni.json';
import sat from './words/sat.json';

export type Words = Record<string, string>;
export const WORDS: Record<string, Words> = { hi, te, ta, kn, ml, mr, bn, gu, pa, or: orWords, as: asWords, ne, ur, sd, mai, kok, sa, doi, ks, brx, mni, sat };

/** Resolves once `code` can be used in translate(). Here it always can. */
export async function loadWords(_code: string): Promise<void> {}
