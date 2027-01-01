"""Safety Alerts — recipient inbox (Part B/P3+P4).

Collection: safety_alerts
  id, type (invitation|journey_started|journey_status|missed_checkin|
       help_requested|silent_alert|arrival_confirmed|journey_completed|
       location_unavailable|sharing_ended),
  owner_id, owner_name, recipient_user_id, link_id (-> trusted_circle_links),
  journey_token (-> safety_journeys, optional),
  payload: {destination, eta, journey_status, last_location{lat,lng,accuracy,age_minutes}},
  state: CREATED|QUEUED|FAILED|OPENED|ACKNOWLEDGED|EXPIRED|ACCESS_REVOKED
  idempotency_key (unique-ish, used to dedupe retried creations),
  created_at, read_at, acknowledged_at

Note on delivery state: send_push() here is fire-and-forget (FCM
gives no delivery receipt back to this app), so we deliberately do NOT claim
a "DELIVERED" state we can't prove — alerts move CREATED -> QUEUED (push
attempted) and then rely on the client reporting OPENED/ACKNOWLEDGED itself.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends

from dependencies import db, current_user, logger
from services.lang_text import push_for_link

try:
    from push import send_push
except Exception:   # pragma: no cover
    async def send_push(*a, **kw):  # type: ignore
        return None

router = APIRouter()

_TITLES = {
    "invitation":            "Trusted Circle invitation",
    "journey_started":       "Journey started",
    "journey_status":        "Journey update",
    "missed_checkin":        "Missed check-in",
    "route_deviation":       "May be off route",
    "help_requested":        "Help requested",
    "silent_alert":          "Silent alert",
    "silent_alert_clear":    "Silent alert cancelled",
    "arrival_confirmed":     "Arrived safely",
    "journey_completed":     "Journey ended",
    "says_safe":             "Says they are safe",
    "location_unavailable":  "Location temporarily unavailable",
    "location_back":         "Back online",
    "not_moving":            "Not moving",
    "sharing_ended":         "Location sharing has ended",
    "missing_person":        "Missing person",
    "missing_found":         "Missing person",
}

# 18 Dec 2026 (Callistus): app alerts must be loud and clear. Who, what,
# what to do, in plain words. Never a place or a location on a lock screen.
URGENT_ALERT_TYPES = frozenset({"help_requested", "missed_checkin", "silent_alert", "route_deviation",
                                "not_moving", "location_unavailable", "missing_person"})
_ALERT_COLOURS = {
    "help_requested": "#C62828", "silent_alert": "#C62828", "missed_checkin": "#E08A00",
    "route_deviation": "#E08A00", "location_unavailable": "#C62828", "not_moving": "#E08A00",
    "arrival_confirmed": "#1E8E4A", "journey_completed": "#1E8E4A", "says_safe": "#1E8E4A", "silent_alert_clear": "#1E8E4A",
    "location_back": "#1E8E4A", "missing_person": "#C62828", "missing_found": "#1E8E4A",
}


def missing_push_text(type_: str, name: str, owner_name: str) -> tuple[str, str]:
    """1 Jan 2027: a missing person. Never the place or what they look like:
    this shows on a locked screen."""
    who = (owner_name or "").strip().split(" ")[0] or "Someone in your circle"
    if type_ == "missing_found":
        return f"✅ {name} is found", "You do not need to look any more. Thank you for your help."
    return f"🔎 {name} is missing", f"{who} is asking for your help."


def circle_push_text(type_: str, owner_name: str) -> tuple[str, str]:
    """Clear title + body for an alert to someone in the circle."""
    who = (owner_name or "").strip().split(" ")[0] or "Someone in your circle"
    texts = {
        "help_requested": (f"🆘 {who} needs help now",
                           f"{who} tapped Help on their journey. Open DHARA to see where they are, then call {who}."),
        "silent_alert": (f"🆘 Silent alert from {who}",
                         f"{who} sent you a silent alert. Open DHARA now and try to reach {who}."),
        # 18 Dec 2026 (voice safety): "I'm safe" after a silent alert. Never
        # tells anyone to stop caring: she may have been made to tap it.
        "silent_alert_clear": (f"✅ {who} says they are safe",
                               f"{who} says the silent alert was a false alarm. If you are still worried, try to reach {who}."),
        "missed_checkin": (f"⏰ {who} missed a check-in",
                           f"{who} did not check in on time. Open DHARA to see their live location and call {who}."),
        "journey_started": (f"🚶 {who} started a journey",
                            f"You can follow it live in DHARA until {who} arrives."),
        "route_deviation": (f"↪️ {who} may be off route",
                            f"{who} is going a different way and hasn't answered for 5 minutes. Open DHARA to see where they are, then call {who}."),
        # 23 Dec 2026: usually weak signal, so say that; "location_back"
        # follows by itself when the phone is online again.
        "location_unavailable": (f"📍 No signal from {who}'s phone",
                                 f"It may be a weak-signal area. DHARA will tell you when {who} is back online. Open DHARA to see the last place, or call {who} if you are worried."),
        "location_back": (f"📶 {who} is back online", f"{who}'s live location is updating again."),
        "not_moving": (f"⏸ {who} hasn't moved for a while",
                       f"{who} has not moved for over 15 minutes and hasn't answered. Open DHARA to see where they are, then call {who}."),
        "arrival_confirmed": (f"✅ {who} arrived safely", f"{who} is at the destination and closed the journey. No action needed."),
        # 29 Dec 2026 (Callistus): the message says what the button said.
        "says_safe": (f"✅ {who} says they are safe",
                      "Their journey is still on. If you are still worried, call them."),
        "journey_completed": (f"✅ {who} says they are safe",
                              f"{who} ended the journey. DHARA has not confirmed that {who} reached the destination."),
        "sharing_ended": (f"{who} stopped sharing", f"{who}'s live location is no longer shared with you."),
        "journey_status": (f"{who}'s journey was updated", "Open DHARA to see what changed."),
    }
    return texts.get(type_, (_TITLES.get(type_, "Safety alert"), f"{who} has an update for you in DHARA."))


# Maps each alert type to the specific granted permission (on
# trusted_circle_links.permissions) required before an alert of that type
# may be created for — or shown to — a given recipient. This is in addition
# to the link being status=="accepted": a recipient can be accepted overall
# but have a NARROWER per-type grant (e.g. accepted the circle but opted out
# of emergency pings), and that narrower grant must be respected for every
# alert type, not just location (temp_location, handled separately by
# _sanitize_location). Fails closed: any type not listed here defaults to
# the broadest "journey_status" permission rather than assuming consent.
_TYPE_PERMISSION_KEY = {
    "journey_started":      "journey_status",
    "journey_status":       "journey_status",
    "sharing_ended":        "journey_status",
    "location_unavailable": "journey_status",
    "location_back":        "journey_status",   # 23 Dec 2026: ends a location_unavailable
    "missed_checkin":       "missed_checkin",
    # 18 Dec 2026 (Callistus): sent again, by deadline_worker, when she goes
    # a different way and does not answer "Are you okay?" within 5 minutes.
    "route_deviation":      "journey_status",
    "not_moving":           "journey_status",   # 21 Dec 2026: deadline_worker._run_stops
    "help_requested":       "emergency_requests",
    "silent_alert":         "emergency_requests",   # 17 Dec 2026: api/silent_alert_router.py
    "silent_alert_clear":   "emergency_requests",   # 18 Dec 2026: same people who got the alert
    "arrival_confirmed":    "expected_arrival",
    "journey_completed":    "expected_arrival",
    # 29 Dec 2026: ends a help request or a missed check-in, so everyone who
    # may be told about either is told this too (see _type_permission_granted).
    "says_safe":            "expected_arrival",
}
# 1 Jan 2027: about someone else, not the owner's trips or location. The owner
# ticks each person by hand, so being accepted in the circle is enough.
_CIRCLE_ONLY_TYPES = frozenset({"missing_person", "missing_found"})
_ANY_OF_PERMISSIONS = {"says_safe": ("expected_arrival", "emergency_requests", "missed_checkin")}


def _type_permission_granted(alert_type: str, link: Optional[dict]) -> bool:
    """True only when `link` is an ACCEPTED trusted-circle link whose CURRENT
    permissions grant the specific flag this alert type requires. Re-run on
    every read (never cached at alert-creation time) so narrowing a single
    permission after the fact takes effect immediately — same as a full
    revoke — on both future alert creation AND on every existing alert the
    next time it is fetched. Fails closed: a missing link, a non-accepted
    link, or a missing/False/non-boolean-True flag are all "not granted" —
    this NEVER broadens access beyond what the owner's link permissions
    currently allow, it only ever narrows."""
    if not link or link.get("status") != "accepted":
        return False
    if alert_type in _CIRCLE_ONLY_TYPES:
        return True
    perms = link.get("permissions") or {}
    if alert_type in _ANY_OF_PERMISSIONS:
        return any(perms.get(k) is True for k in _ANY_OF_PERMISSIONS[alert_type])
    perm_key = _TYPE_PERMISSION_KEY.get(alert_type, "journey_status")
    return perms.get(perm_key) is True


def _exact_location_permission_live(link: Optional[dict], journey: Optional[dict] = None) -> bool:
    """True only when the recipient CURRENTLY holds temp_location consent on
    an ACCEPTED link AND the related journey is still open (not yet marked
    safe, not revoked). Re-evaluated on every call — never cached. This is
    the single source of truth for whether exact-location-equivalent data
    may be disclosed to this recipient right now: both the location fields
    inside an alert payload (_sanitize_location) AND the Guardian
    journey_token itself (_public_alert) are gated by this exact check —
    the token is a bearer-style credential for a SEPARATE, anonymous,
    possession-based page with no per-recipient check of its own, so it
    must never be handed to someone who doesn't currently also qualify for
    in-app exact location."""
    permissions = (link or {}).get("permissions") or {}
    is_accepted = bool(link) and link.get("status") == "accepted"
    temp_location_granted = is_accepted and permissions.get("temp_location") is True
    journey_is_closed = bool(journey) and (
        journey.get("status") == "safe" or bool(journey.get("sharing_revoked_at"))
    )
    return temp_location_granted and not journey_is_closed


def _sanitize_location(payload: dict, link: Optional[dict], journey: Optional[dict] = None) -> dict:
    """Server-side enforcement (do not rely on the frontend to hide this).

    Strips every location-bearing field from the alert payload unless
    _exact_location_permission_live(link, journey) is True. Fails closed:
    a missing link, a non-accepted link, or missing/unsupported permission
    metadata are all treated as "not permitted" — never assume sharing is
    allowed. Scoped narrowly to the `last_location` sub-object (lat, lng,
    accuracy, area, age_minutes, and any other nested fields it carries)
    and the top-level `destination` field.

    PR-1B-A: destination is location data — it is stored as a raw address or
    place name and must be gated by the same temp_location consent check as
    exact coordinates. Previously it was returned unconditionally to any
    authenticated recipient who could read the alert, bypassing the consent
    gate. It is now stripped alongside last_location whenever exact-location
    permission is not currently granted.
    """
    sanitized = dict(payload or {})
    if not _exact_location_permission_live(link, journey):
        sanitized.pop("last_location", None)
        sanitized.pop("destination", None)   # PR-1B-A: destination is location data
    return sanitized


def _public_alert(a: dict, link: Optional[dict] = None, journey: Optional[dict] = None) -> dict:
    """`link` is the LIVE trusted_circle_links record for a["link_id"],
    looked up fresh on every read — never trust a value cached at alert
    creation time, since revocation/permission changes must take effect
    immediately for all historical alerts too. `journey` is the LIVE
    safety_journeys record for a["journey_token"] (may be None if the
    alert has no journey_token, or the journey was deleted) — see
    _sanitize_location for why its "safe" status also strips location."""
    revoked = not _type_permission_granted(a["type"], link)
    # P0 fix (revoked-alert token exposure): journey_token is itself a
    # bearer-style credential for the Guardian page, which is anonymous
    # and possession-based (documented all-or-nothing design — whoever
    # has the token sees full, unredacted location, with no per-recipient
    # permission check of its own). Previously this field was returned
    # UNCONDITIONALLY on every alert, including when the type-permission
    # was denied/narrowed (revoked=True) and even when the recipient never
    # had temp_location consent at all — letting such a recipient bypass
    # every in-app permission check above by simply visiting the Guardian
    # URL directly. Disclose the token ONLY when the recipient currently
    # holds the same standing that would let them see exact location
    # in-app anyway (not revoked for this alert type, AND currently holds
    # live temp_location consent on an open journey).
    token_disclosure_allowed = (not revoked) and _exact_location_permission_live(link, journey)
    return {
        "id": a["id"],
        "type": a["type"],
        "title": _TITLES.get(a["type"], "Safety alert"),
        "owner_name": a.get("owner_name"),
        "link_id": a.get("link_id"),
        "journey_token": a.get("journey_token") if token_disclosure_allowed else None,
        "payload": {} if revoked else _sanitize_location(a.get("payload", {}), link, journey),
        "state": "ACCESS_REVOKED" if revoked else a.get("state", "CREATED"),
        "created_at": a["created_at"],
        "read_at": a.get("read_at"),
        "acknowledged_at": a.get("acknowledged_at"),
        # 18 Dec 2026 voice safety: set when she tapped "I'm safe" after a
        # silent alert, so her circle sees it was cancelled (history kept).
        "cancelled_at": a.get("cancelled_at"),
        "access_revoked": revoked,
    }


# Alert types that reach the phone even when the recipient muted this
# person's routine journey updates. Mute is labelled "Mute routine journey
# updates" on the invite screen; it must never silence the alerts that mean
# the traveller may need help.
_ALWAYS_PUSH_TYPES = frozenset({"missed_checkin", "help_requested", "silent_alert", "silent_alert_clear",
                                "says_safe", "missing_person", "missing_found"})


_alert_key_index_ready = False


async def _ensure_alert_key_index() -> None:
    """One alert per idempotency key, enforced by the database (7 Dec 2026).
    Alerts without a key are not affected. Never blocks an alert."""
    global _alert_key_index_ready
    if _alert_key_index_ready:
        return
    try:
        await db.safety_alerts.create_index(
            "idempotency_key", unique=True, name="safety_alerts_idem_key",
            partialFilterExpression={"idempotency_key": {"$type": "string"}},
        )
        _alert_key_index_ready = True
    except Exception as e:
        logger.warning("[alerts] idempotency index not created: %s", type(e).__name__)
        _alert_key_index_ready = True   # do not retry on every alert


def _should_push(type_: str, link: dict) -> bool:
    """True when this alert should also be pushed to the recipient's phone.
    A muted link only silences routine updates, never _ALWAYS_PUSH_TYPES."""
    return type_ in _ALWAYS_PUSH_TYPES or not link.get("muted")


async def create_alert_and_notify(
    *, type_: str, owner_id: str, owner_name: str, link: dict,
    payload: dict, journey_token: Optional[str] = None,
    idempotency_key: Optional[str] = None,
    push_title: Optional[str] = None, push_message: Optional[str] = None,
) -> Optional[dict]:
    """Shared helper used by journey_router.py and trusted_circle_router.py.
    Only ever creates an alert for an ACCEPTED link that has ALSO granted the
    specific permission this alert `type_` requires (see
    _TYPE_PERMISSION_KEY/_type_permission_granted) — enforced here so callers
    can't accidentally notify someone without the relevant consent, even if
    they're accepted into the circle overall. Idempotent: a repeated call
    with the same idempotency_key is a no-op.
    """
    if not link or not link.get("invitee_user_id") or not _type_permission_granted(type_, link):
        return None
    if idempotency_key:
        existing = await db.safety_alerts.find_one({"idempotency_key": idempotency_key})
        if existing:
            existing["deduplicated"] = True
            return existing

    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "type": type_,
        "owner_id": owner_id,
        "owner_name": owner_name,
        "recipient_user_id": link["invitee_user_id"],
        "link_id": link["id"],
        "journey_token": journey_token,
        "payload": payload,
        "state": "CREATED",
        "idempotency_key": idempotency_key,
        "created_at": now,
        "read_at": None,
        "acknowledged_at": None,
    }
    await _ensure_alert_key_index()
    try:
        await db.safety_alerts.insert_one(doc)
    except Exception as e:
        # Two triggers raced (e.g. the phone's report and the server's own
        # deadline check at the same second): the unique key let only one in.
        if idempotency_key and "duplicate key" in str(e).lower():
            existing = await db.safety_alerts.find_one({"idempotency_key": idempotency_key})
            if existing:
                existing["deduplicated"] = True
                return existing
        raise

    # 21 Dec 2026: the bell's Notifications list keeps a copy, even when this
    # person muted push for this circle.
    try:
        from services import inbox
        _t, _m = circle_push_text(type_, owner_name)
        await inbox.record([link["invitee_user_id"]], {
            "title": push_title or _t, "message": push_message or _m,
            "action_url": f"/alerts/{doc['id']}" + ("?live=1" if doc.get("journey_token") else ""),
            "urgent": "1" if type_ in URGENT_ALERT_TYPES else "0",
        }, idempotency_key or doc["id"], alert_id=doc["id"], type_=type_)
    except Exception as e:
        logger.warning("[alerts] inbox copy failed: %s", type(e).__name__)

    if _should_push(type_, link):
        try:
            await send_push(
                recipients=[link["invitee_user_id"]],
                data={
                    # No location text on a locked screen. Family Journey
                    # (16 Dec 2026) names the place chosen, never where they are.
                    "title": push_title or circle_push_text(type_, owner_name)[0],
                    "message": push_message or circle_push_text(type_, owner_name)[1],
                    # 19 Dec 2026: a journey alert opens the live page in the app.
                    "action_url": f"/alerts/{doc['id']}" + ("?live=1" if doc.get("journey_token") else ""),
                    "alert_type": type_,
                    # 18 Dec 2026: Help / silent / missed check-in use the loud channel.
                    "urgent": "1" if type_ in URGENT_ALERT_TYPES else "0",
                    "color": _ALERT_COLOURS.get(type_, ""),
                    "inbox": "0",   # saved above with the alert id
                },
                idempotency_key=idempotency_key or doc["id"],
                **push_for_link(link),
            )
            await db.safety_alerts.update_one({"id": doc["id"]}, {"$set": {"state": "QUEUED"}})
            doc["state"] = "QUEUED"
        except Exception as e:
            logger.warning("[alerts] push failed (alert still saved): %s", e)
            await db.safety_alerts.update_one({"id": doc["id"]}, {"$set": {"state": "FAILED"}})
            doc["state"] = "FAILED"
    return doc


@router.get("/alerts/unread-count")
async def unread_count(user: dict = Depends(current_user)):
    n = await db.safety_alerts.count_documents({"recipient_user_id": user["id"], "read_at": None})
    pending_invites = await db.trusted_circle_links.count_documents({"invitee_user_id": user["id"], "status": "pending"})
    return {"count": n + pending_invites}


@router.get("/alerts")
async def list_alerts(filter: str = "all", user: dict = Depends(current_user)):
    q: dict = {"recipient_user_id": user["id"]}
    if filter == "active":
        q["type"] = {"$in": ["journey_started", "journey_status", "missed_checkin", "route_deviation", "help_requested", "silent_alert", "silent_alert_clear", "location_unavailable", "not_moving", "missing_person"]}
        q["closed_at"] = {"$exists": False}      # found: no longer active
        q["cancelled_at"] = {"$exists": False}   # a cancelled silent alert is history, not active
    elif filter == "completed":
        q["type"] = {"$in": ["arrival_confirmed", "journey_completed", "says_safe", "sharing_ended", "location_back", "missing_found"]}
    alerts = [a async for a in db.safety_alerts.find(q).sort("created_at", -1).limit(200)]

    # Server-side enforcement: fetch the LIVE link/permission record for
    # every alert in this page before serializing — list results must get
    # identical protection to the detail endpoint (previously this endpoint
    # returned raw, unsanitized payloads with no revocation/permission
    # check at all). Batched to avoid N+1 queries.
    link_ids = {a["link_id"] for a in alerts if a.get("link_id")}
    links_by_id: dict = {}
    if link_ids:
        async for l in db.trusted_circle_links.find({"id": {"$in": list(link_ids)}}):
            links_by_id[l["id"]] = l

    # P1 follow-up: also fetch the LIVE journey record for every alert so a
    # journey marked "safe" SINCE the alert was created strips location on
    # every subsequent read here too — not just on the Guardian page.
    journey_tokens = {a["journey_token"] for a in alerts if a.get("journey_token")}
    journeys_by_token: dict = {}
    if journey_tokens:
        async for j in db.safety_journeys.find({"token": {"$in": list(journey_tokens)}}):
            journeys_by_token[j["token"]] = j

    return [
        _public_alert(a, links_by_id.get(a.get("link_id")), journeys_by_token.get(a.get("journey_token")))
        for a in alerts
    ]


@router.get("/alerts/{alert_id}")
async def get_alert(alert_id: str, user: dict = Depends(current_user)):
    a = await db.safety_alerts.find_one({"id": alert_id})
    if not a:
        raise HTTPException(404, "Alert not found")
    if a["recipient_user_id"] != user["id"]:
        raise HTTPException(403, "Not your alert")

    # Live re-check: if the link was revoked/left/declined SINCE this alert
    # was created, or the owner's permissions changed, this always reflects
    # the CURRENT record — never a value cached at alert-creation time.
    link = await db.trusted_circle_links.find_one({"id": a.get("link_id")})
    journey = await db.safety_journeys.find_one({"token": a.get("journey_token")}) if a.get("journey_token") else None
    out = _public_alert(a, link, journey)
    if not out["access_revoked"]:
        if a["type"] in _CIRCLE_ONLY_TYPES:
            from api.missing_share_router import alert_key
            out["missing_key"] = alert_key(a)
        out["permissions"] = (link.get("permissions") if link else {}) or {}
        owner = await db.users.find_one({"id": a["owner_id"]}, {"_id": 0, "phone": 1})
        out["owner_phone"] = (owner or {}).get("phone")
    return out


@router.post("/alerts/{alert_id}/read")
async def mark_read(alert_id: str, user: dict = Depends(current_user)):
    a = await db.safety_alerts.find_one({"id": alert_id})
    if not a:
        raise HTTPException(404, "Alert not found")
    if a["recipient_user_id"] != user["id"]:
        raise HTTPException(403, "Not your alert")
    if not a.get("read_at"):
        now = datetime.now(timezone.utc).isoformat()
        await db.safety_alerts.update_one(
            {"id": alert_id},
            {"$set": {"read_at": now, "state": "OPENED" if a.get("state") == "QUEUED" else a.get("state", "OPENED")}},
        )
    from services import inbox
    await inbox.mark_alert_read(alert_id, user["id"])
    return {"ok": True}


@router.post("/alerts/{alert_id}/ack")
async def acknowledge(alert_id: str, user: dict = Depends(current_user)):
    """Records ONLY that this recipient acknowledged the alert — never
    implies the student is safe, and never auto-closes their journey."""
    a = await db.safety_alerts.find_one({"id": alert_id})
    if not a:
        raise HTTPException(404, "Alert not found")
    if a["recipient_user_id"] != user["id"]:
        raise HTTPException(403, "Not your alert")
    now = datetime.now(timezone.utc).isoformat()
    await db.safety_alerts.update_one(
        {"id": alert_id}, {"$set": {"acknowledged_at": now, "state": "ACKNOWLEDGED"}},
    )
    return {"ok": True, "acknowledged_at": now}