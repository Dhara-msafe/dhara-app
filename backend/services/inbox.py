"""Notifications inbox: one saved copy of every notification a user gets.

21 Dec 2026 (Callistus): the bell on Home must list EVERY notification that
was sent to this user, in three sections:
  * New          - saved notifications not opened yet
  * Invitations  - trusted circle / family invitations waiting for an answer
                   (read live from trusted_circle_links, never copied here)
  * Completed    - notifications already opened + invitations answered

Before this, only safety alerts about someone else's trip were kept; pushes
such as "Invitation accepted", check-in reminders, "Your trusted circle was
told" and "A law you saved has changed" were shown once on the phone and then
lost.

How it is filled
  * push.send_push() calls record() for every recipient before it tries FCM,
    so a user with no Android phone registered (web, iPhone) still sees it.
  * alerts_router.create_alert_and_notify() calls record() itself with the
    alert id (always, even when that person muted push) and tells send_push
    to skip its own copy (data["inbox"] = "0").
  * Pushes about a pending invitation also pass inbox "0": the Invitations
    section reads the invitation itself, so it is never listed twice.

Collection user_notifications
  id, user_id, type, title, message, action_url, urgent (bool), alert_id,
  dedupe (idempotency key, unique per user when present), created_at,
  read_at, cleared_at

Never raises: a failure to save must never stop the notification itself.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Iterable, Optional

logger = logging.getLogger("inbox")

_indexes_ready = False


def _db():
    from dependencies import db  # lazy: avoids an import cycle at startup
    return db


async def _ensure_indexes(db) -> None:
    global _indexes_ready
    if _indexes_ready:
        return
    try:
        await db.user_notifications.create_index(
            [("user_id", 1), ("created_at", -1)], name="user_notifications_user")
        await db.user_notifications.create_index(
            [("user_id", 1), ("dedupe", 1)], unique=True, name="user_notifications_dedupe",
            partialFilterExpression={"dedupe": {"$type": "string"}})
        await db.user_notifications.create_index("alert_id", name="user_notifications_alert", sparse=True)
        _indexes_ready = True
    except Exception as e:
        logger.warning("[inbox] index creation failed: %s", type(e).__name__)


def _type_from(data: dict) -> str:
    t = str(data.get("alert_type") or data.get("type") or "").strip()
    if t:
        return t[:40]
    url = str(data.get("action_url") or "")
    if url.startswith("/women/trusted-circle") or url.startswith("/family-journey/contacts"):
        return "invite_accepted"
    if url.startswith("/women/head-out") or url.startswith("/family-journey/active"):
        return "checkin"
    if url.startswith("/saved") or url.startswith("/(tabs)/saved"):
        return "law_changed"
    return "general"


async def record(recipients: Iterable[str], data: dict, dedupe: Optional[str] = None,
                 *, alert_id: Optional[str] = None, type_: Optional[str] = None) -> None:
    """Save one inbox row per recipient. Skips when data["inbox"] == "0"."""
    try:
        if str(data.get("inbox") or "") == "0":
            return
        users = [u for u in dict.fromkeys(recipients or []) if u]
        if not users:
            return
        db = _db()
        await _ensure_indexes(db)
        now = datetime.now(timezone.utc).isoformat()
        for uid in users:
            doc = {
                "id": str(uuid.uuid4()),
                "user_id": uid,
                "type": type_ or _type_from(data),
                "title": str(data.get("title") or "")[:140],
                "message": str(data.get("message") or "")[:400],
                "action_url": str(data.get("action_url") or "") or None,
                "urgent": str(data.get("urgent") or "") == "1",
                "alert_id": alert_id,
                "created_at": now,
                "read_at": None,
                "cleared_at": None,
            }
            if dedupe:
                doc["dedupe"] = str(dedupe)[:200]
            try:
                await db.user_notifications.insert_one(doc)
            except Exception as e:
                if "duplicate key" not in str(e).lower():
                    raise
    except Exception as e:
        logger.warning("[inbox] save failed (notification still sent): %s", type(e).__name__)


async def mark_alert_read(alert_id: str, user_id: str) -> None:
    """The safety alert was opened (from the push or the alert page)."""
    try:
        await _db().user_notifications.update_many(
            {"alert_id": alert_id, "user_id": user_id, "read_at": None},
            {"$set": {"read_at": datetime.now(timezone.utc).isoformat()}})
    except Exception as e:
        logger.warning("[inbox] mark alert read failed: %s", type(e).__name__)
