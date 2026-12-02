"""
test_fcm_push.py — push.py talks to Firebase Cloud Messaging directly.

Isolated: no network, no database. FCM, the token store and the outbound
policy are faked.
"""
import json
import os
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import push


def _resp(status, body=None):
    r = MagicMock()
    r.status_code = status
    r.json = lambda: body or {}
    return r


class _Cur:
    def __init__(self, docs):
        self.docs = docs

    async def to_list(self, _n):
        return self.docs


class _Coll:
    def __init__(self, docs=None):
        self.docs = docs or []
        self.deleted = []

    def find(self, *a, **k):
        return _Cur(self.docs)

    async def create_index(self, *a, **k):
        return None

    async def delete_many(self, q):
        self.deleted.append(q)

    async def delete_one(self, q):
        self.deleted.append(q)

    async def insert_one(self, doc):
        return None


def _db(devices):
    db = MagicMock()
    db.push_devices = _Coll(devices)
    db.push_sent = _Coll()
    return db


@pytest.fixture
def live(monkeypatch):
    monkeypatch.setattr(push, "split_recipients", lambda ch, r: (list(r), []))
    monkeypatch.setattr(push, "push_configured", lambda: True)
    monkeypatch.setattr(push, "_project_id", lambda: "askdhara-test")
    monkeypatch.setattr(push, "_access_token", AsyncMock(return_value="at"))


def test_message_shape_is_fcm_v1():
    m = push._build_message("tok", {"title": "Safety alert", "message": "Open DHARA",
                                    "action_url": "/alerts/1", "n": 3})["message"]
    assert m["token"] == "tok"
    assert m["notification"] == {"title": "Safety alert", "body": "Open DHARA"}
    assert m["android"]["priority"] == "HIGH"
    assert m["android"]["notification"]["channel_id"] == "default"
    assert all(isinstance(v, str) for v in m["data"].values()), "FCM data values must be strings"
    assert m["data"]["n"] == "3"


def test_dead_token_detection():
    assert push._is_dead_token(_resp(404))
    assert push._is_dead_token(_resp(400, {"error": {"details": [{"errorCode": "UNREGISTERED"}]}}))
    assert not push._is_dead_token(_resp(500))
    assert not push._is_dead_token(_resp(400, {"error": {"message": "bad payload"}}))


def test_service_account_accepts_raw_and_base64(monkeypatch):
    import base64
    info = {"type": "service_account", "private_key": "k", "project_id": "p1"}
    monkeypatch.delenv("FCM_PROJECT_ID", raising=False)
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "sign-in-project")  # must be ignored
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_JSON", json.dumps(info))
    assert push._project_id() == "p1"
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_JSON", base64.b64encode(json.dumps(info).encode()).decode())
    assert push._project_id() == "p1"
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_JSON", "not json")
    assert push.push_configured() is False


@pytest.mark.asyncio
async def test_sends_to_android_only_and_drops_dead_tokens(live, monkeypatch):
    db = _db([
        {"token": "good", "platform": "android"},
        {"token": "dead", "platform": "android"},
        {"token": "apns", "platform": "ios"},
    ])
    monkeypatch.setattr(push, "_db", lambda: db)

    async def fake_post(self, url, json):
        assert "askdhara-test" in url
        return _resp(200) if json["message"]["token"] == "good" else _resp(404)

    with patch.object(push.httpx.AsyncClient, "post", new=fake_post):
        await push.send_push(["u1"], {"title": "t", "message": "m"})
    assert {"token": {"$in": ["dead"]}} in db.push_devices.deleted


@pytest.mark.asyncio
async def test_unconfigured_raises_so_callers_log_it(monkeypatch):
    monkeypatch.setattr(push, "split_recipients", lambda ch, r: (list(r), []))
    monkeypatch.delenv("FIREBASE_SERVICE_ACCOUNT_JSON", raising=False)
    with pytest.raises(RuntimeError):
        await push.send_push(["u1"], {"title": "t", "message": "m"})
