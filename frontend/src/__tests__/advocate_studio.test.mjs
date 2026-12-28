/**
 * Advocate Studio: the gate, the routes, and how dates are typed.
 * Run with: node --experimental-strip-types --test src/__tests__/advocate_studio.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromIso, longDate, toIso, todayIso } from '../studio/dates.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');

test('dates are typed day first, and dates that do not exist are refused', () => {
  assert.equal(toIso('15/11/2026'), '2026-11-15');
  assert.equal(toIso(' 5-1-2027 '), '2027-01-05');
  assert.equal(toIso('29/02/2028'), '2028-02-29');
  for (const bad of ['31/02/2026', '29/02/2027', '11/15/2026', '2026-11-15', '15/11/26', '', 'soon']) assert.equal(toIso(bad), null, bad);
});

test('stored dates are shown the Indian way', () => {
  assert.equal(fromIso('2026-11-05'), '05/11/2026');
  assert.equal(longDate('2026-11-05T10:00:00Z'), '5 November 2026');
  assert.equal(longDate(null), '');
  assert.equal(todayIso(new Date(2026, 0, 9)), '2026-01-09');
});

test('every studio screen is behind the build flag and the advocate profile (B-97, B-121)', () => {
  assert.match(read('app', 'advocate-studio', '_layout.tsx'), /<AdvocateOnly>\s*<Stack/);
  const ui = read('src', 'studio', 'ui.tsx');
  assert.match(ui, /if \(!ADVOCATE_MODE_ENABLED\) return <Redirect href="\/\(tabs\)\/home" \/>;/);
  assert.match(ui, /if \(advocateGate\.status === 'none'\) return <Redirect href="\/\(tabs\)\/home" \/>;/);
  assert.match(ui, /if \(advocateGate\.status === 'loading'\) return null;/);
});

test('every section named in the app has a screen', () => {
  const route = read('app', 'advocate-studio', 'matter', '[id]', '[section].tsx');
  for (const file of readdirSync(join(ROOT, 'src', 'studio', 'sections'))) {
    assert.ok(route.includes(`sections/${file.replace('.tsx', '')}'`), `${file} is not on the route`);
  }
});

test('every step but the history offers attaching, and text boxes offer the microphone', () => {
  const route = read('app', 'advocate-studio', 'matter', '[id]', '[section].tsx');
  assert.match(route, /section !== 'documents' && section !== 'history' \? <AttachCard/);
  assert.match(read('src', 'studio', 'sections', 'Documents.tsx'), /<AttachPanel ctx=\{ctx\} section="documents"/);
  assert.match(read('src', 'studio', 'ui.tsx'), /speakable \? <MicButton/);
  // A box made without Field would have no microphone.
  for (const file of readdirSync(join(ROOT, 'src', 'studio', 'sections'))) {
    assert.doesNotMatch(read('src', 'studio', 'sections', file), /<TextInput/, file);
  }
});
