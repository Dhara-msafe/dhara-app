"""Missing person: asking the trusted circle for help, and the poster sent to them.

1 Jan 2027. The owner ticks people who already said yes to their trusted circle.
Each one gets an app alert, an email, or both, with a link to one page:
/missing-alert?k=<key>. The page is open only while the person is missing.

Collection missing_shares, one row per report:
  id, owner_id, draft_id, owner_name, details {...}, show_photo, poster {...}|None,
  recipients [{link_id, key_hash, told_at, poster, app, email, found_told}],
  status open|closed, created_at, updated_at, closed_at

What is never taken: illness, home address, school, and what the family suspects.
The photo is read from the owner's own report each time, so removing it there
removes it here. Closing wipes the details and leaves only the name.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from dependencies import current_user, db, logger
from services import guardian_email as ge
from services.lang_text import for_link, language_of_link

router = APIRouter()
AGAIN_AFTER = timedelta(minutes=10)
MAX_PEOPLE = 20


class PosterIn(BaseModel):
    fir_number: str = Field(min_length=1, max_length=80)
    station_name: str = Field("", max_length=200)
    station_phone: str = Field("", max_length=40)
    looks: str = Field("", max_length=1500)
    lang: str = Field("en", pattern=r"^[a-z]{2,3}$")   # the language the owner made it in
    contact_phone: str = Field("", max_length=20)
    contact_name: str = Field("", max_length=80)
    gender: str = Field("", max_length=100)
    also_called: str = Field("", max_length=100)
    travel: str = Field("", max_length=100)
    languages: str = Field("", max_length=100)
    vehicle: str = Field("", max_length=100)


class ShareIn(BaseModel):
    draft_id: str = Field(pattern=r"^[A-Za-z0-9-]{8,80}$")
    link_ids: list[str] = Field(min_length=1, max_length=MAX_PEOPLE)
    name: str = Field(min_length=1, max_length=120)
    age: str = Field("", max_length=40)
    age_years: Optional[int] = Field(None, ge=0, le=130)
    last_seen: str = Field("", max_length=400)
    wearing: str = Field("", max_length=400)
    contact_phone: str = Field("", max_length=20)
    show_photo: bool = False
    poster: Optional[PosterIn] = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def view_key(share_id: str, link_id: str) -> Optional[str]:
    """The secret in one person's link. Derived, never stored in plain."""
    secret = ge._link_secret()
    if not secret:
        return None
    mac = hmac.new(secret.encode(), f"missing:{share_id}:{link_id}".encode(), hashlib.sha256)
    return base64.urlsafe_b64encode(mac.digest()).decode().rstrip("=")


def alert_key(alert: dict) -> Optional[str]:
    share_id = (alert.get("payload") or {}).get("share_id")
    return view_key(share_id, alert["link_id"]) if share_id and alert.get("link_id") else None


def _first(name: str) -> str:
    return (name or "").strip().split(" ")[0]


async def _owner_name(user: dict) -> str:
    row = await db.users.find_one({"id": user["id"]}, {"_id": 0, "name": 1, "email": 1}) or {}
    return (row.get("name") or user.get("name") or "").strip() or "Someone in your circle"


async def _address(link: dict) -> Optional[str]:
    if link.get("muted"):
        return None
    found = ge.normalise_email(link.get("contact_email"))
    if not found and link.get("invitee_user_id"):
        row = await db.users.find_one({"id": link["invitee_user_id"]}, {"_id": 0, "email": 1}) or {}
        found = ge.normalise_email(row.get("email"))
    return found


async def _email(link: dict, subject: str, html: str) -> bool:
    """True only when the mail service took it. Never raises."""
    try:
        from mailer import email_configured, send_email
        from services.outbound_guard import EMAIL, should_send
        address = await _address(link)
        if not address or not email_configured() or not should_send(EMAIL) or not ge.may_email(address):
            return False
        await send_email(to=address, subject=subject, html=html, channel=EMAIL, **for_link(link))
        return True
    except Exception as e:
        logger.warning("[missing] circle email failed: %s", type(e).__name__)
        return False


