/** The poster as a real PDF file in a browser: drawn on a canvas, then put on
 *  one A4 page. The picture on the screen, the print and the PDF are the same. */
import { printHtml } from '../letterPdf';
import { letterFamily } from '../lang/letters';
import { shareWebFile } from '../outbound';
import type { Poster } from './poster';

export type PosterFile = { html: string; file?: File };
const W = 1240;
const H = 1754;
const EDGE = 60;
const RED = '#C2181D';
const PLAIN = "system-ui, 'Noto Sans', Arial, sans-serif";

/** The app's own letters for the language of this line, so every computer makes the same poster. */
const fontFor = (text: string, size: number, bold: boolean) => {
  const own = letterFamily(text);
  const inter = bold ? 'InterBold' : 'Inter';
  return own ? `${size}px ${own}${bold ? 'Bold' : ''}, ${inter}, ${PLAIN}` : `${size}px ${inter}, ${PLAIN}`;
};

function loadPicture(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The photos could not be loaded. Check your internet and try again, or make the letter without them.'));
    img.src = src;
  });
}

/** Draws from the top down; `k` makes everything smaller. Returns where it ended. */
function draw(g: CanvasRenderingContext2D, p: Poster, photo: HTMLImageElement | null, k: number): number {
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = p.rtl ? 'rtl' : 'ltr';
  const wide = W - EDGE * 2;
  const wrap = (text: string, room: number) => {
    const lines: string[] = [];
    let line = '';
    for (let word of text.split(/\s+/)) {
      if (g.measureText(line ? `${line} ${word}` : word).width <= room) { line = line ? `${line} ${word}` : word; continue; }
      if (line) lines.push(line);
      while (word.length > 1 && g.measureText(word).width > room) {
        let n = word.length - 1;
        while (n > 1 && g.measureText(word.slice(0, n)).width > room) n -= 1;
        lines.push(word.slice(0, n)); word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
    return lines;
  };
  let y = EDGE;
  const say = (text: string, size: number, bold: boolean, colour: string, room = wide) => {
    if (!text) return;
    g.font = fontFor(text, Math.round(size * k), bold); g.fillStyle = colour;
    const step = size * k * 1.36;
    for (const line of wrap(text, room)) { g.fillText(line, W / 2, y + step / 2); y += step; }
  };
  // The red band: one line, as large as fits. Measured, because vowel signs stand above and below the letters.
  const band = 220 * k;
  g.textBaseline = 'alphabetic';
  let big = 150;
  let m: TextMetrics;
  do {
    big -= 6; g.font = fontFor(p.head, big, true); m = g.measureText(p.head);
  } while (big > 48 && (m.width > wide - 60 || m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > band - 50));
  g.fillStyle = RED; g.fillRect(EDGE, y, wide, band);
  g.fillStyle = '#FFFFFF'; g.fillText(p.head, W / 2, y + (band + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  g.textBaseline = 'middle';
  y += band + 30 * k;
  if (photo) {
    const s = Math.min(wide / photo.width, (560 * k) / photo.height);
    g.drawImage(photo, (W - photo.width * s) / 2, y, photo.width * s, photo.height * s);
    y += photo.height * s + 20 * k;
  }
  say(p.name, 76, true, '#111111');
  say(p.sub, 46, false, '#111111');
  say(p.also, 38, false, '#111111');
  y += 14 * k;
  for (const r of p.rows) { say(`${r.label}: ${r.value}`, 36, false, '#111111'); y += 6 * k; }
  y += 24 * k;
  const top = y;
  y += 22 * k;
  say(p.call, 62, true, RED, wide - 60);
  if (p.phone) { say(p.who, 44, true, '#111111', wide - 60); say(p.phone, 86, true, '#111111', wide - 60); }
  y += 22 * k;
  g.strokeStyle = RED; g.lineWidth = 8; g.strokeRect(EDGE + 4, top, wide - 8, y - top);
  y += 20 * k;
  for (const f of p.foot) say(f, 34, false, '#111111');
  return y;
}

export async function makePosterFile(poster: Poster, fileName: string): Promise<PosterFile> {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d')!;
  const photo = poster.photo ? await loadPicture(poster.photo) : null;
  const all = [poster.head, poster.name, poster.sub, poster.also, poster.call, poster.who, ...poster.rows.map((r) => r.label + r.value), ...poster.foot].join(' ');
  await Promise.all([true, false].map((bold) => document.fonts?.load(fontFor(all, 40, bold), all)));
  for (let k = 1.08; k >= 0.5 && draw(g, poster, photo, k) > H - EDGE; k -= 0.04);
  const data = canvas.toDataURL('image/jpeg', 0.9);
  // The ready-built file, as in src/voter/fill.ts: the package's own entry does not load in the web app.
  const lib = await import('pdf-lib/dist/pdf-lib.min.js');
  const { PDFDocument } = lib.PDFDocument ? lib : lib.default!;
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]).drawImage(await pdf.embedJpg(data), { x: 0, y: 0, width: 595, height: 842 });
  const alt = poster.name.replace(/[&<>"]/g, ' ');
  return {
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${alt}</title><style>@page{size:A4;margin:0}html,body{margin:0;background:#fff}img{display:block;width:100%}@media print{img{width:210mm;height:296mm}}</style></head><body><img alt="${alt}" src="${data}"/></body></html>`,
    file: new File([await pdf.save() as BlobPart], fileName, { type: 'application/pdf' }),
  };
}
export const printPoster = (p: PosterFile) => printHtml(p.html);

/** The browser's share menu with the PDF in it. A computer without one saves the file. */
export async function sharePoster(p: PosterFile, fileName: string): Promise<'shared' | 'saved'> {
  if (!p.file) throw new Error('The letter could not be made. Please try again.');
  if (await shareWebFile(p.file)) return 'shared';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(p.file);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return 'saved';
}
