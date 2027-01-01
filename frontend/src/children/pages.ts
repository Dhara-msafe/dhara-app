/**
 * Children: the words of every page. What depends on the state is in
 * states.json. The law was read on 30 December 2026 and again on 1 January
 * 2027, when every line was compared with the text on indiacode.gov.in. The
 * missing-child order does not say "presumption of kidnapping": do not add it.
 * Keep the source line with the page. Do not add: the PENCIL website, a time
 * promise, anything on religion and child marriage, an officer's own mobile
 * number, or a teacher going to jail.
 */
import type { Block, Item, Page } from '../campus/pages';

const DISTRICT: Item = {
  title: 'District officer list', detail: 'Government website. Officers for missing children, district by district.',
  icon: 'location-outline', url: 'https://missionvatsalya.wcd.gov.in/state-nodal-officer',
};
const NATIONAL: Item = {
  title: 'National child rights commission', detail: 'Complain online. Not for emergencies.',
  icon: 'globe-outline', url: 'https://ncpcr.gov.in/public/lodge-complaints',
};
const LEGAL: Item = {
  title: 'Free legal aid 15100', detail: 'A child under 18 can get a free lawyer for a case. A parent or guardian can ask.',
  icon: 'briefcase-outline', call: '15100',
};
const WOMEN: Item = {
  title: "Women's helpline 181", detail: 'For girls too. Ask for the nearest One Stop Centre.',
  icon: 'call-outline', call: '181', notIn: ['WB'],
};
const CHILDLINE: Item = {
  title: 'Child helpline 1098', detail: 'Free, day and night, in every state. If no one answers, call 112.', icon: 'heart-outline', call: '1098',
};

const call1098 = (detail: string): Item => ({ title: 'Call 1098', detail, call: '1098' });
const danger: Block = { t: 'emergency', label: 'Child in danger now? Call 112' };
const now: Block = { t: 'h', text: 'Do this now' };
const law: Block = { t: 'h', text: 'What the law says' };
const who: Block = { t: 'h', text: 'Who else can help' };
const POLICE_DRAFT: Block = { t: 'go', label: 'Make a draft police complaint', to: '/fir-draft' };

/** The main page. */
export const FIRST_CALL = CHILDLINE;
export const FREE_LEGAL = LEGAL;
export const STATE_HELP = { district: DISTRICT, national: NATIONAL, nationalPhone: '011-23478250' };

