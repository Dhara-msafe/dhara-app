/**
 * The missing person complaint, and the letter to the Superintendent of
 * Police when a station refuses. Built on the device from the answers, and
 * they state only what the person answered.
 *
 * The Supreme Court line refers to G. Ganesh v. State of Tamil Nadu,
 * SLP (Crl.) 11263/2025, orders of 22 May and 5 August 2026.
 * No app name on these pages: they are the person's own letters.
 */
import { DRAFT_LINE } from '../draftNote';
import { escapeHtml } from '../letterHtml';
import { answerRows, formatDate, hasChoice, isChild, papersList, showAnswer, type Answers } from './model';
import type { MissingLang, Say } from './words';

export type LetterInput = {
  answers: Answers; lang: MissingLang; say: Say; now?: Date;
  location?: { latitude: number; longitude: number; accuracy?: number } | null;
  locationUrl?: string;
  /** Pictures as data addresses. The first one is also printed at the top of the letter. */
  photos?: string[];
};

const BLANK = '____________';
const STYLE = `
  @page { size: A4; margin: 15mm; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', Arial, sans-serif; font-size: 10.5pt; line-height: 1.4; color: #111; margin: 0; }
  .draft { font-size: 9pt; font-weight: bold; color: #8b0000; text-align: center; border: 1px solid #8b0000; padding: 3pt; }
  h1 { font-size: 14pt; text-align: center; margin: 0 0 12pt; }
  p { margin: 0 0 7pt; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 11pt; }
  th, td { border: 1px solid #999; padding: 3.5pt 7pt; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  tr { break-inside: avoid; }
  th { width: 38%; background: #f3f3f3; font-weight: bold; }
  .ask { break-after: avoid; }
  ol { margin: 0 0 9pt; padding-left: 18pt; } li { margin-bottom: 4pt; }
  .sign { break-inside: avoid; margin-top: 10pt; }
  h2 { font-size: 12pt; margin: 14pt 0 6pt; } figure { margin: 0 0 12pt; break-inside: avoid; }
  .face { float: right; margin: 0 0 8pt 14pt; text-align: center; font-size: 9pt; }
  .face img { display: block; margin: 0 auto 3pt; max-width: 38mm; max-height: 48mm; border: 1px solid #999; }
  .rest { clear: both; }
  img { max-width: 100%; max-height: 360px; object-fit: contain; }
  @media screen { body { padding: 20px; max-width: 760px; margin: 0 auto; } }`;

const page = (lang: MissingLang, say: Say, title: string, body: string) =>
  `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${escapeHtml(title)}</title>
<style>${STYLE}</style></head><body>
<p class="draft">${escapeHtml(say(DRAFT_LINE))}</p>
<h1>${escapeHtml(title)}</h1>
${body}
</body></html>`;

const lines = (text: string) => escapeHtml(text).replace(/\n/g, '<br/>');
const orBlank = (text: string | undefined) => lines((text ?? '').trim()) || BLANK;

function subjectOf(a: Answers, say: Say): string {
  const age = showAnswer(a.age, say);
  return [orBlank(a.missing_name), age && `${escapeHtml(say('Age'))} ${escapeHtml(age)}`].filter(Boolean).join(', ');
}
/** The person's picture, at the top right of the first page. */
const facePhoto = (a: Answers, photos: string[]) =>
  photos[0] ? `<figure class="face"><img src="${escapeHtml(photos[0])}"/><figcaption>${orBlank(a.missing_name)}</figcaption></figure>\n` : '';
function signature(a: Answers, say: Say): string {
  return `<div class="sign"><p>${escapeHtml(say('Yours faithfully,'))}</p>
<p>${escapeHtml(say('Signature'))}: ${BLANK}${BLANK}</p>
<p>${orBlank(a.reporter_name)}<br/>${escapeHtml(say('Address'))}: ${orBlank(a.reporter_address)}<br/>${escapeHtml(say('Mobile'))}: ${orBlank(a.reporter_mobile)}</p></div>`;
}

/** Facts that make the search urgent, taken only from the answers. */
export function urgentLines(a: Answers, say: Say): string[] {
  return [
    isChild(a) && say('The missing person is a child under 18.'),
    hasChoice(a, 'health', 'Needs daily medicine') && say('The missing person needs medicine every day.'),
    a.self_harm === 'Yes' && say('I am worried that they may hurt themselves.'),
    a.threat === 'Yes' && say('I believe that someone may have taken or threatened them.'),
  ].filter(Boolean) as string[];
}

