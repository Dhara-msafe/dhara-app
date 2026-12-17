"""
test_shield_pin.py
Women's Shield PIN (16 Dec 2026): set once, verify with waiting after 5
wrong tries, change with the current PIN, and reset by a code sent to email
+ WhatsApp. Runs against a real local MongoDB (skipped when none); email and
WhatsApp sending are replaced by mocks, so nothing leaves the machine.
"""
import os
import sys
import uuid
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from fastapi import HTTPException

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from motor.motor_asyncio import AsyncIOMotorClient

import api.shield_pin_router as sp

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
USER = {"id": "u-pin", "name": "Priya", "email": "priya@example.com", "phone": "9876543210"}


@pytest_asyncio.fixture
async def env():
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    db = client[f"dhara_test_shieldpin_{uuid.uuid4().hex[:8]}"]
    sent = {"email": [], "wa": []}

    async def fake_email(*, to, subject, html, channel=None):
        sent["email"].append((to, subject, html))

    async def fake_wa(**kw):
        sent["wa"].append(kw)
        return {"status": "sent"}

    with patch.object(sp, "db", db), \
         patch("mailer.send_email", AsyncMock(side_effect=fake_email)), \
         patch("services.whatsapp.send_template", AsyncMock(side_effect=fake_wa)):
        yield db, sent
    await client.drop_database(db.name)
    client.close()


def _code_from(sent) -> str:
    import re
    html = sent["email"][-1][2]
    return re.search(r">(\d{6})<", html).group(1)


@pytest.mark.asyncio
async def test_set_verify_and_wait(env):
    db, _ = env
    st = await sp.status(USER)
    assert st["has_pin"] is False
    assert st["email_hint"].startswith("p") and "@example.com" in st["email_hint"]
    assert st["whatsapp_hint"].endswith("3210")

    with pytest.raises(HTTPException) as e:
        await sp.set_pin(sp.PinIn(pin="12a4"), USER)
    assert e.value.status_code == 400

    assert (await sp.set_pin(sp.PinIn(pin="2580"), USER))["ok"]
    rec = await db.shield_pins.find_one({"user_id": USER["id"]})
    assert rec["pin_hash"] != "2580"            # stored scrambled
    with pytest.raises(HTTPException) as e:     # never overwritten by /set
        await sp.set_pin(sp.PinIn(pin="1111"), USER)
    assert e.value.status_code == 409

    assert (await sp.verify(sp.PinIn(pin="2580"), USER))["ok"]
    for i in range(4):
        with pytest.raises(HTTPException) as e:
            await sp.verify(sp.PinIn(pin="0000"), USER)
        assert e.value.status_code == 400
        assert e.value.detail["tries_left"] == 4 - i
    with pytest.raises(HTTPException) as e:     # 5th wrong: wait 30 s
        await sp.verify(sp.PinIn(pin="0000"), USER)
    assert e.value.status_code == 429 and e.value.detail["wait_seconds"] == 30
    with pytest.raises(HTTPException) as e:     # even the right PIN waits
        await sp.verify(sp.PinIn(pin="2580"), USER)
    assert e.value.status_code == 429


@pytest.mark.asyncio
async def test_change_needs_current_pin(env):
    _, sent = env
    await sp.set_pin(sp.PinIn(pin="2580"), USER)
    with pytest.raises(HTTPException):
        await sp.change(sp.ChangeIn(current_pin="1111", new_pin="3690"), USER)
    assert (await sp.change(sp.ChangeIn(current_pin="2580", new_pin="3690"), USER))["ok"]
    assert (await sp.verify(sp.PinIn(pin="3690"), USER))["ok"]
    assert sent["email"][-1][1] == "Your DHARA PIN was changed"


@pytest.mark.asyncio
async def test_reset_by_code_email_and_whatsapp(env):
    db, sent = env
    await sp.set_pin(sp.PinIn(pin="2580"), USER)
    res = await sp.reset_request(USER)
    assert res["channels"] == {"email": True, "whatsapp": True}
    assert sent["email"][-1][1] == "Your DHARA code"    # plain subject
    wa = sent["wa"][-1]
    code = _code_from(sent)
    assert wa["template"] == "dhara_pin_code" and wa["params"] == [code] and wa["button_params"] == [code]

    with pytest.raises(HTTPException):
        await sp.reset_verify(sp.CodeIn(code="000000" if code != "000000" else "111111"), USER)
    tok = (await sp.reset_verify(sp.CodeIn(code=code), USER))["reset_token"]
    with pytest.raises(HTTPException):          # the code works once
        await sp.reset_verify(sp.CodeIn(code=code), USER)
    with pytest.raises(HTTPException):
        await sp.reset_complete(sp.ResetCompleteIn(reset_token="nope", new_pin="4711"), USER)
    assert (await sp.reset_complete(sp.ResetCompleteIn(reset_token=tok, new_pin="4711"), USER))["ok"]
    assert (await sp.verify(sp.PinIn(pin="4711"), USER))["ok"]
    assert await db.shield_pin_codes.count_documents({"user_id": USER["id"]}) == 0


@pytest.mark.asyncio
async def test_reset_resets_waiting_and_send_gap(env):
    _, _ = env
    await sp.set_pin(sp.PinIn(pin="2580"), USER)
    for _ in range(5):
        with pytest.raises(HTTPException):
            await sp.verify(sp.PinIn(pin="0000"), USER)
    await sp.reset_request(USER)
    with pytest.raises(HTTPException) as e:     # second send inside 60 s
        await sp.reset_request(USER)
    assert e.value.status_code == 429


@pytest.mark.asyncio
async def test_guest_cannot_reset(env):
    with pytest.raises(HTTPException) as e:
        await sp.reset_request({"id": "g1", "is_guest": True})
    assert e.value.status_code == 400
