import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const types = readFileSync(new URL('../chat/types.ts', import.meta.url), 'utf8');

test('chat request carries an abort signal', () => {
  assert.match(src, /signal: chatAbort\.signal/);
});

test('a Stop button replaces mic/send while an answer loads', () => {
  const i = src.indexOf('{streaming ? (');
  assert.ok(i > 0);
  assert.ok(src.indexOf('testID="stop-button"', i) - i < 300);
  assert.match(src, /onPress=\{stopAnswer\}/);
});

test('stopping does not retry or overwrite with an error', () => {
  const retries = src.match(/if \(stopped\(\)\) return;/g) || [];
  assert.ok(retries.length >= 4, 'stopped() checked before retries and error bubbles');
  assert.match(types, /STOPPED_ANSWER_TEXT = 'You stopped this answer\. Ask again any time\.'/);
});

test('New Chat stops an answer still coming', () => {
  const i = src.indexOf('const startNewChat = useCallback');
  assert.ok(src.slice(i, i + 600).includes('chatAbortRef.current.controller.abort()'));
});
