// 22 Dec 2026 Head Out test report (Ameerpet -> Ramanthapur): fixes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tripEtaSeconds, pushPaceSample } from '../etaMath';
import { liveNotificationText, checkinStageText } from '../headOutLiveText';

const DEST = { lat: 17.385, lng: 78.52 };
const START = { lat: 17.4375, lng: 78.448 };   // ~9.5 km straight line

test('#5/#6 trip card: stuck in traffic no longer shows hours (route time + pace, max 3x)', () => {
  const route = { durationSeconds: 40 * 60, fromLat: START.lat, fromLng: START.lng };
  let samples: { t: number; d: number }[] = [];
  const t0 = 1_000_000;
  // 4 minutes standing still, 6 km from the destination.
  for (let s = 0; s <= 240; s += 15) samples = pushPaceSample(samples, t0 + s * 1000, 6000);
  const eta = tripEtaSeconds(route, samples, 17.42, 78.47, DEST.lat, DEST.lng)!;
  assert.ok(eta > 0 && eta <= 3 * 40 * 60, `eta ${eta}`);
  const txt = liveNotificationText({ startDistM: 9500, leftM: 6000, speedMps: 0.47, arrivalRadiusM: 100, etaSec: eta });
  assert.doesNotMatch(txt.body, /3 hr/);
});

test('#6 no route time: a crawl shows no time instead of a silly one', () => {
  const txt = liveNotificationText({ startDistM: 9500, leftM: 6000, speedMps: 0.47, arrivalRadiusM: 100 });
  assert.doesNotMatch(txt.body, /about/);
  const moving = liveNotificationText({ startDistM: 9500, leftM: 6000, speedMps: 8, arrivalRadiusM: 100 });
  assert.match(moving.body, /about 13 min/);
});

test('#7 from the reminder time the trip card says "Check in by" (I\'m safe button category)', () => {
  const due = new Date(2026, 11, 22, 12, 30).getTime();
  assert.equal(checkinStageText({ near: false, dueAtMs: due, nowMs: due - 6 * 60_000 }), null);
  const s = checkinStageText({ near: false, dueAtMs: due, nowMs: due - 5 * 60_000, leftText: '240 m to go' })!;
  assert.equal(s.stage, 'soon');
  assert.equal(s.title, 'Check in by 12:30 PM');
  assert.match(s.body, /240 m to go · Tap I'm safe/);
  const r = checkinStageText({ near: false, dueAtMs: due, nowMs: due - 9 * 60_000, remindMin: 10 })!;
  assert.equal(r.stage, 'soon');
  // Arrived still wins over "soon".
  assert.equal(checkinStageText({ near: true, dueAtMs: due, nowMs: due - 60_000 })!.stage, 'arrived');
});

test('#7 wiring: "soon" uses the I\'m safe category and beeps once; screen passes eta + remindMin', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(bg, /stage \? CAT_LIVE_CHECKIN : CAT_LIVE/);
  assert.match(bg, /stageNow === 'arrived' \|\| stageNow === 'soon'/);
  assert.match(bg, /tripEtaSeconds\(target\.eta, st\.pace/);
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(idx, /eta: etaRoute,/);
  assert.match(idx, /remindMin: session\?\.remindBeforeMins \?\? null/);
});
