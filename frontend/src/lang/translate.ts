/**
 * App-wide UI translation.
 *
 * Screens keep their English text in the code. The Text, TextInput and button
 * components in ./components look that English up here and show the version in
 * the language the person chose. Anything without a translation stays English.
 *
 * Only whole lines that are in the word list are changed, so chat answers,
 * names, legal drafts and other people's text pass through untouched.
 *
 * Word lists: ./words/<code>.json, { "English line": "translated line" }.
 * Changing parts are written {0}, {1}: "Welcome, {0}".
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

import { isRtlLanguage } from './rtl';

type Words = Record<string, string>;
const WORDS: Record<string, Words> = { hi, te, ta, kn, ml, mr, bn, gu, pa, or: orWords, as: asWords, ne, ur, sd, mai, kok, sa, doi, ks, brx, mni, sat };

type Pattern = { re: RegExp; order: number[]; out: string; loose: boolean };
type Table = {
  exact: Map<string, string>; patterns: Pattern[]; cache: Map<string, string | null>;
  /** "{0} and {1}", for two names inside a line. */
  pair: string | null;
};

const CACHE_MAX = 2000;
/** Longer text is an answer or a document, never a label with a changing part. */
const PATTERN_MAX_LENGTH = 300;

/** Same key for straight and curly quotes, "..." and "…", and any spacing. */
function keyOf(s: string): string {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "Call {0}" or "From {0}": so little fixed text that it also fits the start
 * of an ordinary sentence ("From the date of the notice, ...").
 */
function isLoose(key: string): boolean {
  const fixed = key.replace(/\{\d\}/g, '').replace(/[\s.,:;]+/g, '');
  return /^[A-Za-z]{1,7}$/.test(fixed);
}

/** A name, number, time or address, rather than part of a sentence. */
function isNameLike(value: string): boolean {
  return value.length <= 60 && value.split(' ').every((w) => !/^[a-z]{2}/.test(w) || w === 'and' || w.includes('@'));
}

function buildTable(words: Words): Table {
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  let pair: string | null = null;
  for (const [en, out] of Object.entries(words)) {
    const key = keyOf(en);
    if (!/\{\d\}/.test(key)) {
      exact.set(key, out);
      continue;
    }
    // On its own this would fit almost any line, so it only joins names.
    if (key === '{0} and {1}') {
      pair = out;
      continue;
    }
    const order: number[] = [];
    const source = key
      .split(/(\{\d\})/)
      .map((part) => {
        const slot = /^\{(\d)\}$/.exec(part);
        if (!slot) return escapeRe(part);
        order.push(Number(slot[1]));
        return '(.+?)';
      })
      .join('');
    patterns.push({ re: new RegExp(`^${source}$`), order, out, loose: isLoose(key) });
  }
  // Most fixed text first, so a specific line wins over a loose one.
  const fixed = (p: Pattern) => p.re.source.split('(.+?)').join('').length;
  patterns.sort((a, b) => fixed(b) - fixed(a));
  return { exact, patterns, cache: new Map(), pair };
}

const tables: Record<string, Table> = {};
function tableFor(code: string): Table | null {
  if (!Object.prototype.hasOwnProperty.call(WORDS, code)) return null;
  return (tables[code] ??= buildTable(WORDS[code]));
}

/** The comma of the language: Urdu lists use its own. */
const jointIn = (joint: string, code: string) => (joint === ', ' && isRtlLanguage(code) ? '، ' : joint);

/** "theft, robbery": a list of our own words is changed word by word. "Asha and Ravi": only the "and". */
function slotWords(table: Table, value: string, code: string): string {
  const whole = table.exact.get(value);
  if (whole !== undefined) return whole;
  for (const joint of [', ', ' · ']) {
    const items = value.split(joint).map((item) => table.exact.get(item));
    if (items.length > 1 && items.every((item) => item !== undefined)) return items.join(jointIn(joint, code));
  }
  const names = table.pair && isNameLike(value) ? /^(.+) and (.+)$/.exec(value) : null;
  return names ? table.pair!.replace('{0}', () => names[1]).replace('{1}', () => names[2]) : value;
}

function lookup(table: Table, text: string, code: string): string | null {
  const key = keyOf(text);
  const exact = table.exact.get(key);
  if (exact !== undefined) return exact;
  if (key.length > PATTERN_MAX_LENGTH) return null;
  const cached = table.cache.get(key);
  if (cached !== undefined) return cached;

  let result: string | null = null;
  for (const p of table.patterns) {
    const m = p.re.exec(key);
    if (!m) continue;
    if (p.loose && !m.slice(1).every((v) => table.exact.has(v) || isNameLike(v))) continue;
    const values: Record<number, string> = {};
    p.order.forEach((slot, i) => { values[slot] = slotWords(table, m[i + 1], code); });
    result = p.out.replace(/\{(\d)\}/g, (_, n) => values[Number(n)] ?? '');
    break;
  }
  if (table.cache.size >= CACHE_MAX) table.cache.clear();
  table.cache.set(key, result);
  return result;
}

/** "2. Keep the evidence", "🔒 Are you safe?", "Change PIN ›": a number or picture in front, a sign at the end. */
const EDGES = /^(\d{1,2}\. |[•↩] |\p{Extended_Pictographic}\uFE0F? )?(.*?)( [✓✗›→])?$/u;

/** The line itself, then the line without its number or sign, then "Title — Button" "Theft · Robbery" or "Criminal Law, Family Law". */
function find(table: Table, text: string, code: string): string | null {
  const whole = lookup(table, text, code);
  if (whole !== null) return whole;
  const [, number, body, sign] = EDGES.exec(text) ?? [];
  if (number || sign) {
    const inner = lookup(table, body, code);
    if (inner !== null) return `${number ?? ''}${inner}${sign === ' →' && isRtlLanguage(code) ? ' ←' : sign ?? ''}`;
  }
  // "Change: Your details", "Speak: Where might Asha have gone?": read aloud for a button and what it is for.
  const label = /^(Add|Change|Speak): (.+)$/.exec(text);
  if (label) {
    const [verb, about] = [lookup(table, label[1], code), lookup(table, label[2], code)];
    if (verb !== null && about !== null) return `${verb}: ${about}`;
  }
  for (const joint of [' — ', ' · ', ', ']) {
    const parts = text.split(joint);
    if (parts.length < 2) continue;
    const shown = parts.map((p) => table.exact.get(keyOf(p)));
    if (shown.every((p) => p !== undefined)) return shown.join(jointIn(joint, code));
  }
  return null;
}

/** The months from January, for dates such as "24 Dec 2026". */
const MONTHS: Record<string, string[]> = {
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  te: ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జులై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
  kn: ['ಜನವರಿ', 'ಫೆಬ್ರವರಿ', 'ಮಾರ್ಚ್', 'ಏಪ್ರಿಲ್', 'ಮೇ', 'ಜೂನ್', 'ಜುಲೈ', 'ಆಗಸ್ಟ್', 'ಸೆಪ್ಟೆಂಬರ್', 'ಅಕ್ಟೋಬರ್', 'ನವೆಂಬರ್', 'ಡಿಸೆಂಬರ್'],
  ml: ['ജനുവരി', 'ഫെബ്രുവരി', 'മാർച്ച്', 'ഏപ്രിൽ', 'മേയ്', 'ജൂൺ', 'ജൂലൈ', 'ഓഗസ്റ്റ്', 'സെപ്റ്റംബർ', 'ഒക്ടോബർ', 'നവംബർ', 'ഡിസംബർ'],
  mr: ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'],
  bn: ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'],
  gu: ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'],
  pa: ['ਜਨਵਰੀ', 'ਫ਼ਰਵਰੀ', 'ਮਾਰਚ', 'ਅਪ੍ਰੈਲ', 'ਮਈ', 'ਜੂਨ', 'ਜੁਲਾਈ', 'ਅਗਸਤ', 'ਸਤੰਬਰ', 'ਅਕਤੂਬਰ', 'ਨਵੰਬਰ', 'ਦਸੰਬਰ'],
  or: ['ଜାନୁଆରୀ', 'ଫେବୃଆରୀ', 'ମାର୍ଚ୍ଚ', 'ଅପ୍ରେଲ', 'ମଇ', 'ଜୁନ', 'ଜୁଲାଇ', 'ଅଗଷ୍ଟ', 'ସେପ୍ଟେମ୍ବର', 'ଅକ୍ଟୋବର', 'ନଭେମ୍ବର', 'ଡିସେମ୍ବର'],
  as: ['জানুৱাৰী', 'ফেব্ৰুৱাৰী', 'মাৰ্চ', 'এপ্ৰিল', 'মে’', 'জুন', 'জুলাই', 'আগষ্ট', 'ছেপ্টেম্বৰ', 'অক্টোবৰ', 'নৱেম্বৰ', 'ডিচেম্বৰ'],
  ne: ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
  sd: ['جنوري', 'فيبروري', 'مارچ', 'اپريل', 'مئي', 'جون', 'جولاءِ', 'آگسٽ', 'سيپٽمبر', 'آڪٽوبر', 'نومبر', 'ڊسمبر'],
  mai: ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  kok: ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रील', 'मे', 'जून', 'जुलय', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'],
  sa: ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितम्बर', 'अक्टूबर', 'नवम्बर', 'दिसम्बर'],
  doi: ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मेई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्तूबर', 'नवंबर', 'दिसंबर'],
  ks: ['جَنوری', 'فَروری', 'مارچ', 'اَپریٖل', 'مَئی', 'جوٗن', 'جُلَے', 'اَگَست', 'سِتَمبَر', 'اَکتوٗبَر', 'نَوَمبَر', 'دِسَمبَر'],
  brx: ['जानुवारि', 'फेब्रुवारि', 'मार्स', 'एप्रिल', 'मे', 'जुन', 'जुलाइ', 'आगस्ट', 'सेप्टेम्बर', 'अक्टबर', 'नभेम्बर', 'डिसेम्बर'],
  mni: ['জানুৱারী', 'ফেব্রুৱারী', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'ওগস্ত', 'সেপ্তেম্বর', 'ওক্তোবর', 'নভেম্বর', 'দিসেম্বর'],
  sat: ['ᱡᱟᱱᱩᱣᱟᱨᱤ', 'ᱯᱷᱮᱵᱽᱨᱩᱣᱟᱨᱤ', 'ᱢᱟᱨᱪ', 'ᱮᱯᱨᱤᱞ', 'ᱢᱮ', 'ᱡᱩᱱ', 'ᱡᱩᱞᱟᱭ', 'ᱟᱜᱚᱥᱴ', 'ᱥᱮᱯᱴᱮᱢᱵᱟᱨ', 'ᱚᱠᱴᱳᱵᱟᱨ', 'ᱱᱚᱵᱷᱮᱢᱵᱟᱨ', 'ᱰᱤᱥᱮᱢᱵᱟᱨ'],
};
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE = new RegExp(`(\\d{1,2} )(${MONTH})(?![A-Za-z])`, 'g');
const ONLY_DATE = new RegExp(`^\\d{1,2} ${MONTH}(?:,? \\d{4})?$`);

