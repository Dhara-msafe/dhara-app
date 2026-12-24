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

test('the engine and the scanner are open on the web', () => {
  for (const path of ['/engine', '/scan', '/scan/abc', '/drafts', '/fir-draft', '/missing']) assert.equal(comingSoonFor(path, true), null, path);
  assert.ok(comingSoonFor('/upgrade', true));
});
