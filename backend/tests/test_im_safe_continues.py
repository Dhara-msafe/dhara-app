"""29 Dec 2026 (Callistus): the messages follow the buttons, in order.

  start -> Need help -> I'm safe (the journey GOES ON) -> I've arrived

  - each person gets the messages in the order things happened, on every
    channel, even when an earlier one is slow;
  - everyone hears about help at once, not one after the other;
  - help is never sent for a journey that has ended, and the reply says so;
  - "I'm safe" keeps the journey, live location and check-in running;
  - someone reached on WhatsApp or email only counts as told.

Needs a real local MongoDB (skipped without one). Nothing leaves the machine.
"""
import asyncio
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
import pytest_asyncio
from motor.motor_asyncio import AsyncIOMotorClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api.alerts_router as ar  # noqa: E402
import api.journey_router as jr  # noqa: E402
import dependencies  # noqa: E402
import mailer  # noqa: E402
import push as push_mod  # noqa: E402
import services.whatsapp as wa  # noqa: E402

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
ME = {"id": "owner", "name": "Vivek Rao"}
PERMS = {"journey_status": True, "expected_arrival": True, "temp_location": True,
         "missed_checkin": True, "emergency_requests": True}


def _iso(minutes=0.0):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


@pytest_asyncio.fixture
async def trip(monkeypatch):
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    for k, v in {"OUTBOUND_MODE": "live", "OUTBOUND_PROFILE": "push_only", "PILOT_GUARDIAN_EMAILS": "",
                 "PUBLIC_BASE_URL": "https://dhara.example", "GUARDIAN_LINK_SECRET": "s3cret"}.items():
        monkeypatch.setenv(k, v)
    db = client[f"dhara_test_safe_{uuid.uuid4().hex[:8]}"]
    out = []                                   # (channel, who, what)
    slow = {"push": 0.0, "whatsapp": 0.05, "email": 0.1}

    async def send_wa(*, to_phone, template, link_id=None, **kw):
        await asyncio.sleep(slow["whatsapp"])
        out.append(("whatsapp", link_id, template))
        return {"status": "sent"}

    async def send_mail(*, to, subject, **kw):
        await asyncio.sleep(slow["email"])
        out.append(("email", to, subject))

    async def send_push(*, recipients, data, **kw):
        await asyncio.sleep(slow["push"])
        out.append(("push", recipients[0], data["title"]))

    await db.users.insert_one({"id": "friend-user", "email": "friend@example.com"})
    for link in ({"id": "friend", "invitee_user_id": "friend-user", "contact_phone": "9123456780",
                  "contact_name": "Friend"},
                 {"id": "sai", "contact_phone": "9876543210", "whatsapp_consent_at": _iso(),
                  "contact_email": "sai@example.com", "contact_name": "Sai"}):
        await db.trusted_circle_links.insert_one({
            "owner_id": ME["id"], "status": "accepted", "permissions": PERMS, "invitee_user_id": None, **link})
    await db.safety_journeys.insert_one({
        "token": "T", "user_id": ME["id"], "status": "in_progress", "sharing_revoked_at": None,
        "destination": "Office", "started_at": _iso(-5), "expected_checkin_at": _iso(40), "expires_at": _iso(600),
        "recipient_link_ids": ["friend", "sai"],
        "last_location": {"area": "Hasanparthy", "lat": 18.0, "lng": 79.5, "accuracy": 10,
                          "updated_at": _iso(), "received_at": _iso()}})
    ar._alert_key_index_ready = False
    push_mod._indexes_ready = False
    with patch.object(jr, "db", db), patch.object(ar, "db", db), patch.object(dependencies, "db", db), \
         patch.object(ar, "send_push", send_push), patch.object(wa, "send_template", send_wa), \
         patch.object(mailer, "send_email", send_mail), patch.object(mailer, "email_configured", lambda: True):
        yield db, out, slow
    await client.drop_database(db.name)
    client.close()


def _seen(out, channel, who):
    return [w for c, p, w in out if (c, p) == (channel, who)]


async def _rec(db):
    return await db.safety_journeys.find_one({"token": "T"})


@pytest.mark.asyncio
async def test_messages_arrive_in_the_order_things_happened(trip):
    db, out, slow = trip
    slow["email"] = 0.6                        # the first message is still leaving...
    first = asyncio.create_task(jr.report_help_requested("T", ME))
    await asyncio.sleep(0.15)
    second = asyncio.create_task(jr.say_safe("T", ME))      # ...when she taps the next button
    await asyncio.sleep(0.15)
    await asyncio.gather(first, second, jr.mark_safe("T", ME, jr.SafeIn(reason="safe")))
    for who in ("friend", "sai"):
        assert _seen(out, "whatsapp", who) == [
            "dhara_help_requested_v2", "dhara_says_safe", "dhara_journey_ended"], who
    assert _seen(out, "email", "sai@example.com") == [
        "Vivek Rao asked for help on Dhara", "Vivek Rao says they are safe",
        "Vivek Rao says they are safe and ended their journey"]
    assert _seen(out, "push", "friend-user") == [
        "🆘 Vivek needs help now", "✅ Vivek says they are safe", "✅ Vivek says they are safe"]


