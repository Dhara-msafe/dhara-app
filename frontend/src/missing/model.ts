/**
 * Missing person: the questions, and the plain rules around them.
 *
 * No phone or browser code here, so everything can be tested on its own.
 * Answers are plain strings saved on the device. A choice is stored as its
 * English word; several choices are joined with ", ". Older saved drafts use
 * some of the same keys and still open (see migrateAnswers).
 */
export type Answers = Record<string, string>;
export type StepId = 'who' | 'when' | 'where' | 'looks' | 'clothes' | 'health' | 'phone';

export type Field = {
  key: string;
  label: string;
  kind: 'text' | 'choice' | 'date' | 'place';
  hint?: string;
  options?: readonly string[];
  /** More than one choice can be on. */
  multi?: boolean;
  /** Numbers only: no microphone, number keyboard. */
  number?: boolean;
  long?: boolean;
  /** Shown only when this is true for the answers so far. */
  when?: (a: Answers) => boolean;
};

export type Step = { id: StepId; title: string; sub?: string; fields: Field[]; more?: { label: string; hint: string; fields: Field[] } };

const YES_NO = ['No', 'Yes', 'Not sure'] as const;
const text = (key: string, label: string, extra: Partial<Field> = {}): Field => ({ key, label, kind: 'text', ...extra });
const choice = (key: string, label: string, options: readonly string[], extra: Partial<Field> = {}): Field =>
  ({ key, label, kind: 'choice', options, ...extra });

export const RELATIONS = ['Son', 'Daughter', 'Husband', 'Wife', 'Brother', 'Sister', 'Parent', 'Friend', 'Other'] as const;

