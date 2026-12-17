"""17 Dec 2026 (Callistus): everyone in a trusted circle gets the app
notification AND WhatsApp, always. No switches: accepting is the yes.
Opening the WhatsApp link after accepting in the app says "Already accepted"."""
import os
import sys
import uuid

import pytest
import pytest_asyncio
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
    return {"id": f"L{i}", "owner_id": "owner", "owner_name": "Sai", "invitee_user_id": "me",
            "status": "pending", "contact_phone": kw.pop("contact_phone", "98765 43210"),
            "created_at": "2026-12-17T00:00:00+00:00", "permissions": {}, **kw}


ME = {"id": "me", "name": "Asha"}


@pytest.mark.asyncio
async def test_accept_in_app_always_turns_on_whatsapp(env):
    db, tc = env
    await db.trusted_circle_links.insert_one(_link(1, whatsapp_stopped_at="2026-12-01T00:00:00+00:00"))
    out = await tc.respond("L1", tc.RespondIn(action="accept"), ME)
    assert out["whatsapp_on"] is True
    link = await db.trusted_circle_links.find_one({"id": "L1"})
    assert link["whatsapp_consent_at"] and link["contact_phone_e164"] == "+919876543210"
    assert link["whatsapp_stopped_at"] is None                      # a fresh yes
    assert tc._public_link(link)["whatsapp_on"] is True


@pytest.mark.asyncio
async def test_own_account_number_used_when_owner_typed_none(env):
    db, tc = env
    await db.users.insert_one({"id": "me", "phone": "9123456780"})
    await db.trusted_circle_links.insert_one(_link(2, contact_phone=""))
    await tc.respond("L2", tc.RespondIn(action="accept"), ME)
    assert (await db.trusted_circle_links.find_one({"id": "L2"}))["contact_phone_e164"] == "+919123456780"


def test_agreed_rule():
    from services.whatsapp import circle_member_agreed as ok
    assert not ok({"status": "pending", "invitee_user_id": "u"})
    assert ok({"status": "accepted", "invitee_user_id": "u"})                     # old in-app accept
    assert not ok({"status": "accepted", "invitee_user_id": "u", "whatsapp_stopped_at": "x"})  # STOP
    assert not ok({"status": "accepted"})                                         # no app, never agreed
    assert ok({"status": "accepted", "whatsapp_consent_at": "x"})


@pytest.mark.asyncio
async def test_whatsapp_link_after_app_accept_says_already_accepted(env):
    db, tc = env
    from services import guardian_email as ge
    token, h = ge.new_token()
    await db.trusted_circle_links.insert_one(_link(3, status="accepted", invite_token_hash=h))
    page = await tc.email_invitation_page(token)
    body = page.body.decode()
    assert "Already accepted" in body and "Nothing more to do" in body
    assert "Yes, I will be her contact" not in body
