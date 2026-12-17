// 17 Dec 2026 (Callistus): +91 filled in on phone fields, with a dropdown to change the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitPhone, joinPhone, phoneProblem, fullPhoneProblem, searchCountries, countryByIso, flagOf, COUNTRIES, toE164 } from '../phoneCountry.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('India is the default and first in the list', () => {
  assert.equal(COUNTRIES[0].iso, 'IN');
  assert.equal(splitPhone('').country.iso, 'IN');
  assert.equal(splitPhone(null).country.dial, '91');
});

test('reads saved numbers back', () => {
  assert.deepEqual(splitPhone('+91 98765 43210').national, '98765 43210');
  assert.equal(splitPhone('+971 50 123 4567').country.iso, 'AE');
  assert.equal(splitPhone('+971 50 123 4567').national, '50 123 4567');
  assert.equal(splitPhone('+44 7700 900123').country.iso, 'GB');
  assert.equal(splitPhone('+1 415 555 0100').country.iso, 'US');
  assert.equal(splitPhone('+1 416 555 0100', 'CA').country.iso, 'CA');
  // old accounts saved without a code are Indian
  assert.equal(splitPhone('9876543210').country.iso, 'IN');
  assert.equal(splitPhone('919876543210').national, '9876543210');
  assert.equal(splitPhone('09876543210').national, '9876543210');
  assert.equal(splitPhone('00971501234567').country.iso, 'AE');
});

test('joins into one saved value', () => {
  assert.equal(joinPhone(countryByIso('IN'), '9876543210'), '+91 98765 43210');
  assert.equal(joinPhone(countryByIso('IN'), '098765 43210'), '+91 98765 43210');
  assert.equal(joinPhone(countryByIso('AE'), '50 123 4567'), '+971 501234567');
  assert.equal(joinPhone(countryByIso('IN'), ''), '');
});

test('checks Indian mobiles strictly, others loosely', () => {
  assert.equal(phoneProblem(countryByIso('IN'), '98765 43210'), null);
  assert.match(phoneProblem(countryByIso('IN'), '12345 67890'), /starts with 6, 7, 8 or 9/);
  assert.match(phoneProblem(countryByIso('IN'), '98765'), /10 digits/);
  assert.match(phoneProblem(countryByIso('IN'), ''), /enter your phone/);
  assert.equal(phoneProblem(countryByIso('AE'), '501234567'), null);
  assert.equal(fullPhoneProblem('+91 '), 'Please enter your phone number.');
  assert.equal(fullPhoneProblem('+44 7700 900123'), null);
});

test('search by name or code', () => {
  assert.equal(searchCountries('uae').length, 0);
  assert.equal(searchCountries('emirates')[0].iso, 'AE');
  assert.ok(searchCountries('+97').some((c) => c.iso === 'AE'));
  assert.equal(searchCountries('').length, COUNTRIES.length);
  assert.equal(flagOf('IN'), '🇮🇳');
});

test('screens use the new phone box', () => {
  for (const [f, id] of [['app/signup.tsx', 'signup-phone-input'], ['app/complete-profile.tsx', 'complete-profile-phone'], ['app/edit-profile.tsx', 'edit-profile-phone-input']]) {
    const s = read(f);
    assert.match(s, new RegExp(`<PhoneNumberInput testID="${id}"`), f);
    assert.match(s, /toE164\(phone\)/, f);
  }
  for (const [f, id] of [['app/women/trusted-circle.tsx', 'circle-phone'], ['src/familyJourney/AddPersonSheet.tsx', 'fj-add-phone']]) {
    const s = read(f);
    assert.match(s, new RegExp(`<PhoneNumberInput inputRef=\\{phoneRef\\} testID="${id}"`), f);
    assert.match(s, /const number = toE164\(phone\)/, f);
  }
  const c = read('src/ui/PhoneNumberInput.tsx');
  assert.match(c, /Country code/);
  assert.match(c, /Search country or code/);
});

test('saves E.164, same as the server', () => {
  assert.equal(toE164('+91 98765 43210'), '+919876543210');
  assert.equal(toE164('9876543210'), '+919876543210');
  assert.equal(toE164('09876543210'), '+919876543210');
  assert.equal(toE164('+91 098765 43210'), '+919876543210');
  assert.equal(toE164('+971 50 123 4567'), '+971501234567');
  assert.equal(toE164('+91 '), '');
});
