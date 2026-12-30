/** Cyber fraud section: the 25 cases, the letters and the saved progress. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASES, GROUPS, caseById, searchCases } from '../cyber/cases';
import { CYBER_LETTERS, portalSafe } from '../cyber/letters';
import { draftByType } from '../drafts';

test('25 cases, each complete, with steps that can be ticked one by one', () => {
  assert.equal(CASES.length, 25);
  assert.equal(new Set(CASES.map((c) => c.id)).size, 25);
  for (const c of CASES) {
    assert.ok(GROUPS.some((g) => g.id === c.group), c.id);
    assert.ok(c.steps.length >= 4 && c.signs.length && c.donts.length && c.proof.length, c.id);
    assert.equal(new Set(c.steps.map((s) => s.id)).size, c.steps.length, c.id);
    assert.ok(c.letters.length && c.letters.every((l) => draftByType(l)), c.id);
    for (const s of c.steps) {
      if (s.action?.kind === 'link') assert.match(s.action.url, /^https:\/\/[a-z.]+\.(gov|org)\.in\//, c.id);
      if (s.action?.kind === 'screen' && s.action.route.startsWith('/fraud-checklist/')) {
        assert.ok(caseById(s.action.route.split('/')[2]), c.id);
      }
    }
  }
});

test('1930 comes first whenever money was taken, and every case with it says so', () => {
  for (const c of CASES.filter((x) => x.group === 'taken')) assert.equal(c.steps[0].id, 'call1930', c.id);
  for (const c of CASES.filter((x) => x.group === 'tricked')) {
    assert.ok(c.steps.some((s) => s.id === 'call1930'), c.id);
  }
});

test('no promise of a refund, and the old rule for everyone is gone', () => {
  const text = JSON.stringify(CASES);
  assert.doesNotMatch(text, /liability is ZERO|ten working days|guarantee/i);
  assert.match(text, /within 5 days for fraud on or after 1 January 2027/);
});

test('no false hope: no compensation amounts, chances or promises', () => {
  const text = JSON.stringify(CASES) + JSON.stringify(CYBER_LETTERS.map((l) => [l.deadline, l.howToSend, l.subtitle]));
  assert.doesNotMatch(text, /₹|compensation|chance|guarantee|you will get|recover your/i);
  assert.match(JSON.stringify(caseById('digital-arrest')!.steps), /A refund is not certain/);
  for (const c of CASES.filter((x) => x.group === 'taken' && x.id !== 'upi-qr')) assert.match(JSON.stringify(c.steps), /does not mean the money comes back/, c.id);
});

test('search finds a case by the words people use', () => {
  assert.equal(searchCases('').length, 25);
  assert.ok(searchCases('anydesk').some((c) => c.id === 'screen-share'));
  assert.ok(searchCases('Parcel CBI').some((c) => c.id === 'digital-arrest'));
  assert.equal(searchCases('zzzz').length, 0);
});

test('the letters use every answer, and carry no app name', () => {
  for (const d of CYBER_LETTERS) {
    const filled = Object.fromEntries(d.fields.map((f) => [f.key, `ans-${f.key.replace(/_/g, '-')}.`]));
    const letter = d.build(filled);
    for (const f of d.fields) assert.ok(letter.includes(`ans-${f.key.replace(/_/g, '-')}`), `${d.type} ${f.key}`);
    for (const t of [letter, d.build({})]) assert.doesNotMatch(t, /dhara|undefined|null/i);
  }
});

test('the portal text passes the rules of the official website', () => {
  const portal = draftByType('cyber_portal_text')!;
  const banned = /[#$@^*`'’~|!₹"]/;
  assert.ok(portal.build({}).length >= 200);
  const t = portal.build({ how: "He said \"I'm from the bank\"! Pay ₹500 #now", paid_to: 'fraud@ybl', amount: '18000' });
  assert.doesNotMatch(t, banned);
  assert.match(t, /fraud at ybl/);
  assert.match(t, /Rs 18,000/);
  assert.equal(portalSafe('a & b'), 'a and b');
});
