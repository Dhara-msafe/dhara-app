"""Phone notifications and emails in the reader's own language.

The code keeps writing English. Just before a message leaves, push.py and
mailer.py ask this module for the same text in the language saved on the
RECEIVER's account (`users.language`). Word lists: backend/lang/<code>.json,
{ "English line": "translated line" }, changing parts written {0}, {1}.
In an email a line is one table cell, with its <b> tags.

Same idea as the app's own lists (frontend/src/lang). A line both have must
read the same: tests/test_lang_text.py checks that.

Nothing here may stop a safety alert: any problem gives the English text.
"""
from __future__ import annotations

import json
import logging
import re
from functools import lru_cache
from pathlib import Path

from fastapi import Request, Response
from fastapi.responses import HTMLResponse
from fastapi.routing import APIRoute

logger = logging.getLogger("lang_text")

LANG_DIR = Path(__file__).resolve().parent.parent / "lang"
LANGUAGES = ("hi", "te")

_SLOT = re.compile(r"\{(\d)\}")
# Icons around a line ("🆘 Asha needs help now") are kept as they are.
_ICONS = re.compile(r"^([^\w\"'<{(]+\s)?(.*?)(\s[^\w\s.,!?\"')>}]+)?$", re.S)
# "7:30 PM on 24 December" (journey_router._local_clock), "24 December 2026".
_CLOCK = re.compile(r"^(\d{1,2}:\d{2} [AP]M) on (\d{1,2}) ([A-Z][a-z]+)$")
_DATE = re.compile(r"^(\d{1,2}) ([A-Z][a-z]+) (\d{4})$")
_CELL = re.compile(r"(<td\b[^>]*>)((?:(?!</?td\b).)*)(</td>)", re.S)
_LINK = re.compile(r"(<a\b[^>]*>)([^<]*)(</a>)")


def _key(text: str) -> str:
    for code, sign in (("&#x27;", "'"), ("&quot;", '"'), ("&rsquo;", "’"), ("&ldquo;", "“"), ("&rdquo;", "”")):
        text = text.replace(code, sign)
    return re.sub(r"\s+", " ", text).strip()


class _Words:
    def __init__(self, words: dict[str, str]):
        self.exact: dict[str, str] = {}
        self.patterns: list[tuple[re.Pattern, list[str], str]] = []
        for english, out in words.items():
            key = _key(english)
            slots = _SLOT.findall(key)
            if not slots:
                self.exact[key] = out
                continue
            parts = re.split(r"\{\d\}", key)
            # A name or place never holds a tag, so a slot cannot run across one.
            regex = "([^<>]+?)".join(re.escape(p) for p in parts)
            self.patterns.append((re.compile(f"^{regex}$"), slots, out))
        # Most fixed text first, so the closest line wins.
        self.patterns.sort(key=lambda p: -len(p[0].pattern))

    def value(self, text: str) -> str:
        """A changing part: a name or place stays, a date is written out."""
        for shape in (_CLOCK, _DATE):
            m = shape.match(text)
            if not m:
                continue
            if shape is _CLOCK:
                clock, day, month = m.groups()
                return f"{day} {self.exact.get(month, month)}, {clock}"
            day, month, year = m.groups()
            return f"{day} {self.exact.get(month, month)} {year}"
        return self.exact.get(text, text)

    def line(self, text: str) -> str | None:
        key = _key(text)
        if key in self.exact:
            return self.exact[key]
        for regex, slots, out in self.patterns:
            m = regex.match(key)
            if m:
                values = {slot: self.value(v) for slot, v in zip(slots, m.groups())}
                return _SLOT.sub(lambda s: values[s.group(1)], out)
        return None

    def say(self, text: str) -> str:
        lead, body, tail = _ICONS.match(text.strip()).groups()
        if lead or tail:
            found = self.line(body)
            if found is not None:
                return f"{lead or ''}{found}{tail or ''}"
        found = self.line(text)
        return text if found is None else found


@lru_cache(maxsize=None)
def _words(lang: str) -> _Words | None:
    if lang not in LANGUAGES:
        return None
    return _Words(json.loads((LANG_DIR / f"{lang}.json").read_text(encoding="utf-8")))


def say(text: str, lang: str | None) -> str:
    """`text` in `lang`, or `text` itself when there is no translation."""
    try:
        words = _words(lang or "en")
        return words.say(text) if words and text else text
    except Exception as e:
        logger.warning("[lang_text] line left in English: %s", type(e).__name__)
        return text


