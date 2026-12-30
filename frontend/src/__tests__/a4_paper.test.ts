/** Every letter and document the app makes is an A4 sheet. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CAMPUS_LETTERS } from '../campus/letters';
import { CYBER_LETTERS } from '../cyber/letters';
import { DRAFTS } from '../drafts';
import { letterHtml, letterParts } from '../letterHtml';

const ROOT = `${import.meta.dirname}/../..`;

test('phones never make a PDF without the A4 size (their default is US Letter)', () => {
  const calls = execSync(`grep -rnE "print(ToFile)?Async\\(\\{" ${ROOT}/app ${ROOT}/src --include=*.ts --include=*.tsx --exclude-dir=__tests__`, { encoding: 'utf8' }).trim().split('\n');
  assert.ok(calls.length >= 4);
  for (const call of calls) assert.match(call, /\.\.\.A4_PAPER/, call);
});

test('every printed page asks for A4', () => {
  assert.match(letterHtml('T', 'A'), /@page \{ size: A4;/);
  assert.ok(readFileSync(`${ROOT}/src/missing/letter.ts`, 'utf8').includes('`${LETTER_STYLE}'), 'the missing person letters');
  for (const path of ['src/women/evidenceCertificate.ts', 'app/scan.tsx'])
    if (readFileSync(`${ROOT}/${path}`, 'utf8').includes('<!DOCTYPE')) assert.match(readFileSync(`${ROOT}/${path}`, 'utf8'), /@page ?\{ ?size: ?A4;/, path);
});

test('the printed complaint starts the second language on a new sheet', () => {
  const html = letterHtml('Police Complaint', 'To,\nOfficer\n\nI < you\n\n--- HINDI TRANSLATION ---\n\nसेवा में,\n\nविषय: चोरी\n\nहस्ताक्षर: ____________\nTest');
  assert.equal(html.match(/<section>/g)?.length, 2);
  assert.ok(!html.includes('TRANSLATION') && !html.includes('---'));
  assert.ok(html.includes('I &lt; you'));
  assert.ok(html.includes('<p class="subject">विषय: चोरी</p>') && html.includes('<p class="sign">'));
});

test('the date on the first line of the complaint goes to the right', () => {
  const html = letterHtml('Police Complaint', 'Date: 28 December 2026\n\nTo\nOfficer\n\nDate of incident: 27 December 2026');
  assert.ok(html.includes('<p class="date">Date: 28 December 2026</p>'));
  assert.equal(html.match(/class="date"/g)?.length, 1);
  assert.ok(!html.includes('<h1>'));
});

test('every notice has the police letter\'s layout: date first, bold subject, room to sign, nothing about the app', () => {
  for (const spec of [...DRAFTS, ...CYBER_LETTERS, ...CAMPUS_LETTERS]) {
    const text = spec.build({}), html = letterHtml(spec.title, text);
    assert.doesNotMatch(html, /dhara|msafe|calvil/i, spec.type);
    if (spec.type === 'cyber_portal_text') continue; // pasted into a website, never printed
    if (spec.type !== 'domestic_violence') { // the court's own form: the date stands beside the place, at the end
      assert.match(html, /<body>\n<section><p class="date">Date: /, spec.type);
      assert.equal(html.split('class="sign"').length, 2, spec.type);
    }
    assert.match(html, /class="(subject|heading)"/, spec.type);
    const shown = letterParts(text).flatMap((p) => [p.date, p.heading, ...p.paragraphs]).join('\n');
    const lost = text.split('\n').map((l) => l.trim()).filter((l) => l && !shown.includes(l));
    assert.ok(lost.every((l) => /^(COMPLAINT|REPORT|REQUEST|DISPUTE) /.test(l)), `${spec.type}: ${lost}`);
  }
});
