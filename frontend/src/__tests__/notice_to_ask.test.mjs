import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handToAsk, noticeQuestion, takeForAsk } from '../chat/noticeQuestion.ts';
import { comingSoonFor } from '../preview/comingSoon.ts';

test('the notice, its dates and a question go to Ask', () => {
  const q = noticeQuestion({ summary: 'Your landlord wants you to leave.', material_facts: { date_of_issue: '10-12-2026', deadline: '15 days' } }, 'en');
  assert.equal(q, 'Your landlord wants you to leave. (10-12-2026, 15 days)\n\nWhat are my rights here, and what should I do now?');
  assert.match(noticeQuestion({ summary: 'x'.repeat(5000) }, 'hi'), /…\n\nइसमें/);
  assert.match(noticeQuestion({ summary: 'x' }, 'ur'), /What are my rights/);
});

test('Ask gets the question once', () => {
  handToAsk('q');
  assert.equal(takeForAsk(), 'q');
  assert.equal(takeForAsk(), null);
});

test('the engine is open on the web, the scanner still says Coming soon', () => {
  for (const path of ['/engine', '/drafts', '/drafts/history', '/fir-draft', '/missing']) assert.equal(comingSoonFor(path, true), null, path);
  for (const path of ['/scan', '/scan/abc']) assert.equal(comingSoonFor(path, true)?.title, 'Scan a notice', path);
  // No paid plan is announced: /upgrade goes to Home instead of "Coming soon".
  assert.equal(comingSoonFor('/upgrade', true), null);
});

test('Scan a notice says only Coming soon on phones too (owner, 28 Dec 2026)', () => {
  // Phone builds leave the web preview gate off (enabled = false).
  for (const path of ['/scan', '/scan/abc']) {
    const e = comingSoonFor(path, false);
    assert.equal(e?.title, 'Scan a notice', path);
    assert.equal(e?.reason, '', 'the page itself says Coming soon; no hint that it already works');
  }
  // Everything else stays as it was on phones.
  for (const path of ['/engine', '/fir-draft', '/notetaker', '/forgot-password', '/home']) assert.equal(comingSoonFor(path, false), null, path);
});

test('Action plan and Court lookup say Coming soon on phones too (29 Dec 2026)', () => {
  for (const path of ['/action-plan', '/action-plan?topic=rent', '/lookup', '/(tabs)/lookup']) {
    assert.ok(comingSoonFor(path, false), path);
  }
  // Action plan is reached by people in trouble: its page keeps a 112 button.
  assert.equal(comingSoonFor('/action-plan', false).danger, true);
});
