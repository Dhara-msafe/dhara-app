// 12 Dec 2026 (Callistus): Create account also asks date of birth + gender.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const signup = readFileSync(new URL('../../app/signup.tsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../auth.tsx', import.meta.url), 'utf8');

test('Create account shows date of birth and gender', () => {
  assert.match(signup, /testID="signup-dob-input"/);
  assert.match(signup, /signup-gender-\$\{o\.value\}/);
  assert.match(signup, /dobProblem\(dob\)/);
});

test('register sends dob and gender on both sign-up paths', () => {
  assert.match(signup, /\{ dob: dobIso, gender \}/);
  assert.match(auth, /terms_accepted, terms_version, \.\.\.extra \}\),/);
  assert.match(auth, /_exchangeFirebase\(fb\.idToken, \{ name, phone, terms_accepted, terms_version, \.\.\.extra \}\)/);
});
