"""The web pages opened from an email or WhatsApp link follow the language of
the reader's browser (services/lang_text.py, backend/lang/pages)."""
import asyncio
import json
import re
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import family_router as fr
from api import journey_router as jr
from api import trusted_circle_router as tc
from services import lang_text

CODES = ("hi", "te", "ta", "kn", "ml", "mr", "bn", "gu", "pa", "or", "as", "ne", "ur", "sd", "mai", "kok", "sa", "doi", "ks", "brx", "mni", "sat")
SLOT = re.compile(r"\{\d\}")
# Words that stay in English on purpose.
KEPT = re.compile(r"DHARA|Dhara|WhatsApp|Calviltech Digital Solutions|STOP|OK|Google Maps|Asha|\b[AP]M\b")


def left_in_english(html: str) -> list[str]:
    html = re.sub(r"<(style|script|nav)\b.*?</\1>", "", html, flags=re.S)
    text = re.sub(r"&\w+;|&#\w+;", " ", re.sub(r"<[^>]+>", "\n", html))
    return [t.strip() for t in text.split("\n") if re.search(r"[A-Za-z]{2,}", KEPT.sub("", t))]


def link(**kw):
    soon = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    return {"id": "l1", "owner_id": "o1", "owner_name": "Asha", "status": "pending",
            "invite_token_expires_at": soon, "permissions": {"temp_location": True}, **kw}


def journey(**kw):
    now = datetime.now(timezone.utc)
    return {"user_display": "Asha", "expected_checkin_at": now.isoformat(),
            "last_location": {"area": "123", "updated_at": now.isoformat()}, **kw}


def pages() -> dict[str, str]:
    """Every page of the three routers, in English."""
    out = {}

    def body(name, coroutine):
        out[name] = asyncio.run(coroutine).body.decode()

    old = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    for name, l in {
        "gone": None, "expired": link(invite_token_expires_at=old), "accepted": link(status="accepted"),
        "declined": link(status="declined"), "open": link(), "open, no place": link(permissions={}),
        "open, phone": link(contact_phone_e164="+919876543210"),
    }.items():
        with patch.object(tc, "_link_by_invite_token", AsyncMock(return_value=l)):
            body(f"invite {name}", tc.email_invitation_page("t", r="accept" if name == "open" else None))
    db = MagicMock()
    db.trusted_circle_links.update_one = AsyncMock()
    with patch.object(tc, "db", db), patch.object(tc, "_notify_owner_accepted", AsyncMock()):
        for action in ("accept", "decline"):
            with patch.object(tc, "_link_by_invite_token", AsyncMock(return_value=link())):
                body(f"invite {action}", tc.email_invitation_respond("t", action))
        with patch.object(tc, "_link_by_invite_token", AsyncMock(return_value=None)):
            body("invite respond gone", tc.email_invitation_respond("t", "accept"))

    with patch.object(fr, "_link_by_invite_token", AsyncMock(return_value=link())), \
         patch.object(fr, "_state", lambda _l: "open"):
        body("family open", fr.family_ok_page("t"))
    for state in ("accepted", "declined", "expired", "closed"):
        for already in (True, False):
            out[f"family {state} {already}"] = fr._closed_page(state, "Asha", already).body.decode()

    hour = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    ten = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    for name, rec in {
        "none": None, "now": journey(), "minutes": journey(last_location={"area": "123", "updated_at": ten}),
        "hours": journey(last_location={"area": "123", "updated_at": hour}),
        "no place": journey(last_location={}), "missed": journey(missed_checkin_notified_at=ten),
    }.items():
        db = MagicMock()
        db.trusted_circle_links.find_one = AsyncMock(return_value=link(status="accepted"))
        db.safety_journeys.find_one = AsyncMock(return_value=rec)
        with patch.object(jr, "db", db):
            body(f"area {name}", jr.guardian_email_view("t"))
    return out


@pytest.mark.parametrize("lang", CODES)
def test_no_page_keeps_english(lang):
    for name, html in pages().items():
        assert left_in_english(html), name   # the check itself works
        done = lang_text.page(html, lang)
        assert left_in_english(done) == [], name
        assert f'<html lang="{lang}">' in done
        # What the buttons send is not touched.
        for value in re.findall(r'(?:name|value|action)="[^"]*"', html):
            assert value in done


def test_word_lists_match():
    lists = {c: lang_text._page_words(c) for c in CODES}
    for part in ("pages", "live"):
        assert set(lists["hi"][part]) == set(lists["te"][part])
        for c in CODES:
            for english, text in lists[c][part].items():
                assert sorted(SLOT.findall(english)) == sorted(SLOT.findall(text)), english


@pytest.mark.parametrize("header,lang", [
    ("te-IN,te;q=0.9,en;q=0.8", "te"), ("hi", "hi"), ("en-IN,te;q=0.9", "en"), ("fr", "en"), ("", "en"), (None, "en")])
def test_the_browser_decides(header, lang):
    assert lang_text.browser_language(header) == lang


