"""Silent alert, sent for real (17 Dec 2026, Callistus).

Before: the Silent alert screen only opened the phone's SMS app with a
message ready (SMS is off on our server profile, so it showed "QA mode,
Simulated"). Now one tap sends the alert to her trusted circle:

  - a trusted person WITH the DHARA app gets a push + an entry in Alerts
    (type "silent_alert", always pushed even if that person muted updates);
  - a trusted person WITHOUT the app who accepted the invitation and agreed
    to WhatsApp gets the WhatsApp template `dhara_silent_alert`
    (falls back to `dhara_help_requested_v2` while the new one is in review).

Who gets it: every ACCEPTED trusted-circle link of hers whose permissions
include emergency requests. Location goes only to people she allowed to see
her location, and only if she chose to add it on the screen.

Nothing about the Evidence locker is ever sent here.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from dependencies import db, current_user, logger

router = APIRouter(prefix="/silent-alert")

ALERT_TYPE = "silent_alert"
MAX_SENDS_PER_HOUR = 5
MIN_GAP = timedelta(seconds=60)


class SilentAlertIn(BaseModel):
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    accuracy: Optional[float] = Field(default=None, ge=0, le=100_000)


def _ist_now() -> str:
    ist = datetime.now(timezone.utc).astimezone(timezone(timedelta(hours=5, minutes=30)))
    return ist.strftime("%-I:%M %p on %-d %B")


def _maps_link(lat: float, lng: float) -> str:
    return f"https://maps.google.com/?q={lat:.5f},{lng:.5f}"


def _is_guest(user: dict) -> bool:
    return bool(user.get("is_guest")) or str(user.get("id", "")).startswith("guest_")


async def _whatsapp_number(link: dict) -> tuple[Optional[str], Optional[str]]:
    """(+91 number, None) for anyone in the circle who agreed to WhatsApp
    (app users too, 17 Dec 2026; their own account phone first, 18 Dec),
    else (None, reason). Fails closed on every check."""
    from api.alerts_router import _type_permission_granted
    from services import whatsapp as wa
    why = wa.skip_reason(link)
    if why:
        return None, why
    if not _type_permission_granted(ALERT_TYPE, link):
        return None, "this alert type is off for them"
    number = await wa.member_number(link)
    return (number, None) if number else (None, "no phone number")


@router.post("/send")
async def send_silent_alert(body: SilentAlertIn, user: dict = Depends(current_user)):
    if _is_guest(user):
        raise HTTPException(400, {"code": "guest", "message": "Sign in to send a silent alert to your trusted circle."})

    from services.send_limit import check_and_record_send
    blocked = await check_and_record_send(
        db, "silent_alert", user["id"],
        max_sends=MAX_SENDS_PER_HOUR, window=timedelta(hours=1), min_gap=MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, {"code": "too_soon",
                                  "message": "Your alert was just sent. Wait a minute before sending it again."})

    links = await db.trusted_circle_links.find(
        {"owner_id": user["id"], "status": "accepted"}, {"_id": 0},
    ).to_list(20)

    from api.alerts_router import create_alert_and_notify, _type_permission_granted
    from services import whatsapp as wa

    owner_name = user.get("name") or "A DHARA user"
    now_iso = datetime.now(timezone.utc).isoformat()
    when = _ist_now()
    has_loc = body.lat is not None and body.lng is not None
    payload: dict = {"sent_at": now_iso}
    if has_loc:
        # Stored as last_location so alerts_router._sanitize_location strips it
        # for anyone not allowed to see her location.
        payload["last_location"] = {
            "lat": body.lat, "lng": body.lng, "accuracy": body.accuracy,
            "updated_at": now_iso, "age_minutes": 0,
        }
    key_base = f"silent:{user['id']}:{now_iso[:16]}"

    pushed = whatsapped = 0
    reached = 0        # people reached by at least one channel
    skipped = 0
    for link in links:
        got = False
        try:
            if not _type_permission_granted(ALERT_TYPE, link):
                skipped += 1
                continue
            if link.get("invitee_user_id"):
                doc = await create_alert_and_notify(
                    type_=ALERT_TYPE, owner_id=user["id"], owner_name=owner_name,
                    link=link, payload=payload, idempotency_key=f"{key_base}:{link['id']}",
                    push_title=None, push_message=None,   # 18 Dec 2026: circle_push_text wording
                )
                if doc:
                    pushed += 1
                    got = True
            # 17 Dec 2026 (Callistus): WhatsApp as well, for everyone who
            # accepted, app users included. No switches (his call).
            number, why = await _whatsapp_number(link)
            if not number and why:
                await wa.log_skipped(link, ALERT_TYPE, why)
            if number:
                sees_location = (link.get("permissions") or {}).get("temp_location") is True
                loc_text = _maps_link(body.lat, body.lng) if (has_loc and sees_location) else "Not shared"
                hi = wa.greeting_name(link)
                details = (f"Location: {loc_text}. " if loc_text != "Not shared" else "") + \
                    "If you cannot reach them and are worried, call 112."
                res = await wa.send_first(
                    to_phone=number,
                    choices=[
                        ("dhara_silent_alert", [hi, owner_name, when, loc_text], None),
                        ("dhara_help_requested_v2", [hi, owner_name, when, details], None),
                    ],
                    link_id=link.get("id"), alert_type=ALERT_TYPE,
                )
                if res.get("status") in ("sent", "simulated"):
                    whatsapped += 1
                    got = True
        except Exception as e:  # one person failing never stops the rest
            logger.warning("[silent_alert] send failed for one link: %s", type(e).__name__)
        if got:
            reached += 1
        else:
            skipped += 1

    logger.info("[silent_alert] sent: push=%d whatsapp=%d skipped=%d", pushed, whatsapped, skipped)
    return {
        "ok": True,
        "sent": reached,
        "push": pushed,
        "whatsapp": whatsapped,
        "not_reached": skipped,
        "people": len(links),
    }


# ── "I'm safe" after a silent alert (18 Dec 2026, voice safety) ──────────────
# The first alert cannot be unsent. This tells the SAME people (accepted,
# emergency requests on) that it was a false alarm: push now, WhatsApp
# dhara_all_clear once Meta approves it (until then it is skipped and
# logged, never a failure). Her recent silent alerts are marked cancelled.

CLEAR_TYPE = "silent_alert_clear"
CLEAR_MAX_PER_HOUR = 5
CLEAR_MIN_GAP = timedelta(seconds=30)


class AllClearIn(BaseModel):
    alert_sent_at: Optional[str] = Field(default=None, max_length=40)


def _ist_of(iso: Optional[str]) -> str:
    """The alert's time in IST, in the same words as the alert itself."""
    try:
        t = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        if t.tzinfo is None:
            t = t.replace(tzinfo=timezone.utc)
        return t.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%-I:%M %p on %-d %B")
    except Exception:
        return "earlier today"


