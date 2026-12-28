/**
 * After a police complaint is ready: the one other letter that fits it, and
 * the answers it can reuse, so nobody types the same thing twice.
 */
import type { DraftType } from '../drafts';

export type ComplaintSession = { incident_types?: string[]; slots?: Record<string, unknown> };
type Answers = Record<string, string>;
/** `goesTo` is shown on the card: none of these letters is for the police. */
export type ExtraLetter = { type: DraftType; title: string; goesTo: string; why: string; answers: Answers };

/** What the interview stores when a question was skipped or had no answer. */
const NO_ANSWER = new Set([
  'skip', "i don't remember", 'no money was lost', 'not known', 'no witnesses', 'not available right now',
  "don't have them right now", "don't have any contact details", "don't have one", 'no additional details',
  'not identified by complainant', 'no children involved', "don't know imei", 'none', 'no', 'unknown',
]);

function answer(c: ComplaintSession, slot: string): string {
  const raw = c.slots?.[slot];
  const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  return /^n\/a/i.test(text) || NO_ANSWER.has(text.toLowerCase().replace(/[.]+$/, '')) ? '' : text;
}

/** Only the answers we have: an empty one would hide the name from the profile. */
const known = (a: Answers): Answers => Object.fromEntries(Object.entries(a).filter(([, v]) => v));

const joined = (...parts: string[]) => parts.filter(Boolean).join(', ');

const about = (c: ComplaintSession): Answers => ({
  sender_name: answer(c, 'informant_name'),
  sender_phone: answer(c, 'informant_phone'),
  sender_address: answer(c, 'informant_address'),
});

const when = (c: ComplaintSession) => joined(answer(c, 'incident_date'), answer(c, 'incident_time'));
const place = (c: ComplaintSession) => answer(c, 'incident_place_text') || answer(c, 'incident_gps_address');

/** "Rs 18,000 from my SBI account ending 1234" gives 18000. A bare number counts only when it is the whole answer. */
export function amountIn(text: string): string {
  const found = text.match(/(?:₹|\brs\.?|\binr)\s*(\d[\d,]*)(?!\s*(?:lakh|crore|k\b))/i)
    || text.match(/(\d[\d,]*)\s*(?:rupees|\/-)/i) || text.match(/^(\d[\d,]*)$/);
  return found ? found[1].replace(/,/g, '') : '';
}

/** The UPI ID, or the last 4 digits when the person said they are the last ones. */
export function accountIn(text: string): string {
  const upi = text.match(/[\w.-]+@[a-z]{2,}/i);
  const last = text.match(/(?:ending(?: in| with)?|last (?:4|four)(?: digits)?(?: are| is)?)\D{0,3}(\d{4})\b/i);
  return upi ? upi[0] : last ? last[1] : '';
}

export function spAnswers(c: ComplaintSession): Answers {
  return known({
    ...about(c),
    incident_date: answer(c, 'incident_date'),
    incident_place: place(c),
    offence_desc: answer(c, 'description'),
  });
}

export const phoneStolen = (c: ComplaintSession) =>
  !!c.incident_types?.some((t) => t === 'theft' || t === 'robbery') &&
  /phone|mobile|iphone|फ़ोन|फोन|मोबाइल|मोबाईल|தொலைபேசி|மொபைல்/i.test(answer(c, 'theft_items'));

export function extraLetter(c: ComplaintSession): ExtraLetter | null {
  const types = new Set(c.incident_types || []);
  const story = answer(c, 'description');

  if (types.has('domestic_violence')) {
    return {
      type: 'domestic_violence',
      title: 'Application for protection at home',
      goesTo: 'the court, through the Protection Officer',
      why: 'For a woman: ask the court for safety, a place to stay and money. A police complaint does not give these.',
      answers: known({
        ...about(c), respondent: answer(c, 'accused'),
        incidents: [story.replace(/[.\s]+$/, ''), answer(c, 'dv_duration') && `How long it has been happening: ${answer(c, 'dv_duration')}`].filter(Boolean).join('. '),
      }),
    };
  }
  if (types.has('posh')) {
    return {
      type: 'workplace_harassment',
      title: 'Complaint to the committee at your workplace',
      goesTo: 'your workplace committee, not the police',
      why: 'For a woman: give it within 3 months of the last incident. You can do this and the police complaint.',
      answers: known({
        ...about(c), employer: answer(c, 'posh_employer'), respondent: answer(c, 'accused'),
        respondent_job: answer(c, 'posh_role'), incidents: story, last_date: answer(c, 'incident_date'),
        witnesses: answer(c, 'witnesses'),
      }),
    };
  }
  const money = answer(c, 'cyber_amount');
  const transaction = answer(c, 'transaction_ids');
  // A phone number says who called, not where the money went; a UPI ID does.
  const paidTo = answer(c, 'scammer_contact').match(/[\w.-]+@[a-z]{2,}(?![\w.])/i)?.[0] || '';
  if (types.has('cyber_fraud') && (money || transaction)) {
    return {
      type: 'bank_fraud',
      title: 'Letter to your bank',
      goesTo: 'your bank, not the police',
      why: 'Call 1930 and your bank now. Then use this draft to report it to the bank in writing.',
      answers: known({
        ...about(c), txn_date: when(c), amount: amountIn(money), account: accountIn(money),
        txn_id: transaction, paid_to: paidTo, how: story,
      }),
    };
  }
  if (types.has('consumer_fraud')) {
    return {
      type: 'consumer_notice',
      title: 'Notice to the shop or company',
      goesTo: 'the shop or company, not the police',
      why: 'Ask them for a refund, a repair or a replacement.',
      answers: known({
        ...about(c), seller_name: answer(c, 'consumer_company'), bill_no: answer(c, 'consumer_order_id'),
        amount: amountIn(money), problem: story,
      }),
    };
  }
  return null;
}

// Kept in memory only: these answers must never be in a web address.
let waiting: { type: string; answers: Answers } | null = null;

export function handOver(type: string, answers: Answers): void {
  waiting = { type, answers };
}

export const handedOver = (type: string): Answers => (waiting?.type === type ? waiting.answers : {});
