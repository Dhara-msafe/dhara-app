"""12 Dec 2026: "I arrived" sends its own "arrived safely" message.

Both the in-app "I arrived" button and the lock-screen "I've arrived safely"
button call PATCH /journey/status/{token}/safe with {"reason": "arrived"}.
When a location shows she is at the destination (23 Dec 2026: the button alone
is not proof), the circle then gets an `arrival_confirmed` alert (push title "Arrived
safely", WhatsApp dhara_arrived_safe, email). "I'm safe" (no body or any
other reason) keeps sending `journey_completed`. No database needed.
"""
import os
import sys
from datetime import datetime, timedelta, timezone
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


DEST = {"destination_lat": 17.40, "destination_lng": 78.50, "radius_meters": 200}


def _place(lat, minutes_ago=0.0, accuracy=10):
    at = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()
    return {"lat": lat, "lng": 78.50, "accuracy": accuracy, "updated_at": at, "received_at": at}


AT, FAR = 17.4005, 17.46      # about 55 m and 6.7 km from the destination


async def _close(monkeypatch, body, **rec):
    """Presses the button; returns (alert sent, what was saved, the reply)."""
    db = _fake_db({"token": "t1", "user_id": "u1", "status": "in_progress",
                   "recipient_link_ids": ["l1"], **rec})
    monkeypatch.setattr(jr, "db", db)
    notify = AsyncMock(return_value=["l1"])
    monkeypatch.setattr(jr, "_notify_linked_recipients", notify)
    monkeypatch.setattr(jr, "_record_journey_stat", AsyncMock())
    out = await jr.mark_safe("t1", user={"id": "u1"}, body=body)
    saved = db.safety_journeys.update_one.await_args.args[1]["$set"]
    return notify.await_args.args[2], saved["closed_reason"], out


@pytest.mark.asyncio
@pytest.mark.parametrize("why, at_destination, rec, arrived", [
    ("old app, at the destination", None, {**DEST, "last_location": _place(AT)}, True),
    ("old app, 6 km still to go (the 23 Dec report)", None, {**DEST, "last_location": _place(FAR)}, False),
    ("old app, was there 20 min ago", None, {**DEST, "last_location": _place(AT, 20)}, False),
    ("old app, no place known", None, {**DEST}, False),
    ("new app says there, server agrees", True, {**DEST, "last_location": _place(AT)}, True),
    ("new app says there, weak signal, old place", True, {**DEST, "last_location": _place(FAR, 6)}, True),
    ("new app says there, fresh place says far", True, {**DEST, "last_location": _place(FAR)}, False),
    ("new app says not there", False, {**DEST, "last_location": _place(AT)}, False),
    ("no destination on the map", True, {"last_location": _place(AT)}, False),
    ("a wild reading does not stretch the circle", None, {**DEST, "last_location": _place(FAR, accuracy=9000)}, False),
    ("family trip: no location, her word", None, {"kind": "family"}, True),
])
async def test_arrived_is_only_told_when_true(monkeypatch, why, at_destination, rec, arrived):
    sent, saved, out = await _close(
        monkeypatch, jr.SafeIn(reason="arrived", at_destination=at_destination), **rec)
    assert sent == ("arrival_confirmed" if arrived else "journey_completed"), why
    assert saved == ("arrived" if arrived else "ended"), why
    assert out["arrived"] is arrived and out["told"] == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [None, jr.SafeIn(reason="safe"), jr.SafeIn()])
async def test_im_safe_still_sends_journey_completed(monkeypatch, body):
    sent, saved, _ = await _close(monkeypatch, body, **DEST, last_location=_place(AT))
    assert (sent, saved) == ("journey_completed", "ended")


def test_ended_is_never_worded_as_arrived():
    from api.alerts_router import circle_push_text
    from mailer import guardian_journey_ended_email
    title, body = circle_push_text("journey_completed", "Asha Rao")
    assert title == "✅ Asha says they are safe"
    assert "ended the journey" in body and "has not confirmed" in body
    assert wa.ALERT_TEMPLATES["journey_completed"] == "dhara_journey_ended"
    assert "arrived" not in guardian_journey_ended_email(owner_name="Asha", contact_name="Ravi")[0]
    now = datetime.now(timezone.utc)
    closed = {"status": "safe", "safe_at": now.isoformat()}
    assert jr._live_phase(closed, now) == "ended"
    assert jr._live_phase({**closed, "closed_reason": "ended"}, now) == "ended"
    assert jr._live_phase({**closed, "closed_reason": "arrived"}, now) == "arrived"


def test_arrived_reaches_every_channel():
    assert _TITLES["arrival_confirmed"] == "Arrived safely"
    assert _TYPE_PERMISSION_KEY["arrival_confirmed"] == "expected_arrival"
    assert wa.ALERT_TEMPLATES["arrival_confirmed"] == "dhara_arrived_safe"
    assert "arrival_confirmed" in jr._EMAIL_ALERT_TYPES
