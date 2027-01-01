/** First-run permission setup — node:test coverage for src/permissions/core.ts. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSetupNext, toOutcome, PERMISSION_ITEMS, setupItems } from '../core.ts';

test('granted responses map to granted', () => {
  assert.equal(toOutcome({ granted: true }), 'granted');
  assert.equal(toOutcome({ status: 'granted' }), 'granted');
});

test('a denial Android can still ask about again is "denied"', () => {
  assert.equal(toOutcome({ granted: false, canAskAgain: true }), 'denied');
});

test('a denial Android will not ask about again is "blocked"', () => {
  assert.equal(toOutcome({ granted: false, status: 'denied', canAskAgain: false }), 'blocked');
});

test('a missing response (module failed) is "unavailable"', () => {
  assert.equal(toOutcome(null), 'unavailable');
});

test('parseSetupNext keeps known destinations and falls back to login', () => {
  assert.equal(parseSetupNext('home'), 'home');
  assert.equal(parseSetupNext(['guest']), 'guest');
  assert.equal(parseSetupNext('signup'), 'signup');
  for (const junk of [undefined, '', 'admin', 3, null]) assert.equal(parseSetupNext(junk), 'login');
});

test('setup asks every permission up front, "all the time" right after while-open location', () => {
  assert.deepEqual(PERMISSION_ITEMS.map((p) => p.key), ['microphone', 'camera', 'location', 'background_location', 'notifications', 'battery']);
  assert.deepEqual(setupItems(true).map((p) => p.key), ['microphone', 'camera', 'location', 'background_location', 'notifications']);
});

test('no "all the time" card where locked-phone tracking does not exist', () => {
  assert.deepEqual(setupItems(false).map((p) => p.key), ['microphone', 'camera', 'location', 'notifications']);
});

test('battery "Unrestricted" is the last card, only where locked-phone tracking exists', () => {
  assert.deepEqual(setupItems(false, true).map((p) => p.key), ['microphone', 'camera', 'location', 'notifications', 'battery']);
});

test('"all the time" card is a prominent disclosure: what, when, who, and that it works when closed', () => {
  const bg = PERMISSION_ITEMS.find((p) => p.key === 'background_location')!;
  for (const words of ['Head Out', 'Trusted Circle', 'even when the app is closed', 'arrive or end the journey']) assert.ok(bg.why.includes(words), words);
});

import { pickEmergencyFix, LAST_KNOWN_MAX_AGE_MS } from '../core.ts';

test('emergency fix: a fresh fix always wins', () => {
  const fresh = { timestamp: 1000 }, last = { timestamp: 900 };
  assert.deepEqual(pickEmergencyFix(fresh, last, 2000), { point: fresh, stale: false });
});

test('emergency fix: falls back to a recent last-known position', () => {
  const last = { timestamp: 10_000 };
  assert.deepEqual(pickEmergencyFix(null, last, 10_000 + 60_000), { point: last, stale: true });
});

test('emergency fix: an old last-known position is not shared', () => {
  const last = { timestamp: 0 };
  assert.equal(pickEmergencyFix(null, last, LAST_KNOWN_MAX_AGE_MS + 1), null);
});

test('emergency fix: nothing at all gives null', () => {
  assert.equal(pickEmergencyFix(null, null, 5), null);
});

import { systemWords } from '../batteryWords.ts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

test('battery helper names the button in the PHONE language, English when unknown', () => {
  assert.equal(systemWords('te').allow, 'అనుమతించండి');
  assert.equal(systemWords('en-IN').allow, 'Allow');
  for (const x of ['sat', '', null, undefined]) assert.equal(systemWords(x).allow, 'Allow');
});

test('battery helper: its lines are in every app language, and every clip exists', () => {
  const at = (p: string) => new URL(`../../../${p}`, import.meta.url);
  const lists = readdirSync(at('src/lang/words/')).filter((f) => f !== 'districts.json');
  assert.equal(lists.length, 22);
  for (const f of lists) {
    const w = JSON.parse(readFileSync(at(`src/lang/words/${f}`), 'utf8'));
    for (const k of ['One last step', 'A small box will open. Tap "{0}".', 'This helps your live location keep working when your phone is locked.', 'OK, open the box', 'Listen', 'Stop', 'Not now']) assert.ok(w[k], `${f}: ${k}`);
    assert.match(w['A small box will open. Tap "{0}".'], /\{0\}/, f);
  }
  const clips = [...readFileSync(at('src/permissions/batteryClips.ts'), 'utf8').matchAll(/assets\/audio\/battery\/\w+\.mp3/g)].map((m) => m[0]);
  assert.equal(clips.length, 11);
  for (const p of clips) assert.ok(existsSync(at(p)), p);
});
