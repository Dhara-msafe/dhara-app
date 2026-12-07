"""
test_live_tracking_route.py
Live tracking (7 Dec 2026): the traveller's phone saves its route once, and
the trusted person's guardian page reads it back with the destination point.

Checks:
  - PATCH /journey/status/{token}/route saves a rounded route for the owner;
  - a stranger is refused, a closed journey is skipped;
  - bad points are refused by the model;
  - the guardian view includes destination_point and route only when the
    link has temp_location, and never for a closed journey.

Isolated: direct handler calls with a mocked DB. No network or live DB.
"""
import os
import sys
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import api.journey_router as jr

_OWNER = {"id": "owner-001", "name": "Priya"}
_GUARD = {"id": "guard-001", "name": "Asha"}


def _iso(delta_s: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=delta_s)).isoformat()


def _rec(**over):
    r = {
        "token": "TOK", "user_id": _OWNER["id"], "status": "in_progress",
        "sharing_revoked_at": None, "expires_at": _iso(80_000),
        "user_display": "Priya", "destination": "Office",
        "destination_lat": 17.44, "destination_lng": 78.38, "radius_meters": 150,
        "started_at": _iso(-600), "expected_checkin_at": _iso(1800),
        "last_location": {"lat": 17.46, "lng": 78.35, "accuracy": 12, "updated_at": _iso(-4)},
    }
    r.update(over)
    return r


def _db(rec):
    m = MagicMock()
    m.safety_journeys.find_one = AsyncMock(return_value=rec)
    m.safety_journeys.update_one = AsyncMock(return_value=MagicMock())
    return m


def _route(**over):
    data = dict(points=[[17.4600001234, 78.35], [17.45, 78.36], [17.44, 78.38]],
                distance_m=3200, duration_s=840, from_lat=17.46, from_lng=78.35)
    data.update(over)
    return jr.RouteIn(**data)


@pytest.mark.asyncio
async def test_owner_saves_route_rounded():
    db = _db(_rec())
    with patch.object(jr, "db", db):
        out = await jr.save_route("TOK", _route(), user=_OWNER)
    assert out == {"ok": True}
    saved = db.safety_journeys.update_one.await_args.args[1]["$set"]["route"]
    assert saved["points"][0] == [17.46, 78.35]
    assert saved["duration_s"] == 840 and saved["from_lat"] == 17.46
    assert "computed_at" in saved


@pytest.mark.asyncio
async def test_stranger_cannot_save_route():
    db = _db(_rec())
    with patch.object(jr, "db", db), pytest.raises(HTTPException) as e:
        await jr.save_route("TOK", _route(), user=_GUARD)
    assert e.value.status_code == 403
    db.safety_journeys.update_one.assert_not_awaited()


@pytest.mark.asyncio
async def test_closed_journey_route_skipped():
    db = _db(_rec(status="safe", safe_at=_iso(-10)))
    with patch.object(jr, "db", db):
        out = await jr.save_route("TOK", _route(), user=_OWNER)
    assert out.get("skipped")
    db.safety_journeys.update_one.assert_not_awaited()


@pytest.mark.parametrize("points", [
    [[17.4, 78.3]],                      # too few
    [[17.4, 78.3], [95.0, 78.3]],        # latitude out of range
    [[17.4, 78.3], [17.4]],              # not a pair
    [[17.4, 78.3]] * 1501,               # too many
])
def test_bad_points_refused(points):
    with pytest.raises(ValidationError):
        _route(points=points)


async def _guardian(rec, temp_location: bool):
    link = {"permissions": {"temp_location": temp_location}}
    with patch.object(jr, "_guardian_access_check",
                      AsyncMock(return_value=(rec, "LIVE", link))):
        return await jr.get_guardian_view("TOK", user=_GUARD)


@pytest.mark.asyncio
async def test_guardian_gets_destination_point_and_route():
    rec = _rec(route={"points": [[17.46, 78.35], [17.44, 78.38]], "distance_m": 3200,
                      "duration_s": 840, "from_lat": 17.46, "from_lng": 78.35,
                      "computed_at": _iso(-30)})
    body = await _guardian(rec, True)
    assert body["destination_point"] == {"lat": 17.44, "lng": 78.38, "radius_m": 150}
    assert body["route"]["points"] == [[17.46, 78.35], [17.44, 78.38]]
    assert body["route"]["duration_s"] == 840
    assert 25 <= body["route"]["age_seconds"] <= 40
    assert body["last_location"]["lat"] == 17.46


@pytest.mark.asyncio
async def test_guardian_without_location_permission_gets_no_map_data():
    rec = _rec(route={"points": [[17.46, 78.35], [17.44, 78.38]], "computed_at": _iso(-30)})
    body = await _guardian(rec, False)
    for key in ("destination_point", "route", "last_location", "destination"):
        assert key not in body


@pytest.mark.asyncio
async def test_closed_journey_hides_map_data():
    rec = _rec(status="safe", safe_at=_iso(-5),
               route={"points": [[17.46, 78.35], [17.44, 78.38]], "computed_at": _iso(-30)})
    body = await _guardian(rec, True)
    for key in ("destination_point", "route", "last_location"):
        assert key not in body
