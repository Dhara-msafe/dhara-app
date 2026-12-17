"""Delete account = 30-day cool-off (17 Dec 2026).

schedule_deletion marks the account and signs it out, a sign-in within the
30 days cancels it, and run_due_deletions erases it once the 30 days are over.
Runs on mongomock, no network (email + Firebase are best effort and skipped).
"""
import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

mm = pytest.importorskip("mongomock_motor")
for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-cooloff",
                 EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)


@pytest.fixture()
def db(monkeypatch):
    import dependencies
    d = mm.AsyncMongoMockClient()["dhara_qa_cooloff"]
    monkeypatch.setattr(dependencies, "db", d)
    return d


def _user(uid="u1", **extra):
    return {"id": uid, "email": f"{uid}@x.in", "name": "Sai", "token_version": 0, **extra}


def test_schedule_marks_signs_out_and_keeps_data(db):
    from account_deletion import schedule_deletion, COOL_OFF_DAYS

    async def go():
        await db.users.insert_one(_user())
        await db.bookmarks.insert_one({"user_id": "u1", "x": 1})
        u = await db.users.find_one({"id": "u1"}, {"_id": 0})
        out = await schedule_deletion(db, u, source="app")
        assert out["scheduled"] is True and out["days"] == COOL_OFF_DAYS
        due = datetime.fromisoformat(out["delete_on"])
        assert timedelta(days=29, hours=23) < due - datetime.now(timezone.utc) <= timedelta(days=30)
        after = await db.users.find_one({"id": "u1"})
        assert after["deletion_due_at"] == out["delete_on"]
        assert after["token_version"] == 1           # signed out everywhere
        assert await db.bookmarks.count_documents({"user_id": "u1"}) == 1   # nothing erased yet
        # Asking again keeps the first date.
        again = await schedule_deletion(db, after, source="web")
        assert again["delete_on"] == out["delete_on"]
    asyncio.run(go())


def test_sign_in_within_30_days_cancels(db):
    from account_deletion import schedule_deletion, cancel_deletion_if_pending, run_due_deletions

    async def go():
        await db.users.insert_one(_user())
        u = await db.users.find_one({"id": "u1"}, {"_id": 0})
        await schedule_deletion(db, u, source="app")
        u = await db.users.find_one({"id": "u1"}, {"_id": 0})
        clean, restored = await cancel_deletion_if_pending(db, u)
        assert restored is True and "deletion_due_at" not in clean
        stored = await db.users.find_one({"id": "u1"})
        assert "deletion_due_at" not in stored and stored.get("deletion_cancelled_at")
        # A normal sign-in with nothing pending changes nothing.
        _, again = await cancel_deletion_if_pending(db, clean)
        assert again is False
        # Even 31 days later the sweep leaves the account alone.
        n = await run_due_deletions(db, now=datetime.now(timezone.utc) + timedelta(days=31))
        assert n == 0 and await db.users.count_documents({"id": "u1"}) == 1
    asyncio.run(go())


def test_sweep_erases_only_after_30_days(db):
    from account_deletion import schedule_deletion, run_due_deletions

    async def go():
        await db.users.insert_one(_user("u1"))
        await db.users.insert_one(_user("u2"))
        for uid in ("u1", "u2"):
            await db.bookmarks.insert_one({"user_id": uid})
            await db.fir_drafts.insert_one({"user_id": uid})
        u = await db.users.find_one({"id": "u1"}, {"_id": 0})
        await schedule_deletion(db, u, source="app")
        now = datetime.now(timezone.utc)
        assert await run_due_deletions(db, now=now + timedelta(days=29)) == 0
        assert await db.users.count_documents({"id": "u1"}) == 1
        assert await run_due_deletions(db, now=now + timedelta(days=30, minutes=1)) == 1
        assert await db.users.count_documents({"id": "u1"}) == 0
        assert await db.bookmarks.count_documents({"user_id": "u1"}) == 0
        # FIR drafts go now too (no second 30-day wait after the cool-off).
        assert await db.fir_drafts.count_documents({"user_id": "u1"}) == 0
        # Someone else's account is untouched.
        assert await db.users.count_documents({"id": "u2"}) == 1
        assert await db.bookmarks.count_documents({"user_id": "u2"}) == 1
        assert await db.fir_drafts.count_documents({"user_id": "u2"}) == 1
    asyncio.run(go())


def test_firebase_delete_is_best_effort():
    from account_deletion import delete_firebase_sign_in
    assert asyncio.run(delete_firebase_sign_in(None)) == "none"
    # No service account / project in tests -> reported, never raised.
    assert asyncio.run(delete_firebase_sign_in("abc")) in ("not_set_up",) or \
        asyncio.run(delete_firebase_sign_in("abc")).startswith("failed:")


def test_emails_and_labels():
    import mailer
    s, h = mailer.account_deletion_scheduled_email(name="Sai", delete_on="16 January 2027")
    assert "16 January 2027" in s and "sign in" in h.lower()
    mailer._assert_safe_email(s, h)
    s2, h2 = mailer.account_deletion_cancelled_email(name="Sai")
    mailer._assert_safe_email(s2, h2)
    s3, h3 = mailer.account_deleted_email(name="Sai")
    mailer._assert_safe_email(s3, h3)
    assert mailer._email_type(s) == "Delete account: 30-day notice"
    assert mailer._email_type(s2) == "Delete account: cancelled by sign-in"
    assert mailer._email_type(s3) == "Delete account: done"
    assert mailer._email_type("Confirm deletion of your Dhara account") == "Delete-account code"
