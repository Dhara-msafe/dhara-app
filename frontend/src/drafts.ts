/**
 * Ready-to-send notice drafts.
 *
 * The text is assembled HERE on the device from a fixed template — no LLM call.
 * That keeps every legal deadline and phrase deterministic (a model must never
 * invent a statutory period) and costs nothing to generate.
 *
 * Statute references are deliberately written in the drafts: unlike chat
 * answers, a legal notice is meaningless to the receiving side without them,
 * and these strings come from the verified corpus, not from a model.
 */

export type DraftType =
  | 'cheque_bounce' | 'deposit_refund' | 'unpaid_salary' | 'sp_complaint'
  | 'consumer_notice' | 'money_recovery' | 'rti_application'
  | 'bank_fraud' | 'lost_item' | 'workplace_harassment' | 'domestic_violence';

export type DraftField = {
  key: string;
  label: string;
  placeholder: string;
  keyboard?: 'default' | 'numeric';
  multiline?: boolean;
};

export type DraftSpec = {
  type: DraftType;
  title: string;
  subtitle: string;
  icon: 'card-outline' | 'home-outline' | 'briefcase-outline' | 'shield-outline' | 'cart-outline'
    | 'cash-outline' | 'document-text-outline' | 'search-outline' | 'people-outline' | 'heart-outline';
  /** police: goes with, or instead of, a police complaint. */
  group: 'notice' | 'police';
  /** Someone in the same home may look at this phone: the letter is not kept
   *  in the notice history, and its file name does not say what it is. */
  keepOffDevice?: boolean;
  /** The deadline the user must respect — shown prominently before they draft */
  deadline: string;
  fields: DraftField[];
  build: (v: Record<string, string>) => string;
  /** What the person does with the finished notice. Shown beside the letter,
   *  never inside it, so it is not copied or printed for the other side. */
  howToSend: string[];
  /** A date check on what was typed, e.g. the last day to send. */
  dateCheck?: (v: Record<string, string>) => { late: boolean; text: string } | null;
};

const today = () =>
  new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

const val = (v: Record<string, string>, k: string, fallback = '____________') =>
  (v[k] || '').trim() || fallback;

/** 150000 becomes 1,50,000. Anything that is not a plain number stays as typed. */
const money = (v: Record<string, string>, k: string) => {
  const typed = (v[k] || '').trim().replace(/^(₹|rs\.?)\s*/i, '');
  return /^\d+$/.test(typed) ? Number(typed).toLocaleString('en-IN') : typed || '______';
};

const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

/** Reads a day-first date such as 12-05-2026 or 12/5/26. */
export function parseDayFirst(text: string | undefined): Date | null {
  const m = (text || '').trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3].length === 2 ? `20${m[3]}` : m[3])];
  const d = new Date(year, month - 1, day);
  return d.getDate() === day && d.getMonth() === month - 1 ? d : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The first date inside a longer answer: "23 December 2026, 6:30 pm" or "23-12-2026 evening". */
export function findDate(text: string | undefined): Date | null {
  const numbers = (text || '').match(/\b\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})\b/);
  if (numbers) return parseDayFirst(numbers[0]);
  const words = (text || '').match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})\b/i);
  const month = words ? MONTHS.indexOf(words[2].slice(0, 3).toLowerCase()) : -1;
  return words && month >= 0 ? parseDayFirst(`${words[1]}-${month + 1}-${words[3]}`) : null;
}

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/** Numbered paragraphs. One that has nothing to say is left out, so a letter
 *  never states something the person did not tell us. */
const numbered = (parts: (string | false)[]) =>
  parts.filter(Boolean).map((p, i) => `${i + 1}. ${p}`).join('\n\n');

const given = (v: Record<string, string>, k: string) => (v[k] || '').trim().replace(/[.\s]+$/, '');

/** "Label: answer" on its own line, or nothing. */
const detail = (v: Record<string, string>, label: string, k: string, before = '\n   ') =>
  given(v, k) ? `${before}${label}: ${given(v, k)}` : '';

const attached = (v: Record<string, string>) =>
  !!given(v, 'papers') && `Copies attached: ${given(v, 'papers')}.`;

const signed = (v: Record<string, string>) => `Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`;

/** Bank fraud from 1 January 2027: 5 calendar days to report (RBI directions of June 2026). */
function bankFraudDeadline(v: Record<string, string>): { late: boolean; text: string } | null {
  const day = findDate(v.txn_date);
  if (!day || day < new Date(2027, 0, 1)) return null;
  const last = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 5);
  const late = startOfToday() > last;
  return {
    late,
    text: late
      ? `The 5 days ended on ${longDate(last)}. Still tell your bank and 1930 today. Any loss after you report it is not yours.`
      : `Tell your bank and 1930 by ${longDate(last)}. Do it today if you can.`,
  };
}

