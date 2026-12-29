// 22 Dec 2026 (Callistus): live arrival time, "I've arrived" on the
// notification ends the trip in sync with the app, invite Accept / Decline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseServerRoute, isEtaRefresh } from '../serverRoute';
import { inviteAnswer, inviteResultText, ACT_INVITE_ACCEPT, ACT_INVITE_DECLINE, INVITE_CATEGORY } from '../../trustedCircle/inviteButtons';

test('server route keeps its source; "eta" = traffic refresh, not a re-plan', () => {
  const r = parseServerRoute({ route: { points: [[1, 2], [1.01, 2]], computed_at: 'x', source: 'eta', duration_s: 600 } })!;
  assert.equal(r.source, 'eta');
  assert.ok(isEtaRefresh(r));
  assert.ok(!isEtaRefresh({ source: 'server' }));
  assert.ok(!isEtaRefresh(null));
});

test('traffic refresh does not trip the triangle rule (phone + screen)', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(bg, /r\.source === 'eta'[\s\S]{0,200}routeKey: routeKey\(thinned\)/);
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(idx, /r\.source === 'eta'[\s\S]{0,200}followRef\.current = \{ \.\.\.followRef\.current, key:/);
});

test('ending the trip from the notification re-syncs an open screen', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(bg, /export function onJourneyClosedFromNotification/);
  assert.match(bg, /await emitAction\(.closed., journeyToken\)/);
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(idx, /AppState\.addEventListener\('change'[\s\S]{0,120}loadSavedRef\.current/);
  assert.match(idx, /onJourneyNotificationAction\(\(kind\) => \{\s*if \(kind === 'closed' \|\| kind === 'extended' \|\| kind === 'safe_pending' \|\| kind === 'said_safe' \|\| kind === 'im_safe_pending'\) void loadSavedRef\.current/);
  assert.match(idx, /else if \(!saved\) setJourneyToken\(null\);/);
});

test('invite buttons: Accept / Decline map to the answer; plain tap is not handled', () => {
  assert.equal(INVITE_CATEGORY, 'dhara-invite');
  assert.equal(inviteAnswer(ACT_INVITE_ACCEPT), 'accept');
  assert.equal(inviteAnswer(ACT_INVITE_DECLINE), 'decline');
  assert.equal(inviteAnswer('expo.modules.notifications.actions.DEFAULT'), null);
  assert.match(inviteResultText('accept', true, 'Asha').body, /Asha's safety alerts/);
  assert.match(inviteResultText('decline', true, null).title, /declined/);
  assert.match(inviteResultText('accept', false).body, /Open DHARA/);
});

test('invite buttons are registered at start and handled first', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(bg, /m\.ensureInviteCategory\(\)/);
  assert.match(bg, /handleInviteResponse\(resp\)\) return;/);
  const inv = readFileSync(join('src', 'trustedCircle', 'inviteNotification.ts'), 'utf8');
  assert.match(inv, /trusted-circle\/invitations\/\$\{encodeURIComponent\(linkId\)\}\/respond/);
  assert.match(inv, /opensAppToForeground: false/);
});

test('23 Dec: stuck in traffic, the time holds steady (no pace jumps); it counts down as she moves', async () => {
  const { tripEtaSeconds, pushPaceSample } = await import('../etaMath');
  const route = { durationSeconds: 15 * 60, fromLat: 17.40, fromLng: 78.48 };
  const dest = { lat: 17.385, lng: 78.52 };
  let samples: { t: number; d: number }[] = [];
  const at = (s: number) => tripEtaSeconds(route, (samples = pushPaceSample(samples, s * 1000, 4500)), 17.40, 78.48, dest.lat, dest.lng);
  const first = at(0);
  assert.equal(first, 15 * 60);
  assert.equal(at(300), first);          // 5 min stopped: same, no "3 hr"
  const closer = tripEtaSeconds(route, samples, 17.395, 78.50, dest.lat, dest.lng)!;
  assert.ok(closer < first);
});

test('23 Dec: every Head Out notification button is mirrored on the screen; in-app answers update the card', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  assert.match(bg, /emitAction\('fine', journeyToken\)/);
  assert.match(bg, /emitAction\('not_yet', journeyToken\)/);
  assert.match(bg, /if \(sent === 'sent'\) \{\s*await noteHelp\(journeyToken, true\);\s*await emitAction\('help_sent', journeyToken\)/);
  assert.match(bg, /await emitAction\('closed', journeyToken\)/);
  assert.match(bg, /reportFineWithRetry/);
  // Pocket re-route keeps the trip card's time right.
  assert.match(bg, /eta: durS != null \? \{ durationSeconds: durS, fromLat: fix\.lat, fromLng: fix\.lng \}/);
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  assert.match(idx, /notifActionRef\.current = \(kind: JourneyActionKind\)/);
  assert.match(idx, /takeLastAction\(saved\.journeyToken\)/);
  assert.equal((idx.match(/answeredOkayInApp\(journeyToken\)/g) ?? []).length, 2);
  const fam = readFileSync(join('app', 'family-journey', 'active.tsx'), 'utf8');
  assert.match(fam, /onFamilyNotificationTap\(/);
});

test('23 Dec (his pick): check-in = I\'m safe; +15 min only on a tap, in the app and on the notifications', () => {
  const bg = readFileSync(join('src', 'women', 'headOutJourneyAlerts.ts'), 'utf8');
  for (const cat of ['CAT_LIVE_CHECKIN', 'CAT_DEADLINE']) {
    const re = new RegExp(`setNotificationCategoryAsync\\(${cat}, \\[[\\s\\S]{0,200}ACT_CHECKIN_SAFE[\\s\\S]{0,200}ACT_ADD15[\\s\\S]{0,200}I need help`);
    assert.match(bg, re, cat);
  }
  assert.match(bg, /action === ACT_ADD15 && journeyToken\) \{\s*await addFifteenMinutes/);
  assert.match(bg, /additional_mins: 15, from_now: fromNow/);
  assert.match(bg, /emitAction\('extended', journeyToken\)/);
  const idx = readFileSync(join('app', 'women', 'head-out', 'index.tsx'), 'utf8');
  // The big button checks in; it no longer quietly adds time.
  assert.match(idx, /testID="headout-check-in-now"[\s\S]{0,230}onPress=\{\(\) => \{ void sayImSafe\(\); \}\}/);
  assert.match(idx, /"I'm safe, check in"/);
  assert.match(idx, /testID="headout-more-time"[\s\S]{0,120}onPress=\{handleCheckInNow\}/);
});
