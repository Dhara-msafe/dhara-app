/**
 * The look of text in Indian scripts.
 *
 * Inter and Fraunces have no letters for these scripts, so the browser or phone
 * picked any font it had: thin, uneven letters, vowel signs cut off by
 * line heights made for English, and headings pulled apart by letter spacing.
 * Lines holding these scripts use the family below at the same weight, with
 * taller lines and no letter spacing.
 */
export type LetterFamily = 'Hind' | 'HindGuntur' | 'HindMadurai' | 'AnekKannada' | 'AnekMalayalam'
  | 'HindSiliguri' | 'HindVadodara' | 'AnekGurmukhi' | 'AnekOdia' | 'NotoSansArabic' | 'NotoSansOlChiki';

const SCRIPTS: [RegExp, LetterFamily][] = [
  [/[\u0C00-\u0C7F]/, 'HindGuntur'],
  [/[\u0B80-\u0BFF]/, 'HindMadurai'],
  [/[\u0C80-\u0CFF]/, 'AnekKannada'],
  [/[\u0D00-\u0D7F]/, 'AnekMalayalam'],
  [/[\u0980-\u09FF]/, 'HindSiliguri'],
  [/[\u0A80-\u0AFF]/, 'HindVadodara'],
  [/[\u0A00-\u0A7F]/, 'AnekGurmukhi'],
  [/[\u0B00-\u0B7F]/, 'AnekOdia'],
  [/[\u0900-\u097F]/, 'Hind'],
  [/[\u0600-\u06FF]/, 'NotoSansArabic'],
  [/[\u1C50-\u1C7F]/, 'NotoSansOlChiki'],
];

/** Vowel signs sit above and below the letter, so lines need more room than English. */
const LINE_ROOM = 1.5;

/** Telugu, Kannada, Punjabi, Odia and Urdu letters are drawn smaller than English ones, so small text goes up one step. */
const SMALL_LETTERS: LetterFamily[] = ['HindGuntur', 'AnekKannada', 'AnekGurmukhi', 'AnekOdia', 'NotoSansArabic'];
const SMALL_SIZE = 13;

/** The font family for a line, or null when the line has none of these scripts. */
export function letterFamily(line: string): LetterFamily | null {
  return SCRIPTS.find(([script]) => script.test(line))?.[1] ?? null;
}

function weightOf(style: any): number {
  if (style.fontWeight === 'bold') return 700;
  const named = Number(style.fontWeight);
  if (named) return named;
  const family = String(style.fontFamily ?? '');
  if (/Black|ExtraBold/i.test(family)) return 800;
  if (/SemiBold/i.test(family)) return 600;
  if (/Bold/i.test(family)) return 700;
  if (/Medium/i.test(family)) return 500;
  return 400;
}

function faceFor(weight: number): '' | 'Medium' | 'SemiBold' | 'Bold' {
  if (weight >= 700) return 'Bold';
  if (weight >= 600) return 'SemiBold';
  if (weight >= 500) return 'Medium';
  return '';
}

/** The flat style changes a line in this family needs, given its own flat style. */
export function letterStyle(family: LetterFamily, style: any = {}): any {
  const out: any = {
    fontFamily: family + faceFor(weightOf(style)),
    // The face already carries the weight; asking twice makes a smeared fake bold.
    fontWeight: 'normal',
    letterSpacing: 0,
  };
  if (style.fontStyle === 'italic') out.fontStyle = 'normal';
  let size = style.fontSize;
  if (typeof size !== 'number') return out;
  if (SMALL_LETTERS.includes(family) && size <= SMALL_SIZE) {
    size += 1;
    out.fontSize = size;
  }
  if (typeof style.lineHeight === 'number') {
    out.lineHeight = Math.max(style.lineHeight, Math.ceil(size * LINE_ROOM));
  } else if (family === 'NotoSansArabic') {
    // Left to itself this font leaves a gap of a whole line between lines.
    out.lineHeight = Math.ceil(size * LINE_ROOM);
  }
  return out;
}
