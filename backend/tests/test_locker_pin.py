"""
test_locker_pin.py
Evidence locker forgot-PIN code (16 Dec 2026): a 6-digit code goes to email
+ WhatsApp, the right code works once, wrong codes run out, sends are spaced.
Runs against a real local MongoDB (skipped when none); sending is mocked.
"""
import os
import re
import sys
import uuid
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from fastapi import HTTPException

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from motor.motor_asyncio import AsyncIOMotorClient

import api.locker_pin_router as lp

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
USER = {"id": "u-locker", "name": "Priya", "email": "priya@example.com", "phone": "9876543210"}


@pytest_asyncio.fixture
async def env():
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    db = client[f"dhara_test_lockerpin_{uuid.uuid4().hex[:8]}"]
    sent = {"email": [], "wa": []}

    async def fake_email(*, to, subject, html, channel=None):
        sent["email"].append((to, subject, html))

    async def fake_wa(**kw):
        sent["wa"].append(kw)
        return {"status": "sent"}

    with patch.object(lp, "db", db), \
         patch("mailer.send_email", AsyncMock(side_effect=fake_email)), \
         patch("services.whatsapp.send_template", AsyncMock(side_effect=fake_wa)):
        yield db, sent
    await client.drop_database(db.name)
    client.close()


def _code(sent) -> str:
    return re.search(r">(\d{6})<", sent["email"][-1][2]).group(1)


@pytest.mark.asyncio
async def test_code_by_email_and_whatsapp_works_once(env):
    db, sent = env
    out = await lp.reset_request(USER)
    assert out["channels"] == {"email": True, "whatsapp": True}
    assert sent["email"][-1][1] == "Your DHARA code"
    code = _code(sent)
    assert sent["wa"][-1]["template"] == "dhara_pin_code"
    assert sent["wa"][-1]["params"] == [code] and sent["wa"][-1]["button_params"] == [code]
    with pytest.raises(HTTPException) as e:
        await lp.reset_verify(lp.CodeIn(code="000000" if code != "000000" else "111111"), USER)
    assert e.value.status_code == 400
    assert (await lp.reset_verify(lp.CodeIn(code=code), USER)) == {"ok": True}
    with pytest.raises(HTTPException):
        await lp.reset_verify(lp.CodeIn(code=code), USER)   # used once


@pytest.mark.asyncio
async def test_wrong_codes_run_out_and_sends_are_spaced(env):
    db, sent = env
    await lp.reset_request(USER)
    code = _code(sent)
    bad = "000000" if code != "000000" else "111111"
    for _ in range(lp.CODE_MAX_ATTEMPTS):
        with pytest.raises(HTTPException):
            await lp.reset_verify(lp.CodeIn(code=bad), USER)
    with pytest.raises(HTTPException) as e:
        await lp.reset_verify(lp.CodeIn(code=code), USER)
    assert e.value.status_code == 429
    with pytest.raises(HTTPException) as e:
        await lp.reset_request(USER)                        # 60 s gap
    assert e.value.status_code == 429


@pytest.mark.asyncio
async def test_guest_refused(env):
    with pytest.raises(HTTPException) as e:
        await lp.reset_request({"id": "g1", "is_guest": True, "email": "x@y.z"})
    assert e.value.status_code == 400
