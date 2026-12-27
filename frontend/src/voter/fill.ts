/**
 * Writes the answers into the blank official Form 6 or Form 8 (assets/forms,
 * the Election Commission's own files, unchanged). Runs on the device: the
 * answers are not sent anywhere. Nothing is added to the form except the
 * answers, the ticks, and lines through the parts that do not apply, which the
 * official guidelines ask for.
 *
 * Positions are points from the top left of the page, measured on the edition
 * of 28 October 2025. A new edition needs new positions: voter_help.test.ts
 * checks that the files are still the same ones.
 */
import type { PDFFont, PDFPage } from 'pdf-lib';
import { type Answers, correctText, listOf, NO_ASSEMBLY, parseDate, type FormKind } from './questions';

const H = 841.68;
const A4 = { width: 595.28, height: 841.89 };
type Box = [left: number, right: number, top: number, bottom: number];

const NAME_1 = [243, 260.5, 278, 295.6, 313.1, 330.6, 348.1, 365.7, 383.4, 400.9, 418.5, 436, 453.5, 472.2];
const NAME_2 = [30, 49, 67.5, 85, 102.5, 120, 137.6, 155.1, 172.6, 190.2, 207.7, 225.5, ...NAME_1];
const SURNAME = [115, 133.7, 152.4, 171.2, 189.9, 208.6, 227.4, 246.1, 264.8, 283.8, 302.3, 321.2, 339.7, 358.7, 377.4, 396.1, 414.9, 433.6, 452.3, 472.2];
const RELATIVE = [31.2, 50.7, 70.6, 89.8, 109, 128.9, 147.9, 167.1, 186.3, 205.5, 224.7, 243.9, 263.1, 282.3, 301.6, 320.8, 340.2, 359.7, 378.9, 398.3, 417.7, 437, 456.6, 475.9, 495.3, 514.5, 534, 553.4, 580.3];
const MOBILE_6 = [301.6, 320.8, 340.2, 359.7, 378.9, 398.3, 417.7, 437, 456.6, 475.9, 495.3];
const DOB = [167.1, 186.3, 205.5, 224.7, 243.9, 263.1, 282.3, 301.6, 320.8, 340.2, 359.7];
const APPLICANT_8 = [146, 165.2, 184.2, 203.6, 215.3, 242, 261, 280.2, 299.4, 318.6, 338, 357.3, 376.7, 396.1, 415.3, 434.8, 454.2, 473.7, 493.6, 513.1, 532.5, 552, 572.1];
const MOBILE_8 = [337.1, 355.6, 374.3, 392.8, 411.3, 429.8, 448.5, 467, 485.5, 503.9, 522.7];
const PIN_8 = [182.5, 201.2, 219.9, 238.9, 257.6, 276.3, 295.3];
const FIX_ROW = [29, 43.5, 57.9, 72.3, 86.7, 101.3, 115.7, 130.1, 144.5, 158.9, 173.6, 188, 202.4, 216.8, 231.2, 245.6, 259.8, 273.7, 287.9, 301.8, 315.7, 329.9, 343.8, 358, 371.9, 386.1, 400, 414.1, 428.1, 442, 456.2];

const RELATION_6: Record<string, Box> = {
  father: [32.2, 53.1, 387, 400], mother: [129.9, 149.1, 387, 400], husband: [245.1, 264.6, 387, 400],
  wife: [360.6, 379.8, 387, 400], guardian: [32.2, 53.1, 409, 423],
};
const GENDER_6: Record<string, Box> = { male: [128.9, 147.9, 605, 618], female: [224.7, 243.9, 605, 618], third: [320.8, 340.2, 605, 618] };
const AGE_6: Record<string, Box> = {
  birth: [50.7, 70.6, 666, 679], aadhaar: [50.7, 70.6, 680, 694], school: [50.7, 70.6, 694, 708],
  pan: [224.7, 243.9, 680, 694], licence: [378.9, 398.3, 680, 694], passport: [378.9, 398.3, 694, 708],
};
const HOME_6: Record<string, Box> = {
  bill: [49.9, 69.4, 94, 110], passbook: [49.9, 69.4, 111, 126], land: [49.9, 69.4, 127, 143], rent: [49.9, 69.4, 144, 159],
  aadhaar: [456.9, 476.1, 94, 110], passport: [456.9, 476.1, 111, 126], sale: [390.9, 408.9, 144, 159],
};
const REQUEST_8: Record<Exclude<FormKind, 'new'>, Box> = { move: [41.3, 59.5, 414, 428], fix: [41.3, 59.5, 434, 447], card: [41.3, 59.5, 453, 466] };
const HOME_8: Record<string, Box> = {
  bill: [41.3, 59.5, 662, 676], passbook: [41.3, 59.5, 684, 698], land: [41.3, 59.5, 706, 719], rent: [41.3, 59.5, 728, 741],
  aadhaar: [463.1, 482.6, 662, 676], passport: [463.1, 482.6, 684, 698], sale: [347.4, 366.6, 728, 741],
};
const CHANGE_8: Record<string, Box> = {
  name: [41.8, 60.5, 123, 136], gender: [190.2, 208.6, 123, 136], dob: [338.5, 357, 123, 136],
  relation: [41.8, 60.5, 151, 164], relname: [190.2, 208.6, 151, 164], address: [338.5, 357, 151, 164],
  mobile: [41.8, 60.5, 179, 192], photo: [190.2, 208.6, 179, 192],
};
const CARD_8: Record<string, Box> = { lost: [23.5, 41.8, 402, 415], destroyed: [152.9, 171.4, 402, 415], damaged: [23.5, 41.8, 430, 443] };

