"""21 Dec 2026: every notification is saved for the bell's Notifications
screen (New / Invitations / Completed). Uses the isolated QA Mongo database.
"""
import os
import sys
import uuid

import asyncio

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from dependencies import db  # noqa: E402
from services import inbox  # noqa: E402
from api import notifications_router as nr  # noqa: E402


def _uid():
    return f"u-{uuid.uuid4().hex[:10]}"


async def _case_saved_then_opened_moves_to_completed():
    uid = _uid()
    user = {"id": uid}
    await inbox.record([uid], {"title": "Invitation accepted", "message": "Ravi accepted.",
                               "action_url": "/women/trusted-circle"}, "tc_accepted:x1")
    # Same key again (a retried send) is not saved twice.
    await inbox.record([uid], {"title": "Invitation accepted", "message": "Ravi accepted.",
                               "action_url": "/women/trusted-circle"}, "tc_accepted:x1")
    new = await nr.list_notifications("new", user)
    assert len(new["items"]) == 1 and new["counts"]["new"] == 1
    item = new["items"][0]
    assert item["type"] == "invite_accepted" and item["title"] == "Invitation accepted"

    await nr.mark_read(item["id"], user)
    assert (await nr.list_notifications("new", user))["items"] == []
    done = await nr.list_notifications("completed", user)
    assert [i["id"] for i in done["items"]] == [item["id"]] and done["items"][0]["done"] == "opened"


async def _case_inbox_zero_is_not_saved_and_push_tap_marks_read():
    uid = _uid()
    user = {"id": uid}
    await inbox.record([uid], {"title": "Trusted Circle invitation", "message": "m", "inbox": "0"}, "k0")
    await inbox.record([uid], {"title": "Check-in in 10 minutes", "message": "m",
                               "action_url": "/women/head-out"}, "j1:reminder")
    assert (await nr.counts(user))["new"] == 1
    await nr.opened_from_push(nr.OpenedIn(key="j1:reminder"), user)
    assert (await nr.counts(user))["new"] == 0


async def _case_invitations_section_and_answered_invites_in_completed():
    uid = _uid()
    user = {"id": uid}
    pending, accepted = str(uuid.uuid4()), str(uuid.uuid4())
    await db.trusted_circle_links.insert_many([
        {"id": pending, "owner_id": "o1", "owner_name": "Anita Sharma", "invitee_user_id": uid,
         "status": "pending", "created_at": "2026-12-21T10:00:00+00:00", "permissions": {}},
        {"id": accepted, "owner_id": "o2", "owner_name": "Priya", "invitee_user_id": uid, "kind": "family",
         "status": "accepted", "created_at": "2026-12-20T10:00:00+00:00",
         "responded_at": "2026-12-20T11:00:00+00:00", "permissions": {}},
    ])
    inv = await nr.list_notifications("invitations", user)
    assert [i["id"] for i in inv["items"]] == [pending] and inv["counts"]["invitations"] == 1
    done = await nr.list_notifications("completed", user)
    assert done["items"][0]["id"] == accepted and done["items"][0]["done"] == "accepted"
    assert "family" in done["items"][0]["title"]


async def _case_read_all_also_marks_safety_alerts_read():
    uid = _uid()
    user = {"id": uid}
    aid = str(uuid.uuid4())
    await db.safety_alerts.insert_one({"id": aid, "recipient_user_id": uid, "read_at": None})
    await inbox.record([uid], {"title": "Priya needs help", "message": "m", "urgent": "1"},
                       f"alert:{aid}", alert_id=aid, type_="help_requested")
    item = (await nr.list_notifications("new", user))["items"][0]
    assert item["urgent"] is True and item["type"] == "help_requested"
    r = await nr.mark_all_read(user)
    assert r["marked"] == 1 and r["counts"]["new"] == 0
    assert (await db.safety_alerts.find_one({"id": aid}))["read_at"]
    # Opening the alert page marks the saved copy read too.
    await inbox.record([uid], {"title": "Second", "message": "m"}, f"alert:{aid}:2", alert_id=aid)
    await inbox.mark_alert_read(aid, uid)
    assert (await nr.counts(user))["new"] == 0


def test_notifications_inbox_21dec():
    """One event loop for all cases (the shared Mongo client is bound to it)."""
    async def run():
        await _case_saved_then_opened_moves_to_completed()
        await _case_inbox_zero_is_not_saved_and_push_tap_marks_read()
        await _case_invitations_section_and_answered_invites_in_completed()
        await _case_read_all_also_marks_safety_alerts_read()
    asyncio.run(run())
