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
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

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


def build_fir_pdf(draft: str, evidence_files: list[dict]) -> bytes:
    _register_fonts()
    story = [
        _paragraph("DHARA — FIR Citizen Draft", bold=True, fontSize=15, leading=21, spaceAfter=8),
        _paragraph(
            "This is a citizen draft — NOT a registered FIR. "
            "Present this document at the nearest police station.",
            fontSize=9, leading=14, textColor=(0.6, 0, 0),
        ),
        Spacer(1, 0.4 * cm),
    ]
    for line in draft.split("\n"):
        if _TRANSLATION.match(line.strip()):  # the second language gets its own page
            story.append(PageBreak())
        elif line.strip() == "---":
            story.append(Spacer(1, 0.3 * cm))
        else:
            story.append(_paragraph(line) if line.strip() else Spacer(1, 0.16 * cm))
    if evidence_files:
        story.append(Spacer(1, 0.3 * cm))
        story.append(_paragraph("EVIDENCE ANNEX", bold=True, fontSize=11, spaceBefore=12))
        for i, ev in enumerate(evidence_files, 1):
            caption = (ev.get("caption") or "").strip()
            note = f" — {caption}" if caption else f" ({ev.get('file_type', 'document')})"
            story.append(_paragraph(f"Exhibit {i}: {ev.get('filename') or 'File'}{note}"))

    buf = io.BytesIO()
    SimpleDocTemplate(
        buf, pagesize=A4, title="FIR Citizen Draft",
        rightMargin=2 * cm, leftMargin=2 * cm, topMargin=1.6 * cm, bottomMargin=1.6 * cm,
    ).build(story)
    return buf.getvalue()
