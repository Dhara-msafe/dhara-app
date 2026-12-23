"""18 Dec 2026 (Callistus): she goes a different way, the phone asks "Are you
okay?". No answer in 5 minutes = her circle is told she may be off route
(loud app alert + WhatsApp with the live map). "I'm okay" / "Need help" stop
it. The live page shows a red "may be off route" banner."""
import os
import sys
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _ago(m):
    return (datetime.now(timezone.utc) - timedelta(minutes=m)).isoformat()


class _Cursor:
    def __init__(self, docs):
        self.docs = docs

    def __aiter__(self):
        self._it = iter(self.docs)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


def _rec(**kw):
    rec = {"token": "T1", "user_id": "owner", "status": "in_progress", "sharing_revoked_at": None,
           "deviation_asked_at": _ago(6), "recipient_link_ids": ["L1"]}
    rec.update(kw)
    return rec


def _db(rec, modified=1):
    db = MagicMock()
    db.safety_journeys.find = MagicMock(return_value=_Cursor([rec]))
    db.safety_journeys.update_one = AsyncMock(return_value=MagicMock(modified_count=modified))
    db.users.find_one = AsyncMock(return_value={"id": "owner", "name": "Asha Rao"})
    return db


@pytest.mark.asyncio
async def test_unanswered_for_5_min_tells_the_circle_once():
    import api.deadline_worker as dw
    rec = _rec()
    db = _db(rec)
    notify = AsyncMock(return_value=["L1"])
    push = AsyncMock()
    with patch("api.journey_router._notify_linked_recipients", notify), \
         patch("api.journey_router.mark_journey_incident", AsyncMock()), \
         patch.object(dw, "send_push", push):
        assert await dw._run_deviation(db) == 1
    args, kwargs = notify.call_args
    assert args[2] == "route_deviation"
    assert kwargs["idempotency_suffix"] == rec["deviation_asked_at"]
    claim = db.safety_journeys.update_one.call_args[0]
    assert claim[1] == {"$set": {"deviation_alerted_for": rec["deviation_asked_at"]}}
    assert push.call_args.kwargs["recipients"] == ["owner"]       # she is told too


@pytest.mark.asyncio
async def test_nobody_reached_never_says_the_circle_was_told():
    import api.deadline_worker as dw
    push = AsyncMock()
    with patch("api.journey_router._notify_linked_recipients", AsyncMock(return_value=[])), \
         patch("api.journey_router.mark_journey_incident", AsyncMock()), \
         patch.object(dw, "send_push", push):
        await dw._run_deviation(_db(_rec(recipient_link_ids=[])))
    push.assert_not_called()


@pytest.mark.asyncio
async def test_already_told_or_claimed_elsewhere_sends_nothing():
    import api.deadline_worker as dw
    rec = _rec()
    rec["deviation_alerted_for"] = rec["deviation_asked_at"]
    notify = AsyncMock()
    with patch("api.journey_router._notify_linked_recipients", notify):
        assert await dw._run_deviation(_db(rec)) == 0
        assert await dw._run_deviation(_db(_rec(), modified=0)) == 0
    notify.assert_not_called()


@pytest.mark.asyncio
async def test_do_nothing_choice_is_respected():
    import api.deadline_worker as dw
    notify = AsyncMock()
    with patch("api.journey_router._notify_linked_recipients", notify):
        await dw._run_deviation(_db(_rec(auto_notify_on_no_response=False)))
    notify.assert_not_called()


@pytest.mark.asyncio
async def test_endpoint_asked_keeps_the_clock_and_fine_stops_it():
    import api.journey_router as jr
    rec = _rec(deviation_asked_at=None)
    db = MagicMock()
    db.safety_journeys.find_one = AsyncMock(side_effect=[rec, {"deviation_asked_at": "X"}, rec])
    db.safety_journeys.update_one = AsyncMock()
    with patch.object(jr, "db", db):
        out = await jr.report_deviation("T1", jr.DeviationIn(state="asked"), {"id": "owner"})
        assert out["asked_at"] == "X" and out["circle_told_after_s"] == 300
        q, upd = db.safety_journeys.update_one.call_args[0]
        assert q == {"token": "T1", "deviation_asked_at": None}    # never restarts a running clock
        await jr.report_deviation("T1", jr.DeviationIn(state="fine"), {"id": "owner"})
        assert db.safety_journeys.update_one.call_args[0][1]["$set"]["deviation_asked_at"] is None
    with pytest.raises(Exception):
        jr.DeviationIn(state="help")


