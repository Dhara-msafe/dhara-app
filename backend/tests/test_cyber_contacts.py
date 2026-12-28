"""Cyber fraud: one state at a time, and hand-corrected records survive a restart."""
import asyncio
import os
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

mm = pytest.importorskip("mongomock_motor")
for k, v in dict(MONGO_URL="mongodb://localhost:1", DB_NAME="dhara_qa_cyber", JWT_SECRET="test-secret-cyber-contacts",
                 OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)

from api import cyber_router as C  # noqa: E402
from states import STATE_BY_CODE  # noqa: E402


@pytest.fixture()
def api(monkeypatch):
    db = mm.AsyncMongoMockClient()["t"]
    monkeypatch.setattr(C, "db", db)
    C._memory.clear()
    asyncio.run(C.seed_cyber_contacts())
    app = FastAPI()
    app.include_router(C.router, prefix="/api")
    client = TestClient(app)
    client.db = db
    return client


def test_every_state_in_the_app_has_a_contact():
    records = C.seed_records()
    assert {r["_id"] for r in records} == set(STATE_BY_CODE)
    for r in records:
        for address in filter(None, (r["email"], r["grievance_email"])):
            assert re.fullmatch(r"[a-z0-9][a-z0-9.\-]*[a-z0-9]@([a-z0-9\-]+\.)*(gov|nic)\.in", address), r
        assert r["email"] and r["email"] != r["grievance_email"]
        if r["_id"] == "JK":
            assert r["phone"] is None
        else:
            digits = r["phone"].replace("-", "")
            assert len(digits) == (11 if digits[0] == "0" else 10), r


def test_only_the_asked_state_is_sent(api):
    r = api.get("/api/cyber/contacts/tg")
    assert r.status_code == 200
    assert r.json()["state_name"] == "Telangana"
    assert r.json()["phone"] == "040-29320049"
    assert r.json()["checked_on"] == "2026-12-26"
    assert "8712" not in r.text and "appolice" not in r.text
    assert "max-age" in r.headers["cache-control"]
    assert api.get("/api/cyber/contacts/XX").status_code == 404


def test_a_newer_record_in_the_database_is_kept(api):
    async def go():
        await api.db.cyber_state_contacts.update_one({"_id": "TG"}, {"$set": {"phone": "1", "checked_on": "2027-02-01"}})
        await api.db.cyber_state_contacts.update_one({"_id": "AP"}, {"$set": {"phone": "2", "checked_on": "2025-01-01"}})
        await C.seed_cyber_contacts()
        return await api.db.cyber_state_contacts.count_documents({})
    assert asyncio.run(go()) == len(STATE_BY_CODE)
    assert api.get("/api/cyber/contacts/TG").json()["phone"] == "1"
    assert api.get("/api/cyber/contacts/AP").json()["phone"] == "0863-2340559"
