"""DHARA file storage on an S3-compatible bucket (AWS Lightsail bucket, Mumbai).

Replaces Emergent Object Storage for every upload in the app: profile photos,
FIR evidence, scans, missing-person photos, Evidence Locker backups and
consultation-notetaker audio.

Turned on by setting S3_BUCKET on the server. When S3_BUCKET is empty the old
Emergent client is used, so Railway keeps working unchanged until it is
switched off.

Settings (server environment):
  S3_BUCKET             bucket name, e.g. dhara-files-mumbai       (required)
  S3_REGION             default ap-south-1 (Mumbai)
  S3_ENDPOINT_URL       optional; default is AWS's own S3 endpoint for the
                        region, which is what Lightsail buckets use
  S3_ACCESS_KEY_ID      bucket access key (Lightsail > bucket > Permissions)
  S3_SECRET_ACCESS_KEY  its secret; typed onto the server by the owner only
If the two key settings are empty, boto3's normal lookup is used
(AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, ~/.aws, instance role).

Errors are raised as requests.HTTPError carrying the HTTP status (404, 403,
5xx...) so existing callers that were written for the Emergent client keep
their behaviour (e.g. "404 on delete = already gone").
"""
from __future__ import annotations

import logging
import os
import threading

import requests

logger = logging.getLogger("s3_storage")

_client = None
_lock = threading.Lock()


def bucket() -> str:
    return (os.environ.get("S3_BUCKET") or "").strip()


def enabled() -> bool:
    return bool(bucket())


def _get_client():
    global _client
    if _client is not None:
        return _client
    with _lock:
        if _client is None:
            import boto3
            from botocore.config import Config

            region = (os.environ.get("S3_REGION") or "ap-south-1").strip()
            kwargs = {
                "region_name": region,
                "config": Config(
                    signature_version="s3v4",
                    retries={"max_attempts": 3, "mode": "standard"},
                    connect_timeout=10,
                    read_timeout=120,
                ),
            }
            endpoint = (os.environ.get("S3_ENDPOINT_URL") or "").strip()
            if endpoint:
                kwargs["endpoint_url"] = endpoint
            key_id = (os.environ.get("S3_ACCESS_KEY_ID") or "").strip()
            secret = (os.environ.get("S3_SECRET_ACCESS_KEY") or "").strip()
            if key_id and secret:
                kwargs["aws_access_key_id"] = key_id
                kwargs["aws_secret_access_key"] = secret
            _client = boto3.client("s3", **kwargs)
    return _client


def _as_http_error(exc: Exception, op: str) -> requests.HTTPError:
    """Turn a botocore error into requests.HTTPError with a real status code."""
    status = 502
    code = type(exc).__name__
    resp_meta = getattr(exc, "response", None) or {}
    if isinstance(resp_meta, dict):
        status = int(resp_meta.get("ResponseMetadata", {}).get("HTTPStatusCode") or status)
        code = resp_meta.get("Error", {}).get("Code") or code
        if code in ("NoSuchKey", "404", "NotFound"):
            status = 404
    fake = requests.Response()
    fake.status_code = status
    fake.reason = str(code)
    err = requests.HTTPError(f"S3 {op} failed: {status} {code}", response=fake)
    return err


def check_sync() -> None:
    """Startup check: can we reach the bucket with the given key?"""
    try:
        _get_client().head_bucket(Bucket=bucket())
    except Exception as e:  # noqa: BLE001
        raise _as_http_error(e, "head_bucket") from e


def put_sync(path: str, data: bytes, content_type: str) -> dict:
    try:
        _get_client().put_object(
            Bucket=bucket(),
            Key=path,
            Body=data,
            ContentType=content_type or "application/octet-stream",
        )
    except Exception as e:  # noqa: BLE001
        raise _as_http_error(e, "put") from e
    return {"path": path, "size": len(data)}


def get_sync(path: str) -> tuple[bytes, str]:
    try:
        obj = _get_client().get_object(Bucket=bucket(), Key=path)
        return obj["Body"].read(), obj.get("ContentType") or "application/octet-stream"
    except Exception as e:  # noqa: BLE001
        raise _as_http_error(e, "get") from e


def delete_sync(path: str) -> None:
    """S3 delete is idempotent (deleting a missing key succeeds)."""
    try:
        _get_client().delete_object(Bucket=bucket(), Key=path)
    except Exception as e:  # noqa: BLE001
        raise _as_http_error(e, "delete") from e


def delete_prefix_sync(prefix: str) -> int:
    """Delete every object under a folder-like prefix. Returns count deleted.

    Used by account deletion so no files of a deleted user stay behind.
    Refuses short/empty prefixes so it can never wipe the whole bucket.
    """
    prefix = (prefix or "").strip()
    if len(prefix) < 12 or not prefix.endswith("/"):
        raise ValueError("refusing unsafe prefix delete")
    client = _get_client()
    deleted = 0
    try:
        paginator = client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=bucket(), Prefix=prefix):
            keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
            if not keys:
                continue
            res = client.delete_objects(Bucket=bucket(), Delete={"Objects": keys, "Quiet": True})
            errs = res.get("Errors") or []
            deleted += len(keys) - len(errs)
            if errs:
                logger.warning("[s3_storage] %d objects could not be deleted under a user prefix", len(errs))
    except Exception as e:  # noqa: BLE001
        raise _as_http_error(e, "delete_prefix") from e
    return deleted
