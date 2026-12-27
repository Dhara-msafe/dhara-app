/** The app says "draft" on the screen; the paper the person signs and hands in does not. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRAFT_LINE } from '../draftNote';
import { DRAFTS } from '../drafts';
import { letterHtml } from '../letterHtml';
import { complaintHtml, spLetterHtml } from '../missing/letter';
import { sayer, WORDS } from '../missing/words';

const read = (path: string) => readFileSync(`${import.meta.dirname}/../../${path}`, 'utf8');
const NOTE = /draft|ड्राफ़्ट|मसुदा|government document/i;

test('no printed letter carries a draft note', () => {
  for (const d of DRAFTS) assert.doesNotMatch(letterHtml(d.title, d.build({})), NOTE, d.type);
  for (const lang of ['en', 'hi', 'mr'] as const) {
    const input = { answers: { missing_name: 'Test' }, lang, say: sayer(lang, 'Test') } as Parameters<typeof complaintHtml>[0];
    assert.doesNotMatch(complaintHtml(input), NOTE, lang);
    assert.doesNotMatch(spLetterHtml(input), NOTE, lang);
  }
});

test('every screen that shows a letter says it is a draft', () => {
  for (const path of ['app/drafts/[type].tsx', 'app/drafts/history.tsx', 'app/scan/[id].tsx', 'app/missing/result.tsx', 'app/missing/refused.tsx'])
    assert.ok(read(path).includes('<DraftBadge'), path);
  assert.ok(read('app/scan.tsx').includes('YOUR DRAFT REPLY'));
  assert.ok(read('app/fir-draft/result.tsx').includes('CITIZEN DRAFT — NOT A REGISTERED FIR.'));
  assert.ok(WORDS[DRAFT_LINE].every(Boolean));
});

test('the police complaint is copied, printed, shared and saved without the note', () => {
  const screen = read('app/fir-draft/result.tsx');
  const actions = screen.slice(screen.indexOf('// ── Copy to clipboard'), screen.indexOf('// ── v3.3: Download PDF'));
  assert.doesNotMatch(actions, /draftText|CITIZEN DRAFT/);
});
