"""Locks each saved file of an account's copy (29 Dec 2026).

AES-256-GCM. The server key (ACCOUNT_COPY_KEY, 32 bytes in base64) is a server
setting, never in the database or in GitHub, so a copy of the database alone
cannot be read. Each account + file gets its own key, and the owner and file
name are tied in: a row moved to another account does not open.
"""
from __future__ import annotations

import base64
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def _master() -> bytes | None:
    try:
        raw = base64.b64decode(os.environ.get("ACCOUNT_COPY_KEY", ""), validate=True)
    except Exception:
        return None
    return raw if len(raw) == 32 else None


def available() -> bool:
    return _master() is not None


def _box(user_id: str, item: str) -> tuple[AESGCM, bytes]:
    who = f"{user_id}\x00{item}".encode()
    master = _master()
    if master is None:
        raise RuntimeError("ACCOUNT_COPY_KEY is not set")
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"dhara-account-copy-v1\x00" + who).derive(master)
    return AESGCM(key), who


def lock(user_id: str, item: str, text: str) -> bytes:
    box, who = _box(user_id, item)
    nonce = os.urandom(12)
    return nonce + box.encrypt(nonce, text.encode("utf-8"), who)


def unlock(user_id: str, item: str, blob: bytes) -> str:
    box, who = _box(user_id, item)
    return box.decrypt(bytes(blob[:12]), bytes(blob[12:]), who).decode("utf-8")
