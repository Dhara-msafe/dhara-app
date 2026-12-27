/**
 * Voter help in Hindi and Marathi. The key is the English line on the screen;
 * the other languages are in the app's word lists (src/lang/words), and a line
 * without a translation shows in English. {0} is the part that changes.
 * voter_help.test.ts fails when a line is missing.
 */
import { useAuth } from '../auth';
import { translate } from '../lang/translate';
import hi from './words/hi.json';
import mr from './words/mr.json';

const WORDS: Record<string, Record<string, string>> = { hi, mr };

export type Say = (line: string, value?: string) => string;
export const sayIn = (code: string): Say => (line, value = '') => {
  const own = WORDS[code]?.[line];
  return own ? own.replace('{0}', value) : translate(line.replace('{0}', value), code);
};
export const useSay = (): Say => sayIn(useAuth().language.code);

const LOCALE: Record<string, string> = { hi: 'hi-IN', mr: 'mr-IN' };
/** 2026-12-31 as "31 December 2026". */
export const longDate = (iso: string, code: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE[code] ?? 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' });
};
