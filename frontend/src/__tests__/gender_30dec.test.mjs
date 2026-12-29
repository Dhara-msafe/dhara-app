// 30 Dec 2026 (Callistus): gender is asked near the top of Create account, with
// the choices on India's own forms, and Home follows it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GENDER_OPTIONS } from '../profileCompletion.ts';
import { shieldOnHome } from '../shieldFirst.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the five choices, the same on the app and the server', () => {
  const values = GENDER_OPTIONS.map((o) => o.value);
  assert.deepEqual(values, ['female', 'male', 'transgender', 'other', 'prefer_not_to_say']);
  const server = read('../../../backend/services/profile_fields.py').match(/GENDER_VALUES = frozenset\(\{([^}]*)\}/)[1];
  assert.deepEqual([...server.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort(), [...values].sort());
});

test('gender comes right after the name on Create account', () => {
  const s = read('../../app/signup.tsx');
  assert.ok(s.indexOf('signup-name-input') < s.indexOf('signup-gender-') && s.indexOf('signup-gender-') < s.indexOf('signup-email-input'));
});

test("Women's Shield leaves Home only for a man who did not choose it", () => {
  assert.equal(shieldOnHome({ gender: 'male' }), false);
  assert.equal(shieldOnHome({ gender: 'male' }, ['women']), true);
  for (const gender of ['female', 'transgender', 'other', 'prefer_not_to_say', null]) assert.equal(shieldOnHome({ gender }), true);
  assert.equal(shieldOnHome(null), true);
});
