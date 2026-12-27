/**
 * 12 Dec 2026 — Head Out lock-screen prompts + "Ready to track" check.
 * Run:
 *  node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *    --test src/women/__tests__/headout_lockscreen_prompts.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  evaluateFix, emptyAlertState, snoozeArrived, acknowledgeDeviation, thinRoute,
  AWAY_HOLD_MS, DEVIATION_COOLDOWN_MS, SNOOZE_MS, DEVIATION_SNOOZE_MS,
  needsReroute, trackAway, REROUTE_MIN_GAP_MS,
} from '../journeyAlertRules';
import { distanceToPolylineMeters } from '../../utils/mapValidation';
import { readinessItems, allReady } from '../locationReadiness';

// Destination ~2.2 km north of the start (0.02 deg lat).
const target = { destLat: 12.02, destLng: 77.0, radiusM: 200, route: [[12.0, 77.0], [12.02, 77.0]] as [number, number][] };
const fix = (lat: number, lng = 77.0, accuracy: number | null = 15) => ({ lat, lng, accuracy });

test('arrived: prompts once inside the zone with a precise fix', () => {
  let st = emptyAlertState();
  let r = evaluateFix(target, st, fix(12.01), 0);
  assert.equal(r.prompt, null);
  r = evaluateFix(target, r.state, fix(12.0195), 1000);
  assert.equal(r.prompt, 'arrived');
  // No repeat while still inside.
  r = evaluateFix(target, r.state, fix(12.0199), 2000);
  assert.equal(r.prompt, null);
  // A rough fix inside the circle is not trusted.
  st = emptyAlertState();
  assert.equal(evaluateFix(target, st, fix(12.0199, 77.0, 500), 0).prompt, null);
});

test('arrived: "Not yet" asks again only after the snooze', () => {
  let r = evaluateFix(target, emptyAlertState(), fix(12.0199), 0);
  assert.equal(r.prompt, 'arrived');
  let st = snoozeArrived(r.state, 1000);
  r = evaluateFix(target, st, fix(12.0199), 1000 + SNOOZE_MS - 1);
  assert.equal(r.prompt, null);
  r = evaluateFix(target, r.state, fix(12.0199), 1000 + SNOOZE_MS + 1);
  assert.equal(r.prompt, 'arrived');
});

test('different way: A to B, halfway, then back past A to C', () => {
  let st = emptyAlertState();
  let t = 0;
  // Walk halfway towards B.
  for (const lat of [12.0, 12.004, 12.008, 12.01]) {
    const r = evaluateFix(target, st, fix(lat), t); st = r.state; t += 30_000;
    assert.equal(r.prompt, null);
  }
  // Turn back: 12.007 is only ~330 m further than her closest point.
  let r = evaluateFix(target, st, fix(12.007), t); st = r.state;
  assert.equal(r.prompt, null, 'not before it has lasted 2 minutes');
  t += AWAY_HOLD_MS;
  r = evaluateFix(target, st, fix(12.005), t); st = r.state;
  assert.equal(r.prompt, 'deviated');
  // Cooldown: no second prompt straight away.
  r = evaluateFix(target, st, fix(12.0), t + 60_000); st = r.state;
  assert.equal(r.prompt, null);
  r = evaluateFix(target, st, fix(11.995), t + DEVIATION_COOLDOWN_MS + 1);
  assert.equal(r.prompt, 'deviated');
});

test('off the shown road alone re-plans the route, never asks (18 Dec)', () => {
  let st = emptyAlertState();
  // ~330 m east of the route line, same distance band to B.
  let r = evaluateFix(target, st, fix(12.005, 77.003), 0); st = r.state;
  r = evaluateFix(target, st, fix(12.006, 77.003), AWAY_HOLD_MS * 2); st = r.state;
  assert.equal(r.prompt, null, 'a detour is not "a different way"');
  assert.equal(needsReroute(target.route, fix(12.006, 77.003), null, 0), true);
  assert.equal(needsReroute(target.route, fix(12.006, 77.003), 0, REROUTE_MIN_GAP_MS - 1), false, 'at most once a minute');
  assert.equal(needsReroute(target.route, fix(12.006, 77.0005), null, 0), false, 'on the road');
  assert.equal(needsReroute(target.route, fix(12.006, 77.003, 300), null, 0), false, 'rough fix');
});

test('"I\'m safe" quiets the different-way prompt for 15 min', () => {
  let st = emptyAlertState();
  let r = evaluateFix(target, st, fix(12.01), 0); st = r.state;
  r = evaluateFix(target, st, fix(12.006), 1000); st = r.state;            // 440 m back
  r = evaluateFix(target, st, fix(12.005), 1000 + AWAY_HOLD_MS); st = r.state;
  assert.equal(r.prompt, 'deviated');
  st = acknowledgeDeviation(st, 1000 + AWAY_HOLD_MS);
  assert.equal(st.deviationSnoozeUntilMs, 1000 + AWAY_HOLD_MS + DEVIATION_SNOOZE_MS);
  r = evaluateFix(target, st, fix(11.99), 1000 + AWAY_HOLD_MS + 1000); st = r.state;
  r = evaluateFix(target, st, fix(11.98), 1000 + AWAY_HOLD_MS * 3); st = r.state;
  assert.equal(r.prompt, null, 'still snoozed');
});

test('trackAway: needs 300 m more than her closest point, for 2 min', () => {
  let a = trackAway({ minDistM: null, awaySinceMs: null }, 1000, 10, 0);
  a = trackAway(a, 1290, 10, 1000);
  assert.equal(a.awaySinceMs, null, '290 m is within the margin');
  a = trackAway(a, 1310, 10, 2000);
  assert.equal(a.awaySinceMs, 2000);
  assert.equal(trackAway(a, 1400, 10, 2000 + AWAY_HOLD_MS - 1).held, false);
  assert.equal(trackAway(a, 1400, 10, 2000 + AWAY_HOLD_MS).held, true);
  assert.equal(trackAway(a, 1400, null, 2000 + AWAY_HOLD_MS).held, false, 'unknown accuracy');
});

test('GPS jumps and rough fixes never prompt', () => {
  let st = emptyAlertState();
  let r = evaluateFix(target, st, fix(12.01), 0); st = r.state;
  // One wild reading far away, then back.
  r = evaluateFix(target, st, fix(12.0, 77.01), 10_000); st = r.state;
  r = evaluateFix(target, st, fix(12.0101), 20_000); st = r.state;
  r = evaluateFix(target, st, fix(12.0102), 20_000 + AWAY_HOLD_MS); st = r.state;
  assert.equal(r.prompt, null);
  // Poor accuracy is ignored for direction.
  r = evaluateFix(target, emptyAlertState(), fix(11.99, 77.0, 300), 0);
  assert.equal(r.prompt, null);
  assert.equal(r.state.minDistM, null);
});

test('thinRoute keeps both ends and caps the size', () => {
  const big = Array.from({ length: 1000 }, (_, i) => [12 + i / 1e4, 77] as [number, number]);
  const t = thinRoute(big, 300)!;
  assert.ok(t.length <= 301);
  assert.deepEqual(t[0], big[0]);
  assert.deepEqual(t[t.length - 1], big[999]);
  assert.equal(thinRoute(null), null);
});

test('readiness: "Only this time" shows the all-the-time fix, not blocking', () => {
  const items = readinessItems({ servicesOn: true, foreground: 'granted', precise: true, background: 'denied', notifications: 'granted', wantsBackground: true });
  const always = items.find((i) => i.key === 'always')!;
  assert.equal(always.ok, false);
  assert.equal(always.required, false);
  assert.equal(allReady(items), false);
});

test('readiness: location off / blocked / approximate', () => {
  const off = readinessItems({ servicesOn: false, foreground: 'granted', precise: true, background: 'granted', notifications: 'granted', wantsBackground: true });
  assert.equal(off.find((i) => i.key === 'location_on')!.ok, false);
  assert.equal(off.find((i) => i.key === 'location_on')!.required, true);
  const blocked = readinessItems({ servicesOn: true, foreground: 'blocked', precise: null, background: 'denied', notifications: 'denied', wantsBackground: true });
  assert.equal(blocked.find((i) => i.key === 'location_allowed')!.fixLabel, 'Settings');
  const approx = readinessItems({ servicesOn: true, foreground: 'granted', precise: false, background: 'granted', notifications: 'granted', wantsBackground: true });
  assert.equal(approx.find((i) => i.key === 'precise')!.ok, false);
  const good = readinessItems({ servicesOn: true, foreground: 'granted', precise: true, background: 'granted', notifications: 'granted', wantsBackground: true });
  assert.equal(allReady(good), true);
  // iOS / no background tracking: no all-the-time row.
  const ios = readinessItems({ servicesOn: true, foreground: 'granted', precise: null, background: 'denied', notifications: 'granted', wantsBackground: false });
  assert.equal(ios.some((i) => i.key === 'always'), false);
});

test('wiring: lock-screen text names no place; help opens the app; arrived sends reason', () => {
  const alerts = readFileSync('src/women/headOutJourneyAlerts.ts', 'utf8');
  assert.match(alerts, /identifier: ACT_HELP, buttonTitle: say\('I need help'\), options: \{ opensAppToForeground: true \}/);
  assert.match(alerts, /identifier: ACT_ARRIVED, buttonTitle: say\("I've arrived safely"\), options: \{ opensAppToForeground: false \}/);
  assert.match(alerts, /JSON\.stringify\(reason \? \{ reason, at_destination: true \} : \{\}\)/);
  assert.doesNotMatch(alerts, /destination\}|\$\{target\.|destinationLabel/);
  const bg = readFileSync('src/women/headOutBgTracking.ts', 'utf8');
  assert.match(bg, /await (withTimeout\()?onJourneyFix\(ctx\.journeyToken/);
  assert.match(bg, /clearJourneyAlertTarget\(\)/);
  const screen = readFileSync('app/women/head-out/index.tsx', 'utf8');
  assert.match(screen, /onPress=\{\(\) => \{ void endSession\('arrived'\); \}\}/);
  assert.match(screen, /closeReasonRef\.current === 'arrived'\s*\? \{ reason: 'arrived', at_destination: true \} : \{ reason: 'safe' \}/);
  const push = readFileSync('src/push.ts', 'utf8');
  // 21 Dec 2026: foreground pushes show their real text; Head Out prompts untouched.
  assert.match(push, /if \(data\.dharaJourney\) return;/);
  assert.doesNotMatch(push, /REDACTED_TITLE/);
});

test('destination: map pin turns Next on, map waits for location, save-a-place offer', () => {
  const src = readFileSync('app/women/head-out/destination.tsx', 'utf8');
  // A pin with no typed name gets "Pinned location", then the area name.
  assert.match(src, /const PIN_LABEL = 'Pinned location';/);
  assert.match(src, /return \{ \.\.\.v, label: PIN_LABEL, savedPlaceId: undefined, latitude: lat, longitude: lng \};/);
  assert.match(src, /areaNameFor\(base, authToken \?\? null, lat, lng\)/);
  assert.match(src, /const canContinue = value\.label\.trim\(\)\.length > 0;/);
  // No Delhi first: the map waits for her first fix.
  assert.match(src, /waitingForLocation=\{!live\.point && !locationTimedOut/);
  const nat = readFileSync('src/women/DestinationMapPicker.tsx', 'utf8');
  assert.match(nat, /const showLoader = waitingForLocation && !hasPin && !userLocation;/);
  assert.match(nat, /Finding your location…/);
  const live = readFileSync('src/women/useLivePosition.ts', 'utf8');
  assert.match(live, /getLastKnownPositionAsync\(/);
  // Save this place: Home / Work / nickname, saved through the existing API.
  assert.match(src, /testID=\{`headout-save-as-\$\{o\.key\}`\}/);
  assert.match(src, /testID="headout-save-as-nickname"/);
  assert.match(src, /\$\{base\}\/api\/safety\/places`, \{\s*method: 'POST'/);
});

// ── 19 Dec 2026 "the triangle" (Callistus): A -> C -> B on another road is
// fine (the route re-plans from C), only going off to D asks "Are you okay?".
// She walks from A (12.0, 77.0) towards C (11.995, 77.012) in 15 steps of
// 20 s, then on to B. Once she is 150 m off the drawn road the phone re-plans.
function walk(replanVia: (pos: [number, number]) => [number, number][]) {
  const C: [number, number] = [11.995, 77.012];
  const tgt = { ...target, route: target.route.slice() };
  let st = emptyAlertState(); let t = 0; let replanned = false;
  const prompts: string[] = [];
  const path: [number, number][] = [];
  for (let i = 0; i <= 15; i++) path.push([12.0 - 0.005 * i / 15, 77.0 + 0.012 * i / 15]);
  for (let i = 1; i <= 15; i++) path.push([C[0] + (12.02 - C[0]) * i / 15, C[1] + (77.0 - C[1]) * i / 15]);
  for (const [lat, lng] of path) {
    const r = evaluateFix(tgt, st, fix(lat, lng), t); st = r.state;
    if (r.prompt) prompts.push(r.prompt);
    if (!replanned && needsReroute(tgt.route, fix(lat, lng), null, t)) { tgt.route = replanVia([lat, lng]); replanned = true; }
    t += 20_000;
  }
  return { prompts, replanned };
}

test('triangle: A -> C -> B on the re-planned road never asks (19 Dec)', () => {
  const C: [number, number] = [11.995, 77.012];
  const r = walk((pos) => [pos, C, [12.02, 77.0]]);
  assert.equal(r.replanned, true);
  assert.deepEqual(r.prompts.filter((p) => p === 'deviated'), []);
});

test('triangle: off to D (not following even the new route) asks (19 Dec)', () => {
  // The re-planned route goes straight to B; she keeps going the other way.
  const r = walk((pos) => [pos, [12.02, 77.0]]);
  assert.equal(r.replanned, true);
  assert.ok(r.prompts.includes('deviated'));
});

test('triangle: no route drawn at all falls back to "moving away" alone', () => {
  const tgt = { ...target, route: null as unknown as [number, number][] };
  let st = emptyAlertState();
  let r = evaluateFix(tgt, st, fix(12.0), 0); st = r.state;
  r = evaluateFix(tgt, st, fix(11.995), 1000); st = r.state;
  r = evaluateFix(tgt, st, fix(11.99), 1000 + AWAY_HOLD_MS); st = r.state;
  assert.equal(r.prompt, 'deviated');
});

// ── 21 Dec 2026: the SERVER re-plans within seconds (30 m off, every 10 s).
// She is then rarely 150 m off any one route, so a re-plan itself counts as
// "left the route": going to D keeps causing re-plans and still asks; going
// A -> C -> B re-plans and then follows the new road, and never asks.
function serverWalk(towardD: boolean) {
  const C: [number, number] = [11.995, 77.012];
  const tgt = { ...target, route: target.route.slice() };
  let st = emptyAlertState(); let t = 0; let lastPlan = -1e9; let plans = 0;
  const prompts: string[] = [];
  const path: [number, number][] = [];
  for (let i = 0; i <= 60; i++) path.push([12.0 - 0.005 * i / 60, 77.0 + 0.012 * i / 60]);   // A -> C
  if (towardD) for (let i = 1; i <= 60; i++) path.push([11.995 - 0.008 * i / 60, 77.012 + 0.008 * i / 60]); // C -> D
  else for (let i = 1; i <= 60; i++) path.push([C[0] + (12.02 - C[0]) * i / 60, C[1] + (77.0 - C[1]) * i / 60]); // C -> B
  for (const [lat, lng] of path) {
    const r = evaluateFix(tgt, st, fix(lat, lng), t); st = r.state;
    if (r.prompt) prompts.push(r.prompt);
    if (distanceToPolylineMeters(lat, lng, tgt.route) > 30 && t - lastPlan >= 10_000) {
      // Google's route from here: via C while she is heading for C, else straight to B.
      tgt.route = towardD || lat > 11.9955 ? [[lat, lng], [12.02, 77.0]] : [[lat, lng], C, [12.02, 77.0]];
      if (!towardD) tgt.route = [[lat, lng], C, [12.02, 77.0]];
      lastPlan = t; plans++;
    }
    t += 5_000;
  }
  return { prompts, plans };
}

test('server re-plans: off to D still asks "Are you okay?" (21 Dec)', () => {
  const r = serverWalk(true);
  assert.ok(r.plans >= 2);
  assert.ok(r.prompts.includes('deviated'));
});

test('server re-plans: A -> C -> B never asks (21 Dec)', () => {
  const r = serverWalk(false);
  assert.deepEqual(r.prompts.filter((p) => p === 'deviated'), []);
});
