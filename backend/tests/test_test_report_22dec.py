"""22 Dec 2026 Head Out test report: server side.
#7 the button-less "Check-in in 5 minutes" push is skipped while her phone's
trip card (which now shows "Check in by T" + I'm safe) is clearly alive.
#4 not-moving asks at 10 min (was 8)."""
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class _Cursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self.docs:
            raise StopAsyncIteration
        return self.docs.pop(0)


def _rec(now, **kw):
    rec = {
        "token": "tok", "user_id": "u1", "status": "in_progress", "sharing_revoked_at": None,
        "reminder_sent_at": None, "remind_before_mins": 5,
        "expected_checkin_at": (now + timedelta(minutes=4)).isoformat(),
        "heartbeat_capable": True,
        "last_location": {"lat": 1, "lng": 1, "received_at": (now - timedelta(seconds=20)).isoformat()},
    }
    rec.update(kw)
    return rec


async def _run(rec):
    import api.deadline_worker as w
    db = MagicMock()
    db.safety_journeys.find = MagicMock(return_value=_Cursor([rec]))
    db.safety_journeys.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    push = AsyncMock()
    with patch.object(w, "send_push", push):
        n = await w._run_reminders(db)
    return n, db, push


@pytest.mark.asyncio
async def test_live_trip_card_phone_gets_no_extra_reminder_push():
    now = datetime.now(timezone.utc)
    n, db, push = await _run(_rec(now))
    assert n == 1
    assert push.await_count == 0
    # Still claimed once, so it never fires later either.
    assert db.safety_journeys.update_one.await_args.args[1]["$set"]["reminder_sent_at"]


@pytest.mark.asyncio
async def test_old_app_or_silent_phone_still_gets_the_reminder():
    now = datetime.now(timezone.utc)
    for rec in (_rec(now, heartbeat_capable=None),
                _rec(now, last_location={"received_at": (now - timedelta(minutes=5)).isoformat()}),
                _rec(now, last_location=None)):
        n, _db, push = await _run(rec)
        assert push.await_count == 1
        assert push.await_args.kwargs["data"]["title"] == "Check-in in 5 minutes"


@pytest.mark.asyncio
async def test_family_journey_reminder_unchanged():
    now = datetime.now(timezone.utc)
    n, _db, push = await _run(_rec(now, kind="family", missed_names=["Ravi"]))
    assert push.await_count == 1


def test_not_moving_asks_at_10_minutes_by_default():
    import api.journey_router as jr
    if "HEADOUT_STOP_ASK_MIN" not in os.environ:
        assert jr.STOP_ASK_MIN == 10
    src = open(os.path.join(os.path.dirname(jr.__file__), "alerts_router.py")).read()
    assert "has not moved for over 15 minutes" in src
