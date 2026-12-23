// 23 Dec 2026 (Callistus): typing boxes must stay above the keyboard on every
// phone and keyboard. One rule for the whole app on Android: the root and
// every pop-up stop above the keyboard (src/ui/keyboardPad.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rootBottomPad } from '../ui/keyboardPad';

const read = (rel: string): string => String(readFileSync(new URL(rel, import.meta.url)));

// dp: nav = phone's navigation buttons, kb = keyboard height from the library.
const phones = [
  { name: 'Samsung One UI 7, 3 buttons, Samsung keyboard + toolbar', nav: 48, kb: 352, want: 352 },
  { name: 'Pixel, gesture line, Gboard', nav: 24, kb: 300, want: 300 },
  { name: 'vivo / Xiaomi, Telugu keyboard with word bar', nav: 48, kb: 410, want: 410 },
  { name: 'Small phone, SwiftKey', nav: 48, kb: 290, want: 290 },
  { name: 'Floating or split keyboard (reports 0)', nav: 48, kb: 0, want: 48 },
  { name: 'Keyboard closed, gesture line', nav: 24, kb: 0, want: 24 },
];
for (const p of phones) {
  test(`root stops above the keyboard: ${p.name}`, () => {
    assert.equal(rootBottomPad(p.nav, p.kb), p.want);
  });
}

test('bad numbers never push the app up', () => {
  assert.equal(rootBottomPad(NaN, NaN), 0);
  assert.equal(rootBottomPad(-5, -20), 0);
});

test('root and every pop-up use the rule; height is set when the keyboard STARTS opening', () => {
  const root = read('../ui/phoneStatusBarSpace.tsx');
  assert.match(root, /paddingBottom: rootBottomPad\(padBottom\(insets\), keyboard\)/);
  assert.match(root, /const pad = rootBottomPad\(pb, keyboard\);/);
  const hook = read('../ui/useAndroidKeyboardHeight.ts');
  assert.match(hook, /keyboardWillShow/);
  assert.match(hook, /keyboardDidShow/);
  const bar = read('../ui/floatingTabBar.ts');
  assert.match(bar, /KeyboardEvents\.addListener\('keyboardWillShow'/);
});

test('no screen lifts a second time on Android (would leave a gap)', () => {
  assert.match(read('../components/KeyboardSafeView.tsx'), /Platform\.OS === 'android'\) \{\s*return <View/);
  for (const f of ['../../app/forgot-password.tsx', '../../app/delete-account.tsx', '../../app/drafts/[type].tsx', '../../app/family-journey/new.tsx']) {
    assert.match(read(f), /enabled=\{Platform\.OS !== 'android'\}/, f);
  }
  assert.match(read('../../app/women/trusted-circle.tsx'), /enabled=\{Platform\.OS !== 'android'\}/);
  assert.match(read('../familyJourney/AddPersonSheet.tsx'), /enabled=\{Platform\.OS !== 'android'\}/);
  assert.match(read('../../app/upgrade.tsx'), /enabled=\{Platform\.OS !== 'android'\}/);
});
