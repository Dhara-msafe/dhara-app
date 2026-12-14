import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldRelockOnReturn, RELOCK_AFTER_MS } from '../women/evidenceRelock.ts';

test('camera / system sheet never re-locks', () => {
  assert.equal(shouldRelockOnReturn(0, RELOCK_AFTER_MS * 10, true), false);
});
test('short trip away does not re-lock', () => {
  assert.equal(shouldRelockOnReturn(1000, 1000 + 30_000, false), false);
  assert.equal(shouldRelockOnReturn(null, 99_999_999, false), false);
});
test('leaving DHARA for 2+ minutes re-locks', () => {
  assert.equal(shouldRelockOnReturn(1000, 1000 + RELOCK_AFTER_MS, false), true);
});
test('locker no longer locks the moment the app goes to background', () => {
  const src = readFileSync(new URL('../../app/women/evidence-locker.tsx', import.meta.url), 'utf8');
  assert.match(src, /shouldRelockOnReturn\(away, Date\.now\(\), systemOverlayRef\.current\)/);
});

test('coming out of the locker locks it', () => {
  const src = readFileSync(new URL('../../app/women/evidence-locker.tsx', import.meta.url), 'utf8');
  const i = src.indexOf('coming out of the Evidence Locker');
  assert.ok(i > 0);
  assert.ok(src.slice(i, i + 300).includes('setUnlocked(false);'));
});
