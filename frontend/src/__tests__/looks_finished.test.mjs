// 29 Dec 2026 (owner): nothing on screen may read as work in progress, except "Coming soon".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { guideTopicFor, shownPoints } from '../rightsTopics.ts';
import { COMING_SOON } from '../preview/comingSoon.ts';

const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === '__tests__') return [];
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
});
const code = (p) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('no screen says it is unfinished or still under review', () => {
  const bad = /Pending legal and implementation|pending advocate review|being reviewed by an advocate|full app build|in this build|We're building this|isn't ready yet|to our own servers|security hygiene/i;
  const hits = [...files('app'), ...files('src')].filter((p) => bad.test(code(p)));
  assert.deepEqual(hits, []);
});

test("Women's Shield rights tiles, All help and Ask do not lead to a Coming soon page by surprise", () => {
  assert.doesNotMatch(code('app/women-shield.tsx'), /action-plan/);
  assert.doesNotMatch(code('src/chat/messageUtils.ts'), /action-plan/);
  for (const r of ['consumer_notice', 'deposit_refund', 'unpaid_salary']) assert.match(code('app/all-help.tsx'), new RegExp(`/drafts/${r}`));
});

test('Coming soon pages never explain why', () => {
  for (const e of COMING_SOON) assert.doesNotMatch(e.reason, /being|set up|moved|prepared|server/i, e.title);
});

test('the officer card falls back to the Rights tab topic, with the held lines left out', () => {
  assert.equal(guideTopicFor('police_wont_file'), 'fir');
  assert.equal(guideTopicFor('stalking_online_abuse'), null);
  assert.deepEqual(shownPoints({ id: 'fir', points: ['a', 'b', 'c', 'd'] }), ['a', 'd']);
  assert.match(code('app/women/officer-card.tsx'), /useRightsGuide\(/);
});
