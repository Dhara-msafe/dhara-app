"""The language picked for a person in the trusted circle decides what DHARA
writes to them in, until they have an account of their own.

No network and no database: both are faked.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import dependencies
import mailer
from api import family_router as fr
from api import trusted_circle_router as tc
from services import lang_text
from services import whatsapp as wa


def fake_db(link=None, user=None):
    db = MagicMock()
    db.trusted_circle_links.find_one = AsyncMock(return_value=link)
    db.trusted_circle_links.update_one = AsyncMock(return_value=MagicMock(modified_count=1))
    db.trusted_circle_links.insert_one = AsyncMock()
    db.users.find_one = AsyncMock(return_value=user)
    return db


def open_link(**kw):
    soon = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    return {"id": "l1", "owner_id": "o1", "owner_name": "Asha", "contact_name": "Ravi", "status": "pending",
            "invite_token_expires_at": soon, "permissions": {"temp_location": True}, "created_at": soon, **kw}


# ── Whose choice counts ─────────────────────────────────────────────────────

@pytest.mark.parametrize("user, chosen, expected", [
    (None, "te", "te"),                     # no account: the language picked for them
    (None, None, "en"),
    ({"language": "hi"}, "te", "hi"),       # their own account wins
    ({"language": "en"}, "te", "en"),
    ({}, "te", "te"),                       # an account that never chose one
])
def test_language_of_a_person(user, chosen, expected):
    assert asyncio.run(lang_text.language_of_email(fake_db(user=user), "a@b.in", chosen)) == expected
    link = {"contact_language": chosen, "invitee_user_id": "u1" if user is not None else None}
    assert asyncio.run(lang_text.language_of_link(fake_db(link, user), "l1")) == expected


def test_a_failed_lookup_keeps_the_chosen_language():
    db = MagicMock()
    db.users.find_one = AsyncMock(side_effect=RuntimeError)
    assert asyncio.run(lang_text.language_of_email(db, "a@b.in", "te")) == "te"


# ── Email ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("kind", ["family", None])
def test_the_invitation_email_is_in_the_chosen_language(kind, monkeypatch):
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.in")
    sent = []

    async def keep(_kind, _to, payload):
        sent.append(payload)

    link = open_link(kind=kind, contact_email="ravi@example.in", contact_language="te")
    with patch.object(dependencies, "db", fake_db(user=None)), \
            patch.object(mailer, "email_configured", return_value=True), \
            patch.object(mailer, "_log_email", AsyncMock()), \
            patch("services.outbound_guard.should_send", return_value=False), \
            patch("services.outbound_guard.record_simulated", keep):
        if kind:
            asyncio.run(tc.send_family_invite(link, "tok"))
        else:
            asyncio.run(tc._send_invite_email(link, "tok"))
    assert len(sent) == 1
    assert any("\u0c00" <= ch <= "\u0c7f" for ch in sent[0]["subject"])


# ── WhatsApp ────────────────────────────────────────────────────────────────

def send(monkeypatch, langs, answers, link=None, template="dhara_missed_checkin_v2", **kw):
    """The (language, params) of every call to Meta."""
    calls = []

    async def one(*, params, lang=None, **_):
        calls.append((lang or "en", params))
        return answers.pop(0)

    if langs is None:
        monkeypatch.delenv("WHATSAPP_TEMPLATE_LANGS", raising=False)
    else:
        monkeypatch.setenv("WHATSAPP_TEMPLATE_LANGS", langs)
    monkeypatch.setattr(wa, "_send_template", one)
    monkeypatch.setattr(wa, "_MISSING_IN_LANGUAGE", {})
    monkeypatch.setattr(dependencies, "db", fake_db(link or {"contact_language": "te"}))
    asyncio.run(wa.send_template(
        to_phone="+919876543210", template=template, link_id="l1",
        params=["May", "June", "7:30 PM on 24 December",
                "Last known area: Hanamkonda. If you cannot reach them and are worried, call 112."], **kw))
    return calls


def test_whatsapp_can_be_kept_in_english(monkeypatch):
    calls = send(monkeypatch, "en", [{"status": "sent"}])
    assert [c[0] for c in calls] == ["en"]
    assert calls[0][1][2] == "7:30 PM on 24 December"


@pytest.mark.parametrize("lang", ["hi", "te", "ta", "kn", "ml", "mr", "bn", "gu", "pa", "ur"])
def test_the_ten_languages_are_on_without_a_setting(lang, monkeypatch):
    calls = send(monkeypatch, None, [{"status": "sent"}], link={"contact_language": lang})
    assert [c[0] for c in calls] == [lang]


@pytest.mark.parametrize("link", [{"contact_language": "or"}, {"contact_language": "en"}, {"id": "l1"}])
def test_other_languages_stay_english(link, monkeypatch):
    assert [c[0] for c in send(monkeypatch, None, [{"status": "sent"}], link=link)] == ["en"]


@pytest.mark.parametrize("template", ["dhara_sharing_ended", "dhara_family_invite"])
def test_a_message_meta_calls_marketing_stays_english(template, monkeypatch):
    calls = send(monkeypatch, None, [{"status": "sent"}], template=template)
    assert [c[0] for c in calls] == ["en"]


def test_a_language_in_review_is_asked_again_after_an_hour(monkeypatch):
    now = [5000.0]
    monkeypatch.setattr(wa.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(wa, "_MISSING_IN_LANGUAGE", {("t", "te"): 5000.0})
    assert not wa._has_language("t", "te") and wa._has_language("t", "hi")
    now[0] += 3601
    assert wa._has_language("t", "te")


def test_every_alert_names_a_template_the_server_will_send():
    assert set(wa.ALERT_TEMPLATES.values()) <= set(wa.TEMPLATES)


def test_whatsapp_in_the_chosen_language(monkeypatch):
    (lang, params), = send(monkeypatch, "hi, te", [{"status": "sent"}])
    assert lang == "te"
    assert params[:2] == ["May", "June"], "names are never translated"
    assert params[2] == "24 డిసెంబర్, 7:30 PM"
    assert "Hanamkonda" in params[3] and "call" not in params[3] and "112" in params[3]


def test_whatsapp_falls_back_to_english_when_meta_refuses(monkeypatch):
    calls = send(monkeypatch, "hi,te", [{"status": "failed", "http": 404, "error_code": 132001}, {"status": "sent"}])
    assert [c[0] for c in calls] == ["te", "en"]
    assert calls[1][1][2] == "7:30 PM on 24 December"


def test_whatsapp_is_not_sent_twice_when_the_answer_is_unclear(monkeypatch):
    calls = send(monkeypatch, "hi,te", [{"status": "failed", "error": "ReadTimeout"}])
    assert [c[0] for c in calls] == ["te"]


def test_a_message_to_the_owner_does_not_use_the_contacts_language(monkeypatch):
    calls = send(monkeypatch, "hi,te", [{"status": "sent"}], lang="en")
    assert [c[0] for c in calls] == ["en"]


# ── The page the link opens ─────────────────────────────────────────────────

INVITE = "/api/trusted-circle/invitation/email/tok"
FAMILY = "/api/family/ok/tok"


def get(url, link, accept="en-IN"):
    app = FastAPI()
    app.include_router(tc.router, prefix="/api")
    app.include_router(fr.router, prefix="/api")
    find = AsyncMock(return_value=link)
    with patch.object(tc, "_link_by_invite_token", find), patch.object(fr, "_link_by_invite_token", find):
        return TestClient(app).get(url, headers={"accept-language": accept}).text


@pytest.mark.parametrize("url", [INVITE, FAMILY])
def test_the_page_follows_the_reader_then_the_chosen_language_then_the_browser(url):
    chosen = open_link(contact_language="te")
    assert '<html lang="te">' in get(url, chosen)
    assert '<html lang="hi">' in get(url + "?lang=hi", chosen)
    assert '<html lang="en">' in get(url + "?lang=en", chosen, accept="hi-IN")
    assert '<html lang="hi">' in get(url, open_link(), accept="hi-IN")
    assert '<html lang="en">' in get(url + "?lang=zz", open_link())
    page = get(url, chosen)
    for name in ("English", "हिन्दी", "తెలుగు"):
        assert f">{name}</a>" in page
    assert '<input type="hidden" name="lang" value="te">' in page
    assert 'name="lang"' not in get(url, open_link()), "a browser guess is not a choice"


def test_changing_the_language_keeps_the_answer_they_came_with():
    assert "?r=accept&amp;lang=te" in get(INVITE + "?r=accept", open_link())
    assert "<script" not in get(INVITE + "?r=<script>", open_link())


@pytest.mark.parametrize("url, action", [
    ("/api/trusted-circle/invitation/email/respond", "accept"), ("/api/family/ok/respond", "ok")])
@pytest.mark.parametrize("lang, saved", [("te", "te"), ("zz", None), (None, None)])
def test_the_language_they_read_in_is_saved_when_they_accept(url, action, lang, saved):
    app = FastAPI()
    app.include_router(tc.router, prefix="/api")
    app.include_router(fr.router, prefix="/api")
    find, db = AsyncMock(return_value=open_link()), fake_db()
    form = {"token": "tok", "action": action, **({"lang": lang} if lang else {})}
    with patch.object(tc, "_link_by_invite_token", find), patch.object(fr, "_link_by_invite_token", find), \
            patch.object(tc, "db", db), patch.object(fr, "db", db), \
            patch.object(tc, "_notify_owner_accepted", AsyncMock()), \
            patch.object(fr, "_notify_owner_accepted", AsyncMock()):
        page = TestClient(app).post(url, data=form, headers={"accept-language": "en"}).text
    changes = db.trusted_circle_links.update_one.await_args.args[1]["$set"]
    assert changes["status"] == "accepted"
    assert changes.get("contact_language") == saved
    assert f'<html lang="{saved or "en"}">' in page


# ── The owner changes it ────────────────────────────────────────────────────

@pytest.mark.parametrize("owner, status, lang, code", [
    ("o1", "accepted", "te", 200), ("o1", "pending", "en", 200),
    ("someone", "accepted", "te", 403), ("o1", "revoked", "te", 400), ("o1", "accepted", "kn", 200), ("o1", "accepted", "xx", 422)])
def test_only_the_owner_changes_the_language(owner, status, lang, code):
    app = FastAPI()
    app.include_router(tc.router, prefix="/api")
    app.dependency_overrides[tc.current_user] = lambda: {"id": owner}
    db = fake_db(open_link(status=status))
    with patch.object(tc, "db", db):
        res = TestClient(app).patch("/api/trusted-circle/invitations/l1/language", json={"language": lang})
    assert res.status_code == code
    assert db.trusted_circle_links.update_one.await_count == (1 if code == 200 else 0)


# ── Someone who already has an account ──────────────────────────────────────

@pytest.mark.parametrize("account, lang, code, saved", [
    ("u1", "te", 200, {"chosen_language": "te"}),
    ("u1", None, 200, {"chosen_language": None}),     # back to their own language
    (None, "te", 200, {"contact_language": "te"}),
    (None, None, 400, None)])
def test_a_choice_for_someone_with_an_account_is_kept_apart(account, lang, code, saved):
    app = FastAPI()
    app.include_router(tc.router, prefix="/api")
    app.dependency_overrides[tc.current_user] = lambda: {"id": "o1"}
    db = fake_db(open_link(status="accepted", invitee_user_id=account))
    with patch.object(tc, "db", db):
        res = TestClient(app).patch("/api/trusted-circle/invitations/l1/language", json={"language": lang})
    assert res.status_code == code
    if saved:
        assert db.trusted_circle_links.update_one.await_args.args[1] == {"$set": saved}


def test_the_owners_choice_beats_the_account_until_taken_back():
    link = {"invitee_user_id": "u1", "contact_language": "en", "chosen_language": "te"}
    assert asyncio.run(lang_text.language_of_link(fake_db(link, {"language": "hi"}), "l1")) == "te"
    assert lang_text.for_link(link)["lang"] == "te" and lang_text.push_for_link(link) == {"lang": "te"}
    link["chosen_language"] = None
    assert asyncio.run(lang_text.language_of_link(fake_db(link, {"language": "hi"}), "l1")) == "hi"
    assert lang_text.for_link(link)["lang"] is None and lang_text.push_for_link(link) == {}


def test_what_they_read_in_replaces_the_owners_choice():
    assert lang_text.read_in({"chosen_language": "te"}, "hi") == {"contact_language": "hi", "chosen_language": "hi"}
    assert lang_text.read_in({}, "hi") == {"contact_language": "hi"}
    assert lang_text.read_in({"chosen_language": "te"}, None) == {}


def test_the_alert_on_their_phone_follows_the_owners_choice(monkeypatch):
    import push
    bodies = []

    class Client:
        def __init__(self, **_kw): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *_a): return False
        async def post(self, _url, json):
            bodies.append(str(json))
            return MagicMock(status_code=200)

    db = MagicMock()
    db.push_devices.find.return_value.to_list = AsyncMock(
        return_value=[{"user_id": "u1", "token": "t", "platform": "android"}])
    for name, value in {
        "_db": lambda: db, "_ensure_indexes": AsyncMock(), "_access_token": AsyncMock(return_value="x"),
        "_project_id": lambda: "p", "push_configured": lambda: True,
        "split_recipients": lambda _c, people: (people, []),
    }.items():
        monkeypatch.setattr(push, name, value)
    monkeypatch.setattr(push.httpx, "AsyncClient", Client)
    monkeypatch.setattr("services.inbox.record", AsyncMock())
    monkeypatch.setattr(lang_text, "languages_of", AsyncMock(return_value={"u1": "hi"}))
    data = {"title": "Trusted Circle invitation", "message": "Asha wants to add you to their Trusted Circle"}
    asyncio.run(push.send_push(["u1"], data))
    asyncio.run(push.send_push(["u1"], data, lang="te"))
    assert any("\u0900" <= ch <= "\u0963" for ch in bodies[0])
    assert any("\u0c00" <= ch <= "\u0c7f" for ch in bodies[1])
