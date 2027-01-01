"""Notifications and emails go out in the reader's own language.

No network and no database: the accounts, FCM and the email provider are faked.
"""
import asyncio
import json
import os
import re
import sys
from html import unescape
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import mailer  # noqa: E402
import push  # noqa: E402
from api import alerts_router, journey_router, locker_pin_router, shield_pin_router  # noqa: E402
from api.upi_billing_router import STATUS_MESSAGES  # noqa: E402
from services import lang_text  # noqa: E402

LANGS = lang_text.LANGUAGES
URL = "https://api.askdhara.in/x"
WHEN = "7:30 PM on 24 December"
# Names used below, and words that stay in English letters in every language.
KEPT = re.compile(r"DHARA|Dhara|WhatsApp|SOS|PIN|UPI|UTR|Pro\b|OK|Calviltech Digital Solutions Pvt Ltd|Calviltech Digital Solutions"
                  r"|Callistus Moses|Solutions|Asha|Ravi|Meena|Warangal|Section 66A|[AP]M(?![A-Za-z])")


def _left_in_english(text: str) -> list[str]:
    return re.findall(r"[A-Za-z]{2,}", KEPT.sub("", text))


def _words_shown(html: str) -> str:
    return unescape(re.sub(r"<[^>]+>", " ", html))


def _emails():
    g = dict(owner_name="Asha", contact_name="Ravi")
    yield mailer.password_reset_otp_email(name="", code="123456", minutes=10)
    yield mailer.signup_code_email(name="Ravi", code="123456", minutes=10)
    yield mailer.account_deletion_otp_email(name="Ravi", code="123456", minutes=10)
    yield mailer.account_deletion_scheduled_email(name="Ravi", delete_on="24 January 2027")
    yield mailer.account_deletion_cancelled_email(name="Ravi")
    yield mailer.account_deleted_email(name="Ravi")
    for status, message in STATUS_MESSAGES.items():
        yield mailer.upi_status_email(name="Ravi", status=status, message=message)
    for shares in (True, False):
        yield mailer.guardian_invite_email(**g, accept_url=URL, decline_url=URL, shares_location=shares)
    for destination in ("Warangal", "the destination"):
        yield mailer.guardian_journey_started_email(
            **g, destination=destination, expected_time=WHEN, view_url=URL)
    for area, mins in (("Warangal", 5), ("Warangal", None), (None, None)):
        yield mailer.guardian_missed_checkin_email(
            **g, expected_time=WHEN, last_area=area, last_seen_mins=mins, view_url=URL)
    yield mailer.guardian_journey_safe_email(**g)
    yield mailer.guardian_journey_ended_email(**g)
    for area in ("Warangal", None):
        yield mailer.guardian_help_email(**g, asked_at=WHEN, last_area=area, view_url=URL)
    for phone in ("98000 00001", ""):
        yield mailer.missing_person_email(**g, name="Meena", age="45", last_seen="31/12/2026, Warangal",
                                          wearing="Warangal", contact_phone=phone, view_url=URL)
    yield mailer.missing_found_email(**g, name="Meena")
    for family in (True, False):
        yield mailer.owner_accepted_email(owner_name="Asha", who="Ravi", family=family)
    yield mailer.family_invite_email(**g, ok_url=URL)
    for kind in ("arrived", "missed_checkin", "help_requested"):
        yield mailer.family_alert_email(kind=kind, **g, place="Warangal", when=WHEN)
    yield shield_pin_router._code_email("Ravi", "123456", 10)
    yield shield_pin_router._changed_email("Ravi")
    yield locker_pin_router._code_email("Ravi", "123456", 10)


@pytest.mark.parametrize("lang", LANGS)
def test_every_email_is_fully_translated_and_still_safe(lang):
    for subject, html in _emails():
        s, h = lang_text.email(subject, html, lang)
        assert s != subject and not _left_in_english(s), f"{lang}: {s}"
        assert not _left_in_english(_words_shown(h)), f"{lang}: {_left_in_english(_words_shown(h))} in {_words_shown(h)}"
        # Only words change: same tags, links and styles.
        assert sorted(re.findall(r"<[^>]+>", h)) == sorted(re.findall(r"<[^>]+>", html))
        mailer._assert_safe_email(s, h)


def _push_lines():
    for type_ in [*alerts_router._TITLES, "something_new"]:
        yield from alerts_router.circle_push_text(type_, "Asha Rao")
    for type_ in ("missing_person", "missing_found"):
        yield from alerts_router.missing_push_text(type_, "Meena", "Asha Rao")
    trip = {"user_display": "Asha", "destination": "Warangal", "expected_checkin_at": "2026-12-24T14:00:00+00:00"}
    for type_ in ("help_requested", "missed_checkin", "arrival_confirmed"):
        yield from journey_router._family_push_text(type_, trip, {})
        yield from journey_router._family_push_text(type_, {}, {})


