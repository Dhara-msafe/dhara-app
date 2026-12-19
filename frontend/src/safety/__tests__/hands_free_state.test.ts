// 18 Dec 2026 voice safety: when the hands-free listener may hold the mic.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../handsFreeState.ts';

beforeEach(() => S._resetForTests(true));

const ready = () => S.setInputs({ optedIn: true, phraseReady: true, appActive: true, available: true });

test('off by default: nothing listens until she opts in', () => {
  assert.equal(S.getStatus(), 'off');
  S.setInputs({ phraseReady: true });
  assert.equal(S.getStatus(), 'off');
});

test('flag off means off, whatever else is set', () => {
  S._resetForTests(false);
  ready();
  assert.equal(S.getStatus(), 'off');
});

test('needs a 2+ word phrase', () => {
  S.setInputs({ optedIn: true, phraseReady: false });
  assert.equal(S.getStatus(), 'off');
  S.setInputs({ phraseReady: true });
  assert.equal(S.getStatus(), 'listening');
});

test('stops in the background or when the phone locks', () => {
  ready();
  S.setInputs({ appActive: false });
  assert.equal(S.getStatus(), 'paused');
  S.setInputs({ appActive: true });
  assert.equal(S.getStatus(), 'listening');
});

test('pauses for the Ask mic, read-aloud, the Evidence Locker and a trigger, and resumes only when all let go', () => {
  ready();
  S.pause('ask-mic'); S.pause('evidence');
  assert.equal(S.getStatus(), 'paused');
  S.resume('ask-mic');
  assert.equal(S.getStatus(), 'paused');      // evidence still holds it
  S.resume('evidence');
  assert.equal(S.getStatus(), 'listening');
  S.pause('tts'); S.pause('tts'); S.resume('tts');
  assert.equal(S.getStatus(), 'listening');   // reasons are a set, not a count per call
});

test('no recogniser or no permission shows as unavailable, not listening', () => {
  ready();
  S.setInputs({ available: false });
  assert.equal(S.getStatus(), 'unavailable');
});

test('subscribers hear every change of status once', () => {
  const seen: string[] = [];
  S.subscribe((s) => seen.push(s));
  ready();
  S.pause('trigger');
  S.resume('trigger');
  assert.deepEqual(seen, ['listening', 'paused', 'listening']);
});
