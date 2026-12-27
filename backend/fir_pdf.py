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
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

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
    look = {"fontSize": 10, "leading": 13.5, "spaceAfter": 1.5, **style}
    return Paragraph(
        escape(_EMOJI.sub("", text), quote=False),
        ParagraphStyle(
            "fir", fontName=f"{family}-{'Bold' if bold else 'Regular'}", shaping=_SHAPING, **look),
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
        scale = min(17 * cm / im.width, 21.5 * cm / im.height)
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
        out.append(PdfReader(io.BytesIO(data)))
    buf = io.BytesIO()
    out.write(buf)
    return buf.getvalue()


def _pdf_opens(data: bytes) -> bool:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        return not reader.is_encrypted and len(reader.pages) > 0
    except Exception as exc:
        logger.warning(f"[fir_pdf] a PDF could not be added: {exc}")
        return False


_DRAFT_LINES = {t["draft_note"].strip() for t in FALLBACK_LETTER.values()}


def letter_for_paper(draft: str) -> str:
    """The letter without its draft note. The app says it is a draft on the
    screen; the page the person signs and hands in does not."""
    def is_note(line: str) -> bool:
        line = line.strip()
        return ("CITIZEN DRAFT" in line or line in _DRAFT_LINES
                or bool(re.match(r"Present (this document )?at the (nearest )?police station", line)))

    return "\n".join(line for line in draft.split("\n") if not is_note(line)).strip()


def build_fir_pdf(draft: str, evidence_files: list[dict], contents: dict[str, bytes] | None = None) -> bytes:
    """`contents` maps file_id to the file itself. Photos and PDFs found there
    are printed after the letter; anything else stays a line in the list."""
    contents = contents or {}
    _register_fonts()
    story = [
        _paragraph("Police Complaint", bold=True, fontSize=15, leading=21, spaceAfter=8),
        Spacer(1, 0.4 * cm),
    ]
    for line in letter_for_paper(draft).split("\n"):
        if _TRANSLATION.match(line.strip()):  # the second language gets its own page
            story.append(PageBreak())
        elif line.strip() == "---":
            story.append(Spacer(1, 0.3 * cm))
        else:
            story.append(_paragraph(line) if line.strip() else Spacer(1, 0.16 * cm))
    pages: list = []
    pdfs: list[tuple[str, bytes]] = []
    if evidence_files:
        story.append(Spacer(1, 0.3 * cm))
        story.append(_paragraph("EVIDENCE ANNEX", bold=True, fontSize=11, spaceBefore=12))
        for i, ev in enumerate(evidence_files, 1):
            caption = (ev.get("caption") or "").strip()
            note = f" — {caption}" if caption else f" ({ev.get('file_type', 'document')})"
            title = f"Exhibit {i}: {ev.get('filename') or 'File'}{note}"
            data = contents.get(ev.get("file_id") or "")
            kind = (ev.get("content_type") or "").lower()
            where = "Not printed here. Carry this file on your phone."
            if data and kind.startswith("image/") and (photo := _photo(data)):
                pages += [PageBreak(), _paragraph(title, bold=True, spaceAfter=8), photo]
                where = "Printed on a page after this letter."
            elif data and (kind == "application/pdf" or data[:5] == b"%PDF-") and _pdf_opens(data):
                pdfs.append((title, data))
                where = "Its pages are at the end of this document."
            story.append(_paragraph(f"{title}. {where}"))
    story += pages

    buf = io.BytesIO()
    SimpleDocTemplate(
        buf, pagesize=A4, title="Police Complaint",
        rightMargin=2 * cm, leftMargin=2 * cm, topMargin=1.6 * cm, bottomMargin=1.6 * cm,
    ).build(story)
    return _with_pdf_pages(buf.getvalue(), pdfs) if pdfs else buf.getvalue()
