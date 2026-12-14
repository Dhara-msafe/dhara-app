import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readinessItems, nextToAsk, popupCopy } from '../women/locationReadiness.ts';
import { dobToIso, dobProblem, UNDER_18_DOB_MSG } from '../profileCompletion.ts';

const base = { servicesOn: true, foreground: 'granted', precise: true, background: 'granted', notifications: 'granted', wantsBackground: true };

test('pop-up asks required items first, one at a time', () => {
  const items = readinessItems({ ...base, servicesOn: false, notifications: 'denied' });
  assert.equal(nextToAsk(items).key, 'location_on');
  assert.equal(nextToAsk(items, new Set(['location_on'])).key, 'notifications');
  assert.equal(nextToAsk(readinessItems(base)), null);
});

test('pop-up wording names the problem and the fix', () => {
  const s = { ...base, servicesOn: false };
  const c = popupCopy(readinessItems(s)[0], s, 'android');
  assert.equal(c.title, 'Your location is off');
  assert.equal(c.primary, 'Turn on location');
  const b = { ...base, foreground: 'blocked' };
  const it = readinessItems(b).find((i) => i.key === 'location_allowed');
  assert.equal(popupCopy(it, b, 'android').primary, 'Open settings');
});

test('Head Out card is a pop-up, not the old list', () => {
  const src = readFileSync(new URL('../women/LocationReadinessCard.tsx', import.meta.url), 'utf8');
  assert.match(src, /headout-readiness|testID}-popup/);
  assert.doesNotMatch(src, /Ready to track your journey\?/);
  assert.match(src, /nextToAsk\(items, skipped\)/);
});

test('date of birth: under 18 gets its own message, not the format one', () => {
  const today = new Date(2026, 11, 14);
  assert.equal(dobProblem('15/08/2012', today), UNDER_18_DOB_MSG);
  assert.equal(dobProblem('15082012', today), UNDER_18_DOB_MSG);
  assert.equal(dobProblem('15/08/201', today), 'Please enter your full date of birth, for example 25/08/1996.');
  assert.equal(dobProblem('31/02/1990', today), "That date doesn't exist. Please check the day and month.");
  assert.equal(dobProblem('01/01/2030', today), "Date of birth can't be in the future.");
  assert.equal(dobProblem('25/08/1996', today), null);
  assert.equal(dobToIso('25-08-1996'), '1996-08-25');
  assert.equal(dobToIso('2508/1996'), '1996-08-25');
});

test('sign-up shows the date-of-birth problem right under the field', () => {
  const src = readFileSync(new URL('../../app/signup.tsx', import.meta.url), 'utf8');
  assert.match(src, /signup-dob-hint/);
  assert.doesNotMatch(src, /Please enter your date of birth as DD\/MM\/YYYY/);
});

test('Under 18 page exists, is open without sign-in, and is linked from 3 places', () => {
  const page = readFileSync(new URL('../../app/under-18.tsx', import.meta.url), 'utf8');
  assert.match(page, /Coming soon/);
  assert.match(page, /under18-sos/);
  const layout = readFileSync(new URL('../../app/_layout.tsx', import.meta.url), 'utf8');
  assert.match(layout, /segments\[0\] === 'under-18'/);
  for (const f of ['signup.tsx', 'consent.tsx', 'login.tsx']) {
    const s = readFileSync(new URL('../../app/' + f, import.meta.url), 'utf8');
    assert.match(s, /\/under-18/, f);
  }
});
