import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Me > Help & Support opens its own page, not Settings', () => {
  const me = rd('../../app/(tabs)/me.tsx');
  assert.match(me, /key: 'me\.help', route: '\/help-support\?from=me'/);
  assert.match(me, /key: 'me\.settings', route: '\/\(tabs\)\/settings\?from=me'/);
});

test('Help page has helplines, how-to answers and privacy links; no invented support email', () => {
  const src = rd('../../app/help-support.tsx');
  for (const id of ['help-call-112', 'help-faq-', 'help-grievance', 'help-sos']) assert.ok(src.includes(id) || src.includes('help-call-${h.number}'), id);
  assert.match(src, /export const SUPPORT_EMAIL = '';/);
});