/** Three months from the last incident, which the committee can extend by three more. */
function harassmentDeadline(v: Record<string, string>): { late: boolean; text: string } | null {
  const day = findDate(v.last_date);
  if (!day) return null;
  const last = new Date(day.getFullYear(), day.getMonth() + 3, day.getDate());
  const late = startOfToday() > last;
  return {
    late,
    text: late
      ? `The 3 months ended on ${longDate(last)}. The committee can allow up to 3 more months for a good reason, so write the reason for the delay below.`
      : `Give this complaint by ${longDate(last)}.`,
  };
}

/** The cheque notice has to be sent within 30 days of the return memo. */
function chequeDeadline(v: Record<string, string>): { late: boolean; text: string } | null {
  const memo = parseDayFirst(v.return_date);
  if (!memo) return null;
  const last = new Date(memo.getFullYear(), memo.getMonth(), memo.getDate() + 30);
  const now = new Date();
  const late = new Date(now.getFullYear(), now.getMonth(), now.getDate()) > last;
  return {
    late,
    text: late
      ? `The 30 days ended on ${longDate(last)}. A cheque bounce case may not be possible with this notice. Speak to a lawyer before you send it. Free legal aid: 15100.`
      : `Send this notice by ${longDate(last)}.`,
  };
}

export const DRAFTS: DraftSpec[] = [
  {
    type: 'cheque_bounce',
    group: 'notice',
    title: 'Cheque bounce demand notice',
    subtitle: 'Statutory notice to the person who gave you the bounced cheque',
    icon: 'card-outline',
    deadline:
      'Send it within 30 DAYS of getting the bank return memo. The other person then has 15 days from receiving it to pay, before you can file the complaint.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Ramesh Kumar' },
      { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'receiver_name', label: 'Name of the person who gave the cheque', placeholder: 'Suresh Traders / Mr. Suresh' },
      { key: 'receiver_address', label: 'Their address', placeholder: 'Shop / house address', multiline: true },
      { key: 'cheque_no', label: 'Cheque number', placeholder: '000123', keyboard: 'numeric' },
      { key: 'cheque_date', label: 'Date on the cheque', placeholder: '05-05-2026' },
      { key: 'amount', label: 'Cheque amount (₹)', placeholder: '50000', keyboard: 'numeric' },
      { key: 'bank_name', label: 'Bank the cheque was drawn on', placeholder: 'State Bank of India, MG Road branch' },
      { key: 'return_date', label: 'Date of the bank return memo', placeholder: '12-05-2026' },
      { key: 'return_reason', label: 'Reason on the return memo', placeholder: 'Funds insufficient' },
      { key: 'liability', label: 'What the money was for', placeholder: 'goods supplied on 20-04-2026 against invoice 114' },
    ],
    build: (v) => `LEGAL NOTICE UNDER SECTION 138 OF THE NEGOTIABLE INSTRUMENTS ACT, 1881

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}

To:
${val(v, 'receiver_name')}
${val(v, 'receiver_address')}

Sub: Demand for payment of ₹${money(v, 'amount')} against dishonoured cheque no. ${val(v, 'cheque_no', '______')}

Sir / Madam,

1. You issued cheque no. ${val(v, 'cheque_no', '______')} dated ${val(v, 'cheque_date', '__________')} for ₹${money(v, 'amount')} drawn on ${val(v, 'bank_name')} in my favour, towards discharge of your legally enforceable liability for ${val(v, 'liability')}.

2. The said cheque was presented for payment within its validity period and was returned unpaid by the bank on ${val(v, 'return_date', '__________')} with the remark "${val(v, 'return_reason', '______')}". The bank's return memo is with me.

3. The dishonour of the cheque constitutes an offence under Section 138 of the Negotiable Instruments Act, 1881.

4. By this notice${chequeDeadline(v)?.late ? '' : ', given within thirty days of my receiving information of the dishonour from the bank as required by clause (b) of the proviso to Section 138'}, I call upon you to pay the sum of ₹${money(v, 'amount')} to me WITHIN FIFTEEN DAYS of receipt of this notice.

5. If you fail to pay within the said fifteen days, I shall be constrained to initiate criminal proceedings against you under Section 138 read with Section 142 of the Negotiable Instruments Act, 1881, before the competent court, and to seek interim compensation under Section 143A, entirely at your risk, cost and consequences.

6. A copy of this notice is retained for record.

Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Sign it and send it by registered post with acknowledgement due. Send a copy by email or WhatsApp too.',
      'Keep the postal receipt, the acknowledgement card and the bank return memo. They prove you sent it in time.',
      'If they do not pay within 15 days of receiving it, the complaint must be filed within one month after that. Speak to a lawyer early.',
    ],
    dateCheck: chequeDeadline,
  },
  {
    type: 'deposit_refund',
    group: 'notice',
    title: 'Security deposit refund notice',
    subtitle: 'Notice to a landlord who has not returned your deposit',
    icon: 'home-outline',
    deadline:
      'Send it as soon as the deposit is overdue. Keep proof of handing over vacant possession — that is the date the refund becomes due.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Anita Sharma' },
      { key: 'sender_address', label: 'Your current address', placeholder: 'New address, city, PIN', multiline: true },
      { key: 'landlord_name', label: "Landlord's name", placeholder: 'Mr. Verma' },
      { key: 'landlord_address', label: "Landlord's address", placeholder: 'Address, city, PIN', multiline: true },
      { key: 'premises', label: 'Rented premises address', placeholder: 'Flat 3B, Green Apartments, ...', multiline: true },
      { key: 'rent', label: 'Monthly rent (₹)', placeholder: '15000', keyboard: 'numeric' },
      { key: 'deposit', label: 'Deposit paid (₹)', placeholder: '45000', keyboard: 'numeric' },
      { key: 'vacate_date', label: 'Date you handed over possession', placeholder: '30-04-2026' },
      { key: 'dues', label: 'Any dues you accept (write NIL if none)', placeholder: 'NIL' },
    ],
    build: (v) => `NOTICE FOR REFUND OF SECURITY DEPOSIT

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}

