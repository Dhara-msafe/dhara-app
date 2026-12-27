/** Voter help: the questions and checks, the filled official forms, the words. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { fillForm, nameRows } from '../voter/fill';
import { byHand, hasCopies, LINKS, papers, PROBLEMS, signingMeans, whereToGive } from '../voter/guide';
import {
  AGE_PROOF, CHANGES, correctText, HOME_PROOF, NO_ASSEMBLY, parseDate, problemOf, qualifyingDate,
  shown, stepsFor, usedAnswers, type Answers, type FormKind,
} from '../voter/questions';
import { INDIAN_STATES } from '../indianStates';

const today = new Date(2026, 11, 28);
const root = fileURLToPath(new URL('../../', import.meta.url).href);
const text = (path: string): string => readFileSync(join(root, path), 'utf8');
const blank = (n: 6 | 8) => readFileSync(join(root, `assets/forms/eci-form-${n}.pdf`));

const PLACE: Answers = { house: '12B', street: 'MG Road', town: 'Mysuru', post: 'Mysuru HO', pin: '570001', district: 'Mysuru', state: 'Karnataka', home_proof: 'bill' };
const VOTER: Answers = { name: 'Asha Example', epic: 'ABC1234567' };
const GOOD: Record<FormKind, Answers> = {
  new: { ...PLACE, first: 'Asha', surname: 'Example', dob: '15/08/2005', gender: 'female', birth_town: 'Mysuru', birth_district: 'Mysuru', birth_state: 'Karnataka', relation: 'mother', relname: 'Meera Example', since: '06/2019', age_proof: 'pan' },
  move: { ...VOTER, ...PLACE },
  fix: { ...VOTER, fix_what: 'name,dob', fix_name: 'Asha B Example', fix_dob: '15/08/1990', fix_paper1: 'Aadhaar card' },
  card: { ...VOTER, card_why: 'lost' },
};

const problems = (kind: FormKind, a: Answers) => stepsFor(kind, a)
  .flatMap((s) => shown(s, a)).filter((f) => problemOf(f, a, today)).map((f) => f.key);

/** The text added to a page, in drawing order (the added stream is the last one). */
async function written(pdf: Uint8Array, page: number): Promise<string> {
  const doc = await PDFDocument.load(pdf);
  const contents = doc.getPages()[page].node.normalizedEntries().Contents!;
  let out = '';
  for (let i = 0; i < contents.size(); i++) {
    const s = doc.context.lookup(contents.get(i));
    if (s instanceof PDFRawStream) out = Buffer.from(decodePDFRawStream(s).decode()).toString('latin1');
  }
  return [...out.matchAll(/<([0-9A-F]+)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')).join('');
}

test('complete answers pass, an empty form does not', () => {
  for (const kind of ['new', 'move', 'fix', 'card'] as FormKind[]) {
    assert.deepEqual(problems(kind, GOOD[kind]), [], kind);
    assert.ok(problems(kind, {}).length > 0, kind);
  }
});

test('wrong answers are stopped', () => {
  const bad = (kind: FormKind, key: string, value: string) =>
    assert.ok(problems(kind, { ...GOOD[kind], [key]: value }).includes(key), `${key}=${value}`);
  for (const d of ['99/99/2020', '31/02/2000', '15-8', '2005', '01/01/2030', '01/01/1880', '01/01/2015']) bad('new', 'dob', d);
  for (const x of ['abc', '012345', '56001', '5600011']) bad('new', 'pin', x);
  for (const x of ['12345', '1234567890']) bad('new', 'mobile', x);
  for (const x of ['AB123', '1234567', 'ABCD123456']) bad('move', 'epic', x);
  for (const x of ['13/2019', '01/2030', '05/2005', '2019']) bad('new', 'since', x);
  bad('new', 'first', 'आशा'); bad('new', 'first', 'Asha 2'); bad('new', 'surname', 'A'.repeat(20)); bad('new', 'email', 'x@y');
  bad('fix', 'fix_what', 'name,gender,dob,relation,relname');
  bad('fix', 'fix_name', 'A'.repeat(50)); // 50 letters + the date do not fit in 60 boxes
  assert.deepEqual(problems('move', { ...GOOD.move, epic: 'KA/12/345/678901' }), []);
});

test('age is counted on the four yearly dates', () => {
  assert.equal(qualifyingDate('28/12/2008', today)!.adult, true);
  const q = qualifyingDate('02/01/2009', today)!;
  assert.deepEqual([q.adult, q.from.getFullYear(), q.from.getMonth()], [false, 2027, 3]);
  assert.equal(qualifyingDate('01/01/2009', today)!.from.getMonth(), 0);
  assert.equal(parseDate('29/02/2023'), null);
});

test('only needed details are asked, and hidden answers are dropped', () => {
  const keys = (['new', 'move', 'fix', 'card'] as FormKind[]).flatMap((k) => stepsFor(k, GOOD[k]).flatMap((s) => s.fields.map((f) => f.key + f.label)));
  assert.doesNotMatch(keys.join(' '), /aadhaar number|disab|signature|caste|religion/i);
  const used = usedAnswers('fix', { ...GOOD.fix, fix_what: 'photo', fix_name: 'Old Text', home_other: 'x' });
  assert.equal(used.fix_name, undefined);
  assert.equal(correctText(used), '');
  assert.ok(!stepsFor('fix', { fix_what: 'photo' }).some((s) => s.id === 'fix_right'));
  for (const name of NO_ASSEMBLY) assert.ok(INDIAN_STATES.some((s) => s.name === name), name);
});

test('the blank forms are the official files the positions were measured on', () => {
  const sum = (n: 6 | 8) => createHash('sha256').update(blank(n)).digest('hex');
  assert.equal(sum(6), '2d89e57e2e530989e628872a19c1334a0d968e081ffb542c55e9336ca714a179');
  assert.equal(sum(8), '41d815f8462f48e130f001882b5a0c26e32540e8b2f6b7e589edd03c92c75c90');
});

test('Form 6: answers are on the form, A4, and nothing says draft or DHARA', async () => {
  const pdf = await fillForm('new', blank(6), usedAnswers('new', { ...GOOD.new, mobile: '9876543210' }));
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 2);
  for (const p of doc.getPages()) assert.deepEqual([p.getMediaBox().width, p.getMediaBox().height], [595.28, 841.89]);
  const [one, two] = [await written(pdf, 0), await written(pdf, 1)];
  assert.ok(one.includes('ASHAEXAMPLEMEERA EXAMPLE9876543210'), one);
  assert.ok(one.includes('15082005') && one.includes('570001'), one);
  assert.ok(two.includes('06/2019'), two);
  assert.doesNotMatch(one + two, /draft|dhara/i);
});

test('Form 8: each request, with the corrected details in the boxes', async () => {
  for (const kind of ['move', 'fix', 'card'] as const) {
    const pdf = await fillForm(kind, blank(8), usedAnswers(kind, GOOD[kind]));
    const one = await written(pdf, 0);
    assert.ok(one.includes('ASHA EXAMPLE') && one.includes('ABC1234567'), one);
    assert.equal(one.includes('570001'), kind === 'move');
    const two = await written(pdf, 1);
    assert.equal(two.includes('ASHA B EXAMPLE / 15/08/1990'), kind === 'fix');
    assert.doesNotMatch(one + two, /draft|dhara/i);
  }
});

test('a long name breaks between words when it can', () => {
  assert.deepEqual(nameRows('Ananya Lakshmi'), ['Ananya', 'Lakshmi']);
  assert.deepEqual(nameRows('Asha'), ['Asha', '']);
  assert.equal(nameRows('V'.repeat(38)).join('').length, 38);
});

test('only the papers this person needs', () => {
  assert.deepEqual(papers('new', { age_proof: 'aadhaar', home_proof: 'aadhaar' }), ['Aadhaar card']);
  assert.deepEqual(papers('card', { card_why: 'lost' }), ['Copy of the FIR or police report']);
  assert.deepEqual(papers('card', { card_why: 'damaged' }), ['Your old voter card']);
  assert.deepEqual(problems('fix', { ...VOTER, fix_what: 'photo' }), []); // a photo alone needs no proof
  assert.deepEqual([hasCopies('card', { card_why: 'damaged' }), hasCopies('new', { age_proof: 'none', home_proof: 'none' }), hasCopies('new', { age_proof: 'none', home_proof: 'bill' })], [false, false, true]);
  assert.ok(byHand('fix', { fix_what: 'photo' }).some((x) => x.includes('photo')));
  assert.ok(!byHand('fix', { fix_what: 'name' }).some((x) => x.includes('photo')));
});

test('links are official and the wording gives no promise', () => {
  for (const url of [...Object.values(LINKS), ...PROBLEMS.flatMap((q) => q.steps.flatMap((s) => (s.link ? [s.link.url] : [])))]) {
    assert.match(url, /^https:\/\/(voters|electoralsearch)\.eci\.gov\.in\//);
  }
  assert.doesNotMatch(JSON.stringify(PROBLEMS), /guarantee|will be accepted|surely|definitely/i);
  const appeal = JSON.stringify(PROBLEMS.find((q) => q.id === 'rejected'));
  assert.match(appeal, /within 15 days/);
  assert.match(appeal, /District Magistrate/);
  assert.match(appeal, /Chief Electoral Officer/);
});

/** Every English line these screens can show. */
export function allLines(): string[] {
  const lines = new Set<string>();
  const add = (x?: string) => { if (x) lines.add(x); };
  for (const q of PROBLEMS) {
    [q.title, q.short, q.care].forEach(add);
    q.steps.forEach((s) => { add(s.title); add(s.body); add(s.link?.label); });
    q.forms.forEach((f) => add(f.label));
  }
  for (const kind of ['new', 'move', 'fix', 'card'] as FormKind[]) {
    const all = { ...GOOD[kind], fix_what: CHANGES.map((x) => x.value).join(',') };
    for (const s of stepsFor(kind, all)) {
      add(s.title); add(s.note);
      s.fields.forEach((f) => { add(f.label); add(f.help); f.options?.forEach((o) => add(o.label)); });
    }
    for (const a of [{ age_proof: 'none', home_proof: 'none', fix_what: 'photo', card_why: 'lost' }, { card_why: 'damaged', seat_name: 'X' }] as Answers[]) {
      [...byHand(kind, a), ...papers(kind, a), ...signingMeans(kind), ...whereToGive(kind)].forEach(add);
    }
  }
  [...AGE_PROOF, ...HOME_PROOF].forEach((o) => add(o.label));
  const unescape = (x: string) => x.replace(/\\'/g, "'");
  const code = ['src/voter/ui.tsx', 'app/(tabs)/voter-roll.tsx', 'app/voter-roll/help.tsx', 'app/voter-roll/form.tsx', 'src/cyber/ui.tsx'].map(text).join('\n');
  for (const m of code.matchAll(/say\((?=([^\n]*))/g)) {
    // say('line'), say(cond ? 'a' : 'b'), say('line {0}', value)
    for (const q of m[1].split(/\)[},;:\s<]|, /)[0].matchAll(/'((?:[^'\\]|\\.)+)'/g)) if (/[A-Z]/.test(q[1]) && !/^Form \d$/.test(q[1])) add(unescape(q[1]));
    const first = /^'((?:[^'\\]|\\.)+)'/.exec(m[1]);
    if (first) add(unescape(first[1]));
  }
  for (const m of text('app/(tabs)/voter-roll.tsx').matchAll(/label: '([^']+)' \}/g)) add(m[1]);
  for (const m of text('src/voter/questions.ts').matchAll(/p\('((?:[^'\\]|\\.)+)'/g)) add(unescape(m[1]));
  add('Please fill this.'); add('Please choose one.');
  return [...lines];
}

test('every line is in Hindi and Marathi, with its changing part', () => {
  for (const code of ['hi', 'mr']) {
    const words: Record<string, string> = JSON.parse(text(`src/voter/words/${code}.json`));
    const lines = allLines();
    assert.deepEqual(lines.filter((l) => !words[l]), [], `${code}: missing`);
    assert.deepEqual(Object.keys(words).filter((k) => !lines.includes(k)), [], `${code}: no longer used`);
    for (const l of lines) {
      assert.equal(words[l].includes('{0}'), l.includes('{0}'), l);
      const digits = (x: string) => (x.replace('{0}', '').match(/\d+/g) || []).sort().join();
      assert.equal(digits(words[l]), digits(l), `${code}: numbers differ: ${l}`);
    }
  }
});
