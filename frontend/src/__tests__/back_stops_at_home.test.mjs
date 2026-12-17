// 17 Dec 2026 (Callistus): Back must stop at Home and never go on to Sign in;
// inside the main app it retraces the screens visited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasScreensBelowHome, tabsIndex } from '../navigation/homeIsRoot.ts';

test('sign-in screens left below Home are found', () => {
  const r = [{ name: 'login' }, { name: 'verify-email' }, { name: '(tabs)' }];
  assert.equal(hasScreensBelowHome(r), true);
  assert.equal(tabsIndex(r), 2);
});
test('Home at the bottom, screens opened from it above: nothing to drop', () => {
  assert.equal(hasScreensBelowHome([{ name: '(tabs)' }, { name: 'women/head-out/destination' }]), false);
  assert.equal(hasScreensBelowHome([{ name: 'login' }]), false);
});
test('tabs layout drops what is below Home and retraces tab history', () => {
  const s = readFileSync(new URL('../../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
  assert.match(s, /hasScreensBelowHome\(st\.routes\)/);
  assert.match(s, /rootNav\.reset\(/);
  assert.match(s, /backBehavior="history"/);
});
