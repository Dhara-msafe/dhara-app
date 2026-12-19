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

test('arrived before the check-in time: "check in by" with the time', () => {
  const s = checkinStageText({ near: true, dueAtMs: at(23, 19), nowMs: at(23, 9) })!;
  assert.equal(s.stage, 'arrived');
  assert.equal(s.title, 'At your destination · check in by 11:19 PM');
  assert.match(s.body, /I'm safe/);
});

test('past the check-in time: missed, near or not', () => {
  for (const near of [true, false]) {
    const s = checkinStageText({ near, dueAtMs: at(23, 19), nowMs: at(23, 20) })!;
    assert.equal(s.stage, 'missed');
    assert.equal(s.title, "You haven't checked in");
    assert.match(s.body, /live location/);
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
  assert.match(src, /CAT_LIVE_CHECKIN, \[\s*\{ identifier: ACT_CHECKIN_SAFE, buttonTitle: "I'm safe"/);
  assert.match(src, /cancelDeadlineAlert\(\)/);
  const worker = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'backend', 'api', 'deadline_worker.py'), 'utf8');
  assert.match(worker, /_GRACE_MINUTES: int = 2/);
  const screen = readFileSync(join(import.meta.dirname, '..', '..', '..', 'app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(screen, /const GRACE_MINUTES = 2;/);
  assert.match(screen, /dueAtMs: alertDueAtMs/);
});
