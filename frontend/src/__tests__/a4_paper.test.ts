/** Every letter and document the app makes is an A4 sheet. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { complaintPrintHtml, letterHtml } from '../letterHtml';

const ROOT = `${import.meta.dirname}/../..`;

test('phones never make a PDF without the A4 size (their default is US Letter)', () => {
  const calls = execSync(`grep -rnE "print(ToFile)?Async\\(\\{" ${ROOT}/app ${ROOT}/src --include=*.ts --include=*.tsx --exclude-dir=__tests__`, { encoding: 'utf8' }).trim().split('\n');
  assert.ok(calls.length >= 4);
  for (const call of calls) assert.match(call, /\.\.\.A4_PAPER/, call);
});

test('every printed page asks for A4', () => {
  for (const html of [letterHtml('T', 'A'), complaintPrintHtml('T', 'A')]) assert.match(html, /@page \{ size: A4;/);
  for (const path of ['src/missing/letter.ts', 'src/women/evidenceCertificate.ts', 'app/scan.tsx'])
    if (readFileSync(`${ROOT}/${path}`, 'utf8').includes('<!DOCTYPE')) assert.match(readFileSync(`${ROOT}/${path}`, 'utf8'), /@page ?\{ ?size: ?A4;/, path);
});

test('the printed complaint starts the second language on a new sheet', () => {
  const html = complaintPrintHtml('Police Complaint', 'To,\nOfficer\n\nI < you\n\n--- HINDI TRANSLATION ---\n\nसेवा में,\n\n---\nFREE LEGAL AID');
  assert.equal(html.match(/<section>/g)?.length, 2);
  assert.ok(!html.includes('TRANSLATION') && !html.includes('---'));
  assert.ok(html.includes('I &lt; you') && html.includes('FREE LEGAL AID'));
});
