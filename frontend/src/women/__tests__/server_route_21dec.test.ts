// 21 Dec 2026 (Callistus): the phone follows the route the server re-planned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseServerRoute, withRouteVersion } from '../serverRoute';

test('route_v is added to the upload address', () => {
  assert.equal(withRouteVersion('https://x/api/journey/status/t/location', ''), 'https://x/api/journey/status/t/location?route_v=');
  assert.equal(withRouteVersion('https://x/l', '2026-12-21T07:00:00+00:00'), 'https://x/l?route_v=2026-12-21T07%3A00%3A00%2B00%3A00');
});

test('a server route in the upload answer is read', () => {
  const r = parseServerRoute({ ok: true, route: { points: [[18, 79.5], [18.01, 79.5]], distance_m: 1100, duration_s: 300,
    from_lat: 18, from_lng: 79.5, computed_at: '2026-12-21T07:00:00+00:00', source: 'server' } });
  assert.ok(r);
  assert.equal(r!.points.length, 2);
  assert.equal(r!.computedAt, '2026-12-21T07:00:00+00:00');
  assert.equal(r!.distanceM, 1100);
});

test('no route, or a broken one, is ignored', () => {
  assert.equal(parseServerRoute({ ok: true }), null);
  assert.equal(parseServerRoute(null), null);
  assert.equal(parseServerRoute({ route: { points: [[18, 79.5]], computed_at: 'x' } }), null);
  assert.equal(parseServerRoute({ route: { points: [[18, 79.5], [999, 1]], computed_at: 'x' } }), null);
});

test('screen, background task and lock-screen checks all take the server route', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const read = (p: string): string => readFileSync(join(here, p), 'utf8');
  const gps = read('../../hooks/useJourneyGPS.ts');
  assert.match(gps, /withRouteVersion\(url, routeVersionRef\.current\)/);
  assert.match(gps, /onServerRouteRef\.current\?\.\(serverRoute\)/);
  const bg = read('../headOutBgTracking.ts');
  assert.match(bg, /adoptServerRoute\(ctx\.journeyToken, sr, now\)/);
  const screen = read('../../../app/women/head-out/index.tsx');
  assert.match(screen, /onServerRoute: handleServerRoute/);
  assert.match(screen, /adoptedRouteKeyRef\.current === key/);
});
