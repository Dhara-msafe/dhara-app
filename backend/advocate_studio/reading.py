"""Reading documents: text extraction, numbered passages, and the dates,
amounts and court directions found in them.

Everything here is plain code. No text leaves the server and no AI is called
(scans are read by ocr.py, on this server too),
so an uploaded document is only ever data: nothing written in it can act.
"""
from __future__ import annotations

import calendar
import hashlib
import io
import re
import zipfile
from datetime import date
from decimal import Decimal, InvalidOperation

MAX_BYTES = 15 * 1024 * 1024
MAX_PAGES = 400
MAX_CHARS = 1_500_000
_MAX_UNZIPPED = 80 * 1024 * 1024
_PASSAGE_CHARS = 900
PICTURES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "heic": "image/heic",
            "tif": "image/tiff", "tiff": "image/tiff"}
RECORDINGS = {"mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav", "ogg": "audio/ogg", "opus": "audio/ogg",
              "mp4": "video/mp4", "mov": "video/quicktime", "3gp": "video/3gpp", "webm": "video/webm"}
_OTHER = {"pdf": "application/pdf", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "txt": "text/plain; charset=utf-8", "md": "text/plain; charset=utf-8"}


def media_type(name: str) -> str:
    """From the name's ending and our own list only, never what the sender claims."""
    ext = name.lower().rsplit(".", 1)[-1]
    return {**PICTURES, **RECORDINGS, **_OTHER}.get(ext, "application/octet-stream")


class CannotRead(ValueError):
    """The file cannot be accepted at all. The message is shown to the advocate."""


def sha(value: str | bytes) -> str:
    return hashlib.sha256(value.encode("utf-8") if isinstance(value, str) else value).hexdigest()


# ── Text extraction ──────────────────────────────────────────────────────────

def _pdf_pages(data: bytes) -> list[str | None]:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise CannotRead("This PDF has a password. Save a copy without the password and add that.")
        count = len(reader.pages)
    except CannotRead:
        raise
    except Exception as exc:
        raise CannotRead("This PDF is damaged and could not be opened.") from exc
    if count > MAX_PAGES:
        raise CannotRead(f"This PDF has {count} pages. The limit is {MAX_PAGES}. Split it and add the parts.")
    pages: list[str | None] = []
    for page in reader.pages:
        try:
            text = (page.extract_text() or "").strip()
        except Exception:
            text = ""
        # A scanned page gives nothing, or a stray character or two.
        pages.append(text if len(re.sub(r"\W", "", text)) >= 3 else None)
    return pages


def _docx_text(data: bytes) -> str:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > _MAX_UNZIPPED:
                raise CannotRead("This Word file is too large to open safely.")
        doc = Document(io.BytesIO(data))
    except CannotRead:
        raise
    except Exception as exc:
        raise CannotRead("This Word file is damaged and could not be opened.") from exc
    parts: list[str] = []
    for child in doc.element.body.iterchildren():
        if child.tag.endswith("}p"):
            parts.append(Paragraph(child, doc).text.strip())
        elif child.tag.endswith("}tbl"):
            for row in Table(child, doc).rows:
                cells: list[str] = []
                for cell in row.cells:  # a merged cell is repeated by python-docx
                    text = cell.text.strip()
                    if not cells or cells[-1] != text:
                        cells.append(text)
                parts.append(" | ".join(cells))
    return "\n\n".join(p for p in parts if p)


def read_file(name: str, data: bytes) -> dict:
    """{status, pages_total, pages_read, unread_pages, passages} for one upload.

    status: "read" every page had text, "partial" some did, "unreadable" none did.
    """
    if not data:
        raise CannotRead("This file is empty.")
    if len(data) > MAX_BYTES:
        raise CannotRead("This file is larger than 15 MB.")
    ext = name.lower().rsplit(".", 1)[-1] if "." in name else ""
    if data[:5] == b"%PDF-":
        pages = _pdf_pages(data)
    elif ext == "docx" and data[:2] == b"PK":
        pages = [_docx_text(data) or None]
    elif ext in ("txt", "md"):
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise CannotRead("This text file is not in a format DHARA can read. Save it as UTF-8.") from exc
        pages = [text.strip() or None]
    elif ext in PICTURES or ext in RECORDINGS:
        pages = [None]  # kept as an unread record, so the gap stays visible
    else:
        raise CannotRead("Add a PDF, a Word file (.docx), a text file, a photo, or a sound or video recording.")
    return summarise(pages)


def can_scan(name: str, data: bytes) -> bool:
    """Can pages of this file be read as pictures?"""
    return data[:5] == b"%PDF-" or name.lower().rsplit(".", 1)[-1] in PICTURES


