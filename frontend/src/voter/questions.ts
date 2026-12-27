/**
 * Voter help: what we ask before filling the official form, and the checks.
 *
 * Only what a box on the form needs. Aadhaar number, signature, photo, date
 * and place are never asked: the person writes those by hand.
 * The form is filled in English, so answers must be in English letters.
 */
export type FormKind = 'new' | 'move' | 'fix' | 'card';
export type Answers = Record<string, string>;
export type Option = { value: string; label: string };
export type Field = {
  key: string;
  label: string;
  type: 'text' | 'choice' | 'multi' | 'state';
  help?: string;
  optional?: boolean;
  /** Longest answer the box on the form can hold. */
  max?: number;
  keyboard?: 'number' | 'email';
  options?: Option[];
  show?: (a: Answers) => boolean;
  check?: (value: string, a: Answers, today: Date) => Problem | null;
};
/** A line to show, with the part that changes ({0}). */
export type Problem = { line: string; value?: string };
export type Step = { id: string; title: string; note?: string; fields: Field[] };

export const FORM_OF: Record<FormKind, 'Form 6' | 'Form 8'> = { new: 'Form 6', move: 'Form 8', fix: 'Form 8', card: 'Form 8' };

const p = (line: string, value?: string): Problem => ({ line, value });

// ── Checks ──────────────────────────────────────────────────────────────────
export const parseDate = (text: string): { y: number; m: number; d: number } | null => {
  const m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? { y, m: mo, d } : null;
};

const ageOn = (b: { y: number; m: number; d: number }, on: Date) => {
  const before = on.getMonth() + 1 < b.m || (on.getMonth() + 1 === b.m && on.getDate() < b.d);
  return on.getFullYear() - b.y - (before ? 1 : 0);
};

const realDate = (value: string, today: Date) => {
  const b = parseDate(value);
  if (!b) return p('Write a real date like 15/08/2005: day, month, year.');
  const age = ageOn(b, today);
  if (new Date(b.y, b.m - 1, b.d) > today) return p('This date has not come yet. Check the year.');
  if (age > 120) return p('This date is too long ago. Check the year.');
  return null;
};

/** 18 on 1 January, April, July or October. At 17 a person can apply early. */
function birthDate(value: string, _a: Answers, today: Date) {
  const wrong = realDate(value, today);
  if (wrong) return wrong;
  return ageOn(parseDate(value)!, today) < 17 ? p('You can apply from the age of 17, and vote only after 18. Come back then.') : null;
}

export type AgeState = { adult: boolean; from: Date };
/** The first qualifying date on which this person is 18, today or later. */
export function qualifyingDate(value: string, today: Date): AgeState | null {
  const b = parseDate(value);
  if (!b) return null;
  if (ageOn(b, today) >= 18) return { adult: true, from: today };
  const eighteen = new Date(b.y + 18, b.m - 1, b.d);
  for (let y = eighteen.getFullYear(); ; y++) {
    for (const m of [0, 3, 6, 9]) {
      const q = new Date(y, m, 1);
      if (q >= eighteen) return { adult: false, from: q };
    }
  }
}

const mobile = (v: string) => (/^[6-9]\d{9}$/.test(v) ? null : p('A mobile number has 10 digits and starts with 6, 7, 8 or 9.'));
const pin = (v: string) => (/^[1-9]\d{5}$/.test(v) ? null : p('A PIN code has 6 digits and does not start with 0.'));
// Cards since 1993 have 3 letters and 7 digits; older ones are longer, with slashes.
const epic = (v: string) => (/^[A-Z]{3}\d{7}$/i.test(v) || /^[A-Z]{2}[A-Z0-9]?\/\d+(\/\d+)+$/i.test(v)
  ? null : p('A voter ID number has 3 letters and 7 digits, like ABC1234567. Very old cards look like XX/12/345/678901.'));