def test_the_page_arrives_in_the_readers_language():
    app = FastAPI()
    app.include_router(fr.router, prefix="/api")
    with patch.object(fr, "_link_by_invite_token", AsyncMock(return_value=None)):
        client = TestClient(app)
        te = client.get("/api/family/ok/x", headers={"Accept-Language": "te-IN"})
        en = client.get("/api/family/ok/x", headers={"Accept-Language": "en-IN"})
        info = client.get("/api/family/ok/x/info", headers={"Accept-Language": "te-IN"})
    assert "ఈ లింక్ ఇక తెరుచుకోదు" in te.text and "This link" not in te.text
    assert te.headers["cache-control"] == "no-store" and te.headers["x-robots-tag"] == "noindex, nofollow"
    assert int(te.headers["content-length"]) == len(te.content)
    assert "This link is no longer open" in en.text
    assert info.headers["content-type"] == "application/json"


# ── The live map page writes its text in the browser ────────────────────────

LIVE_LINES = [
    "{n} is on a journey", "{n} has arrived safely", "{n}’s journey has ended",
    "At 7:30 pm. Live location is no longer shared.", "Live location is no longer shared.",
    "At 7:30 pm. DHARA has not confirmed that they reached the destination. Live location is no longer shared.",
    "Started 7:30 pm · waiting for location", "Started 7:30 pm · waiting for an update",
    "Started 7:30 pm · updates by itself", "3 min ago", "2 hr ago", "12 min", "1 hr 5 min", "In · 1.2 km left",
    "🆘 Asked for help at 7:30 pm. Call {n} now; if no answer, call 112.",
    "🆘 Asked for help at 7:30 pm. No signal from their phone since 7:10 pm. Call {n} now; if no answer, call 112.",
    "📍 No location from {n} since 7:30 pm. Their phone may be off, out of battery or without signal. "
    "This is the last place we know. Call {n} now; if no answer, call 112.",
    "⏸ {n} has not moved since 7:30 pm and has not answered. Call {n} now; if no answer, call 112.",
    "⏸ {n} has not moved since 7:30 pm and has not answered. No signal from their phone since 7:10 pm. "
    "Call {n} now; if no answer, call 112.",
    "↪️ {n} may be off route and has not answered since 7:30 pm. Call {n} now; if no answer, call 112.",
    "Not checked in by 7:30 pm. Try to reach {n}.",
    "Not checked in by 7:30 pm. Try to reach {n}. No signal from their phone since 7:10 pm.",
    "📶 No signal from {n}’s phone since 7:30 pm. It may be a weak-signal area. This is the last place we know.",
    "⏸ Not moving since 7:30 pm. {n} has been asked if they are okay.",
    "↪️ Off the planned route. Maybe a detour; you may want to call {n}.",
    "Waiting for the first location from {n}’s phone.",
    "No new location for 14 min. This is the last place we know.",
]


def test_live_lines_are_the_ones_on_the_page():
    """A reworded line on the page must be reworded in LIVE_LINES too."""
    for line in LIVE_LINES:
        for piece in re.split(r"\{n\}|\d+(?::\d+ pm|\.\d km)?|[·.;]", line):
            assert piece.strip("’ s") in jr._LIVE_PAGE, piece


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
@pytest.mark.parametrize("lang", CODES)
@pytest.mark.parametrize("name", ["Asha", "Dr. Asha", "$& Asha"])
def test_the_live_page_turns_every_line(lang, name):
    script = jr._LIVE_PAGE[jr._LIVE_PAGE.index("var WORDS="):jr._LIVE_PAGE.index("\nfunction clock(")]
    code = (f"var last={{name:{json.dumps(name)}}};"
            + script.replace("__WORDS__", json.dumps(lang_text.live_page_words(lang)))
            + f"console.log(JSON.stringify({json.dumps([x.replace('{n}', name) for x in LIVE_LINES])}.map(T)))")
    done = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)
    for english, text in zip(LIVE_LINES, done):
        assert text.count(name) == english.count("{n}"), text
        rest = KEPT.sub("", text.replace(name, "")).replace("pm", "").replace("km", "")
        assert not re.search(r"[A-Za-z]{2,}|\{\d\}|\u0001", rest), text


def test_english_readers_get_the_same_live_page():
    with patch.object(jr, "_live_journey_for", AsyncMock(return_value=(None, None))):
        page = asyncio.run(jr.guardian_live_page("t")).body.decode()
    assert "var WORDS=null," in page and "__WORDS__" not in page


@pytest.mark.parametrize("found, words", [
    (AsyncMock(return_value=({}, {"contact_language": "te"})), True), (AsyncMock(side_effect=RuntimeError), False)])
def test_the_live_page_uses_the_chosen_language_and_always_opens(found, words):
    with patch.object(jr, "_live_journey_for", found):
        page = asyncio.run(jr.guardian_live_page("t")).body.decode()
    assert ("var WORDS=null," not in page) == words