@pytest.mark.asyncio
async def test_endpoint_owner_only():
    import api.journey_router as jr
    from fastapi import HTTPException
    db = MagicMock()
    db.safety_journeys.find_one = AsyncMock(return_value=_rec())
    with patch.object(jr, "db", db), pytest.raises(HTTPException) as e:
        await jr.report_deviation("T1", jr.DeviationIn(state="asked"), {"id": "someone-else"})
    assert e.value.status_code == 403


def test_live_phase_and_texts():
    import api.journey_router as jr
    from api.alerts_router import circle_push_text, URGENT_ALERT_TYPES, _type_permission_granted
    from services import whatsapp as wa
    now = datetime.now(timezone.utc)
    asked = _ago(6)
    assert jr._live_phase(_rec(deviation_asked_at=asked, deviation_alerted_for=asked), now) == "off_route"
    assert jr._live_phase(_rec(deviation_asked_at=asked), now) == "on_the_way"     # still waiting for her
    assert jr._live_phase(_rec(deviation_asked_at=None, deviation_alerted_for=asked), now) == "on_the_way"
    title, body = circle_push_text("route_deviation", "Asha Rao")
    assert title == "↪️ Asha may be off route" and "call Asha" in body
    assert "route_deviation" in URGENT_ALERT_TYPES
    assert wa.ALERT_TEMPLATES["route_deviation"] == "dhara_off_route"
    assert wa.TEMPLATES["dhara_off_route"] == 4
    link = {"status": "accepted", "permissions": {"journey_status": True}}
    assert _type_permission_granted("route_deviation", link)


def test_live_page_polls_fast_trims_route_and_beeps():
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "api", "journey_router.py")).read()
    assert "setTimeout(tick,4000)" in src
    assert "LOCATION_MIN_INTERVAL_S = 1" in src
    assert "function trim(p)" in src and "Route updated" in src
    assert "d.phase==='off_route'" in src and "function beep()" in src


@pytest.mark.asyncio
async def test_guardian_email_uses_the_live_map_link():
    """18 Dec 2026 (Callistus): the email had only the old last-area page;
    WhatsApp had the live map. Now both use the live map link."""
    import api.journey_router as jr
    link = {"id": "L1", "status": "accepted", "contact_email": "v@example.com", "contact_name": "Vivek",
            "permissions": {"temp_location": True, "missed_checkin": True}}
    rec = _rec(destination="Sky gym", expected_checkin_at=_ago(1))
    sent = {}

    async def fake_send(**kw):
        sent.update(kw)

    with patch.object(jr, "_email_recipient", lambda l, t: "v@example.com"), \
         patch.object(jr, "_live_view_token", AsyncMock(return_value="LIVETOKEN")), \
         patch("mailer.email_configured", lambda: True), \
         patch("mailer.send_email", fake_send), \
         patch("services.guardian_email.may_email", lambda a: True), \
         patch("services.guardian_email.guardian_live_url", lambda t: f"https://x/api/guardian/live/{t}"):
        assert await jr._email_linked_recipient(link, rec, "Asha", "missed_checkin") is True
    assert "https://x/api/guardian/live/LIVETOKEN" in sent["html"]
    assert "Watch live journey" in sent["html"]


@pytest.mark.asyncio
async def test_number_off_the_whatsapp_test_list_leaves_a_dashboard_row(monkeypatch):
    """19 Dec 2026: an app member got no WhatsApp and the dashboard showed
    nothing. A number not on PILOT_WHATSAPP_NUMBERS was dropped silently."""
    from services import whatsapp as wa
    from services import outbound_guard as og
    monkeypatch.setenv("PILOT_WHATSAPP_NUMBERS", "+919010128796")
    rows = []

    async def fake_log(doc):
        rows.append(doc)

    with patch.object(wa, "_log", fake_log):
        out = await wa.send_template(to_phone="+919000004026", template="dhara_arrived_safe_v2",
                                     params=["Vivek", "Asha"], link_id="L1", alert_type="arrival_confirmed")
    assert out["reason"] == "not_on_pilot_list"
    assert rows and rows[0]["status"] == "skipped" and "test list" in rows[0]["reason"]
    assert og.policy_snapshot()["whatsapp_test_list_count"] == 1
