/**
 * The missing person complaint, as a letter to the police station.
 *
 * Built on the device from the interview answers. States only what the person
 * answered. The Supreme Court line refers to G. Ganesh v. State of Tamil Nadu,
 * SLP (Crl.) 11263/2025, orders of 22 May and 5 August 2026.
 */
import { escapeHtml } from '../letterHtml';

export type MissingLang = 'en' | 'hi' | 'mr';
type T = Record<MissingLang, string>;

const ROWS: [string, T][] = [
  ['missing_name', { en: 'Name of the missing person', hi: 'लापता व्यक्ति का नाम', mr: 'बेपत्ता व्यक्तीचे नाव' }],
  ['age', { en: 'Age', hi: 'आयु', mr: 'वय' }],
  ['relationship', { en: 'My relationship to them', hi: 'उनसे मेरा संबंध', mr: 'त्यांच्याशी माझे नाते' }],
  ['last_seen_date', { en: 'Last seen: date and time', hi: 'आखिरी बार कब देखा', mr: 'शेवटचे केव्हा पाहिले' }],
  ['last_seen_place', { en: 'Last seen: place', hi: 'आखिरी बार कहाँ देखा', mr: 'शेवटचे कुठे पाहिले' }],
  ['last_known_contact', { en: 'Last person to see or speak with them', hi: 'आखिरी बार किसने देखा या बात की', mr: 'शेवटचे कोणी पाहिले किंवा बोलले' }],
  ['physical_description', { en: 'Appearance and clothes', hi: 'हुलिया और कपड़े', mr: 'वर्णन आणि कपडे' }],
  ['distinguishing_marks', { en: 'Identifying marks', hi: 'पहचान चिह्न', mr: 'ओळखीच्या खुणा' }],
  ['mobile_or_vehicle', { en: 'Mobile phone or vehicle with them', hi: 'साथ में मोबाइल या वाहन', mr: 'सोबत मोबाईल किंवा वाहन' }],
  ['possible_destination', { en: 'Where they may have gone', hi: 'कहाँ गए हो सकते हैं', mr: 'कुठे गेले असू शकतात' }],
  ['reason_if_known', { en: 'Possible reason', hi: 'संभावित कारण', mr: 'संभाव्य कारण' }],
  ['previous_missing', { en: 'Gone missing before', hi: 'क्या पहले भी लापता हुए', mr: 'यापूर्वी बेपत्ता झाले होते का' }],
];

