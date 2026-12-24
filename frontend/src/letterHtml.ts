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

export const pdfFileName = (title: string) =>
  `DHARA_${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50)}.pdf`;
