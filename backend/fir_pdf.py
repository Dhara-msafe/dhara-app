"""
The police complaint letter as a PDF.

ReportLab's built-in fonts have no Hindi, Marathi or Tamil letters, so those
letters used to print as empty boxes. Hind (Devanagari) and Hind Madurai
(Tamil) are bundled in assets/fonts, and uharfbuzz joins the letters the way
these scripts need.
"""
from __future__ import annotations

import io
import logging
import re
from html import escape
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image as PdfImage
from reportlab.platypus import CondPageBreak, PageBreak, Paragraph, SimpleDocTemplate, Spacer

from fir_texts import FALLBACK_LETTER

logger = logging.getLogger(__name__)

try:
    import uharfbuzz  # noqa: F401
    _SHAPING = 1
except ImportError:  # the letter still prints, but some letters won't join
    logger.warning("[fir_pdf] uharfbuzz is missing; Hindi and Tamil letters may not join correctly")
    _SHAPING = 0

_FONT_DIR = Path(__file__).parent / "assets" / "fonts"
_TAMIL = re.compile(r"[\u0b80-\u0bff]")
_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0e\ufe0f\u200d]+ ?")
_TRANSLATION = re.compile(r"^-{3}\s*.+ TRANSLATION\s*-{3}$")
_ready = False


def _register_fonts() -> None:
    global _ready
    if _ready:
        return
    for family in ("Hind", "HindMadurai"):
        for face in ("Regular", "Bold"):
            name = f"{family}-{face}"
            kwargs = {"shapable": True} if _SHAPING else {}
            pdfmetrics.registerFont(TTFont(name, str(_FONT_DIR / f"{name}.ttf"), **kwargs))
    _ready = True


def _paragraph(text: str, bold: bool = False, **style) -> Paragraph:
    text = text.replace("\u2194", "/").replace("\u2192", "to")  # arrows the fonts lack
    family = "HindMadurai" if _TAMIL.search(text) else "Hind"
    look = {"fontSize": 10, "leading": 13.5, "spaceAfter": 1.5,
            # English needs no joining, and joined "ffi" copies out of the PDF as "o cer".
            "shaping": 0 if text.isascii() else _SHAPING, **style}
    return Paragraph(
        escape(_EMOJI.sub("", text), quote=False),
        ParagraphStyle(
            "fir", fontName=f"{family}-{'Bold' if bold else 'Regular'}", **look),
    )


_PHOTO_SIDE = 1500  # px: sharp when printed on A4, about 200 KB a photo


def _photo(data: bytes) -> PdfImage | None:
    """A photo or screenshot, turned upright and shrunk, sized to fit one page."""
    try:
        from PIL import Image, ImageOps

        im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
        if im.mode in ("RGBA", "LA", "P"):  # transparent areas print white, not black
            im = im.convert("RGBA")
            white = Image.new("RGB", im.size, "white")
            white.paste(im, mask=im.split()[-1])
            im = white
        im = im.convert("RGB")
        im.thumbnail((_PHOTO_SIDE, _PHOTO_SIDE))
        out = io.BytesIO()
        im.save(out, "JPEG", quality=72)
        out.seek(0)
        scale = min(16 * cm / im.width, 21.5 * cm / im.height)
        return PdfImage(out, width=im.width * scale, height=im.height * scale)
    except Exception as exc:
        logger.warning(f"[fir_pdf] a photo could not be added: {exc}")
        return None


def _with_pdf_pages(letter: bytes, attached: list[tuple[str, bytes]]) -> bytes:
    """The letter, then the pages of each bill or statement that was a PDF."""
    from pypdf import PdfReader, PdfWriter

    out = PdfWriter()
    out.append(PdfReader(io.BytesIO(letter)))
    for _name, data in attached:
        reader = PdfReader(io.BytesIO(data))
        try:
            sheets = [_on_a4(page) for page in reader.pages]
        except Exception as exc:  # an odd file is better at its own size than missing
            logger.warning(f"[fir_pdf] a PDF kept its own page size: {exc}")
            sheets = list(PdfReader(io.BytesIO(data)).pages)
        for sheet in sheets:
            out.add_page(sheet)
    buf = io.BytesIO()
    out.write(buf)
    return buf.getvalue()


