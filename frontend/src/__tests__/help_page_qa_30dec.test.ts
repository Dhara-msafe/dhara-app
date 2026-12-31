/** Help page QA report of 29 Dec 2026: search words, unfinished letters, exact wording. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRAFTS } from '../drafts';
import { helpWordsMatch, isSectionQuery, wantsAsk } from '../helpSearch';

test('everyday words find the right card', () => {
  for (const [q, key] of [
    ['UPI', '/fraud-checklist'], ['I lost money on UPI', '/fraud-checklist'], ['dowry', '/women-shield'], ['दहेज', '/women-shield'],
    ['landlord not returning my deposit', '/drafts/deposit_refund'], ["landlord's", '/drafts/deposit_refund'], ['302', '/fir-draft'],
    ['IPC 420', '/fir-draft'], ['BNS 103(1)', '/fir-draft'], ['138', '/drafts'], ['boss not paid me', '/drafts/unpaid_salary'], ['1098', 'children'],
    ['జీతం', '/drafts/unpaid_salary'], ['my child is missing', '/missing'],
  ]) assert.ok(helpWordsMatch(key, q), `${q} -> ${key}`);
});

test('unrelated words find nothing', () => {
  for (const q of ['zzzz', 'pizza', 'a', '']) for (const k of ['/women-shield', '/fir-draft', '/drafts', '/fraud-checklist', 'children']) assert.ok(!helpWordsMatch(k, q), `${q} ${k}`);
  assert.ok(!helpWordsMatch('/fir-draft', '112'));
  assert.ok(isSectionQuery('section 302') && !isSectionQuery('2000 rupees'));
  assert.ok(wantsAsk('302') && wantsAsk('I lost money') && !wantsAsk('salary'));
});

test('every notice names the boxes it cannot do without', () => {
  for (const d of DRAFTS) {
    const need = (d as { required?: string[] }).required;
    if (['cheque_bounce', 'consumer_notice', 'rti_application', 'unpaid_salary', 'domestic_violence'].includes(d.type)) assert.ok(need?.length, d.type);
    for (const k of need ?? []) assert.ok(d.fields.some((f) => f.key === k), `${d.type} ${k}`);
  }
});

test('the corrected lines', () => {
  const text = readFileSync(`${import.meta.dirname}/../drafts.ts`, 'utf8');
  assert.doesNotMatch(text, /full settlement|date the refund becomes due/);
  assert.match(text, /within 48 hours/);
});
