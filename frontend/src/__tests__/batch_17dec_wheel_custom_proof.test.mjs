// 17 Dec 2026 batch (Callistus): time wheel lines up on the phone, Custom
// check-in time on Head Out step 3, evidence sealed with location on the
// phone + DHARA's own time. Source checks (flows need a real phone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const wheel = read('src/familyJourney/TimeWheelPicker.tsx');
const circle = read('app/women/head-out/circle.tsx');
const proof = read('src/women/evidenceProof.ts');
const locker = read('app/women/evidence-locker.tsx');
const ask = read('app/(tabs)/index.tsx');
const provider = read('src/women/EvidenceRecorderProvider.tsx');

test('wheel row and band heights are inline, so phone density scaling cannot shrink them', () => {
  assert.match(wheel, /const ROW_SIZE = \{ ?height: ITEM_H ?\}/);
  assert.match(wheel, /const BAND_SIZE = \{ ?top: PAD, height: ITEM_H ?\}/);
  const styles = wheel.slice(wheel.indexOf('StyleSheet.create'));
  const item = styles.slice(styles.indexOf('item:'), styles.indexOf('}', styles.indexOf('item:')));
  assert.doesNotMatch(item, /height/);
});

test('Head Out step 3 has a Custom chip that opens the duration wheel', () => {
  assert.match(circle, /testID="headout-circle-dur-custom"/);
  assert.match(circle, /<DurationWheelSheet/);
  assert.match(wheel, /export function DurationWheelSheet/);
  assert.match(wheel, /export function formatDuration/);
});

test('seal = file hash | phone time | location', () => {
  assert.match(proof, /return `\$\{fileHash\}\|\$\{phoneTime\}\|\$\{gpsSealText\(gps\)\}`;/);
});

test('only the seal goes to DHARA, never the location', () => {
  const send = proof.slice(proof.indexOf('export async function confirmPendingProofs'), proof.indexOf('export async function proveCapture'));
  assert.match(send, /manifest_hash: e\.sealHash/);
  assert.match(send, /gps: null/);
  assert.doesNotMatch(send, /e\.gps/);
});

test('every locker capture is sealed; code phrase recordings never ask for location', () => {
  assert.ok((locker.match(/proveInBackground\((item|parent), true\)/g) || []).length >= 3);
  assert.match(locker, /proveInBackground\(trigItem, false\)/);
  assert.match(ask, /proveCapture\(scope, item, \{ mayAskLocation: false/);
  assert.doesNotMatch(provider, /fetch\(|from '\.\/evidenceProof'/);
});

test('locker shows the DHARA time and the place line instead of "Not anchored yet"', () => {
  assert.doesNotMatch(locker, /Not anchored yet/);
  assert.match(locker, /proofLine\(manifestMap\[item\.id\]\)/);
  assert.match(locker, /maps\.google\.com\/\?q=/);
});