To:
${val(v, 'landlord_name')}
${val(v, 'landlord_address')}

Sub: Refund of security deposit of ₹${money(v, 'deposit')} for the premises ${val(v, 'premises')}

Sir / Madam,

1. I was your tenant in the premises ${val(v, 'premises')} at a monthly rent of ₹${money(v, 'rent')} and had paid you a security deposit of ₹${money(v, 'deposit')}.

2. I handed over vacant and peaceful possession of the premises to you on ${val(v, 'vacate_date', '__________')}.

3. My dues towards rent and utilities as on the date of handover are: ${val(v, 'dues', 'NIL')}.

4. Under the tenancy agreement and the state tenancy law applicable to these premises, the security deposit is refundable on handover of vacant possession after deducting only lawful dues. The deposit has not been refunded to me so far.

5. I therefore call upon you to refund ₹${money(v, 'deposit')}, less only the dues stated in paragraph 3, WITHIN FIFTEEN DAYS of receipt of this notice, by bank transfer or cheque in my name. If you claim any other deduction, please give me a written account of it with the bills within the same period.

6. If the amount is not refunded within the said period, I shall be constrained to approach the Rent Authority / Rent Controller and the appropriate civil forum for recovery of the deposit with interest and costs, entirely at your risk and cost.

Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Sign it and send it by registered post with acknowledgement due. Send a copy by email or WhatsApp too.',
      'Attach copies of the rent agreement, proof that you paid the deposit, and photos or a note from the day you moved out.',
      'Keep the originals and the postal receipt.',
    ],
  },
  {
    type: 'unpaid_salary',
    group: 'notice',
    title: 'Unpaid salary demand notice',
    subtitle: 'Notice to an employer who has withheld your wages',
    icon: 'briefcase-outline',
    deadline:
      'Monthly wages are due by the 7th of the next month; on exit, full settlement is due within 2 working days. A claim can be filed for up to 3 years.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Mohammed Iqbal' },
      { key: 'sender_address', label: 'Your address', placeholder: 'Address, city, PIN', multiline: true },
      { key: 'employer_name', label: 'Employer / company name', placeholder: 'ABC Services Pvt Ltd' },
      { key: 'employer_address', label: 'Employer address', placeholder: 'Registered office address', multiline: true },
      { key: 'designation', label: 'Your designation', placeholder: 'Machine operator' },
      { key: 'joining_date', label: 'Date of joining', placeholder: '01-06-2024' },
      { key: 'monthly_wage', label: 'Monthly wage (₹)', placeholder: '18000', keyboard: 'numeric' },
      { key: 'period', label: 'Period for which wages are unpaid', placeholder: 'March 2026 and April 2026' },
      { key: 'amount', label: 'Total amount due (₹)', placeholder: '36000', keyboard: 'numeric' },
      { key: 'exit_status', label: 'Still working / left on (date)', placeholder: 'still working' },
    ],
    build: (v) => `NOTICE DEMANDING PAYMENT OF UNPAID WAGES

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}

To:
The Employer / Authorised Signatory
${val(v, 'employer_name')}
${val(v, 'employer_address')}

Sub: Non-payment of wages of ₹${money(v, 'amount')} for ${val(v, 'period')}

Sir / Madam,

1. I joined your establishment on ${val(v, 'joining_date', '__________')} as ${val(v, 'designation')} at a monthly wage of ₹${money(v, 'monthly_wage')}. Employment status: ${val(v, 'exit_status')}.

2. My wages for ${val(v, 'period')}, amounting in total to ₹${money(v, 'amount')}, have not been paid to me.

3. Under Section 17 of the Code on Wages, 2019, wages of a monthly-paid employee must be paid before the expiry of the seventh day of the succeeding month, and where the employment has ended by removal, dismissal, retrenchment, resignation or closure of the establishment, the wages payable must be paid within two working days.

4. I therefore call upon you to pay the said sum of ₹${money(v, 'amount')} to me, along with all other amounts lawfully due (including any statutory bonus, gratuity and leave encashment), WITHIN SEVEN DAYS of receipt of this notice.

5. If payment is not made within the said period, I shall file a claim before the authority appointed under Section 45 of the Code on Wages, 2019, seeking the amount due together with compensation, which may extend to ten times the claim determined, entirely at your risk and cost.

Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Sign it and send it by registered post with acknowledgement due. Email a copy to the HR or company email too.',
      'Keep your appointment letter, payslips, bank statement and attendance proof.',
      'If the employer does not pay, go to the labour office for your area. The central labour ministry also takes complaints at samadhan.labour.gov.in.',
    ],
  },
  {
    type: 'sp_complaint',
    group: 'police',
    title: 'Complaint to the Superintendent of Police',
    subtitle: 'When a police station refuses to register your FIR / Zero FIR',
    icon: 'shield-outline',
    deadline:
      'Send this as soon as a station refuses or delays registering your complaint — there is no fixed deadline, but earlier is stronger evidence of the refusal.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Priya Nair' },
      { key: 'sender_address', label: 'Your address', placeholder: 'Address, city, PIN', multiline: true },
      { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' },
      { key: 'district', label: 'District or city', placeholder: 'Pune' },
      { key: 'station_name', label: 'Police station that refused', placeholder: 'XYZ Police Station' },
      { key: 'incident_date', label: 'Date of the incident', placeholder: '01-05-2026' },
      { key: 'incident_place', label: 'Place of the incident', placeholder: 'Near MG Road bus stop' },
      { key: 'offence_desc', label: 'What happened (brief)', placeholder: 'Describe the offence in a few lines', multiline: true },
      { key: 'refusal_date', label: 'Date you approached the station', placeholder: '03-05-2026' },
      { key: 'officer_name', label: "Officer's name/rank (if known)", placeholder: 'Sub-Inspector Rao (if known)' },
    ],
    build: (v) => `COMPLAINT TO THE SUPERINTENDENT OF POLICE

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}
Mobile: ${val(v, 'sender_phone')}

