"""Missing person: asking the trusted circle for help (1 Jan 2027).

Only accepted people of the owner's own circle, the details named in the
message and nothing else, a photo that goes when the person is found, and no
poster of a child. Runs on a real local MongoDB; push and email are mocked.
"""
import os
import sys
import uuid
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from fastapi import HTTPException, Response
from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("JWT_SECRET", "test-secret")

from motor.motor_asyncio import AsyncIOMotorClient

import account_deletion
import api.alerts_router as ar
import api.missing_share_router as ms
import mailer
from services import inbox

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
OWNER = {"id": "u-owner", "name": "Asha Rao"}
DRAFT = "missing-12345678"
POSTER = {"fir_number": "12/2027", "station_name": "Lake View", "station_phone": "040 1", "looks": "Height: 5 ft"}


def _link(i, **kw):
    return {"id": f"l{i}", "owner_id": OWNER["id"], "contact_name": f"Person {i}", "status": "accepted",
            "contact_email": f"p{i}@example.com", "permissions": {}, "invitee_user_id": None, "muted": False, **kw}


def _body(*ids, **kw):
    return ms.ShareIn(**{"draft_id": DRAFT, "link_ids": list(ids), "name": "Ravi Kumar", "age": "45", "age_years": 45,
                         "last_seen": "31/12/2026, Station", "wearing": "White shirt", "contact_phone": "9800000001",
                         "show_photo": True, **kw})


@pytest_asyncio.fixture
async def env(monkeypatch):
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    db = client[f"dhara_test_missing_{uuid.uuid4().hex[:8]}"]
    sent = {"push": [], "mail": []}

    async def fake_push(**kw):
        sent["push"].append(kw)

    async def fake_mail(**kw):
        if kw["to"].startswith("bad"):
            raise HTTPException(502, "no")
        sent["mail"].append(kw)
        return "id"

    monkeypatch.setenv("PUBLIC_BASE_URL", "https://example.com")
    with patch.object(ms, "db", db), patch.object(ar, "db", db), patch.object(inbox, "_db", lambda: db), \
            patch.object(ar, "send_push", AsyncMock(side_effect=fake_push)), \
            patch.object(mailer, "send_email", AsyncMock(side_effect=fake_mail)), \
            patch.object(mailer, "email_configured", lambda: True), \
            patch("services.outbound_guard.should_send", lambda c: True), \
            patch("fir_storage.download_evidence", AsyncMock(return_value=(b"jpg", "image/jpeg"))):
        await db.users.insert_many([{"id": OWNER["id"], "name": "Asha Rao"}, {"id": "u-app", "email": "app@example.com"}])
        await db.missing_media.insert_one({"_id": f"{OWNER['id']}:{DRAFT}", "user_id": OWNER["id"],
                                           "photos": [{"file_id": "f1", "storage_path": "x"}]})
        await db.trusted_circle_links.insert_many([
            _link(1, invitee_user_id="u-app", contact_email=None), _link(2), _link(3, status="pending"),
            _link(4, owner_id="u-other"), _link(5, contact_email="bad@example.com")])
        yield db, sent
    await client.drop_database(db.name)
    client.close()


def _key(mail):
    return mail["html"].split("/missing-alert?k=")[1].split('"')[0].split("&")[0]


async def _seen(key):
    return await ms.shared_page(key, Response())


@pytest.mark.asyncio
async def test_app_user_gets_alert_and_email_others_get_email(env):
    db, sent = env
    out = await ms.tell_circle(_body("l1", "l2"), OWNER)
    assert out["missed"] == [] and {(p["link_id"], p["app"], p["email"]) for p in out["people"]} == {
        ("l1", True, True), ("l2", False, True)}
    push = sent["push"][0]["data"]
    assert push["title"] == "🔎 Ravi Kumar is missing" and push["message"] == "Asha is asking for your help."
    assert "Station" not in str(push)      # nothing about the place on a locked screen
    alert = await db.safety_alerts.find_one({})
    assert alert["payload"] == {"share_id": (await db.missing_shares.find_one({}))["id"]}
    shown = await ar.get_alert(alert["id"], {"id": "u-app"})
    page = await _seen(shown["missing_key"])
    assert page["name"] == "Ravi Kumar" and page["has_photo"] and page["owner_name"] == "Asha" and page["poster"] is None
    assert (await ms.shared_photo(shown["missing_key"])).body == b"jpg"
    assert "9800000001" in sent["mail"][0]["html"]