def _on_a4(page):
    """A page of any size, upright and centred on an A4 sheet. Wide pages get a
    sideways A4. Big pages are shrunk; small ones (a shop receipt) are not blown up."""
    from pypdf import PageObject, Transformation

    page.transfer_rotation_to_content()
    box = page.cropbox
    width, height = float(box.width), float(box.height)
    a4_w, a4_h = A4 if height >= width else A4[::-1]
    if abs(width - a4_w) < 2 and abs(height - a4_h) < 2:
        return page
    scale = min(1, a4_w / width, a4_h / height)
    sheet = PageObject.create_blank_page(width=a4_w, height=a4_h)
    sheet.merge_transformed_page(page, Transformation().translate(-float(box.left), -float(box.bottom)).scale(scale)
                                 .translate((a4_w - width * scale) / 2, (a4_h - height * scale) / 2))
    return sheet


def _pdf_opens(data: bytes) -> bool:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        return not reader.is_encrypted and len(reader.pages) > 0
    except Exception as exc:
        logger.warning(f"[fir_pdf] a PDF could not be added: {exc}")
        return False


_DRAFT_LINES = {t["draft_note"].strip() for t in FALLBACK_LETTER.values()}


# App notes for the person, not part of a letter to the police. The screen shows them.
_APP_NOTE = re.compile(
    r"Present (this document )?at the (nearest )?police station|The BNS sections named above are|FREE LEGAL AID\b|-{3,}$")


def letter_for_paper(draft: str) -> str:
    """The letter as it is handed in: without the app's notes, and with its
    date at the top. The app says it is a draft on the screen."""
    def is_note(line: str) -> bool:
        line = line.strip()
        return "CITIZEN DRAFT" in line or line in _DRAFT_LINES or bool(_APP_NOTE.match(line))

    parts: list[list[str]] = [[]]
    for line in draft.split("\n"):
        if _TRANSLATION.match(line.strip()):
            parts.append([line.strip(), ""])
        if not (is_note(line) or _TRANSLATION.match(line.strip())):
            parts[-1].append(line)
    letter = "\n\n".join(_date_first(part) for part in parts).strip()
    # The subject stands on its own, also when the AI wrote no empty line around it.
    return re.sub(r"\n{2,}", "\n\n", "\n".join(
        f"\n{line}\n" if _SUBJECT.match(line) else line for line in letter.split("\n"))).strip()


_SIGNATURE = re.compile(
    "^(?:" + "|".join(["Signature", *(re.escape(t["signature"]) for t in FALLBACK_LETTER.values())]) + r")\s*:")
_SUBJECT = re.compile(
    "^(?:" + "|".join(["Subject", *(re.escape(t["subject"].split(":")[0]) for t in FALLBACK_LETTER.values())]) + r")\s*:")
# The date the letter was written: "Date of report: 28 December 2026", "Date: 28/12/2026".
_DAY = r"\s*:\s*\d{1,2}(?:\s*[/.-]\s*\d{1,2}\s*[/.-]\s*|\s+[^\W\d]\S*,?\s+)\d{4}\s*[.।]?$"
_REPORT_DATE = re.compile(
    r"^(?:Date of (?:the )?(?:report|complaint)|Report date|(?:रिपोर्ट|शिकायत) की (?:तिथि|तारीख|दिनांक)|"
    r"(?:अहवालाची|तक्रारीची) (?:तारीख|दिनांक)|(?:अहवाल|तक्रार) (?:तारीख|दिनांक)|"
    r"(?:அறிக்கை|அறிக்கையின்|புகார்|புகாரின்) (?:தேதி|நாள்))" + _DAY, re.I)
_PLAIN_DATE = re.compile(r"^(?:Date|दिनांक|तारीख|तिथि|தேதி|நாள்)" + _DAY, re.I)


def _date_first(lines: list[str]) -> str:
    """Moves the date the letter was written to its first line. A plain "Date:"
    counts only after the signature: anywhere else it may be the incident's."""
    lines = [line.strip() for line in lines]
    signature = next((i for i, line in enumerate(lines) if _SIGNATURE.match(line)), len(lines))
    at = next((i for i, line in enumerate(lines)
               if _REPORT_DATE.match(line) or (i > signature and _PLAIN_DATE.match(line))), None)
    if at is not None:
        date = re.sub(r"^(Date of (the )?(report|complaint)|Report date)", "Date", lines.pop(at), flags=re.I)
        if at < len(lines) and at and not lines[at] and not lines[at - 1]:
            lines.pop(at)
        top = 2 if lines and _TRANSLATION.match(lines[0]) else 0
        lines = [*lines[:top], date, "", *lines[top:]]
    text = "\n".join(lines).strip()
    return re.sub(r"\n{3,}", "\n\n", text)


