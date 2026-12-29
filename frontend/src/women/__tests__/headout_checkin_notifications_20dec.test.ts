/**
 * 20 Dec 2026 (Callistus): phone in the pocket, in a hurry. After arrival the
 * pinned notification keeps "I'm safe" until the check-in time; at the
 * check-in time a loud "You haven't checked in" names when her circle is told
 * (2-minute server grace). Lock screen never names a place.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkinStageText, deadlineAlertText, clockText } from '../headOutLiveText';

const at = (h: number, m: number) => new Date(2026, 11, 19, h, m, 0).getTime();

test('clockText: 12-hour time', () => {
  assert.equal(clockText(at(23, 19)), '11:19 PM');
  assert.equal(clockText(at(0, 5)), '12:05 AM');
  assert.equal(clockText(at(12, 0)), '12:00 PM');
});

test('on the way, before the check-in time: normal live text', () => {
  assert.equal(checkinStageText({ near: false, dueAtMs: at(23, 19), nowMs: at(23, 0) }), null);
  assert.equal(checkinStageText({ near: true, dueAtMs: null, nowMs: at(23, 0) }), null);
});

test('arrived before the check-in time: Uber-style "You\'ve arrived" with check-in time', () => {
  const s = checkinStageText({ near: true, dueAtMs: at(23, 19), nowMs: at(23, 9) })!;
  assert.equal(s.stage, 'arrived');
  assert.equal(s.title, "You've arrived ✓");
  assert.match(s.body, /━━━━━━━━━━━━━━○⚑/);
  assert.match(s.body, /Tap I've arrived to tell your circle · check in by 11:19 PM/);
});

test('past the check-in time: missed, then told after the 2-minute grace', () => {
  for (const near of [true, false]) {
    const s = checkinStageText({ near, dueAtMs: at(23, 19), nowMs: at(23, 20), graceMin: 2 })!;
    assert.equal(s.stage, 'missed');
    assert.equal(s.title, "You haven't checked in");
    assert.match(s.body, /told at 11:21 PM/);
    const t = checkinStageText({ near, dueAtMs: at(23, 19), nowMs: at(23, 21), graceMin: 2 })!;
    assert.equal(t.stage, 'told');
    assert.equal(t.title, 'Your trusted circle was told');
    assert.match(t.body, /live location/);
  }
  const quiet = checkinStageText({ near: true, dueAtMs: at(23, 19), nowMs: at(23, 20), autoNotify: false })!;
  assert.doesNotMatch(quiet.body, /circle/);
});

test('deadline alert names when the circle is told (2 min grace)', () => {
  const t = deadlineAlertText({ dueAtMs: at(23, 19), graceMin: 2 });
  assert.equal(t.title, "You haven't checked in");
  assert.match(t.body, /told at 11:21 PM/);
  assert.doesNotMatch(deadlineAlertText({ dueAtMs: at(23, 19), graceMin: 2, autoNotify: false }).body, /circle/);
});

test('wiring: deadline alert scheduled loud, I\'m safe buttons, grace matches server', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(src, /CHECKIN_GRACE_MIN = 2/);
  assert.match(src, /SchedulableTriggerInputTypes\.DATE[^\n]*ALERT_CHANNEL_ID/);
  assert.match(src, /CAT_LIVE_CHECKIN, \[\s*\{ identifier: ACT_CHECKIN_SAFE, buttonTitle: say\("I'm safe"\)/);
  assert.match(src, /cancelDeadlineAlert\(\)/);
  // One trip card: arrival and "Are you okay?" are posted on it, not as extra notifications.
  assert.doesNotMatch(src, /await show\("You've reached your destination"/);
  assert.doesNotMatch(src, /await show\('Are you okay\?/);
  assert.match(src, /holdDeviation\(journeyToken, nowMs\)/);
  assert.match(src, /dismissNotificationAsync\(DEADLINE_NOTIF_ID\)/);
  const bg = readFileSync(join(import.meta.dirname, '..', 'headOutBgTracking.ts'), 'utf8');
  assert.match(bg, /com\.msafesolutions\.dhara:\$\{BG_TASK\}/);
  assert.match(bg, /AndroidImportance\.LOW/);   // 21 Dec: LOW (MIN let phones pause it)
  const worker = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'backend', 'api', 'deadline_worker.py'), 'utf8');
  assert.match(worker, /_GRACE_MINUTES: int = 2/);
  const screen = readFileSync(join(import.meta.dirname, '..', '..', '..', 'app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(screen, /const GRACE_MINUTES = 2;/);
  assert.match(screen, /dueAtMs: alertDueAtMs/);
});

test('precise live dot: phone sends every 2 s / 3 m with navigation GPS; guardian screen 2 s', () => {
  const bg = readFileSync(join(import.meta.dirname, '..', 'headOutBgTracking.ts'), 'utf8');
  assert.match(bg, /accuracy: Location\.Accuracy\.BestForNavigation,\s*timeInterval: 2_000,[\s\S]{0,300}distanceInterval: 0,/);   // 21 Dec: 0 m + 15 s heartbeat
  const gps = readFileSync(join(import.meta.dirname, '..', '..', 'hooks', 'useJourneyGPS.ts'), 'utf8');
  assert.match(gps, /const POLL_INTERVAL_MS {2}= 2_000;/);
  assert.match(gps, /const SEND_MIN_GAP_MS {3}= 1_500;/);
  assert.match(gps, /const DISTANCE_METERS {3}= 0;/);   // 21 Dec: 0 m + send rule (3 m or 15 s)
  const g = readFileSync(join(import.meta.dirname, '..', '..', '..', 'app', 'guardian', '[token].tsx'), 'utf8');
  assert.match(g, /const REFRESH_MS = 2_000;/);
});
