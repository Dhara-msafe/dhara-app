/** The two letters of Campus safety. Built on the device from fixed words,
 *  like src/drafts.ts. They carry no app name. */
import { attached, detail, given, numbered, signed, today, val, type LetterSpec } from '../letterParts';

export type CampusLetterType = 'campus_ragging' | 'campus_harassment';

const FIELDS: LetterSpec['fields'] = [
  { key: 'sender_name', label: 'Your full name', placeholder: 'Anita Sharma' },
  { key: 'course', label: 'Your course and year', placeholder: 'B.Sc., first year' },
  { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' },
  { key: 'college', label: 'Name and city of the college', placeholder: 'Government Degree College, Warangal' },
  { key: 'when', label: 'When did it happen?', placeholder: '28-12-2026, at night' },
  { key: 'place', label: 'Where did it happen?', placeholder: 'College hostel, second floor' },
  { key: 'who', label: 'Who did it (leave empty if you do not know)', placeholder: 'Names, year or room number' },
  { key: 'what', label: 'What happened?', placeholder: 'Write it in your own words', multiline: true },
  { key: 'witness', label: 'Who saw it (leave empty if nobody)', placeholder: 'Names' },
  { key: 'papers', label: 'Proof you are attaching (leave empty if none)', placeholder: 'screenshots, photos, medical papers' },
];

const letter = (v: Record<string, string>, to: string, subject: string, ask: string[]) => `Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'course')}
Mobile: ${val(v, 'sender_phone')}

To:
${to}
${val(v, 'college')}

Subject: ${subject}

Respected Sir or Madam,

${numbered([
    `This happened on ${given(v, 'when') || '____________'}, at ${given(v, 'place') || '____________'}:\n   ${given(v, 'what') || '____________'}.${detail(v, 'Who did it', 'who')}${detail(v, 'Who saw it', 'witness')}`,
    ...ask,
    attached(v),
  ])}

${signed(v)}`;

export const CAMPUS_LETTERS: LetterSpec<CampusLetterType>[] = [
  {
    type: 'campus_ragging',
    group: 'notice',
    title: 'Ragging complaint to your college',
    subtitle: 'To the head of the college',
    icon: 'people-outline',
    deadline: 'In danger now? Call 112 first. You can also call the ragging helpline, 1800-180-5522, day or night.',
    fields: FIELDS,
    build: (v) => letter(v, 'The Head of the Institution', 'Complaint of ragging', [
      'Please act on this under the UGC Regulations on Curbing the Menace of Ragging in Higher Educational Institutions, 2009.',
      'If this shows a crime, please file an FIR within 24 hours, as regulation 7 requires.',
      'Please keep my name private and keep me safe.',
    ]),
    howToSend: [
      'Check every detail, then sign it.',
      'Give it to the head of the college, or email it to the address on the college website.',
      'Ask for a copy with the date it was received. Keep it.',
      'No action? Call the ragging helpline, 1800-180-5522, and tell them you have written to the college.',
    ],
  },
  {
    type: 'campus_harassment',
    group: 'notice',
    title: 'Sexual harassment complaint to the college committee',
    subtitle: 'To the Internal Complaints Committee',
    icon: 'shield-outline',
    keepOffDevice: true,
    deadline: 'Give it within 3 months of what happened. The committee can allow up to 3 more months if something stopped you.',
    fields: FIELDS,
    build: (v) => letter(v, 'The Presiding Officer\nInternal Complaints Committee', 'Complaint of sexual harassment', [
      'Please inquire into this under the UGC (Prevention, Prohibition and Redressal of Sexual Harassment of Women Employees and Students in Higher Educational Institutions) Regulations, 2015.',
      'Please keep my name private, and keep me safe while the inquiry goes on.',
    ]),
    howToSend: [
      'Check every detail, then sign it.',
      'Give it to the committee. Its members should be named on the college website or notice board.',
      'Ask for a copy with the date it was received. Keep it.',
      'You can also go to the police. You do not have to wait for the committee.',
    ],
  },
];
