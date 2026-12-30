// 30 Dec 2026, QA report ME-02: contacts could be read behind the PIN page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('every root Stack locks Shield screens until the PIN is done', () => {
  const s = read('../../app/_layout.tsx');
  const stacks = s.match(/<Stack [^\n]*/g);
  assert.equal(stacks.length, 3);
  for (const line of stacks) assert.match(line, /screenLayout=\{shieldScreenLayout\}/);
});

test('a locked Shield screen is not opened, by the same rule as the PIN page', () => {
  const s = read('../women/ShieldScreenLock.tsx');
  assert.match(s, /isShieldPinRoute\(path\)/);
  assert.match(s, /shieldNeedsPin\(/);
  assert.match(s, /if \(locked\) return <View[^\n]*\/>;/);
});

test('a refresh in the background does not restart the PIN page', () => {
  const s = read('../women/ShieldPinGate.tsx');
  assert.match(s, /\}, \[token, uid, startManage, mode\]\);/);
});