const email = (v: string) => (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v) ? null : p('Check the email address.'));
const nameOnly = (v: string) => (/^[A-Za-z][A-Za-z .'-]*$/.test(v) ? null : p('Use only English letters in a name.'));
const monthYear = (v: string, a: Answers, today: Date) => {
  const m = /^(\d{1,2})[/\-. ](\d{4})$/.exec(v.trim());
  const at = m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? new Date(Number(m[2]), Number(m[1]) - 1, 1) : null;
  if (!at || at.getFullYear() < 1900) return p('Write the month and year, like 06/2019.');
  if (at > today) return p('This month has not come yet. Write since when you live here now.');
  const b = parseDate(a.dob || '');
  return b && at < new Date(b.y, b.m - 1, 1) ? p('This is before your date of birth. Check both dates.') : null;
};

/** First problem of one answer, or null when it can go on the form. */
export function problemOf(f: Field, a: Answers, today: Date): Problem | null {
  const v = (a[f.key] || '').trim();
  if (!v) return f.optional ? null : p(f.type === 'text' ? 'Please fill this.' : 'Please choose one.');
  if (f.type === 'text' && !/^[\x20-\x7E]+$/.test(v)) return p('Please write in English letters. The form is filled in English.');
  if (f.max && v.length > f.max) return p('Too long for the box on the form. Use {0} letters or fewer.', String(f.max));
  return f.check?.(v, a, today) ?? null;
}

// ── Lists used on both forms ────────────────────────────────────────────────
export const AGE_PROOF: Option[] = [
  { value: 'birth', label: 'Birth certificate' },
  { value: 'aadhaar', label: 'Aadhaar card' },
  { value: 'pan', label: 'PAN card' },
  { value: 'licence', label: 'Driving licence' },
  { value: 'school', label: 'Class 10 or 12 certificate with your date of birth' },
  { value: 'passport', label: 'Indian passport' },
  { value: 'other', label: 'Another paper' },
  { value: 'none', label: 'I have none of these' },
];
export const HOME_PROOF: Option[] = [
  { value: 'bill', label: 'Water, electricity or gas bill (at least 1 year)' },
  { value: 'aadhaar', label: 'Aadhaar card' },
  { value: 'passbook', label: 'Bank or post office passbook' },
  { value: 'passport', label: 'Indian passport' },
  { value: 'land', label: 'Land ownership record' },
  { value: 'rent', label: 'Registered rent agreement' },
  { value: 'sale', label: 'Registered sale deed' },
  { value: 'other', label: 'Another paper' },
  { value: 'none', label: 'I have none of these' },
];
export const RELATIONS: Option[] = [
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'husband', label: 'Husband' },
  { value: 'wife', label: 'Wife' },
  { value: 'guardian', label: 'Legal guardian or Guru' },
];
export const GENDERS: Option[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'third', label: 'Third gender' },
];
export const CHANGES: Option[] = [
  { value: 'name', label: 'Name' },
  { value: 'gender', label: 'Gender' },
  { value: 'dob', label: 'Date of birth' },
  { value: 'relation', label: 'Relation type (father, husband…)' },
  { value: 'relname', label: "Relative's name" },
  { value: 'address', label: 'Address (same home, written wrong)' },
  { value: 'mobile', label: 'Mobile number' },
  { value: 'photo', label: 'Photo' },
];
export const MAX_CHANGES = 4;
/** The boxes on Form 8 for all the corrected details together. */
export const FIX_BOXES = 60;

export const listOf = (v?: string) => (v || '').split(',').filter(Boolean);
const changed = (what: string) => (a: Answers) => listOf(a.fix_what).includes(what);

// A new photo needs no other proof.
const notPhotoOnly = (a: Answers) => a.fix_what !== 'photo';

/** The corrected details in the order of the ticks on the form. */
export const correctText = (a: Answers) => listOf(a.fix_what)
  .map((w) => (a[`fix_${w}`] || '').trim()).filter(Boolean).join(' / ').toUpperCase();

const fitsTogether = (_v: string, a: Answers) => (correctText(a).length > FIX_BOXES
  ? p('The form has only {0} boxes for all changes together. Shorten this, or send a second form for the rest.', String(FIX_BOXES)) : null);

// ── The steps ───────────────────────────────────────────────────────────────
/** Union territories without an assembly: the form has a second row for them. */
export const NO_ASSEMBLY = ['Andaman & Nicobar Islands', 'Chandigarh', 'Dadra & Nagar Haveli and Daman & Diu', 'Ladakh', 'Lakshadweep'];

const constituency: Step = {
  id: 'seat', title: 'Your constituency',
  note: 'You can leave this empty if you do not know it. The election office can help you.',
  fields: [
    { key: 'seat_name', label: 'Assembly constituency name', type: 'text', optional: true, max: 30, help: 'In a union territory without an assembly, write the parliamentary constituency.' },
    { key: 'seat_no', label: 'Constituency number', type: 'text', keyboard: 'number', optional: true, max: 3, check: (v) => (/^\d{1,3}$/.test(v) && Number(v) > 0 ? null : p('Write only the number.')) },
  ],
};

