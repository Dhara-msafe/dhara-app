// 17 Dec 2026 (Callistus): Google sign-in skipped "Where do you live?" (Step 4 of 4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsStateStep, STATE_ASKED_KEY } from '../stateStep.ts';

test('signed-in account with no state, not asked yet: show the step', () => {
  assert.equal(needsStateStep({ id: 'u1', state: null }, false), true);
});
test('state already saved, guest, or already asked on this phone: no step', () => {
  assert.equal(needsStateStep({ id: 'u1', state: 'TG' }, false), false);
  assert.equal(needsStateStep({ id: 'g1', is_guest: true }, false), false);
  assert.equal(needsStateStep({ id: 'u1' }, true), false);
  assert.equal(needsStateStep(null, false), false);
});
test('asked-once key is per account', () => {
  assert.notEqual(STATE_ASKED_KEY('a'), STATE_ASKED_KEY('b'));
});
test('layout mounts the guard after consent and profile guards', () => {
  const s = readFileSync(new URL('../../app/_layout.tsx', import.meta.url), 'utf8');
  assert.match(s, /<ProfileGuard \/>\n\s*<StateGuard \/>/);
  assert.match(s, /router\.replace\('\/state\?onboarding=1'/);
});