function pen(page: PDFPage, font: PDFFont) {
  const text = (value: string | undefined, left: number, right: number, baseline: number, keepCase = false) => {
    if (!value) return;
    const v = keepCase ? value : value.toUpperCase();
    const size = Math.min(10, (10 * (right - left)) / font.widthOfTextAtSize(v, 10));
    page.drawText(v, { x: left, y: H - baseline, size, font });
  };
  /** For a narrow box: two small lines when one line would be too small to read. */
  const small = (value: string | undefined, left: number, right: number, top: number, bottom: number) => {
    const v = (value || '').toUpperCase();
    const width = right - left;
    if ((10 * width) / font.widthOfTextAtSize(v || ' ', 10) >= 7) { text(v, left, right, bottom - 3.3); return; }
    const spaces = [...v].map((ch, i) => (ch === ' ' ? i : -1)).filter((i) => i > 0);
    const half = v.length / 2;
    const cut = spaces.sort((x, y) => Math.abs(x - half) - Math.abs(y - half))[0] ?? Math.ceil(half);
    const lines = [v.slice(0, cut).trim(), v.slice(cut).trim()];
    const size = Math.min(6, ...lines.map((l) => (10 * width) / font.widthOfTextAtSize(l, 10)));
    lines.forEach((l, i) => page.drawText(l, { x: left, y: H - (top + 5.7 + i * 6), size, font }));
  };
  /** One letter in each box. Returns what did not fit. */
  const boxes = (value: string | undefined, edges: number[], top: number, bottom: number) => {
    const v = (value || '').toUpperCase();
    for (let i = 0; i < Math.min(v.length, edges.length - 1); i++) {
      const size = 10;
      const middle = (edges[i] + edges[i + 1]) / 2;
      page.drawText(v[i], { x: middle - font.widthOfTextAtSize(v[i], size) / 2, y: H - (top + bottom) / 2 - 3.6, size, font });
    }
    return v.slice(edges.length - 1);
  };
  const line = (x1: number, y1: number, x2: number, y2: number, thickness = 1) =>
    page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness });
  const tick = (box: Box | undefined) => {
    if (!box) return;
    const [l, r, t, b] = box;
    const m = (l + r) / 2;
    line(m - 5, (t + b) / 2, m - 1.5, b - 2.5, 1.6);
    line(m - 1.5, b - 2.5, m + 6, t + 2.5, 1.6);
  };
  return { text, small, boxes, line, tick };
}

/** The first row of the name has fewer boxes: break at a space when it helps. */
export function nameRows(name: string): [string, string] {
  const first = NAME_1.length - 1;
  if (name.length <= first) return [name, ''];
  const space = name.lastIndexOf(' ', first);
  if (space > 0 && name.length - space - 1 <= NAME_2.length - 1) return [name.slice(0, space), name.slice(space + 1)];
  return [name.slice(0, first), name.slice(first)];
}

