"""Dhara ID: a short, readable, unique ID for every real account.

Format: ``DH-XXXX-XXXX`` (e.g. ``DH-7K4M-92QX``). The 8 characters come from
an alphabet without look-alike characters (no 0/O, 1/I/L, U), so the ID can
be read out over the phone or typed by hand without mistakes. 30^8 is about
650 billion combinations; a unique index on ``users.dhara_id`` guarantees no
two accounts ever share one (a clash is simply retried).

The ID is a label for support and display only. It is NOT a secret, it is
never used to sign in, and no endpoint looks an account up by it.

Guest sessions (``is_guest``) never get one: they are throwaway 24-hour
trials, not accounts.

Where an ID is given:
- right after a new account is created (auth_router / firebase_auth_router),
- on any signed-in request by an older account that has none yet
  (dependencies.current_user), and
- once at server start for every account still missing one (backfill).
"""
from __future__ import annotations

import logging
import re
import secrets
from typing import Optional

from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)

ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"  # 30 chars, no 0 O 1 I L U
PREFIX = "DH"
FORMAT_RE = re.compile(r"^DH-[%s]{4}-[%s]{4}$" % (ALPHABET, ALPHABET))
INDEX_NAME = "users_dhara_id_unique"
MAX_TRIES = 8


def new_dhara_id() -> str:
    chars = "".join(secrets.choice(ALPHABET) for _ in range(8))
    return f"{PREFIX}-{chars[:4]}-{chars[4:]}"


def is_valid(value: Optional[str]) -> bool:
    return bool(value) and bool(FORMAT_RE.match(value))


async def ensure_index(db) -> None:
    """Unique only among accounts that HAVE an ID (others are skipped)."""
    await db.users.create_index(
        "dhara_id",
        unique=True,
        name=INDEX_NAME,
        partialFilterExpression={"dhara_id": {"$type": "string"}},
    )


async def ensure_dhara_id(db, user: Optional[dict]) -> Optional[str]:
    """Give ``user`` a Dhara ID if it has none. Updates ``user`` in place.

    Safe to call many times and from many requests at once: the write only
    happens when the account still has no ID, and the stored value is read
    back, so two racing requests always end up showing the same ID.
    """
    if not user or user.get("is_guest") or not user.get("id"):
        return None
    if user.get("dhara_id"):
        return user["dhara_id"]
    for _ in range(MAX_TRIES):
        candidate = new_dhara_id()
        try:
            await db.users.update_one(
                {"id": user["id"], "dhara_id": {"$exists": False}},
                {"$set": {"dhara_id": candidate}},
            )
        except DuplicateKeyError:
            continue  # another account already has this one: pick again
        stored = await db.users.find_one({"id": user["id"]}, {"_id": 0, "dhara_id": 1})
        value = (stored or {}).get("dhara_id")
        if value:
            user["dhara_id"] = value
            return value
        return None  # account vanished (deleted) between calls
    logger.warning("[dhara_id] could not assign an ID after %d tries", MAX_TRIES)
    return None


async def backfill(db, limit: int = 100000) -> int:
    """Give every non-guest account without a Dhara ID one. Returns count."""
    done = 0
    cursor = db.users.find(
        {"dhara_id": {"$exists": False}, "is_guest": {"$ne": True}},
        {"_id": 0, "id": 1, "is_guest": 1},
    ).limit(limit)
    async for u in cursor:
        if await ensure_dhara_id(db, u):
            done += 1
    return done


# ── Bucket folders ───────────────────────────────────────────────────────────
# Every file a person uploads goes under ONE folder named by their Dhara ID:
#   users/DH-7K4M-92QX/profile/   profile photos
#   users/DH-7K4M-92QX/fir/       FIR evidence + missing-person photos
#   users/DH-7K4M-92QX/scans/     document scan photos
# The folder name holds no name, email or phone. The bucket stays private and
# files are only ever served through the backend, never by a public link.
# Accounts without an ID (guests, anonymous calls) keep the old layout.

FOLDER_ROOT = "users"


def folder_for(dhara_id: str) -> str:
    return f"{FOLDER_ROOT}/{dhara_id}"


async def user_folder(db, user_id: Optional[str]) -> Optional[str]:
    """``users/<Dhara ID>`` for a real account, else None (use old layout)."""
    if not user_id:
        return None
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "dhara_id": 1, "is_guest": 1})
    did = await ensure_dhara_id(db, user)
    return folder_for(did) if did and is_valid(did) else None
