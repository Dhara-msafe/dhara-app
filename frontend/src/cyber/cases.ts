/**
 * The 25 fraud cases of the Cyber fraud section.
 *
 * Kept in the app, not on the server: a person needs these steps at once, also
 * with a weak connection. Only the state officer's contact comes from the
 * server (stateContact.ts), because numbers change.
 *
 * Facts checked on 26 December 2026 against cybercrime.gov.in, PIB, RBI, SEBI,
 * IRDAI, UIDAI and Sanchar Saathi. A step never promises that money comes back.
 */
import type { DraftType } from '../drafts';
import type { CyberLetterType } from './letters';

export type StepAction =
  | { kind: 'call'; number: string }
  | { kind: 'link'; label: string; url: string }
  | { kind: 'screen'; label: string; route: string };

export type Step = { id: string; title: string; detail: string; action?: StepAction };

export type CaseGroup = 'taken' | 'tricked' | 'threat' | 'check';

export type FraudCase = {
  id: string;
  group: CaseGroup;
  title: string;
  /** One line under the title in the list. */
  short: string;
  /** Extra words people may type in the search box. */
  words: string;
  /** How this fraud usually goes. */
  signs: string[];
  steps: Step[];
  donts: string[];
  proof: string[];
  letters: (DraftType | CyberLetterType)[];
  /** Offer the police complaint (FIR) screen. */
  police: boolean;
};

export const GROUPS: { id: CaseGroup; title: string }[] = [
  { id: 'taken', title: 'Money taken from your bank, card or UPI' },
  { id: 'tricked', title: 'You were tricked into paying' },
  { id: 'threat', title: 'Blackmail, or your name was used' },
  { id: 'check', title: 'No money lost yet' },
];

// ── Steps shared by many cases ───────────────────────────────────────────────

const call1930: Step = {
  id: 'call1930',
  title: 'Call 1930 now',
  detail: 'This is the free national helpline for money lost to cyber fraud, in every state. They ask the banks to hold the money. That works only if it is still in the account, so call at once. Keep your bank name, the amount, the time and the transaction ID ready. Write down the complaint number.',
  action: { kind: 'call', number: '1930' },
};
const bankNow: Step = {
  id: 'bank',
  title: 'Call your bank and block the account, card or UPI',
  detail: 'Use the number on the back of your card, in your passbook or on the official bank website. Ask them to stop further payments and give you a complaint number.',
};
const portal: Step = {
  id: 'portal',
  title: 'File the complaint on cybercrime.gov.in',
  detail: 'Choose your state, add the transaction ID and upload your proof. You need a photo of your ID and at least 200 characters about what happened. Save the acknowledgement number.',
  action: { kind: 'link', label: 'Open cybercrime.gov.in', url: 'https://cybercrime.gov.in/' },
};
const bankWriting: Step = {
  id: 'bank-writing',
  title: 'Tell the bank in writing today',
  detail: 'The date you report it helps decide how much of the loss is yours. These time limits are for money that left through no fault of yours. For fraud on or after 1 January 2027, report within 5 days. For fraud before that, within 3 working days. If you are later than that, still report it. The bank then decides by its own policy. If you shared an OTP or PIN, the loss until you report it can be yours. Reporting in time does not mean the money comes back. The bank checks each case and decides.',
};
const bankWritingPaid: Step = {
  id: 'bank-writing',
  title: 'Tell the bank in writing today',
  detail: 'Say what happened and ask the bank to help hold the money. You approved this payment yourself, so the bank may not have to return it: its refund rules are mainly for payments you did not make, or made under threat. Report it anyway, so there is a record. Ask the bank for its answer in writing.',
};
const bankWritingThreat: Step = {
  id: 'bank-writing',
  title: 'Tell the bank in writing today',
  detail: 'Write clearly that you paid because they threatened you. From 1 January 2027 the RBI rules on bank fraud also count a payment approved under threat or force. Report it to both 1930 and the bank within 5 days. The bank checks each case and decides. A refund is not certain.',
};
const followUp: Step = {
  id: 'follow-up',
  title: 'Follow up',
  detail: 'Check your complaint on cybercrime.gov.in. If the bank does not answer in 30 days, or you do not agree with its answer, you can complain free to the RBI Ombudsman within the next 90 days. The 90 days count from the end of those 30 days or from the last reply, whichever is later. It can also turn a complaint down.',
  action: { kind: 'link', label: 'Open RBI Ombudsman', url: 'https://cms.rbi.org.in/' },
};
const stopPaying: Step = {
  id: 'stop',
  title: 'Stop paying and stop talking to them',
  detail: 'Any new fee, tax or "last payment" to get your money back is part of the fraud. Do not tell them you are complaining.',
};
const chakshu: Step = {
  id: 'chakshu',
  title: 'Report the number on Chakshu',
  detail: 'Chakshu is the government page for suspicious calls, SMS and WhatsApp messages from the last 30 days. The telecom department uses the reports to find numbers used for fraud. It does not act on each report, and it cannot get money back.',
  action: { kind: 'link', label: 'Open Chakshu', url: 'https://sancharsaathi.gov.in/sfc' },
};
const cleanPhone: Step = {
  id: 'clean-phone',
  title: 'Make the phone safe',
  detail: 'Turn off Wi-Fi and mobile data. First take pictures of the app and the messages with another phone, because they are proof. Then remove the app they made you install. From another phone, change your bank, email and UPI passwords and PINs. If you are not sure the phone is clean, back up your photos and reset it.',
};

