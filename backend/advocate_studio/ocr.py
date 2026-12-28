"""Reading scans and photos (OCR).

Runs Tesseract on this server. No page is sent to another company, which is why
a client's papers are read here and not by the AI scanner used elsewhere in DHARA.
Installed by the Dockerfile. Where it is missing, scans simply stay unread.
"""
from __future__ import annotations

import io
import logging
import shutil
import subprocess
import threading
import time
from functools import lru_cache

logger = logging.getLogger("advocate_studio.ocr")

# App language code -> Tesseract language.
LANGUAGES = {"en": "eng", "hi": "hin", "mr": "mar", "bn": "ben", "ta": "tam", "te": "tel", "kn": "kan",
             "ml": "mal", "gu": "guj", "pa": "pan", "or": "ori", "as": "asm", "ur": "urd"}
STEP_SECONDS = 10        # one request reads pages for about this long, then answers
UNCLEAR = "[unclear]"
WEAK_BELOW = 75          # average confidence, out of 100
_PAGE_TIMEOUT = 45
_LONG_SIDE = 3300        # A4 at about 280 dots an inch
_MAX_PIXELS = 60_000_000
_pdfium = threading.Lock()  # PDFium may only be used by one thread at a time


@lru_cache(maxsize=1)
def installed() -> frozenset[str]:
    exe = shutil.which("tesseract")
    if not exe:
        return frozenset()
    out = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, timeout=20)
    return frozenset((out.stdout + out.stderr).split())


def available(lang: str = "en") -> bool:
    return LANGUAGES.get(lang, "") in installed()


def _picture(data: bytes, page: int):
    """One page as a grey picture, not larger than it needs to be."""
    from PIL import Image, ImageOps

    if data[:5] == b"%PDF-":
        import pypdfium2 as pdfium

        with _pdfium:
            pdf = pdfium.PdfDocument(data)
            try:
                sheet = pdf[page - 1]
                scale = min(280 / 72, _LONG_SIDE / max(*sheet.get_size(), 1))
                return sheet.render(scale=scale, grayscale=True).to_pil().convert("L")
            finally:
                pdf.close()
    image = Image.open(io.BytesIO(data))  # size is known before the picture is unpacked
    if image.width * image.height > _MAX_PIXELS:
        raise ValueError("picture too large")
    image = ImageOps.exif_transpose(image).convert("L")
    if max(image.size) > _LONG_SIDE:
        image.thumbnail((_LONG_SIDE, _LONG_SIDE))
    return image


def _words(tsv: str) -> tuple[str, bool]:
    """Text with its lines and paragraphs, and whether it is hard to read.

    A word Tesseract cannot read is shown as [unclear], never left out or guessed:
    a date that quietly loses its day would mislead the advocate."""
    lines: dict[tuple, list[str]] = {}
    sure: list[float] = []
    doubt = False
    for row in tsv.splitlines()[1:]:
        cols = row.split("\t")
        if len(cols) < 12 or cols[0] != "5" or not cols[11].strip():
            continue
        confidence = float(cols[10])
        word = cols[11].strip()
        if confidence < 20:
            if not any(c.isalnum() for c in word):
                continue  # marks and stains
            word = UNCLEAR
        else:
            sure += [confidence] * len(word)
        doubt = doubt or word == UNCLEAR or (confidence < 60 and any(c.isdigit() for c in word))
        lines.setdefault(tuple(int(c) for c in cols[2:5]), []).append(word)
    out: list[str] = []
    last = None
    for (block, paragraph, _line), words in lines.items():
        if set(words) == {UNCLEAR}:
            continue  # a smudge or a picture, not a line of writing
        if last and last != (block, paragraph):
            out.append("")
        last = (block, paragraph)
        out.append(" ".join(words))
    return "\n".join(out), doubt or not sure or sum(sure) / len(sure) < WEAK_BELOW


def read_page(data: bytes, page: int, lang: str) -> tuple[str | None, bool]:
    """(text or None, is it hard to read?) for one page. Never raises."""
    try:
        picture = io.BytesIO()
        _picture(data, page).save(picture, "PNG", compress_level=1)
        # English first: with an Indian script first, plain digits are often misread.
        langs = list(dict.fromkeys(["eng", LANGUAGES[lang]]))
        done = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "+".join(x for x in langs if x in installed()), "--psm", "1", "tsv"],
            input=picture.getvalue(), capture_output=True, timeout=_PAGE_TIMEOUT, env={"OMP_THREAD_LIMIT": "1", "PATH": "/usr/bin:/usr/local/bin:/bin"})
        if done.returncode:
            raise RuntimeError(f"tesseract exit {done.returncode}")
        text, weak = _words(done.stdout.decode("utf-8", "replace"))
    except Exception as exc:
        logger.warning("[studio] page not read: %s", type(exc).__name__)
        return None, False
    if sum(c.isalnum() for c in text.replace(UNCLEAR, "")) < 3:
        return None, False
    return text, weak


def read_some(data: bytes, pages: list[int], lang: str) -> dict[int, tuple[str | None, bool]]:
    """Read pages in order until the time for one request is used. At least one."""
    stop, out = time.monotonic() + STEP_SECONDS, {}
    for page in pages:
        out[page] = read_page(data, page, lang)
        if time.monotonic() > stop:
            break
    return out
