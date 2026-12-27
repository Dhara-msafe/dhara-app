/**
 * Voter help: the six problems people come with, and the steps for each.
 *
 * Every statement here was checked on 27 December 2026 against official pages:
 *  - Form 6 and Form 8 with their guidelines (voters.eci.gov.in/formspdf)
 *  - Registration of Electors Rules 1960, rules 23, 26 and 27 (eci.gov.in, document 17496)
 *  - Election Commission letters: 3 November 2026 (17556, Form 6 for people who
 *    were voters before), 3 December 2026 (17570, signature, home visit, hearing)
 *  - Bombay High Court at Goa, 5 November 2026, WP 732/2026
 * Say only what these say. Never promise that an application will be accepted.
 */
import { AGE_PROOF, HOME_PROOF, listOf, type Answers, type FormKind, type Option } from './questions';

export const LINKS = {
  portal: 'https://voters.eci.gov.in/',
  search: 'https://electoralsearch.eci.gov.in/',
  track: 'https://voters.eci.gov.in/home/track',
  card: 'https://voters.eci.gov.in/home/e-epic-download',
  form6: 'https://voters.eci.gov.in/formspdf/Form_6_English.pdf',
  form8: 'https://voters.eci.gov.in/formspdf/Form_8_English.pdf',
  declaration: 'https://voters.eci.gov.in/formspdf/Declaration_Form_English.pdf',
} as const;

export type Link = { label: string; url: string };
export type GuideStep = { title: string; body: string; link?: Link };
export type VoterProblem = {
  id: 'new' | 'missing' | 'moved' | 'wrong' | 'card' | 'rejected';
  title: string;
  short: string;
  icon: 'person-add-outline' | 'search-outline' | 'home-outline' | 'create-outline' | 'card-outline' | 'close-circle-outline';
  steps: GuideStep[];
  /** Said before the form button. */
  care?: string;
  forms: { kind: FormKind; label: string }[];
};

const SEARCH: Link = { label: 'Search my name', url: LINKS.search };

export const PROBLEMS: VoterProblem[] = [
  {
    id: 'new', title: 'I am a new voter', short: 'My name was never on a voter list', icon: 'person-add-outline',
    steps: [
      { title: 'Check that you can apply', body: 'You must be an Indian citizen and 18 or older. The list counts your age on 1 January, 1 April, 1 July and 1 October. At 17 you can already apply.' },
      { title: 'Fill Form 6', body: 'It is for people applying for the first time. We ask your details and write them on the official form.' },
      { title: 'Add your photo and papers', body: 'One photo, a copy of an age paper and a copy of an address paper. Sign each copy.' },
      { title: 'Hand it in where you live', body: 'Give it to your booth officer (BLO) or the election office of your area, or fill it online.', link: { label: 'Open voters.eci.gov.in', url: LINKS.portal } },
    ],
    care: 'Indian citizen living abroad? You need Form 6A, not this one. It is on voters.eci.gov.in.',
    forms: [{ kind: 'new', label: 'Fill Form 6' }],
  },
  {
    id: 'missing', title: 'My name is missing', short: 'It was on the list before', icon: 'search-outline',
    steps: [
      { title: 'Search again', body: 'Search with your voter ID number, and also with your name and date of birth. The name may be spelled differently, or be at an old address.', link: SEARCH },
      { title: 'Ask why it is missing', body: 'Ask your booth officer (BLO) or call 1950. The reason decides what you do next.' },
      { title: 'Removed by an order?', body: 'If an officer removed your name with a written order, you can appeal. The time is short. See "My application was rejected".' },
      { title: 'On no list at all?', body: 'Form 6 is the form to ask for your name to be added.' },
    ],
    care: 'On Form 6 you sign that you apply for the first time and are on no other list. The Election Commission wrote on 3 November 2026 that people who were voters before may use it when their name is missing after the special revision (SIR). If you only moved inside the same constituency, ask the officer about Form 8 first: on 5 November 2026 the Bombay High Court at Goa said Form 6 was the wrong form for such voters. Not sure? Ask 1950 before you sign.',
    forms: [{ kind: 'new', label: 'My name is on no list: Form 6' }, { kind: 'move', label: 'I only moved: Form 8' }],
  },
  {
    id: 'moved', title: 'I moved to a new home', short: 'My name is still at the old address', icon: 'home-outline',
    steps: [
      { title: 'Check your name is still on the list', body: 'Form 8 moves a name that is on the list. If your name is gone, choose "My name is missing".', link: SEARCH },
      { title: 'Fill Form 8', body: 'It asks to remove your name at the old address and add it at the new one. Do not send Form 6 while your name is on another list.' },
      { title: 'Add an address paper', body: 'A signed copy of one paper that shows the new address.' },
      { title: 'Hand it in at the new place', body: 'It goes to the election office of the area where you live now. After approval you get a new card and return the old one.' },
    ],
    forms: [{ kind: 'move', label: 'Fill Form 8' }],
  },
  {
    id: 'wrong', title: 'My details are wrong', short: 'Name, age, photo, address and more', icon: 'create-outline',
    steps: [
      { title: 'Fill Form 8', body: 'One form can correct up to 4 things. We ask only for the ones that are wrong.' },
      { title: 'Add proof', body: 'A signed copy of a paper that shows the correct detail. For a new photo, paste one on the form.' },
      { title: 'Hand it in', body: 'To your booth officer (BLO) or the election office of your area, or online. After approval you get a new card and return the old one.' },
    ],
    care: 'To be marked as a person with disability, use part 4 of the blank Form 8. We do not ask about health here.',
    forms: [{ kind: 'fix', label: 'Fill Form 8' }],
  },
  {
    id: 'card', title: 'I lost my voter card', short: 'Or it is torn or damaged', icon: 'card-outline',
    steps: [
      { title: 'Try the digital card', body: 'The official website lets some voters download their card (e-EPIC).', link: { label: 'Download the digital card', url: LINKS.card } },
      { title: 'Lost or stolen? Report it to the police', body: 'Form 8 asks for a copy of the FIR or police report. For a torn card, you hand in the old card instead.' },
      { title: 'Fill Form 8', body: 'Choose this only if nothing else has to change. If your name or address is wrong too, correct that: the new card comes with it.' },
    ],
    forms: [{ kind: 'card', label: 'Fill Form 8' }],
  },
  {
    id: 'rejected', title: 'My application was rejected', short: 'Or an order removed my name', icon: 'close-circle-outline',
    steps: [
      { title: 'Get the written order', body: 'The officer has to give the reasons in writing. Ask for a copy, and note its date: the days count from there.' },
      { title: 'First appeal: within 15 days', body: 'Write to the District Magistrate, or the officer named in your order. Sign it and attach a copy of the order. During a revision of the list it is the officer the Election Commission has named, usually the District Election Officer. In that case you can appeal only if you were heard or had answered in writing.', link: { label: 'Appeal on voters.eci.gov.in', url: LINKS.portal } },
      { title: 'Second appeal: within 30 days', body: 'If the first appeal fails, write to the Chief Electoral Officer of your state. The 30 days count from the first decision.' },
      { title: 'Late?', body: 'Explain why in writing. The officer may still accept the appeal if the reason is good, but does not have to.' },
      { title: 'Only a paper was missing?', body: 'Ask the election office whether you can simply apply again with it.' },
    ],
    care: 'Nobody can promise that an appeal succeeds. For free legal help, call 15100. DHARA does not write the appeal.',
    forms: [],
  },
];