async def _alert(type_: str, share: dict, link: dict, key: str) -> bool:
    from api.alerts_router import create_alert_and_notify, missing_push_text
    try:
        title, message = missing_push_text(type_, share["details"]["name"], share["owner_name"])
        doc = await create_alert_and_notify(
            type_=type_, owner_id=share["owner_id"], owner_name=share["owner_name"], link=link,
            payload={"share_id": share["id"]}, idempotency_key=key,
            push_title=title, push_message=message)
        return bool(doc)
    except Exception as e:
        logger.warning("[missing] circle alert failed: %s", type(e).__name__)
        return False


def _told(share: Optional[dict]) -> dict:
    return {
        "status": share["status"] if share else "none",
        "people": [{"link_id": r["link_id"], "told_at": r.get("told_at"), "poster": bool(r.get("poster")),
                    "app": bool(r.get("app")), "email": bool(r.get("email")),
                    "found_told": bool(r.get("found_told"))}
                   for r in (share or {}).get("recipients", [])],
    }


async def _open_share(owner_id: str, draft_id: str) -> Optional[dict]:
    return await db.missing_shares.find_one({"_id": f"{owner_id}:{draft_id}"})


@router.get("/missing/share/{draft_id}")
async def share_state(draft_id: str, user: dict = Depends(current_user)):
    return _told(await _open_share(user["id"], draft_id))


@router.post("/missing/share")
async def tell_circle(body: ShareIn, user: dict = Depends(current_user)):
    if user.get("is_guest") or str(user["id"]).startswith("guest_"):
        raise HTTPException(400, "Please sign in first")
    if body.poster and (body.age_years is None or body.age_years < 18):
        raise HTTPException(422, "A poster can be made only for an adult.")
    ids = list(dict.fromkeys(body.link_ids))
    links = {l["id"]: l async for l in db.trusted_circle_links.find(
        {"id": {"$in": ids}, "owner_id": user["id"], "status": "accepted"})}
    if len(links) != len(ids):
        raise HTTPException(409, "Someone you picked is no longer in your Trusted circle. Open this page again.")
    now = _now()
    old = await _open_share(user["id"], body.draft_id)
    fresh = not old or old["status"] == "closed"
    share = {
        "_id": f"{user['id']}:{body.draft_id}",
        "id": str(uuid.uuid4()) if fresh else old["id"],
        "owner_id": user["id"], "draft_id": body.draft_id, "owner_name": await _owner_name(user),
        "details": body.model_dump(include={"name", "age", "last_seen", "wearing", "contact_phone"}),
        "show_photo": body.show_photo,
        # A plain message later on does not take back a poster already sent.
        "poster": body.poster.model_dump() if body.poster else (None if fresh else old.get("poster")),
        "recipients": [] if fresh else old["recipients"],
        "status": "open", "created_at": now.isoformat() if fresh else old["created_at"],
        "updated_at": now.isoformat(), "closed_at": None,
    }
    people = {r["link_id"]: r for r in share["recipients"]}
    send: list[dict] = []
    for link_id in ids:
        key = view_key(share["id"], link_id)
        if not key:
            raise HTTPException(503, "It could not be sent. Please try again later.")
        before = people.get(link_id)
        recent = bool(before and before.get("told_at")
                      and now - datetime.fromisoformat(before["told_at"]) < AGAIN_AFTER
                      and (before.get("poster") or not body.poster))
        if recent:
            continue   # a double tap, or sent a moment ago
        people[link_id] = {**(before or {}), "link_id": link_id, "key_hash": ge.hash_token(key),
                           "poster": bool(body.poster) or bool((before or {}).get("poster"))}
        send.append(links[link_id])
    share["recipients"] = list(people.values())
    # Saved before anything is sent: a link must work the moment it arrives.
    await db.missing_shares.replace_one({"_id": share["_id"]}, share, upsert=True)

    from mailer import missing_person_email
    base = ge.public_base_url()
    missed = []
    for link in send:
        person = people[link["id"]]
        app = bool(link.get("invitee_user_id")) and await _alert(
            "missing_person", share, link, f"missing:{share['id']}:{link['id']}:{now.isoformat()}")
        mailed = False
        if base:
            lang = await language_of_link(db, link["id"])
            url = f"{base}/missing-alert?k={view_key(share['id'], link['id'])}" + (f"&lang={lang}" if lang != "en" else "")
            subject, html = missing_person_email(
                owner_name=share["owner_name"], contact_name=link.get("contact_name") or "",
                view_url=url, **share["details"])
            mailed = await _email(link, subject, html)
        if app or mailed:
            person.update(told_at=now.isoformat(), app=app, email=mailed)
        else:
            missed.append(link["id"])
            # Someone never reached keeps no working link.
            if not person.get("told_at"):
                people.pop(link["id"])
    share["recipients"] = list(people.values())
    await db.missing_shares.update_one({"_id": share["_id"]}, {"$set": {"recipients": share["recipients"]}})
    logger.info("[missing] circle told=%d missed=%d poster=%s", len(send) - len(missed), len(missed), bool(body.poster))
    return {**_told(share), "missed": missed}


