/**
 * Search on All help (QA report of 29 Dec 2026, point H07).
 *
 * The search only looked at the words printed on the cards, so "UPI", "dowry",
 * "302" or a full sentence found nothing. Each card now also has everyday words
 * for the same problem, in English, Hinglish, Hindi, Marathi, Telugu and Tamil.
 * It only picks a card. It never says what the law is.
 */

/** Everyday words per card, by the card's route. A phrase of two words or more must appear whole. */
const WORDS: Record<string, string> = {
  '/women-shield': 'dowry, dahej, domestic violence, stalking, molest, harass, eve teasing, abuse, husband beating, husband hits, beating me, in-laws, women, woman, wife, 498a, दहेज, घरेलू हिंसा, छेड़छाड़, पीछा, महिला, हुंडा, छळ, వరకట్నం, కట్నం, గృహ హింస, வரதட்சணை, குடும்ப வன்முறை',
  '/family-journey': 'trip, travel, travelling, journey, reach home, यात्रा, सफर, प्रवास, ప్రయాణం, பயணம்',
  '/campus-safety': 'ragging, college, hostel, university, senior students, रैगिंग, कॉलेज, रॅगिंग, ర్యాగింగ్, ராகிங்',
  '/missing': 'missing, lost child, lost my child, not come home, did not come home, kidnap, kidnapped, लापता, गुमशुदा, बेपत्ता, తప్పిపోయ, காணாமல்',
  '/emergency': 'emergency, danger, ambulance, fire, 112, 100, 108, accident, खतरा, आपातकाल, एम्बुलेंस, आणीबाणी, అత్యవసర, அவசர',
  children: 'child, children, kid, minor, pocso, 1098, child labour, child marriage, बच्चा, बच्चे, बाल, मूल, मुले, పిల్లలు, బాల, குழந்தை',
  '/(tabs)/lookup': 'court, court case, case status, next date, hearing date, ecourts, cnr, कोर्ट, अदालत, न्यायालय',
  '/action-plan': 'bail, hearing, arrest, arrested, jail, custody, जमानत, ज़मानत, गिरफ्तार, जामीन, अटक',
  land: 'my land, land dispute, land record, land records, property papers, khata, patta, 7/12, जमीन, ज़मीन, भूमि, जमिनी',
  '/fir-draft': 'police, fir, complaint, theft, stolen, stole, robbery, snatch, assault, beaten, murder, cheated, cheating, threat, threaten, dowry, dahej, lost phone, lost my phone, lost wallet, lost item, चोरी, पुलिस, शिकायत, मारपीट, हत्या, धमकी, दहेज, पोलीस, तक्रार, हुंडा, పోలీసు, ఫిర్యాదు, దొంగతనం, కట్నం, போலீஸ், புகார், திருட்டு',
  '/drafts': 'notice, letter, cheque, check bounce, bounced, 138, legal notice, money back, lent money, owes me, loan to friend, चेक, नोटिस, उधार, नोटीस, చెక్, నోటీసు, காசோலை, நோட்டீஸ்',
  '/drafts/consumer_notice': 'consumer, defective, refund, shop, seller, product, warranty, online order, bad service, amazon, flipkart, 1915, उपभोक्ता, दुकानदार, रिफंड, खराब सामान, ग्राहक, వినియోగదారు, రీఫండ్, நுகர்வோர்',
  '/drafts/deposit_refund': 'deposit, landlord, tenant, rent, house owner, flat owner, evict, eviction, vacate, makan malik, किराया, किरायेदार, मकान मालिक, जमा राशि, डिपॉजिट, भाडे, घरमालक, अनामत, అద్దె, ఇంటి యజమాని, డిపాజిట్, வாடகை, வீட்டு உரிமையாளர்',
  '/drafts/unpaid_salary': 'salary, wage, wages, unpaid, employer, boss, company not paying, not paid me, overtime, tankha, वेतन, तनख्वाह, मजदूरी, पगार, జీతం, சம்பளம்',
  '/drafts/rti_application': 'rti, information, government office, sarkari, सूचना का अधिकार, सरकारी, माहिती अधिकार, సమాచార హక్కు, தகவல் உரிமை',
  '/(tabs)/voter-roll': 'vote, voter, voter id, epic, election, form 6, form 8, मतदाता, वोटर, मतदार, ఓటరు, வாக்காளர்',
  '/fraud-checklist': 'cyber, upi, fraud, scam, otp, hacked, hack, 1930, phishing, online money, money gone, digital arrest, loan app, gpay, google pay, phonepe, paytm, blackmail, धोखाधड़ी, ठगी, साइबर, ऑनलाइन पैसे, यूपीआई, फसवणूक, మోసం, సైబర్, யூபிஐ, மோசடி, சைபர்',
  '/visitor': 'foreigner, foreign, tourist, visa, passport, embassy, frro, visitor, विदेशी, वीज़ा, पासपोर्ट, పాస్‌పోర్ట్, வீசா',
};
const LISTS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, v.split(', ')]));

const clean = (s: string) => s.toLowerCase().normalize('NFC').replace(/[’‘]/g, "'").replace(/[^\p{L}\p{M}\p{N}'\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

/** "302", "section 302", "IPC 420", "BNS 103(1)", "धारा 302". */
export function isSectionQuery(query: string): boolean {
  return /^(?:(?:section|sec|s|धारा|कलम|ipc|bns|bnss|crpc)\.?\s*)*\d{1,3}[a-z]{0,2}(?:\s*\(\w+\))*(?:\s*(?:of\s+)?(?:ipc|bns|bnss|crpc))?$/i.test(query.trim());
}

/** Does this card's everyday-word list fit what was typed? */
export function helpWordsMatch(key: string, query: string): boolean {
  const list = LISTS[key];
  const q = clean(query);
  if (!list || !q) return false;
  const words = q.split(' ');
  const hit = list.some((w) => (w.includes(' ')
    ? ` ${q} `.includes(` ${w} `)
    // From 4 letters on, an ending may follow ("landlord's", "deposits").
    : words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 3 && /\D/.test(x) && w.startsWith(x) && words.length === 1))));
  if (hit) return true;
  return key === '/fir-draft' && isSectionQuery(query) && !['112', '100', '108', '138'].includes(q);
}

/** A question or a section number: the Ask button is offered under the cards too. */
export const wantsAsk = (query: string) => isSectionQuery(query) || clean(query).split(' ').length >= 3;
