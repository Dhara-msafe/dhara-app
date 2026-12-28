/** Builds letter pages. Plain functions, no phone or browser code.
 *  Every letter the app makes uses LETTER_STYLE, so they all look the same.
 *  Nothing about the app or the company goes on the paper: these are the
 *  person's own letters. What the app has to say stays on the screen. */
export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const LETTER_STYLE = `
  @page { size: A4; margin: 20mm 25mm; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Tamil', Arial, sans-serif; font-size: 11.5pt; line-height: 1.4; color: #111; margin: 0; }
  p { margin: 0 0 9pt; overflow-wrap: anywhere; break-inside: avoid; }
  .date { text-align: right; }
  .heading { font-weight: bold; text-align: center; }
  .subject { font-weight: bold; }
  .closing { break-after: avoid; }
  .sign { padding-top: 22pt; }`;

export type LetterPart = { date: string; heading: string; paragraphs: string[] };

const isDate = (paragraph = '') => /^[^:\d\n]{2,30}:[^\n]*\d{4}[.।]?$/.test(paragraph);

/** A letter's text in the order it is printed, one part for each language:
 *  the date on the right, a heading if it needs one, then the letter. */
export function letterParts(text: string): LetterPart[] {
  return text.trim().split(/^-{3} *.+ TRANSLATION *-{3} *$/m).map((part) => {
    const paragraphs = part.split(/\n[ \t]*\n/).map((p) => p.replace(/^\s*---(\n|$)/, '').replace(/^\n+|\s+$/g, '')).filter(Boolean);
    const [first = ''] = paragraphs;
    const heading = paragraphs.length > 1 && /^[A-Z][^a-z\n:]+(\n|$)/.test(first) ? first : '';
    if (heading) paragraphs.shift();
    const at = [0, 1, 2].find((i) => isDate(paragraphs[i])) ?? -1;
    const [date = ''] = at >= 0 ? paragraphs.splice(at, 1) : [];
    // "COMPLAINT TO ..." only repeats the subject. A notice or an application is known by its heading.
    const keep = /NOTICE|APPLICATION/.test(heading) || !paragraphs.some(isSubject);
    return { date, heading: keep ? heading : '', paragraphs };
  }).filter((part) => part.paragraphs.length);
}

export const isSubject = (paragraph: string) => /^(Sub|Subject|विषय|பொருள்)\s*:/.test(paragraph);
const isSignature = (paragraph = '') => /^[^:\d\n]{2,20}: *_{6,} *(\n|$)/.test(paragraph);

const words = (p: string) => escapeHtml(p).replace(/^ +/gm, (gap) => '&nbsp;'.repeat(gap.length)).replace(/\n/g, '<br/>');
const line = (p: string, look: string) => `<p${look ? ` class="${look}"` : ''}>${words(p)}</p>`;

/** Any letter as a clean A4 page. A second language starts on its own sheet. */
export function letterHtml(title: string, text: string): string {
  const sections = letterParts(text).map(({ date, heading, paragraphs }) => `<section>${[
    date && line(date, 'date'),
    heading && line(heading, 'heading'),
    ...paragraphs.map((p, i) => line(p,
      isSubject(p) ? 'subject' : isSignature(p) ? 'sign' : isSignature(paragraphs[i + 1]) ? 'closing' : '')),
  ].filter(Boolean).join('\n')}</section>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>${LETTER_STYLE}
  section + section { break-before: page; }
</style></head><body>
${sections.join('\n')}
</body></html>`;
}

export const pdfFileName = (title: string) =>
  `${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50)}.pdf`;
