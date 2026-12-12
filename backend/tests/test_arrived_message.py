"""12 Dec 2026: "I arrived" sends its own "arrived safely" message.

Both the in-app "I arrived" button and the lock-screen "I've arrived safely"
button call PATCH /journey/status/{token}/safe with {"reason": "arrived"}.
The circle then gets an `arrival_confirmed` alert (push title "Arrived
safely", WhatsApp dhara_arrived_safe, email). "I'm safe" (no body or any
other reason) keeps sending `journey_completed`. No database needed.
"""
import os
import sys
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api.journey_router as jr  # noqa: E402
import services.whatsapp as wa  # noqa: E402
from api.alerts_router import _TITLES, _TYPE_PERMISSION_KEY  # noqa: E402


def _fake_db(rec):
    coll = AsyncMock()
    coll.find_one = AsyncMock(return_value=dict(rec))
    coll.update_one = AsyncMock()

    class _DB:
        safety_journeys = coll
    return _DB()


@pytest.fixture
def journey(monkeypatch):
    rec = {"token": "t1", "user_id": "u1", "status": "in_progress", "recipient_link_ids": ["l1"]}
    monkeypatch.setattr(jr, "db", _fake_db(rec))
    notify = AsyncMock(return_value=["l1"])
    monkeypatch.setattr(jr, "_notify_linked_recipients", notify)
    monkeypatch.setattr(jr, "_record_journey_stat", AsyncMock())
    return notify


@pytest.mark.asyncio
async def test_i_arrived_sends_arrival_confirmed(journey):
    await jr.mark_safe("t1", user={"id": "u1"}, body=jr.SafeIn(reason="arrived"))
    assert journey.await_args.args[2] == "arrival_confirmed"


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [None, jr.SafeIn(reason="safe"), jr.SafeIn()])
async def test_im_safe_still_sends_journey_completed(journey, body):
    await jr.mark_safe("t1", user={"id": "u1"}, body=body)
    assert journey.await_args.args[2] == "journey_completed"


def test_arrived_reaches_every_channel():
    assert _TITLES["arrival_confirmed"] == "Arrived safely"
    assert _TYPE_PERMISSION_KEY["arrival_confirmed"] == "expected_arrival"
    assert wa.ALERT_TEMPLATES["arrival_confirmed"] == "dhara_arrived_safe"
    assert "arrival_confirmed" in jr._EMAIL_ALERT_TYPES
