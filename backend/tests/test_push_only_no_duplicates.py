"""
test_push_only_no_duplicates.py
Push-only alerts (7 Dec 2026): every safety alert reaches each person once.

Runs against a real local MongoDB (the unique-index and atomic-claim checks
need a real database). Skipped when none is reachable. Push sending itself is
replaced by a counter, so nothing leaves the machine.

  - the phone's missed check-in report, "Raise alert now" and the server's
    deadline check share one key: one alert, one push per person;
  - after "Extend time" a NEW deadline that is missed does alert again
    (before this change it was silently swallowed);
  - "Need help" tapped twice quickly sends one push; a press after the
    2-minute window sends again;
  - two triggers racing at the same moment still make one alert;
  - the check-in reminder is once per deadline.
"""
import asyncio
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from motor.motor_asyncio import AsyncIOMotorClient

import api.alerts_router as ar
import api.deadline_worker as dw
import api.journey_router as jr

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
OWNER = {"id": "owner-pn", "name": "Priya"}


def _iso(s: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=s)).isoformat()


@pytest_asyncio.fixture
async def env():
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    db = client[f"dhara_test_pushonly_{uuid.uuid4().hex[:8]}"]
    tok = "TOK-" + uuid.uuid4().hex[:6]
    links = [f"L1-{tok}", f"L2-{tok}"]
    for i, lid in enumerate(links):
        await db.trusted_circle_links.insert_one({
            "id": lid, "owner_id": OWNER["id"], "invitee_user_id": f"guard-{i}",
            "status": "accepted",
            "permissions": {"journey_status": True, "temp_location": True,
                            "missed_checkin": True, "emergency_requests": True},
        })
    await db.users.insert_one({"id": OWNER["id"], "name": OWNER["name"]})
    await db.safety_journeys.insert_one({
        "token": tok, "user_id": OWNER["id"], "status": "in_progress",
        "sharing_revoked_at": None, "expires_at": _iso(80000),
        "destination": "Office", "started_at": _iso(-3600),
        "expected_checkin_at": _iso(-1200), "recipient_link_ids": links,
        "missed_checkin_notified_at": None, "reminder_sent_at": None,
    })
    pushes = AsyncMock()
    ar._alert_key_index_ready = False
    with patch.object(jr, "db", db), patch.object(ar, "db", db), \
         patch.object(ar, "send_push", pushes), patch.object(dw, "send_push", pushes), \
         patch.object(jr, "_email_linked_recipient", AsyncMock(return_value=False)), \
         patch.object(jr, "mark_journey_incident", AsyncMock()), \
         patch.object(jr, "_record_journey_stat", AsyncMock()):
        yield db, tok, pushes
    await client.drop_database(db.name)
    client.close()


async def _alerts(db, type_):
    return await db.safety_alerts.count_documents({"type": type_})


async def _rec(db, tok):
    return await db.safety_journeys.find_one({"token": tok})


@pytest.mark.asyncio
async def test_missed_checkin_phone_manual_and_server_alert_once(env):
    db, tok, pushes = env
    await jr.report_missed_checkin(tok, jr.MissedCheckinIn(trigger="manual"), user=OWNER)
    await jr.report_missed_checkin(tok, jr.MissedCheckinIn(trigger="auto"), user=OWNER)
    await dw._run_once(db)
    assert await _alerts(db, "missed_checkin") == 2          # one per person
    assert pushes.await_count == 2                            # one push per person


@pytest.mark.asyncio
async def test_new_deadline_after_extend_alerts_again(env):
    db, tok, pushes = env
    await dw._run_once(db)
    assert pushes.await_count == 2
    # "Extend time", then that new deadline is missed too.
    await db.safety_journeys.update_one({"token": tok}, {"$set": {
        "expected_checkin_at": _iso(-900), "missed_checkin_notified_at": None}})
    await dw._run_once(db)
    await jr.report_missed_checkin(tok, jr.MissedCheckinIn(trigger="auto"), user=OWNER)
    assert await _alerts(db, "missed_checkin") == 4
    assert pushes.await_count == 4


@pytest.mark.asyncio
async def test_help_double_tap_sends_once_then_again_after_window(env):
    db, tok, pushes = env
    r1 = await jr.report_help_requested(tok, user=OWNER)
    r2 = await jr.report_help_requested(tok, user=OWNER)
    assert r1 == {"ok": True, "told": 2} and r2.get("deduplicated")
    assert pushes.await_count == 2                            # 2 people, once each
    await db.safety_journeys.update_one({"token": tok}, {"$set": {
        "help_alert_at": _iso(-jr.HELP_DEDUPE_WINDOW_S - 5)}})
    await jr.report_help_requested(tok, user=OWNER)
    assert pushes.await_count == 4
    assert await _alerts(db, "help_requested") == 4


@pytest.mark.asyncio
async def test_help_concurrent_taps_send_once(env):
    db, tok, pushes = env
    out = await asyncio.gather(*(jr.report_help_requested(tok, user=OWNER) for _ in range(5)))
    assert sum(1 for o in out if not o.get("deduplicated")) == 1
    assert pushes.await_count == 2


@pytest.mark.asyncio
async def test_racing_triggers_make_one_alert(env):
    db, tok, pushes = env
    link = await db.trusted_circle_links.find_one({"invitee_user_id": "guard-0"})
    kw = dict(type_="missed_checkin", owner_id=OWNER["id"], owner_name="Priya",
              link=link, payload={}, journey_token=tok, idempotency_key="RACE-KEY")
    await asyncio.gather(*(ar.create_alert_and_notify(**kw) for _ in range(6)))
    assert await db.safety_alerts.count_documents({"idempotency_key": "RACE-KEY"}) == 1
    assert pushes.await_count == 1


@pytest.mark.asyncio
async def test_reminder_once_per_deadline(env):
    db, tok, pushes = env
    await db.safety_journeys.update_one({"token": tok}, {"$set": {
        "expected_checkin_at": _iso(300), "remind_before_mins": 10}})
    await dw._run_reminders(db)
    await dw._run_reminders(db)
    assert pushes.await_count == 1
    first_key = pushes.await_args.kwargs["idempotency_key"]
    # Extend time: new deadline, flags reset by the extend endpoint.
    await db.safety_journeys.update_one({"token": tok}, {"$set": {
        "expected_checkin_at": _iso(420), "reminder_sent_at": None}})
    await dw._run_reminders(db)
    assert pushes.await_count == 2
    assert pushes.await_args.kwargs["idempotency_key"] != first_key
