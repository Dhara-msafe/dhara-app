"""Account copy (29 Dec 2026, Callistus): sign in again, find everything as before.

Uninstalling DHARA wipes what lives only on the phone. The app keeps a locked
copy of it here, one row per account and file, and puts it back after sign-in.

  settings   ordinary choices (interests, switches, tour already seen)
  private    safety plan, safety phrases, notices, missing person answers,
             fraud checklist. Taken ONLY after the person said yes in the app
             (users.account_copy_ok); saying no later deletes them here.

Collections
  account_copies    {user_id, item, private, blob (locked) or removed, size, updated_at}
  account_copy_log  {user_id, action, items, at}: who opened or changed a copy,
                    names only, never contents. Removed by itself after a year
                    (DPDP Rule 6), so it is not deleted with the account.

Deleted with the account (account_deletion.py). Shown in My data and included
in the export (server.py). Guests have no account, so no copy.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from dependencies import db, current_user
from services import account_copy_crypto as crypto

logger = logging.getLogger("account_copy")
router = APIRouter(prefix="/account-copy")

SETTINGS = frozenset({
    "interests", "shield_checkin", "alert_recording", "shake", "shield_discreet",
    "family_journey_on", "my_files_marks", "read_aloud", "guide", "language_asked",
})
PRIVATE = frozenset({
    "safety_plan", "code_phrase", "hide_phrase", "notices",
    "missing_answers", "missing_support", "fraud_checklist",
})
MAX_ITEM = 400_000          # 25 long notices fit with room to spare
MAX_BODY = 2_000_000
LOG_KEEP_S = 365 * 24 * 3600
NOTICE_VERSION = "account-copy-1"


async def ensure_indexes(database) -> None:
    await database.account_copies.create_index([("user_id", 1), ("item", 1)], unique=True, name="account_copies_owner")
    await database.account_copy_log.create_index("at", expireAfterSeconds=LOG_KEEP_S, name="account_copy_log_ttl")


def _owner(user: dict) -> str:
    if user.get("is_guest"):
        raise HTTPException(403, {"code": "guest", "message": "Sign in to keep a copy in your account."})
    if not crypto.available():
        raise HTTPException(503, {"code": "off", "message": "Not available right now."})
    return user["id"]


async def _log(user_id: str, action: str, items) -> None:
    await db.account_copy_log.insert_one(
        {"user_id": user_id, "action": action, "items": sorted(items), "at": datetime.now(timezone.utc)})


async def read_copy(user_id: str) -> dict[str, dict]:
    """{item: {value, updated_at}}. value None: removed on one of her phones, so the
    others remove it too. A row that does not open is left out, never fatal."""
    out: dict[str, dict] = {}
    if not crypto.available():
        return out
    async for row in db.account_copies.find({"user_id": user_id}, {"_id": 0}):
        if row.get("removed"):
            out[row["item"]] = {"value": None, "updated_at": row["updated_at"]}
            continue
        try:
            out[row["item"]] = {"value": crypto.unlock(user_id, row["item"], row["blob"]), "updated_at": row["updated_at"]}
        except Exception as e:
            logger.error("[account_copy] %s could not be opened: %s", row.get("item"), type(e).__name__)
    return out


@router.get("")
async def get_copy(user: dict = Depends(current_user)):
    uid = _owner(user)
    items = await read_copy(uid)
    if items:
        await _log(uid, "opened", items)
    return {"private_ok": user.get("account_copy_ok"), "items": items}


class CopyIn(BaseModel):
    # Text exactly as the phone keeps it; null: removed on this phone.
    items: dict[str, Optional[str]]


@router.put("")
async def put_copy(body: CopyIn, request: Request, user: dict = Depends(current_user)):
    uid = _owner(user)
    if int(request.headers.get("content-length") or 0) > MAX_BODY:
        raise HTTPException(413, {"code": "too_big", "message": "Too much to save at once."})
    unknown = set(body.items) - SETTINGS - PRIVATE
    if unknown:
        raise HTTPException(400, {"code": "unknown_item", "message": "Unknown item."})
    if set(body.items) & PRIVATE and user.get("account_copy_ok") is not True:
        raise HTTPException(403, {"code": "not_allowed", "message": "You have not agreed to keep a copy."})
    if any(v is not None and len(v.encode("utf-8")) > MAX_ITEM for v in body.items.values()):
        raise HTTPException(413, {"code": "too_big", "message": "Too much to save."})
    now = datetime.now(timezone.utc).isoformat()
    for item, value in body.items.items():
        if value is None:
            await db.account_copies.update_one(
                {"user_id": uid, "item": item},
                {"$set": {"private": item in PRIVATE, "removed": True, "size": 0, "updated_at": now},
                 "$unset": {"blob": ""}}, upsert=True)
        else:
            await db.account_copies.update_one(
                {"user_id": uid, "item": item},
                {"$set": {"private": item in PRIVATE, "blob": crypto.lock(uid, item, value),
                          "size": len(value), "updated_at": now},
                 "$unset": {"removed": ""}}, upsert=True)
    # "No" may have been tapped on another phone while this was being saved.
    if set(body.items) & PRIVATE:
        fresh = await db.users.find_one({"id": uid}, {"_id": 0, "account_copy_ok": 1}) or {}
        if fresh.get("account_copy_ok") is not True:
            await db.account_copies.delete_many({"user_id": uid, "private": True})
    if body.items:
        await _log(uid, "saved", body.items)
    return {"ok": True, "updated_at": now}


class ChoiceIn(BaseModel):
    on: bool
    language: str = "en"


@router.post("/choice")
async def set_choice(body: ChoiceIn, user: dict = Depends(current_user)):
    """Her yes or no to the private copy. No deletes it here straight away."""
    uid = _owner(user)
    now = datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"id": uid}, {"$set": {"account_copy_ok": body.on, "account_copy_ok_at": now}})
    await db.consent_log.insert_one({
        "user_id": uid, "anon_id": None, "notice_version": NOTICE_VERSION,
        "purposes": {"account_copy": body.on}, "language": body.language[:8],
        "timestamp": now, "event": "account_copy_on" if body.on else "account_copy_off",
    })
    deleted = 0
    if not body.on:
        deleted = (await db.account_copies.delete_many({"user_id": uid, "private": True})).deleted_count
        await _log(uid, "deleted", PRIVATE)
    return {"ok": True, "private_ok": body.on, "deleted": deleted}