@pytest.mark.parametrize("lang", LANGS)
def test_every_circle_and_family_alert_is_translated(lang):
    for text in _push_lines():
        shown = lang_text.say(text, lang)
        assert shown != text and not _left_in_english(shown), f"{lang}: {text} -> {shown}"


def _push_literals():
    """Titles and messages written straight into a send_push() call, with
    sample names in place of the changing parts."""
    import ast
    sample = {"remind_before": "5", "who": "Asha", "owner": "Asha", "first": "Ravi", "name": "Ravi",
              "newly_dead_label": "Section 66A"}

    def texts(node):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return [node.value]
        if isinstance(node, ast.IfExp):
            return texts(node.body) + texts(node.orelse)
        if isinstance(node, ast.JoinedStr):
            out = [""]
            for part in node.values:
                if isinstance(part, ast.Constant):
                    options = [part.value]
                else:
                    src = ast.unparse(part.value)
                    options = (texts(part.value) if isinstance(part.value, ast.IfExp)
                               else [sample.get(src) or ("15" if "STOP_" in src else "Asha")])
                out = [o + x for o in out for x in options]
            return out
        return []

    for f in ("api/deadline_worker.py", "services/invite_linker.py", "api/trusted_circle_router.py",
              "push_jobs.py", "api/chat_router.py"):
        with open(os.path.join(BACKEND_DIR, f), encoding="utf-8") as fh:
            tree = ast.parse(fh.read())
        for d in (n for n in ast.walk(tree) if isinstance(n, ast.Dict)):
            pairs = {k.value: v for k, v in zip(d.keys, d.values) if isinstance(k, ast.Constant)}
            if {"title", "message", "action_url"} <= set(pairs):
                yield from texts(pairs["title"]) + texts(pairs["message"])


@pytest.mark.parametrize("lang", LANGS)
def test_every_other_push_in_the_code_is_translated(lang):
    lines = list(_push_literals())
    assert len(lines) > 20
    for text in lines:
        shown = lang_text.say(text, lang)
        if text != "Dhara":
            assert shown != text and not _left_in_english(shown), f"{lang}: {text} -> {shown}"


def test_names_icons_and_dates():
    assert lang_text.say("🆘 Asha needs help now", "hi") == "🆘 Asha को अभी मदद चाहिए"
    assert lang_text.say("Asha added you as family 👨‍👩‍👧", "te").endswith("👨‍👩‍👧")
    assert "24 दिसंबर, 7:30 PM" in lang_text.say(f"No check-in from Asha by {WHEN} on the trip to Warangal.", "hi")
    both = lang_text.say("Check in now or Amma and Ravi will be told", "hi")
    assert "Amma और Ravi" in both


def test_a_name_cannot_add_tags_or_borrow_a_line():
    subject, html = mailer.guardian_journey_safe_email(owner_name='<a href="https://evil.example">Asha</a>', contact_name="Ravi")
    _, h = lang_text.email(subject, html, "hi")
    assert "<a " not in h and "&lt;a href=" in h


@pytest.mark.parametrize("lang", ["en", "xx", "", None, "../hi"])
def test_other_languages_stay_english(lang):
    subject, html = mailer.password_reset_otp_email(name="Ravi", code="1", minutes=10)
    assert lang_text.email(subject, html, lang) == (subject, html)
    assert lang_text.say("Are you okay?", lang) == "Are you okay?"


@pytest.mark.parametrize("lang", LANGS)
def test_same_wording_as_the_app(lang):
    app_list = os.path.join(BACKEND_DIR, "..", "frontend", "src", "lang", "words", f"{lang}.json")
    if not os.path.exists(app_list):
        pytest.skip("app source not here")
    with open(app_list, encoding="utf-8") as fh:
        app = json.load(fh)
    server = json.loads((lang_text.LANG_DIR / f"{lang}.json").read_text(encoding="utf-8"))
    for english, out in server.items():
        assert set(lang_text._SLOT.findall(english)) == set(lang_text._SLOT.findall(out)), english
        assert app.get(english, out) == out, english


class _Users:
    """db.users with just what lang_text asks for."""
    def __init__(self, rows):
        self.rows = rows

    def find(self, q, *_a):
        rows = [r for r in self.rows if r["id"] in q["id"]["$in"] and r["language"] in q["language"]["$in"]]
        return MagicMock(to_list=AsyncMock(return_value=rows))

    async def find_one(self, q, *_a):
        return next((r for r in self.rows if r["email"] == q["email"]), None)


USERS = _Users([{"id": "u-hi", "email": "hi@example.com", "language": "hi"},
                {"id": "u-en", "email": "en@example.com", "language": "en"}])


