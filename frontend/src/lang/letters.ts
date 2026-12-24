/**
 * The look of Hindi and Telugu text.
 *
 * Inter and Fraunces have no letters for these scripts, so the browser or phone
 * picked any font it had: thin, uneven letters, vowel signs cut off by
 * line heights made for English, and headings pulled apart by letter spacing.
 * Lines holding these scripts use Hind (Hindi) or Hind Guntur (Telugu) at the
 * same weight, with taller lines and no letter spacing.
 */
const TELUGU = /[\u0C00-\u0C7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

/** Vowel signs sit above and below the letter, so lines need more room than English. */
const LINE_ROOM = 1.5;

/** Telugu letters are drawn smaller than English ones, so small text goes up one step. */
const SMALL_TELUGU = 13;

/** The font family for a line, or null when the line has neither script. */
export function letterFamily(line: string): 'Hind' | 'HindGuntur' | null {
  if (TELUGU.test(line)) return 'HindGuntur';
  if (DEVANAGARI.test(line)) return 'Hind';
  return null;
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
export function letterStyle(family: 'Hind' | 'HindGuntur', style: any = {}): any {
  const out: any = {
    fontFamily: family + faceFor(weightOf(style)),
    // The face already carries the weight; asking twice makes a smeared fake bold.
    fontWeight: 'normal',
    letterSpacing: 0,
  };
  if (style.fontStyle === 'italic') out.fontStyle = 'normal';
  let size = style.fontSize;
  if (typeof size !== 'number') return out;
  if (family === 'HindGuntur' && size <= SMALL_TELUGU) {
    size += 1;
    out.fontSize = size;
  }
  if (typeof style.lineHeight === 'number') {
    out.lineHeight = Math.max(style.lineHeight, Math.ceil(size * LINE_ROOM));
  }
  return out;
}
