// 23 Dec 2026: the typing bar must sit right on the keyboard on every phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardLift } from '../ui/keyboardLift.ts';

// Phones measured in dp. rootBottom = bottom of the app's root view;
// areaBottom = bottom of the chat area; keyboard = height the library reports.
const phones = [
  { name: 'Samsung, 3 buttons, Samsung keyboard + suggestions', root: 915, area: 867, kb: 352, want: 304 },
  { name: 'Pixel, gesture line, Gboard', root: 915, area: 891, kb: 300, want: 276 },
  { name: 'Small phone, 3 buttons, SwiftKey', root: 760, area: 712, kb: 290, want: 242 },
  { name: 'Tablet, keyboard shorter than gap', root: 1280, area: 1100, kb: 120, want: 0 },
  { name: 'Area already at the root bottom', root: 900, area: 900, kb: 330, want: 330 },
];
for (const p of phones) {
  test(`lift is exact: ${p.name}`, () => {
    assert.equal(keyboardLift(p.kb, p.root, p.area), p.want);
  });
}

test('keyboard closed or bad numbers never lift', () => {
  assert.equal(keyboardLift(0, 900, 850), 0);
  assert.equal(keyboardLift(-20, 900, 850), 0);
  assert.equal(keyboardLift(NaN, 900, 850), 0);
  assert.equal(keyboardLift(300, NaN, 850), 300);
});

test('Same offset added to both measurements changes nothing (phones that measure from a different top)', () => {
  assert.equal(keyboardLift(300, 915 + 24, 867 + 24), keyboardLift(300, 915, 867));
});

test('Ask and forms use the measured lift on Android; menu bar hides when the keyboard starts', () => {
  const ask = readFileSync(new URL('../../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(ask, /Platform\.OS === 'android'\)\s*\{\s*return <KeyboardLiftView/);
  const safe = readFileSync(new URL('../components/KeyboardSafeView.tsx', import.meta.url), 'utf8');
  assert.match(safe, /<KeyboardLiftView/);
  const bar = readFileSync(new URL('../ui/floatingTabBar.ts', import.meta.url), 'utf8');
  assert.match(bar, /KeyboardEvents\.addListener\('keyboardWillShow'/);
  const root = readFileSync(new URL('../ui/phoneStatusBarSpace.tsx', import.meta.url), 'utf8');
  assert.match(root, /KeyboardRootContext\.Provider value=\{rootRef\}/);
});