/** Someone else moved the money. */
const taken = (...own: Step[]) => [call1930, bankNow, ...own, portal, bankWriting, followUp];
/** The person paid, after being tricked. */
const paid = (...own: Step[]) => [call1930, bankNow, stopPaying, ...own, portal, bankWritingPaid, followUp];

const OTP = 'Do not share an OTP, PIN, CVV or password with anyone, not even with bank staff.';
const RECOVERY = 'Do not pay anyone who promises to get your money back for a fee.';
const DELETE = 'Do not delete chats, call records or SMS.';

const PAY_PROOF = ['SMS or app alert of the payment', 'Transaction ID or UTR', 'Bank statement showing the payment'];
const CHAT_PROOF = ['Screenshots of the full chat, with the number or ID', 'Their name, number, UPI ID or account'];

export const CASES: FraudCase[] = [
  // ── A. Money taken ─────────────────────────────────────────────────────────
  {
    id: 'fake-bank-call', group: 'taken', title: 'Fake bank or KYC call',
    short: 'A caller asked for an OTP, PIN or card number',
    words: 'otp kyc pin cvv call bank account blocked reward points pan update',
    signs: [
      'A caller or message says your account, card or KYC will be blocked today.',
      'They ask for an OTP, PIN, CVV, or for you to click a link.',
      'Money leaves the account minutes later.',
    ],
    steps: taken({
      id: 'change-pins', title: 'Change your PINs and passwords',
      detail: 'Change the net banking password, UPI PIN and card PIN. Check for new payees, limits or devices you did not add, and remove them.',
    }),
    donts: [OTP, 'Do not call back the number that called you.', DELETE],
    proof: [...PAY_PROOF, 'The number that called and the time', 'The SMS or link they sent'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'upi-qr', group: 'taken', title: 'UPI or QR code fraud',
    short: 'A collect request, QR code or fake payment message',
    words: 'upi qr scan collect request gpay phonepe paytm wrong refund army olx',
    signs: [
      'They send a QR code or a request and say it is to receive money.',
      'You enter your UPI PIN and money goes out instead.',
      'Or they say they paid you too much by mistake and ask you to send it back.',
    ],
    steps: paid({
      id: 'upi-app', title: 'Report it inside your UPI app',
      detail: 'Open the payment in your UPI app, choose help or report a problem, and mark it as fraud. Block the UPI ID that asked for money.',
    }),
    donts: ['Do not enter your UPI PIN to receive money. A PIN is only for paying.', 'Do not scan a QR code to receive money.', DELETE],
    proof: [...PAY_PROOF, 'The QR code or request you received', 'The UPI ID and name shown'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'card-copy', group: 'taken', title: 'Card used or copied',
    short: 'A payment or ATM withdrawal you did not make',
    words: 'credit debit card clone skimming atm withdrawal pos swipe international',
    signs: [
      'You get an alert for a card payment or cash withdrawal you did not make.',
      'The card may still be with you: its details were copied at an ATM, a shop or a website.',
    ],
    steps: taken({
      id: 'card-controls', title: 'Ask for a new card and dispute the payment',
      detail: 'Block the card for good, not only for now. Ask the bank for its dispute form and list each payment you did not make. Turn off online and international use on your other cards.',
    }),
    donts: [OTP, 'Do not throw away the card. The police or bank may ask for it.', DELETE],
    proof: [...PAY_PROOF, 'Where you were and where the card was at that time', 'Place and time of the last ATM or shop use'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'sim-swap', group: 'taken', title: 'SIM swap',
    short: 'Your SIM stopped working and money went out',
    words: 'sim swap no network esim duplicate sim port mobile number',
    signs: [
      'Your phone suddenly has no network for a long time.',
      'Someone got a new SIM or eSIM on your number, so your OTPs go to them.',
    ],
    steps: taken({
      id: 'sim', title: 'Block the SIM and ask for a new one',
      detail: 'From another phone, call your mobile company and ask them to block the SIM now. Then go to their store with your ID. Ask for the date, time and place the other SIM was given out, in writing.',
    }, {
      id: 'sim-check', title: 'Check for other SIMs in your name',
      detail: 'Sanchar Saathi, the telecom department website, shows the mobile numbers in your name. Report any that is not yours.',
      action: { kind: 'link', label: 'Open Sanchar Saathi', url: 'https://sancharsaathi.gov.in/' },
    }),
    donts: ['Do not wait for the network to come back.', 'Do not approve any eSIM or port request you did not make.', DELETE],
    proof: [...PAY_PROOF, 'Time your network stopped', 'SMS about a SIM change', 'Reply from the mobile company'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'screen-share', group: 'taken', title: 'Screen sharing or remote app',
    short: 'They made you install an app to "help" you',
    words: 'anydesk teamviewer quicksupport remote screen share whatsapp video support',
    signs: [
      'A caller asks you to install a support app or share your screen.',
      'They can now see your OTPs and passwords, or control the phone.',
    ],
    steps: taken(cleanPhone),
    donts: ['Do not open your bank or UPI app on that phone until it is clean.', OTP, DELETE],
    proof: [...PAY_PROOF, 'Name of the app they made you install', 'The number that called and the time'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'fake-app-link', group: 'taken', title: 'Fake app, link or file',
    short: 'You opened a link or an APK file and lost money',
    words: 'apk link phishing traffic challan wedding invitation pm kisan malware virus charging usb public wifi',
    signs: [
      'A message has a link or APK file: a traffic fine, a wedding card, a bank update, a parcel.',
      'The app reads your SMS, or the page copies your bank details.',
      'It can also start from a public charging cable.',
    ],
    steps: taken({ ...cleanPhone, detail: cleanPhone.detail.replace('the app they made you install', 'the app or file you opened') }),
    donts: ['Do not open the link or file again.', 'Do not forward it to anyone.', OTP],
    proof: [...PAY_PROOF, 'The message with the link or file', 'The web address or app name'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'fake-customer-care', group: 'taken', title: 'Fake customer care number',
    short: 'You called a number found online',
    words: 'customer care google search refund courier airline helpline number',
    signs: [
      'You searched for a helpline and called the number shown first.',
      'They ask for a small payment, a form or a screen sharing app to give a refund.',
    ],
    steps: taken({
      id: 'report-number', title: 'Report the fake number',
      detail: 'Report it on the search or map page where you found it, and tell the real company. Take real numbers only from the official website, app or bill.',
    }, cleanPhone),
    donts: ['Do not call the number again.', OTP, RECOVERY],
    proof: [...PAY_PROOF, 'The page where you found the number', 'The number and the time of your call'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },
  {
    id: 'aadhaar-withdrawal', group: 'taken', title: 'Cash taken with Aadhaar fingerprint',
    short: 'A withdrawal with your thumbprint, no OTP',
    words: 'aeps aadhaar fingerprint biometric thumb bank mitra csp micro atm withdrawal',
    signs: [
      'Cash is withdrawn at a banking agent using your Aadhaar number and fingerprint.',
      'You get no OTP. You may find out only from an SMS or passbook entry.',
    ],
    steps: taken({
      id: 'lock-aadhaar', title: 'Lock your Aadhaar biometrics',
      detail: 'Lock them on the UIDAI website or app, so your fingerprint cannot be used for Aadhaar checks until you unlock it. Also ask the bank to turn off Aadhaar withdrawals on your account.',
      action: { kind: 'link', label: 'Open UIDAI', url: 'https://uidai.gov.in/' },
    }),
    donts: ['Do not give your fingerprint again if someone says the first one failed, without a receipt.', 'Do not share a clear copy of your Aadhaar. Use a masked one.', DELETE],
    proof: [...PAY_PROOF, 'Passbook entry marked AePS', 'Where you last gave your fingerprint'],
    letters: ['bank_fraud', 'cyber_portal_text'], police: true,
  },

  // ── B. Tricked into paying ─────────────────────────────────────────────────
  {
    id: 'investment', group: 'tricked', title: 'Fake investment or share trading',
    short: 'High returns, a trading app or a money doubling plan',
    words: 'investment trading stock ipo telegram whatsapp group ponzi chit double money mutual fund demat sebi',
    signs: [
      'A group or adviser shows big profits and asks you to pay into an app or account.',
      'The app shows gains, but you cannot take the money out.',
      'Or a plan pays old members with money from new ones.',
    ],
    steps: paid({
      id: 'sebi', title: 'For shares or trading, call SEBI',
      detail: 'SEBI is the share market regulator. Ask if the adviser or app is registered, and how to complain. 9 am to 6 pm, except on holidays.',
      action: { kind: 'call', number: '1800 266 7575' },
    }, {
      id: 'sachet', title: 'For a deposit or money doubling plan, use RBI Sachet',
      detail: 'Sachet is the Reserve Bank website to report people who collect deposits without permission.',
      action: { kind: 'link', label: 'Open RBI Sachet', url: 'https://sachet.rbi.org.in/' },
    }),
    donts: ['Do not pay a "tax" or "fee" to take your money out.', 'Do not bring in friends or family.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'Name or web address of the app', 'Screenshots of the balance shown'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'crypto', group: 'tricked', title: 'Crypto fraud',
    short: 'A fake coin, wallet or exchange',
    words: 'crypto bitcoin usdt wallet exchange coin token p2p',
    signs: [
      'They ask you to buy crypto and send it to a wallet or a new exchange.',
      'You cannot withdraw, or the coin or website disappears.',
    ],
    steps: paid({
      id: 'exchange', title: 'Tell the exchange you used',
      detail: 'Contact the support team of the exchange where you bought the crypto. Give the wallet address and transaction hash and ask them to flag it. Do it at once, because a crypto transfer cannot be reversed.',
    }),
    donts: ['Do not share your wallet recovery words with anyone.', 'Do not pay to "unlock" a wallet.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'Wallet address and transaction hash', 'Name of the exchange'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'job-task', group: 'tricked', title: 'Fake job or online task',
    short: 'Pay to get a job, or like and review for money',
    words: 'job task telegram part time work from home like youtube review data entry registration fee abroad visa',
    signs: [
      'Easy work for good pay: like videos, write reviews, enter data.',
      'They pay a little first, then ask you to pay for bigger tasks.',
      'Or a job offer asks for a registration, training or visa fee.',
    ],
    steps: paid({
      id: 'papers-shared', title: 'Protect the papers you shared',
      detail: 'If you sent your Aadhaar, PAN or bank details, watch your credit report for loans you did not take. If they used your bank account to pass money, tell the bank and the police now.',
    }),
    donts: ['Do not pay to get a job or to release your earnings.', 'Do not let anyone use your bank account or SIM.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'The job advert or offer letter', 'Name of the company they used'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'loan-offer', group: 'tricked', title: 'Fake loan offer',
    short: 'You paid a fee and the loan never came',
    words: 'loan offer processing fee insurance gst advance instant approval',
    signs: [
      'A loan is approved without checks.',
      'You must first pay a processing fee, insurance or tax. Then another fee.',
    ],
    steps: paid({
      id: 'check-lender', title: 'Check the lender',
      detail: 'See on the RBI website if the bank or loan company is real, and call it on its official number. Report a fake one on the RBI Sachet website.',
      action: { kind: 'link', label: 'Open RBI Sachet', url: 'https://sachet.rbi.org.in/' },
    }),
    donts: ['Do not pay any fee before a loan is given.', 'Do not send more ID papers or signed cheques.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'The approval letter they sent'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'loan-app', group: 'tricked', title: 'Loan app harassment',
    short: 'Threats, edited photos or calls to your contacts',
    words: 'loan app harassment recovery agent contacts photos morphed threat abuse instant loan',
    signs: [
      'An app gives a small loan and asks for much more in a few days.',
      'They threaten you, call your contacts or send edited photos.',
    ],
    steps: [
      {
        id: 'contacts', title: 'Cut off the app',
        detail: 'Take screenshots of the loan and the threats first. Then turn off the permissions of the app for contacts, photos and SMS, and remove it. Tell your contacts to ignore the messages.',
      },
      {
        id: 'danger', title: 'If you are afraid for your safety, call 112',
        detail: 'Threats and sharing edited photos can be crimes, even if you owe money. If you feel you cannot cope, talk to someone you trust or call Tele-MANAS, the free government mental health line, on 14416.',
        action: { kind: 'call', number: '112' },
      },
      { ...call1930, title: 'If you lost money, call 1930' },
      portal,
      {
        id: 'lender', title: 'Complain about the lender',
        detail: 'If a real bank or RBI-registered company is behind the app, complain to its grievance officer. If it does not answer in 30 days, you can complain to the RBI Ombudsman, which covers most banks but not every loan company. If it is not registered, report it on the RBI Sachet website.',
        action: { kind: 'link', label: 'Open RBI Sachet', url: 'https://sachet.rbi.org.in/' },
      },
    ],
    donts: ['Do not take another loan to pay this one.', 'Do not pay more because of edited photos. Paying often does not stop them.', DELETE],
    proof: [...CHAT_PROOF, 'Name of the app and where you got it', 'Amount received, amount paid and dates', 'Messages sent to your contacts'],
    letters: ['cyber_portal_text'], police: true,
  },
  {
    id: 'digital-arrest', group: 'tricked', title: 'Digital arrest',
    short: 'A fake police, CBI or court video call',
    words: 'digital arrest cbi ed police customs parcel drugs video call skype warrant court narcotics',
    signs: [
      'A caller says a parcel, SIM or account in your name is part of a crime.',
      'They keep you on a video call, show a uniform or a fake order, and say you are under "digital arrest".',
      'They ask you to move money for "checking".',
    ],
    steps: [
      {
        id: 'cut', title: 'Cut the call. You are not under arrest',
        detail: 'There is no digital arrest in law. No police officer, CBI, ED, customs or court arrests anyone or asks for money on a video call. Tell a family member or neighbour now.',
      },
      call1930, bankNow, portal, chakshu, bankWritingThreat, followUp,
    ],
    donts: ['Do not stay on the call or keep it secret.', 'Do not move money for "verification".', 'Do not send ID papers or statements.'],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'The fake order, notice or ID card', 'Time and length of the calls'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'cut-off-threat', group: 'tricked', title: 'Threat to cut electricity, gas or SIM',
    short: '"Your connection will be cut tonight"',
    words: 'electricity bill gas power cut sim disconnect trai fastag challan',
    signs: [
      'An SMS or call says your power, gas or SIM will be cut tonight for an unpaid bill.',
      'It gives a mobile number to call, or a link or app to pay.',
    ],
    steps: paid({
      id: 'real-office', title: 'Check with the real office',
      detail: 'Look at your last bill, or the official app or website, for the true amount and phone number.',
    }, chakshu),
    donts: ['Do not call the number in the message.', 'Do not install an app to pay a bill.', OTP],
    proof: [...PAY_PROOF, 'The SMS or call record', 'Your last real bill'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'lottery', group: 'tricked', title: 'Lottery, prize or inheritance',
    short: 'Pay a fee to receive a prize or gift',
    words: 'lottery kbc prize lucky draw gift inheritance customs parcel foreign',
    signs: [
      'You won something you never entered, or a stranger left you money.',
      'You must pay tax, customs or a transfer fee first.',
    ],
    steps: paid(chakshu),
    donts: ['Do not pay to receive a prize.', 'Do not send your ID or bank papers.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'The prize letter, picture or voice message'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'shopping', group: 'tricked', title: 'Online shopping or resale fraud',
    short: 'Paid, but nothing came, or a fake buyer',
    words: 'shopping website instagram olx fake product not delivered seller buyer cash on delivery parcel ticket hotel booking rent',
    signs: [
      'A shop or page offers a very low price, takes payment and stops answering.',
      'Or a buyer for your used item sends a QR code or a fake payment receipt.',
      'It also happens with hotel, ticket and rent bookings.',
    ],
    steps: paid({
      id: 'consumer', title: 'If the shop is real, call the consumer helpline',
      detail: 'For a real company that sent the wrong item or refuses a refund, call the National Consumer Helpline. It is free and works in 17 languages.',
      action: { kind: 'call', number: '1915' },
    }),
    donts: ['Do not pay again for "delivery" or "refund" charges.', 'Do not hand over an item until the money shows in your own bank app.', DELETE],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'The advert, page or web address', 'Order number or bill'],
    letters: ['cyber_portal_text', 'bank_fraud', 'consumer_notice'], police: true,
  },
  {
    id: 'marriage-dating', group: 'tricked', title: 'Marriage or dating fraud',
    short: 'Someone you met online asked for money',
    words: 'matrimony marriage dating romance love tinder shaadi gift customs foreign doctor',
    signs: [
      'You met online and they became close very quickly.',
      'They avoid meeting. Then there is an emergency, a gift stuck at customs or an investment idea.',
    ],
    steps: paid({
      id: 'profile', title: 'Report the profile',
      detail: 'Save the profile page first. Then report it on the dating or marriage site. If they threaten to share your photos, open "Blackmail with photos or videos" in this section.',
      action: { kind: 'screen', label: 'Blackmail with photos or videos', route: '/fraud-checklist/blackmail' },
    }),
    donts: ['Do not feel ashamed. This is a planned crime.', 'Do not send private photos.', RECOVERY],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'Link and pictures of the profile'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'fake-friend', group: 'tricked', title: 'Fake friend, relative or boss',
    short: 'A known name or voice asked for urgent money',
    words: 'impersonation friend relative boss whatsapp new number ai voice clone facebook hacked accident gift card',
    signs: [
      'A message from a new number, or a copied profile, uses the name or photo of someone you know.',
      'A voice call may sound like them. The voice can be made by a computer.',
      'They need money at once and say not to call.',
    ],
    steps: paid({
      id: 'real-person', title: 'Call the real person',
      detail: 'Use the number you already had. Ask them to warn others and to report the fake or hacked account.',
    }, chakshu),
    donts: ['Do not send money before you speak to the person on their old number.', 'Do not share a code sent to your phone. It can give away your WhatsApp.', DELETE],
    proof: [...PAY_PROOF, ...CHAT_PROOF, 'Link to the fake profile'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'betting', group: 'tricked', title: 'Betting or gaming app',
    short: 'You cannot take your money out',
    words: 'betting gaming game cricket casino rummy app withdraw satta online money game',
    signs: [
      'You win at first. When you try to withdraw, they ask for more money or block you.',
      'The app came from a link, not from an app store.',
    ],
    steps: paid({
      id: 'legal-help', title: 'Get legal help if you are worried',
      detail: 'A 2025 law bans online money games in India. If you are worried about your own part in it, speak to a lawyer first. Free legal aid is on 15100.',
      action: { kind: 'call', number: '15100' },
    }),
    donts: ['Do not pay to withdraw your winnings.', 'Do not let the app use your bank account to pass money.', RECOVERY],
    proof: [...PAY_PROOF, 'Name and link of the app', 'Your user ID and the balance shown', 'Accounts or UPI IDs you paid'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },
  {
    id: 'business-email', group: 'tricked', title: 'Business email fraud',
    short: 'A fake email changed the bank details on a bill',
    words: 'business email invoice vendor supplier bank details changed company ceo compromise',
    signs: [
      'An email that looks like your supplier or director gives a new bank account.',
      'The address differs by one letter, or the real mailbox was hacked.',
    ],
    steps: paid({
      id: 'mailbox', title: 'Secure the mailbox and tell the supplier',
      detail: 'Call the supplier on a number you already had. Change the email password, turn on two-step login, and remove forwarding rules you did not set. Ask your IT person to keep the login records.',
    }),
    donts: ['Do not reply to the same email thread.', 'Do not accept new bank details without a phone call.', 'Do not delete the email. Its full header is proof.'],
    proof: [...PAY_PROOF, 'The fake email with its full header', 'The real bill and the changed one', 'Company papers and your authority letter'],
    letters: ['cyber_portal_text', 'bank_fraud'], police: true,
  },

  // ── C. Blackmail, or your name used ────────────────────────────────────────
  {
    id: 'blackmail', group: 'threat', title: 'Blackmail with photos or videos',
    short: 'They threaten to share private or edited pictures',
    words: 'sextortion blackmail nude video call photo morphed whatsapp threat private deepfake',
    signs: [
      'A video call or chat was recorded, or your photo was edited.',
      'They ask for money or more pictures, and say they will send it to your family.',
    ],
    steps: [
      {
        id: 'dont-pay', title: 'Do not pay and stop replying',
        detail: 'Paying usually brings more demands. This is a crime against you. You did nothing wrong. Tell one person you trust.',
      },
      {
        id: 'safe', title: 'In danger now? Call 112',
        detail: 'If you feel you cannot cope, call Tele-MANAS, the free government mental health line, on 14416, at any hour.',
        action: { kind: 'call', number: '112' },
      },
      {
        id: 'child', title: 'Under 18? Call Childline',
        detail: 'Free, day and night. Do not save or forward the pictures of a child, not even as proof. Tell the police where they are.',
        action: { kind: 'call', number: '1098' },
      },
      {
        id: 'women', title: 'Women: call 181 or open Women’s Shield',
        detail: '181 is the free women’s helpline. Women’s Shield in this app has more help about private photos and stalking.',
        action: { kind: 'screen', label: 'Open Women’s Shield', route: '/women-shield' },
      },
      {
        ...portal,
        title: 'Report it on cybercrime.gov.in',
        detail: 'Choose your state, and the option for crimes against women and children if it fits. Upload the chat and the profile link. Save the acknowledgement number.',
      },
      {
        id: 'takedown', title: 'Ask for the pictures to be removed',
        detail: 'Report the account and the picture in the app where it was shared, and choose the option for private pictures. The app decides, and copies can stay elsewhere, so also tell the police. Then make your own profiles private.',
      },
      { ...call1930, title: 'If you already paid, call 1930' },
    ],
    donts: ['Do not pay or send more pictures.', 'Do not delete the chat before you take screenshots.', 'Do not blame yourself or hide it.'],
    proof: [...CHAT_PROOF, 'Link to their profile', 'The threat and the demand for money', 'Payment details, if you paid'],
    letters: ['cyber_portal_text'], police: true,
  },
  {
    id: 'loan-in-my-name', group: 'threat', title: 'Loan or account in your name',
    short: 'Someone used your PAN, Aadhaar or photo',
    words: 'identity theft pan aadhaar loan not mine cibil credit report fake account sim gst',
    signs: [
      'You get recovery calls or see a loan you never took.',
      'Or a bank account, SIM or business was opened with your papers.',
    ],
    steps: [
      {
        id: 'credit-report', title: 'Get your credit report',
        detail: 'Each credit company, such as CIBIL, gives one free full report a year. Look for loans, cards and enquiries you do not know. Raise a dispute on the website of that company.',
      },
      {
        id: 'lender', title: 'Write to the bank or loan company',
        detail: 'Say you did not take the loan. Ask for the papers used and for recovery to stop. RBI rules give the lender and the credit company 30 days to settle a complaint about a wrong record.',
      },
      portal,
      {
        id: 'sim-check', title: 'Check for SIMs in your name',
        detail: 'Sanchar Saathi, the telecom department website, shows the mobile numbers in your name. Report any that is not yours.',
        action: { kind: 'link', label: 'Open Sanchar Saathi', url: 'https://sancharsaathi.gov.in/' },
      },
      {
        id: 'lock-aadhaar', title: 'Lock your Aadhaar biometrics',
        detail: 'Lock them on the UIDAI website or app, so your fingerprint cannot be used for Aadhaar checks until you unlock it.',
        action: { kind: 'link', label: 'Open UIDAI', url: 'https://uidai.gov.in/' },
      },
      { ...followUp, detail: 'If a bank or RBI-registered company does not answer in 30 days, or you do not agree with its answer, you can complain free to the RBI Ombudsman within the next 90 days. The 90 days count from the end of those 30 days or from the last reply, whichever is later. It can also turn a complaint down.' },
    ],
    donts: ['Do not pay any part of the loan. It can look like you accept it.', 'Do not ignore a court or legal notice about it. Get legal help on 15100.', 'Do not share clear copies of your ID. Write the purpose and date across them.'],
    proof: ['Credit report showing the loan', 'Recovery calls, SMS and letters', 'Proof of where you were or worked on that date', 'Where you last shared your papers'],
    letters: ['loan_not_mine', 'cyber_portal_text'], police: true,
  },
  {
    id: 'account-frozen', group: 'threat', title: 'Your account was frozen or misused',
    short: 'Stolen money passed through your account',
    words: 'account frozen freeze lien hold mule rent account commission stolen money p2p police notice',
    signs: [
      'The bank puts your account or an amount on hold because of a cyber complaint, often from another state.',
      'It can happen after you sold something, traded crypto, or let someone use your account.',
    ],
    steps: [
      {
        id: 'ask-bank', title: 'Ask the bank for the details in writing',
        detail: 'You need the complaint number, the police station and officer, the disputed amount and a copy of the notice.',
      },
      {
        id: 'only-amount', title: 'Ask to hold only the disputed amount',
        detail: 'Under the home ministry procedure of January 2026, the hold should normally be only on the disputed amount, not on the whole account.',
      },
      {
        id: 'grievance', title: 'Ask the bank to send your request to the police',
        detail: 'The bank checks your papers and can send the request to the investigating officer. The police or a court may have to decide, and it can take time. If you do not agree with the result, ask for the district grievance officer and then the state grievance officer.',
      },
      {
        id: 'lawyer', title: 'If you let someone use your account, speak to a lawyer first',
        detail: 'Lending your account can be treated as part of the crime. Do not ignore a police notice. Free legal aid is on 15100.',
        action: { kind: 'call', number: '15100' },
      },
    ],
    donts: ['Do not pay anyone who offers to unfreeze the account.', 'Do not send the money back to a stranger yourself. Go through the bank.', 'Do not give false reasons for the payment.'],
    proof: ['Bank message about the hold', 'Statement showing the disputed payment', 'Bill, chat or order that explains the payment', 'Any police notice'],
    letters: ['account_frozen'], police: false,
  },

  // ── D. Not yet lost ────────────────────────────────────────────────────────
  {
    id: 'suspicious-message', group: 'check', title: 'Suspicious call, SMS or WhatsApp',
    short: 'No money lost, but it looks like fraud',
    words: 'spam suspicious call sms whatsapp number link check scam report block',
    signs: [
      'An unknown caller asks for an OTP, money, ID papers or an app install.',
      'A message creates hurry: today, tonight, last day.',
    ],
    steps: [
      {
        id: 'nothing', title: 'Do nothing they ask',
        detail: 'Do not press a key, open the link or call back. Take a screenshot with the number and time.',
      },
      chakshu,
      {
        id: 'check-number', title: 'Check the number, UPI ID or website',
        detail: 'cybercrime.gov.in has a page to search a suspect phone number, account, UPI ID or website. No result does not mean it is safe.',
        action: { kind: 'link', label: 'Open suspect search', url: 'https://cybercrime.gov.in/suspect-search' },
      },
      {
        id: 'block', title: 'Block it and warn your family',
        detail: 'Tell older people and children at home what the message looked like.',
      },
      {
        id: 'shared', title: 'Already shared something?',
        detail: 'If you gave an OTP, card number or password, call your bank now, even if no money has gone. If money has gone, call 1930.',
        action: { kind: 'call', number: '1930' },
      },
    ],
    donts: [OTP, 'Do not install an app someone sends you.', 'Do not argue with the caller or give your name.'],
    proof: ['Screenshot with the number, date and time', 'The link, as text. Do not open it'],
    letters: ['cyber_portal_text'], police: false,
  },
];

export const caseById = (id: string | undefined): FraudCase | undefined => CASES.find((c) => c.id === id);

/** Every word typed must be found somewhere in the case. */
export function searchCases(query: string): FraudCase[] {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!typed.length) return CASES;
  return CASES.filter((c) => {
    const text = [c.title, c.short, c.words, ...c.signs].join(' ').toLowerCase();
    return typed.every((w) => text.includes(w));
  });
}
