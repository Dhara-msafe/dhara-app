// 1 Jan 2027: on All help, every feature that does not work yet sits in the Coming soon section.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { comingSoonFor } from '../preview/comingSoon.ts';
import { openToUnder18 } from '../under18Routes.ts';
import { PROFILE_GUARD_SKIP } from '../profileCompletion.ts';
import { helpWordsMatch } from '../helpSearch.ts';

const page = readFileSync('app/all-help.tsx', 'utf8');
const routes = [...page.matchAll(/route: '([^']+)'/g)].map((m) => m[1]);

test('the same cards are Coming soon on phones and on the web', () => {
  const soon = (web) => routes.filter((r) => comingSoonFor(r, web));
  assert.deepEqual(soon(false), ['/children', '/(tabs)/lookup', '/action-plan']);
  assert.deepEqual(soon(true), soon(false));
  assert.match(page, /all\.land[^\n]*soon: true/);
});

test('Coming soon cards are taken out of their group and never say New', () => {
  assert.match(page, /g\.cards\.filter\(x => !isSoon\(x\) && fits\(x\)\)/);
  const section = page.slice(page.indexOf('testID="all-help-soon"'), page.indexOf('{askToo && <View'));
  assert.ok(section.length > 100);
  assert.doesNotMatch(section, /isNew|newBadge/);
});

test('Children keeps 112 and 1098, on the card and one tap away, for everyone', () => {
  assert.match(page, /Call Childline 1098 or 112[^\n]*route: '\/children'[^\n]*keepSub: true/);
  assert.deepEqual(comingSoonFor('/children', false).calls.map((x) => x.number), ['112', '1098']);
  assert.ok(existsSync('app/children/index.tsx'));
  assert.equal(openToUnder18('children'), true);
  assert.ok(PROFILE_GUARD_SKIP.has('children'));
  assert.match(readFileSync('app/_layout.tsx', 'utf8'), /segments\[0\] === 'children'/);
});

test('searching still finds the Coming soon cards, and landlord is not land', () => {
  assert.ok(helpWordsMatch('/action-plan', 'bail'));
  assert.ok(helpWordsMatch('/(tabs)/lookup', 'court case'));
  assert.ok(!helpWordsMatch('land', 'landlord'));
});

test('the Missing person card does not promise a poster, which is not built', () => {
  assert.doesNotMatch(readFileSync('src/ui18n.ts', 'utf8').match(/'all\.missing\.sub':.*/)[0], /poster/i);
});
