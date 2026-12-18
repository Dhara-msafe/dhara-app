"""
test_silent_alert_all_clear.py
"I'm safe" after a silent alert (18 Dec 2026, voice safety): tells the same
people (accepted, emergency requests on) it was a false alarm. Push now,
WhatsApp dhara_all_clear (refused templates are skipped, never a failure).
Her recent silent alerts are marked cancelled. Guests refused, sends spaced.
Runs against a real local MongoDB, or mongomock-motor when that is installed;
skipped when neither is available. Sending is mocked.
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

import api.silent_alert_router as sa
import api.alerts_router as ar

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
OWNER = {"id": "u-owner", "name": "Sai", "email": "sai@example.com"}
PERMS_ALL = {"journey_status": True, "missed_checkin": True, "emergency_requests": True,
             "expected_arrival": True, "temp_location": True}


def _link(i, **kw):
    base = {"id": f"l{i}", "owner_id": OWNER["id"], "owner_name": "Sai", "contact_name": f"Person {i}",
            "contact_phone": "98765432%02d" % i, "status": "accepted", "permissions": dict(PERMS_ALL),
            "invitee_user_id": None, "whatsapp_consent_at": "2026-12-17T00:00:00+00:00", "muted": False}
    base.update(kw)
    return base


async def _database():
    try:
        from motor.motor_asyncio import AsyncIOMotorClient
        client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
        await client.admin.command("ping")
        return client, client[f"dhara_test_clear_{uuid.uuid4().hex[:8]}"], True
    except Exception:
        pass
    try:
        from mongomock_motor import AsyncMongoMockClient
        client = AsyncMongoMockClient()
        return client, client[f"dhara_test_clear_{uuid.uuid4().hex[:8]}"], False
    except Exception:
        pytest.skip("no local MongoDB and no mongomock-motor")


@pytest_asyncio.fixture
async def env():
    client, db, real = await _database()
    sent = {"wa": [], "push": []}

    async def fake_wa(**kw):
        sent["wa"].append(kw)
        return {"status": "sent"}

    async def fake_push(**kw):
        sent["push"].append(kw)

    with patch.object(sa, "db", db), patch.object(ar, "db", db), \
         patch.object(ar, "send_push", AsyncMock(side_effect=fake_push)), \
         patch("services.whatsapp.send_template", AsyncMock(side_effect=fake_wa)):
        yield db, sent
    if real:
        await client.drop_database(db.name)
        client.close()


@pytest.mark.asyncio
async def test_same_people_told_by_push_and_whatsapp(env):
    db, sent = env
    await db.trusted_circle_links.insert_many([
        _link(1, invitee_user_id="u-app"),                                   # app user: push + WhatsApp
        _link(2),                                                           # WhatsApp only
        _link(3, permissions={**PERMS_ALL, "emergency_requests": False}),   # opted out -> skipped
        _link(4, status="pending"),                                         # not accepted -> ignored
    ])
    out = await sa.send_all_clear(sa.AllClearIn(alert_sent_at="2026-12-18T14:12:00+00:00"), OWNER)
    assert out["push"] == 1 and out["whatsapp"] == 2 and out["sent"] == 2 and out["not_reached"] == 1
    assert sent["push"][0]["recipients"] == ["u-app"]
    title = sent["push"][0]["data"]["title"]
    assert "says they are safe" in title
    tmpl = [w for w in sent["wa"] if w["template"] == "dhara_all_clear"]
    assert len(tmpl) == 2
    assert all(w["params"][1] == "Sai" and w["params"][2] == "7:42 PM on 18 December" for w in tmpl)
    alert = await db.safety_alerts.find_one({"recipient_user_id": "u-app"})
    assert alert["type"] == "silent_alert_clear"


@pytest.mark.asyncio
async def test_recent_silent_alerts_marked_cancelled(env):
    db, sent = env
    await db.trusted_circle_links.insert_one(_link(1, invitee_user_id="u-app"))
    await sa.send_silent_alert(sa.SilentAlertIn(), OWNER)
    await sa.send_all_clear(sa.AllClearIn(), OWNER)
    first = await db.safety_alerts.find_one({"type": "silent_alert"})
    assert first.get("cancelled_at")


@pytest.mark.asyncio
async def test_template_not_approved_yet_is_not_a_failure(env):
    db, sent = env
    await db.trusted_circle_links.insert_one(_link(1, invitee_user_id="u-app"))
    refused = AsyncMock(return_value={"status": "failed", "error_code": "132001"})
    with patch("services.whatsapp.send_template", refused):
        out = await sa.send_all_clear(sa.AllClearIn(), OWNER)
    assert out["ok"] is True and out["push"] == 1 and out["whatsapp"] == 0 and out["sent"] == 1


@pytest.mark.asyncio
async def test_guest_refused_and_sends_spaced(env):
    db, sent = env
    with pytest.raises(HTTPException) as e:
        await sa.send_all_clear(sa.AllClearIn(), {"id": "guest_abc", "is_guest": True})
    assert e.value.status_code == 400
    await db.trusted_circle_links.insert_one(_link(1))
    await sa.send_all_clear(sa.AllClearIn(), OWNER)
    with pytest.raises(HTTPException) as e2:
        await sa.send_all_clear(sa.AllClearIn(), OWNER)
    assert e2.value.status_code == 429


def test_alert_time_wording():
    assert sa._ist_of("2026-12-18T14:12:00+00:00") == "7:42 PM on 18 December"
    assert sa._ist_of("not a time") == "earlier today"


def test_clear_reaches_the_same_people_as_the_alert():
    assert ar._TYPE_PERMISSION_KEY["silent_alert_clear"] == ar._TYPE_PERMISSION_KEY["silent_alert"]
    assert "silent_alert_clear" in ar._ALWAYS_PUSH_TYPES


@pytest.mark.asyncio
async def test_circle_sees_the_alert_as_cancelled_and_it_leaves_active(env):
    db, sent = env
    await db.trusted_circle_links.insert_one(_link(1, invitee_user_id="u-app"))
    await sa.send_silent_alert(sa.SilentAlertIn(), OWNER)
    me = {"id": "u-app"}
    before = await ar.list_alerts("active", me)
    assert [a["type"] for a in before] == ["silent_alert"] and before[0]["cancelled_at"] is None
    await sa.send_all_clear(sa.AllClearIn(), OWNER)
    everything = await ar.list_alerts("all", me)
    alert = next(a for a in everything if a["type"] == "silent_alert")
    assert alert["cancelled_at"]                                   # kept as history, marked cancelled
    assert any(a["type"] == "silent_alert_clear" for a in everything)
    active = await ar.list_alerts("active", me)
    assert [a["type"] for a in active] == ["silent_alert_clear"]   # the cancelled alert left Active
    detail = await ar.get_alert(alert["id"], me)
    assert detail["cancelled_at"] == alert["cancelled_at"]