def add_pages(passages: list[dict], new: dict[int, str]) -> list[dict]:
    """The passages with newly read pages put in page order and numbered again."""
    rows = [(p["page"], p["text"]) for p in passages if p["page"] not in new]
    rows += [(page, chunk) for page, text in new.items() for chunk in split_passages(text)]
    rows.sort(key=lambda r: r[0])  # stable, so the order inside a page is kept
    return [{"n": n, "page": page, "text": text} for n, (page, text) in enumerate(rows, 1)]


def status_of(pages_total: int, unread: list[int]) -> str:
    return "unreadable" if len(unread) == pages_total else "partial" if unread else "read"


def summarise(pages: list[str | None]) -> dict:
    if sum(len(p or "") for p in pages) > MAX_CHARS:
        raise CannotRead("This document has too much text. Split it and add the parts.")
    unread = [n for n, p in enumerate(pages, 1) if not p]
    passages: list[dict] = []
    for page_no, text in enumerate(pages, 1):
        for chunk in split_passages(text or ""):
            passages.append({"n": len(passages) + 1, "page": page_no, "text": chunk})
    return {
        "status": status_of(len(pages), unread),
        "pages_total": len(pages),
        "pages_read": len(pages) - len(unread),
        "unread_pages": unread,
        "passages": passages,
    }


_NUMBERED = re.compile(r"^\s*(?:\(?\d{1,3}(?:\.\d{1,3})*[.)]|\([a-z]{1,4}\)|[A-Z][.)]|clause\s+\d+)\s+\S", re.I)
# Not after "Rs.", "No.", "Mr." or a single initial: those are not sentence ends.
_SENTENCE = re.compile(r"(?<!\bRs\.)(?<!\bNo\.)(?<!\bMr\.)(?<!\bDr\.)(?<!\bMs\.)(?<!\bvs\.)(?<!\bv\.)(?<!\b[A-Z]\.)(?<=[.!?।])\s+(?=\S)")


def sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE.split(re.sub(r"\s+", " ", text)) if s.strip()]


def split_passages(text: str) -> list[str]:
    """Paragraphs a person can point to. PDF lines are joined back together."""
    blocks: list[str] = []
    current: list[str] = []

    def close() -> None:
        if current:
            blocks.append(re.sub(r"\s+", " ", " ".join(current)).strip())
            current.clear()

    for line in text.replace("\r\n", "\n").replace("\x00", "").split("\n"):
        if not line.strip():
            close()
            continue
        if _NUMBERED.match(line):
            close()
        current.append(line)
    close()
    out: list[str] = []
    for block in blocks:
        if len(block) <= _PASSAGE_CHARS:
            out.append(block)
            continue
        piece = ""
        for sentence in sentences(block):
            if piece and len(piece) + len(sentence) > _PASSAGE_CHARS:
                out.append(piece)
                piece = ""
            piece = f"{piece} {sentence}".strip()
        if piece:
            out.append(piece)
    return out


# ── Dates and amounts ────────────────────────────────────────────────────────

