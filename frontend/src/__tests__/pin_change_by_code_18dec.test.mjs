// 18 Dec 2026 (Callistus): Change PIN goes by a 6-digit code (email + WhatsApp),
// same as Forgot PIN, for the Women's Shield PIN and the locker PIN; the locker
// can switch to the Women's Shield PIN from "Your locker PIN".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shieldNeedsPin } from '../women/shieldPinRule.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Shield: Change PIN sends a code, no current PIN', () => {
  const s = read('src/women/ShieldPinGate.tsx');
  assert.match(s, /testID="shield-pin-change"[^\n]*setWhy\('change'\); go\('send'\)/);
  assert.match(s, /testID="shield-pin-reset"[^\n]*setWhy\('forgot'\); go\('send'\)/);
  assert.doesNotMatch(s, /You'll need your current PIN/);
  assert.match(s, /why === 'change' \? 'Change your PIN' : 'Reset your PIN'/);
});

test('Locker: Change PIN sends a code; Use my Women\'s Shield PIN in Your locker PIN', () => {
  const s = read('src/women/LockerPinGate.tsx');
  assert.match(s, /testID="evidence-pin-change"[^\n]*setWhy\('change'\); go\('send'\)/);
  assert.match(s, /testID="evidence-pin-use-shield"/);
  assert.match(s, /shieldFromManage\.current = true; go\('shield'\)/);
  assert.doesNotMatch(s, /You'll need your current PIN/);
});

test('Shield PIN asked only to set it once and to leave Discreet mode', () => {
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: false, pinKnown: true }), false);
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: true, pinKnown: true }), true);
  assert.equal(shieldNeedsPin({ onShieldScreen: true, discreetOn: false, pinKnown: false }), true);
  assert.equal(shieldNeedsPin({ onShieldScreen: false, discreetOn: true, pinKnown: true }), false);
});