const contact: Step = {
  id: 'contact', title: 'How the officer can reach you',
  note: 'Both are optional.',
  fields: [
    { key: 'mobile', label: 'Mobile number', type: 'text', keyboard: 'number', optional: true, max: 10, check: mobile },
    { key: 'email', label: 'Email', type: 'text', keyboard: 'email', optional: true, max: 45, check: email },
  ],
};

const address: Step = {
  id: 'address', title: 'Where you live now',
  fields: [
    { key: 'house', label: 'House, building or flat number', type: 'text', max: 40 },
    { key: 'street', label: 'Street, area or locality', type: 'text', max: 40 },
    { key: 'town', label: 'Town or village', type: 'text', max: 30 },
    { key: 'post', label: 'Post office', type: 'text', max: 30 },
    { key: 'pin', label: 'PIN code', type: 'text', keyboard: 'number', check: pin },
    { key: 'tehsil', label: 'Tehsil, taluka or mandal', type: 'text', optional: true, max: 28 },
    { key: 'district', label: 'District', type: 'text', max: 30 },
    { key: 'state', label: 'State or union territory', type: 'state' },
  ],
};

const homePaper: Step = {
  id: 'home_paper', title: 'Your address paper',
  note: 'It can be in your name, or in the name of a parent, husband, wife or adult child who is already a voter at this address.',
  fields: [
    { key: 'home_proof', label: 'Which paper will you attach?', type: 'choice', options: HOME_PROOF },
    { key: 'home_other', label: 'Name of the paper', type: 'text', max: 40, show: (a) => a.home_proof === 'other' },
  ],
};

const FORM6: Step[] = [
  {
    id: 'name', title: 'Your name', note: 'Same spelling as on your papers.',
    fields: [
      { key: 'first', label: 'First and middle name', type: 'text', max: 38, check: nameOnly },
      { key: 'surname', label: 'Surname', type: 'text', optional: true, max: 19, check: nameOnly },
    ],
  },
  {
    id: 'birth', title: 'Birth and gender',
    fields: [
      { key: 'dob', label: 'Date of birth', type: 'text', help: 'Day, month, year. Example: 15/08/2005', max: 10, check: birthDate },
      { key: 'gender', label: 'Gender', type: 'choice', options: GENDERS },
      { key: 'birth_town', label: 'Village or town where you were born', type: 'text', max: 25 },
      { key: 'birth_district', label: 'District where you were born', type: 'text', max: 28 },
      { key: 'birth_state', label: 'State where you were born', type: 'text', max: 24 },
    ],
  },
  {
    id: 'relative', title: 'One relative', note: 'The form says a married woman may preferably give her husband’s name.',
    fields: [
      { key: 'relation', label: 'Who is it?', type: 'choice', options: RELATIONS },
      { key: 'relname', label: 'Name and surname', type: 'text', max: 28, check: nameOnly },
    ],
  },
  { ...address, fields: [...address.fields, { key: 'since', label: 'Living here since', type: 'text', max: 7, help: 'Month and year. Example: 06/2019', check: monthYear }] },
  {
    id: 'age_paper', title: 'Your age paper',
    fields: [
      { key: 'age_proof', label: 'Which paper will you attach?', type: 'choice', options: AGE_PROOF },
      { key: 'age_other', label: 'Name of the paper', type: 'text', max: 26, show: (a) => a.age_proof === 'other', help: 'With another paper you must go to the officer in person.' },
    ],
  },
  homePaper,
  contact,
  {
    id: 'family', title: 'Family already on the voter list', note: 'Leave this empty if nobody at this address is a voter.',
    fields: [
      { key: 'fam_name', label: 'Name of one family member', type: 'text', optional: true, max: 32, check: nameOnly },
      { key: 'fam_relation', label: 'How are they related to you?', type: 'text', max: 20, show: (a) => !!a.fam_name?.trim(), check: nameOnly },
      { key: 'fam_epic', label: 'Their voter ID number', type: 'text', optional: true, max: 20, show: (a) => !!a.fam_name?.trim(), check: epic },
    ],
  },
  { ...constituency, note: 'You can leave this empty if you do not know it. The Form 6 guidelines say it is not rejected for that.' },
];