export const STEPS: Step[] = [
  {
    id: 'who', title: 'Who is missing?',
    fields: [
      text('missing_name', 'Full name'),
      text('age', 'Age (a guess is fine)', { number: true }),
      choice('gender', 'Gender', ['Male', 'Female', 'Other']),
      choice('relationship', 'This person is my', RELATIONS),
      text('relationship_other', 'How do you know this person?', { when: (a) => a.relationship === 'Other' }),
      text('also_called', 'Also called (nickname)'),
    ],
    more: {
      label: 'Add more about {name}', hint: 'Parents, home address, school or job',
      fields: [
        text('father_name', "Father's name"),
        text('mother_name', "Mother's name"),
        text('home_address', 'Home address'),
        text('school_work', 'School, college or work'),
        text('nationality', 'Nationality'),
        choice('married', 'Married?', ['No', 'Yes']),
        text('languages', 'Languages spoken'),
        text('habits', 'Habits the police should know'),
      ],
    },
  },
  {
    id: 'when', title: 'When was {name} last seen?',
    fields: [
      { key: 'last_seen_date', label: 'Date', kind: 'date' },
      text('last_seen_time', 'About what time?', { hint: 'For example 6 in the evening' }),
      text('seen_with', 'Last seen with'),
      text('seen_with_mobile', 'Their mobile number', { number: true, when: (a) => !!a.seen_with }),
      text('what_happened', 'What happened? Tell it in your own words', { long: true }),
      choice('threat', 'Do you think someone took or threatened {name}?', YES_NO),
      text('threat_who', 'Who, and why do you think so?', { long: true, when: (a) => a.threat === 'Yes' }),
    ],
  },
  {
    id: 'where', title: 'Where was {name} last seen?',
    fields: [
      { key: 'last_seen_place', label: 'Place, area or landmark', kind: 'place' },
      choice('travel_mode', 'How was {name} travelling?', ['Walking', 'Bicycle', 'Bike or car', 'Auto or taxi', 'Bus', 'Train', 'Not known']),
    ],
  },
  {
    id: 'looks', title: 'What does {name} look like?', sub: 'Choose what you know.',
    fields: [
      text('height', 'Height'),
      text('weight', 'Weight (a guess)'),
      choice('build', 'Build', ['Thin', 'Medium', 'Heavy']),
      choice('skin_tone', 'Skin tone', ['Fair', 'Medium', 'Dark']),
      choice('hair', 'Hair', ['Black', 'Brown', 'Grey', 'Coloured', 'Bald']),
      text('distinguishing_marks', 'Marks, scars or tattoos'),
    ],
    more: {
      label: 'Add more about looks', hint: 'Face, eyes, beard, glasses, teeth',
      fields: [
        choice('face', 'Face', ['Round', 'Oval', 'Long', 'Square']),
        choice('eyes', 'Eyes', ['Black', 'Brown', 'Light']),
        choice('hair_length', 'Hair length', ['Short', 'Medium', 'Long']),
        choice('beard', 'Beard or moustache', ['None', 'Moustache', 'Beard', 'Both']),
        choice('wears', 'Wears', ['Glasses', 'Hearing aid', 'None'], { multi: true }),
        text('features', 'Anything about nose, ears or teeth'),
        text('speech_walk', 'How {name} speaks or walks'),
      ],
    },
  },
  {
    id: 'clothes', title: 'What was {name} wearing?', sub: 'Say the colour too, if you remember.',
    fields: [
      text('clothes_top', 'Top (shirt, kurta, saree)'),
      text('clothes_bottom', 'Bottom (jeans, salwar, skirt)'),
      text('clothes_shoes', 'Shoes or slippers'),
      text('jewellery', 'Jewellery, watch or cap'),
      text('bag', 'Bag or things carried'),
      choice('carried', 'Did {name} carry?', ['Money', 'ID card', 'Bank card', 'Not known'], { multi: true }),
    ],
  },
  {
    id: 'health', title: 'Does {name} need special care?', sub: 'This tells the police how urgent the search is.',
    fields: [
      choice('health', 'Tap any that fit',
        ['Needs daily medicine', 'Memory loss', 'Mental health', 'Cannot hear', 'Cannot speak', 'Cannot see well', 'Trouble walking', 'Pregnant', 'None'], { multi: true }),
      text('illness', 'Which illness or medicine?', { when: (a) => !!a.health && a.health !== 'None' }),
      choice('self_harm', 'Are you worried that {name} may be in danger of hurting themselves?', YES_NO),
    ],
  },
  {
    id: 'phone', title: 'What can help find {name}?',
    fields: [
      text('mobile_number', "{name}'s mobile number", { number: true }),
      choice('phone_state', 'Phone now', ['Ringing', 'Switched off', 'Left at home', 'Not known'], { when: (a) => !!a.mobile_number }),
      text('vehicle', 'Vehicle and its number'),
      text('possible_destination', 'Where might {name} have gone?'),
      text('reason_if_known', 'Any reason you know of?'),
      text('social', 'Instagram, Facebook or other accounts'),
      text('friends', 'Friends and their numbers', { long: true }),
      choice('previous_missing', 'Gone missing before?', YES_NO),
    ],
  },
];

export const QUICK_STEPS: StepId[] = ['who', 'when', 'where'];
export const DETAIL_STEPS: StepId[] = ['looks', 'clothes', 'health', 'phone'];
export const PAPERS = ['ID of the missing person', 'Birth certificate, for a child', 'My own ID card', 'Medical papers', 'Last messages or call list'] as const;
export const stepById = (id: string | undefined): Step => STEPS.find((s) => s.id === id) ?? STEPS[0];
export const stepFields = (step: Step): Field[] => [...step.fields, ...(step.more?.fields ?? [])];

/** Every word that can be stored by tapping a choice. */
export const CHOICES: ReadonlySet<string> = new Set([
  ...STEPS.flatMap(stepFields).flatMap((f) => f.options ?? []), ...PAPERS,
]);

/** Drafts saved by the earlier 18-question version. */
export function migrateAnswers(saved: Answers): Answers {
  const a = { ...saved };
  for (const k of Object.keys(a)) if (typeof a[k] !== 'string' || a[k] === '—') delete a[k];
  if (a.relationship && !(RELATIONS as readonly string[]).includes(a.relationship)) {
    a.relationship_other = a.relationship_other || a.relationship;
    a.relationship = 'Other';
  }
  return a;
}

