"""Firebase sign-in bridge — decision rules and route behaviour (no network, no DB)."""
import os, sys, asyncio, importlib
import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27999/?serverSelectionTimeoutMS=500")
os.environ.setdefault("DB_NAME", "dhara_qa_firebase_bridge")
os.environ.setdefault("JWT_SECRET", "unit-test-only-secret-0123456789abcdef")
os.environ.setdefault("OUTBOUND_MODE", "simulate")
os.environ.setdefault("DEPLOYMENT_ENV", "preview")
os.environ["FIREBASE_PROJECT_ID"] = "unit-test-project"
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

fa = importlib.import_module("api.firebase_auth_router")
from fastapi import HTTPException


def test_decision_rules():
    d = fa.link_decision
    assert d(None, {"sub": "u1"}) == "create"
    assert d({"id": "a"}, {"sub": "u1", "email_verified": True}) == "link"
    # Existing account + unverified Firebase email must NOT get in (takeover guard).
    assert d({"id": "a"}, {"sub": "u1", "email_verified": False}) == "verify_first"
    assert d({"id": "a"}, {"sub": "u1"}) == "verify_first"
    assert d({"id": "a"}, {"sub": "u1", "email_verified": "true"}) == "verify_first"
    assert d({"id": "a", "firebase_uid": "u1"}, {"sub": "u1"}) == "login"
    assert d({"id": "a", "firebase_uid": "u1"}, {"sub": "u1", "email_verified": False}) == "login"
    assert d({"id": "a", "firebase_uid": "u1"}, {"sub": "OTHER", "email_verified": True}) == "mismatch"


class _Coll:
    def __init__(self, docs=None): self.docs = list(docs or []); self.updates = []
    async def find_one(self, q, proj=None):
        for x in self.docs:
            if all(x.get(k) == v for k, v in q.items()): return dict(x)
        return None
    async def insert_one(self, doc): self.docs.append(dict(doc))
    async def update_one(self, q, upd): self.updates.append((q, upd))

class _DB:
    def __init__(self, users=None):
        self.users = _Coll(users); self.terms_acknowledgements = _Coll()


def _run(monkeypatch, claims, users=None, _auth=None, **body):
    db = _DB(users)
    monkeypatch.setattr(fa, "db", db)
    monkeypatch.setattr(fa, "FIREBASE_PROJECT_ID", "unit-test-project")
    monkeypatch.setattr(fa, "_verify_sync", lambda tok: claims if claims else (_ for _ in ()).throw(ValueError("bad")))
    async def _noop(*a, **k): return None
    monkeypatch.setattr(fa, "link_pending_invites", _noop)
    req = fa.FirebaseSignInIn(id_token="x" * 40, **body)
    return asyncio.run(fa.firebase_sign_in(req, authorization=_auth)), db


EXISTING = {"id": "old-1", "email": "a@b.co", "name": "A", "phone": "", "token_version": 3}

def test_bad_token_is_401(monkeypatch):
    with pytest.raises(HTTPException) as e: _run(monkeypatch, None)
    assert e.value.status_code == 401

def test_off_when_not_configured(monkeypatch):
    monkeypatch.setattr(fa, "FIREBASE_PROJECT_ID", "")
    with pytest.raises(HTTPException) as e:
        asyncio.run(fa.firebase_sign_in(fa.FirebaseSignInIn(id_token="x" * 40), authorization=None))
    assert e.value.status_code == 503

def test_existing_unverified_is_refused(monkeypatch):
    with pytest.raises(HTTPException) as e:
        _run(monkeypatch, {"sub": "fb1", "email": "A@B.co", "email_verified": False}, [EXISTING])
    assert e.value.status_code == 403

def test_existing_verified_links_and_keeps_account(monkeypatch):
    out, db = _run(monkeypatch, {"sub": "fb1", "email": "A@B.co", "email_verified": True}, [EXISTING])
    assert out["user"]["id"] == "old-1" and out["is_new"] is False
    assert db.users.updates and db.users.updates[0][1]["$set"]["firebase_uid"] == "fb1"

def test_linked_to_other_uid_is_refused(monkeypatch):
    with pytest.raises(HTTPException) as e:
        _run(monkeypatch, {"sub": "fbX", "email": "a@b.co", "email_verified": True}, [{**EXISTING, "firebase_uid": "fb1"}])
    assert e.value.status_code == 401

def test_new_user_needs_terms(monkeypatch):
    with pytest.raises(HTTPException) as e:
        _run(monkeypatch, {"sub": "fb9", "email": "new@b.co"})
    assert e.value.status_code == 400

def test_new_user_created(monkeypatch):
    out, db = _run(monkeypatch, {"sub": "fb9", "email": "New@B.co", "firebase": {"sign_in_provider": "password"}},
                   name="New Person", phone="9999999999", state="KA", terms_accepted=True)
    assert out["is_new"] is True and out["user"]["email"] == "new@b.co"
    saved = db.users.docs[0]
    assert saved["firebase_uid"] == "fb9" and saved["auth_provider"] == "password" and "password_hash" not in saved
    assert len(db.terms_acknowledgements.docs) == 1

def test_no_email_is_401(monkeypatch):
    with pytest.raises(HTTPException) as e: _run(monkeypatch, {"sub": "fb9"})
    assert e.value.status_code == 401


def _session(uid, tv=0):
    return "Bearer " + fa.make_token(uid, tv)

def test_session_for_same_account_links_unverified(monkeypatch):
    out, db = _run(monkeypatch, {"sub": "fb1", "email": "a@b.co", "email_verified": False}, [EXISTING],
                   _auth=_session("old-1", 3))
    assert out["user"]["id"] == "old-1"
    assert db.users.updates[0][1]["$set"]["firebase_uid"] == "fb1"

def test_session_for_other_account_does_not_link(monkeypatch):
    with pytest.raises(HTTPException) as e:
        _run(monkeypatch, {"sub": "fb1", "email": "a@b.co", "email_verified": False}, [EXISTING],
             _auth=_session("someone-else", 3))
    assert e.value.status_code == 403

def test_stale_session_does_not_link(monkeypatch):
    # token_version 2 is older than the account's 3 (after "log out everywhere").
    with pytest.raises(HTTPException) as e:
        _run(monkeypatch, {"sub": "fb1", "email": "a@b.co", "email_verified": False}, [EXISTING],
             _auth=_session("old-1", 2))
    assert e.value.status_code == 403

def test_garbage_session_does_not_link(monkeypatch):
    for bad in ("Bearer not.a.jwt", "Basic abc", "Bearer ", "x"):
        with pytest.raises(HTTPException) as e:
            _run(monkeypatch, {"sub": "fb1", "email": "a@b.co", "email_verified": False}, [EXISTING], _auth=bad)
        assert e.value.status_code == 403
