// 17 Dec 2026 (Callistus): Head Out live location must keep going with the
// app closed or the phone locked (Android).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepSharingState, KEEP_SHARING_COPY } from '../women/keepSharing.ts';
import { readinessItems, popupCopy } from '../women/locationReadiness.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const base = { journeyActive: true, background: 'granted', batteryOptimized: false, running: true, batteryDismissed: false };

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
test('battery saver may pause DHARA: ask once, Not now hides it', () => {
  assert.equal(keepSharingState({ ...base, batteryOptimized: true }), 'ask_battery');
  assert.equal(keepSharingState({ ...base, batteryOptimized: true, batteryDismissed: true }), 'on');
  assert.equal(keepSharingState({ ...base, batteryOptimized: null }), 'on');
});
test('the ask says what location is used for and when it stops', () => {
  assert.match(KEEP_SHARING_COPY.alwaysBody, /only during a Head Out journey/);
  assert.match(KEEP_SHARING_COPY.alwaysBody, /notification the whole time/);
});

const snap = { servicesOn: true, foreground: 'granted', precise: true, background: 'granted', notifications: 'granted', wantsBackground: true };
test('Head Out check lists battery only when the phone may pause DHARA', () => {
  assert.ok(!readinessItems(snap).some((i) => i.key === 'battery'));
  const items = readinessItems({ ...snap, batteryOptimized: true });
  const b = items.find((i) => i.key === 'battery');
  assert.ok(b && !b.ok && !b.required);
  assert.match(popupCopy(b, snap, 'android').hint, /Unrestricted/);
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
