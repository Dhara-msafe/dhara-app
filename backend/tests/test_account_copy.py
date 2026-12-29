"""Account copy (29 Dec 2026): locked per account, private only after a yes,
gone on "no" and with the account. Real local MongoDB, nothing leaves the machine."""
import base64
import os
import sys
import uuid
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import api.account_copy_router as ac
from services import account_copy_crypto as crypto

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
REQ = SimpleNamespace(headers={"content-length": "100"})


@pytest_asyncio.fixture
async def db(monkeypatch):
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    d = client[f"dhara_test_copy_{uuid.uuid4().hex[:8]}"]
    monkeypatch.setattr(ac, "db", d)
    monkeypatch.setenv("ACCOUNT_COPY_KEY", base64.b64encode(os.urandom(32)).decode())
    await ac.ensure_indexes(d)
    await d.users.insert_many([{"id": "A"}, {"id": "B"}])
    yield d
    await client.drop_database(d.name)


async def user(db, uid="A"):
    return await db.users.find_one({"id": uid}, {"_id": 0})


async def put(db, items, uid="A"):
    return await ac.put_copy(ac.CopyIn(items=items), REQ, user=await user(db, uid))


@pytest.mark.asyncio
async def test_settings_come_back_and_are_locked_in_the_database(db):
    await put(db, {"interests": '["cyber"]'})
    row = await db.account_copies.find_one({"user_id": "A"})
    assert b"cyber" not in row["blob"] and "value" not in row
    got = await ac.get_copy(user=await user(db))
    assert got["items"]["interests"]["value"] == '["cyber"]' and got["private_ok"] is None
    assert (await ac.get_copy(user=await user(db, "B")))["items"] == {}


@pytest.mark.asyncio
async def test_private_items_only_after_yes_and_gone_after_no(db):
    with pytest.raises(HTTPException) as e:
        await put(db, {"safety_plan": "secret"})
    assert e.value.status_code == 403 and await db.account_copies.count_documents({}) == 0
    await ac.set_choice(ac.ChoiceIn(on=True, language="te"), user=await user(db))
    await put(db, {"safety_plan": "మా అక్క ఇల్లు", "code_phrase": "x", "guide": "{}"})
    assert (await ac.get_copy(user=await user(db)))["items"]["safety_plan"]["value"] == "మా అక్క ఇల్లు"
    out = await ac.set_choice(ac.ChoiceIn(on=False), user=await user(db))
    assert out["deleted"] == 2
    assert [r["item"] async for r in db.account_copies.find()] == ["guide"], "settings stay"
    events = [r["event"] async for r in db.consent_log.find().sort("timestamp", 1)]
    assert events == ["account_copy_on", "account_copy_off"]


@pytest.mark.asyncio
async def test_no_on_another_phone_while_saving_wins(db):
    await ac.set_choice(ac.ChoiceIn(on=True), user=await user(db))
    old = await user(db)
    await db.users.update_one({"id": "A"}, {"$set": {"account_copy_ok": False}})
    await ac.put_copy(ac.CopyIn(items={"code_phrase": "x"}), REQ, user=old)
    assert await db.account_copies.count_documents({}) == 0


@pytest.mark.asyncio
async def test_a_row_moved_to_another_account_or_a_new_key_does_not_open(db, monkeypatch):
    await put(db, {"guide": "1"})
    row = await db.account_copies.find_one({}, {"_id": 0})
    await db.account_copies.insert_one({**row, "user_id": "B"})
    assert await ac.read_copy("B") == {}
    assert crypto.unlock("A", "guide", row["blob"]) == "1"
    monkeypatch.setenv("ACCOUNT_COPY_KEY", base64.b64encode(os.urandom(32)).decode())
    assert await ac.read_copy("A") == {}


@pytest.mark.asyncio
async def test_removed_item_unknown_item_size_guest_and_no_key(db, monkeypatch):
    await put(db, {"guide": "1"}); await put(db, {"guide": None})
    row = await db.account_copies.find_one({})
    assert row["removed"] is True and "blob" not in row, "the content is gone, only the fact stays"
    assert (await ac.get_copy(user=await user(db)))["items"]["guide"]["value"] is None
    await put(db, {"guide": "2"})
    assert (await ac.get_copy(user=await user(db)))["items"]["guide"]["value"] == "2"
    for items, code in (({"password": "x"}, 400), ({"guide": "x" * (ac.MAX_ITEM + 1)}, 413)):
        with pytest.raises(HTTPException) as e:
            await put(db, items)
        assert e.value.status_code == code
    with pytest.raises(HTTPException) as e:
        await ac.get_copy(user={"id": "G", "is_guest": True})
    assert e.value.status_code == 403
    monkeypatch.setenv("ACCOUNT_COPY_KEY", "")
    with pytest.raises(HTTPException) as e:
        await ac.get_copy(user=await user(db))
    assert e.value.status_code == 503


@pytest.mark.asyncio
async def test_access_log_names_only_and_expires_after_a_year(db):
    await put(db, {"interests": '["cyber"]'}); await ac.get_copy(user=await user(db))
    rows = [r async for r in db.account_copy_log.find({}, {"_id": 0, "at": 0}).sort("at", 1)]
    assert rows == [{"user_id": "A", "action": "saved", "items": ["interests"]},
                    {"user_id": "A", "action": "opened", "items": ["interests"]}]
    idx = await db.account_copy_log.index_information()
    assert idx["account_copy_log_ttl"]["expireAfterSeconds"] == 365 * 24 * 3600


@pytest.mark.asyncio
async def test_deleted_with_the_account(db, monkeypatch):
    import account_deletion
    await put(db, {"guide": "1"}); await put(db, {"guide": "1"}, "B")
    await account_deletion.hard_delete_user(db, "A")
    assert [r["user_id"] async for r in db.account_copies.find()] == ["B"]
