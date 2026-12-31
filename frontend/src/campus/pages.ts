/**
 * Campus safety: the pages that read the same in every state. What depends on
 * the state is in states.json. Every rule here was read twice, from two
 * separate sources, on 30 December 2026. Keep the source line with the page.
 */
export type Item = {
  title: string; detail: string; to?: string; call?: string;
  /** Opens a website. */ url?: string;
  icon?: 'heart-outline' | 'chatbubble-outline' | 'home-outline' | 'people-outline' | 'lock-closed-outline' | 'hand-left-outline' | 'phone-portrait-outline' | 'calendar-outline' | 'briefcase-outline' | 'location-outline' | 'globe-outline' | 'medkit-outline' | 'call-outline';
  /** State codes where this line is left out. */ notIn?: string[];
};
export type Block =
  | { t: 'p' | 'h' | 'src'; text: string }
  | { t: 'box'; title?: string; text?: string; list?: string[] }
  | { t: 'steps' | 'facts'; items: Item[] }
  | { t: 'times'; items: { big: string; small: string }[] }
  | { t: 'go'; label: string; to: string; main?: boolean }
  | { t: 'link'; label: string; url: string }
  | { t: 'notice' }
  | { t: 'emergency'; label?: string };

export type Page = { title: string; blocks: Block[] };

export const RAGGING_HELPLINE = '1800-180-5522';
const at = (page: string) => `/campus-safety/${page}`;
const POLICE = at('police');

