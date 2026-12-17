"""17 Dec 2026 (Callistus): the Evidence locker is phone-only.

Cloud anchor + backup uploads are hard-locked off in code, whatever the
evidence_vault_enabled setting says, and the flags endpoint always reports
the vault as off so the app never shows those buttons.
"""
import asyncio

import pytest
from fastapi import HTTPException

from api import evidence_vault_router as vault
from api import women_router


def test_phone_only_lock_is_on():
    assert vault.EVIDENCE_PHONE_ONLY is True
    with pytest.raises(HTTPException) as e:
        vault._refuse_if_phone_only()
    assert e.value.status_code == 403


def test_write_routes_call_the_lock_first():
    import inspect
    for fn in (vault.upload_init, vault.upload_chunk, vault.upload_complete):
        src = inspect.getsource(fn)
        assert "_refuse_if_phone_only()" in src, fn.__name__


def test_fingerprint_confirm_is_allowed_but_never_stores_location():
    """17 Dec 2026 (Callistus, card): only a fingerprint + server time go to
    the server; the location stays sealed on the phone."""
    import inspect
    src = inspect.getsource(vault.anchor_evidence)
    assert "_refuse_if_phone_only()" not in src
    assert '"gps": None' in src
    assert "body.gps" not in src.split('"""')[-1]


def test_flags_always_report_vault_off(monkeypatch):
    class FakeSettings:
        async def find_one(self, *_a, **_k):
            return {"_id": women_router.FLAGS_ID, "evidence_vault_enabled": True, "evidence_locker_enabled": True}

    class FakeDB:
        settings = FakeSettings()

    monkeypatch.setattr(women_router, "db", FakeDB())
    flags = asyncio.run(women_router.get_flags())
    assert flags["evidence_vault_enabled"] is False
    assert flags["evidence_locker_enabled"] is True