class CloseIn(BaseModel):
    tell: bool = True


@router.post("/missing/share/{draft_id}/found")
async def close_share(draft_id: str, body: CloseIn, user: dict = Depends(current_user)):
    """The person is found, or the report is closed. The details and the photo
    stop being shown at once; with tell, the same people hear that they are found."""
    share = await _open_share(user["id"], draft_id)
    if not share:
        return _told(None)
    if share["status"] == "open":
        now = _now().isoformat()
        await db.missing_shares.update_one({"_id": share["_id"]}, {"$set": {
            "status": "closed", "closed_at": now, "details": {"name": share["details"]["name"]},
            "had_poster": bool(share.get("poster")), "poster": None, "show_photo": False}})
        # They leave the "Active" list of everyone who was told.
        await db.safety_alerts.update_many(
            {"owner_id": user["id"], "type": "missing_person", "payload.share_id": share["id"]},
            {"$set": {"closed_at": now}})
    if body.tell:
        from mailer import missing_found_email
        for person in share["recipients"]:
            if person.get("found_told"):
                continue
            link = await db.trusted_circle_links.find_one({"id": person["link_id"], "status": "accepted"})
            if not link:
                continue
            app = bool(link.get("invitee_user_id")) and await _alert(
                "missing_found", share, link, f"missing-found:{share['id']}:{link['id']}")
            subject, html = missing_found_email(
                name=share["details"]["name"], owner_name=share["owner_name"],
                contact_name=link.get("contact_name") or "")
            mailed = await _email(link, subject, html)
            person["found_told"] = app or mailed
        await db.missing_shares.update_one({"_id": share["_id"]}, {"$set": {"recipients": share["recipients"]}})
    share["status"] = "closed"
    return _told(share)


# ── What the person who was told can see ────────────────────────────────────
# The long secret in the link is the pass, as on the live trip page. The link
# stops working when the owner takes this person out of the circle.
async def _shared(key: str) -> tuple[dict, dict]:
    gone = HTTPException(404, "This alert is no longer open.")
    if not 20 <= len(key) <= 100:
        raise gone
    hashed = ge.hash_token(key)
    share = await db.missing_shares.find_one({"recipients.key_hash": hashed})
    person = next((r for r in (share or {}).get("recipients", []) if r.get("key_hash") == hashed), None)
    if not person or not await db.trusted_circle_links.find_one(
            {"id": person["link_id"], "status": "accepted"}, {"_id": 1}):
        raise gone
    return share, person


async def _photo(share: dict) -> Optional[dict]:
    if share["status"] != "open" or not share.get("show_photo"):
        return None
    bundle = await db.missing_media.find_one({"_id": f"{share['owner_id']}:{share['draft_id']}"}, {"photos": 1})
    return next(iter((bundle or {}).get("photos", [])), None)


@router.get("/missing/shared/{key}")
async def shared_page(key: str, response: Response):
    share, person = await _shared(key)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Robots-Tag"] = "noindex"
    if share["status"] != "open":
        return {"found": bool(person.get("found_told")), "open": False, "name": share["details"]["name"],
                "poster": bool(share.get("had_poster")) and bool(person.get("poster"))}
    return {
        "open": True, "found": False, "owner_name": _first(share["owner_name"]), **share["details"],
        "has_photo": bool(await _photo(share)), "since": share["created_at"],
        "poster": share.get("poster") if person.get("poster") else None,
    }


@router.get("/missing/shared/{key}/photo")
async def shared_photo(key: str):
    share, _ = await _shared(key)
    photo = await _photo(share)
    if not photo:
        raise HTTPException(404, "Photo not found.")
    from fir_storage import download_evidence
    try:
        data, _ = await download_evidence(photo["storage_path"])
    except Exception as e:
        raise HTTPException(503, "Photo could not be loaded. Please retry.") from e
    return Response(data, media_type="image/jpeg", headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex"})
