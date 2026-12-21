"""21 Dec 2026 (Callistus): "until the app is opened it is not getting
rerouted". The server re-plans the route itself from the location uploads,
so the blue line follows her with the app closed too."""
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

NOW = datetime(2026, 12, 21, 7, 0, tzinfo=timezone.utc)
# A straight road going north from (18.000, 79.500) for ~1.1 km.
ROUTE = [[18.000, 79.500], [18.005, 79.500], [18.010, 79.500]]
DEG_M = 1 / 111_320.0 / 0.951  # ~1 m of longitude at lat 18


def _rec(**kw):
    rec = {
        "token": "tok", "user_id": "u1", "status": "in_progress", "sharing_revoked_at": None,
        "destination_lat": 18.010, "destination_lng": 79.500, "radius_meters": 100,
        "route": {"points": ROUTE, "computed_at": (NOW - timedelta(minutes=5)).isoformat()},
        "last_location": {"lat": 18.003, "lng": 79.500 + 60 * DEG_M, "accuracy": 10},
    }
    rec.update(kw)
    return rec


def _loc(off_m, acc=10, lat=18.004):
    return {"lat": lat, "lng": 79.500 + off_m * DEG_M, "accuracy": acc}


def test_distance_to_route_in_metres():
    import api.journey_router as jr
    assert abs(jr._meters_to_route(18.004, 79.500 + 50 * DEG_M, ROUTE) - 50) < 1.5
    assert jr._meters_to_route(18.004, 79.500, ROUTE) < 0.5


def test_two_good_fixes_off_the_line_replan():
    import api.journey_router as jr
    assert jr._should_server_reroute(_rec(), _loc(60), NOW)


def test_one_stray_fix_does_not_replan():
    import api.journey_router as jr
    on_line = {"lat": 18.003, "lng": 79.500, "accuracy": 10}
    assert not jr._should_server_reroute(_rec(last_location=on_line), _loc(60), NOW)


def test_small_drift_or_rough_gps_does_not_replan():
    import api.journey_router as jr
    assert not jr._should_server_reroute(_rec(), _loc(25), NOW)
    assert not jr._should_server_reroute(_rec(), _loc(80, acc=60), NOW)


def test_not_more_than_every_20_seconds():
    import api.journey_router as jr
    fresh = {"points": ROUTE, "computed_at": (NOW - timedelta(seconds=10)).isoformat()}
    assert not jr._should_server_reroute(_rec(route=fresh), _loc(60), NOW)
    assert not jr._should_server_reroute(
        _rec(server_reroute_at=(NOW - timedelta(seconds=5)).isoformat()), _loc(60), NOW)
    assert jr._should_server_reroute(
        _rec(server_reroute_at=(NOW - timedelta(seconds=25)).isoformat()), _loc(60), NOW)


def test_no_replan_at_destination_or_without_route():
    import api.journey_router as jr
    assert not jr._should_server_reroute(_rec(), _loc(60, lat=18.0099), NOW)
    assert not jr._should_server_reroute(_rec(route=None), _loc(60), NOW)
    assert not jr._should_server_reroute(_rec(destination_lat=None), _loc(60), NOW)
    assert not jr._should_server_reroute(_rec(server_reroute_count=150), _loc(60), NOW)


@pytest.mark.asyncio
async def test_replan_saves_google_route_for_the_live_page():
    import api.journey_router as jr
    import api.geo_router as geo
    fake_db = MagicMock()
    fake_db.safety_journeys.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    g = geo.DirectionsResult(polyline=[[18.004, 79.5006], [18.010, 79.500]],
                             distance_meters=700, duration_seconds=500, provider="google")
    with patch.object(jr, "db", fake_db), patch.object(geo, "FEATURE_GOOGLE_DIRECTIONS_V1", True), \
         patch.object(geo, "GOOGLE_DIRECTIONS_SERVER_KEY", "k"), \
         patch.object(geo, "_google_route", AsyncMock(return_value=g)):
        ok = await jr._server_reroute("tok", 18.004, 79.5006, 18.010, 79.500, NOW)
    assert ok
    saved = fake_db.safety_journeys.update_one.call_args_list[-1].args[1]["$set"]["route"]
    assert saved["points"][0] == [18.004, 79.5006] and saved["source"] == "server"
    assert saved["computed_at"]


@pytest.mark.asyncio
async def test_google_failure_saves_nothing():
    import api.journey_router as jr
    import api.geo_router as geo
    fake_db = MagicMock()
    fake_db.safety_journeys.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    with patch.object(jr, "db", fake_db), patch.object(geo, "FEATURE_GOOGLE_DIRECTIONS_V1", True), \
         patch.object(geo, "GOOGLE_DIRECTIONS_SERVER_KEY", "k"), \
         patch.object(geo, "_google_route", AsyncMock(side_effect=RuntimeError("down"))):
        ok = await jr._server_reroute("tok", 18.004, 79.5006, 18.010, 79.500, NOW)
    assert not ok
    assert fake_db.safety_journeys.update_one.call_count == 1  # only the claim


@pytest.mark.asyncio
async def test_someone_else_already_replanning_skips():
    import api.journey_router as jr
    fake_db = MagicMock()
    fake_db.safety_journeys.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=0))
    with patch.object(jr, "db", fake_db):
        assert not await jr._server_reroute("tok", 18.004, 79.5006, 18.010, 79.500, NOW)
