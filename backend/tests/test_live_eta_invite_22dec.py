"""22 Dec 2026 (Callistus): real-time arrival time, and invite Accept /
Decline right on the notification."""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

NOW = datetime(2026, 12, 22, 7, 0, tzinfo=timezone.utc)
ROUTE = [[18.000, 79.500], [18.005, 79.500], [18.010, 79.500]]
DEG_M = 1 / 111_320.0 / 0.951


def _rec(age_min=6, duration_min=10, **kw):
    # Planned at the route start (18.000) with 10 min to the destination (18.010).
    rec = {
        "token": "tok", "destination_lat": 18.010, "destination_lng": 79.500, "radius_meters": 100,
        "route": {"points": ROUTE, "computed_at": (NOW - timedelta(minutes=age_min)).isoformat(),
                  "duration_s": duration_min * 60, "from_lat": 18.000, "from_lng": 79.500},
        "created_at": (NOW - timedelta(minutes=30)).isoformat(),
    }
    rec.update(kw)
    return rec


def _loc(off_m=5, acc=10, lat=18.004):
    return {"lat": lat, "lng": 79.500 + off_m * DEG_M, "accuracy": acc}


def test_behind_plan_stuck_in_traffic_asks_google():
    import api.journey_router as jr
    # 6 of 10 min gone but only 40 % of the way: ~2 min behind -> ask.
    assert jr._should_refresh_eta(_rec(), _loc(lat=18.0035), NOW)


def test_on_plan_or_ahead_makes_no_call():
    import api.journey_router as jr
    assert not jr._should_refresh_eta(_rec(age_min=4), _loc(lat=18.004), NOW)    # 40 % in 4 min: on plan
    assert not jr._should_refresh_eta(_rec(age_min=2), _loc(lat=18.004), NOW)    # ahead of plan


def test_no_refresh_when_fresh_off_line_near_destination_bad_fix_or_capped():
    import api.journey_router as jr
    stuck = dict(lat=18.0005)
    assert jr._should_refresh_eta(_rec(), _loc(**stuck), NOW)
    assert not jr._should_refresh_eta(_rec(age_min=0.5, duration_min=1), _loc(**stuck), NOW)   # asked < 60 s ago
    assert not jr._should_refresh_eta(_rec(), _loc(off_m=60, **stuck), NOW)    # off the line: re-plan instead
    assert not jr._should_refresh_eta(_rec(), _loc(lat=18.008), NOW)           # ~220 m from the destination
    assert not jr._should_refresh_eta(_rec(), _loc(acc=60, **stuck), NOW)      # poor fix
    assert not jr._should_refresh_eta(_rec(server_reroute_count=300), _loc(**stuck), NOW)
    assert not jr._should_refresh_eta(_rec(route=None), _loc(**stuck), NOW)
    recent = _rec(server_reroute_at=(NOW - timedelta(seconds=3)).isoformat())
    assert not jr._should_refresh_eta(recent, _loc(**stuck), NOW)


def test_still_in_the_same_spot_asks_at_most_every_5_min():
    import api.journey_router as jr
    still = _rec(age_min=3)
    still["route"].update(source="eta", from_lat=18.0005, from_lng=79.500)
    assert not jr._should_refresh_eta(still, _loc(lat=18.0005), NOW)            # 3 min, same spot
    later = _rec(age_min=6)
    later["route"].update(source="eta", from_lat=18.0005, from_lng=79.500)
    assert jr._should_refresh_eta(later, _loc(lat=18.0005), NOW)                # 6 min, still stuck


def test_route_without_planning_data_makes_no_call():
    import api.journey_router as jr
    rec = _rec()
    rec["route"].pop("from_lat")
    assert not jr._should_refresh_eta(rec, _loc(lat=18.0005), NOW)


def test_refresh_is_saved_as_source_eta():
    import api.journey_router as jr
    src = open(jr.__file__).read()
    assert '"source":      source,' in src
    assert 'else "eta" if _should_refresh_eta(rec, location_doc, now) else None' in src


def test_push_with_buttons_is_sent_data_only():
    import push
    m = push._build_message("tkn", {"title": "Trusted Circle invitation", "message": "Asha wants…",
                                     "categoryId": "dhara-invite", "invite_link_id": "L1"})["message"]
    assert "notification" not in m
    assert m["data"]["categoryId"] == "dhara-invite"
    assert m["data"]["title"] == "Trusted Circle invitation" and m["data"]["message"] == "Asha wants…"
    assert m["data"]["channelId"] == push.ANDROID_CHANNEL_ID
    assert m["android"]["priority"] == "HIGH"
    plain = push._build_message("tkn", {"title": "t", "message": "m"})["message"]
    assert plain["notification"] == {"title": "t", "body": "m"}


def test_both_invite_pushes_carry_the_buttons():
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for rel in ("api/trusted_circle_router.py", "services/invite_linker.py"):
        src = open(os.path.join(here, rel)).read()
        assert '"categoryId": "dhara-invite"' in src, rel
        assert '"invite_link_id":' in src, rel