export function complaintHtml({ answers: a, lang, say, location, locationUrl, photos = [], now = new Date() }: LetterInput): string {
  const t = (line: string) => escapeHtml(say(line));
  const point = location ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}${location.accuracy ? ` (±${Math.round(location.accuracy)} m)` : ''}` : '';
  const rows = answerRows(a, say).map((r) => `<tr><th>${t(r.label)}</th><td>${lines(r.value)}</td></tr>`);
  if (point) rows.push(`<tr><th>${t('Map point of the place')}</th><td>${point}${locationUrl ? `<br/>${escapeHtml(locationUrl)}` : ''}</td></tr>`);
  const urgent = urgentLines(a, say);
  const attached = [photos.length ? `${say('Photographs')}: ${photos.length}` : '', ...papersList(a).map((p) => say(p))].filter(Boolean);
  const asks = [
    'Register an FIR at once and start the search. The Supreme Court has directed that an FIR must be registered immediately for every missing person, whatever their age (G. Ganesh v. State of Tamil Nadu, 2026).',
    'Give me a free copy of the FIR, as provided in Section 173(2) of the Bharatiya Nagarik Suraksha Sanhita, 2023.',
    'Share these details with other police stations.',
    'Keep me informed about the search on the mobile number below.',
  ];
  return page(lang, say, say('MISSING PERSON COMPLAINT'), `${facePhoto(a, photos)}<p>${t('Date')}: ${formatDate(now)}</p>
<p>${t('To,')}<br/>${t('The Station House Officer')}<br/>${orBlank(a.police_station)}</p>
<p><strong>${t('Subject: Missing person. Request to register an FIR')} – ${subjectOf(a, say)}</strong></p>
<p class="rest">${t('Sir / Madam,')}</p>
<p>${t('I am reporting that the person described below is missing.')}${urgent.length ? ` <strong>${escapeHtml(urgent.join(' '))}</strong>` : ''}</p>
<table>
${rows.join('\n')}
</table>
<p class="ask">${t('I request you to:')}</p>
<ol>${asks.map((x) => `<li>${t(x)}</li>`).join('')}</ol>
${attached.length ? `<p><strong>${t('Attached')}:</strong> ${escapeHtml(attached.join('; '))}</p>` : ''}
<p>${t('The information above is true to the best of my knowledge.')}</p>
${signature(a, say)}
${photos.length ? `<h2>${t('Photographs')}</h2>${photos.map((src, i) => `<figure><img src="${escapeHtml(src)}"/><figcaption>${t('Photo')} ${i + 1}</figcaption></figure>`).join('')}` : ''}`);
}

/** To the Superintendent of Police, when the station did not register the FIR. */
export function spLetterHtml({ answers: a, lang, say, photos = [], now = new Date() }: LetterInput): string {
  const t = (line: string) => escapeHtml(say(line));
  const rows: [string, string | undefined][] = [
    ['Police station I went to', a.police_station],
    ['Date I went there', a.refused_date],
    ['Officer I spoke to', a.refused_officer],
    ['What I was told', a.refused_reason],
    ['Name of the missing person', a.missing_name],
    ['Age', showAnswer(a.age, say)],
    ['Last seen: date and time', [a.last_seen_date, a.last_seen_time].filter(Boolean).join(', ')],
    ['Last seen: place', a.last_seen_place],
  ];
  const asks = [
    'Direct that an FIR is registered at once and the search is started. The Supreme Court has directed that an FIR must be registered immediately for every missing person, whatever their age (G. Ganesh v. State of Tamil Nadu, 2026).',
    'Give me a free copy of the FIR, as provided in Section 173(2) of the Bharatiya Nagarik Suraksha Sanhita, 2023.',
    'Keep me informed about the search on the mobile number below.',
  ];
  const urgent = urgentLines(a, say);
  return page(lang, say, say('REQUEST TO REGISTER AN FIR FOR A MISSING PERSON'), `${facePhoto(a, photos)}<p>${t('Date')}: ${formatDate(now)}</p>
<p>${t('To,')}<br/>${t('The Superintendent of Police / Commissioner of Police')}<br/>${orBlank(a.sp_district)}</p>
<p><strong>${t('Subject: FIR not registered for a missing person. Section 173(4), Bharatiya Nagarik Suraksha Sanhita, 2023')} – ${subjectOf(a, say)}</strong></p>
<p class="rest">${t('Sir / Madam,')}</p>
<p>${t('I went to the police station named below to report a missing person. The FIR was not registered. I am sending you this information in writing under Section 173(4) of the Bharatiya Nagarik Suraksha Sanhita, 2023.')}${urgent.length ? ` <strong>${escapeHtml(urgent.join(' '))}</strong>` : ''}</p>
<table>
${rows.filter(([, v]) => v?.trim()).map(([k, v]) => `<tr><th>${t(k)}</th><td>${lines(v!.trim())}</td></tr>`).join('\n')}
</table>
<p class="ask">${t('I request you to:')}</p>
<ol>${asks.map((x) => `<li>${t(x)}</li>`).join('')}</ol>
<p><strong>${t('Attached')}:</strong> ${t('Copy of my complaint to the police station')}</p>
<p>${t('The information above is true to the best of my knowledge.')}</p>
${signature(a, say)}`);
}

/** A file name the police can read; no app name in it. */
export function letterFileName(kind: 'Missing_person_complaint' | 'Letter_to_SP', name: string | undefined): string {
  const who = (name ?? '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 30);
  return `${[kind, who].filter(Boolean).join('_')}.pdf`;
}
