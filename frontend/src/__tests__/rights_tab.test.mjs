import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTopics, hasOwnRightsTopic, checkedOnLabel } from '../rightsTopics.ts';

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

test('the checked date reads as a date', () => {
  assert.equal(checkedOnLabel('2026-10-03'), '3 Oct 2026');
  assert.equal(checkedOnLabel('soon'), 'soon');
});

test('no tester wording on the Coming soon screens', () => {
  for (const f of ['../preview/ComingSoonGate.tsx', '../../app/coming-soon.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /for testing!/);
  }
});
