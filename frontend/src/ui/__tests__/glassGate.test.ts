import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The rule is pure; lift it out of the module so the test needs no phone APIs.
const src = readFileSync(new URL('../glassGate.ts', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function glassLevelFor'), src.indexOf('function readOverride'));
const js = body.replace('export function glassLevelFor(s: GlassSignals): GlassLevel', 'function glassLevelFor(s)');
// eslint-disable-next-line no-new-func
const glassLevelFor = new Function(`${js}; return glassLevelFor;`)() as (s: any) => string;

test('a capable phone gets full glass', () => {
  assert.equal(glassLevelFor({ platform: 'ios', memoryGb: 6, yearClass: 2022 }), 'full');
  assert.equal(glassLevelFor({ platform: 'android', memoryGb: 8, yearClass: 2022, androidApi: 34 }), 'full');
  assert.equal(glassLevelFor({ platform: 'web', memoryGb: 8, cores: 8, supportsBackdropBlur: true }), 'full');
});

test('low memory, old Android or an old class of phone gets the light look', () => {
  assert.equal(glassLevelFor({ platform: 'android', memoryGb: 3, androidApi: 33 }), 'lite');
  assert.equal(glassLevelFor({ platform: 'android', memoryGb: 6, androidApi: 29 }), 'lite');
  assert.equal(glassLevelFor({ platform: 'android', memoryGb: 6, androidApi: 33, yearClass: 2016 }), 'lite');
  assert.equal(glassLevelFor({ platform: 'web', memoryGb: 2, supportsBackdropBlur: true }), 'lite');
  assert.equal(glassLevelFor({ platform: 'web', supportsBackdropBlur: false }), 'lite');
});

test('reduce motion, reduce transparency and battery saver win over a strong phone', () => {
  for (const k of ['reduceMotion', 'reduceTransparency', 'lowPower']) {
    assert.equal(glassLevelFor({ platform: 'ios', memoryGb: 8, [k]: true }), 'lite');
  }
});

test('unknown phones default to full, and a tester override always wins', () => {
  assert.equal(glassLevelFor({ platform: 'web' }), 'full');
  assert.equal(glassLevelFor({ platform: 'android', memoryGb: 2, override: 'full' }), 'full');
  assert.equal(glassLevelFor({ platform: 'ios', memoryGb: 8, override: 'lite' }), 'lite');
});

test('the gate never calls the server', () => {
  assert.ok(!/fetch\(|API_BASE|axios/.test(src));
});
