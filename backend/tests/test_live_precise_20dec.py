"""20 Dec 2026 (Callistus, "very very precise"): phones send every 2 s, the
server takes one every 1 s, and the live page gets a new point the moment it
arrives (wait=1 long-poll) instead of checking every 4 s."""
import asyncio
import json
import os
import sys
import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tests.test_live_link_and_missed_sharing_19dec import _rec, _iso  # noqa: E402

LINK = {"id": "L1", "owner_name": "Asha", "status": "accepted", "permissions": {"temp_location": True}}


def test_server_accepts_a_point_every_second():
    import api.journey_router as jr
    assert jr.LOCATION_MIN_INTERVAL_S == 1


def test_version_changes_with_a_new_point_only():
    import api.journey_router as jr
    a = _rec()
    assert jr._live_version(a) == jr._live_version(dict(a))
    b = _rec(last_location={**a["last_location"], "updated_at": _iso(0)})
    assert jr._live_version(a) != jr._live_version(b)
    assert jr._live_version(a) != jr._live_version(_rec(help_alert_at=_iso(0)))


@pytest.mark.asyncio
async def test_wait_answers_as_soon_as_a_point_arrives():
    import api.journey_router as jr
    rec = _rec()
    v = jr._live_version(rec)
    newer = _rec(last_location={**rec["last_location"], "lat": 12.96, "updated_at": _iso(0)})
    calls = {"n": 0}

    async def find_one(*_a, **_k):
        calls["n"] += 1
        return newer if calls["n"] >= 2 else rec

    fake_db = MagicMock()
    fake_db.safety_journeys.find_one = find_one
    live = AsyncMock(side_effect=[(rec, LINK), (newer, LINK)])
    with patch.object(jr, "_live_journey_for", live), patch.object(jr, "db", fake_db), \
         patch.object(jr, "LIVE_WAIT_STEP_S", 0.01):
        t0 = time.monotonic()
        resp = await jr.guardian_live_data("tok", v=v, wait=1)
        took = time.monotonic() - t0
    body = json.loads(resp.body)
    assert body["position"]["lat"] == 12.96
    assert body["v"] != v
    assert took < 1.0


@pytest.mark.asyncio
async def test_wait_with_old_version_answers_at_once():
    import api.journey_router as jr
    rec = _rec()
    with patch.object(jr, "_live_journey_for", AsyncMock(return_value=(rec, LINK))):
        resp = await asyncio.wait_for(jr.guardian_live_data("tok", v="old", wait=1), 1.0)
    assert json.loads(resp.body)["v"] == jr._live_version(rec)


def test_live_page_uses_long_poll_snap_and_arrow():
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "api", "journey_router.py"),
               encoding="utf-8").read()
    assert "?wait=1&v=" in src
    assert "function snap(q,a)" in src and "FORWARD_CLOSED_ARROW" in src
    assert "function accept(p)" in src
