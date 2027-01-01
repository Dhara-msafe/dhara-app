/**
 * The missing person poster, one A4 page.
 *
 * Everything that helps a stranger know the person, and the number to call.
 * Never on it: the app's name, home address, school or work, illness, relatives,
 * friends, accounts, the person's own number, or what the family suspects. A phone makes the PDF
 * from `posterHtml`; the web draws the same page (posterFile.web.ts), because
 * a browser cannot turn a page into a PDF file by itself.
 */
import { escapeHtml } from '../letterHtml';
import { isRtlLanguage } from '../lang/rtl';
import { hasChoice, isChild, showAnswer, type Answers } from './model';
import { inOnePiece, labelled, type ShareDetails, type PosterFields } from './message';
import type { MissingFollowUp, MissingSupport } from './support';
import type { Say } from './words';

export type Poster = {
  lang: string; rtl: boolean;
  head: string; photo?: string; name: string; sub: string; also: string;
  rows: { label: string; value: string }[];
  call: string; who: string; phone: string; foot: string[];
};

/** Only after the police gave an FIR number, and only for an adult (JJ Act, section 74). */
export function posterState(a: Answers, followUp: MissingFollowUp | undefined): 'child' | 'no-fir' | 'ready' {
  if (isChild(a)) return 'child';
  return followUp?.firNumber?.trim() ? 'ready' : 'no-fir';
}

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trim()}…` : text);

export function posterFields(a: Answers, support: MissingSupport, say: Say, lang: string, showPhone: boolean): PosterFields {
  const row = (label: string, answer: string | undefined) => (answer?.trim() ? labelled(say(label), short(showAnswer(answer, say), 90)) : '');
  const plain = (answer: string | undefined) => short(showAnswer(answer, say), 90);
  const looks = [
    row('Height', a.height), row('Weight', a.weight), row('Build', a.build), row('Skin tone', a.skin_tone),
    row('Hair', a.hair), row('Hair length', a.hair_length), row('Face', a.face), row('Eyes', a.eyes),
    a.beard !== 'None' && row('Beard or moustache', a.beard), hasChoice(a, 'wears', 'Glasses') && say('Glasses'),
    row('Identifying marks', a.distinguishing_marks), row('Nose, ears or teeth', a.features),
    row('Way of speaking or walking', a.speech_walk),
  ].filter(Boolean).join(', ');
  return {
    fir_number: support.followUp?.firNumber?.trim() ?? '', looks, lang,
    station_name: (support.station?.name || a.police_station || '').trim(), station_phone: support.station?.phone?.trim() ?? '',
    contact_phone: showPhone ? (a.reporter_mobile ?? '').trim() : '', contact_name: showPhone ? short((a.reporter_name ?? '').trim(), 60) : '',
    gender: plain(a.gender), also_called: plain(a.also_called), travel: a.travel_mode === 'Not known' ? '' : plain(a.travel_mode),
    languages: plain(a.languages), vehicle: plain(a.vehicle),
  };
}

export function makePoster(d: ShareDetails, p: PosterFields, say: Say, photo?: string): Poster {
  const rows = [
    { label: say('Last seen'), value: short(d.last_seen, 160) },
    { label: say('Wearing'), value: short(d.wearing, 160) },
    { label: say('Looks'), value: short(p.looks, 600) },
    { label: say('Languages spoken'), value: p.languages },
    { label: say('Was travelling by'), value: p.travel },
    { label: say('Vehicle'), value: p.vehicle },
  ].filter((r) => r.value).map((r) => ({ ...r, value: r.label === say('Looks') ? r.value : inOnePiece(r.value, r.label) }));
  return {
    lang: p.lang, rtl: isRtlLanguage(p.lang), head: say('MISSING'), photo, name: short(d.name, 120),
    sub: [d.age && labelled(say('Age'), d.age), p.gender].filter(Boolean).join(' · '),
    also: p.also_called ? labelled(say('Also called'), p.also_called) : '', rows,
    call: say('Seen this person? Call 112'),
    who: p.contact_phone && p.contact_name ? say('Call {who}', { who: p.contact_name }) : '',
    phone: inOnePiece(p.contact_phone, say('Age')),
    foot: [
      [short(p.station_name, 90), p.station_phone].filter(Boolean).join(' · '),
      labelled(say('FIR number'), short(p.fir_number, 50)),
    ].filter(Boolean) as string[],
  };
}

/** Paper with a narrow edge: the red band should fill the page. */
export const POSTER_PAPER = { width: 595, height: 842, margins: { top: 28, bottom: 28, left: 28, right: 28 } };

export function posterHtml(p: Poster): string {
  const t = escapeHtml;
  // A lot of text: a smaller photo and letters, so it stays on one page.
  const full = [p.name, p.name, p.also, ...p.rows.map((r) => r.label + r.value), ...p.foot].join('').length > 420;
  return `<!DOCTYPE html>
<html lang="${t(p.lang)}"${p.rtl ? ' dir="rtl"' : ''}><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${t(p.name)}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; color: #111; background: #fff; text-align: center; overflow-wrap: anywhere;
    font-family: 'Noto Sans', 'Noto Sans Devanagari', Arial, sans-serif; }
  .head { background: #C2181D; color: #fff; font-weight: bold; font-size: 54pt; line-height: 1.25; padding: 4pt 8pt; }
  img { display: block; margin: 12pt auto 8pt; max-width: 100%; height: 250pt; object-fit: contain; }
  .name { font-weight: bold; font-size: 32pt; line-height: 1.2; margin: 8pt 0 0; }
  .sub { font-size: 20pt; margin: 2pt 0 8pt; }
  .row { font-size: 15pt; line-height: 1.35; margin: 0 0 5pt; }
  .call { border: 4pt solid #C2181D; color: #C2181D; font-weight: bold; font-size: 27pt; line-height: 1.25; padding: 8pt; margin: 12pt 0 8pt; }
  .who { color: #111; font-size: 18pt; } .phone { color: #111; font-size: 34pt; line-height: 1.15; }
  .foot { font-size: 14pt; line-height: 1.4; margin: 0; }
  .full img { height: 180pt; margin: 8pt auto 4pt; } .full .name { font-size: 24pt; } .full .sub { font-size: 16pt; margin: 0 0 4pt; }
  .full .row, .full .foot { font-size: 11.5pt; margin: 0 0 3pt; } .full .call { font-size: 22pt; margin: 8pt 0 6pt; padding: 5pt; } .full .phone { font-size: 29pt; } .full .head { font-size: 44pt; }
  @media screen { body { padding: 12px; max-width: 760px; margin: 0 auto; } .head { font-size: 40px; } img { height: 260px; } .name { font-size: 28px; } .sub { font-size: 19px; } .row, .foot { font-size: 15px; } .call { font-size: 22px; } .who { font-size: 17px; } .phone { font-size: 30px; } }
</style></head><body${full ? ' class="full"' : ''}>
<div class="head">${t(p.head)}</div>
${p.photo ? `<img src="${t(p.photo)}"/>` : ''}
<p class="name">${t(p.name)}</p>
<p class="sub">${t(p.sub)}</p>
${p.also ? `<p class="row">${t(p.also)}</p>` : ''}
${p.rows.map((r) => `<p class="row"><strong>${t(r.label)}:</strong> ${t(r.value)}</p>`).join('\n')}
<div class="call">${t(p.call)}${p.phone ? `<div class="who">${t(p.who)}</div><div class="phone">${t(p.phone)}</div>` : ''}</div>
${p.foot.map((f) => `<p class="foot">${t(f)}</p>`).join('\n')}
</body></html>`;
}
