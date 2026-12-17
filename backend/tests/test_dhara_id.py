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


# ── Bucket folders by Dhara ID ───────────────────────────────────────────────

def test_user_folder_is_named_by_dhara_id_only():
    async def go():
        db = _db()
        await dh.ensure_index(db)
        await db.users.insert_one({"id": "u1", "email": "sai@x.in", "name": "Sai", "phone": "9999999999"})
        folder = await dh.user_folder(db, "u1")
        did = (await db.users.find_one({"id": "u1"}))["dhara_id"]
        assert folder == f"users/{did}"
        for secret in ("sai", "Sai", "9999", "u1"):
            assert secret not in folder.split("/", 1)[1]
        await db.users.insert_one({"id": "g1", "is_guest": True})
        assert await dh.user_folder(db, "g1") is None
        assert await dh.user_folder(db, None) is None
        assert await dh.user_folder(db, "missing") is None
    run(go())


# ── Referrals ────────────────────────────────────────────────────────────────

from services import referrals as rf  # noqa: E402


def test_referral_code_normalising():
    assert rf.normalize_code("dh 7k4m 92qx") == "DH-7K4M-92QX"
    assert rf.normalize_code("DH7K4M92QX") == "DH-7K4M-92QX"
    assert rf.normalize_code("7K4M-92QX") == "DH-7K4M-92QX"
    assert rf.normalize_code("DH-0000-1111") is None  # look-alike chars not used
    assert rf.normalize_code("") is None and rf.normalize_code(None) is None
    assert rf.normalize_code("DH-7K4M") is None


def test_referral_links_new_account_and_counts_only():
    async def go():
        db = _db()
        await db.users.insert_one({"id": "ref", "dhara_id": "DH-7K4M-92QX"})
        await db.users.insert_one({"id": "guestref", "dhara_id": "DH-2222-3333", "is_guest": True})
        new = {"id": "new1"}
        await rf.attach_referral(db, new, "dh-7k4m-92qx")
        assert new["referred_by"] == "ref"
        await db.users.insert_one(new)
        # wrong / unknown / guest / own code: silently ignored
        for code in ("DH-9999-9999", "nonsense", "DH-2222-3333"):
            d = {"id": "x"}
            await rf.attach_referral(db, d, code)
            assert "referred_by" not in d
        me = {"id": "ref"}
        await rf.attach_referral(db, me, "DH-7K4M-92QX")
        assert "referred_by" not in me
        assert await rf.joined_count(db, "ref") == 1
    run(go())
