// 18 Dec 2026: the safety phrase said inside a sentence (whole words, in order).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { containsCodePhrase, isCodePhraseMatch, phraseWordCount } from '../../women/codePhraseMatcher.ts';

test('two-word phrase matches inside a sentence', () => {
  assert.equal(containsCodePhrase('help, blue moon now', 'blue moon'), true);
  assert.equal(containsCodePhrase('Hey Dhara, BLUE MOON!', 'blue moon'), true);
  assert.equal(containsCodePhrase('blue moon', 'Blue Moon'), true);
});

test('whole words, in order, adjacent only', () => {
  assert.equal(containsCodePhrase('look at the blue moonlight', 'blue moon'), false);
  assert.equal(containsCodePhrase('the moon is blue', 'blue moon'), false);
  assert.equal(containsCodePhrase('blue big moon', 'blue moon'), false);
  assert.equal(containsCodePhrase('bluemoon', 'blue moon'), false);
});

test('a one-word phrase only matches when said alone', () => {
  assert.equal(containsCodePhrase('help', 'help'), true);
  assert.equal(containsCodePhrase('can you help me with rent', 'help'), false);
});

test('Hindi and Telugu phrases work the same way', () => {
  assert.equal(containsCodePhrase('मुझे नीला चाँद चाहिए', 'नीला चाँद'), true);
  assert.equal(containsCodePhrase('నాకు నీలి చంద్రుడు కావాలి', 'నీలి చంద్రుడు'), true);
  assert.equal(containsCodePhrase('नीला', 'नीला चाँद'), false);
});

test('empty input or phrase never matches', () => {
  assert.equal(containsCodePhrase('', 'blue moon'), false);
  assert.equal(containsCodePhrase('blue moon', ''), false);
  assert.equal(containsCodePhrase('!!!', 'blue moon'), false);
});

test('exact matcher is unchanged', () => {
  assert.equal(isCodePhraseMatch('help, blue moon', 'blue moon'), false);
  assert.equal(isCodePhraseMatch('Blue moon!', 'blue moon'), true);
});

test('word count uses the same normalisation', () => {
  assert.equal(phraseWordCount('  Blue,  Moon! '), 2);
  assert.equal(phraseWordCount(''), 0);
});
