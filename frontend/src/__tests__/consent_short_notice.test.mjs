// 30 Dec 2026: the privacy page shows four main points and five rows that open.
// Nothing may go missing in any language the app offers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const strings = read('src/consentStrings.ts');
const all = JSON.parse(strings.slice(strings.indexOf('= {\n', strings.indexOf('export const consentStrings:')) + 2).split('\n};')[0] + '\n}');
const screen = read('app/consent.tsx');
const LANGS = ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks'];

test('every offered language has the whole notice', () => {
  assert.deepEqual(Object.keys(all).sort(), [...LANGS].sort());
  for (const [code, l] of Object.entries(all)) {
    assert.deepEqual(Object.keys(l), Object.keys(all.en), code);
    assert.deepEqual([l.points.length, l.collect_items.length, l.who_items.length, l.not_do_items.length], [4, 11, 5, 3], code);
    for (const item of [...l.collect_items, ...l.who_items]) assert.equal(item.split(' - ').length, 2, `${code}: ${item}`);
    for (const token of ['{{GRIEVANCE_OFFICER_NAME}}', '{{GRIEVANCE_EMAIL}}', '48', '30']) assert.ok(l.grievance.includes(token), `${code} ${token}`);
    assert.doesNotMatch(JSON.stringify(l).replace(/\{\{[A-Z_]+\}\}/g, ''), /[{}]\w*[{}]|\{[A-Z]+\}/, `${code} has an unfilled token`);
    if (code !== 'en') for (const [k, v] of Object.entries(l)) assert.notDeepEqual(v, all.en[k], `${code}.${k} is still English`);
  }
});

test('the notice names what the app really uses', () => {
  const en = JSON.stringify(all.en);
  for (const word of ['date of birth', 'gender', 'location', 'WhatsApp', 'AI service', '30 days']) assert.ok(en.includes(word), word);
  assert.doesNotMatch(en, /Payment details|anonymous usage/);
});

test('screen: points, five closed rows, one terms link, no updates switch', () => {
  assert.match(screen, /<ConsentPoints points=\{strings\.points\} \/>/);
  for (const id of ['collect', 'who', 'never', 'storage', 'rights']) assert.ok(screen.includes(`{ id: '${id}', heading:`), id);
  assert.equal((screen.match(/onPress=\{\(\) => setShowTerms\(true\)\}/g) || []).length, 1);
  assert.doesNotMatch(screen, /consent-updates-switch/);
  // An earlier updates choice is still sent back unchanged.
  assert.match(screen, /body: JSON\.stringify\(\{ analytics, updates, review \}\)/);
  const rows = read('src/components/ConsentNoticeRows.tsx');
  assert.match(rows, /useState<Record<string, boolean>>\(\{\}\)/);
  assert.match(rows, /aria-expanded=\{isOpen\} accessibilityState=\{\{ expanded: isOpen \}\}/);
});
