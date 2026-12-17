"""17 Dec 2026 (Callistus): app users in a trusted circle get WhatsApp too,
after a yes on the accept screen, with a switch to turn it off."""
import os
import sys
import uuid

import pytest
import pytest_asyncio
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MONGO_URL = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")


@pytest_asyncio.fixture
async def env():
    import api.trusted_circle_router as tc
    client = AsyncIOMotorClient(MONGO_URL, serverSelectionTimeoutMS=2000)
    db = client[f"dhara_test_wae_{uuid.uuid4().hex[:8]}"]
    with patch.object(tc, "db", db), patch.object(tc, "_notify_owner_accepted", AsyncMock()):
        yield db, tc
    await client.drop_database(db.name)
    client.close()


def _link(i, **kw):
    return {"id": f"L{i}", "owner_id": "owner", "invitee_user_id": "me", "status": "pending",
            "contact_phone": kw.pop("contact_phone", "98765 43210"), "created_at": "2026-12-17T00:00:00+00:00",
            "permissions": {}, **kw}


ME = {"id": "me", "name": "Asha"}


@pytest.mark.asyncio
async def test_accept_with_whatsapp_on_by_default(env):
    db, tc = env
    await db.trusted_circle_links.insert_one(_link(1))
    out = await tc.respond("L1", tc.RespondIn(action="accept"), ME)
    assert out["whatsapp_on"] is True
    link = await db.trusted_circle_links.find_one({"id": "L1"})
    assert link["whatsapp_consent_at"] and link["contact_phone_e164"] == "+919876543210"
    assert tc._public_link(link)["whatsapp_on"] is True


@pytest.mark.asyncio
async def test_accept_without_whatsapp_and_own_number_fallback(env):
    db, tc = env
    await db.trusted_circle_links.insert_one(_link(1))
    out = await tc.respond("L1", tc.RespondIn(action="accept", whatsapp=False), ME)
    assert out["whatsapp_on"] is False
    assert not (await db.trusted_circle_links.find_one({"id": "L1"})).get("whatsapp_consent_at")
    # No number typed by the owner: their own account number is used.
    await db.users.insert_one({"id": "me", "phone": "9123456780"})
    await db.trusted_circle_links.insert_one(_link(2, contact_phone="", status="accepted"))
    out = await tc.set_whatsapp("L2", tc.WhatsAppIn(on=True), ME)
    assert out["whatsapp_on"] is True
    assert (await db.trusted_circle_links.find_one({"id": "L2"}))["contact_phone_e164"] == "+919123456780"
    out = await tc.set_whatsapp("L2", tc.WhatsAppIn(on=False), ME)
    assert not (await db.trusted_circle_links.find_one({"id": "L2"})).get("whatsapp_consent_at")


@pytest.mark.asyncio
async def test_switch_guards(env):
    db, tc = env
    await db.trusted_circle_links.insert_one(_link(1))                         # still pending
    with pytest.raises(HTTPException) as e:
        await tc.set_whatsapp("L1", tc.WhatsAppIn(on=True), ME)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        await tc.set_whatsapp("L1", tc.WhatsAppIn(on=True), {"id": "someone-else"})
    assert e.value.status_code == 403
    await db.trusted_circle_links.insert_one(_link(2, contact_phone="", status="accepted"))
    with pytest.raises(HTTPException) as e:                                   # no number anywhere
        await tc.set_whatsapp("L2", tc.WhatsAppIn(on=True), ME)
    assert e.value.status_code == 400