To:
The Superintendent of Police / Deputy Commissioner of Police
${val(v, 'district')}

Sub: Complaint under Section 173(4), BNSS, 2023 — refusal to register my FIR at ${val(v, 'station_name')}

Sir / Madam,

1. I, ${val(v, 'sender_name')}, live at the address given above.

2. Date of the incident: ${val(v, 'incident_date', '__________')}. Place: ${val(v, 'incident_place')}. What happened: ${val(v, 'offence_desc').replace(/[.\s]+$/, '')}.

3. On ${val(v, 'refusal_date', '__________')}, I approached ${val(v, 'station_name')} to lodge a complaint regarding the above${v.officer_name ? ` (before ${val(v, 'officer_name')})` : ''}, but my First Information Report was not registered.

4. Under Section 173(1) of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS), information about a cognizable offence can be given to a police station irrespective of the area where the offence was committed (Zero FIR). Where the officer in charge refuses to record it, Section 173(4) BNSS allows me to send the substance of the information to you in writing and by post. I am doing so by this letter.

5. I therefore request you to have my FIR registered and investigated without further delay, and to give me a free copy of it as provided in Section 173(2) BNSS.

6. I am willing to provide any further details or appear in person as required.

Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Sign it and send it by registered post with acknowledgement due to the SP. In a big city, send it to the Deputy Commissioner of Police (DCP) for your area.',
      'You can also hand in a copy at the SP office. Ask for a stamp with the date on your own copy.',
      'Attach a copy of the complaint you gave at the police station and any proof you have.',
      'Keep a copy of this letter and the postal receipt. A Magistrate will ask for them if you have to go there next.',
      'If the SP does not act either, you can apply to the Magistrate. Free legal aid can help you: 15100.',
    ],
  },
  {
    type: 'consumer_notice',
    group: 'notice',
    title: 'Notice for a bad product or service',
    subtitle: 'Notice to a shop, company or website that will not put it right',
    icon: 'cart-outline',
    deadline: 'A consumer case is normally filed within 2 years of the problem.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Anita Sharma' },
      { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' },
      { key: 'seller_name', label: 'Shop or company name', placeholder: 'ABC Electronics' },
      { key: 'seller_address', label: 'Their address', placeholder: 'Shop or registered office address', multiline: true },
      { key: 'product', label: 'What you bought', placeholder: 'Washing machine, model XY' },
      { key: 'bill_no', label: 'Bill or order number', placeholder: 'INV-1042' },
      { key: 'buy_date', label: 'Date you bought it', placeholder: '05-11-2026' },
      { key: 'amount', label: 'Amount paid (₹)', placeholder: '18000', keyboard: 'numeric' },
      { key: 'problem', label: 'What went wrong', placeholder: 'It stopped working after 10 days', multiline: true },
      { key: 'earlier', label: 'When and how you complained to them (if you did)', placeholder: 'By phone on 16-11-2026, complaint no. 5521' },
      { key: 'relief', label: 'What you want them to do', placeholder: 'refund the full amount' },
      { key: 'papers', label: 'Papers you will attach (if any)', placeholder: 'bill, warranty card, photos' },
    ],
    build: (v) => `NOTICE OF CONSUMER COMPLAINT

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}
Mobile: ${val(v, 'sender_phone')}

To:
${val(v, 'seller_name')}
${val(v, 'seller_address')}

Sub: Complaint about ${val(v, 'product')}, bill or order no. ${val(v, 'bill_no', '______')}

Sir / Madam,

${numbered([
    `On ${val(v, 'buy_date', '__________')} I bought ${val(v, 'product')} from you and paid ₹${money(v, 'amount')}. Bill or order number: ${val(v, 'bill_no', '______')}.`,
    `The problem is: ${given(v, 'problem') || '____________'}.`,
    !!given(v, 'earlier') && `I have already complained to you: ${given(v, 'earlier')}. The problem has not been solved.`,
    'This is a defect in goods or a deficiency in service under the Consumer Protection Act, 2019.',
    `I call upon you to do the following WITHIN FIFTEEN DAYS of receipt of this notice: ${given(v, 'relief') || '____________'}.`,
    'If you do not do so, I shall file a complaint before the Consumer Disputes Redressal Commission under the Consumer Protection Act, 2019, and claim compensation and costs.',
    attached(v),
  ])}

${signed(v)}`,
    howToSend: [
      'Sign it and send it by registered post. Send a copy by email too.',
      'Keep the bill, the postal receipt and all messages.',
      'You can also call the National Consumer Helpline: 1915.',
      'This notice is not compulsory before a consumer case, but it often settles the matter.',
    ],
  },
  {
    type: 'money_recovery',
    group: 'notice',
    title: 'Notice to return money',
    subtitle: 'Notice to someone who borrowed money and has not paid it back',
    icon: 'cash-outline',
    deadline: 'A court case to recover money is normally filed within 3 years, so do not wait long.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Ramesh Kumar' },
      { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'receiver_name', label: 'Name of the person who owes the money', placeholder: 'Mr. Suresh' },
      { key: 'receiver_address', label: 'Their address', placeholder: 'House or shop address', multiline: true },
      { key: 'given_date', label: 'Date you gave the money', placeholder: '10-02-2026' },
      { key: 'amount', label: 'Amount you gave (₹)', placeholder: '50000', keyboard: 'numeric' },
      { key: 'mode', label: 'How you gave it', placeholder: 'UPI, reference 412345678901' },
      { key: 'purpose', label: 'What it was for', placeholder: 'a loan' },
      { key: 'due_date', label: 'Date they agreed to return it (if any)', placeholder: '10-05-2026' },
      { key: 'balance', label: 'Amount still not returned (₹)', placeholder: '40000', keyboard: 'numeric' },
      { key: 'interest', label: 'Interest agreed (if any)', placeholder: '12 per cent a year' },
      { key: 'papers', label: 'Papers you will attach (if any)', placeholder: 'bank statement, messages' },
    ],
    build: (v) => `NOTICE DEMANDING REPAYMENT OF MONEY

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}

To:
${val(v, 'receiver_name')}
${val(v, 'receiver_address')}

Sub: Repayment of ₹${money(v, 'balance')}

Sir / Madam,

${numbered([
    `On ${val(v, 'given_date', '__________')}, I gave you ₹${money(v, 'amount')} by ${val(v, 'mode')} as ${val(v, 'purpose')}.`,
    !!given(v, 'due_date') && `You agreed to return it by ${given(v, 'due_date')}.`,
    `₹${money(v, 'balance')} has not been returned to me.`,
    `I call upon you to pay ₹${money(v, 'balance')}${given(v, 'interest') ? `, with the agreed interest of ${given(v, 'interest')},` : ''} to me WITHIN FIFTEEN DAYS of receipt of this notice.`,
    'If you do not pay within that time, I shall take legal action in the appropriate court to recover the amount with costs, at your risk and cost.',
    attached(v),
  ])}

${signed(v)}`,
    howToSend: [
      'Sign it and send it by registered post with acknowledgement due. Keep the receipt.',
      'Keep bank records and messages safely.',
      'The police cannot recover a loan for you. If the person cheated you from the start, you can also make a police complaint.',
    ],
  },
  {
    type: 'rti_application',
    group: 'notice',
    title: 'RTI application',
    subtitle: 'Ask a government office for information',
    icon: 'document-text-outline',
    deadline: 'The office should normally reply within 30 days.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Mohammed Iqbal' },
      { key: 'sender_address', label: 'Address for the reply', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' },
      { key: 'office', label: 'Government office or department', placeholder: 'Municipal Corporation, Pune' },
      { key: 'office_address', label: 'Office address', placeholder: 'Address, city, PIN', multiline: true },
      { key: 'info', label: 'What you want to know', placeholder: 'Status of my application no. 552 of 04-08-2026', multiline: true },
      { key: 'period', label: 'For which period (if it matters)', placeholder: 'August 2026 to December 2026' },
      { key: 'fee', label: 'How you will pay the fee', placeholder: 'Indian Postal Order of ₹10, or BPL card copy attached' },
    ],
    build: (v) => `APPLICATION FOR INFORMATION UNDER SECTION 6(1) OF THE RIGHT TO INFORMATION ACT, 2005

Date: ${today()}

To:
The Public Information Officer
${val(v, 'office')}
${val(v, 'office_address')}

Sir / Madam,

${numbered([
    `Name of the applicant: ${val(v, 'sender_name')}`,
    `Address for reply: ${val(v, 'sender_address')}${detail(v, 'Mobile', 'sender_phone')}`,
    `Information required: ${given(v, 'info') || '____________'}.`,
    !!given(v, 'period') && `Period of the information: ${given(v, 'period')}.`,
    `Application fee: ${given(v, 'fee') || '____________'}.`,
    'I am a citizen of India. If this information is held by another public authority, please transfer this application under Section 6(3) and inform me.',
  ])}

${signed(v)}`,
    howToSend: [
      'Send it by registered or speed post and keep the receipt.',
      'For central government offices the fee is ₹10, and you can also apply at rtionline.gov.in. State fees can differ.',
      'You do not have to say why you want the information.',
      'If there is no reply in 30 days, you can file a first appeal in the same office.',
    ],
  },
  {
    type: 'bank_fraud',
    group: 'police',
    title: 'Letter to your bank about fraud',
    subtitle: 'When money left your account, card or UPI because of a fraud',
    icon: 'card-outline',
    deadline:
      'Call 1930 and your bank now, before you write this. For fraud on or after 1 January 2027, report to both within 5 days.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Anita Sharma' },
      { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' },
      { key: 'bank_name', label: 'Your bank and branch', placeholder: 'State Bank of India, MG Road branch' },
      { key: 'account', label: 'Last 4 digits of the account or card, or your UPI ID', placeholder: '1234' },
      { key: 'txn_date', label: 'Date and time the money left', placeholder: '23-12-2026, 6:30 pm' },
      { key: 'amount', label: 'Amount lost (₹)', placeholder: '18000', keyboard: 'numeric' },
      { key: 'txn_id', label: 'Transaction ID or UTR (if you have it)', placeholder: '412345678901' },
      { key: 'paid_to', label: 'Who it went to (if you know)', placeholder: 'Name, account or UPI ID shown' },
      { key: 'how', label: 'How it happened', placeholder: 'A caller said he was from the bank and ...', multiline: true },
      { key: 'told_bank', label: 'When and how you first told the bank (if you did)', placeholder: '23-12-2026, 7 pm, by phone' },
      { key: 'cyber_no', label: '1930 or cybercrime.gov.in number (if you have it)', placeholder: '3210...' },
      { key: 'fir_no', label: 'FIR number (if you have it)', placeholder: '114/2026' },
      { key: 'papers', label: 'Papers you will attach (if any)', placeholder: 'bank statement, SMS, screenshots' },
    ],
    build: (v) => `REPORT OF A FRAUDULENT TRANSACTION AND REQUEST FOR REFUND

Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}
Mobile: ${val(v, 'sender_phone')}

To:
The Branch Manager / Nodal Officer
${val(v, 'bank_name')}

Sub: Fraudulent transaction of ₹${money(v, 'amount')} from my account (${val(v, 'account', '______')}): request to block and refund

Sir / Madam,

${numbered([
    `I am your customer. My account, card or UPI ID: ${val(v, 'account', '______')}.`,
    `I report this fraudulent transaction:
   Date and time: ${val(v, 'txn_date', '__________')}
   Amount: ₹${money(v, 'amount')}${detail(v, 'Transaction ID or UTR', 'txn_id')}${detail(v, 'Paid to', 'paid_to')}`,
    `How it happened: ${given(v, 'how') || '____________'}.`,
    !!given(v, 'told_bank') && `I first told the bank: ${given(v, 'told_bank')}.`,
    !!(given(v, 'cyber_no') || given(v, 'fir_no')) &&
      `I have also reported it.${detail(v, 'National Cybercrime Helpline or portal number', 'cyber_no')}${detail(v, 'FIR number', 'fir_no')}`,
    `I request you to:
   a. stop any further payment from my account, card or UPI at once;
   b. ask the receiving bank to hold the money;
   c. credit ₹${money(v, 'amount')} back to me as the Reserve Bank of India directions on customer liability in electronic banking transactions provide;
   d. give me a written acknowledgement with the date and time.`,
    attached(v),
  ])}

${signed(v)}`,
    howToSend: [
      'Call 1930 and your bank first. Then give this letter at the branch and keep a stamped copy.',
      'Send a copy by email to the bank too.',
      'If the bank does not answer in 30 days, or you do not agree with its answer, complain to the RBI Ombudsman at cms.rbi.org.in.',
    ],
    dateCheck: bankFraudDeadline,
  },
  {
    type: 'lost_item',
    group: 'police',
    title: 'Lost phone or document report',
    subtitle: 'For something you lost, so you can block it or get a duplicate',
    icon: 'search-outline',
    deadline: 'Only for something you lost. If someone took it from you, make a police complaint instead.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Priya Nair' },
      { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'sender_phone', label: 'A mobile number that works now', placeholder: '9876543210', keyboard: 'numeric' },
      { key: 'station', label: 'Police station', placeholder: 'Swargate Police Station, Pune' },
      { key: 'item', label: 'What you lost', placeholder: 'Samsung Galaxy A15 phone, or PAN card' },
      { key: 'item_no', label: 'Its number: IMEI, SIM or document number (if you know)', placeholder: '356789...' },
      { key: 'lost_when', label: 'Date and time', placeholder: '23-12-2026, about 6 pm' },
      { key: 'lost_where', label: 'Place', placeholder: 'Between Dadar station and Shivaji Park' },
      { key: 'how', label: 'How it was lost', placeholder: 'It fell out of my bag in a bus', multiline: true },
    ],
    build: (v) => `REPORT OF A LOST ARTICLE

Date: ${today()}

To:
The Station House Officer
${val(v, 'station')}

Sub: Report of loss of ${val(v, 'item')}

Sir / Madam,

${numbered([
    `I, ${val(v, 'sender_name')}, live at ${val(v, 'sender_address')}. My mobile number is ${val(v, 'sender_phone')}.`,
    `I have lost the following:
   Article: ${val(v, 'item')}${detail(v, 'Number', 'item_no')}`,
    `Date and time: ${val(v, 'lost_when', '__________')}. Place: ${val(v, 'lost_where')}.`,
    `How it was lost: ${given(v, 'how') || '____________'}. To my knowledge it was lost and not stolen.`,
    'I request you to record this report and give me an acknowledgement, so that I can block the article or apply for a duplicate.',
    'The above is true to my knowledge. I will inform the police if the article is found.',
  ])}

${signed(v)}`,
    howToSend: [
      'Many states take lost reports online on the state police website or app. Check there first.',
      'Otherwise sign it, carry your ID, and ask the police station for a stamped copy or report number.',
      'Lost a phone? Ask your mobile company to block the SIM and give you a new one. Then block the phone at ceir.sancharsaathi.gov.in with the police report and your ID.',
    ],
  },
  {
    type: 'workplace_harassment',
    group: 'police',
    title: 'Workplace sexual harassment complaint',
    subtitle: 'To the committee at your workplace. For women, under the 2013 law',
    icon: 'people-outline',
    deadline: 'Give it within 3 months of the last incident. The committee can allow up to 3 more months for a good reason.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Priya Nair' },
      { key: 'job', label: 'Your job and department', placeholder: 'Accountant, Finance' },
      { key: 'employer', label: 'Employer and workplace address', placeholder: 'ABC Services Pvt Ltd, address', multiline: true },
      { key: 'respondent', label: 'Name of the person you complain about', placeholder: 'Full name' },
      { key: 'respondent_job', label: 'Their job, and how they work with you', placeholder: 'Team manager, my senior' },
      { key: 'incidents', label: 'What happened, with dates and places', placeholder: '12-12-2026, office: ...', multiline: true },
      { key: 'last_date', label: 'Date of the last incident', placeholder: '12-12-2026' },
      { key: 'delay', label: 'Reason for the delay (only if more than 3 months)', placeholder: 'I was unwell and on leave', multiline: true },
      { key: 'witnesses', label: 'Witnesses (if any)', placeholder: 'Names' },
      { key: 'papers', label: 'Proof you will attach (if any)', placeholder: 'messages, emails' },
      { key: 'interim', label: 'What you need while they look into it (if anything)', placeholder: 'to report to a different manager' },
    ],
    build: (v) => `COMPLAINT OF SEXUAL HARASSMENT AT THE WORKPLACE
Section 9, Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013

CONFIDENTIAL

Date: ${today()}

To:
The Presiding Officer / Chairperson
Internal Committee / Local Committee
${val(v, 'employer')}

Complainant: ${val(v, 'sender_name')}, ${val(v, 'job')}
Respondent: ${val(v, 'respondent')}
Role at work: ${val(v, 'respondent_job')}

Sir / Madam,

${numbered([
    `I complain of the following: ${given(v, 'incidents') || '____________'}.`,
    `The last incident took place on ${val(v, 'last_date', '__________')}.${harassmentDeadline(v)?.late === false ? ' This complaint is made within three months of it.' : ''}`,
    !!given(v, 'delay') && `Reason for the delay: ${given(v, 'delay')}. I request the Committee to accept this complaint.`,
    !!given(v, 'witnesses') && `Witnesses: ${given(v, 'witnesses')}.`,
    `I request the Committee to inquire into this complaint as provided in the Act, to take action as it finds fit, and to keep my identity and this complaint confidential as Section 16 requires.`,
    !!given(v, 'interim') && `During the inquiry I request: ${given(v, 'interim')}.`,
    attached(v),
    'The facts stated above are true to my knowledge.',
  ])}

Signature: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Give it to the Internal Committee in writing. The Rules ask for six copies with your proof and the names and addresses of witnesses.',
      'Keep one copy signed by them with the date.',
      'If your workplace has fewer than 10 workers, has no committee, or the complaint is about the employer, give it to the Local Committee at the District Officer\'s office.',
      'This does not replace a police complaint. You can do both.',
    ],
    dateCheck: harassmentDeadline,
  },
  {
    type: 'domestic_violence',
    group: 'police',
    title: 'Application for protection at home',
    subtitle: 'For a woman facing violence at home: safety, a place to stay and money',
    icon: 'heart-outline',
    keepOffDevice: true,
    deadline: 'In danger now? Call 112. You do not have to do this alone: call 181, or free legal aid on 15100.',
    fields: [
      { key: 'sender_name', label: 'Your full name', placeholder: 'Full name' },
      { key: 'age', label: 'Your age', placeholder: '32', keyboard: 'numeric' },
      { key: 'sender_address', label: 'Where you live now', placeholder: 'Leave blank if it is not safe to write it', multiline: true },
      { key: 'respondent', label: 'Name of the person who hurt you', placeholder: 'Full name' },
      { key: 'relationship', label: 'Who they are to you', placeholder: 'Husband' },
      { key: 'respondent_address', label: 'Their address', placeholder: 'House no, street, city, PIN', multiline: true },
      { key: 'home', label: 'The home you shared', placeholder: 'Address, and since when', multiline: true },
      { key: 'incidents', label: 'What happened, with dates if you remember', placeholder: '12-12-2026: ...', multiline: true },
      { key: 'children', label: 'Children: names, ages, who they live with (if any)', placeholder: 'Asha, 6, with me', multiline: true },
      { key: 'earlier', label: 'Earlier complaints or cases (if any)', placeholder: 'Police complaint on 02-12-2026' },
      { key: 'monthly', label: 'Money you need each month (₹, if any)', placeholder: '15000', keyboard: 'numeric' },
      { key: 'place', label: 'City or town of the court', placeholder: 'Pune' },
    ],
    build: (v) => `APPLICATION TO THE MAGISTRATE UNDER SECTION 12 OF THE PROTECTION OF WOMEN FROM DOMESTIC VIOLENCE ACT, 2005