def test_one_push_reaches_each_person_in_their_language():
    posted = []

    async def post(_url, json):
        posted.append(json["message"])
        return MagicMock(status_code=200)

    client = MagicMock(post=post)
    client.__aenter__ = AsyncMock(return_value=client)
    client.__aexit__ = AsyncMock(return_value=False)
    db = MagicMock(users=USERS)
    db.push_devices.find.return_value.to_list = AsyncMock(return_value=[
        {"user_id": "u-hi", "token": "t-hi", "platform": "android"},
        {"user_id": "u-en", "token": "t-en", "platform": "android"},
        {"user_id": "u-gone", "token": "t-gone", "platform": "android"}])
    saved = AsyncMock()
    with patch.object(push, "_db", lambda: db), patch.object(push, "_ensure_indexes", AsyncMock()), \
         patch.object(push, "push_configured", lambda: True), patch.object(push, "_project_id", lambda: "p"), \
         patch.object(push, "_access_token", AsyncMock(return_value="a")), \
         patch.object(push, "split_recipients", lambda _c, r: (r, [])), \
         patch.object(push.httpx, "AsyncClient", lambda **_k: client), \
         patch("services.inbox.record", saved):
        asyncio.run(push.send_push(["u-hi", "u-en", "u-gone"], {"title": "Are you okay?", "message": "x"}))
    titles = {m["token"]: m["notification"]["title"] for m in posted}
    assert titles == {"t-hi": "क्या आप ठीक हैं?", "t-en": "Are you okay?", "t-gone": "Are you okay?"}
    assert saved.await_args.args[1]["title"] == "Are you okay?"   # the bell's copy stays English


def _sent(to, **kw):
    subject, html = mailer.account_deleted_email(name="Ravi")
    send = AsyncMock(return_value="id")
    with patch("dependencies.db", MagicMock(users=USERS)), patch.object(mailer, "email_configured", lambda: True), \
         patch.object(mailer, "email_provider", lambda: "gmail"), patch.object(mailer, "_send_via_gmail", send), \
         patch("services.outbound_guard.should_send", lambda _c: True):
        asyncio.run(mailer._send_email_now(to=to, subject=subject, html=html, **kw))
    return send.await_args.kwargs["subject"]


def test_an_email_follows_the_account_it_is_sent_to():
    assert _sent("Hi@Example.com") == "आपका Dhara अकाउंट हटा दिया गया है"
    assert _sent("en@example.com") == "Your Dhara account has been deleted"
    assert _sent("nobody@example.com") == "Your Dhara account has been deleted"
    # The account is already erased, so its language is handed over.
    assert _sent("nobody@example.com", lang="te") == "మీ Dhara అకౌంట్ డిలీట్ అయింది"


@pytest.mark.parametrize("lang", [x for x in LANGS if x not in ("hi", "mr", "ta")])
def test_the_complaint_summary_has_no_english_labels(lang):
    """The check-before-the-letter screen; the person's own words stay as written."""
    import fir_engine
    from fir_texts import DETAILS, REPLIES, TYPE_NAMES
    slots = {slot: "yes" for slot, _, _ in DETAILS}
    slots |= {"incident_date": "24-12-2026", "incident_place_text": "MG Road", "description": "MY STORY",
              "force_used": "Yes, force was used", "informant_name": "ASHA", "informant_phone": "1"}
    laws = [{"section_number": n, "section_heading": ""} for v in fir_engine.INCIDENT_SECTIONS.values() for n in v]
    shown = fir_engine._build_summary(slots, laws, list(TYPE_NAMES), lang, ["f"], ["informant_name"])
    assert "MY STORY" in shown and "ASHA" in shown
    left = re.sub(r"MY STORY|ASHA|MG Road|\b(SIM|IMEI|MLC|UPI|ID|ICC|BNS|FIR)(?![A-Za-z])", "", shown)
    assert not re.findall(r"[A-Za-z]{2,}", left), shown
    for reply in REPLIES:
        assert lang_text.say(reply, lang) != reply, reply


@pytest.mark.parametrize("lang", [code for code in LANGS if code != "en"])
def test_emergency_numbers_are_never_dropped(lang):
    """A line that tells people to call 112 says 112 in every language."""
    root = os.path.dirname(BACKEND_DIR)
    for folder in (("backend", "lang"), ("frontend", "src", "lang", "words")):
        with open(os.path.join(root, *folder, f"{lang}.json"), encoding="utf-8") as f:
            words = json.load(f)
        for line, said in words.items():
            for number in re.findall(r"\b(?:112|181|1098|1930|15100)\b", line):
                assert number in said, (lang, line)


@pytest.mark.parametrize("lang", LANGS)
def test_the_112_line_after_a_live_link_is_translated(lang):
    shown = lang_text.say_part(
        "Last known area: Warangal. Follow it live: https://api.askdhara.in/x "
        "If you cannot reach them and are worried, call 112.", lang)
    assert "cannot reach" not in shown and "https://api.askdhara.in/x" in shown and "112" in shown