/** "24 Dec 2026" with the month in the language. */
function translateDates(text: string, code: string): string {
  return text.replace(DATE, (_, day, month) => day + MONTHS[code][MONTH_KEYS.indexOf(month.slice(0, 3).toLowerCase())]);
}

/** `text` in the language `code`, or `text` itself when there is no translation. */
export function translate(text: string, code: string): string {
  if (code === 'en') return text;
  const table = tableFor(code);
  if (!table) return text;
  const line = text.trim();
  // A date on its own, or after a dot, is not in the word list.
  const parts = line.split(' · ');
  const last = parts.length > 1 && ONLY_DATE.test(parts[parts.length - 1]) ? ` · ${parts.pop()}` : '';
  let found = find(table, line, code);
  if (found === null && last) {
    const front = find(table, parts.join(' · '), code);
    if (front !== null) found = front + last;
  }
  if (found === null && ONLY_DATE.test(line)) found = line;
  if (found === null) return text;
  if (MONTHS[code]) found = translateDates(found, code);
  // Keep the spaces around the line: they separate it from its neighbours.
  const lead = /^\s*/.exec(text)![0];
  const tail = /\s*$/.exec(text)![0];
  return lead + found + tail;
}

/** "📝 Mobile: 98... (from your profile)": a picture, our label and what the person told us. */
const ROW = /^(\p{Extended_Pictographic}\uFE0F? )([A-Z][^:]{1,60}):(?: (.+?))?(?: \((from your profile)\))?$/u;