To:
The Court of the Magistrate
${val(v, 'place')}

Applicant (aggrieved person): ${val(v, 'sender_name')}, aged ${val(v, 'age', '____')}
Address: ${val(v, 'sender_address')}

Respondent: ${val(v, 'respondent')} (${val(v, 'relationship')})
Address: ${val(v, 'respondent_address')}

${numbered([
    `The respondent is the applicant's ${val(v, 'relationship')}. The shared household is: ${given(v, 'home') || '____________'}.`,
    `The applicant states that the respondent has committed domestic violence against her: ${given(v, 'incidents') || '____________'}.`,
    !!given(v, 'children') && `Children: ${given(v, 'children')}.`,
    !!given(v, 'earlier') && `Earlier complaints or cases: ${given(v, 'earlier')}.`,
    `The applicant asks for the orders ticked below:
   [  ] Protection order, Section 18: stop the violence and stop contacting the applicant
   [  ] Residence order, Section 19: the applicant is not to be removed from the shared household
   [  ] Money, Section 20: ₹${money(v, 'monthly')} a month, and ₹______ for medical costs and losses
   [  ] Custody of the children, Section 21
   [  ] Compensation, Section 22
   [  ] Urgent orders until the case is decided, Section 23`,
  ])}

Verification: The facts above are true to my knowledge and belief.

Place: ${val(v, 'place')}
Date: ${today()}

Signature or thumb impression of the applicant: ____________
${val(v, 'sender_name')}`,
    howToSend: [
      'Tick the orders you need on the printed page, then sign it.',
      'Take it to the Protection Officer for your district. They must help you prepare and file it, and arrange free legal aid.',
      'The court uses its own form (Form II), and a sworn statement for urgent orders. The Protection Officer or legal aid will help with both.',
      'Free help: women\'s helpline 181, legal aid 15100. In danger, call 112.',
    ],
  },
];

export const draftByType = (t: string): DraftSpec | undefined =>
  DRAFTS.find((d) => d.type === t);
