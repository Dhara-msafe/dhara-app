"""20 Dec 2026 (Callistus): 2-minute grace; when her circle is told about a
missed check-in she gets a push too; the reminder names no place."""
from __future__ import annotations

import os
import sys
from unittest.mock import AsyncMock, patch

import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import api.deadline_worker as dw  # noqa: E402
from tests.test_f1_heartbeat_worker import _mk_db, _overdue_rec, _open_rec, _fut, OWNER  # noqa: E402


def test_grace_is_two_minutes():
    assert dw._GRACE_MINUTES == 2


@pytest.mark.asyncio
async def test_owner_told_when_circle_alerted():
    rec = _overdue_rec()
    db = _mk_db(find_returns=[rec], update_modified=1, users_returns=OWNER)
    with patch("api.journey_router._notify_linked_recipients", new_callable=AsyncMock), \
         patch.object(dw, "send_push", new_callable=AsyncMock) as push:
        assert await dw._run_once(db) == 1
    push.assert_awaited_once()
    kw = push.await_args.kwargs
    assert kw["recipients"] == [OWNER["id"]]
    assert kw["data"]["title"] == "Your trusted circle was told"
    assert "MG Road" not in kw["data"]["message"]
    assert kw["idempotency_key"].startswith(f"{rec['token']}:missed-owner:")


@pytest.mark.asyncio
async def test_owner_not_pushed_when_do_nothing():
    rec = _overdue_rec(auto_notify_on_no_response=False)
    db = _mk_db(find_returns=[rec], update_modified=1, users_returns=OWNER)
    with patch.object(dw, "send_push", new_callable=AsyncMock) as push:
        await dw._run_once(db)
    push.assert_not_awaited()


def test_reminder_text_names_no_place():
    src = open(os.path.join(BACKEND_DIR, "api", "deadline_worker.py"), encoding="utf-8").read()
    assert "rec.get('destination', 'your trip')" not in src
    assert 'f"Check-in in {remind_before} minutes"' in src