/** One row of the summary. The label changes; the person's own words do not. */
function translateRow(line: string, code: string): string {
  const table = tableFor(code);
  const [, picture, label, value, note] = (table && ROW.exec(line)) || [];
  const name = label && table!.exact.get(keyOf(label));
  if (!name) return line;
  const from = note ? ` (${table!.exact.get(note) ?? note})` : '';
  return `${picture}${name}:${value ? ` ${slotWords(table!, value, code)}` : ''}${from}`;
}

/**
 * A message put together from several of our own lines, such as a question in
 * the police complaint interview. Each line is changed on its own, and lines in
 * the person's words stay as they are.
 */
export function translateLines(text: string, code: string): string {
  if (code === 'en') return text;
  const whole = tableFor(code)?.exact.get(keyOf(text));
  if (whole !== undefined) return whole;
  return text.split('\n').map((line) => {
    // The note at the end of a row is ours too, so it must not count as the person's words.
    const row = line.endsWith(' (from your profile)') ? translateRow(line, code) : line;
    if (row !== line) return row;
    const shown = translate(line, code);
    return shown === line ? translateRow(line, code) : shown;
  }).join('\n');
}

/**
 * The spoken label of a card, "Title. Second line, Tag": the card's own lines
 * joined together. Changed only when every part is one of our lines or a tag
 * such as "BNS 303–310".
 */
export function translateLabel(text: string, code: string): string {
  const whole = translate(text, code);
  const table = code === 'en' ? null : tableFor(code);
  if (whole !== text || !table) return whole;
  const parts = text.split(/(, |\. )/);
  const out: string[] = [];
  for (let i = 0; i < parts.length;) {
    // The longest run that is one of our lines, because a line can hold a comma.
    let end = parts.length;
    let found: string | undefined;
    for (; end > i; end -= 2) {
      const run = parts.slice(i, end).join('');
      found = table.exact.get(keyOf(run)) ?? table.exact.get(keyOf(`${run}.`));
      if (found !== undefined) break;
    }
    if (found === undefined) {
      if (/[a-z]{3}/.test(parts[i])) return text;
      found = parts[i];
      end = i + 1;
    }
    out.push(found, parts[end] === '. ' && /[.।۔]$/.test(found) ? ' ' : parts[end] ?? '');
    i = end + 1;
  }
  return out.join('');
}