@pytest.mark.asyncio
async def test_a_slow_message_to_one_person_does_not_hold_up_the_others(trip):
    db, out, slow = trip
    slow["email"] = 1.0
    t = asyncio.create_task(jr.report_help_requested("T", ME))
    await asyncio.sleep(0.6)
    assert _seen(out, "whatsapp", "friend") and _seen(out, "whatsapp", "sai")
    await t


@pytest.mark.asyncio
async def test_a_stuck_message_never_blocks_help(trip, monkeypatch):
    db, out, slow = trip
    monkeypatch.setattr(jr, "IN_TURN_MAX_S", 0.2)
    slow["email"] = 5
    stuck = asyncio.create_task(jr.say_safe("T", ME))
    await asyncio.sleep(0.15)
    asking = asyncio.create_task(jr.report_help_requested("T", ME))
    await asyncio.sleep(0.8)
    assert "dhara_help_requested_v2" in _seen(out, "whatsapp", "sai")
    for t in (stuck, asking):
        t.cancel()
    await asyncio.gather(stuck, asking, return_exceptions=True)


@pytest.mark.asyncio
async def test_no_help_message_after_the_journey_ended(trip):
    db, out, _ = trip
    await jr.mark_safe("T", ME, jr.SafeIn(reason="safe"))
    out.clear()
    reply = await jr.report_help_requested("T", ME)
    assert out == [] and reply == {"ok": True, "told": 0, "closed": True}
    assert (await _rec(db)).get("help_alert_at") is None


@pytest.mark.asyncio
async def test_im_safe_keeps_the_journey_going(trip):
    db, out, _ = trip
    await jr.report_help_requested("T", ME)
    now = datetime.now(timezone.utc)
    assert jr._live_phase(await _rec(db), now) == "help"
    due = (await _rec(db))["expected_checkin_at"]
    reply = await jr.say_safe("T", ME)
    rec = await _rec(db)
    assert reply["told"] == 2 and "closed" not in reply
    assert rec["status"] == "in_progress" and rec["last_location"]["area"] == "Hasanparthy"
    assert rec["help_alert_at"] is None and jr._live_phase(rec, now) == "on_the_way"
    assert rec["expected_checkin_at"] == due              # plenty of time left: unchanged
    # Asking for help again straight away is a new request, not a double tap.
    out.clear()
    assert (await jr.report_help_requested("T", ME))["told"] == 2
    assert _seen(out, "whatsapp", "sai") == ["dhara_help_requested_v2"]


@pytest.mark.asyncio
async def test_a_double_tap_is_told_once(trip):
    db, out, _ = trip
    await asyncio.gather(jr.say_safe("T", ME), jr.say_safe("T", ME))
    await jr.say_safe("T", ME)
    assert _seen(out, "whatsapp", "sai") == ["dhara_says_safe"]


@pytest.mark.asyncio
async def test_im_safe_after_a_missed_check_in_starts_the_next_one(trip):
    db, out, _ = trip
    await db.safety_journeys.update_one({"token": "T"}, {"$set": {
        "expected_checkin_at": _iso(-10), "missed_checkin_notified_at": _iso(-8), "reminder_sent_at": _iso(-15)}})
    reply = await jr.say_safe("T", ME)
    rec = await _rec(db)
    mins = (datetime.fromisoformat(rec["expected_checkin_at"]) - datetime.now(timezone.utc)).total_seconds() / 60
    assert 14 < mins <= 15 and reply["expected_checkin_at"] == rec["expected_checkin_at"]
    assert rec["missed_checkin_notified_at"] is None and rec["reminder_sent_at"] is None
    assert _seen(out, "whatsapp", "sai") == ["dhara_says_safe"]


@pytest.mark.asyncio
async def test_someone_with_help_only_also_hears_she_is_safe(trip):
    db, out, _ = trip
    await db.trusted_circle_links.update_one({"id": "sai"}, {"$set": {
        "permissions": {"emergency_requests": True}, "muted": True}})
    await jr.report_help_requested("T", ME)
    await jr.say_safe("T", ME)
    assert _seen(out, "whatsapp", "sai") == ["dhara_help_requested_v2", "dhara_says_safe"]


@pytest.mark.asyncio
async def test_whatsapp_only_circle_counts_as_told(trip):
    """29 Dec test trip: one contact without the app got the help message on
    WhatsApp and email, but the phone was told "nobody was told"."""
    db, out, _ = trip
    await db.safety_journeys.update_one({"token": "T"}, {"$set": {"recipient_link_ids": ["sai"]}})
    assert (await jr.report_help_requested("T", ME))["told"] == 1
    assert out


@pytest.mark.asyncio
async def test_im_safe_on_a_closed_journey_says_closed(trip):
    db, out, _ = trip
    await jr.mark_safe("T", ME, jr.SafeIn(reason="arrived", at_destination=True))
    out.clear()
    assert await jr.say_safe("T", ME) == {"ok": True, "closed": True, "told": 0}
    assert out == []


def test_live_page_says_she_is_safe():
    page = jr._LIVE_PAGE
    assert "Their journey is still on." in page and ".banner.ok:empty{display:none}" in page
    assert "safe_said_at" in jr._LIVE_SIG_FIELDS
    assert jr._live_version({}) != jr._live_version({"safe_said_at": _iso()})
