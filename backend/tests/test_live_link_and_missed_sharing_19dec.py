"""19 Dec 2026 (Callistus): (1) after a missed check-in the live page keeps
showing where she is (or her last location) and where she chose to go;
(2) a trusted person who taps a DHARA notification sees the same live page
as the WhatsApp link, inside the app (GET /journey/{token}/live-link)."""
import os
import sys
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _iso(minutes):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


def _rec(**kw):
    rec = {"token": "T1", "user_id": "owner", "status": "in_progress", "sharing_revoked_at": None,
           "expected_checkin_at": _iso(-40), "missed_checkin_notified_at": _iso(-35),
           "expires_at": _iso(60 * 20), "destination": "Office", "destination_lat": 12.9,
           "destination_lng": 77.6, "recipient_link_ids": ["L1"],
           "last_location": {"lat": 12.95, "lng": 77.62, "accuracy": 10, "area": "Indiranagar",
                             "updated_at": _iso(-1)}}
    rec.update(kw)
    return rec


def test_missed_phase_still_shows_position_and_destination():
    import api.journey_router as jr
    rec = _rec()
    assert jr._live_phase(rec, datetime.now(timezone.utc)) == "missed"


@pytest.mark.asyncio
async def test_live_data_after_missed_checkin_has_position_and_destination():
    import api.journey_router as jr
    rec = _rec()
    link = {"id": "L1", "owner_name": "Asha", "status": "accepted", "permissions": {"temp_location": True}}
    with patch.object(jr, "_live_journey_for", AsyncMock(return_value=(rec, link))):
        resp = await jr.guardian_live_data("tok")
    import json
    body = json.loads(resp.body)
    assert body["phase"] == "missed"
    assert body["position"]["lat"] == 12.95 and body["position"]["age_seconds"] is not None
    assert body["destination"] == "Office"
    assert body["destination_point"]["lat"] == 12.9


@pytest.mark.asyncio
async def test_live_link_returns_this_persons_token():
    import api.journey_router as jr
    rec = _rec()
    link = {"id": "L1", "status": "accepted", "permissions": {"temp_location": True}}
    with patch.object(jr, "_guardian_access_check", AsyncMock(return_value=(rec, "HISTORICAL_ONLY", link))), \
         patch.object(jr, "_live_view_token", AsyncMock(return_value="LIVETOKEN123")) as tok:
        out = await jr.get_live_link("T1", {"id": "guardian"})
    assert out == {"live_token": "LIVETOKEN123"}
    tok.assert_awaited_once_with(link, rec)


@pytest.mark.asyncio
async def test_live_link_404_when_closed_or_no_permission():
    import api.journey_router as jr
    link = {"id": "L1", "status": "accepted", "permissions": {"temp_location": False}}
    closed = _rec(status="safe", safe_at=_iso(-1))
    with patch.object(jr, "_guardian_access_check", AsyncMock(return_value=(closed, "HISTORICAL_ONLY", link))):
        with pytest.raises(HTTPException) as e:
            await jr.get_live_link("T1", {"id": "guardian"})
    assert e.value.status_code == 404
    with patch.object(jr, "_guardian_access_check", AsyncMock(return_value=(_rec(), "HISTORICAL_ONLY", link))), \
         patch.object(jr, "_live_view_token", AsyncMock(return_value=None)):
        with pytest.raises(HTTPException) as e:
            await jr.get_live_link("T1", {"id": "guardian"})
    assert e.value.status_code == 404


def test_journey_alert_push_opens_live_page():
    src = open(os.path.join(os.path.dirname(__file__), "..", "api", "alerts_router.py")).read()
    assert '("?live=1" if doc.get("journey_token") else "")' in src
