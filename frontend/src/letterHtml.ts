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

/** The police complaint, with each language starting on its own sheet. */
export function complaintPrintHtml(title: string, text: string): string {
  const parts = text.trim().split(/^-{3} *.+ TRANSLATION *-{3} *$/m).map((part) => part.trim()).filter(Boolean);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Tamil', Arial, sans-serif; font-size: 11pt; line-height: 1.4; color: #111; margin: 0; }
  h1 { font-size: 16pt; text-align: center; margin: 0 0 12pt; }
  p { margin: 0 0 8pt; overflow-wrap: anywhere; break-inside: avoid; }
  section + section { break-before: page; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
${parts.map((part) => `<section>${part.split(/\n{2,}/)
    .filter((p) => p.trim() !== '---')
    .map((p) => `<p>${escapeHtml(p.replace(/^---\n/, '')).replace(/\n/g, '<br/>')}</p>`).join('\n')}</section>`).join('\n')}
</body></html>`;
}

export const pdfFileName = (title: string) =>
  `${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50)}.pdf`;
