"""12 Dec 2026 (Callistus): a new email + password account confirms its email
with a 6-digit code before it gets a session. No database needed: a small
in-memory stand-in for the collections the flow touches.
"""
import os
import sys
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("JWT_SECRET", "unit-test-only-secret-0123456789abcdef")
os.environ["FIREBASE_PROJECT_ID"] = "unit-test-project"   # same as the other Firebase tests

import api.firebase_auth_router as far  # noqa: E402
from services import email_code as ec  # noqa: E402
import services.outbound_guard as og  # noqa: E402


class _Coll:
    def __init__(self):
        self.docs = []

    def _match(self, d, f):
        return all(d.get(k) == v for k, v in f.items())

    async def find_one(self, f, proj=None):
        for d in self.docs:
            if self._match(d, f):
                return dict(d)
        return None

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    async def update_one(self, f, upd, upsert=False):
        for d in self.docs:
            if self._match(d, f):
                d.update(upd.get("$set", {}))
                for k, v in upd.get("$inc", {}).items():
                    d[k] = d.get(k, 0) + v
                return
        if upsert:
            self.docs.append({**f, **upd.get("$set", {})})

    async def delete_one(self, f):
        self.docs = [d for d in self.docs if not self._match(d, f)]


class _DB:
    def __init__(self):
        self.users = _Coll()
        self.terms_acknowledgements = _Coll()
        self.email_verification_codes = _Coll()

    def __getitem__(self, name):
        return getattr(self, name)


@pytest.fixture
def env(monkeypatch):
    db = _DB()
    sent = []

    async def fake_send(*, to, subject, html, channel=None):
        sent.append({"to": to, "subject": subject, "channel": channel})
        return "id"

    monkeypatch.setattr(far, "db", db)
    monkeypatch.setattr(ec, "send_email", fake_send)
    monkeypatch.setattr(ec, "check_and_record_send", AsyncMock(return_value=None))
    monkeypatch.setattr(ec, "clear_sends", AsyncMock())
    monkeypatch.setattr(ec, "hash_pw", lambda c: "h:" + c)
    monkeypatch.setattr(ec, "check_pw", lambda c, h: h == "h:" + c)
    monkeypatch.setattr(ec, "code_check_enabled", lambda: True)
    monkeypatch.setattr(ec, "make_code", lambda: "123456")
    monkeypatch.setattr(ec, "mark_firebase_verified", AsyncMock(return_value=True))
    monkeypatch.setattr(far, "link_pending_invites", AsyncMock())
    return db, sent


CLAIMS = {"sub": "fb1", "email": "Nila@Example.com", "email_verified": False,
          "firebase": {"sign_in_provider": "password"}}
BODY = far.FirebaseSignInIn(id_token="x" * 30, name="Nila", phone="9876543210",
                            terms_accepted=True)


async def _signup(claims=CLAIMS):
    return await far.session_from_claims(dict(claims), BODY)


@pytest.mark.asyncio
async def test_new_account_gets_code_not_session(env):
    db, sent = env
    with pytest.raises(HTTPException) as e:
        await _signup()
    assert e.value.status_code == 403
    assert e.value.detail["code"] == "email_code_required"
    assert e.value.detail["email_hint"] == "n•••@example.com"
    user = db.users.docs[0]
    assert user["email_verified"] is False
    assert sent[0]["to"] == "nila@example.com"
    assert sent[0]["channel"] == og.SIGNUP_CODE_EMAIL
    assert "123456" in sent[0]["subject"]
    far.link_pending_invites.assert_not_awaited()


@pytest.mark.asyncio
async def test_right_code_gives_session(env, monkeypatch):
    db, _ = env
    with pytest.raises(HTTPException):
        await _signup()
    monkeypatch.setattr(far, "_user_for_token", AsyncMock(return_value=dict(db.users.docs[0])))
    out = await far.verify_email_code(far.EmailCodeVerifyIn(id_token="x" * 30, code="123456"))
    assert out["token"] and out["is_new"] is True
    assert db.users.docs[0]["email_verified"] is True
    assert db.email_verification_codes.docs == []
    far.link_pending_invites.assert_awaited_once()


@pytest.mark.asyncio
async def test_wrong_code_counts_and_locks(env, monkeypatch):
    db, _ = env
    with pytest.raises(HTTPException):
        await _signup()
    monkeypatch.setattr(far, "_user_for_token", AsyncMock(return_value=dict(db.users.docs[0])))
    for _ in range(ec.CODE_MAX_ATTEMPTS):
        with pytest.raises(HTTPException) as e:
            await far.verify_email_code(far.EmailCodeVerifyIn(id_token="x" * 30, code="000000"))
        assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        await far.verify_email_code(far.EmailCodeVerifyIn(id_token="x" * 30, code="123456"))
    assert e.value.status_code == 429
    assert db.users.docs[0]["email_verified"] is False


@pytest.mark.asyncio
async def test_sign_in_before_code_asks_again(env):
    db, sent = env
    with pytest.raises(HTTPException):
        await _signup()
    with pytest.raises(HTTPException) as e:
        await _signup()          # same Firebase user signs in again
    assert e.value.detail["code"] == "email_code_required"
    assert len(sent) == 2


@pytest.mark.asyncio
async def test_google_verified_needs_no_code(env):
    db, sent = env
    out = await _signup({**CLAIMS, "email_verified": True,
                         "firebase": {"sign_in_provider": "google.com"}})
    assert out["token"] and sent == []
    assert db.users.docs[0]["email_verified"] is True


@pytest.mark.asyncio
async def test_old_accounts_are_not_asked(env):
    db, sent = env
    db.users.docs.append({"id": "old", "email": "nila@example.com", "name": "Nila",
                          "firebase_uid": "fb1"})
    out = await _signup()
    assert out["token"] and sent == []


@pytest.mark.asyncio
async def test_no_email_service_keeps_old_behaviour(env, monkeypatch):
    db, sent = env
    monkeypatch.setattr(ec, "code_check_enabled", lambda: False)
    out = await _signup()
    assert out["token"] and sent == []
    assert "email_verified" not in db.users.docs[0]


def test_code_email_is_live_on_preview_profile():
    assert og._POLICY["push_only"][og.SIGNUP_CODE_EMAIL] == og.LIVE
    assert og._POLICY["internal_qa"][og.SIGNUP_CODE_EMAIL] == og.SIMULATE
