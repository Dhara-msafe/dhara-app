/**
 * What may leave the device when someone asks their circle for help, and the
 * words of the message. Plain functions, no phone or browser code.
 * Never here: illness, home address, school or what the family suspects.
 */
import { ARABIC_LETTERS } from '../lang/rtl';
import { showAnswer, type Answers } from './model';
import type { Say } from './words';

export type ShareDetails = { name: string; age: string; last_seen: string; wearing: string; contact_phone: string };
export type PosterFields = {
  fir_number: string; station_name: string; station_phone: string; looks: string; lang: string;
  contact_phone: string; contact_name: string; gender: string; also_called: string; travel: string; languages: string; vehicle: string;
};

/** Keeps a name, date or number in one piece inside a line written from right to
 *  left. Without it "98000 00001" shows as "00001 98000". `line` is the text around it. */
export const inOnePiece = (value: string, line: string) => (value && ARABIC_LETTERS.test(line) ? `\u2068${value}\u2069` : value);
/** A label and what was answered. */
export const labelled = (label: string, value: string) => `${label}: ${inOnePiece(value, label)}`;

const join = (a: Answers, keys: string[], say: Say, by = ', ') => keys.map((k) => showAnswer(a[k], say)).filter(Boolean).join(by);

export const shareDetails = (a: Answers, say: Say): ShareDetails => ({
  name: (a.missing_name ?? '').trim(),
  age: showAnswer(a.age, say),
  last_seen: join(a, ['last_seen_date', 'last_seen_time', 'last_seen_place'], say),
  wearing: join(a, ['clothes_top', 'clothes_bottom', 'clothes_shoes', 'jewellery', 'bag'], say),
  contact_phone: (a.reporter_mobile ?? '').trim(),
});

/** The message, one line each, exactly as it is shown before it is sent. */
export function circleMessage(d: ShareDetails, owner: string, say: Say): string[] {
  const first = d.name.split(/\s+/)[0];
  return [
    say('{who} is asking for your help.', { who: owner }),
    say('{full} is missing', { full: d.name }),
    d.age && labelled(say('Age'), d.age),
    d.last_seen && labelled(say('Last seen'), d.last_seen),
    d.wearing && labelled(say('Wearing'), d.wearing),
    d.contact_phone
      ? say('If you see {first}, call 112 first. Then call {who} on {phone}.', { first, who: owner, phone: inOnePiece(d.contact_phone, say('Age')) })
      : say('If you see {first}, call 112 first.', { first }),
  ].filter(Boolean) as string[];
}