export const CHILD_PAGES: Record<string, Page> = {
  'sexual-abuse': {
    title: 'Sexual abuse of a child',
    blocks: [
      danger,
      {
        t: 'box', title: 'Listen to the child',
        text: 'Stay calm. Say it is not their fault. Do not ask again and again, and do not question the person they name.',
      },
      now,
      {
        t: 'steps', items: [
          { title: 'Tell the police', detail: 'Call 112 or go to any police station', call: '112' },
          call1098('For support. Tell the police as well: 1098 alone is not enough.'),
          { title: 'See a doctor soon', detail: 'The medical check can be done before an FIR. A girl is checked by a woman doctor.' },
          { title: 'Keep proof safe', detail: 'Clothes, chats, dates. Do not forward pictures of the child to anyone.' },
        ],
      },
      { t: 'h', text: 'How the child is protected' },
      {
        t: 'facts', items: [
          { title: 'At home, not the station', detail: 'Police take the statement at home or where the child chooses, by a woman officer as far as possible, and not in uniform', icon: 'home-outline' },
          { title: 'With someone they trust', detail: 'A parent or another trusted person is there. A child is not kept in a police station at night.', icon: 'people-outline' },
          { title: 'Name kept private', detail: "Do not post the child's name, photo, school or address", icon: 'lock-closed-outline' },
        ],
      },
      who,
      {
        t: 'facts', items: [
          { title: 'Sexual abuse complaint form', detail: 'National child rights commission. It does not replace the police.', icon: 'globe-outline', url: 'https://ncpcr.gov.in/pocso/public/' },
          WOMEN, LEGAL,
        ],
      },
      {
        t: 'box', title: 'Everyone who knows must tell the police',
        text: 'An adult who knows and does not report can get up to 6 months in jail, a fine, or both. A child is not punished for this.',
      },
      { t: 'src', text: 'Source: POCSO Act, 2012, sections 19, 21, 23, 24, 26 and 27' },
    ],
  },
  hurt: {
    title: 'Beaten or neglected',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          call1098('Say where the child is and what you saw. If no one answers, call 112.'),
          { title: 'See a doctor if the child is hurt', detail: 'Keep the papers' },
          { title: 'Go to the police', detail: 'Any police station, if the child is hurt or not safe' },
        ],
      },
      POLICE_DRAFT,
      law,
      {
        t: 'box', title: 'Cruelty to a child is a crime',
        text: 'It covers a person in charge of a child who beats, abandons or knowingly neglects the child in a way that is likely to make the child suffer. Up to 3 years in jail, a fine of Rs 1 lakh, or both. It can be more for serious harm.',
      },
      who,
      { t: 'facts', items: [DISTRICT, NATIONAL, WOMEN, LEGAL] },
      { t: 'src', text: 'Source: Juvenile Justice Act, 2015, section 75' },
    ],
  },
  missing: {
    title: 'Child is missing',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          { title: 'Go to any police station now', detail: 'You do not have to wait. Carry a photo of the child.' },
          { title: 'Ask for an FIR', detail: 'And a free copy of it' },
          call1098('Tell them the name, age, clothes and last place'),
        ],
      },
      { t: 'go', label: 'Make a draft complaint', to: '/missing', main: true },
      law,
      {
        t: 'box', title: 'No waiting time',
        text: 'In 2026 the Supreme Court told every police station to register an FIR as soon as it hears that a person is missing, child or adult. The FIR must include the law on kidnapping, abduction or trafficking.',
      },
      who,
      {
        t: 'facts', items: [
          DISTRICT,
          { title: 'Report on Mission Vatsalya', detail: 'Government website for missing and found children. Go to the police first.', icon: 'globe-outline', url: 'https://missionvatsalya.wcd.gov.in/citizen-login' },
          LEGAL,
        ],
      },
      { t: 'src', text: 'Source: Supreme Court, G. Ganesh v. State of Tamil Nadu, 22 May 2026 and 5 August 2026; Bharatiya Nagarik Suraksha Sanhita, 2023, section 173' },
    ],
  },
  found: {
    title: 'Found a child',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          call1098('Tell them where the child is'),
          { title: 'Or tell the police', detail: 'Call 112 or go to any police station', call: '112' },
          { title: 'Stay with the child', detail: 'Somewhere safe, with other people around, until help comes' },
        ],
      },
      { t: 'box', title: 'Do not', list: ['take the child home to keep', "post the child's photo or name"] },
      law,
      {
        t: 'box', title: 'Tell someone within 24 hours',
        text: 'If a lost or abandoned child is with you, tell 1098, the police, the Child Welfare Committee or the District Child Protection Unit. Not telling can mean up to 6 months in jail, a fine of Rs 10,000, or both.',
      },
      who,
      {
        t: 'facts', items: [
          DISTRICT,
          { title: 'Report on Mission Vatsalya', detail: 'Government website for missing and found children', icon: 'globe-outline', url: 'https://missionvatsalya.wcd.gov.in/citizen-login' },
        ],
      },
      { t: 'src', text: 'Source: Juvenile Justice Act, 2015, sections 32 to 34 and 74' },
    ],
  },
  online: {
    title: 'Online abuse or blackmail',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          { title: 'Do not pay', detail: 'Do not send more pictures. Stop replying.' },
          { title: 'Keep the proof', detail: "Screenshots of the chat, the profile link and dates. Do not save or forward a child's sexual pictures. Tell the police where they are." },
          { title: 'Tell the police', detail: 'Any police station, or call 112', call: '112' },
          call1098('For support, day and night'),
        ],
      },
      { t: 'go', label: 'Help with blackmail', to: '/fraud-checklist/blackmail', main: true },
      law,
      { t: 'box', text: "Sharing a child's sexual pictures is a crime." },
      who,
      {
        t: 'facts', items: [
          { title: 'Cybercrime website', detail: "You can report a child's sexual pictures or videos without your name. A report here is not an FIR.", icon: 'globe-outline', url: 'https://cybercrime.gov.in' },
          { title: 'Lost money? Call 1930', detail: 'Only for money lost online', icon: 'phone-portrait-outline', call: '1930' },
          LEGAL,
        ],
      },
      { t: 'src', text: 'Source: POCSO Act, 2012, section 15; Information Technology Act, 2000, section 67B; Home Ministry guide to the cybercrime website' },
    ],
  },
  work: {
    title: 'Made to work',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          call1098('Say where the child works and what they do'),
          { title: 'Or tell the police', detail: 'Call 112 or go to any police station', call: '112' },
        ],
      },
      law,
      {
        t: 'facts', items: [
          { title: 'Under 14', detail: "No work. A child may help in the family's own safe work after school or in holidays, or be an artist (not in a circus) if it does not affect school." },
          { title: '14 to 18', detail: 'No dangerous work' },
          { title: 'The employer', detail: '6 months to 2 years in jail, or a fine of Rs 20,000 to 50,000 (up to 1 lakh in Gujarat), or both. The next time, 1 to 3 years in jail.' },
        ],
      },
      who,
      { t: 'facts', items: [DISTRICT, NATIONAL, LEGAL] },
      { t: 'src', text: 'Source: Child and Adolescent Labour Act, 1986, sections 3, 3A and 14' },
    ],
  },
  marriage: {
    title: 'Child marriage',
    blocks: [
      { t: 'emergency', label: 'About to happen? Call 112' },
      { t: 'box', title: 'It is a child marriage when', text: 'the girl is under 18 or the boy is under 21.' },
      now,
      {
        t: 'steps', items: [
          call1098('Say where and when the wedding is'),
          { title: 'Tell the police', detail: 'They can arrest without a warrant', call: '112' },
          { title: 'Ask a magistrate to stop it', detail: 'Anyone who knows about it can ask. Free legal aid: 15100.', call: '15100' },
        ],
      },
      law,
      { t: 'box', title: 'Arranging or allowing it is a crime', text: 'Up to 2 years in jail and a fine of up to Rs 1 lakh. A woman in charge of the child who allows it can be fined but not jailed, except in Karnataka.' },
      { t: 'h', text: 'Already married?' },
      { t: 'notice' },
      who,
      {
        t: 'facts', items: [
          { title: 'Child marriage website', detail: "Government website. It asks for your name, phone, email and the parent's name.", icon: 'globe-outline', url: 'https://stopchildmarriage.wcd.gov.in/publicComplaint' },
          LEGAL,
        ],
      },
      { t: 'src', text: 'Source: Prohibition of Child Marriage Act, 2006, sections 2, 3, 9 to 11, 13 and 15' },
    ],
  },
  school: {
    title: 'Hurt at school',
    blocks: [
      danger,
      now,
      {
        t: 'steps', items: [
          { title: 'See a doctor first if the child is hurt', detail: 'Keep the papers and take photos of the injury' },
          { title: 'Write to the school', detail: 'To the head. Say what happened and when. Keep a copy.' },
          { title: 'Tell the local education office', detail: 'In writing, if the school does not act' },
          { title: 'Go to the police', detail: 'If the injury is serious' },
        ],
      },
      POLICE_DRAFT,
      law,
      {
        t: 'box', title: 'Hitting and shaming are banned',
        text: 'This law is for children aged 6 to 14. A school must not punish them physically or harass them mentally. Staff who do can face action under their service rules.',
      },
      who,
      { t: 'facts', items: [CHILDLINE, NATIONAL, LEGAL] },
      { t: 'src', text: 'Source: Right to Education Act, 2009, sections 2, 17 and 32' },
    ],
  },
  'under-18': {
    title: 'Are you under 18?',
    blocks: [
      { t: 'box', title: 'It is not your fault', text: 'You can ask for help even if someone told you to keep it secret.' },
      { t: 'emergency' },
      {
        t: 'facts', items: [
          { title: 'Talk to someone: 1098', detail: 'Free, day and night. You can call by yourself.', icon: 'heart-outline', call: '1098' },
          { title: 'Feeling very low: 14416', detail: 'Tele-MANAS. Free, day and night.', icon: 'chatbubble-outline', call: '14416' },
        ],
      },
      {
        t: 'box', title: 'Tell a grown-up you trust',
        text: 'A parent, teacher, relative or neighbour. If they do not help, tell another one, or call 1098.',
      },
      { t: 'h', text: 'What is happening?' },
      {
        t: 'facts', items: [
          { title: 'Someone touches me', detail: 'In a way I do not want, or shows me sexual things', icon: 'hand-left-outline', to: '/children/sexual-abuse?me=1' },
          { title: 'Someone hurts me', detail: 'Or nobody looks after me', icon: 'home-outline', to: '/children/hurt?me=1' },
          { title: 'Someone has my pictures', detail: 'Or scares me online', icon: 'phone-portrait-outline', to: '/children/online?me=1' },
          { title: 'They want me to marry', detail: 'Or I am already married', icon: 'calendar-outline', to: '/children/marriage?me=1' },
          { title: 'I am made to work', detail: 'What the law says', icon: 'briefcase-outline', to: '/children/work?me=1' },
          { title: 'I am hurt at school', detail: 'Hit or shamed by staff', icon: 'people-outline', to: '/children/school?me=1' },
        ],
      },
    ],
  },
};

/** What a child sees on a page opened from "Are you under 18?": help and rights
 *  only, no way into the drafting tools. */
export const forChild = (blocks: Block[]) => blocks.filter((b) => b.t !== 'go');

/** Lines that do not hold in this state are left out. */
export function forState(block: Block, code: string | null): Block {
  if (block.t !== 'steps' && block.t !== 'facts') return block;
  return { ...block, items: block.items.filter((x) => !code || !x.notIn?.includes(code)) };
}
