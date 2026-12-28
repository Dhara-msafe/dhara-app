"""18 Dec 2026 (Callistus): a circle member WITH the app got the push but never
a WhatsApp: their circle entry had no usable number. Now the phone on their
own DHARA account is used first, and every skipped WhatsApp leaves a reason
on the dashboard."""
import os
import sys

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

PERMS = {"journey_status": True, "missed_checkin": True, "emergency_requests": True,
         "expected_arrival": True, "temp_location": False}


def _db(account_phone):
    db = MagicMock()
    db.users.find_one = AsyncMock(return_value={"phone": account_phone} if account_phone else None)
    db.whatsapp_messages.insert_one = AsyncMock()
    return db


@pytest.mark.asyncio
async def test_app_member_without_typed_number_uses_account_phone():
    import api.journey_router as jr
    link = {"id": "L1", "status": "accepted", "invitee_user_id": "u4026", "contact_phone": "",
            "permissions": PERMS}
    with patch("dependencies.db", _db("90000 04026")):
        number, why = await jr._whatsapp_recipient(link, "journey_started")
    assert number == "+919000004026" and why is None


@pytest.mark.asyncio
async def test_account_phone_beats_a_mistyped_number():
    from services import whatsapp as wa
    link = {"id": "L2", "status": "accepted", "invitee_user_id": "u", "contact_phone": "12345"}
    with patch("dependencies.db", _db("+91 90000 04026")):
        assert await wa.member_number(link) == "+919000004026"
    # No app account: the typed number, as before.
    assert await wa.member_number({"contact_phone": "98765 43210"}) == "+919876543210"


@pytest.mark.asyncio
async def test_reasons_when_no_whatsapp():
    import api.journey_router as jr
    base = {"id": "L3", "invitee_user_id": "u", "contact_phone": "", "permissions": PERMS}
    with patch("dependencies.db", _db(None)):
        assert await jr._whatsapp_recipient({**base, "status": "accepted"}, "help_requested") == (None, "no phone number")
        assert (await jr._whatsapp_recipient({**base, "status": "pending"}, "help_requested"))[1] == "not accepted yet"
        stopped = {**base, "status": "accepted", "whatsapp_stopped_at": "x"}
        assert (await jr._whatsapp_recipient(stopped, "help_requested"))[1] == "they replied STOP"
        off = {**base, "status": "accepted", "contact_phone": "98765 43210", "permissions": {}}
        assert (await jr._whatsapp_recipient(off, "journey_started"))[1] == "this alert type is off for them"
        assert await jr._whatsapp_recipient({**base, "status": "accepted"}, "journey_status") == (None, None)


@pytest.mark.asyncio
async def test_skip_is_logged_with_reason():
    from services import whatsapp as wa
    db = _db(None)
    with patch("dependencies.db", db):
        await wa.log_skipped({"id": "L9"}, "help_requested", "no phone number")
    doc = db.whatsapp_messages.insert_one.call_args.args[0]
    assert doc["status"] == "skipped" and doc["reason"] == "no phone number" and doc["link_id"] == "L9"


def test_assetlinks_lists_the_app_fingerprint():
    """WhatsApp "View live journey" opens the app: Android checks
    /.well-known/assetlinks.json for this public fingerprint."""
    import re
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server.py")).read()
    m = re.search(r"_DHARA_ANDROID_CERT_SHA256: list\[str\] = \[(.*?)\]", src, re.S)
    fps = re.findall(r'"([0-9A-F:]{95})"', m.group(1))
    assert fps == [
        "AE:BA:08:E1:9A:4C:72:FC:5E:87:AB:78:47:09:05:E0:64:5B:81:E5:54:BA:CD:B0:C0:EC:AF:C9:7B:44:D3:A5",  # our own builds
        "DB:84:FB:49:F2:15:58:32:E2:8E:8D:9E:AC:02:F0:74:EC:91:C9:21:95:EA:9F:52:2C:2A:B9:0D:59:A7:54:01",  # Play Store copy
    ]
    assert 'or ",".join(_DHARA_ANDROID_CERT_SHA256)' in src
