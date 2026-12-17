"""Dhara ID (services/dhara_id.py): every real account gets one short,
readable, unique ID; guests never do; calling twice never changes it.

Runs against an in-memory MongoDB (mongomock-motor). No network.

Run: cd backend && DB_NAME=dhara_qa_unit python -m pytest tests/test_dhara_id.py -q
"""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

mongomock_motor = pytest.importorskip("mongomock_motor")

from services import dhara_id as dh  # noqa: E402


def _db():
    return mongomock_motor.AsyncMongoMockClient()["dhara_qa_dhara_id"]


def run(coro):
    return asyncio.run(coro)


def test_format_is_readable():
    for _ in range(500):
        v = dh.new_dhara_id()
        assert dh.is_valid(v), v
        assert len(v) == 12
        for bad in "01OILU":
            assert bad not in v[3:]


def test_new_account_gets_id_and_it_never_changes():
    async def go():
        db = _db()
        await dh.ensure_index(db)
        user = {"id": "u1", "email": "a@x.in", "name": "Sai"}
        await db.users.insert_one(dict(user))
        first = await dh.ensure_dhara_id(db, user)
        assert dh.is_valid(first)
        assert user["dhara_id"] == first
        again = await dh.ensure_dhara_id(db, {"id": "u1"})
        assert again == first
        stored = await db.users.find_one({"id": "u1"})
        assert stored["dhara_id"] == first
    run(go())


def test_guest_never_gets_one():
    async def go():
        db = _db()
        g = {"id": "guest_1", "email": "guest_1@guest.dhara.local", "is_guest": True}
        await db.users.insert_one(dict(g))
        assert await dh.ensure_dhara_id(db, g) is None
        assert "dhara_id" not in (await db.users.find_one({"id": "guest_1"}))
    run(go())


def test_backfill_gives_every_real_account_a_unique_id():
    async def go():
        db = _db()
        await dh.ensure_index(db)
        for i in range(50):
            await db.users.insert_one({"id": f"u{i}", "email": f"{i}@x.in"})
        await db.users.insert_one({"id": "guest_x", "is_guest": True})
        await db.users.insert_one({"id": "keep", "dhara_id": "DH-AAAA-BBBB"})
        n = await dh.backfill(db)
        assert n == 50
        ids = [u["dhara_id"] async for u in db.users.find({"is_guest": {"$ne": True}})]
        assert len(ids) == 51 and len(set(ids)) == 51
        assert (await db.users.find_one({"id": "keep"}))["dhara_id"] == "DH-AAAA-BBBB"
        assert await dh.backfill(db) == 0  # second run changes nothing
    run(go())


def test_clash_is_retried(monkeypatch):
    async def go():
        db = _db()
        await dh.ensure_index(db)
        await db.users.insert_one({"id": "a", "dhara_id": "DH-2222-2222"})
        await db.users.insert_one({"id": "b"})
        picks = iter(["DH-2222-2222", "DH-3333-3333"])
        monkeypatch.setattr(dh, "new_dhara_id", lambda: next(picks))
        assert await dh.ensure_dhara_id(db, {"id": "b"}) == "DH-3333-3333"
    run(go())
