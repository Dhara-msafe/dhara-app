// 17 Dec 2026 (Callistus): Head Out live location must keep going with the
// app closed or the phone locked (Android).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepSharingState, KEEP_SHARING_COPY } from '../women/keepSharing.ts';
import { readinessItems } from '../women/locationReadiness.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const base = { journeyActive: true, background: 'granted', batteryOptimized: false, running: true };

test('no journey: nothing shows', () => {
  assert.equal(keepSharingState({ ...base, journeyActive: false }), 'hidden');
});
test('"all the time" missing: start anyway ("While using the app" is enough, 21 Dec); ask only if starting failed', () => {
  assert.equal(keepSharingState({ ...base, background: 'denied', running: false }), 'start');
  assert.equal(keepSharingState({ ...base, background: 'blocked', running: false }), 'start');
  assert.equal(keepSharingState({ ...base, background: 'denied', running: true }), 'on');
  assert.equal(keepSharingState({ ...base, background: 'denied', running: false, startFailed: true }), 'ask_always');
  assert.equal(keepSharingState({ ...base, background: 'blocked', running: false, startFailed: true }), 'ask_always');
});
test('allowed but not running (allowed later / app killed): start by itself', () => {
  assert.equal(keepSharingState({ ...base, running: false }), 'start');
});
test('battery saver may pause DHARA: a small line, never "stays on"', () => {
  assert.equal(keepSharingState({ ...base, batteryOptimized: true }), 'may_pause');
  assert.equal(keepSharingState({ ...base, batteryOptimized: null }), 'on');
});
test('the ask says what location is used for and when it stops', () => {
  assert.match(KEEP_SHARING_COPY.alwaysBody, /only during a Head Out journey/);
  assert.match(KEEP_SHARING_COPY.alwaysBody, /notification the whole time/);
});

const snap = { servicesOn: true, foreground: 'granted', precise: true, background: 'granted', notifications: 'granted', wantsBackground: true };
test('battery is asked on the first-run permissions screen, never by the Head Out pop-up', () => {
  assert.ok(!readinessItems({ ...snap, batteryOptimized: true }).some((i) => /battery/i.test(i.key + i.title)));
  assert.match(read('src/permissions/setup.ts'), /setupItems\(false, Platform\.OS === 'android' && HEADOUT_BG_TRACKING\)/);
  assert.match(read('app.json'), /REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
});

test('journey screen uses the keep-sharing card; guardian page never shows an old dot as LIVE', () => {
  const screen = read('app/women/head-out/index.tsx');
  assert.match(screen, /<KeepSharingCard/);
  const card = read('src/women/KeepSharingCard.tsx');
  assert.match(card, /startJourneyBgTracking\(/);
  assert.match(card, /AppState\.addEventListener/);
  const g = read('app/guardian/[token].tsx');
  assert.match(g, /quiet \? 'NO NEW UPDATE' : 'LIVE'/);
  assert.doesNotMatch(g, /Her phone may be offline/);
});
