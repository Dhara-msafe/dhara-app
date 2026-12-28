/** Builds letter pages. Plain functions, no phone or browser code. */
export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A plain-text letter as a clean A4 page. */
export function letterHtml(title: string, text: string): string {
  const paragraphs = text.trim().split(/\n{2,}/)
    .map((p, i) => `<p${i === 0 ? ' class="title"' : ''}>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: Georgia, 'Times New Roman', serif; font-size: 12pt; line-height: 1.5; color: #111; margin: 0; }
  p { margin: 0 0 12pt; overflow-wrap: anywhere; }
  .title { font-weight: bold; text-align: center; }
</style></head><body>
${paragraphs}
</body></html>`;
}

export type LetterPart = { date: string; paragraphs: string[] };

/** The police complaint, one part for each language. The server puts the date
 *  the letter was written on its first line. */
export function complaintParts(text: string): LetterPart[] {
  return text.trim().split(/^-{3} *.+ TRANSLATION *-{3} *$/m).map((part) => {
    const paragraphs = part.trim().split(/\n{2,}/).map((p) => p.replace(/^---(\n|$)/, '').trim()).filter(Boolean);
    const dated = /^[^:\d\n]{2,30}:[^\n]*\d{4}[.।]?$/.test(paragraphs[0] || '');
    return { date: dated ? paragraphs[0] : '', paragraphs: dated ? paragraphs.slice(1) : paragraphs };
  }).filter((part) => part.paragraphs.length);
}

export const isSubject = (paragraph: string) => /^(Subject|विषय|பொருள்)\s*:/.test(paragraph);

/** The police complaint, with each language starting on its own sheet. */
export function complaintPrintHtml(title: string, text: string): string {
  const lines = (p: string) => escapeHtml(p).replace(/\n/g, '<br/>');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 22mm 25mm; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Tamil', Arial, sans-serif; font-size: 11.5pt; line-height: 1.5; color: #111; margin: 0; }
  p { margin: 0 0 11pt; overflow-wrap: anywhere; break-inside: avoid; }
  .date { text-align: right; }
  .subject { font-weight: bold; }
  .sign { padding-top: 26pt; }
  section + section { break-before: page; }
</style></head><body>
${complaintParts(text).map(({ date, paragraphs }) => `<section>${date ? `<p class="date">${escapeHtml(date)}</p>\n` : ''}${paragraphs
    .map((p) => `<p${isSubject(p) ? ' class="subject"' : /_{6,}/.test(p.split('\n')[0]) ? ' class="sign"' : ''}>${lines(p)}</p>`).join('\n')}</section>`).join('\n')}
</body></html>`;
}

export const pdfFileName = (title: string) =>
  `${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50)}.pdf`;