const TEXT = {
  heading: { en: 'MISSING PERSON COMPLAINT', hi: 'लापता व्यक्ति की शिकायत', mr: 'बेपत्ता व्यक्तीची तक्रार' },
  to: { en: 'To,', hi: 'सेवा में,', mr: 'प्रति,' },
  officer: { en: 'The Station House Officer', hi: 'थाना प्रभारी', mr: 'पोलीस ठाणे प्रभारी अधिकारी' },
  date: { en: 'Date', hi: 'दिनांक', mr: 'दिनांक' },
  subject: { en: 'Subject: Missing person', hi: 'विषय: लापता व्यक्ति', mr: 'विषय: बेपत्ता व्यक्ती' },
  child: { en: 'The missing person is a child under 18.', hi: 'लापता व्यक्ति 18 वर्ष से कम आयु का बच्चा है।', mr: 'बेपत्ता व्यक्ती 18 वर्षांखालील मूल आहे.' },
  sir: { en: 'Sir / Madam,', hi: 'महोदय / महोदया,', mr: 'महोदय / महोदया,' },
  intro: {
    en: 'I am reporting that the person described below is missing.',
    hi: 'मैं सूचित करना चाहता/चाहती हूँ कि नीचे बताया गया व्यक्ति लापता है।',
    mr: 'खाली वर्णन केलेली व्यक्ती बेपत्ता आहे, हे मी कळवू इच्छितो/इच्छिते.',
  },
  ask: { en: 'I request you to:', hi: 'मेरा निवेदन है कि:', mr: 'माझी विनंती आहे की:' },
  asks: {
    en: [
      'Register an FIR at once and start the search. The Supreme Court has directed that an FIR must be registered immediately for every missing person, whatever their age (G. Ganesh v. State of Tamil Nadu, 2026).',
      'Give me a free copy of the FIR, as provided in Section 173(2) of the Bharatiya Nagarik Suraksha Sanhita, 2023.',
      'Share these details with other police stations.',
    ],
    hi: [
      'तुरंत FIR दर्ज करें और तलाश शुरू करें। सुप्रीम कोर्ट का निर्देश है कि हर लापता व्यक्ति के लिए, किसी भी उम्र का हो, तुरंत FIR दर्ज की जाए (जी. गणेश बनाम तमिलनाडु राज्य, 2026)।',
      'भारतीय नागरिक सुरक्षा संहिता, 2023 की धारा 173(2) के अनुसार मुझे FIR की मुफ्त प्रति दें।',
      'यह जानकारी दूसरे पुलिस थानों को भी भेजें।',
    ],
    mr: [
      'तात्काळ FIR नोंदवा आणि शोध सुरू करा. प्रत्येक बेपत्ता व्यक्तीसाठी, वय कितीही असले तरी, तात्काळ FIR नोंदवावा असा सर्वोच्च न्यायालयाचा आदेश आहे (जी. गणेश विरुद्ध तामिळनाडू राज्य, 2026).',
      'भारतीय नागरिक सुरक्षा संहिता, 2023 च्या कलम 173(2) नुसार मला FIR ची मोफत प्रत द्या.',
      'ही माहिती इतर पोलीस ठाण्यांनाही पाठवा.',
    ],
  } as Record<MissingLang, string[]>,
  declare: {
    en: 'The information above is true to the best of my knowledge.',
    hi: 'ऊपर दी गई जानकारी मेरी जानकारी के अनुसार सत्य है।',
    mr: 'वरील माहिती माझ्या माहितीनुसार खरी आहे.',
  },
  faithfully: { en: 'Yours faithfully,', hi: 'भवदीय,', mr: 'आपला/आपली,' },
  signature: { en: 'Signature', hi: 'हस्ताक्षर', mr: 'स्वाक्षरी' },
  address: { en: 'Address', hi: 'पता', mr: 'पत्ता' },
  mobile: { en: 'Mobile', hi: 'मोबाइल', mr: 'मोबाईल' },
  location: { en: 'Map location where last seen', hi: 'आखिरी बार देखे जाने की जगह (नक्शा)', mr: 'शेवटचे पाहिल्याचे ठिकाण (नकाशा)' },
  photos: { en: 'Photographs', hi: 'तस्वीरें', mr: 'छायाचित्रे' },
  photo: { en: 'Photo', hi: 'तस्वीर', mr: 'छायाचित्र' },
  unknown: { en: 'Not known', hi: 'पता नहीं', mr: 'माहीत नाही' },
  none: { en: 'None', hi: 'कोई नहीं', mr: 'काहीही नाही' },
  note: {
    en: 'Draft prepared with DHARA. It has not been sent to the police. Sign it and hand it in at a police station. In an emergency call 112. For a missing child also call 1098.',
    hi: 'यह मसौदा DHARA की मदद से बना है। यह पुलिस को नहीं भेजा गया है। हस्ताक्षर करके इसे थाने में दें। आपात स्थिति में 112 पर कॉल करें। बच्चा लापता हो तो 1098 पर भी कॉल करें।',
    mr: 'हा मसुदा DHARA च्या मदतीने तयार केला आहे. तो पोलिसांना पाठवलेला नाही. सही करून पोलीस ठाण्यात द्या. आणीबाणीत 112 वर कॉल करा. मूल बेपत्ता असल्यास 1098 वरही कॉल करा.',
  },
};

const BLANK = '____________';

