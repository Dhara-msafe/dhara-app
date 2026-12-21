"""Notifications screen (bell on Home), 21 Dec 2026.

Three sections, as Callistus asked:
  new          saved notifications this user has not opened yet
  invitations  trusted circle / family invitations waiting for an answer
  completed    opened notifications + invitations already answered

Saved notifications come from services/inbox.py (filled by push.send_push and
alerts_router.create_alert_and_notify). Invitations are read live from
trusted_circle_links, so accepting one anywhere in the app moves it at once.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from dependencies import db, current_user

router = APIRouter()

LIMIT = 100
SECTIONS = ("new", "invitations", "completed")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _note_out(n: dict) -> dict:
    return {
        "id": n["id"],
        "source": "note",
        "type": n.get("type") or "general",
        "title": n.get("title") or "",
        "message": n.get("message") or "",
        "action_url": n.get("action_url"),
        "urgent": bool(n.get("urgent")),
        "alert_id": n.get("alert_id"),
        "created_at": n.get("created_at"),
        "read_at": n.get("read_at"),
        "done": "opened" if n.get("read_at") else None,
        "sort_at": n.get("read_at") or n.get("created_at"),
    }


def _invite_out(l: dict) -> dict:
    family = l.get("kind") == "family"
    owner = (l.get("owner_name") or "Someone").strip() or "Someone"
    status = l.get("status")
    if status == "pending":
        title = f"{owner} added you as family" if family else "Trusted Circle invitation"
        message = (f"Say OK to get {owner}'s trip updates." if family
                   else f"{owner} would like you in their Trusted Circle.")
    elif status == "accepted":
        title = f"You joined {owner}'s family list" if family else f"You joined {owner}'s Trusted Circle"
        message = "You will get their trip updates."
    else:
        title = f"You declined {owner}'s invitation"
        message = "They were not told the reason."
    return {
        "id": l["id"],
        "source": "invite",
        "type": "family_invite" if family else "invitation",
        "title": title,
        "message": message,
        "action_url": f"/invite/{l['id']}",
        "urgent": False,
        "owner_name": owner,
        "kind": l.get("kind"),
        "status": status,
        "permissions": l.get("permissions") or {},
        "created_at": l.get("created_at"),
        "read_at": l.get("responded_at"),
        "done": status if status in ("accepted", "declined") else None,
        "sort_at": l.get("responded_at") or l.get("created_at"),
    }


async def _counts(uid: str) -> dict:
    new = await db.user_notifications.count_documents(
        {"user_id": uid, "read_at": None, "cleared_at": None})
    inv = await db.trusted_circle_links.count_documents(
        {"invitee_user_id": uid, "status": "pending"})
    return {"new": new, "invitations": inv, "total": new + inv}


@router.get("/notifications/counts")
async def counts(user: dict = Depends(current_user)):
    return await _counts(user["id"])


@router.get("/notifications")
async def list_notifications(section: str = "new", user: dict = Depends(current_user)):
    if section not in SECTIONS:
        raise HTTPException(400, "section must be new, invitations or completed")
    uid = user["id"]
    items: list[dict] = []
    if section == "new":
        async for n in db.user_notifications.find(
                {"user_id": uid, "read_at": None, "cleared_at": None}).sort("created_at", -1).limit(LIMIT):
            items.append(_note_out(n))
    elif section == "invitations":
        async for l in db.trusted_circle_links.find(
                {"invitee_user_id": uid, "status": "pending"}).sort("created_at", -1).limit(LIMIT):
            items.append(_invite_out(l))
    else:
        async for n in db.user_notifications.find(
                {"user_id": uid, "read_at": {"$ne": None}, "cleared_at": None}).sort("read_at", -1).limit(LIMIT):
            items.append(_note_out(n))
        async for l in db.trusted_circle_links.find(
                {"invitee_user_id": uid, "status": {"$in": ["accepted", "declined"]},
                 "responded_at": {"$ne": None}}).sort("responded_at", -1).limit(LIMIT):
            items.append(_invite_out(l))
        items.sort(key=lambda i: i.get("sort_at") or "", reverse=True)
        items = items[:LIMIT]
    return {"section": section, "items": items, "counts": await _counts(uid)}


async def _mark_alert_too(n: dict, uid: str, now: str) -> None:
    """Opening a saved safety alert here also marks the alert itself read."""
    if n.get("alert_id"):
        await db.safety_alerts.update_one(
            {"id": n["alert_id"], "recipient_user_id": uid, "read_at": None},
            {"$set": {"read_at": now}})


@router.post("/notifications/{note_id}/read")
async def mark_read(note_id: str, user: dict = Depends(current_user)):
    n = await db.user_notifications.find_one({"id": note_id})
    if not n:
        raise HTTPException(404, "Notification not found")
    if n.get("user_id") != user["id"]:
        raise HTTPException(403, "Not your notification")
    now = _now()
    if not n.get("read_at"):
        await db.user_notifications.update_one({"id": note_id}, {"$set": {"read_at": now}})
        await _mark_alert_too(n, user["id"], now)
    return {"ok": True, "counts": await _counts(user["id"])}


@router.post("/notifications/read-all")
async def mark_all_read(user: dict = Depends(current_user)):
    uid = user["id"]
    now = _now()
    alert_ids = [n["alert_id"] async for n in db.user_notifications.find(
        {"user_id": uid, "read_at": None, "alert_id": {"$ne": None}}, {"alert_id": 1})]
    res = await db.user_notifications.update_many(
        {"user_id": uid, "read_at": None}, {"$set": {"read_at": now}})
    if alert_ids:
        await db.safety_alerts.update_many(
            {"id": {"$in": alert_ids}, "recipient_user_id": uid, "read_at": None},
            {"$set": {"read_at": now}})
    return {"ok": True, "marked": res.modified_count, "counts": await _counts(uid)}


class OpenedIn(BaseModel):
    key: Optional[str] = None


@router.post("/notifications/opened")
async def opened_from_push(body: OpenedIn, user: dict = Depends(current_user)):
    """The phone notification was tapped: mark its saved copy as opened."""
    if not body.key:
        return {"ok": True}
    now = _now()
    n = await db.user_notifications.find_one(
        {"user_id": user["id"], "dedupe": str(body.key)[:200], "read_at": None})
    if n:
        await db.user_notifications.update_one({"id": n["id"]}, {"$set": {"read_at": now}})
        await _mark_alert_too(n, user["id"], now)
    return {"ok": True}