function form6(pages: PDFPage[], font: PDFFont, a: Answers) {
  const p1 = pen(pages[0], font);
  const p2 = pen(pages[1], font);
  const row = NO_ASSEMBLY.includes(a.state) ? 14 : 0;
  p1.text(a.seat_no, 311, 328, 139.5 + row);
  p1.text(a.seat_name, 392, 588, 139.5 + row);

  const [name1, name2] = nameRows(a.first || '');
  p1.boxes(name1, NAME_1, 307, 321);
  p1.boxes(name2, NAME_2, 321, 335);
  p1.boxes(a.surname, SURNAME, 340, 354);
  p1.tick(RELATION_6[a.relation]);
  p1.boxes(a.relname, RELATIVE, 461, 475);
  p1.boxes(a.mobile, MOBILE_6, 489, 503);
  p1.text(a.email, 251, 494, 528.5, true);
  p1.tick(GENDER_6[a.gender]);

  const b = parseDate(a.dob || '');
  if (b) {
    const digits = `${String(b.d).padStart(2, '0')}/${String(b.m).padStart(2, '0')}/${b.y}`;
    // The boxes have a light "dd/mm/yyyy" printed in them: cover it, keep the slashes.
    [...digits].forEach((ch, i) => {
      if (ch === '/') return;
      pages[0].drawRectangle({ x: DOB[i] + 1.2, y: H - 636.8, width: DOB[i + 1] - DOB[i] - 2, height: 11.4, color: { type: 'Grayscale', gray: 1 } as never });
      p1.boxes(ch, [DOB[i], DOB[i + 1]], 624, 638);
    });
  }
  p1.tick(AGE_6[a.age_proof]);
  p1.text(a.age_other, 502, 582, 732.5);

  p1.text(a.house, 94, 317, 760);
  p1.text(a.street, 326.5, 577, 760);
  p1.text(a.town, 157, 317, 773.5);
  p1.text(a.post, 379, 577, 773.5);
  p1.text(a.pin, 140, 317, 789.5);
  p1.text(a.tehsil, 429, 577, 789.5);
  p1.text(a.district, 130, 317, 805.5);
  p1.text(a.state, 371, 577, 805.5);

  p2.tick(HOME_6[a.home_proof]);
  p2.text(a.home_other, 281, 572, 199);
  p2.text(a.fam_name, 137, 319, 307.5);
  p2.text(a.fam_relation, 457, 588, 307.5);
  p2.text(a.fam_epic, 137, 319, 328.5);
  p2.text(a.birth_town, 311, 468, 386.5);
  p2.text(a.birth_district, 55, 259, 402.8);
  p2.text(a.birth_state, 350, 483, 402.8);
  p2.text(a.since, 410, 489, 419.4);
  if (a.age_proof === 'other') p2.text(a.age_other, 19, 160, 492.5);
  else if (a.age_proof && a.age_proof !== 'none') {
    // "Strike off, if not applicable": one of the listed papers is attached.
    p2.line(17, 478.5, 516, 478.5, 0.9);
    p2.line(17, 492, 527, 492, 0.9);
  }
}

function form8(pages: PDFPage[], font: PDFFont, a: Answers, kind: Exclude<FormKind, 'new'>) {
  const p1 = pen(pages[0], font);
  const p2 = pen(pages[1], font);
  const row = NO_ASSEMBLY.includes(a.state) ? 14 : 0;
  p1.text(a.seat_no, 306, 323, 180.5 + row);
  p1.text(a.seat_name, 388, 588, 180.5 + row);
  p1.boxes(a.name, APPLICANT_8, 219, 233);
  p1.text(a.epic, 103, 259, 249.5);
  p1.boxes(a.mobile, MOBILE_8, 318, 332);
  p1.text(a.email, 136, 520, 367.5, true);
  p1.tick(REQUEST_8[kind]);

  if (kind === 'move') {
    p1.small(a.house, 239, 293.5, 549, 562);
    p1.text(a.town, 165, 293.5, 573);
    p1.boxes(a.pin, PIN_8, 577, 590);
    p1.text(a.district, 146, 293.5, 601);
    p1.small(a.street, 487, 589, 549, 562);
    p1.text(a.post, 392, 589, 573);
    p1.text(a.tehsil, 428, 589, 587);
    p1.text(a.state, 392, 589, 601);
    p1.tick(HOME_8[a.home_proof]);
    p1.text(a.home_other, 136, 577, 760);
  } else {
    p1.line(20, 768, 586, 500);
  }
  if (kind === 'fix') {
    for (const what of listOf(a.fix_what)) p2.tick(CHANGE_8[what]);
    const rest = p2.boxes(correctText(a), FIX_ROW, 214, 233);
    p2.boxes(rest, FIX_ROW, 233, 255);
    p2.text(a.fix_paper1, 34, 450, 295.5);
    p2.text(a.fix_paper2, 34, 450, 313.5);
  } else {
    p2.line(20, 349, 586, 42);
  }
  if (kind === 'card') p2.tick(CARD_8[a.card_why]);
  else p2.line(20, 474, 586, 360);
  p2.line(20, 556, 586, 488);
}

/** The filled form, as a PDF. `blank` is the official file. */
export async function fillForm(kind: FormKind, blank: Uint8Array | ArrayBuffer, answers: Answers): Promise<Uint8Array> {
  // The single-file build: Metro cannot load the package's own tslib import.
  const lib = await import('pdf-lib/dist/pdf-lib.min.js');
  const { PDFDocument, StandardFonts } = lib.default ?? lib;
  const doc = await PDFDocument.load(blank);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  if (kind === 'new') form6(pages, font, answers);
  else form8(pages, font, answers, kind);
  // The official file is a little wider than A4, all of it empty margin: trim to A4.
  for (const page of pages) {
    const x = (page.getWidth() - A4.width) / 2;
    page.setMediaBox(x, 0, A4.width, A4.height);
    page.setCropBox(x, 0, A4.width, A4.height);
  }
  return doc.save();
}
