// 17 Dec 2026 (Callistus): Uber-style pinned trip notification + smooth live views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { progressLine, liveNotificationText, nextSpeed, distanceText } from '../women/headOutLiveText.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('progress line moves from start to flag', () => {
  assert.equal(progressLine(0), '●○' + '─'.repeat(14) + '⚑');
  assert.equal(progressLine(1), '●' + '━'.repeat(14) + '○⚑');
  assert.equal(progressLine(0.5).split('━').length - 1, 7);
});

test('text: distance + minutes, no place names', () => {
  const t = liveNotificationText({ startDistM: 5000, leftM: 2400, speedMps: 4, arrivalRadiusM: 150 });
  assert.match(t.body, /2\.4 km to go · about 10 min/);
  assert.equal(t.title, 'Head Out · sharing your live location');
  const near = liveNotificationText({ startDistM: 5000, leftM: 100, speedMps: 4, arrivalRadiusM: 150 });
  assert.match(near.body, /You are at your destination/);
  assert.equal(near.done, 1);
  assert.equal(distanceText(240), '240 m to go');
});

test('speed ignores GPS jumps and smooths', () => {
  assert.equal(nextSpeed(null, 100, 10), 10);
  assert.equal(nextSpeed(null, 10000, 10), 40);
  assert.ok(Math.abs(nextSpeed(10, 0, 10) - 7) < 1e-9);
});

test('pinned notification: quiet channel, buttons, help asks once more', () => {
  const s = read('src/women/headOutJourneyAlerts.ts');
  assert.match(s, /LIVE_CHANNEL_ID[\s\S]*sound: null,\s*\n\s*enableVibrate: false/);
  assert.match(s, /buttonTitle: "I've arrived"/);
  assert.match(s, /buttonTitle: 'Yes, send help'/);
  assert.match(s, /ACT_LIVE_HELP\) \{\s*\n\s*await postLive\(journeyToken, 'Send a help alert/);
  assert.match(s, /CAT_DEVIATED, \{ journeyToken \}, ALERT_CHANNEL_ID\)/);
  assert.match(s, /await updateLive\(journeyToken, target, fix, nowMs\)/);
  assert.match(s, /export async function clearJourneyAlertTarget[\s\S]*?await clearLiveNotification\(\);/);
});

test('WhatsApp live page: map box has height, dot glides, old location says so', () => {
  const s = readFileSync(new URL('../../../backend/api/journey_router.py', import.meta.url), 'utf8');
  assert.match(s, /#mapwrap\{position:fixed;inset:0;z-index:0\}#map\{width:100%;height:100%\}/);
  assert.match(s, /function glideTo\(q\)/);
  assert.match(s, /'No new update'/);
});
