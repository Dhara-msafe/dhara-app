"""Referrals by Dhara ID.

A person shares their Dhara ID (or an invite link carrying it). When a new
account is created with that ID as its referral code, the new account stores
``referred_by`` = the referrer's internal account id.

Privacy rules:
- Typing or sending a Dhara ID never reveals anything about its owner: an
  unknown or wrong code is silently ignored, and sign-up looks the same.
- The referrer only ever sees a COUNT of people who joined, never their
  names, emails or phone numbers.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional

from services.dhara_id import is_valid

_STRIP = re.compile(r"[^0-9A-Z]")


def normalize_code(code: Optional[str]) -> Optional[str]:
    """'dh 7k4m 92qx' / 'DH7K4M92QX' / 'DH-7K4M-92QX' -> 'DH-7K4M-92QX'."""
    if not code:
        return None
    raw = _STRIP.sub("", str(code).upper())
    if raw.startswith("DH"):
        raw = raw[2:]
    if len(raw) != 8:
        return None
    value = f"DH-{raw[:4]}-{raw[4:]}"
    return value if is_valid(value) else None


async def attach_referral(db, doc: dict, code: Optional[str]) -> None:
    """Set ``referred_by`` on a NEW account doc (before insert). Never raises."""
    try:
        did = normalize_code(code)
        if not did:
            return
        ref = await db.users.find_one({"dhara_id": did}, {"_id": 0, "id": 1, "is_guest": 1})
        if not ref or ref.get("is_guest") or ref.get("id") == doc.get("id"):
            return
        doc["referred_by"] = ref["id"]
        doc["referred_at"] = datetime.now(timezone.utc).isoformat()
    except Exception:
        return


async def joined_count(db, user_id: str) -> int:
    return await db.users.count_documents({"referred_by": user_id, "is_guest": {"$ne": True}})
