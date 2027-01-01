"""Optional uses are separate and off by default; the dashboard shows chat text
only with the person's own yes; a guest can erase everything. In-memory Mongo."""
import asyncio
import os
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

mm = pytest.importorskip("mongomock_motor")


@pytest.fixture()
def env(monkeypatch):
    for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-purposes",
                     DB_NAME="dhara_qa_purposes", EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
        os.environ.setdefault(k, v)
    import server
    from api import admin_dashboard_router, auth_router
    db = mm.AsyncMongoMockClient()["dhara_qa_purposes"]
    for mod in (server, admin_dashboard_router, auth_router):
        monkeypatch.setattr(mod, "db", db)
    monkeypatch.setattr(admin_dashboard_router, "_require", lambda *a, **k: None)
    return db


def _now():
    return datetime.now(timezone.utc).isoformat()


async def _ask(db, uid, text):
    await db.messages.insert_one({"id": uid + "-q", "role": "user", "user_id": uid, "session_id": uid, "content": text, "created_at": _now()})
    await db.messages.insert_one({"id": uid + "-a", "role": "assistant", "user_id": uid, "session_id": uid, "content": "answer to " + text, "status": "ok", "created_at": _now()})


def test_chat_text_is_hidden_until_the_person_agrees(env):
    from api.admin_dashboard_router import NOT_SHARED, dash_ask

    async def run():
        await env.users.insert_one({"id": "no", "consent_purposes": {"core": True, "analytics": True}})
        await env.users.insert_one({"id": "yes", "consent_purposes": {"core": True, "review": True}})
        for uid in ("no", "yes", "deleted"):
            await _ask(env, uid, f"secret {uid}")
        out = await dash_ask(None, 7, "", 200, None)
        text = {r["question"]: r["answer"] for r in out["rows"]}
        assert text == {NOT_SHARED: "", "secret yes": "answer to secret yes"}
        assert out["total"] == 3
    asyncio.run(run())


def test_staff_reading_is_off_by_default_and_older_apps_do_not_change_it(env):
    import server

    async def run():
        assert server.ConsentPurposesIn().model_dump() == {"core": True, "analytics": False, "updates": False, "review": False}
        await env.users.insert_one({"id": "u"})

        async def save(**kw):
            me = await env.users.find_one({"id": "u"})
            return (await server.update_privacy_choices(server.PrivacyChoicesIn(**kw), me))["consent_purposes"]
        assert (await save(analytics=False, updates=False))["review"] is False
        assert (await save(analytics=False, updates=False, review=True))["review"] is True
        assert (await save(analytics=True, updates=False))["review"] is True
        assert (await save(analytics=True, updates=False, review=False)) == {"core": True, "analytics": True, "updates": False, "review": False}
    asyncio.run(run())


def test_a_guest_erases_everything_at_once_with_no_password(env):
    from api.auth_router import DeleteAccountIn, delete_account_in_app

    async def run():
        guest = {"id": "guest_1", "is_guest": True, "email": "guest_1@guest.dhara.local", "password_hash": ""}
        await env.users.insert_one(dict(guest))
        await _ask(env, "guest_1", "mine")
        await _ask(env, "other", "not mine")
        assert await delete_account_in_app(DeleteAccountIn(), guest) == {"deleted": True}
        assert await env.users.count_documents({"id": "guest_1"}) == 0
        assert await env.messages.count_documents({"user_id": "guest_1"}) == 0
        assert await env.messages.count_documents({"user_id": "other"}) == 2
        assert (await env.consent_log.find_one({"user_id": "guest_1"}))["event"] == "withdrawal"
    asyncio.run(run())


def test_an_account_without_a_password_still_needs_the_email_code(env):
    from api.auth_router import DeleteAccountIn, delete_account_in_app
    with pytest.raises(HTTPException) as e:
        asyncio.run(delete_account_in_app(DeleteAccountIn(), {"id": "g", "password_hash": ""}))
    assert e.value.detail["code"] == "use_email_code"


def test_no_guest_session_for_someone_under_18(env):
    from api.auth_router import GuestStartIn, start_guest
    with pytest.raises(HTTPException) as e:
        asyncio.run(start_guest(GuestStartIn(age_confirmed_18=False), None))
    assert e.value.status_code == 403
