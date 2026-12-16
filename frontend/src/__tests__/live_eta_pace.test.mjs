// Live arrival time from her real pace (7 Dec 2026, owner's pick "option 1").
// etaWithPace is pure; it is loaded from liveTracking.ts with React and the
// map helper replaced, so this runs in plain node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
let src = readFileSync(join(here, '..', 'women', 'liveTracking.ts'), 'utf8');
src = src
  .replace(/import \{[^}]*\} from 'react';/, 'const useEffect = () => {}, useMemo = (f) => f(), useRef = (v) => ({ current: v }), useState = (v) => [v, () => {}];')
  .replace(/import \{ Platform \} from 'react-native';/, "const Platform = { OS: 'web' };")
  .replace(/import \{ haversineMeters \} from '@\/src\/utils\/mapValidation';/,
    'const haversineMeters = (a1, o1, a2, o2) => { const R = 6371000, r = (d) => d * Math.PI / 180; const h = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };');
const dir = mkdtempSync(join(tmpdir(), 'eta-'));
const file = join(dir, 'liveTracking.ts');
writeFileSync(file, src);
const { etaWithPace, PACE_MIN_SPAN_MS } = await import(file);

// Plan: 6,000 m straight line in 20 min => 5 m/s toward the destination.
const plannedSpeed = 5;
const track = (speed, mins, startD = 6000) => {
  const out = [];
  for (let s = 0; s <= mins * 60; s += 10) out.push({ t: s * 1000, d: Math.max(0, startD - speed * s) });
  return out;
};

test('too little history: the route estimate is used as is', () => {
  const s = [{ t: 0, d: 6000 }, { t: PACE_MIN_SPAN_MS - 1000, d: 5600 }];
  assert.equal(etaWithPace(1000, plannedSpeed, s), 1000);
});

test('moving at the planned pace: about the plan', () => {
  const s = track(5, 4);                      // 4 min at plan pace, 4,800 m left
  const plan = 4800 / 5;                      // 960 s
  const eta = etaWithPace(plan, plannedSpeed, s);
  assert.ok(Math.abs(eta - plan) < 5, `got ${eta}`);
});

test('stuck at a signal: the time goes up', () => {
  const s = [...track(5, 1), ...track(0, 3, 5700).map(p => ({ t: p.t + 60_000, d: p.d }))];
  const plan = 5700 / 5;
  const eta = etaWithPace(plan, plannedSpeed, s);
  assert.ok(eta > plan * 1.3, `expected well above ${plan}, got ${eta}`);
});

test('faster than planned: the time comes down', () => {
  const s = track(9, 4);                      // 9 m/s
  const left = s[s.length - 1].d;
  const plan = left / 5;
  const eta = etaWithPace(plan, plannedSpeed, s);
  assert.ok(eta < plan * 0.85, `expected below ${plan}, got ${eta}`);
});

test('never absurd: kept between half and three times the plan', () => {
  const stopped = track(0, 5);
  assert.ok(etaWithPace(600, plannedSpeed, stopped) <= 1800);
  const rocket = track(200, 3, 200000);
  assert.ok(etaWithPace(600, plannedSpeed, rocket) >= 300);
});