export const PAGES: Record<string, Page> = {
  ragging: {
    title: 'Ragging',
    blocks: [
      { t: 'notice' },
      {
        t: 'box', title: 'It is ragging when a student', list: [
          'teases you, insults you or is rude to you',
          'makes you do something that shames you',
          'makes you do their college work',
          'makes you pay for things or takes your money',
          'hits, strips, touches or hurts you',
          'abuses you by words, messages, email or posts',
          'targets your caste, religion, colour, gender, looks, language, region or money',
        ],
        text: 'It counts in class, in the hostel, on the way to college and off campus.',
      },
      { t: 'h', text: 'What to do' },
      {
        t: 'steps', items: [
          { title: 'Call the ragging helpline', detail: '1800-180-5522. Free, day and night.', call: RAGGING_HELPLINE },
          { title: 'Write to your college', detail: 'To the head, warden or anti-ragging squad', to: '/drafts/campus_ragging' },
          { title: 'Go to the police', detail: 'If you were hurt, locked up, threatened or made to pay', to: POLICE },
        ],
      },
      { t: 'box', title: 'You can also complain online', text: 'Go to antiragging.in, or email helpline@antiragging.in. Another person can complain for you.' },
      { t: 'link', label: 'Open antiragging.in', url: 'https://www.antiragging.in/' },
      { t: 'go', label: 'What your college must do', to: at('duty') },
      { t: 'go', label: 'Keep proof', to: at('proof') },
      { t: 'src', text: 'Source: UGC rules on ragging, 2009, regulation 3, and the 2016 change' },
    ],
  },
  duty: {
    title: 'What your college must do',
    blocks: [
      {
        t: 'facts', items: [
          { title: 'Have people to help', detail: 'An Anti-Ragging Committee, and a squad that makes surprise checks (regulation 6.3)' },
          { title: 'Protect your name', detail: 'You must not be made to suffer just for reporting (regulation 6.2)' },
          { title: 'File an FIR within 24 hours', detail: 'When the complaint shows a crime (regulation 7)' },
          { title: 'Finish its own action within 7 days', detail: 'It must not wait for the police (regulation 7)' },
        ],
      },
      { t: 'h', text: 'It can punish the student' },
      {
        t: 'box', list: [
          'Suspend from class or hostel', 'Stop a scholarship, exam or result', 'Cancel the admission',
          'Remove for 1 to 4 semesters', 'Expel',
        ],
      },
      { t: 'go', label: 'College not acting?', to: at('stuck') },
      { t: 'src', text: 'Source: UGC rules on ragging, 2009, regulations 6, 7 and 9' },
    ],
  },
  harassment: {
    title: 'Sexual harassment',
    blocks: [
      {
        t: 'box', title: 'Your college must have a complaints committee',
        text: 'It is called the Internal Complaints Committee (ICC). A senior woman teacher leads it, and at least half its members are women. If a student is involved, three students sit on it.',
      },
      {
        t: 'times', items: [
          { big: '3 months', small: 'to complain in writing' },
          { big: '90 days', small: 'to finish the inquiry' },
          { big: '30 days', small: 'to appeal' },
        ],
      },
      { t: 'p', text: 'The committee can allow up to 3 more months if something stopped you.' },
      { t: 'h', text: 'What to do' },
      {
        t: 'steps', items: [
          { title: 'Find the committee', detail: 'Look at the college website or notice board, or ask the office' },
          { title: 'Give a written complaint', detail: 'Use our draft. If you cannot write it, the committee must help you.', to: '/drafts/campus_harassment' },
          { title: 'Ask to be kept safe', detail: 'The committee can ask the college to move either person, give leave, or stop them from marking your work' },
        ],
      },
      { t: 'go', label: 'What happens after you complain', to: at('after') },
      {
        t: 'box', title: 'If you are not a woman',
        text: 'These rules describe the person complaining as a woman. They also tell colleges to act on gender violence against students of all sexes. You can write to the head of the college. If students did it, it can also be ragging.',
      },
      { t: 'go', label: 'Go to the police', to: POLICE },
      { t: 'src', text: 'Source: UGC rules on sexual harassment, 2015, regulations 2 to 9' },
    ],
  },
  after: {
    title: 'After you complain',
    blocks: [
      {
        t: 'steps', items: [
          { title: 'Within 7 days', detail: 'The committee sends a copy of your complaint to the other person' },
          { title: 'Within 10 days after that', detail: 'They must reply' },
          { title: 'Within 90 days of your complaint', detail: 'The committee finishes the inquiry' },
          { title: 'Within 10 days after that', detail: 'It gives its report to the college' },
          { title: 'Within 30 days', detail: 'The college acts, or either side can appeal' },
        ],
      },
      {
        t: 'box', title: 'Good to know', list: [
          'Names of both sides and witnesses must stay private.',
          'You can ask to settle it, but never for money.',
          'Not being able to prove it does not make your complaint false. A complaint made up on purpose can be punished.',
        ],
      },
      { t: 'src', text: 'Source: UGC rules on sexual harassment, 2015, regulations 5, 8 and 11' },
    ],
  },
  national: {
    title: 'National rules',
    blocks: [
      {
        t: 'box', title: 'UGC rules on ragging, 2009',
        text: 'They cover universities, colleges and other institutions after class 12, with their hostels, canteens, playgrounds and transport. They do not cover schools.',
      },
      { t: 'h', text: 'Why they apply in every state' },
      {
        t: 'facts', items: [
          { title: 'Made under a central law', detail: 'The UGC Act, 1956, section 26' },
          { title: 'Mandatory', detail: 'The Education Minister told Parliament in 2018 that all higher education institutions must follow them' },
          { title: 'Backed by the Supreme Court', detail: 'It ordered steps against ragging in 2009, and said the criminal law must be used too' },
        ],
      },
      { t: 'h', text: 'Extra rules' },
      { t: 'box', text: "Technical colleges also follow AICTE's ragging rules. Medical colleges also follow the National Medical Commission's." },
      { t: 'go', label: 'What your college must do', to: at('duty') },
      { t: 'go', label: 'When it is a crime', to: at('crime') },
      { t: 'src', text: 'Source: Lok Sabha question 79, 23 July 2018; Supreme Court order, 2009' },
    ],
  },
  crime: {
    title: 'When it is a crime',
    blocks: [
      { t: 'p', text: 'These crimes are in the Bharatiya Nyaya Sanhita (BNS). It applies in every state.' },
      {
        t: 'facts', items: [
          { title: 'Hurting you', detail: 'Section 115. Up to 1 year, or a fine up to Rs 10,000, or both' },
          { title: 'Blocking your way', detail: 'Section 126. Up to 1 month, or a fine up to Rs 5,000, or both' },
          { title: 'Locking you in', detail: 'Section 127. Up to 1 year, or a fine up to Rs 5,000, or both' },
          { title: 'Threatening you', detail: 'Section 351. Up to 2 years, or a fine, or both. More for a threat to kill.' },
          { title: 'Insulting you to start a fight', detail: 'Section 352. Up to 2 years, or a fine, or both' },
          { title: 'Forcing you to pay', detail: 'Section 308, extortion. Up to 7 years, or a fine, or both' },
          { title: 'Sexual harassment by a man', detail: 'Section 75. Up to 3 years, or a fine, or both. For sexual remarks, up to 1 year, or a fine, or both.' },
        ],
      },
      { t: 'go', label: 'Go to the police', to: POLICE, main: true },
      { t: 'src', text: 'Source: Bharatiya Nyaya Sanhita, 2023' },
    ],
  },
  proof: {
    title: 'Keep proof',
    blocks: [
      { t: 'p', text: 'Save what you can. You can still complain without proof.' },
      {
        t: 'facts', items: [
          { title: 'Messages and calls', detail: 'Take screenshots with the name, number and date' },
          { title: 'Photos and videos', detail: 'Keep the first copy. Do not edit it.' },
          { title: 'Injuries', detail: 'See a doctor and keep the papers' },
          { title: 'What happened', detail: 'Write the date, time, place and names while you remember' },
          { title: 'Who saw it', detail: 'Note their names and numbers' },
          { title: 'Your complaint', detail: 'Keep a copy with the date it was received' },
        ],
      },
      { t: 'go', label: 'Write to your college', to: at('letter'), main: true },
      { t: 'src', text: 'Practical tips, not a legal rule.' },
    ],
  },
  stuck: {
    title: 'College not acting?',
    blocks: [
      {
        t: 'steps', items: [
          { title: 'Tell the ragging helpline', detail: 'It passes the complaint to the head and the authorities', call: RAGGING_HELPLINE },
          { title: 'Write to the university', detail: "It can take away a college's affiliation for not stopping ragging" },
          { title: 'Go to the police yourself', detail: 'You do not have to wait for the college', to: POLICE },
          { title: 'Ask for free legal aid', detail: '15100', call: '15100' },
        ],
      },
      { t: 'box', title: 'What can happen to the college', text: 'The UGC can stop grants to a college that does not follow the rules. Staff who ignore a complaint can face action.' },
      { t: 'src', text: 'Source: UGC rules on ragging, 2009, regulations 8 and 9' },
    ],
  },
  police: {
    title: 'Go to the police',
    blocks: [
      { t: 'emergency' },
      {
        t: 'facts', items: [
          { title: 'Any police station', detail: 'You can file an FIR at any station, even outside its area. It is called a Zero FIR.' },
          { title: 'Free copy', detail: 'You must get a free copy of the FIR' },
          { title: 'Take with you', detail: 'Your ID, your proof and the names you know' },
        ],
      },
      { t: 'go', label: 'Make a draft complaint', to: '/fir-draft', main: true },
      { t: 'p', text: 'It is only a draft. Check it, sign it and take it to the police yourself.' },
      { t: 'src', text: 'Source: Government of India note on the new criminal laws, July 2025' },
    ],
  },
  letter: {
    title: 'Write to your college',
    blocks: [
      { t: 'p', text: 'Pick what happened. Fill in a few boxes and we make a draft for you to copy, print or share.' },
      {
        t: 'facts', items: [
          { title: 'Ragging', detail: 'To the head of the college', to: '/drafts/campus_ragging' },
          { title: 'Sexual harassment', detail: 'To the Internal Complaints Committee', to: '/drafts/campus_harassment' },
        ],
      },
      { t: 'p', text: 'It is only a draft. DHARA does not send it to anyone.' },
    ],
  },
};

/** Numbers that work across India. 181 is not listed for West Bengal: the
 *  sources do not agree that it is running there. */
export const NATIONAL_NUMBERS: { label: string; number: string; about?: string; notIn?: string[] }[] = [
  { label: 'Emergency', number: '112' },
  { label: 'Ragging helpline', number: RAGGING_HELPLINE, about: 'free, day and night' },
  { label: "Women's helpline", number: '181', about: 'day and night', notIn: ['WB'] },
  { label: 'National Commission for Women', number: '14490', about: 'women and girls over 18' },
  { label: 'Childline', number: '1098', about: 'under 18' },
  { label: 'Tele-MANAS, mental health', number: '14416' },
  { label: 'Free legal aid', number: '15100', about: 'women, SC, ST, low income and others' },
];
