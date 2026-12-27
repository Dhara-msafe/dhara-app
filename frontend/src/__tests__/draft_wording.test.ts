/** Every letter the app writes says that it is a draft, however it leaves the app. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRAFT_LINE, withDraftLine } from '../draftNote';
import { letterHtml } from '../letterHtml';
import { complaintHtml, spLetterHtml } from '../missing/letter';
import { sayer, WORDS } from '../missing/words';

const read = (path: string) => readFileSync(`${import.meta.dirname}/../../${path}`, 'utf8');

test('PDF and copied text start with the draft line', () => {
  assert.ok(letterHtml('T', 'To,\nThe Manager').includes(`<p class="draft">${DRAFT_LINE}</p>`));
  assert.equal(withDraftLine(' To,\nThe Manager\n'), `${DRAFT_LINE}\n\nTo,\nThe Manager`);
});

test('missing person letters say it in the language of the letter', () => {
  for (const [lang, words] of [['en', DRAFT_LINE], ['hi', WORDS[DRAFT_LINE][0]], ['mr', WORDS[DRAFT_LINE][1]]] as const) {
    const input = { answers: { missing_name: 'Test' }, lang, say: sayer(lang, 'Test') } as Parameters<typeof complaintHtml>[0];
    assert.ok(complaintHtml(input).includes(words), lang);
    assert.ok(spLetterHtml(input).includes(words), lang);
  }
});

test('no screen copies or sends a letter without the draft line', () => {
  for (const [path, text] of [['app/drafts/[type].tsx', 'generated'], ['app/drafts/history.tsx', 'item.text'], ['app/scan.tsx', 'reply']]) {
    const screen = read(path);
    assert.ok(screen.includes(`setStringAsync(withDraftLine(${text}))`), path);
    assert.ok(!screen.includes(`setStringAsync(${text})`) && !screen.includes(`message: ${text} `), path);
  }
});
