import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('after sign out the consent guard sends the app to Sign in, not the privacy notice', () => {
  const s = readFileSync(new URL('../../app/_layout.tsx', import.meta.url), 'utf8');
  const guard = s.slice(s.indexOf('function ConsentGuard'));
  assert.match(guard, /justSignedOut\.current = true/);
  assert.match(guard, /if \(justSignedOut\.current && !user\)/);
  assert.match(guard, /router\.replace\('\/login'\)/);
  // the flag is cleared on Sign in, so "Create an account" still shows the notice first
  assert.match(guard, /segments\[0\] === 'login'\) justSignedOut\.current = false/);
});