export const problemById = (id?: string) => PROBLEMS.find((q) => q.id === id);

// ── After the form is filled ────────────────────────────────────────────────
/** What the person still writes by hand on the paper. */
export function byHand(kind: FormKind, a: Answers): string[] {
  const list: string[] = [];
  if (kind === 'new') {
    list.push('Paste one new colour photo, 4.5 cm by 3.5 cm, white background. Do not sign on it.');
    list.push('Write your name and your relative’s name in your state’s language (parts 1a and 2a). If you leave it empty, a computer writes it and the spelling can be wrong.');
  }
  if (kind === 'fix' && listOf(a.fix_what).includes('photo')) list.push('Paste one new colour photo, 4.5 cm by 3.5 cm, white background. Do not sign on it.');
  list.push('Aadhaar part: write your number, or tick that you do not have one. We never ask for it here.');
  if (!a.seat_name) list.push('Constituency: the officer can help you with the name and number.');
  if (kind === 'new') list.push('Disability part: only if you want to fill it.');
  list.push('Write the date and place, and sign it yourself or give your left thumb print. A stamp instead of a signature is rejected.');
  return list;
}

/** Only the papers this person needs. */
export function papers(kind: FormKind, a: Answers): string[] {
  const label = (options: Option[], value: string, other?: string) =>
    (value === 'other' ? other || '' : options.find((o) => o.value === value)?.label || '');
  const list: string[] = [];
  if (kind === 'new') {
    list.push(a.age_proof === 'none'
      ? 'You have no age paper from the list: ask the election office which other paper they accept. You will have to go there in person.'
      : label(AGE_PROOF, a.age_proof, a.age_other));
  }
  if (kind === 'new' || kind === 'move') {
    list.push(a.home_proof === 'none'
      ? 'You have no address paper: an officer has to visit and check your address.'
      : label(HOME_PROOF, a.home_proof, a.home_other));
  }
  if (kind === 'fix') list.push(a.fix_paper1, a.fix_paper2);
  if (kind === 'fix' && !a.fix_paper1) list.push('The form does not name a paper for a new photo. Ask the election office if they want one.');
  if (kind === 'card') list.push(a.card_why === 'lost' ? 'Copy of the FIR or police report' : 'Your old voter card');
  return [...new Set(list.filter(Boolean))];
}

/** Is one of the papers a copy to sign? Not an old card, not a missing paper. */
export const hasCopies = (kind: FormKind, a: Answers) => (kind === 'card' ? a.card_why === 'lost'
  : kind === 'fix' ? !!a.fix_paper1
    : [a.home_proof, ...(kind === 'new' ? [a.age_proof] : [])].some((x) => x !== 'none'));

/** What the signature on the form means, in simple words. */
export const signingMeans = (kind: FormKind): string[] => [
  'You are an Indian citizen.',
  ...(kind === 'new' ? ['You live at the address on the form, since the month you gave.', 'You apply for the first time, and your name is on no other voter list.'] : []),
  'What you wrote is true. A false statement can mean up to one year in jail, a fine, or both.',
];

export const whereToGive = (kind: FormKind): string[] => [
  kind === 'move'
    ? 'Give it to the booth officer (BLO) or the election office of the area where you live now.'
    : 'Give it to your booth officer (BLO) or the election office of your area.',
  'Or type the same details online on voters.eci.gov.in.',
  'Keep the receipt number. You can follow your application with it.',
  'An officer may visit your home or call you to a hearing. The officer decides, not DHARA.',
];
