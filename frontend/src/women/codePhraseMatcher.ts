/**
 * codePhraseMatcher.ts — Item C
 *
 * Deterministic, pure utility. No side effects, no logging, no network calls.
 *
 * Canonicalization rules (MUST REMAIN IDENTICAL TO codePhraseHelpers.normalizePhrase,
 * exact, in order):
 *   1. Unicode NFC normalization.
 *   2. Trim leading/trailing whitespace.
 *   3. Lowercase.
 *   4. Strip non-letter / non-number / non-mark / non-whitespace characters
 *      using Unicode-aware regex (\p{L}\p{N}\p{M} with u flag) so non-ASCII
 *      scripts (Hindi, Arabic, etc.) are preserved correctly.
 *   5. Collapse runs of whitespace to a single space.
 *
 * SYNC NOTE: This private `normalize` function is intentionally a copy of
 * codePhraseHelpers.normalizePhrase.  They MUST produce identical output for
 * all inputs (enforced by test CP-39 in codePhraseGate.test.mjs).  The
 * duplication avoids a runtime import chain that breaks Node's ESM resolver in
 * test and linting environments while the production Metro/Babel bundler handles
 * it transparently.
 *
 * Documented test cases for "blue moon":
 *   "blue moon"           → "blue moon"  MATCH
 *   "Blue Moon"           → "blue moon"  MATCH
 *   "blue moon!"          → "blue moon"  MATCH  (trailing ! stripped)
 *   "blue moon?"          → "blue moon"  MATCH  (trailing ? stripped)
 *   "blue-moon"           → "bluemoon"   NO MATCH (hyphen removed, no space added)
 *   "the blue moon"       → "the blue moon"  NO MATCH (extra word)
 *   "blue moons"          → "blue moons"  NO MATCH (plural)
 *   "blue"                → "blue"  NO MATCH (substring)
 *   ""                    → early-return false  NO MATCH
 *
 * NO fuzzy, semantic, substring, embedding or LLM matching is used.
 */

function normalize(s: string): string {
  return s
    .normalize('NFC')
    .trim()
    .toLowerCase()
    // Unicode-aware: keep letters (all scripts), numbers, combining marks, spaces.
    // This preserves Devanagari, Arabic, CJK, etc. while stripping punctuation.
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, '')
    .replace(/\s+/g, ' ');
}

export function isCodePhraseMatch(input: string, stored: string): boolean {
  if (!input || !stored) return false;
  return normalize(input) === normalize(stored);
}

/** Fewest words a phrase needs before it may match inside a longer sentence,
 * and before hands-free listening may be switched on. A one-word phrase
 * ("help", "stop") occurs in ordinary speech, so it only matches alone. */
export const MIN_WORDS_FOR_IN_SENTENCE = 2;

/** Number of words in a phrase after the same normalisation. */
export function phraseWordCount(stored: string): number {
  const n = normalize(stored || '');
  return n ? n.split(' ').length : 0;
}

/**
 * 18 Dec 2026 — the phrase said inside a sentence.
 *
 * True when the stored phrase appears in the input as WHOLE WORDS, IN ORDER,
 * next to each other, after the same normalisation as isCodePhraseMatch:
 *   "blue moon"  in "help, blue moon now"  → MATCH
 *   "blue moon"  in "Blue Moon!"           → MATCH (exact still matches)
 *   "blue moon"  in "blue moonlight"       → NO MATCH (not a whole word)
 *   "blue moon"  in "moon blue"            → NO MATCH (order)
 *   "blue moon"  in "blue big moon"        → NO MATCH (must be adjacent)
 * A phrase shorter than MIN_WORDS_FOR_IN_SENTENCE words only matches the
 * whole input (exactly like isCodePhraseMatch), so one common word never
 * fires inside ordinary speech.
 * Still deterministic: no fuzzy, semantic or LLM matching.
 */
export function containsCodePhrase(input: string, stored: string): boolean {
  if (!input || !stored) return false;
  const needle = normalize(stored);
  const hay = normalize(input);
  if (!needle || !hay) return false;
  if (hay === needle) return true;
  if (needle.split(' ').length < MIN_WORDS_FOR_IN_SENTENCE) return false;
  return (' ' + hay + ' ').includes(' ' + needle + ' ');
}

