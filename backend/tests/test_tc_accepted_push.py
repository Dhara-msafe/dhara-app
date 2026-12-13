"""14 Dec 2026: the inviter gets a push when her trusted person accepts."""
import asyncio
import os

os.environ.setdefault("FIREBASE_PROJECT_ID", "unit-test-project")

from api import trusted_circle_router as tc


def test_accepted_push_names_contact_and_opens_trusted_circle(monkeypatch):
    sent = []

    async def fake_push(recipients, data, idempotency_key=None):
        sent.append((recipients, data, idempotency_key))

    monkeypatch.setattr(tc, "send_push", fake_push)
    asyncio.run(tc._notify_owner_accepted({"id": "L1", "owner_id": "owner-1"}, "Sai"))
    (recipients, data, key), = sent
    assert recipients == ["owner-1"]
    assert data["message"].startswith("Sai accepted your invitation")
    assert data["action_url"] == "/women/trusted-circle"
    assert key == "tc_accepted:L1"


def test_accepted_push_failure_is_not_fatal(monkeypatch):
    async def boom(*a, **k):
        raise RuntimeError("fcm down")

    monkeypatch.setattr(tc, "send_push", boom)
    asyncio.run(tc._notify_owner_accepted({"id": "L2", "owner_id": "o"}, ""))
