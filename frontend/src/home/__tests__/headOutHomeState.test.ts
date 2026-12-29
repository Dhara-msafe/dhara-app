// Home "Head Out is on" card (owner, 21 Dec 2026): shown only during a trip,
// map only while location is working.
// Run: node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs --test src/home/__tests__/headOutHomeState.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayGreeting, homeTrip, minutesLabel, parseSavedTrip, showTripMap, HEAD_OUT_SESSION_KEY } from '../headOutHomeState.ts';

const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);
const trip = (over: Record<string, unknown> = {}) => ({
  destination: 'Hitech City', startTime: NOW - 10 * 60000, durationMins: 30,
  latitude: 17.4435, longitude: 78.3772, locationConsent: true, ...over,
});

test('no trip, a broken record or Head Out off: Home shows nothing', () => {
  assert.equal(homeTrip(null, NOW), null);
  assert.equal(homeTrip(parseSavedTrip('not json'), NOW), null);
  assert.equal(homeTrip(parseSavedTrip('{}'), NOW), null);
  assert.equal(homeTrip(trip({ durationMins: 0 }), NOW), null);
  assert.equal(homeTrip(trip(), NOW, false), null);
});

test('a running trip shows the place and the minutes left', () => {
  const t = homeTrip(trip(), NOW)!;
  assert.equal(t.destination, 'Hitech City');
  assert.equal(t.minutesLeft, 20);
  assert.equal(t.missed, false);
  assert.equal(t.dueAtMs, NOW + 20 * 60000);
  assert.deepEqual(t.dest, { lat: 17.4435, lng: 78.3772 });
});

test('the server deadline wins over the phone clock', () => {
  const t = homeTrip(trip({ serverDeadlineAt: new Date(NOW + 5 * 60000).toISOString(), clockOffsetMs: 0 }), NOW)!;
  assert.equal(t.minutesLeft, 5);
});

test('after the check-in time the card says missed', () => {
  const t = homeTrip(trip({ startTime: NOW - 40 * 60000 }), NOW)!;
  assert.equal(t.missed, true);
  assert.equal(t.minutesLeft, 0);
});

test('the map needs a trip, consent, a place on the map and a live reading', () => {
  const live = { latitude: 17.45, longitude: 78.38 };
  assert.equal(showTripMap(homeTrip(trip(), NOW), live), true);
  assert.equal(showTripMap(null, live), false);
  assert.equal(showTripMap(homeTrip(trip(), NOW), null), false);
  assert.equal(showTripMap(homeTrip(trip({ locationConsent: false }), NOW), live), false);
  assert.equal(showTripMap(homeTrip(trip({ latitude: null, longitude: null }), NOW), live), false);
  assert.equal(showTripMap(homeTrip(trip({ pendingSafe: true }), NOW), live), false);
  assert.equal(showTripMap(homeTrip(trip({ pendingRevoke: true }), NOW), live), false);
  assert.equal(showTripMap(homeTrip(trip(), NOW), { latitude: 0, longitude: 0 }), false);
});

test('labels', () => {
  assert.equal(minutesLabel(12), '12 min');
  assert.equal(minutesLabel(65), '1 hr 5 min');
  assert.equal(minutesLabel(120), '2 hr');
  assert.equal(dayGreeting(8), 'home.goodMorning');
  assert.equal(dayGreeting(14), 'home.goodAfternoon');
  assert.equal(dayGreeting(22), 'home.goodEvening');
  assert.equal(dayGreeting(2), 'home.goodEvening');
});

test('Home reads the same saved trip the Head Out screens write, and never writes it', () => {
  const headOut = readFileSync(new URL('../../../app/women/head-out/index.tsx', import.meta.url), 'utf8');
  assert.ok(headOut.includes(`const SESSION_KEY = '${HEAD_OUT_SESSION_KEY}'`));
  const card = readFileSync(new URL('../HeadOutHomeCard.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(card, /AsyncStorage\.(setItem|removeItem)/);
  assert.match(card, /resumeIfAlreadyGranted/);
  assert.doesNotMatch(card, /\.request\(/);
});

test('"I\'m safe" and "I\'ve arrived" from Home wait for the server token', () => {
  const headOut = readFileSync(new URL('../../../app/women/head-out/index.tsx', import.meta.url), 'utf8');
  assert.match(headOut, /if \(session\.journeyToken && journeyToken !== session\.journeyToken\) return;\s*safeFromHomeDone\.current = tap;\s*if \(safe\) void sayImSafeRef\.current\(\); else arrivedTapRef\.current\(\);/);
});
