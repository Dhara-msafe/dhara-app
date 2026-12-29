/** The public account deletion link opens without the privacy notice (Google Play rule, 29 Dec 2026). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('a visitor who is not signed in reaches /delete-account, not /consent', () => {
  const layout = readFileSync(new URL('../../app/_layout.tsx', import.meta.url), 'utf8');
  const skip = layout.indexOf("if (!user && segments[0] === 'delete-account') return;");
  const send = layout.indexOf('isCurrentConsent(stored, user?.terms_version)');
  assert.ok(skip > 0 && send > skip, 'the skip must come before the consent redirect');
});
