import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardOverlap } from '../ui/keyboardOverlap.ts';

test('keyboardOverlap ignores browser bars and returns keyboard height', () => {
  assert.equal(keyboardOverlap(780, 760, 0), 0);
  assert.equal(keyboardOverlap(780, 490, 0), 290);
  assert.equal(keyboardOverlap(780, 470, 20), 290);
});

test('Trusted circle add sheet stays above the keyboard', () => {
  const s = readFileSync(new URL('../../app/women/trusted-circle.tsx', import.meta.url), 'utf8');
  assert.match(s, /useKeyboardInset\(\)/);
  assert.match(s, /paddingBottom: webKb/);
  assert.match(s, /KeyboardAvoidingView style=\{\[styles\.sheetWrap/);
  assert.match(s, /onSubmitEditing=\{\(\) => phoneRef\.current\?\.focus\(\)\}/);
});