const voter: Step = {
  id: 'voter', title: 'Your name on the voter list',
  fields: [
    { key: 'name', label: 'Name as it is on the list now', type: 'text', max: 22, check: nameOnly, help: 'Even if it is wrong. You write the correct one later.' },
    { key: 'epic', label: 'Voter ID number', type: 'text', max: 20, check: epic, help: 'On your card. If you do not have it, search your name on the official website.' },
  ],
};

const FIX: Step[] = [
  {
    id: 'fix_what', title: 'What is wrong?',
    fields: [{
      key: 'fix_what', label: 'Choose up to 4', type: 'multi', options: CHANGES,
      check: (v) => (listOf(v).length > MAX_CHANGES ? p('One form can correct at most {0} things.', String(MAX_CHANGES)) : null),
    }],
  },
  {
    id: 'fix_right', title: 'Write it correctly',
    fields: [
      { key: 'fix_name', label: 'Correct name', type: 'text', show: changed('name'), check: (v, a) => nameOnly(v) ?? fitsTogether(v, a) },
      { key: 'fix_gender', label: 'Correct gender', type: 'choice', options: GENDERS, show: changed('gender') },
      { key: 'fix_dob', label: 'Correct date of birth', type: 'text', max: 10, help: 'Day, month, year. Example: 15/08/2005', show: changed('dob'), check: (v, a, t) => realDate(v, t) ?? fitsTogether(v, a) },
      { key: 'fix_relation', label: 'Correct relation', type: 'choice', options: RELATIONS, show: changed('relation') },
      { key: 'fix_relname', label: "Relative's correct name", type: 'text', show: changed('relname'), check: (v, a) => nameOnly(v) ?? fitsTogether(v, a) },
      { key: 'fix_address', label: 'Correct address', type: 'text', help: 'Write only the part that is wrong.', show: changed('address'), check: fitsTogether },
      { key: 'fix_mobile', label: 'Correct mobile number', type: 'text', keyboard: 'number', max: 10, show: changed('mobile'), check: (v, a) => mobile(v) ?? fitsTogether(v, a) },
    ],
  },
  {
    id: 'fix_paper', title: 'Your proof', note: 'The form asks for a signed copy of a paper that shows the correct detail.',
    fields: [
      { key: 'fix_paper1', label: 'Name of the paper', type: 'text', max: 50, help: 'Example: Aadhaar card', show: notPhotoOnly },
      { key: 'fix_paper2', label: 'Second paper', type: 'text', optional: true, max: 50, show: notPhotoOnly },
    ],
  },
];

const CARD: Step = {
  id: 'card', title: 'What happened to the card?',
  fields: [{
    key: 'card_why', label: 'Choose one', type: 'choice',
    options: [
      { value: 'lost', label: 'Lost or stolen' },
      { value: 'destroyed', label: 'Destroyed by flood, fire or another disaster' },
      { value: 'damaged', label: 'Torn or damaged' },
    ],
  }],
};

// The house box on Form 8 is much smaller than on Form 6.
const MOVE_ADDRESS: Step = {
  ...address,
  title: 'Your new address',
  fields: address.fields.map((f) => (f.key === 'house' ? { ...f, max: 20 } : f)),
};

/** The state decides the row for the constituency; asked only when one is written. */
const withState: Step = {
  ...constituency,
  fields: [...constituency.fields, { key: 'state', label: 'State or union territory', type: 'state', show: (a) => !!(a.seat_name?.trim() || a.seat_no?.trim()) }],
};

const STEPS: Record<FormKind, Step[]> = {
  new: FORM6,
  move: [voter, MOVE_ADDRESS, homePaper, contact, constituency],
  fix: [voter, ...FIX, contact, withState],
  card: [voter, CARD, contact, withState],
};

export const shown = (step: Step, a: Answers) => step.fields.filter((f) => !f.show || f.show(a));
/** Steps with something to ask (a photo change alone has nothing to write). */
export const stepsFor = (kind: FormKind, a: Answers) => STEPS[kind].filter((s) => shown(s, a).length > 0);

/** Only the answers that are still asked: one hidden by a later change is dropped. */
export function usedAnswers(kind: FormKind, a: Answers): Answers {
  const used: Answers = {};
  for (const step of stepsFor(kind, a)) {
    for (const f of shown(step, a)) {
      const v = (a[f.key] || '').trim().replace(/\s+/g, ' ');
      if (v) used[f.key] = v;
    }
  }
  return used;
}
