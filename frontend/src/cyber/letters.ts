/**
 * The three texts the Cyber fraud section adds to the ready letters. Built on
 * the device from fixed words, like src/drafts.ts. They carry no app name.
 */
import {
  attached, detail, given, money, numbered, signed, today, val, type LetterSpec,
} from '../letterParts';

export type CyberLetterType = 'cyber_portal_text' | 'loan_not_mine' | 'account_frozen';

const SENDER = [
  { key: 'sender_name', label: 'Your full name', placeholder: 'Anita Sharma' },
  { key: 'sender_address', label: 'Your address', placeholder: 'House no, street, city, PIN', multiline: true },
  { key: 'sender_phone', label: 'Your mobile number', placeholder: '9876543210', keyboard: 'numeric' as const },
];

const from = (v: Record<string, string>) => `Date: ${today()}

From:
${val(v, 'sender_name')}
${val(v, 'sender_address')}
Mobile: ${val(v, 'sender_phone')}`;

/** cybercrime.gov.in refuses special characters in the complaint box. */
export function portalSafe(text: string): string {
  return text
    .replace(/@/g, ' at ')
    .replace(/₹\s*/g, 'Rs ')
    .replace(/&/g, ' and ')
    .replace(/[–—]/g, '-')
    .replace(/['’‘`]/g, '')
    .replace(/[#$^*~|!"“”<>{}[\]\\]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export const CYBER_LETTERS: LetterSpec<CyberLetterType>[] = [
  {
    type: 'cyber_portal_text',
    group: 'police',
    title: 'Complaint text for cybercrime.gov.in',
    subtitle: 'To paste into the complaint box on the official website',
    icon: 'document-text-outline',
    deadline: 'If money was lost, call 1930 before you write this. Do not wait.',
    fields: [
      { key: 'when', label: 'Date and time it happened', placeholder: '23-12-2026, 6:30 pm' },
      { key: 'contact', label: 'How they reached you', placeholder: 'Phone call, WhatsApp, SMS, website, app' },
      { key: 'their_id', label: 'Their number, ID, website or app name', placeholder: '9800000000, example.com' },
      { key: 'how', label: 'What happened, step by step', placeholder: 'He said he was from the bank. He asked me to ...', multiline: true },
      { key: 'amount', label: 'Amount lost in ₹ (leave empty if none)', placeholder: '18000', keyboard: 'numeric' },
      { key: 'bank_name', label: 'Your bank, wallet or UPI app', placeholder: 'State Bank of India' },
      { key: 'txn_id', label: 'Transaction ID or UTR', placeholder: '412345678901' },
      { key: 'paid_to', label: 'Who the money went to', placeholder: 'Name, account or UPI ID shown' },
      { key: 'told', label: 'Who you already told', placeholder: '1930 and my bank on 23-12-2026' },
      { key: 'papers', label: 'Proof you have', placeholder: 'screenshots, bank statement, call log' },
    ],
    build: (v) => portalSafe([
      `I want to report a cyber crime. It happened on ${val(v, 'when', '__________')}.`,
      given(v, 'contact') && `They reached me by: ${given(v, 'contact')}.`,
      given(v, 'their_id') && `Number, ID, website or app they used: ${given(v, 'their_id')}.`,
      `What happened: ${given(v, 'how') || '____________'}.`,
      given(v, 'amount') && `Amount lost: Rs ${money(v, 'amount')}.`,
      given(v, 'bank_name') && `My bank, wallet or UPI app: ${given(v, 'bank_name')}.`,
      given(v, 'txn_id') && `Transaction ID or UTR: ${given(v, 'txn_id')}.`,
      given(v, 'paid_to') && `The money went to: ${given(v, 'paid_to')}.`,
      given(v, 'told') && `I have already told: ${given(v, 'told')}.`,
      given(v, 'papers') && `Proof I have: ${given(v, 'papers')}.`,
      given(v, 'amount')
        ? 'I request you to hold the money in the accounts it was sent to, find the people responsible and take action under the law. Please help me get my money back.'
        : 'I request you to find the people responsible, stop the number, ID, website or app they used and take action under the law. Please tell me what you need from me.',
    ].filter(Boolean).join('\n\n')),
    howToSend: [
      'Copy this text. Open cybercrime.gov.in, choose your state and paste it in the box for details of the incident.',
      'The website needs at least 200 characters and refuses special characters. We already changed those: @ is written as "at".',
      'Keep ready: a photo of your ID, the transaction ID, and screenshots of the messages and payment.',
      'Write down the acknowledgement number you get at the end.',
    ],
  },
  {
    type: 'loan_not_mine',
    group: 'notice',
    title: 'Letter about a loan or account that is not yours',
    subtitle: 'When someone used your name, PAN or Aadhaar',
    icon: 'card-outline',
    deadline: 'Send this the day you find out. Also ask the credit company to correct your report.',
    fields: [
      ...SENDER,
      { key: 'lender', label: 'Bank, loan company or app', placeholder: 'Name of the bank or company' },
      { key: 'loan_no', label: 'Loan or account number (if shown)', placeholder: 'PL12345' },
      { key: 'amount', label: 'Amount shown (₹)', placeholder: '50000', keyboard: 'numeric' },
      { key: 'found_on', label: 'When you found out', placeholder: '20-12-2026' },
      { key: 'found_how', label: 'How you found out', placeholder: 'my credit report, a recovery call, an SMS' },
      { key: 'cyber_no', label: 'cybercrime.gov.in complaint number (if you have it)', placeholder: '3210...' },
      { key: 'fir_no', label: 'FIR number (if you have it)', placeholder: '114/2026' },
      { key: 'papers', label: 'Papers you will attach (if any)', placeholder: 'credit report, SMS, ID copy' },
    ],
    build: (v) => `DISPUTE OF A LOAN OR ACCOUNT OPENED WITHOUT MY CONSENT

${from(v)}

To:
The Grievance Officer / Nodal Officer
${val(v, 'lender')}

Sub: Loan or account in my name that I did not open${detail(v, 'Number', 'loan_no', ' - ')}

Sir / Madam,

${numbered([
    `Your records show a loan or account in my name:${detail(v, 'Loan or account number', 'loan_no')}
   Amount: ₹${money(v, 'amount')}`,
    'I did not apply for it, did not agree to it and did not receive the money. I believe my identity details were misused.',
    !!(given(v, 'found_on') || given(v, 'found_how')) &&
      `How I came to know:${detail(v, 'Date', 'found_on')}${detail(v, 'From', 'found_how')}`,
    !!(given(v, 'cyber_no') || given(v, 'fir_no')) &&
      `I have reported it.${detail(v, 'cybercrime.gov.in complaint number', 'cyber_no')}${detail(v, 'FIR number', 'fir_no')}`,
    `I request you to:
   a. stop all recovery calls, visits and charges on this loan or account;
   b. give me a copy of the application, the identity papers used, the agreement, and details of the account the money was paid into;
   c. investigate and close the loan or account in my name;
   d. correct the record sent to the credit information companies;
   e. reply to me in writing.`,
    attached(v),
  ])}

${signed(v)}`,
    howToSend: [
      'Send it by email to the grievance officer named on the website of the bank or loan company, or give it at the branch and keep a stamped copy.',
      'Raise the same dispute on the website of the credit company that shows the loan, such as CIBIL.',
      'RBI rules give them 30 days to settle a complaint about a wrong credit record. They can also refuse, and must then tell you.',
      'If a bank or RBI-registered company does not answer in 30 days, you can complain free at cms.rbi.org.in.',
    ],
  },
  {
    type: 'account_frozen',
    group: 'notice',
    title: 'Letter to the bank about a frozen account',
    subtitle: 'When your account is on hold because of a cyber complaint',
    icon: 'cash-outline',
    deadline: 'Give this to your bank first. This letter does not end the hold. The police or a court may have to decide.',
    fields: [
      ...SENDER,
      { key: 'bank_name', label: 'Your bank and branch', placeholder: 'State Bank of India, MG Road branch' },
      { key: 'account', label: 'Last 4 digits of the account', placeholder: '1234' },
      { key: 'frozen_on', label: 'When you found it was frozen', placeholder: '20-12-2026' },
      { key: 'amount', label: 'Disputed amount in ₹ (if the bank told you)', placeholder: '5000', keyboard: 'numeric' },
      { key: 'source', label: 'Where that money came from (if you know)', placeholder: 'payment from a customer for goods', multiline: true },
      { key: 'need', label: 'Why you need the rest of the money', placeholder: 'salary, rent, medicine', multiline: true },
      { key: 'papers', label: 'Papers you will attach (if any)', placeholder: 'bill, chat with the buyer, bank statement' },
    ],
    build: (v) => `REQUEST ABOUT A HOLD OR FREEZE ON MY ACCOUNT

${from(v)}

To:
The Branch Manager / Nodal Officer
${val(v, 'bank_name')}

Sub: Hold or freeze on my account ending ${val(v, 'account', '______')}: request for reasons and release

Sir / Madam,

${numbered([
    `My account ending ${val(v, 'account', '______')} is on hold or frozen.${detail(v, 'I found out on', 'frozen_on')}`,
    !!given(v, 'amount') && `I was told the disputed amount is ₹${money(v, 'amount')}.`,
    !!given(v, 'source') && `Where that money came from: ${given(v, 'source')}.`,
    !!given(v, 'need') && `I need the rest of my money for: ${given(v, 'need')}.`,
    `I request you to:
   a. tell me in writing the reason and the date of the hold;
   b. give me a copy of the notice or order, the complaint number, and the name and contact of the police station or officer who sent it;
   c. tell me the exact amount that is disputed;
   d. keep the hold only on the disputed amount and let me use the rest of the account;
   e. send this request to the investigating officer through the grievance system of the National Cybercrime Reporting Portal, and give me its reference number.`,
    'I will give any papers needed to explain the payment.',
    attached(v),
  ])}

${signed(v)}`,
    howToSend: [
      'Give it at the branch and keep a stamped copy. Send a copy to the bank by email too.',
      'The bank checks your papers and can send your request to the investigating officer. If you do not agree with the result, ask for the district and then the state grievance officer.',
      'If the police call you, go with your papers. For free legal help, call 15100.',
      'If the bank itself does not answer in 30 days, you can complain free at cms.rbi.org.in.',
    ],
  },
];
