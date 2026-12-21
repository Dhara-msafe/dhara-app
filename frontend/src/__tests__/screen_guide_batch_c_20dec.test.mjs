// Screen guide Batch C (owner, 20 Dec 2026 7:15 PM IST): Head Out
// "How a safe trip works" card + fewer boxes (11), practice trip (12),
// nicer "How DHARA helps" page with the same words (8). Consent (9) unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(f, 'utf8');

test('Head Out intro card shows once, blocks the guide, offers practice', () => {
  const card = read('src/women/HeadOutIntroCard.tsx');
  assert.match(card, /'headout\.card'/);
  assert.match(card, /useGuideBlocker\('ho-card'/);
  assert.match(card, /testID="headout-intro-start"/);
  assert.match(card, /\/women\/head-out\/practice/);
  assert.match(read('app/women/head-out/destination.tsx'), /<HeadOutIntroCard \/>/);
  assert.match(read('src/guide/guideRegistry.ts'), /GUIDE_HEADOUT = \['headout\.card'/);
});

test('Head Out has fewer guide boxes', () => {
  assert.match(read('app/women/head-out/destination.tsx'), /steps=\{\[\{ target: 'ho\.search', key: 'o1' \}\]\}/);
  assert.match(read('app/women/head-out/circle.tsx'), /join: 'o5'/);
  const trip = read('app/women/head-out/index.tsx').match(/const TRIP_GUIDE[^;]*;/)[0];
  assert.equal((trip.match(/target:/g) || []).length, 2);
});

test('practice trip is local only: no server, no alerts, no location', () => {
  const p = read('app/women/head-out/practice.tsx');
  for (const bad of [/fetch\(/, /apiFetch|api\.|\/api\//, /Location\./, /sendAlert|createAlert|notify/i, /axios/]) {
    assert.doesNotMatch(p, bad);
  }
  assert.match(p, /testID="practice-missed"/);
  assert.match(p, /testID="practice-done"/);
});

test('How DHARA helps keeps its words and flow, with the new look', () => {
  const h = read('app/how-it-helps.tsx');
  assert.match(h, /How DHARA helps you/);
  assert.match(h, /Speak, don't type/);
  assert.match(h, /router\.replace\('\/consent'\)/);
  assert.match(h, /isReduceMotionEnabled/);
  assert.match(h, /styles\.hero/);
});

test('21 Dec: intro card has an X; Skip asks this screen or all tips', () => {
  assert.match(read('src/women/HeadOutIntroCard.tsx'), /testID="headout-intro-close"/);
  const g = read('src/guide/ScreenGuide.tsx');
  assert.match(g, /testID="guide-skip-this"/);
  assert.match(g, /testID="guide-skip-all"/);
  assert.match(g, /onSkipThis=\{\(\) => finish\(false\)\}/);
  assert.match(g, /onSkipAll=\{\(\) => finish\(true\)\}/);
});
