/** Campus safety: every link opens something, every state has an answer, and
 *  no state shows another state's law. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CAMPUS_LETTERS } from '../campus/letters';
import { NATIONAL_NUMBERS, PAGES } from '../campus/pages';
import { draftByType } from '../drafts';
import { INDIAN_STATES } from '../indianStates';

const { states } = JSON.parse(readFileSync('src/campus/states.json', 'utf8'));
const all = JSON.stringify([PAGES, NATIONAL_NUMBERS, states]);

test('36 states and union territories; a law in 17 of them, with a source', () => {
  assert.deepEqual(Object.keys(states).sort(), INDIAN_STATES.map((x) => x.code).sort());
  const withLaw = Object.keys(states).filter((k) => states[k].law).sort();
  assert.deepEqual(withLaw, ['AP', 'AS', 'CG', 'GA', 'HP', 'HR', 'JK', 'KA', 'KL', 'LA', 'MH', 'PB', 'TG', 'TN', 'TR', 'UP', 'WB']);
  for (const k of withLaw) {
    const { law } = states[k];
    assert.ok(law.name && law.punishment.length && law.college, k);
    assert.match(law.source_url, /^https:\/\//, k);
  }
});

test("a state's facts never name another state", () => {
  for (const { code, name } of INDIAN_STATES) {
    const own = JSON.stringify({ ...states[code], law: states[code].law && { ...states[code].law, source_url: '' } });
    for (const other of INDIAN_STATES) {
      const word = other.name.split(' &')[0].replace(' (NCT)', '');
      if (other.code === code || name.includes(word)) continue;
      if (code === 'LA' && other.code === 'JK') continue; // Ladakh uses the Jammu and Kashmir Act
      assert.ok(!own.includes(word), `${name} names ${word}`);
    }
  }
});

test('every button opens a page that exists', () => {
  for (const [key, page] of Object.entries(PAGES)) {
    for (const b of page.blocks) {
      const targets = b.t === 'go' ? [b.to] : b.t === 'steps' || b.t === 'facts' ? b.items.map((i) => i.to) : [];
      for (const to of targets) {
        if (!to) continue;
        const [, root, last] = to.split('/');
        if (root === 'campus-safety') assert.ok(PAGES[last], `${key} -> ${to}`);
        else if (root === 'drafts') assert.ok(draftByType(last), `${key} -> ${to}`);
        else assert.ok(existsSync(`app/${root}`), `${key} -> ${to}`);
      }
    }
  }
});

test('nothing unproven: no closed number, no fine the rules do not list', () => {
  assert.doesNotMatch(all, /1800-?111-?656|25,000 to|1 lakh|central ragging law/i);
  assert.deepEqual(NATIONAL_NUMBERS.find((n) => n.number === '181')?.notIn, ['WB']);
});

test('the letters use every answer and carry no app name', () => {
  for (const d of CAMPUS_LETTERS) {
    const letter = d.build(Object.fromEntries(d.fields.map((f) => [f.key, `ans-${f.key}`])));
    for (const f of d.fields) assert.ok(letter.includes(`ans-${f.key}`), `${d.type} ${f.key}`);
    for (const t of [letter, d.build({})]) assert.doesNotMatch(t, /dhara|undefined|null/i);
  }
  assert.ok(CAMPUS_LETTERS.find((d) => d.type === 'campus_harassment')?.keepOffDevice);
});

test('Campus safety is open on Home and in Women\'s Shield; campus security stays off', () => {
  const home = readFileSync('app/(tabs)/home.tsx', 'utf8'), shield = readFileSync('app/women-shield.tsx', 'utf8');
  assert.match(home, /key: 'j\.campus'.*route: '\/campus-safety'/);
  assert.match(shield, /router\.push\('\/campus-safety'\)/);
  assert.match(shield, /\{CAMPUS_SECURITY_ENABLED && \(/);
  assert.doesNotMatch(readFileSync('eas.json', 'utf8'), /EXPO_PUBLIC_CAMPUS_LAYER/);
});
