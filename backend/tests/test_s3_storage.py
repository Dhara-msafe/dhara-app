"""S3 bucket storage (Lightsail bucket) — runs against moto's fake S3."""
import asyncio
import os

import pytest
import requests

moto = pytest.importorskip("moto")


@pytest.fixture()
def bucket(monkeypatch):
    monkeypatch.setenv("S3_BUCKET", "dhara-test-bucket")
    monkeypatch.setenv("S3_REGION", "ap-south-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with moto.mock_aws():
        import boto3
        from services import s3_storage
        s3_storage._client = None
        boto3.client("s3", region_name="ap-south-1").create_bucket(
            Bucket="dhara-test-bucket",
            CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        yield s3_storage
        s3_storage._client = None


def test_put_get_delete_roundtrip(bucket):
    import fir_storage
    meta = asyncio.run(fir_storage.upload_evidence("u1", "s1", "a.jpg", b"img", "image/jpeg"))
    assert meta["storage_path"].startswith("dhara-legal-aid/uploads/u1/")
    data, ct = asyncio.run(fir_storage.download_evidence(meta["storage_path"]))
    assert data == b"img" and ct == "image/jpeg"
    asyncio.run(fir_storage.delete_raw_object_strict(meta["storage_path"]))
    asyncio.run(fir_storage.delete_raw_object_strict(meta["storage_path"]))  # idempotent
    with pytest.raises(requests.HTTPError) as e:
        asyncio.run(fir_storage.download_evidence(meta["storage_path"]))
    assert e.value.response.status_code == 404


def test_profile_photo_path(bucket):
    from services import object_storage
    asyncio.run(object_storage.put_object("msafe-legal-aid/uploads/u2/profile_1.jpg", b"x", "image/jpeg"))
    assert asyncio.run(object_storage.get_object("msafe-legal-aid/uploads/u2/profile_1.jpg"))[0] == b"x"


def test_prefix_delete_only_that_user(bucket):
    import fir_storage
    for p in ("msafe-legal-aid/uploads/u3/a.jpg", "msafe-legal-aid/uploads/u3/b.jpg",
              "msafe-legal-aid/uploads/u30/c.jpg"):
        asyncio.run(fir_storage.put_raw_bytes(p, b"1", "image/jpeg"))
    assert asyncio.run(fir_storage.delete_user_prefix("msafe-legal-aid/uploads/u3/")) == 2
    assert asyncio.run(fir_storage.get_raw_bytes("msafe-legal-aid/uploads/u30/c.jpg"))[0] == b"1"
    with pytest.raises(ValueError):
        bucket.delete_prefix_sync("")


def test_dhara_id_folders_and_account_deletion(bucket, monkeypatch):
    """Dec 2026: a real account's files go under users/<Dhara ID>/ and are
    removed with the account; other people's folders are untouched."""
    mm = pytest.importorskip("mongomock_motor")
    for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-folders",
                     EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
        os.environ.setdefault(k, v)
    import dependencies
    import fir_storage
    from services import dhara_id
    from account_deletion import hard_delete_user
    db = mm.AsyncMongoMockClient()["dhara_qa_folders"]
    monkeypatch.setattr(dependencies, "db", db)

    async def go():
        await dhara_id.ensure_index(db)
        await db.users.insert_one({"id": "sai", "email": "sai@x.in", "name": "Sai"})
        await db.users.insert_one({"id": "other", "email": "o@x.in", "name": "O"})
        fir = await fir_storage.upload_evidence("sai", "sess1", "a.jpg", b"1", "image/jpeg")
        scan = await fir_storage.upload_evidence("sai", "scan", "s.jpg", b"2", "image/jpeg")
        other = await fir_storage.upload_evidence("other", "sess2", "b.jpg", b"3", "image/jpeg")
        did = (await db.users.find_one({"id": "sai"}))["dhara_id"]
        assert fir["storage_path"].startswith(f"users/{did}/fir/")
        assert scan["storage_path"].startswith(f"users/{did}/scans/")
        await hard_delete_user(db, "sai")  # no FIR drafts kept -> whole folder goes
        for p in (fir["storage_path"], scan["storage_path"]):
            with pytest.raises(requests.HTTPError):
                await fir_storage.download_evidence(p)
        assert (await fir_storage.download_evidence(other["storage_path"]))[0] == b"3"
    asyncio.run(go())