const latinDigits = (s: string) => s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));

/** Age in years, or null when no number was given. */
export function ageInYears(age: string | undefined): number | null {
  const s = latinDigits(age ?? '');
  const n = s.match(/\d+/);
  if (!n) return null;
  return /month|week|day|महीन|महिन|दिन|दिवस/i.test(s) && !/year|साल|वर्ष/i.test(s) ? 0 : Number(n[0]);
}
export function isChild(a: Answers): boolean {
  const years = ageInYears(a.age);
  return years === null ? a.is_minor === 'YES' : years < 18;
}
export const hasChoice = (a: Answers, key: string, option: string) => (a[key] ?? '').split(', ').includes(option);

/** Tapping a choice: on, off, and "None" / "Not known" standing alone. */
export function toggleChoice(current: string | undefined, option: string, multi = false): string {
  if (!multi) return current === option ? '' : option;
  const alone = (o: string) => o === 'None' || o === 'Not known';
  const list = (current ?? '').split(', ').filter(Boolean);
  if (list.includes(option)) return list.filter((o) => o !== option).join(', ');
  return alone(option) ? option : [...list.filter((o) => !alone(o)), option].join(', ');
}

/** What is still needed before a complaint can be made, step by step. */
export function missingBasics(a: Answers, hasPin: boolean, step?: StepId): string[] {
  const need: [StepId, string, boolean][] = [
    ['who', 'missing_name', !!a.missing_name?.trim()],
    ['who', 'age', !!a.age?.trim() && (ageInYears(a.age) ?? 0) <= 120],
    ['who', 'relationship', !!a.relationship && (a.relationship !== 'Other' || !!a.relationship_other?.trim())],
    ['when', 'last_seen_date', !!a.last_seen_date?.trim()],
    ['where', 'last_seen_place', !!a.last_seen_place?.trim() || hasPin],
  ];
  return need.filter(([s, , ok]) => !ok && (!step || s === step)).map(([, key]) => key);
}
export function firstOpenStep(a: Answers, hasPin: boolean): StepId | null {
  return QUICK_STEPS.find((s) => missingBasics(a, hasPin, s).length > 0) ?? null;
}

/** Where a saved report stands, and the screen that carries it on. */
export function reportProgress(a: Answers, hasPin: boolean, filed: boolean): { status: string; route: string } {
  if (filed) return { status: 'FIR saved', route: '/missing/follow-up' };
  const open = firstOpenStep(a, hasPin);
  return {
    status: a.declaration ? 'Complaint draft ready' : 'Complaint started',
    route: open ? `/missing/interview?step=${open}` : a.declaration ? '/missing/result' : '/missing/choose',
  };
}

export const firstName = (a: Answers) => (a.missing_name ?? '').trim().split(/\s+/)[0] || '';

const two = (n: number) => String(n).padStart(2, '0');
export const formatDate = (d: Date) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
export function parseDate(s: string | undefined): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s ?? '').trim());
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getDate() === Number(m[1]) ? d : null;
}
export function daysMissing(a: Answers, now = new Date()): number | null {
  const d = parseDate(a.last_seen_date);
  if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - d.getTime()) / 86400000));
}

/** Weeks of a month for the small calendar, Monday first; null = empty cell. */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// ── What goes in the letter, and on the "check your answers" page ──────────
export type RowGroup = StepId | 'papers';
type Say = (line: string) => string;

