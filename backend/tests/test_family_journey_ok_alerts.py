"""
test_family_journey_ok_alerts.py — Family Journey (16 Dec 2026, Callistus).

  - "Add a person" from Family Journey sends the FAMILY invite (family
    wording) by email + WhatsApp + push, and the link is kind=family;
  - the browser OK page shows the family wording; tapping OK accepts the
    link, records WhatsApp consent and pushes "<name> said OK" to the owner;
  - a Family Journey trip tells each person only what she chose:
    arrival-only person gets the arrival push, not the help push;
    nobody gets "journey started"; pushes use the family wording.

Real local MongoDB (skipped when none); push / WhatsApp / email are mocks.
"""
import os
import sys
import uuid
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from motor.motor_asyncio import AsyncIOMotorClient

import api.alerts_router as ar
import api.journey_router as jr
import api.trusted_circle_router as tc
import api.family_router as fr

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
OWNER = {"id": "owner-fj", "name": "Asha Rao"}


@pytest_asyncio.fixture
async def env(monkeypatch):
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    db = client[f"dhara_test_fj_{uuid.uuid4().hex[:8]}"]
    await db.users.insert_one({"id": OWNER["id"], "name": OWNER["name"]})
    await db.users.insert_one({"id": "amma-user", "name": "Amma", "phone": "+91 98450 11223", "email": "amma@example.com"})
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.in")
    pushes = AsyncMock()
    wa = AsyncMock(return_value={"status": "sent"})
    fam_email = AsyncMock(return_value={"email": True})
    ar._alert_key_index_ready = False
    with patch.object(jr, "db", db), patch.object(ar, "db", db), patch.object(tc, "db", db), \
         patch.object(fr, "db", db), \
         patch.object(ar, "send_push", pushes), patch.object(tc, "send_push", pushes), \
         patch("services.whatsapp.send_first", wa), \
         patch.object(jr, "_email_linked_recipient", AsyncMock(return_value=False)), \
         patch.object(jr, "_record_journey_stat", AsyncMock(), create=True):
        yield db, pushes, wa
    await client.drop_database(db.name)
    client.close()


async def _invite(name, phone, email):
    body = tc.InviteIn(name=name, phone=phone, email=email, kind="family")
    with patch.object(tc.ge, "may_email", lambda a: False):
        return await tc.invite(body, user=OWNER)


@pytest.mark.asyncio
async def test_family_invite_ok_page_and_owner_told(env):
    db, pushes, wa = env
    res = await _invite("Amma", "+91 98450 11223", "amma@example.com")
    link = await db.trusted_circle_links.find_one({"id": res["id"]})
    assert link["kind"] == "family" and link["status"] == "pending"
    # WhatsApp family template first, push to her app with family wording
    tmpl = wa.call_args.kwargs["choices"][0][0]
    assert tmpl == "dhara_family_invite"
    invite_push = pushes.call_args_list[-1].kwargs["data"]
    assert "added you as family" in invite_push["title"]
    assert invite_push["action_url"].startswith("/family-ok/")
    ok_token = invite_push["action_url"].split("/family-ok/")[1]

    page = await fr.family_ok_page(ok_token)
    assert b"added you as family for her trips" in page.body
    info = await fr.family_ok_info(ok_token)
    assert info == {"state": "open", "owner_name": "Asha", "contact_name": "Amma"}

    done = await fr.family_ok_respond(token=ok_token, action="ok")
    assert b"all set" in done.body
    link = await db.trusted_circle_links.find_one({"id": res["id"]})
    assert link["status"] == "accepted" and link["whatsapp_consent_at"]
    owner_push = pushes.call_args_list[-1].kwargs
    assert owner_push["recipients"] == [OWNER["id"]]
    assert owner_push["data"]["title"] == "Amma said OK ✅"
    # a second tap changes nothing
    again = await fr.family_ok_answer(ok_token, fr.AnswerIn(action="ok"), user=None)
    assert again["state"] == "accepted"


@pytest.mark.asyncio
async def test_trip_tells_each_person_only_what_she_chose(env):
    db, pushes, wa = env
    for lid, uid in (("L-arr", "u-arr"), ("L-all", "u-all")):
        await db.trusted_circle_links.insert_one({
            "id": lid, "owner_id": OWNER["id"], "invitee_user_id": uid, "status": "accepted",
            "contact_name": lid, "kind": "family",
            "permissions": {"journey_status": True, "missed_checkin": True, "expected_arrival": True,
                            "emergency_requests": True, "temp_location": True},
        })
    body = jr.JourneyIn(destination="College gate", duration_mins=30,
                        recipient_link_ids=["L-arr", "L-all"], kind="family",
                        recipient_alerts={"L-arr": ["arrival"], "L-all": ["arrival", "missedCheckin", "helpRequest"]})
    pushes.reset_mock()
    out = await jr.create_journey(body, user=OWNER)
    assert pushes.call_count == 0                # no "journey started" for family
    tok = out["token"]
    with patch.object(jr, "mark_journey_incident", AsyncMock(), create=True):
        await jr.report_help_requested(tok, user=OWNER)
    helped = [c.kwargs["recipients"] for c in pushes.call_args_list]
    assert helped == [["u-all"]]
    assert pushes.call_args_list[0].kwargs["data"]["title"] == "🆘 Asha asked for help"
    pushes.reset_mock()
    await jr.mark_safe(tok, user=OWNER, body=jr.SafeIn(reason="arrived"))
    told = sorted(c.kwargs["recipients"][0] for c in pushes.call_args_list)
    assert told == ["u-all", "u-arr"]
    assert pushes.call_args_list[0].kwargs["data"]["title"] == "✅ Asha reached College gate"


def test_bad_alert_choice_rejected():
    with pytest.raises(Exception):
        jr.JourneyIn(destination="x", duration_mins=5, kind="family", recipient_alerts={"L": ["sms"]})
