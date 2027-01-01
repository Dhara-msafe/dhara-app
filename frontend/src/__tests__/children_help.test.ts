/** Children: the card opens its own page, every link opens something, no state
 *  shows a blank, and nothing we could not confirm is on screen. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { comingSoonFor } from '../preview/comingSoon';
import { CHILD_PAGES, FIRST_CALL, FREE_LEGAL, STATE_HELP, forChild, forState } from '../children/pages';
import { INDIAN_STATES } from '../indianStates';

const read = (p: string) => readFileSync(p, 'utf8');
const { states } = JSON.parse(read('src/children/states.json'));
const main = read('app/children/index.tsx');
const all = JSON.stringify([CHILD_PAGES, FIRST_CALL, FREE_LEGAL, STATE_HELP, states]);
const items = Object.values(CHILD_PAGES).flatMap((p) => p.blocks).flatMap((b) => (b.t === 'steps' || b.t === 'facts' ? b.items : []));

test('the Children card on All help opens the Children page, without sign-in', () => {
  assert.match(read('app/all-help.tsx'), /tr\('all\.children', lang\).*route: '\/children'/);
  assert.match(read('app/_layout.tsx'), /segments\[0\] === 'children'/);
  assert.match(read('src/profileCompletion.ts'), /'children'/);
  assert.match(read('app/under-18.tsx'), /\/children\/under-18/);
});

test('every button opens a page that exists', () => {
  const to = [
    ...items.map((i) => i.to),
    ...Object.values(CHILD_PAGES).flatMap((p) => p.blocks).map((b) => (b.t === 'go' ? b.to : undefined)),
    ...[...main.matchAll(/page: '([\w-]+)'/g)].map((m) => `/children/${m[1]}`),
  ].filter(Boolean) as string[];
  assert.ok(to.length > 15);
  for (const t of to) {
    const [, root, last] = t.split('?')[0].split('/');
    assert.ok(root === 'children' ? CHILD_PAGES[last] : existsSync(`app/${root}`) || existsSync(`app/${root}.tsx`), t);
  }
  for (const i of items) if (i.url) assert.match(i.url, /^https:\/\/([\w-]+\.)*gov\.in(\/|$)/, i.title);
});

test('every topic page starts with 112; a number that can be called is also written out', () => {
  for (const [key, p] of Object.entries(CHILD_PAGES)) {
    assert.ok(p.blocks.slice(0, 2).some((b) => b.t === 'emergency'), key);
  }
  for (const i of [...items, FIRST_CALL, FREE_LEGAL]) if (i.call && i.call !== '112') assert.ok(`${i.title} ${i.detail}`.includes(i.call), i.title);
});

test('states: only confirmed numbers, and the two different marriage laws', () => {
  const codes = INDIAN_STATES.map((x) => x.code);
  for (const k of Object.keys(states)) assert.ok(codes.includes(k), k);
  const has = (f: string) => Object.keys(states).filter((k) => states[k][f]).sort();
  assert.deepEqual(has('commission'), ['GA', 'KA', 'KL', 'MH', 'ML', 'UK', 'WB']);
  assert.deepEqual(has('form_url'), ['JK', 'LA']);
  assert.deepEqual(has('marriage'), ['HR', 'KA']);
  // The district list and the national commission are outside every condition.
  assert.match(main, /<Row \{\.\.\.STATE_HELP\.district\}/);
  assert.match(main, /<Row \{\.\.\.STATE_HELP\.national\}/);
});

test('law points that need their limits', () => {
  assert.match(states.KA.marriage, /on or after 3 March 2018/);
  assert.match(states.HR.marriage, /2022.*earlier one/);
  assert.match(JSON.stringify(CHILD_PAGES.marriage), /fined but not jailed, except in Karnataka/);
  assert.match(JSON.stringify(CHILD_PAGES.school), /aged 6 to 14/);
});

test('a child coming from "Are you under 18?" is never led to drafting, Ask or an account', () => {
  const links = CHILD_PAGES['under-18'].blocks.flatMap((b) => (b.t === 'facts' ? b.items : [])).map((i) => i.to).filter(Boolean) as string[];
  assert.ok(links.length >= 5);
  for (const t of links) {
    assert.match(t, /^\/children\/[\w-]+\?me=1$/);
    const seen = forChild(CHILD_PAGES[t.split('?')[0].split('/')[2]].blocks);
    assert.doesNotMatch(JSON.stringify(seen), /"to":/, t);
  }
});

test('181 is left out for West Bengal only', () => {
  const shown = (code: string | null) => JSON.stringify(CHILD_PAGES.hurt.blocks.map((b) => forState(b, code))).includes('"181"');
  assert.deepEqual([shown('WB'), shown('TG'), shown(null)], [false, true, true]);
});

test('nothing we could not confirm, no promise, nothing on religion', () => {
  assert.doesNotMatch(all, /pencil|8448440632|4,000|religio|personal law|within \d+ minutes|will (?:arrive|reach|be saved|go to jail)|guarantee|until he is/i);
  assert.match(JSON.stringify(CHILD_PAGES['sexual-abuse']), /1098 alone is not enough/);
  assert.doesNotMatch(JSON.stringify(CHILD_PAGES.school), /jail|teacher/i);
});

test('until a lawyer has read the wording, every Children page says Coming soon and keeps 112 and 1098', () => {
  for (const r of ['/children', '/children/hurt', '/children/under-18']) {
    const e = comingSoonFor(r, false);
    assert.ok(e?.danger && e.reason.includes('1098'), r);
  }
  assert.match(read('app/under-18.tsx'), /!comingSoonFor\('\/children'\) && <Row testID="under18-children"/);
});