/** One stored answer in the person's language. Typed words stay as typed. */
export function showAnswer(value: string | undefined, say: Say): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  const parts = v.split(', ');
  if (parts.every((p) => CHOICES.has(p))) return parts.map(say).join(', ');
  if (/^(unknown|not known|don'?t know)\.?$/i.test(v)) return say('Not known');
  return v;
}

const ROWS: [RowGroup, string, string[]][] = [
  ['who', 'Name of the missing person', ['missing_name']],
  ['who', 'Also called', ['also_called']],
  ['who', 'Age', ['age']],
  ['who', 'Gender', ['gender']],
  ['who', 'Relation to me', ['relationship']],
  ['who', "Father's name", ['father_name']],
  ['who', "Mother's name", ['mother_name']],
  ['who', 'Home address', ['home_address']],
  ['who', 'School, college or work', ['school_work']],
  ['who', 'Nationality', ['nationality']],
  ['who', 'Married?', ['married']],
  ['who', 'Languages spoken', ['languages']],
  ['who', 'Habits', ['habits']],
  ['when', 'Last seen: date and time', ['last_seen_date', 'last_seen_time']],
  ['when', 'Last seen with', ['seen_with', 'seen_with_mobile']],
  ['when', 'Last person to see or speak with them', ['last_known_contact']],
  ['when', 'What happened', ['what_happened']],
  ['when', 'Someone may have taken or threatened them', ['threat', 'threat_who']],
  ['where', 'Last seen: place', ['last_seen_place']],
  ['where', 'Was travelling by', ['travel_mode']],
  ['looks', 'Height', ['height']],
  ['looks', 'Weight', ['weight']],
  ['looks', 'Build', ['build']],
  ['looks', 'Skin tone', ['skin_tone']],
  ['looks', 'Hair', ['hair']],
  ['looks', 'Hair length', ['hair_length']],
  ['looks', 'Face', ['face']],
  ['looks', 'Eyes', ['eyes']],
  ['looks', 'Beard or moustache', ['beard']],
  ['looks', 'Wears', ['wears']],
  ['looks', 'Nose, ears or teeth', ['features']],
  ['looks', 'Way of speaking or walking', ['speech_walk']],
  ['looks', 'Identifying marks', ['distinguishing_marks']],
  ['looks', 'Appearance and clothes', ['physical_description']],
  ['clothes', 'Clothes', ['clothes_top', 'clothes_bottom']],
  ['clothes', 'Shoes or slippers', ['clothes_shoes']],
  ['clothes', 'Jewellery, watch or cap', ['jewellery']],
  ['clothes', 'Bag or things carried', ['bag']],
  ['clothes', 'Also carrying', ['carried']],
  ['health', 'Health needs', ['health']],
  ['health', 'Illness or medicine', ['illness']],
  ['health', 'Risk of self-harm', ['self_harm']],
  ['phone', 'Mobile phone', ['mobile_number', 'phone_state']],
  ['phone', 'Mobile phone or vehicle with them', ['mobile_or_vehicle']],
  ['phone', 'Vehicle', ['vehicle']],
  ['phone', 'Where they may have gone', ['possible_destination']],
  ['phone', 'Possible reason', ['reason_if_known']],
  ['phone', 'Social media accounts', ['social']],
  ['phone', 'Friends', ['friends']],
  ['phone', 'Gone missing before', ['previous_missing']],
];

const FIELD_BY_KEY = new Map(STEPS.flatMap(stepFields).map((f) => [f.key, f]));

/** Only what was answered. A follow-up answer whose question is now hidden is left out. */
export function answerRows(a: Answers, say: Say): { group: RowGroup; label: string; value: string }[] {
  return ROWS.map(([group, label, keys]) => {
    const values = keys.map((key) => {
      if (FIELD_BY_KEY.get(key)?.when?.(a) === false) return '';
      if (key === 'relationship' && a.relationship === 'Other') return a.relationship_other?.trim() || say('Other');
      return showAnswer(a[key], say);
    }).filter(Boolean);
    return { group, label, value: values.join(', ') };
  }).filter((r) => r.value);
}
export const papersList = (a: Answers) => (a.papers ?? '').split('; ').filter((p) => (PAPERS as readonly string[]).includes(p));
export const togglePaper = (a: Answers, paper: string) => {
  const list = papersList(a);
  return (PAPERS as readonly string[]).filter((p) => (p === paper ? !list.includes(p) : list.includes(p))).join('; ');
};
