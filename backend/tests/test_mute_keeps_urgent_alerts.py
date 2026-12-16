"""Muting a Trusted Circle member's routine journey updates must never
silence a missed check-in or a help request. Pure unit test, no DB."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from api.alerts_router import _should_push  # noqa: E402

MUTED = {"id": "l1", "muted": True}
UNMUTED = {"id": "l2", "muted": False}


def test_muted_link_still_gets_missed_checkin_and_help():
    assert _should_push("missed_checkin", MUTED) is True
    assert _should_push("help_requested", MUTED) is True


def test_muted_link_skips_routine_updates():
    for t in ("journey_started", "journey_completed", "sharing_ended",
              "location_unavailable", "journey_status"):
        assert _should_push(t, MUTED) is False, t


def test_unmuted_link_gets_everything():
    for t in ("journey_started", "missed_checkin", "help_requested", "journey_completed"):
        assert _should_push(t, UNMUTED) is True, t


def test_missing_muted_field_means_not_muted():
    assert _should_push("journey_started", {"id": "l3"}) is True