@router.post("/all-clear")
async def send_all_clear(body: AllClearIn, user: dict = Depends(current_user)):
    if _is_guest(user):
        raise HTTPException(400, {"code": "guest", "message": "Sign in to tell your trusted circle you are safe."})

    from services.send_limit import check_and_record_send
    blocked = await check_and_record_send(
        db, CLEAR_TYPE, user["id"],
        max_sends=CLEAR_MAX_PER_HOUR, window=timedelta(hours=1), min_gap=CLEAR_MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, {"code": "too_soon",
                                  "message": "Your circle was just told. Wait a moment before sending it again."})

    links = await db.trusted_circle_links.find(
        {"owner_id": user["id"], "status": "accepted"}, {"_id": 0},
    ).to_list(20)

    from api.alerts_router import create_alert_and_notify, _type_permission_granted
    from services import whatsapp as wa

    owner_name = user.get("name") or "A DHARA user"
    now_iso = datetime.now(timezone.utc).isoformat()
    alert_at = body.alert_sent_at or now_iso
    when = _ist_of(alert_at)
    payload = {"sent_at": now_iso, "alert_sent_at": alert_at}
    key_base = f"silentclear:{user['id']}:{now_iso[:16]}"

    # Mark her silent alerts from the last 2 hours as cancelled (shown as
    # history; nothing is deleted).
    try:
        since = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        await db.safety_alerts.update_many(
            {"owner_id": user["id"], "type": ALERT_TYPE, "created_at": {"$gte": since},
             "cancelled_at": {"$exists": False}},
            {"$set": {"cancelled_at": now_iso}},
        )
    except Exception as e:
        logger.warning("[silent_alert] all-clear could not mark alerts: %s", type(e).__name__)

    pushed = whatsapped = reached = skipped = 0
    for link in links:
        got = False
        try:
            if not _type_permission_granted(CLEAR_TYPE, link):
                skipped += 1
                continue
            if link.get("invitee_user_id"):
                doc = await create_alert_and_notify(
                    type_=CLEAR_TYPE, owner_id=user["id"], owner_name=owner_name,
                    link=link, payload=payload, idempotency_key=f"{key_base}:{link['id']}",
                    push_title=None, push_message=None,
                )
                if doc:
                    pushed += 1
                    got = True
            number, why = await _whatsapp_number(link)
            if not number and why:
                await wa.log_skipped(link, CLEAR_TYPE, why)
            if number:
                res = await wa.send_first(
                    to_phone=number,
                    choices=[("dhara_all_clear", [wa.greeting_name(link), owner_name, when], None)],
                    link_id=link.get("id"), alert_type=CLEAR_TYPE,
                )
                if res.get("status") in ("sent", "simulated"):
                    whatsapped += 1
                    got = True
        except Exception as e:  # one person failing never stops the rest
            logger.warning("[silent_alert] all-clear failed for one link: %s", type(e).__name__)
        if got:
            reached += 1
        else:
            skipped += 1

    logger.info("[silent_alert] all-clear: push=%d whatsapp=%d skipped=%d", pushed, whatsapped, skipped)
    return {"ok": True, "sent": reached, "push": pushed, "whatsapp": whatsapped,
            "not_reached": skipped, "people": len(links)}

