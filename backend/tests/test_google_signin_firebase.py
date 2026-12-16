"""Continue with Google through Firebase (server-side flow). No network, no DB."""
import asyncio
import importlib
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27999/?serverSelectionTimeoutMS=500")
os.environ.setdefault("DB_NAME", "dhara_qa_google_signin")
os.environ.setdefault("JWT_SECRET", "unit-test-only-secret-0123456789abcdef")
os.environ.setdefault("OUTBOUND_MODE", "simulate")
os.environ.setdefault("DEPLOYMENT_ENV", "preview")
os.environ["FIREBASE_PROJECT_ID"] = "unit-test-project"
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

gs = importlib.import_module("api.google_signin_router")
fa = importlib.import_module("api.firebase_auth_router")
from fastapi import HTTPException


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_ID", "cid.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", "csecret")
    monkeypatch.setenv("FIREBASE_WEB_API_KEY", "AIzaTest")
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.dhara.test")


def test_return_url_only_back_to_our_app(configured):
    ok = gs.return_url_allowed
    assert ok("dhara://login")
    assert ok("msafelegalaid://login")
    assert ok("exp://192.168.1.5:8081/--/login")
    assert ok("https://api.dhara.test/")
    assert ok("http://localhost:8081/")
    assert not ok("https://evil.example/")
    assert not ok("javascript:alert(1)")
    assert not ok("http://api.dhara.test/")  # not https
    assert not ok("")


def test_not_configured_is_503(monkeypatch):
    for k in ("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "FIREBASE_WEB_API_KEY", "PUBLIC_BASE_URL"):
        monkeypatch.delenv(k, raising=False)
    with pytest.raises(HTTPException) as e:
        asyncio.run(gs.google_start("dhara://login"))
    assert e.value.status_code == 503


def test_start_redirects_to_google(configured):
    r = asyncio.run(gs.google_start("dhara://login"))
    loc = urlparse(r.headers["location"])
    q = parse_qs(loc.query)
    assert loc.netloc == "accounts.google.com"
    assert q["client_id"] == ["cid.apps.googleusercontent.com"]
    assert q["redirect_uri"] == ["https://api.dhara.test/api/auth/google/callback"]
    assert q["scope"] == ["openid email profile"]
    assert gs.read_state(q["state"][0]) == "dhara://login"
    with pytest.raises(HTTPException) as e:
        asyncio.run(gs.google_start("https://evil.example/"))
    assert e.value.status_code == 400


def test_state_is_signed_and_expires(configured):
    assert gs.read_state("garbage") is None
    old = gs.make_state("dhara://login", now=time.time() - 3600)
    assert gs.read_state(old) is None


class _Handoff:
    def __init__(self):
        self.docs = []
    async def create_index(self, *a, **k):
        return None
    async def insert_one(self, d):
        self.docs.append(dict(d))
    async def find_one_and_delete(self, q):
        for i, d in enumerate(self.docs):
            if d["code_hash"] == q["code_hash"]:
                return self.docs.pop(i)
        return None


class _DB:
    def __init__(self):
        self.google_handoff = _Handoff()


def _fake_flow(monkeypatch, session=None, fail=None):
    db = _DB()
    monkeypatch.setattr(gs, "db", db)

    async def g(code):
        if fail == "google":
            raise RuntimeError("boom")
        return "google-id-token"

    async def f(tok):
        assert tok == "google-id-token"
        return "firebase-id-token-xxxxxxxxxxxxxxxx"

    monkeypatch.setattr(gs, "_google_id_token", g)
    monkeypatch.setattr(gs, "_firebase_id_token", f)
    monkeypatch.setattr(fa, "_verify_sync", lambda t: {"sub": "fb1", "email": "a@b.in", "email_verified": True})

    async def sess(claims, body, auth, source="firebase"):
        assert source == "google" and body.terms_accepted is True
        if fail == "account":
            raise HTTPException(401, "Sign-in could not be verified. Please sign in again.")
        return session or {"token": "T", "user": {"id": "u1"}, "is_new": True}

    monkeypatch.setattr(fa, "session_from_claims", sess)
    return db


def test_callback_hands_back_a_one_time_code_not_the_token(configured, monkeypatch):
    db = _fake_flow(monkeypatch)
    state = gs.make_state("dhara://login")
    r = asyncio.run(gs.google_callback(code="abc", state=state))
    loc = r.headers["location"]
    assert loc.startswith("dhara://login?") and "google_code=" in loc and "T" not in parse_qs(urlparse(loc).query).values()
    code = parse_qs(urlparse(loc).query)["google_code"][0]
    assert len(db.google_handoff.docs) == 1 and code not in str(db.google_handoff.docs)  # only the hash is stored
    out = asyncio.run(gs.google_finish(gs.GoogleFinishIn(code=code)))
    assert out == {"token": "T", "user": {"id": "u1"}, "is_new": True}
    with pytest.raises(HTTPException):  # single use
        asyncio.run(gs.google_finish(gs.GoogleFinishIn(code=code)))


def test_expired_code_is_refused(configured, monkeypatch):
    db = _fake_flow(monkeypatch)
    code = asyncio.run(gs._store_handoff({"token": "T"}))
    db.google_handoff.docs[0]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    with pytest.raises(HTTPException) as e:
        asyncio.run(gs.google_finish(gs.GoogleFinishIn(code=code)))
    assert e.value.status_code == 401


def test_cancel_and_errors_go_back_to_the_app(configured, monkeypatch):
    _fake_flow(monkeypatch, fail="google")
    state = gs.make_state("dhara://login")
    r = asyncio.run(gs.google_callback(code="", state=state, error="access_denied"))
    assert "google_error=cancelled" in r.headers["location"]
    r = asyncio.run(gs.google_callback(code="abc", state=state))
    assert "google_error=" in r.headers["location"] and "google_code" not in r.headers["location"]
    _fake_flow(monkeypatch, fail="account")
    r = asyncio.run(gs.google_callback(code="abc", state=state))
    assert "google_error=Sign-in+could+not+be+verified" in r.headers["location"]


def test_bad_state_is_400(configured):
    with pytest.raises(HTTPException) as e:
        asyncio.run(gs.google_callback(code="abc", state="nope"))
    assert e.value.status_code == 400


def test_routes_registered():
    from server import app
    paths = {getattr(r, "path", "") for r in app.routes}
    for p in ("/api/auth/google/start", "/api/auth/google/callback", "/api/auth/google/finish"):
        assert p in paths, p
