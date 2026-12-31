import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTopics, hasOwnRightsTopic, officerPoints, shownPoints } from '../rightsTopics.ts';
import { RIGHTS_QUESTIONS, rightsQuestion } from '../chat/rightsQuestions.ts';

const topic = { id: 'fir', title: 'How to File an FIR', points: ['a'] };

test('an error body or empty reply is never treated as the topic list', () => {
  for (const bad of [{ detail: 'Internal error' }, null, undefined, 'x', [], [{}], [topic, null]]) {
    assert.equal(parseTopics(bad), null);
  }
  assert.deepEqual(parseTopics([topic]), [topic]);
});

test('every interest with its own heading has a matching card on the server', () => {
  const profile = readFileSync(new URL('../userProfile.ts', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../../../backend/rights_topics_data.py', import.meta.url), 'utf8');
  const pairs = [...profile.matchAll(/key: '(\w+)',[\s\S]*?rightsTopicId: '([\w-]+)'/g)];
  assert.equal(pairs.length, 8);
  for (const [, key, id] of pairs) if (hasOwnRightsTopic(key)) assert.ok(server.includes(`"id": "${id}"`), key);
  assert.equal(hasOwnRightsTopic('cyber'), false);
  assert.equal(hasOwnRightsTopic('labor'), false);
});

test('every Rights card has its own question in every app language', () => {
  const server = readFileSync(new URL('../../../backend/rights_topics_data.py', import.meta.url), 'utf8');
  const ids = [...server.matchAll(/^        "id": "([\w-]+)"/gm)].map((m) => m[1]);
  assert.equal(ids.length, 8);
  assert.deepEqual(Object.keys(RIGHTS_QUESTIONS).sort(), [...ids].sort());
  const langs = ['as', 'bn', 'brx', 'doi', 'en', 'gu', 'hi', 'kn', 'kok', 'ks', 'mai', 'ml', 'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur'];
  for (const id of ids) {
    assert.deepEqual(Object.keys(RIGHTS_QUESTIONS[id]).sort(), langs, id);
    assert.equal(new Set(Object.values(RIGHTS_QUESTIONS[id])).size, langs.length, id);
  }
  assert.equal(rightsQuestion('arrest', 'xx'), RIGHTS_QUESTIONS.arrest.en);
  assert.equal(rightsQuestion('nope', 'en'), null);
});

test('a Rights card opens the pop-up, and Ask Dhara for more sends its question once', () => {
  const rights = readFileSync(new URL('../../app/(tabs)/rights.tsx', import.meta.url), 'utf8');
  const ask = readFileSync(new URL('../../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(rights, /onPress=\{\(\) => setOpen\(t\)\}/);
  assert.match(rights, /params: \{ topicId, ask: String\(Date\.now\(\)\) \}/);
  assert.match(ask, /lastTopicAsk\.current === request/);
  assert.match(ask, /router\.setParams\(\{ ask: '' \}\)/);
});

test('no tester wording on the Coming soon screens', () => {
  for (const f of ['../preview/ComingSoonGate.tsx', '../../app/coming-soon.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /for testing!/);
  }
});

test('the lines waiting for a lawyer are left out of the pop-up in every language', () => {
  const server = readFileSync(new URL('../../../backend/rights_topics_data.py', import.meta.url), 'utf8');
  // The held lines are still where the position list expects them.
  const pointsOf = (id) => [...server.slice(server.indexOf(`"id": "${id}"`)).match(/"points": \[([\s\S]*?)\n        \]/)[1].matchAll(/^\s+"(.*)",?$/gm)].map((m) => m[1]);
  const arrest = pointsOf('arrest'); const fir = pointsOf('fir');
  assert.match(arrest[3], /under 7 years/);
  assert.match(fir[1], /199\(c\)/);
  assert.match(fir[2], /mandatory/);
  assert.deepEqual(shownPoints({ id: 'arrest', points: arrest }), arrest.filter((_, i) => i !== 3));
  assert.deepEqual(shownPoints({ id: 'fir', points: fir }), [fir[0], fir[3], fir[4], fir[5], fir[6]]);
  assert.match(fir[6], /173\(3\)/);
  assert.deepEqual(officerPoints({ id: 'fir', points: fir }), [fir[0], fir[3], fir[4], fir[5]]);
  assert.deepEqual(shownPoints({ id: 'rti', points: ['a', 'b'] }), ['a', 'b']);
});

test('the Rights cards are plain, with no shine', () => {
  const card = readFileSync(new URL('../ui/GlossCard.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(card, /LinearGradient|boxShadow|elevation/);
});
