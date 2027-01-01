"""Said "I'm under 18" after signing in: a new account with no date of birth is
erased at once, an older one gets the normal 30 days, others can't use this."""
import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

mm = pytest.importorskip("mongomock_motor")


@pytest.fixture()
def router(monkeypatch):
    for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-u18",
                     DB_NAME="dhara_qa_u18", EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
        os.environ.setdefault(k, v)
    import server  # noqa: F401
    from api import auth_router
    monkeypatch.setattr(auth_router, "db", mm.AsyncMongoMockClient()["dhara_qa_u18"])
    return auth_router


def _user(uid, days=0, **kw):
    return {"id": uid, "email": f"{uid}@example.com", "name": "Test",
            "created_at": (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(), **kw}


def _close(router, user):
    async def run():
        db = router.db
        await db.users.insert_many([dict(user), _user("someone-else")])
        await db.terms_acknowledgements.insert_one({"user_id": user["id"], "email": user["email"]})
        try:
            out = await router.close_under_18_account(dict(user))
        except HTTPException as e:
            out = e.status_code
        left = [u["id"] async for u in db.users.find({})]
        assert "someone-else" in left
        return out, await db.users.find_one({"id": user["id"]}), await db.terms_acknowledgements.count_documents({})
    return asyncio.run(run())


def test_new_account_without_a_birth_date_is_erased_at_once(router):
    assert _close(router, _user("new")) == ({"deleted": True}, None, 0)


def test_older_account_without_a_birth_date_gets_the_30_days(router):
    out, row, _ = _close(router, _user("old", days=40))
    assert out["scheduled"] and row["deletion_source"] == "under_18"


@pytest.mark.parametrize("extra", [{"dob": "1990-01-01"}, {"is_guest": True}])
def test_adults_and_guests_cannot_be_closed_here(router, extra):
    out, row, _ = _close(router, _user("x", **extra))
    assert out == 409 and "deletion_due_at" not in row
