/**
 * Visitor help: every line on these screens, in the 12 visitor languages.
 *
 * The visitor picks the language on the first screen, separately from the
 * app's own language, so these screens read only from words/<code>.json.
 * {0} is the part that changes (a language or a phone number).
 * src/__tests__/visitor_words.test.mjs fails when a language misses a line.
 */
import type { VisitorSession } from './session';
import ar from './words/ar.json';
import de from './words/de.json';
import en from './words/en.json';
import es from './words/es.json';
import fr from './words/fr.json';
import hi from './words/hi.json';
import it from './words/it.json';
import ja from './words/ja.json';
import ko from './words/ko.json';
import pt from './words/pt.json';
import ru from './words/ru.json';
import zh from './words/zh.json';
import officerPhrases from './words/officer-phrases.json';

export type WordKey = keyof typeof en;
export type Words = ((key: WordKey, value?: string) => string) & { code: string; rtl: boolean };
export type PhraseId = keyof typeof officerPhrases.en;

const ALL: Record<string, Record<WordKey, string>> = { ar, de, en, es, fr, hi, it, ja, ko, pt, ru, zh };

/** The lines in one visitor language: t('emg'), t('speak', 'Tamil'). */
export function visitorWords(code?: string): Words {
  const lang = code && ALL[code] ? code : 'en';
  const t = (key: WordKey, value = '') => ALL[lang][key].replace('{0}', value);
  return Object.assign(t, { code: lang, rtl: lang === 'ar' });
}

export const wordsFor = (session: VisitorSession | null) => visitorWords(session?.touristLang.code);

/** Name of a language the officer speaks, written in the visitor's language. */
export const langName = (t: Words, code: string) => t(`lang_${code}` as WordKey);

/** A fixed line for the officer. Written out, so it needs no AI and no account. */
export function officerPhrase(id: PhraseId, langCode: string): string {
  const table = officerPhrases as Record<string, Record<PhraseId, string>>;
  return (table[langCode] || table.hi)[id];
}
