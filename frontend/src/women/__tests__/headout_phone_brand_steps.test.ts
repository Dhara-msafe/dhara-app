/**
 * Head Out phone-brand steps (19 Dec 2026).
 *  node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *    --test src/women/__tests__/headout_phone_brand_steps.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandFor, brandStepsDone, boldParts, withoutBatteryStep } from '../phoneBrandSteps';
import { readinessItems, popupCopy, type ReadinessSnapshot } from '../locationReadiness';

test('brand from the phone: names she knows', () => {
  assert.equal(brandFor('vivo', 'vivo')?.key, 'vivo');
  assert.equal(brandFor('vivo', 'iQOO')?.name, 'iQOO');
  assert.equal(brandFor('Xiaomi', 'Redmi')?.name, 'Redmi');
  assert.equal(brandFor('Xiaomi', 'POCO')?.name, 'POCO');
  assert.equal(brandFor('OPPO', 'OPPO')?.key, 'oppo');
  assert.equal(brandFor('realme', 'realme')?.key, 'realme');
  assert.equal(brandFor('OnePlus', 'OnePlus')?.key, 'oneplus');
  assert.equal(brandFor('samsung', 'samsung')?.key, 'samsung');
  assert.equal(brandFor('TECNO MOBILE LIMITED', 'TECNO')?.key, 'tecno');
  assert.equal(brandFor('INFINIX MOBILITY LIMITED', 'Infinix')?.name, 'Infinix');
  assert.equal(brandFor('HONOR', 'HONOR')?.key, 'honor');
  // Stock Android: nothing extra to ask.
  assert.equal(brandFor('Google', 'google'), null);
  assert.equal(brandFor('motorola', 'motorola'), null);
  assert.equal(brandFor('Nothing', 'Nothing'), null);
  assert.equal(brandFor(null, null), null);
});

test('every guide has exact names, a search word and 2-3 steps', () => {
  for (const m of ['vivo', 'OPPO', 'realme', 'OnePlus', 'samsung', 'Xiaomi', 'TECNO', 'HONOR']) {
    const g = brandFor(m, m)!;
    assert.ok(g.steps.length >= 2 && g.steps.length <= 3, m);
    assert.ok(g.searchWord.length > 2, m);
    for (const s of g.steps) assert.ok(s.includes('**'), `${m}: step names should be bold`);
  }
});

test('asked again after a phone software update or on a new brand', () => {
  const g = brandFor('Xiaomi', 'Redmi');
  assert.equal(brandStepsDone({ brand: 'xiaomi', build: 'A' }, g, 'A'), true);
  assert.equal(brandStepsDone({ brand: 'xiaomi', build: 'A' }, g, 'B'), false);
  assert.equal(brandStepsDone({ brand: 'vivo', build: 'A' }, g, 'A'), false);
  assert.equal(brandStepsDone(null, g, 'A'), false);
  assert.equal(brandStepsDone(null, null, 'A'), true);
});

test('bold parts', () => {
  assert.deepEqual(boldParts('Tap **"Allow"** now'), [
    { text: 'Tap ', bold: false }, { text: '"Allow"', bold: true }, { text: ' now', bold: false },
  ]);
});

const base: ReadinessSnapshot = {
  servicesOn: true, foreground: 'granted', precise: true, background: 'granted',
  notifications: 'granted', wantsBackground: true, batteryOptimized: false,
};

test('readiness: brand line only for brands that need it, until ticked', () => {
  assert.equal(readinessItems(base).some((i) => i.key === 'brand'), false);
  const vivo = { ...base, brandGuide: brandFor('vivo', 'vivo'), brandDone: false };
  const item = readinessItems(vivo).find((i) => i.key === 'brand')!;
  assert.equal(item.ok, false);
  assert.equal(item.required, false);
  const copy = popupCopy(item, vivo, 'android');
  assert.equal(copy.title, 'Your vivo phone needs 3 more settings');
  assert.match(copy.hint!, /type: background power/);
  assert.equal(readinessItems({ ...vivo, brandDone: true }).some((i) => i.key === 'brand'), false);
  // No background tracking (e.g. iPhone): never asked.
  assert.equal(readinessItems({ ...vivo, wantsBackground: false }).some((i) => i.key === 'brand'), false);
});

test('battery already allowed at first opening: that step is not asked again', () => {
  const left = (m: string) => withoutBatteryStep(brandFor(m, m)!).steps.length;
  assert.deepEqual([left('vivo'), left('samsung'), left('TECNO'), left('OPPO')], [2, 2, 1, 3]);
  const tecno = { ...base, brandGuide: withoutBatteryStep(brandFor('TECNO', 'TECNO')!), brandDone: false };
  assert.equal(popupCopy(readinessItems(tecno).find((i) => i.key === 'brand')!, tecno, 'android').title, 'Tecno phone settings');
});
