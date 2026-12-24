/** The four notices: wording, blanks and dates. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFTS, draftByType, parseDayFirst } from '../drafts';
import { letterHtml, pdfFileName } from '../letterHtml';

const dayFirst = (daysAgo: number) => {
  const d = new Date(); d.setDate(d.getDate() - daysAgo);
  return `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;
};
const filled = (type: string) => Object.fromEntries(draftByType(type)!.fields.map((f) => [f.key, `<<${f.key}>>`]));

for (const d of DRAFTS) {
  test(`${d.type}: every answer reaches the letter, and instructions stay out of it`, () => {
    const letter = d.build(filled(d.type));
    for (const f of d.fields) assert.ok(letter.includes(`<<${f.key}>>`), f.key);
    assert.doesNotMatch(letter, /SEND BY|undefined|repeated/i);
    assert.ok(d.howToSend.length > 0);
    assert.doesNotMatch(d.build({}), /undefined|null/);
  });
}

test('the SP complaint relies on Section 173(4), not 175', () => {
  const letter = draftByType('sp_complaint')!.build(filled('sp_complaint'));
  assert.match(letter, /173\(4\)/);
  assert.doesNotMatch(letter, /Section 175/);
});

test('cheque notice: last day to send, and no false claim once it has passed', () => {
  const cheque = draftByType('cheque_bounce')!;
  assert.equal(cheque.dateCheck!({ return_date: dayFirst(30) })!.late, false);
  assert.equal(cheque.dateCheck!({ return_date: dayFirst(31) })!.late, true);
  assert.equal(cheque.dateCheck!({ return_date: 'last week' }), null);
  assert.match(cheque.build({ return_date: dayFirst(5) }), /given within thirty days/);
  assert.doesNotMatch(cheque.build({ return_date: dayFirst(45) }), /within thirty days/);
  assert.doesNotMatch(cheque.deadline, /must reach/i);
});

test('amounts get Indian commas; words stay as typed', () => {
  const deposit = draftByType('deposit_refund')!;
  assert.match(deposit.build({ deposit: '150000' }), /₹1,50,000/);
  assert.match(deposit.build({ deposit: 'Rs. 45,000' }), /₹45,000/);
});

test('dates are read day first', () => {
  assert.equal(parseDayFirst('12/05/2026')!.getMonth(), 4);
  assert.equal(parseDayFirst('31-02-2026'), null);
});

test('PDF page and file name', () => {
  assert.ok(letterHtml('T', 'A\n\n1 < 2').includes('1 &lt; 2'));
  assert.equal(pdfFileName('Missing person रवि कुमार'), 'Missing_person_रवि_कुमार.pdf');
});
