"""17 Dec 2026 (Callistus): every notification on the app AND WhatsApp.
Stop sharing (to the circle) and "accepted your invitation" (to her) were
app-only."""
import os
import sys

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def test_sharing_ended_has_a_whatsapp_template():
    from services import whatsapp as wa
    assert wa.ALERT_TEMPLATES["sharing_ended"] == "dhara_sharing_ended"
    assert wa.TEMPLATES["dhara_sharing_ended"] == 2
    assert wa.TEMPLATES["dhara_invite_accepted"] == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", [None, "family"])
async def test_sharing_ended_sends_its_own_template(kind):
    import api.journey_router as jr
    link = {"id": "L1", "status": "accepted", "invitee_user_id": "u2", "contact_name": "Ravi Kumar",
            "contact_phone": "98765 43210", "permissions": {"journey_status": True}}
    rec = {"token": "t1", "destination": "Library", **({"kind": kind} if kind else {})}
    send = AsyncMock(return_value={"status": "sent"})
    with patch("services.whatsapp.send_first", send):
        ok = await jr._whatsapp_linked_recipient(link, rec, "Asha", "sharing_ended")
    assert ok is True
    choices = send.call_args.kwargs["choices"]
    assert choices == [("dhara_sharing_ended", ["Ravi", "Asha"], None)]
    assert send.call_args.kwargs["to_phone"] == "+919876543210"


@pytest.mark.asyncio
async def test_owner_gets_accepted_on_whatsapp_once():
    import api.trusted_circle_router as tc
    db = MagicMock()
    db.users.find_one = AsyncMock(return_value={"phone": "9876500000", "name": "Asha Rao"})
    db.trusted_circle_links.find_one = AsyncMock(return_value=None)      # no STOP
    db.trusted_circle_links.update_one = AsyncMock(return_value=MagicMock(modified_count=1))
    send = AsyncMock(return_value={"status": "sent"})
    with patch.object(tc, "db", db), patch("services.whatsapp.send_template", send):
        await tc._whatsapp_owner_accepted({"id": "L9"}, "owner", "Ravi")
    send.assert_awaited_once()
    kw = send.call_args.kwargs
    assert kw["template"] == "dhara_invite_accepted"
    assert kw["params"] == ["Asha", "Ravi"]
    assert kw["to_phone"] == "+919876500000"
    # Second time: the once-per-link claim fails -> nothing sent.
    db.trusted_circle_links.update_one = AsyncMock(return_value=MagicMock(modified_count=0))
    send.reset_mock()
    with patch.object(tc, "db", db), patch("services.whatsapp.send_template", send):
        await tc._whatsapp_owner_accepted({"id": "L9"}, "owner", "Ravi")
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_owner_who_replied_stop_gets_no_whatsapp():
    import api.trusted_circle_router as tc
    db = MagicMock()
    db.users.find_one = AsyncMock(return_value={"phone": "9876500000", "name": "Asha"})
    db.trusted_circle_links.find_one = AsyncMock(return_value={"_id": 1})  # a STOP on this number
    db.trusted_circle_links.update_one = AsyncMock()
    send = AsyncMock()
    with patch.object(tc, "db", db), patch("services.whatsapp.send_template", send):
        await tc._whatsapp_owner_accepted({"id": "L9"}, "owner", "Ravi")
    send.assert_not_awaited()
