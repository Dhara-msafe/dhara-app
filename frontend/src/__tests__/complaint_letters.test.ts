/** The letter offered after a police complaint, and what it reuses. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountIn, amountIn, extraLetter, handedOver, handOver, phoneStolen, spAnswers } from '../fir/complaintLetters';
import { draftByType, findDate } from '../drafts';

const slots = {
  informant_name: 'Asha Rao', informant_phone: '9800000001', informant_address: 'Flat 2, Pune',
  description: 'A caller took my OTP.', incident_date: '23 December 2026', incident_time: '6:30 pm',
};
const letterFor = (incident_types: string[], more = {}) => extraLetter({ incident_types, slots: { ...slots, ...more } });

test('each complaint gets the letter that fits, and theft gets none', () => {
  const bank = { cyber_amount: '₹20,000 from my SBI account ending 1234' };
  assert.equal(letterFor(['cyber_fraud'], bank)!.type, 'bank_fraud');
  assert.equal(letterFor(['cyber_fraud'], { cyber_amount: 'No money was lost' }), null);
  assert.equal(letterFor(['consumer_fraud'])!.type, 'consumer_notice');
  assert.equal(letterFor(['posh'])!.type, 'workplace_harassment');
  assert.equal(letterFor(['domestic_violence', 'assault'])!.type, 'domestic_violence');
  assert.equal(letterFor(['theft']), null);
  assert.equal(extraLetter({}), null);
});

test('every reused answer has a box in its form', () => {
  const all = { accused: 'X', dv_duration: '2 years', posh_employer: 'ABC', posh_role: 'Manager', witnesses: 'Y',
    cyber_amount: 'Rs 500', transaction_ids: 'T1', scammer_contact: '98', consumer_company: 'Shop', consumer_order_id: '7' };
  for (const t of ['cyber_fraud', 'consumer_fraud', 'posh', 'domestic_violence']) {
    const extra = letterFor([t], all)!;
    const boxes = new Set(draftByType(extra.type)!.fields.map((f) => f.key));
    const unused = Object.keys(extra.answers).filter((k) => !boxes.has(k) && !k.startsWith('sender_'));
    assert.deepEqual(unused, [], t);
    assert.ok(extra.goesTo);
  }
});

test('skipped answers are never copied into a letter', () => {
  const sp = spAnswers({ slots: { ...slots, informant_phone: 'Not known', incident_place_text: 'N/A — skipped' } });
  assert.equal('sender_phone' in sp, false);
  assert.equal('incident_place' in sp, false);
  assert.equal(sp.offence_desc, slots.description);
});

test('amount and account are taken only when they are clear', () => {
  assert.equal(amountIn('₹20,000 by UPI from my SBI account ending 1234'), '20000');
  assert.equal(amountIn('5000'), '5000');
  assert.equal(amountIn('Rs 2 lakh'), '');
  assert.equal(amountIn('from account 1234'), '');
  assert.equal(accountIn('my SBI account ending 1234'), '1234');
  assert.equal(accountIn('sent from asha@okaxis'), 'asha@okaxis');
  assert.equal(accountIn('about 5000 rupees'), '');
});

test('answers stay with the letter they were meant for', () => {
  handOver('bank_fraud', { amount: '5' });
  assert.deepEqual(handedOver('bank_fraud'), { amount: '5' });
  assert.deepEqual(handedOver('lost_item'), {});
});

test('the money trail is a UPI ID, never the caller\'s phone number or email', () => {
  const to = (scammer_contact: string) => letterFor(['cyber_fraud'], { cyber_amount: 'Rs 500', scammer_contact })!.answers.paid_to;
  assert.equal(to('9812345678'), undefined);
  assert.equal(to('cheat@okaxis'), 'cheat@okaxis');
  assert.equal(to('cheat@gmail.com'), undefined);
});

test('a stolen phone is noticed', () => {
  assert.equal(phoneStolen({ incident_types: ['theft'], slots: { theft_items: 'Samsung phone' } }), true);
  assert.equal(phoneStolen({ incident_types: ['theft'], slots: { theft_items: 'gold chain' } }), false);
});

test('dates inside a longer answer, and the bank and committee time limits', () => {
  assert.equal(findDate('23 December 2026, 6:30 pm')!.getMonth(), 11);
  assert.equal(findDate('on 5-1-2027 evening')!.getDate(), 5);
  assert.equal(findDate('last week'), null);
  const bank = draftByType('bank_fraud')!;
  assert.equal(bank.dateCheck!({ txn_date: '23 December 2026' }), null, 'the 5 days start with fraud on 1 January 2027');
  assert.match(bank.dateCheck!({ txn_date: '1-1-2027' })!.text, /0?6 January 2027/);
  const work = draftByType('workplace_harassment')!;
  assert.equal(work.dateCheck!({ last_date: '1-1-2024' })!.late, true);
  assert.doesNotMatch(work.build({ last_date: '1-1-2024' }), /within three months/);
  assert.match(work.build({ last_date: '1-1-2099' }), /within three months/);
});

test('a letter says nothing the person did not tell us', () => {
  assert.doesNotMatch(draftByType('bank_fraud')!.build({}), /also reported|first told|Copies attached/);
  assert.doesNotMatch(draftByType('consumer_notice')!.build({}), /already complained/);
  assert.doesNotMatch(draftByType('money_recovery')!.build({}), /agreed/);
});