# The letter is printed as large as it can be with each language on one sheet.
_SIZES = (12, 11.5, 11, 10.5, 10)
_LONG_LETTER_SIZE = 11  # it needs a second sheet anyway, so it stays easy to read


def _letter_parts(draft: str) -> list[list[str]]:
    """The lines of the letter, one list for each language."""
    parts: list[list[str]] = [[]]
    for line in letter_for_paper(draft).split("\n"):
        if _TRANSLATION.match(line.strip()):
            parts.append([])
        else:
            parts[-1].append(line.strip())
    return [part for part in parts if any(part)]


def _letter_story(parts: list[list[str]], size: float) -> list:
    look = {"fontSize": size, "leading": size * 1.45, "spaceAfter": 0}
    story: list = []
    for n, part in enumerate(parts):
        if n:
            story.append(PageBreak())
        while part and not part[0]:
            part = part[1:]
        signature = next((i for i, line in enumerate(part) if _SIGNATURE.match(line)), None)
        # "Yours faithfully" and the signature are never split over two sheets.
        closing = max((i for i in range(signature) if part[i]), default=None) if signature else None
        for i, line in enumerate(part):
            if i == closing:
                story.append(CondPageBreak(size * 12))
                story.append(Spacer(1, size * 0.6))
            if i == signature:
                story.append(Spacer(1, size * 2.2))  # room to sign
            if not line:
                story.append(Spacer(1, size * 0.9))
            elif i == 0 and (_REPORT_DATE.match(line) or _PLAIN_DATE.match(line)):
                story.append(_paragraph(line, **look, alignment=2))
            else:
                story.append(_paragraph(line, bold=bool(_SUBJECT.match(line)), **look))
    return story


def _print(story: list, total: int = 0) -> tuple[bytes, int]:
    """The A4 sheets and how many there are. With `total`, each one is numbered."""
    def number(canvas, doc):
        if total > 1:
            canvas.setFont("Hind-Regular", 9)
            canvas.drawCentredString(A4[0] / 2, 1.1 * cm, f"Page {doc.page} of {total}")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, title="Police Complaint",
        rightMargin=2.5 * cm, leftMargin=2.5 * cm, topMargin=2.2 * cm, bottomMargin=2 * cm,
    )
    doc.build(story, onFirstPage=number, onLaterPages=number)
    return buf.getvalue(), doc.page


def _best_size(parts: list[list[str]]) -> float:
    for size in _SIZES:
        if _print(_letter_story(parts, size))[1] <= len(parts):
            return size
    return _LONG_LETTER_SIZE


def build_fir_pdf(draft: str, evidence_files: list[dict], contents: dict[str, bytes] | None = None) -> bytes:
    """`contents` maps file_id to the file itself. Photos and PDFs found there
    are printed after the letter; anything else stays a line in the list."""
    contents = contents or {}
    _register_fonts()
    parts = _letter_parts(draft)
    size = _best_size(parts)
    annex: list[str] = []
    photos: list[tuple[str, PdfImage]] = []
    pdfs: list[tuple[str, bytes]] = []
    for i, ev in enumerate(evidence_files or [], 1):
        caption = (ev.get("caption") or "").strip()
        note = f" — {caption}" if caption else f" ({ev.get('file_type', 'document')})"
        title = f"Exhibit {i}: {ev.get('filename') or 'File'}{note}"
        data = contents.get(ev.get("file_id") or "")
        kind = (ev.get("content_type") or "").lower()
        where = "Not printed here."
        if data and kind.startswith("image/") and (photo := _photo(data)):
            photos.append((title, photo))
            where = "Printed after this letter."
        elif data and (kind == "application/pdf" or data[:5] == b"%PDF-") and _pdf_opens(data):
            pdfs.append((title, data))
            where = "Printed after this letter."
        annex.append(f"{title}. {where}")

    def story() -> list:  # ReportLab uses a story up, so each print needs a new one
        out = _letter_story(parts, size)
        if annex:
            out += [Spacer(1, 0.3 * cm), CondPageBreak(2.5 * cm),
                    _paragraph("Enclosures", bold=True, fontSize=11, spaceBefore=12)]
            out += [_paragraph(line) for line in annex]
        for title, photo in photos:
            out += [PageBreak(), _paragraph(title, bold=True, spaceAfter=8), photo]
        return out

    letter, sheets = _print(story())
    if sheets > 1:
        letter, _ = _print(story(), sheets)
    return _with_pdf_pages(letter, pdfs) if pdfs else letter
