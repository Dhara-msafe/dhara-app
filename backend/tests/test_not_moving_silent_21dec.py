"""21 Dec 2026 (Callistus): "a notification when they are ... giving no
movement, and on the live map". The server judges not-moving / phone-silent
from the uploads it already gets."""
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

NOW = datetime(2026, 12, 21, 12, 0, tzinfo=timezone.utc)
iso = lambda m: (NOW + timedelta(minutes=m)).isoformat()  # noqa: E731


def _rec(**kw):
    rec = {
        "token": "tok", "recipient_link_ids": ["L1"], "user_id": "u1", "status": "in_progress", "sharing_revoked_at": None, "safe_at": None,
        "expected_checkin_at": iso(30), "expires_at": iso(600), "auto_notify_on_no_response": True,
        "destination_lat": 18.02, "destination_lng": 79.5, "radius_meters": 100,
        "first_location": {"lat": 18.0, "lng": 79.5}, "heartbeat_capable": True,
        "still_anchor": {"lat": 18.01, "lng": 79.5, "since": iso(-11)},
        "last_location": {"lat": 18.01, "lng": 79.5, "accuracy": 8, "updated_at": iso(0), "received_at": iso(0)},
    }
    rec.update(kw)
    return rec


class _Cursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self.docs:
            raise StopAsyncIteration
        return self.docs.pop(0)


def _db(rec, modified=1):
    db = MagicMock()
    db.safety_journeys.find = MagicMock(return_value=_Cursor([rec]))
    db.safety_journeys.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=modified))
    db.users.find_one = AsyncMock(return_value={"id": "u1", "name": "Asha K"})
    return db


async def _run(rec, modified=1):
    import api.deadline_worker as w
    import api.journey_router as jr
    db = _db(rec, modified)
    push = AsyncMock()
    notify = AsyncMock(return_value=["L1"])
    with patch.object(w, "send_push", push), patch.object(jr, "_notify_linked_recipients", notify), \
         patch.object(jr, "mark_journey_incident", AsyncMock()):
        n = await w._run_stops(db, now=NOW)
    return n, db, push, notify


@pytest.mark.asyncio
async def test_still_for_10_minutes_asks_her_first():
    # 22 Dec 2026: ask time 8 -> 10 min (traffic jams, test report #4).
    n, db, push, notify = await _run(_rec())
    assert n == 1
    assert push.await_args.kwargs["data"]["title"] == "Are you okay?"
    assert notify.await_count == 0
    s = db.safety_journeys.update_one.await_args.args[1]["$set"]
    assert s["stop_asked_at"] and s["stop_asked_for"] == iso(-11)


@pytest.mark.asyncio
async def test_short_stop_or_at_destination_or_at_start_is_quiet():
    for rec in (_rec(still_anchor={"lat": 18.01, "lng": 79.5, "since": iso(-5)}),
                _rec(still_anchor={"lat": 18.0195, "lng": 79.5, "since": iso(-20)}),
                _rec(still_anchor={"lat": 18.0005, "lng": 79.5, "since": iso(-20)}),
                _rec(heartbeat_capable=None)):
        n, _db_, push, notify = await _run(rec)
        assert n == 0 and push.await_count == 0 and notify.await_count == 0


@pytest.mark.asyncio
async def test_no_answer_in_5_minutes_tells_the_circle_once():
    n, db, push, notify = await _run(_rec(stop_asked_at=iso(-6), stop_asked_for=iso(-9)))
    assert n == 1
    assert notify.await_args.args[2] == "not_moving"
    assert push.await_args.kwargs["data"]["title"] == "Your trusted circle was told"
    n, *_ = await _run(_rec(stop_asked_at=iso(-6), stop_alerted_for=iso(-6)))
    assert n == 0


@pytest.mark.asyncio
async def test_do_nothing_means_circle_not_told():
    n, db, push, notify = await _run(_rec(stop_asked_at=iso(-6), auto_notify_on_no_response=False))
    assert notify.await_count == 0


@pytest.mark.asyncio
async def test_phone_silent_3_minutes_tells_circle_at_once():
    last = {"lat": 18.01, "lng": 79.5, "accuracy": 8, "updated_at": iso(-4), "received_at": iso(-4)}
    n, db, push, notify = await _run(_rec(last_location=last))
    assert n == 1 and notify.await_args.args[2] == "location_unavailable"
    # older APK (no heartbeat): a quiet phone may just be standing still
    n, db, push, notify = await _run(_rec(last_location=last, heartbeat_capable=None))
    assert notify.await_count == 0
    # 3 h after the check-in time the phone has stopped sharing on purpose
    n, db, push, notify = await _run(_rec(last_location=last, expected_checkin_at=iso(-200)))
    assert notify.await_count == 0


@pytest.mark.asyncio
async def test_upload_tracks_the_spot_and_moving_again_answers():
    import api.journey_router as jr
    rec = _rec(stop_asked_at=iso(-1), still_anchor={"lat": 18.01, "lng": 79.5, "since": iso(-9)},
               last_location={"lat": 18.01, "lng": 79.5, "accuracy": 8, "updated_at": "2026-01-01T00:00:00+00:00",
                              "received_at": "2026-01-01T00:00:00+00:00", "captured_at": "2026-01-01T00:00:00+00:00"})
    db = _db(rec)
    db.safety_journeys.find_one = AsyncMock(return_value=rec)
    with patch.object(jr, "db", db):
        still = await jr.update_location("tok", jr.LocationIn(lat=18.0101, lng=79.5, accuracy=8, source="gps", heartbeat=True), {"id": "u1"})
        assert still["check"]["kind"] == "not_moving"
        moved = await jr.update_location("tok", jr.LocationIn(lat=18.0110, lng=79.5, accuracy=8, source="gps", heartbeat=True), {"id": "u1"})
        assert "check" not in moved
        s = db.safety_journeys.update_one.await_args.args[1]["$set"]
        assert s["stop_asked_at"] is None and s["still_anchor"]["lat"] == 18.011


def test_live_page_shows_not_moving_and_silent():
    import api.journey_router as jr
    src = jr._LIVE_PAGE
    assert "has not moved since" in src and "No location from" in src and "Not moving since" in src
