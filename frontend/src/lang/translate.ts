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
import hi from './words/hi.json';
import te from './words/te.json';

type Words = Record<string, string>;
const WORDS: Record<string, Words> = { hi, te };

type Pattern = { re: RegExp; order: number[]; out: string; loose: boolean };
type Table = { exact: Map<string, string>; patterns: Pattern[]; cache: Map<string, string | null> };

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
  for (const [en, out] of Object.entries(words)) {
    const key = keyOf(en);
    if (!/\{\d\}/.test(key)) {
      exact.set(key, out);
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
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);
  return { exact, patterns, cache: new Map() };
}

const tables: Record<string, Table> = {};
function tableFor(code: string): Table | null {
  if (!Object.prototype.hasOwnProperty.call(WORDS, code)) return null;
  return (tables[code] ??= buildTable(WORDS[code]));
}

function lookup(table: Table, text: string): string | null {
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
    p.order.forEach((slot, i) => { values[slot] = table.exact.get(m[i + 1]) ?? m[i + 1]; });
    result = p.out.replace(/\{(\d)\}/g, (_, n) => values[Number(n)] ?? '');
    break;
  }
  if (table.cache.size >= CACHE_MAX) table.cache.clear();
  table.cache.set(key, result);
  return result;
}

/** "2. Keep the evidence", "Change PIN ›": a number in front, a sign at the end. */
const EDGES = /^(\d{1,2}\. )?(.*?)( [✓✗›→])?$/;

/** The line itself, then the line without its number or sign, then "Title — Button". */
function find(table: Table, text: string): string | null {
  const whole = lookup(table, text);
  if (whole !== null) return whole;
  const [, number, body, sign] = EDGES.exec(text) ?? [];
  if (number || sign) {
    const inner = lookup(table, body);
    if (inner !== null) return `${number ?? ''}${inner}${sign ?? ''}`;
  }
  const parts = text.split(' — ');
  if (parts.length !== 2) return null;
  const both = parts.map((p) => table.exact.get(keyOf(p)));
  return both[0] !== undefined && both[1] !== undefined ? both.join(' — ') : null;
}

/** `text` in the language `code`, or `text` itself when there is no translation. */
export function translate(text: string, code: string): string {
  if (code === 'en') return text;
  const table = tableFor(code);
  if (!table) return text;
  const found = find(table, text.trim());
  if (found === null) return text;
  // Keep the spaces around the line: they separate it from its neighbours.
  const lead = /^\s*/.exec(text)![0];
  const tail = /\s*$/.exec(text)![0];
  return lead + found + tail;
}
