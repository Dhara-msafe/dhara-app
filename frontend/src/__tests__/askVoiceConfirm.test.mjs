// Ask chat, 8 Dec (owner): one loading sign, Edit opens the keyboard,
// Re-record goes straight back to listening.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('empty answer bubble shows the typing dots, not "…"', () => {
  assert.match(src, /streaming && m\.role === 'assistant' && !m\.content \? \(\s*<TypingDots \/>/);
  assert.doesNotMatch(src, /\(streaming && m\.role === 'assistant' \? '…' : ''\)/);
});

test('the spinner under the chat only shows when there is no answer bubble yet', () => {
  assert.match(src, /streaming && messages\[messages\.length - 1\]\?\.role !== 'assistant' && \(\s*<ActivityIndicator/);
});

test('Edit focuses the typing box after closing the pop-up', () => {
  const body = src.slice(src.indexOf('const editTranscriptInComposer'), src.indexOf('const reRecordTranscript'));
  assert.match(body, /flushSync\(close\)/);
  assert.match(body, /inputRef\.current/);
  assert.match(body, /\.focus\?\.\(\)/);
});

test('Re-record restarts hands-free listening', () => {
  const body = src.slice(src.indexOf('const reRecordTranscript'), src.indexOf('const reRecordTranscript') + 400);
  assert.match(body, /cancelTranscript\(\);[\s\S]*onMicPressIn\(\);[\s\S]*lockedRef\.current = true;/);
  assert.match(src, /testID="transcript-cancel-btn"[\s\S]{0,120}onPress=\{reRecordTranscript\}/);
});