@pytest.mark.asyncio
async def test_only_accepted_people_of_my_own_circle(env):
    db, sent = env
    for ids in (["l3"], ["l4"], ["l2", "l4"]):
        with pytest.raises(HTTPException) as e:
            await ms.tell_circle(_body(*ids), OWNER)
        assert e.value.status_code == 409
    with pytest.raises(HTTPException):
        await ms.tell_circle(_body("l2"), {"id": "guest_1", "is_guest": True})
    assert not sent["mail"] and await db.missing_shares.count_documents({}) == 0


@pytest.mark.asyncio
async def test_someone_not_reached_is_named_and_not_called_told(env):
    out = await ms.tell_circle(_body("l2", "l5"), OWNER)
    assert out["missed"] == ["l5"] and [p["link_id"] for p in out["people"]] == ["l2"]


@pytest.mark.asyncio
async def test_a_double_tap_sends_once_but_the_poster_still_goes(env):
    _, sent = env
    await ms.tell_circle(_body("l2"), OWNER)
    await ms.tell_circle(_body("l2"), OWNER)
    assert len(sent["mail"]) == 1 and (await _seen(_key(sent["mail"][0])))["poster"] is None
    await ms.tell_circle(_body("l2", poster=POSTER), OWNER)
    assert len(sent["mail"]) == 2
    assert (await _seen(_key(sent["mail"][1])))["poster"]["fir_number"] == "12/2027"


@pytest.mark.asyncio
async def test_no_poster_of_a_child_or_without_an_fir(env):
    for age in (17, None):
        with pytest.raises(HTTPException) as e:
            await ms.tell_circle(_body("l2", age_years=age, poster=POSTER), OWNER)
        assert e.value.status_code == 422
    with pytest.raises(ValidationError):
        _body("l2", poster={**POSTER, "fir_number": ""})
    await ms.tell_circle(_body("l2", age_years=15), OWNER)   # a message about a child is fine


@pytest.mark.asyncio
async def test_found_tells_the_same_people_once_and_takes_everything_away(env):
    db, sent = env
    await ms.tell_circle(_body("l1", "l2", poster=POSTER), OWNER)
    key = _key(sent["mail"][1])
    sent["mail"].clear(); sent["push"].clear()
    out = await ms.close_share(DRAFT, ms.CloseIn(tell=True), OWNER)
    assert all(p["found_told"] for p in out["people"]) and len(sent["mail"]) == 2 and len(sent["push"]) == 1
    assert sent["push"][0]["data"]["title"] == "✅ Ravi Kumar is found"
    await ms.close_share(DRAFT, ms.CloseIn(tell=True), OWNER)
    assert len(sent["mail"]) == 2
    assert await _seen(key) == {"open": False, "found": True, "name": "Ravi Kumar", "poster": True}
    with pytest.raises(HTTPException):
        await ms.shared_photo(key)
    row = await db.missing_shares.find_one({})
    assert row["details"] == {"name": "Ravi Kumar"} and row["poster"] is None
    assert [a["type"] for a in await ar.list_alerts("active", {"id": "u-app"})] == []


@pytest.mark.asyncio
async def test_closing_without_telling_never_says_found(env):
    _, sent = env
    await ms.tell_circle(_body("l2"), OWNER)
    key = _key(sent["mail"][0])
    await ms.close_share(DRAFT, ms.CloseIn(tell=False), OWNER)
    assert len(sent["mail"]) == 1 and (await _seen(key))["found"] is False
    # A new search later is a new share: old links stay closed.
    await ms.tell_circle(_body("l2"), OWNER)
    with pytest.raises(HTTPException):
        await _seen(key)


@pytest.mark.asyncio
async def test_taken_out_of_the_circle_closes_the_link(env):
    db, sent = env
    await ms.tell_circle(_body("l2"), OWNER)
    await db.trusted_circle_links.update_one({"id": "l2"}, {"$set": {"status": "revoked"}})
    for key in (_key(sent["mail"][0]), "x" * 43, "short"):
        with pytest.raises(HTTPException) as e:
            await _seen(key)
        assert e.value.status_code == 404


@pytest.mark.asyncio
async def test_photo_only_when_ticked_and_gone_when_removed(env):
    db, sent = env
    await ms.tell_circle(_body("l2", show_photo=False), OWNER)
    key = _key(sent["mail"][0])
    assert (await _seen(key))["has_photo"] is False
    await db.missing_shares.update_one({}, {"$set": {"show_photo": True}})
    assert (await _seen(key))["has_photo"] is True
    await db.missing_media.update_one({}, {"$set": {"photos": []}})
    assert (await _seen(key))["has_photo"] is False


def test_account_deletion_covers_it():
    src = open(account_deletion.__file__, encoding="utf-8").read()
    assert '("missing_shares",        {"owner_id": user_id})' in src