def push_data(data: dict, lang: str | None) -> dict:
    """The push payload with its title and message in `lang`."""
    if not lang or lang == "en":
        return data
    return {**data, "title": say(str(data["title"]), lang), "message": say(str(data["message"]), lang)}


def email(subject: str, html: str, lang: str | None) -> tuple[str, str]:
    """Subject and body in `lang`. Links, styles and codes are not touched."""
    try:
        words = _words(lang or "en")
        if not words:
            return subject, html

        def cell(m: re.Match) -> str:
            open_, inner, close = m.groups()
            if "<a " in inner:
                inner = _LINK.sub(lambda a: a[1] + words.say(a[2]) + a[3], inner)
            else:
                # The footer is one cell of two lines.
                inner = "<br><br>".join(words.say(part) for part in inner.split("<br><br>"))
            return open_ + inner + close

        return words.say(subject), _CELL.sub(cell, html)
    except Exception as e:
        logger.warning("[lang_text] email left in English: %s", type(e).__name__)
        return subject, html


# ── Web pages opened from an email or WhatsApp link ─────────────────────────
#
# The reader may have no account, so these follow the language their phone's
# browser asks for. Word lists: backend/lang/pages/<code>.json.

_BLOCK = re.compile(r"(<(title|h1|p|li|button)\b[^>]*>)([^<]+)(</\2>)")


@lru_cache(maxsize=None)
def _page_words(lang: str) -> dict:
    return json.loads((LANG_DIR / "pages" / f"{lang}.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=None)
def _page_lines(lang: str) -> _Words:
    return _Words(_page_words(lang)["pages"])


def browser_language(accept_language: str | None) -> str:
    """The first language of an Accept-Language header, if we have it."""
    first = re.split(r"[,;]", accept_language or "")[0].strip().lower()
    code = first.split("-")[0]
    return code if code in LANGUAGES else "en"


def page(html: str, lang: str) -> str:
    """A small web page in `lang`. Links, styles and form values are not touched."""
    if lang not in LANGUAGES:
        return html
    try:
        words = _page_lines(lang)

        def block(m: re.Match) -> str:
            open_, tag, text, close = m.groups()
            if tag == "title":
                head, dot, brand = text.rpartition(" · ")
                return open_ + words.say(head) + dot + brand + close
            return open_ + words.say(text) + close

        return _BLOCK.sub(block, html.replace('<html lang="en">', f'<html lang="{lang}">', 1))
    except Exception as e:
        logger.warning("[lang_text] page left in English: %s", type(e).__name__)
        return html


def live_page_words(lang: str) -> dict | None:
    """The live journey page writes its own text, so it gets its word list."""
    try:
        return _page_words(lang)["live"] if lang in LANGUAGES else None
    except Exception as e:
        logger.warning("[lang_text] live page left in English: %s", type(e).__name__)
        return None


class ReaderLanguageRoute(APIRoute):
    """Sends a router's HTML pages in the reader's browser language."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def in_reader_language(request: Request) -> Response:
            response = await handler(request)
            lang = browser_language(request.headers.get("accept-language"))
            if lang == "en" or not isinstance(response, HTMLResponse):
                return response
            headers = {k: v for k, v in response.headers.items()
                       if k not in ("content-length", "content-type")}
            return HTMLResponse(page(response.body.decode("utf-8"), lang),
                                status_code=response.status_code, headers=headers)

        return in_reader_language


async def languages_of(db, user_ids: list[str]) -> dict[str, str]:
    """{user id: language} for the accounts that chose one of LANGUAGES."""
    try:
        rows = await db.users.find(
            {"id": {"$in": list(user_ids)}, "language": {"$in": list(LANGUAGES)}},
            {"_id": 0, "id": 1, "language": 1},
        ).to_list(None)
        return {r["id"]: r["language"] for r in rows}
    except Exception as e:
        logger.warning("[lang_text] language lookup failed: %s", type(e).__name__)
        return {}


async def language_of_email(db, address: str) -> str:
    """The language of the account with this email; English when there is none
    (someone invited by email has not told us their language)."""
    try:
        row = await db.users.find_one(
            {"email": (address or "").strip().lower()}, {"_id": 0, "language": 1})
        return (row or {}).get("language") or "en"
    except Exception as e:
        logger.warning("[lang_text] language lookup failed: %s", type(e).__name__)
        return "en"
