// 12 Dec 2026 (Callistus): ask the missing profile details right after the
// account is confirmed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  missingProfileFields, needsProfileCompletion, formatDobInput, dobToIso, ageOn, PROFILE_GUARD_SKIP,
} from '../profileCompletion.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Google user (name + email only) is asked phone, date of birth and gender', () => {
  assert.deepEqual(missingProfileFields({ phone: '', dob: null, gender: null }), ['phone', 'dob', 'gender']);
});

test('form sign-up already has a phone, so only dob + gender', () => {
  assert.deepEqual(missingProfileFields({ phone: '+91 98765 43210' }), ['dob', 'gender']);
});

test('complete profile and guests are never asked', () => {
  assert.equal(needsProfileCompletion({ phone: '9876543210', dob: '1996-08-25', gender: 'prefer_not_to_say' }), false);
  assert.equal(needsProfileCompletion({ is_guest: true }), false);
  assert.equal(needsProfileCompletion(null), false);
});

test('date of birth typed as DD/MM/YYYY', () => {
  assert.equal(formatDobInput('25081996'), '25/08/1996');
  assert.equal(dobToIso('25/08/1996'), '1996-08-25');
  assert.equal(dobToIso('31/02/2000'), null);
  assert.equal(ageOn('2008-12-13', new Date(2026, 11, 12)), 17);
  assert.equal(ageOn('2008-12-12', new Date(2026, 11, 12)), 18);
});

test('guard skips sign-in, consent and the profile screen itself; wired in layout', () => {
  for (const s of ['complete-profile', 'consent', 'login', 'verify-email', 'state']) assert.ok(PROFILE_GUARD_SKIP.has(s));
  const layout = read('../../app/_layout.tsx');
  assert.match(layout, /<ProfileGuard \/>/);
  assert.match(layout, /isCurrentConsent\(stored, user\.terms_version\)\) return; \/\/ consent comes first/);
});

test('after the email code, the profile step comes before choosing a state', () => {
  const v = read('../../app/verify-email.tsx');
  assert.match(v, /pathname: '\/complete-profile', params: \{ next: after \}/);
});
