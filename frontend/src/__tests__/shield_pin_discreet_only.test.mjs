// 17 Dec 2026 (Callistus): the Women's Shield PIN is set once, then asked ONLY
// to come back out of Discreet mode (Hide), once. Not on every Shield screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shieldNeedsPin } from '../women/shieldPinRule.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('PIN already set + Discreet mode off: never asked on Shield screens', () => {
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: false, pinKnown: true }), false);
});
test('Discreet mode on: asked on a Shield screen', () => {
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: true, pinKnown: true }), true);
});
test('first time (no PIN known yet): asked so it can be set', () => {
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: false, pinKnown: false }), true);
});
test('never asked off the Shield', () => {
  assert.equal(shieldNeedsPin({ onShieldScreen: false, discreetOn: true, pinKnown: false }), false);
});

test('gate: no 5-minute timer, no lock on background; right PIN ends Discreet mode', () => {
  const g = read('../women/ShieldPinGate.tsx');
  assert.doesNotMatch(g, /touchShieldUnlock|AppState\.addEventListener/);
  assert.match(g, /shieldNeedsPin\(/);
  assert.match(g, /setShieldHiddenOnHome\(false\)/);
  assert.match(g, /mode === 'setup' && st\.has_pin\) \{ done\.current\(\); return; \}/);
});

test('Discreet mode is remembered on the phone per account until the PIN clears it', () => {
  const d = read('../women/discreetHome.ts');
  assert.match(d, /dhara_shield_discreet_v1_/);
  assert.match(d, /export async function loadShieldHidden/);
  const hub = read('../../app/women-shield.tsx');
  assert.doesNotMatch(hub, /useEffect\(\(\) => \{\n    setShieldHiddenOnHome\(false\);/);
  const home = read('../../app/(tabs)/home.tsx');
  assert.match(home, /onPress=\{\(\) => router\.push\('\/women-shield'\)\}\n\s*testID="home-show-all-tools"/);
});