_MONTHS = {m.lower(): i for i, m in enumerate(calendar.month_name) if m}
_MONTHS |= {m.lower(): i for i, m in enumerate(calendar.month_abbr) if m} | {"sept": 9}
_MON = "|".join(sorted(_MONTHS, key=len, reverse=True))
_DATES = [
    (re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s*(?:day\s+of\s+)?[-\s]?({_MON})\b\.?,?[-\s]*(\d{{4}})\b", re.I), "dmy"),
    (re.compile(rf"\b({_MON})\b\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+(\d{{4}})\b", re.I), "mdy"),
    (re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b"), "iso"),
    (re.compile(r"(?<![\d./-])(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b"), "num"),  # India: day first
]
_AMOUNT = re.compile(
    r"(?:₹|\bRs\.?|\bINR\b|\bRupees\b)\s*([\d][\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr\b|thousand)?"
    r"|\b([\d][\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|thousand)?\s*(?:rupees\b|INR\b)"
    r"|\b([\d][\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|crores?)\b", re.I)
_SCALE = {"lakh": 100_000, "lac": 100_000, "crore": 10_000_000, "cr": 10_000_000, "thousand": 1000}


def find_dates(text: str) -> list[str]:
    """Every full calendar date in the text, as YYYY-MM-DD, in reading order."""
    found: list[tuple[int, str]] = []
    for pattern, kind in _DATES:
        for m in pattern.finditer(text):
            a, b, c = m.groups()
            y, mo, d = {
                "dmy": lambda: (c, _MONTHS[b.lower()], a), "mdy": lambda: (c, _MONTHS[a.lower()], b),
                "iso": lambda: (a, b, c), "num": lambda: (c, b, a),
            }[kind]()
            try:
                found.append((m.start(), date(int(y), int(mo), int(d)).isoformat()))
            except ValueError:
                continue
    return list(dict.fromkeys(iso for _, iso in sorted(found)))


def find_amounts(text: str) -> list[str]:
    """Every rupee amount, as a plain number: "4.8 lakh" and "₹4,80,000" match."""
    out: list[str] = []
    for m in _AMOUNT.finditer(text):
        number = m.group(1) or m.group(3) or m.group(5)
        unit = (m.group(2) or m.group(4) or m.group(6) or "").lower().rstrip("s")
        try:
            value = Decimal(number.replace(",", "")) * _SCALE.get(unit, 1)
        except InvalidOperation:
            continue
        out.append(format(value.normalize(), "f"))
    return list(dict.fromkeys(out))


def rupees(plain: str) -> str:
    """"480000" -> "₹4,80,000"."""
    whole, _, frac = plain.partition(".")
    head, tail = whole[:-3], whole[-3:]
    if head:
        head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)
        whole = f"{head},{tail}"
    return f"₹{whole}" + (f".{frac}" if frac else "")


def nice_date(iso: str | None) -> str:
    if not iso:
        return ""
    d = date.fromisoformat(iso)
    return f"{d.day} {calendar.month_name[d.month]} {d.year}"


def missing_from_source(statement: str, source: str) -> list[str]:
    """Dates and amounts the statement gives that the source does not."""
    dates, amounts = set(find_dates(source)), set(find_amounts(source))
    return ([nice_date(d) for d in find_dates(statement) if d not in dates]
            + [rupees(a) for a in find_amounts(statement) if a not in amounts])


# ── Suggestions ──────────────────────────────────────────────────────────────

def suggest_facts(passages: list[dict], limit: int = 40) -> list[dict]:
    """Sentences that carry a date or an amount. The advocate decides which are facts."""
    out: list[dict] = []
    for p in passages:
        for s in sentences(p["text"]):
            dates, amounts = find_dates(s), find_amounts(s)
            if (dates or amounts) and 15 <= len(s) <= 600:
                out.append({"passage": p["n"], "page": p["page"], "text": s, "dates": dates, "amounts": amounts})
                if len(out) >= limit:
                    return out
    return out


_DIRECTION = re.compile(
    r"\b(?:is|are|be|stands?)\s+(?:hereby\s+)?directed\b|\bdirect(?:s|ed)?\s+(?:the|that)\b|\bshall\s+(?:file|deposit|pay|submit|"
    r"produce|appear|serve|comply|furnish|hand\s+over|remain|place)\b|\b(?:reply|response|affidavit|rejoinder|"
    r"written\s+statement|vakalatnama|counter)\b.{0,60}\bwithin\b|\bfile\b.{0,80}\bwithin\b|\blist(?:ed)?\s+(?:the\s+matter\s+)?"
    r"(?:on|for)\b|\bput\s+up\s+on\b|\bnext\s+date\b|\badjourned\s+to\b|\bissue\s+notice\b", re.I)
_INTERVAL = re.compile(
    r"\bwithin\s+(?:a\s+period\s+of\s+)?((?:\d+|one|two|three|four|six|eight|ten|fifteen|thirty|sixty|ninety)"
    r"(?:\s*\(\w+\))?\s+(?:working\s+)?(?:days?|weeks?|months?))(?:\s+(?:of|from)\s+([^.;,]{3,80}))?", re.I)
_PARTY = re.compile(
    r"\b(?:the\s+)?((?:petitioner|respondent|plaintiff|defendant|applicant|appellant|complainant|accused|opposite\s+party|"
    r"state|registry|investigating\s+officer)s?(?:\s+no\.?\s*\d+)?)\b", re.I)


def suggest_directions(passages: list[dict], limit: int = 30) -> list[dict]:
    """Sentences in an order that seem to tell someone to do something.
    No deadline is worked out: the rule and the trigger need an advocate."""
    out: list[dict] = []
    for p in passages:
        for s in sentences(p["text"]):
            if not _DIRECTION.search(s) or len(s) > 900:
                continue
            interval, party = _INTERVAL.search(s), _PARTY.search(s)
            out.append({
                "passage": p["n"], "page": p["page"], "text": s,
                "interval": interval.group(1).strip() if interval else None,
                "trigger": (interval.group(2) or "").strip() or None if interval else None,
                "party": party.group(1).strip() if party else None,
                "dates": find_dates(s),
            })
            if len(out) >= limit:
                return out
    return out
