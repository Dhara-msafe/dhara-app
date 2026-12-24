"""My files: a delete is real (file and record), only the owner can do it, and
a storage failure never looks like success. Fake S3 (moto) + in-memory Mongo."""
import asyncio
import os

import pytest
import requests
from fastapi import HTTPException

moto = pytest.importorskip("moto")
mm = pytest.importorskip("mongomock_motor")

ME = {"id": "asha"}
OTHER = {"id": "ravi"}


@pytest.fixture()
def env(monkeypatch):
    for k, v in dict(S3_BUCKET="dhara-test-bucket", S3_REGION="ap-south-1",
                     AWS_ACCESS_KEY_ID="testing", AWS_SECRET_ACCESS_KEY="testing").items():
        monkeypatch.setenv(k, v)
    for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-my-files",
                     EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
        os.environ.setdefault(k, v)
    with moto.mock_aws():
        import boto3
        from services import s3_storage
        s3_storage._client = None
        boto3.client("s3", region_name="ap-south-1").create_bucket(
            Bucket="dhara-test-bucket",
            CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        import dependencies
        from api import fir_router, scan_router
        db = mm.AsyncMongoMockClient()["dhara_qa_myfiles"]
        for mod in (dependencies, fir_router, scan_router):
            monkeypatch.setattr(mod, "db", db)
        yield db
        s3_storage._client = None


def _status(coro):
    async def run():
        with pytest.raises(HTTPException) as e:
            await coro
        return e.value.status_code
    return run()


async def _put(path):
    import fir_storage
    await fir_storage.put_raw_bytes(path, b"x", "image/jpeg")


async def _stored(path):
    import fir_storage
    try:
        await fir_storage.get_raw_bytes(path)
        return True
    except requests.HTTPError:
        return False


def _break_storage(monkeypatch):
    from services import s3_storage

    def boom(_path):
        raise RuntimeError("storage down")
    monkeypatch.setattr(s3_storage, "delete_sync", boom)


async def _complaint(db, sid="s1", **extra):
    files = [{"file_id": f, "filename": f, "storage_path": f"p/{sid}/{f}"} for f in ("a", "b")]
    for f in files:
        await _put(f["storage_path"])
    await db.fir_sessions.insert_one({
        "session_id": sid, "user_id": ME["id"], "status": "active",
        "updated_at": "2026-12-24", "evidence_files": files, **extra})


def test_delete_complaint_removes_files_and_record(env):
    from api import fir_router as r

    async def go():
        await _complaint(env)
        assert await _status(r.fir_delete_session("s1", OTHER)) == 403
        assert await _status(r.fir_delete_session("s1", None)) == 401
        assert await _stored("p/s1/a")
        await r.fir_delete_session("s1", ME)
        assert not await _stored("p/s1/a") and not await _stored("p/s1/b")
        assert await env.fir_sessions.count_documents({}) == 0
        assert await _status(r.fir_delete_session("s1", ME)) == 404
    asyncio.run(go())


def test_complaint_stays_when_a_file_cannot_be_deleted(env, monkeypatch):
    from api import fir_router as r

    async def go():
        await _complaint(env)
        _break_storage(monkeypatch)
        assert await _status(r.fir_delete_session("s1", ME)) == 503
        assert await _status(r.fir_delete_evidence("s1", "a", ME)) == 503
        doc = await env.fir_sessions.find_one({"session_id": "s1"})
        assert len(doc["evidence_files"]) == 2
    asyncio.run(go())


def test_list_shows_more_than_20_and_no_cancelled(env):
    from api import fir_router as r

    async def go():
        for i in range(30):
            await env.fir_sessions.insert_one({
                "session_id": f"n{i}", "user_id": ME["id"], "updated_at": f"2026-12-{i:02d}",
                "status": "cancelled" if i < 5 else "active"})
        assert len(await r.fir_list_sessions(ME["id"], ME)) == 25
    asyncio.run(go())


@pytest.mark.parametrize("action,expected", [
    (None, "active"), ("skip", "active"), ("resume", "paused"), ("not_safe", "paused")])
def test_answering_ends_the_pause(env, monkeypatch, action, expected):
    from api import fir_router as r

    async def no_engine(**_):
        return {}
    monkeypatch.setattr(r, "process_turn", no_engine)

    async def go():
        await _complaint(env, status="paused")
        await r.fir_session_turn("s1", r.FirTurnIn(user_message="hi", action=action), ME)
        assert (await env.fir_sessions.find_one({"session_id": "s1"}))["status"] == expected
    asyncio.run(go())


def test_delete_scan(env, monkeypatch):
    from api import scan_router as r

    async def go():
        await _put("p/scan.jpg")
        await env.scan_history.insert_one({"id": "k1", "user_id": ME["id"], "photo_storage_path": "p/scan.jpg"})
        await env.scan_history.insert_one({"id": "k2", "user_id": ME["id"], "photo_storage_path": None})
        assert await _status(r.scan_history_delete("k1", OTHER)) == 403
        with monkeypatch.context() as m:
            _break_storage(m)
            assert await _status(r.scan_history_delete("k1", ME)) == 503
        assert await env.scan_history.count_documents({"id": "k1"}) == 1
        await r.scan_history_delete("k1", ME)
        await r.scan_history_delete("k2", ME)
        assert not await _stored("p/scan.jpg")
        assert await env.scan_history.count_documents({}) == 0
        assert await _status(r.scan_history_delete("k1", ME)) == 404
    asyncio.run(go())


def test_missing_person_photos_list_and_delete(env, monkeypatch):
    from missing_media import create_missing_media_router
    routes = {(r.path, m): r.endpoint for r in create_missing_media_router(env, None).routes for m in r.methods}
    list_all = routes[("/api/missing/photos", "GET")]
    delete = routes[("/api/missing/{draft_id}/photos/{file_id}", "DELETE")]

    async def go():
        for user, draft, fid in ((ME, "missing-1234", "f1"), (ME, "missing-1234-fir", "f2"), (OTHER, "missing-9999", "f3")):
            await _put(f"p/{fid}")
            await env.missing_media.insert_one({
                "_id": f"{user['id']}:{draft}", "user_id": user["id"], "count": 1, "created_at": "2026-12-24",
                "photos": [{"file_id": fid, "filename": "missing-person.jpg", "size": 1, "storage_path": f"p/{fid}"}]})
        mine = await list_all(user=ME)
        assert {(p.draft_id, p.file_id) for p in mine} == {("missing-1234", "f1"), ("missing-1234-fir", "f2")}
        assert "storage_path" not in mine[0].model_dump()
        assert await _status(delete("missing-9999", "f3", user=ME)) == 404
        with monkeypatch.context() as m:
            _break_storage(m)
            assert await _status(delete("missing-1234", "f1", user=ME)) == 503
        assert len(await list_all(user=ME)) == 2
        await delete("missing-1234", "f1", user=ME)
        await delete("missing-1234-fir", "f2", user=ME)
        assert not await _stored("p/f1") and not await _stored("p/f2") and await _stored("p/f3")
        assert await list_all(user=ME) == []
        assert (await env.missing_media.find_one({"_id": "asha:missing-1234"}))["count"] == 0
    asyncio.run(go())