export function missingLetterHtml(input: {
  answers: Record<string, string>;
  lang: MissingLang;
  location?: { latitude: number; longitude: number; accuracy?: number } | null;
  locationUrl?: string;
  photos?: string[];
  company?: string;
}): string {
  const { answers, lang, location, locationUrl, photos = [], company } = input;
  const say = (t: T) => t[lang] || t.en;
  const clean = (key: string) => {
    const v = (answers[key] || '').trim();
    if (!v || v === '—') return '';
    if (/^(unknown|not known|don'?t know)\.?$/i.test(v)) return say(TEXT.unknown);
    if (/^none\.?$/i.test(v)) return say(TEXT.none);
    return v;
  };
  const show = (key: string) => escapeHtml(clean(key)) || BLANK;
  const age = clean('age');
  const subject = [show('missing_name'), age && `${say(ROWS[1][1])} ${escapeHtml(age)}`].filter(Boolean).join(', ');
  const rows = ROWS.filter(([key]) => clean(key))
    .map(([key, name]) => `<tr><th>${say(name)}</th><td>${escapeHtml(clean(key)).replace(/\n/g, '<br/>')}</td></tr>`)
    .join('\n');
  const today = new Date();
  const date = [today.getDate(), today.getMonth() + 1].map((n) => String(n).padStart(2, '0')).concat(String(today.getFullYear())).join('/');
  const point = location ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}` : '';

  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"/><title>${say(TEXT.heading)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', Arial, sans-serif; font-size: 10.5pt; line-height: 1.4; color: #111; margin: 0; }
  h1 { font-size: 14pt; text-align: center; margin: 0 0 12pt; }
  p { margin: 0 0 7pt; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 11pt; }
  th, td { border: 1px solid #999; padding: 3.5pt 7pt; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  th { width: 38%; background: #f3f3f3; font-weight: bold; }
  ol { margin: 0 0 9pt; padding-left: 18pt; } li { margin-bottom: 4pt; }
  .sign { break-inside: avoid; margin-top: 10pt; }
  .note { border-top: 1px solid #999; margin-top: 10pt; padding-top: 6pt; font-size: 9pt; color: #444; }
  h2 { font-size: 12pt; margin: 14pt 0 6pt; } figure { margin: 0 0 12pt; break-inside: avoid; }
  img { max-width: 100%; max-height: 360px; object-fit: contain; }
</style></head><body>
<h1>${say(TEXT.heading)}</h1>
<p>${say(TEXT.date)}: ${date}</p>
<p>${say(TEXT.to)}<br/>${say(TEXT.officer)}<br/>${show('police_station')}</p>
<p><strong>${say(TEXT.subject)} – ${subject}</strong></p>
<p>${say(TEXT.sir)}</p>
<p>${say(TEXT.intro)}${answers.is_minor === 'YES' ? ` <strong>${say(TEXT.child)}</strong>` : ''}</p>
<table>
${rows}
${point ? `<tr><th>${say(TEXT.location)}</th><td>${point}${location?.accuracy ? ` (±${Math.round(location.accuracy)} m)` : ''}${locationUrl ? `<br/><a href="${escapeHtml(locationUrl)}">${escapeHtml(locationUrl)}</a>` : ''}</td></tr>` : ''}
</table>
<p>${say(TEXT.ask)}</p>
<ol>${TEXT.asks[lang].map((a) => `<li>${a}</li>`).join('')}</ol>
<p>${say(TEXT.declare)}</p>
<div class="sign"><p>${say(TEXT.faithfully)}</p>
<p>${say(TEXT.signature)}: ${BLANK}${BLANK}</p>
<p>${show('reporter_name')}<br/>${say(TEXT.address)}: ${show('reporter_address')}<br/>${say(TEXT.mobile)}: ${show('reporter_mobile')}</p></div>
${photos.length ? `<h2>${say(TEXT.photos)}</h2>${photos.map((src, i) => `<figure><img src="${src}"/><figcaption>${say(TEXT.photo)} ${i + 1}</figcaption></figure>`).join('')}` : ''}
<div class="note">${say(TEXT.note)}${company ? ` © DHARA · ${escapeHtml(company)}` : ''}</div>
</body></html>`;
}
