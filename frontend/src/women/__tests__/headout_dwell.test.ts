/**
 * DWELL private check-in (Final Flow trigger row, owner GO 26 Nov).
 * Pure-logic tests for src/women/headOutDwell.ts plus wiring checks: the
 * prompt is private (never an alert path), once per stillness episode, and
 * suppressed while arrived/deviated prompts own the screen.
 *
 * Run: node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *        --test src/women/__tests__/headout_dwell.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  updateDwell, shouldPromptDwell, acknowledgeDwell, dwellMinutes,
  DWELL_THRESHOLD_MS, DWELL_RADIUS_METERS, DWELL_MAX_ACCURACY_METERS,
} from '../headOutDwell';

const T0 = Date.parse('2026-11-26T10:00:00Z');
const fix = (lat: number, lng: number, atMs: number, accuracy: number | null = 10) =>
  ({ latitude: lat, longitude: lng, accuracy, lastFixAt: atMs });

test('still past the threshold prompts; movement resets the episode', () => {
  let s = updateDwell(null, fix(17.4, 78.5, T0));
  // jitter within the radius does not move the anchor
  s = updateDwell(s, fix(17.4001, 78.50001, T0 + 60_000));
  assert.equal(shouldPromptDwell(s, T0 + DWELL_THRESHOLD_MS - 1), false);
  assert.equal(shouldPromptDwell(s, T0 + DWELL_THRESHOLD_MS), true);
  assert.equal(dwellMinutes(s!, T0 + DWELL_THRESHOLD_MS), 10);
  // real movement (>40 m) starts a fresh episode
  s = updateDwell(s, fix(17.401, 78.501, T0 + DWELL_THRESHOLD_MS));
  assert.equal(shouldPromptDwell(s, T0 + DWELL_THRESHOLD_MS + 1), false);
  assert.ok(DWELL_RADIUS_METERS >= 30, 'radius must sit above ordinary GPS jitter');
});

test('once per episode: acknowledged never re-prompts without movement first', () => {
  let s = updateDwell(null, fix(17.4, 78.5, T0));
  s = acknowledgeDwell(s);
  assert.equal(shouldPromptDwell(s, T0 + 2 * DWELL_THRESHOLD_MS), false);
  // she moves, then is still again → a new full threshold is required
  s = updateDwell(s, fix(17.401, 78.501, T0 + 2 * DWELL_THRESHOLD_MS));
  assert.equal(shouldPromptDwell(s, T0 + 2 * DWELL_THRESHOLD_MS + DWELL_THRESHOLD_MS - 1), false);
  assert.equal(shouldPromptDwell(s, T0 + 3 * DWELL_THRESHOLD_MS), true);
});

test('bad input never starts or breaks an episode', () => {
  let s = updateDwell(null, fix(17.4, 78.5, T0));
  const before = s;
  s = updateDwell(s, fix(17.9, 78.9, T0 + 1000, DWELL_MAX_ACCURACY_METERS + 1)); // hopeless accuracy
  assert.equal(s, before);
  s = updateDwell(s, null);
  assert.equal(s, before);
  s = updateDwell(s, fix(NaN, 78.5, T0 + 2000));
  assert.equal(s, before);
  assert.equal(shouldPromptDwell(null, T0), false);
});

test('wiring (22 Dec 2026): the old on-screen dwell card is gone; the server stop check owns stillness', () => {
  // cwd-relative like the other suites in this folder.
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  // Test report #4: two stillness checks, and the old one said "Nobody is
  // told", which stopped being true once the server check tells the circle.
  assert.doesNotMatch(idx, /testID="headout-dwell-prompt"/);
  assert.doesNotMatch(idx, /Nobody is told about this pause automatically\./);
  assert.match(idx, /testID="headout-stopped-card"/);
  assert.match(idx, /your Trusted Circle is told you haven/);
});
