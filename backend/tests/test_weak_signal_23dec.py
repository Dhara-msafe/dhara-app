"""23 Dec 2026: her phone lost signal mid-trip and the live page went straight
to red ("Needs help ... call 112") while she was fine. A short silence is now
said calmly and ends with "Back online"; it turns red only when it lasts."""
import asyncio
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tests.test_live_link_and_missed_sharing_19dec import _rec, _iso  # noqa: E402
from tests.test_not_moving_silent_21dec import _db  # noqa: E402

LINK = {"id": "L1", "owner_name": "Asha", "status": "accepted", "permissions": {"temp_location": True}}


def _ago(minutes):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()


async def _data(rec):
    import api.journey_router as jr
    with patch.object(jr, "_live_journey_for", AsyncMock(return_value=(rec, LINK))):
        return json.loads((await jr.guardian_live_data("tok")).body)


@pytest.mark.asyncio
async def test_silence_is_urgent_only_after_ten_minutes():
    def silent(minutes, taken=None):
        got = _ago(minutes)
        return _rec(silent_alerted_for=got, last_location={
            "lat": 12.9, "lng": 77.6, "received_at": got, "updated_at": taken or got})
    assert (await _data(silent(4)))["silent"]["urgent"] is False
    assert (await _data(silent(11)))["silent"]["urgent"] is True
    # the banner time and "Last seen" count from the same moment
    taken = _ago(6)
    body = await _data(silent(4, taken))
    assert body["silent"]["since"] == taken and 355 <= body["position"]["age_seconds"] <= 365
    # a newer point has arrived: never "no signal" next to a fresh position
    assert "silent" not in await _data(_rec(silent_alerted_for=_ago(4)))
    assert "silent" not in await _data(_rec())


@pytest.mark.parametrize("field", ["stop_asked_at", "stop_alerted_for", "silent_alerted_for"])
def test_wait_reads_every_field_the_version_uses(field):
    """A field missing here made the page ask non-stop while silent/stopped."""
    import api.journey_router as jr
    rec = _rec(**{field: _iso(-5)})
    seen = {k: rec[k] for k in jr._LIVE_SIG_FIELDS if k in rec}
    assert field in seen
    assert jr._live_version({**rec, **seen}) == jr._live_version(rec) != jr._live_version(_rec())


async def _upload(rec):
    import api.journey_router as jr
    notify = AsyncMock(return_value=["L1"])
    db = _db(rec)
    db.safety_journeys.find_one = AsyncMock(return_value=rec)
    with patch.object(jr, "db", db), patch.object(jr, "_notify_linked_recipients", notify), \
         patch.object(jr, "_should_server_reroute", return_value=False), \
         patch.object(jr, "_should_refresh_eta", return_value=False):
        out = await jr.update_location(
            "tok", jr.LocationIn(lat=12.97, lng=77.6, accuracy=8, source="gps", heartbeat=True),
            {"id": rec["user_id"], "name": "Asha K"})
        assert out["ok"] and "skipped" not in out
        await asyncio.sleep(0)
    return notify


@pytest.mark.asyncio
async def test_circle_hears_back_online_once_per_silence():
    since = _ago(5)
    notify = await _upload(_rec(silent_alerted_for=since))
    assert notify.await_args.args[2] == "location_back"
    assert notify.await_args.kwargs["idempotency_suffix"] == since
    # nobody was told she was silent: nothing to take back
    assert (await _upload(_rec())).await_count == 0
    assert (await _upload(_rec(silent_alerted_for=since, auto_notify_on_no_response=False))).await_count == 0


def test_back_online_is_quiet_and_app_only():
    from api import alerts_router as ar
    from services import whatsapp as wa
    import api.journey_router as jr
    title, body = ar.circle_push_text("location_back", "Asha K")
    assert "Asha is back online" in title
    assert "location_back" not in ar.URGENT_ALERT_TYPES
    assert "location_back" not in wa.ALERT_TEMPLATES and "location_back" not in jr._EMAIL_ALERT_TYPES
    assert ar._TYPE_PERMISSION_KEY["location_back"] == "journey_status"
    # the first alert no longer sounds like an emergency, but stays loud
    _, body = ar.circle_push_text("location_unavailable", "Asha K")
    assert "weak-signal" in body and "location_unavailable" in ar.URGENT_ALERT_TYPES


def test_live_page_never_mixes_live_and_old():
    """One "stale" status drives the time left, "Last seen", the header and
    the "Back online" note, so an old place is never shown as live."""
    import api.journey_router as jr
    src = jr._LIVE_PAGE
    assert "stale=!!(d.silent||(age!=null&&age>=120))" in src
    assert "if(stale||loud)untoast();" in src
    assert "setTxt('agek',stale?'Last seen':'Updated')" in src
    assert "if(stale){setTxt('etak','At last place')" in src
