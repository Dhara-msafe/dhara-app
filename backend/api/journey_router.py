"""
Journeys (Head Out and Family Journey)
======================================

  POST  /api/journey/status                 (authenticated) → create a journey
  PATCH /api/journey/status/{token}/...     (authenticated) → safe, location,
        route, extend, destination, help, revoke, missed check-in
  The trusted circle follows a journey through app alerts, WhatsApp and the
  live page (/api/guardian/live/{token}), never through a public link.

DPDP-compliance:
  - Only user's first name is stored (no surname, no phone, no email).
  - Records auto-expire 24 h after creation.
  - The journey token is a cryptographically random 10-char string — not guessable.
"""
from __future__ import annotations

import asyncio
import weakref
from contextlib import asynccontextmanager
import json
import os
import secrets
import string
from datetime import datetime, timezone, timedelta
from enum import Enum
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException, Depends, Body, Request
from fastapi.responses import HTMLResponse
from services.lang_text import (
    ReaderLanguageRoute, browser_language, for_link, live_page_words, picked_language, use_language,
)
from html import escape as html_escape
from pydantic import BaseModel, Field, field_validator

import logging
logger = logging.getLogger("journey_router")

from dependencies import db, current_user
from api.alerts_router import create_alert_and_notify

router = APIRouter(route_class=ReaderLanguageRoute)

# ── Config ────────────────────────────────────────────────────────────────────
_TOKEN_CHARS = string.ascii_letters + string.digits
_TOKEN_LEN   = 10
_TTL_HOURS   = 24          # the share link stops working after 24 h

# ── A12: how long a journey is kept ──────────────────────────────────────────
#
# Three different things, three different lifetimes, following what safety
# apps of this kind do (Life360 keeps precise movement ~30 days and coarse
# data far longer; Google moved Timeline on-device with auto-delete on):
#
#   the live trail        deleted the moment she marks safe or stops sharing
#                         (already the behaviour — mark_safe / revoke_sharing)
#   an ordinary journey   JOURNEY_RETENTION_DAYS after its deadline
#   a journey where her   INCIDENT_RETENTION_DAYS instead: this is the record
#   circle was alerted    that matters if something happened to her
#   anonymous counts      kept, because they name nobody (see _record_journey_stat)
#
# She can also delete a journey, or all of them, at any time — that is
# immediate and does not wait for any of these (DELETE endpoints below).
#
# Both numbers are settings, not constants in code, because the owner is
# taking them to the client for approval.
def _retention_days(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, default)))
    except (TypeError, ValueError):
        logger.warning("[journey] %s is not a number; using %d days.", name, default)
        return default


JOURNEY_RETENTION_DAYS  = _retention_days("JOURNEY_RETENTION_DAYS", 30)
INCIDENT_RETENTION_DAYS = _retention_days("INCIDENT_RETENTION_DAYS", 90)
# A migration floor: a record that already exists keeps at least this long
# after the change lands, so turning deletion on never wipes history the same
# minute. Only applies to the one-off backfill.
BACKFILL_MIN_DAYS = 7


def _purge_moment(journey_end: datetime, incident: bool = False, now: datetime | None = None) -> datetime:
    """When this journey should disappear. Measured from the journey's end,
    never from a moment already past."""
    now = now or datetime.now(timezone.utc)
    days = INCIDENT_RETENTION_DAYS if incident else JOURNEY_RETENTION_DAYS
    return max(journey_end, now) + timedelta(days=days)
_MAX_LABEL   = 120         # destination label max chars

def _new_token() -> str:
    return "".join(secrets.choice(_TOKEN_CHARS) for _ in range(_TOKEN_LEN))


def _sharing_closed(rec: dict) -> bool:
    """True once this journey's link must reveal nothing further.

    Two independent ways a journey reaches this state:
      - status == "safe"       — the traveller arrived (existing P1 behaviour).
      - sharing_revoked_at set — the OWNER explicitly withdrew sharing without
        claiming arrival (new). Distinct from "safe" on purpose: the public
        page shows a different, non-alarming-but-not-"arrived" message for
        this case (see journey_status_page), and alerts_router.py applies
        this SAME check so the in-app Alerts channel is closed identically.

    Guardian-link architecture note (read before changing this function):
    a journey today has exactly ONE token shared with every recipient this
    journey was sent to (one SMS, possibly multiple phone numbers, or one
    set of recipient_link_ids) — there is no per-recipient token. So there
    is currently no way to revoke ONE recipient's view while others keep
    seeing live location; "withdraw sharing" always closes the link for
    EVERY current holder of the URL, direct or forwarded. See
    docs in /app/memory/guardian_link_revocation_design.md for the
    per-recipient-token design that would be required to change this.
    """
    return rec.get("status") == "safe" or bool(rec.get("sharing_revoked_at"))


# ── Gate B access level ────────────────────────────────────────────────────────

class GuardianAccessLevel(str, Enum):
    """What an authorized Guardian viewer may see (PR-1B full / Gate B).

    DENY:
        The requesting user is not an accepted recipient for this journey.
        The endpoint raises HTTP 403. Never returned in a successful response.

    HISTORICAL_ONLY:
        Gate A passed (accepted trusted_circle_link matched).
        Returns: traveller display name, destination, started_at,
                 expected_checkin_at, status, safe_at.
        No live location, area name, or exact coordinates at this level.

    HISTORICAL_WITH_APPROVED_CORRESPONDENCE:
        Superset of HISTORICAL_ONLY — adds last-known area name (not
        coordinates) and an in-app messaging channel with the traveller.
        NOT YET ACTIVATED in this batch; defined for forward-compatibility.
    """
    DENY = "DENY"
    HISTORICAL_ONLY = "HISTORICAL_ONLY"
    HISTORICAL_WITH_APPROVED_CORRESPONDENCE = "HISTORICAL_WITH_APPROVED_CORRESPONDENCE"


async def _guardian_access_check(
    token: str,
    user: dict,
) -> "tuple[dict, GuardianAccessLevel, dict]":
    """Gate A + journey_status permission check + token hardening.

    Raises HTTPException on every failure:
      404 — journey not found in DB
      410 — journey record past its expires_at (token hardening)
      403 — requesting user is not an accepted recipient for this journey,
             OR the accepted link does not carry journey_status=True.
             Missing permission dict treated as denied — no silent default.

    On success returns (journey_record, GuardianAccessLevel.HISTORICAL_ONLY, link).
    Caller receives the link record to evaluate further permission flags
    (e.g. temp_location for destination gating).
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")

    # Token hardening: past expires_at → 410 Gone
    expires_at = rec.get("expires_at")
    if expires_at:
        try:
            if datetime.now(timezone.utc) > datetime.fromisoformat(expires_at):
                raise HTTPException(410, "Journey link has expired")
        except HTTPException:
            raise
        except Exception:
            pass   # malformed date — proceed rather than block

    # Gate A: is the requesting user an accepted recipient?
    link_ids = rec.get("recipient_link_ids") or []
    if not link_ids:
        raise HTTPException(403, "Access denied")

    link = await db.trusted_circle_links.find_one(
        {
            "id":               {"$in": link_ids},
            "invitee_user_id":  user["id"],
            "status":           "accepted",
        }
    )
    if not link:
        raise HTTPException(403, "Access denied")

    # Permission check (application-level, on the record returned by the DB
    # query above): journey_status must be explicitly True.
    # A missing permissions dict or a False value denies — no silent default,
    # no legacy grant.
    if not link.get("permissions", {}).get("journey_status", False):
        raise HTTPException(403, "Journey status permission not granted")

    # Gate B: all accepted, permitted recipients start at HISTORICAL_ONLY
    return rec, GuardianAccessLevel.HISTORICAL_ONLY, link


# ── A45/A46: telling a trusted person who has no app ────────────────────────
#
# The app fan-out below reaches people with a DHARA account. These links have
# none: they accepted from an email and are reached the same way. The alert
# record is created either way; this only decides how it leaves the building.

_EMAIL_ALERT_TYPES = {"journey_started", "missed_checkin", "journey_completed",
                      "arrival_confirmed", "help_requested", "says_safe"}
# 16 Dec 2026 (Callistus: "add email wherever notifications are sent"): a
# trusted person who HAS the app gets the push, and for the two urgent alerts
# an email too, in case the phone is silent or the push is late. Trip started
# and arrived stay push-only for app users so their inbox is not flooded.
# 29 Dec 2026: whoever got the worrying email also gets the one that ends it.
_EMAIL_BACKUP_FOR_APP_USERS = {"missed_checkin", "help_requested", "says_safe"}


def _email_recipient(link: dict, type_: str = "") -> Optional[str]:
    """The address to write to, or None when this link gets no email for
    this alert. Never to someone who has not agreed or who muted it."""
    if link.get("status") != "accepted":
        return None                      # never write to someone who has not agreed
    if link.get("muted"):
        return None
    if link.get("invitee_user_id") and type_ not in _EMAIL_BACKUP_FOR_APP_USERS:
        return None                      # reachable in the app
    from services.guardian_email import normalise_email
    return normalise_email(link.get("contact_email"))


async def _app_user_email(link: dict) -> Optional[str]:
    """Account email of a trusted person who has the app, used when the
    link itself has no contact email."""
    uid = link.get("invitee_user_id")
    if not uid:
        return None
    try:
        u = await db.users.find_one({"id": uid}, {"email": 1})
        from services.guardian_email import normalise_email
        return normalise_email((u or {}).get("email"))
    except Exception:
        return None


async def _email_linked_recipient(link: dict, rec: dict, owner_name: str, type_: str) -> bool:
    """Send one guardian email. Never raises: a mail failure must not break
    the journey action that triggered it."""
    address = _email_recipient(link, type_)
    calms = type_ in ("journey_completed", "arrival_confirmed") and (
        rec.get("help_alert_at") or rec.get("missed_checkin_notified_at"))
    if not address and (type_ in _EMAIL_BACKUP_FOR_APP_USERS or calms) and link.get("status") == "accepted" \
            and not link.get("muted"):
        address = await _app_user_email(link)
    family = rec.get("kind") == "family"
    if not address or type_ not in _EMAIL_ALERT_TYPES:
        return False
    try:
        from services import guardian_email as ge
        from services.outbound_guard import EMAIL
        from mailer import (
            email_configured, send_email,
            guardian_journey_started_email, guardian_missed_checkin_email,
            guardian_journey_safe_email, guardian_journey_ended_email, guardian_help_email,
            guardian_says_safe_email,
        )
        if not email_configured() or not ge.may_email(address):
            return False

        perms = link.get("permissions") or {}
        if type_ == "journey_started" and not perms.get("journey_updates", True):
            return False

        if family:
            from mailer import family_alert_email
            kind = {"arrival_confirmed": "arrived"}.get(type_, type_)
            when = (_local_clock(rec.get("expected_checkin_at")) if type_ == "missed_checkin"
                    else _local_clock(datetime.now(timezone.utc).isoformat()))
            subject, html = family_alert_email(
                kind=kind, owner_name=owner_name, contact_name=link.get("contact_name") or "",
                place=rec.get("destination") or "the place", when=when,
            )
            await send_email(to=address, subject=subject, html=html, channel=EMAIL,
                             **for_link(link))
            logger.info("[journey] family email sent (%s)", type_)
            return True

        # A46 (option 2): the link shows her last known AREA and nothing more,
        # and only while the journey is open. Sent only to someone she allowed
        # to see her location.
        view_url = None
        if perms.get("temp_location"):
            # 18 Dec 2026 (Callistus): the email gets the same LIVE map link
            # as WhatsApp (moving dot, route, ETA), not the old last-area
            # page. Still only for someone allowed to see her location, and
            # it works only while the journey is open.
            live = await _live_view_token(link, rec)
            if live:
                view_url = ge.guardian_live_url(live)
            else:
                token = ge.view_token_for(link["id"])
                view_url = ge.guardian_view_url(token) if token else None

        contact_name = link.get("contact_name") or ""
        if type_ == "journey_started":
            subject, html = guardian_journey_started_email(
                owner_name=owner_name, contact_name=contact_name,
                destination=rec.get("destination") or "the destination",
                expected_time=_local_clock(rec.get("expected_checkin_at")),
                view_url=view_url,
            )
        elif type_ == "missed_checkin":
            last = rec.get("last_location") if perms.get("temp_location") else None
            subject, html = guardian_missed_checkin_email(
                owner_name=owner_name, contact_name=contact_name,
                destination=rec.get("destination") or "the destination",
                shares_location=bool(perms.get("temp_location")),
                expected_time=_local_clock(rec.get("expected_checkin_at")),
                last_area=(last or {}).get("area"),
                last_seen_mins=_minutes_ago((last or {}).get("updated_at")),
                view_url=view_url,
            )
        elif type_ == "help_requested":
            last = rec.get("last_location") if perms.get("temp_location") else None
            subject, html = guardian_help_email(
                owner_name=owner_name, contact_name=contact_name,
                destination=rec.get("destination") or "the destination",
                asked_at=_local_clock(datetime.now(timezone.utc).isoformat()),
                last_area=(last or {}).get("area"),
                last_seen_mins=_minutes_ago((last or {}).get("updated_at")),
                shares_location=bool(perms.get("temp_location")),
                view_url=view_url,
            )
        elif type_ == "says_safe":
            subject, html = guardian_says_safe_email(
                owner_name=owner_name, contact_name=contact_name,
                said_at=_local_clock(datetime.now(timezone.utc).isoformat()), view_url=view_url,
            )
        elif type_ == "journey_completed":
            subject, html = guardian_journey_ended_email(
                owner_name=owner_name, contact_name=contact_name,
            )
        else:
            subject, html = guardian_journey_safe_email(
                owner_name=owner_name, contact_name=contact_name,
                destination=rec.get("destination") or "the destination",
                arrived_at=_local_clock(rec.get("safe_at") or datetime.now(timezone.utc).isoformat()),
            )
        await send_email(to=address, subject=subject, html=html, channel=EMAIL,
                             **for_link(link))
        logger.info("[journey] guardian email sent (%s)", type_)
        return True
    except Exception as e:
        logger.warning("[journey] guardian email failed (%s): %s", type_, e)
        return False


async def _whatsapp_recipient(link: dict, type_: str) -> tuple[Optional[str], Optional[str]]:
    """(+91 number, None) to message, or (None, reason) when this link must
    not / cannot get WhatsApp for this alert type. Fails closed on every
    check. reason None with no number = this alert type has no WhatsApp."""
    from api.alerts_router import _type_permission_granted, _ALWAYS_PUSH_TYPES
    from services import whatsapp as wa
    if type_ not in wa.ALERT_TEMPLATES:
        return None, None
    # 17 Dec 2026 (Callistus): app users get WhatsApp TOO, on top of the
    # push, always. Accepting the invitation is the yes; STOP is respected.
    why = wa.skip_reason(link)
    if why:
        return None, why                 # never message someone who has not agreed
    if link.get("muted") and type_ not in _ALWAYS_PUSH_TYPES:
        return None, "muted by the owner"
    if not _type_permission_granted(type_, link):
        return None, "this alert type is off for them"
    # 18 Dec 2026: app users -> the phone on their own DHARA account first.
    number = await wa.member_number(link)
    return (number, None) if number else (None, "no phone number")


async def _live_view_token(link: dict, rec: dict) -> Optional[str]:
    """Token for the live journey page, registered on the journey so the page
    can find it. None when this person may not see her location."""
    from services import guardian_email as ge
    if not (link.get("permissions") or {}).get("temp_location"):
        return None
    token = ge.live_token_for(link.get("id"), rec.get("token"))
    if not token:
        return None
    try:
        await db.safety_journeys.update_one(
            {"token": rec["token"]},
            {"$addToSet": {"live_view": {"h": ge.hash_token(token), "link_id": link["id"]}}},
        )
    except Exception as e:
        logger.warning("[journey] live link not registered: %s", type(e).__name__)
        return None
    return token


async def _whatsapp_linked_recipient(link: dict, rec: dict, owner_name: str, type_: str,
                                     number: Optional[str] = None) -> bool:
    """Send one WhatsApp alert. Never raises."""
    try:
        if not number:
            number, _why = await _whatsapp_recipient(link, type_)
        if not number:
            return False
        from services import whatsapp as wa
        from services import guardian_email as ge
        perms = link.get("permissions") or {}
        # Dec 2026 (Callistus): the trusted person follows the whole journey
        # live: map, route, moving dot, destination, ETA, status. Only for a
        # person she allowed to see her location, only while it is open.
        live_token = None
        if type_ in ("journey_started", "missed_checkin", "help_requested", "route_deviation",
                     "not_moving", "location_unavailable"):
            live_token = await _live_view_token(link, rec)
        view_url = ge.guardian_live_url(live_token) if live_token else None
        last = (rec.get("last_location") or {}) if perms.get("temp_location") else {}
        area = last.get("area")

        def details(urgent: bool) -> str:
            parts = []
            if area:
                parts.append(f"Last known area: {area}.")
            if view_url:
                parts.append(f"Follow it live: {view_url}")
            if not parts:
                parts.append("No location is shared with you for this journey.")
            if urgent:
                parts.append("If you cannot reach them and are worried, call 112.")
            return " ".join(parts)

        hi = wa.greeting_name(link)
        # 17 Dec 2026: Stop sharing / sharing ended, same words for Head Out
        # and Family Journey. No location, no live link (it has just ended).
        # 23 Dec 2026: "I'm safe" before the destination says the same, never
        # "arrived safely". Nothing more to say if she had already stopped sharing.
        if type_ == "journey_completed" and rec.get("sharing_revoked_at") and not rec.get("help_alert_at"):
            return False
        # 29 Dec 2026 (Callistus: the message must match the button): "I'm
        # safe" says safe and that the journey goes on; ending it says safe and
        # ended. "Stopped sharing" is only for Stop sharing.
        now_txt = _local_clock(datetime.now(timezone.utc).isoformat())
        if type_ in ("sharing_ended", "journey_completed", "says_safe"):
            choices = {
                "sharing_ended": [("dhara_sharing_ended", [hi, owner_name], None)],
                "says_safe": [("dhara_says_safe", [hi, owner_name, now_txt], None)],
                # The old wording only while Meta has not approved the new one.
                "journey_completed": [("dhara_journey_ended", [hi, owner_name, now_txt], None),
                                      ("dhara_sharing_ended", [hi, owner_name], None)],
            }[type_]
            res = await wa.send_first(
                to_phone=number, choices=choices,
                link_id=link.get("id"), alert_type=type_,
            )
            return res.get("status") in ("sent", "simulated")
        if rec.get("kind") == "family":
            place = rec.get("destination") or "the place"
            now_txt = _local_clock(datetime.now(timezone.utc).isoformat())
            if type_ == "missed_checkin":
                due = _local_clock(rec.get("expected_checkin_at"))
                choices = [("dhara_family_missed_checkin", [hi, owner_name, place, due], None),
                           ("dhara_missed_checkin_v2", [hi, owner_name, due,
                            "No location is shared with you for this trip. If you cannot reach them and are worried, call 112."], None)]
            elif type_ == "help_requested":
                choices = [("dhara_family_help", [hi, owner_name, place, now_txt], None),
                           ("dhara_help_requested_v2", [hi, owner_name, now_txt,
                            "No location is shared with you for this trip. If you cannot reach them and are worried, call 112."], None)]
            else:
                choices = [("dhara_family_arrived", [hi, owner_name, place, now_txt], None),
                           ("dhara_arrived_safe_v2", [hi, owner_name], None)]
            res = await wa.send_first(to_phone=number, choices=choices,
                                      link_id=link.get("id"), alert_type=type_)
            return res.get("status") in ("sent", "simulated")
        # Area line for the spaced-out (v2) wording: never empty, never a
        # variable at the very end (the template ends with fixed text).
        if not perms.get("temp_location"):
            area_line = "Not shared with you"
        else:
            area_line = area or "Not known yet"
        choices: list = []
        if type_ == "journey_started":
            params = [hi, owner_name, rec.get("destination") or "their destination",
                      _local_clock(rec.get("expected_checkin_at"))]
            if live_token:
                choices += [(t, params, [live_token]) for t in wa.JOURNEY_LIVE_TEMPLATES]
            choices.append(("dhara_journey_started_v2", params, None))
            choices.append(("dhara_journey_started", params, None))
        elif type_ == "missed_checkin":
            expected = _local_clock(rec.get("expected_checkin_at"))
            if live_token:
                choices.append(("dhara_missed_checkin_v3",
                                [hi, owner_name, expected, area_line], [live_token]))
            v1 = [hi, owner_name, expected, details(True)]
            choices.append(("dhara_missed_checkin_v2", v1, None))
            choices.append((wa.ALERT_TEMPLATES[type_], v1, None))
        elif type_ == "route_deviation":
            # 18 Dec 2026: new template, needs Meta approval (whatsapp.md §10).
            since = _local_clock(rec.get("deviation_asked_at"))
            choices.append((wa.ALERT_TEMPLATES[type_], [hi, owner_name, since, details(True)], None))
        elif type_ in ("not_moving", "location_unavailable"):
            # 21 Dec 2026: new templates, need Meta approval (whatsapp.md §12).
            # Until approved the send fails and is logged; push + live page
            # still go.
            since = _local_clock((rec.get("still_anchor") or {}).get("since") if type_ == "not_moving"
                                 else (rec.get("last_location") or {}).get("received_at"))
            choices.append((wa.ALERT_TEMPLATES[type_], [hi, owner_name, since, details(True)], None))
        elif type_ == "help_requested":
            asked = _local_clock(datetime.now(timezone.utc).isoformat())
            if live_token:
                choices.append(("dhara_help_requested_v3",
                                [hi, owner_name, asked, area_line], [live_token]))
            v1 = [hi, owner_name, asked, details(True)]
            choices.append(("dhara_help_requested_v2", v1, None))
            choices.append((wa.ALERT_TEMPLATES[type_], v1, None))
        else:  # arrival_confirmed
            arrived = _local_clock(datetime.now(timezone.utc).isoformat())
            choices.append(("dhara_arrived_safe_v3",
                            [hi, owner_name, rec.get("destination") or "their destination", arrived],
                            None))
            choices.append(("dhara_arrived_safe_v2", [hi, owner_name], None))
            choices.append((wa.ALERT_TEMPLATES[type_], [hi, owner_name], None))
        res = await wa.send_first(
            to_phone=number, choices=choices, link_id=link.get("id"), alert_type=type_,
        )
        return res.get("status") in ("sent", "simulated")
    except Exception as e:
        logger.warning("[journey] guardian WhatsApp failed (%s): %s", type_, type(e).__name__)
        return False


def _local_clock(iso: Optional[str]) -> str:
    """A time a person can read. IST, because that is where the pilot is."""
    if not iso:
        return "the set time"
    try:
        when = datetime.fromisoformat(iso)
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        ist = when.astimezone(timezone(timedelta(hours=5, minutes=30)))
        return ist.strftime("%-I:%M %p on %-d %B")
    except Exception:
        return "the set time"


HELP_DEDUPE_WINDOW_S = 120


def missed_checkin_episode(rec: dict) -> Optional[str]:
    """Identifies one missed check-in: the deadline that was missed."""
    return rec.get("expected_checkin_at") or None


async def _claim_once(key: str) -> bool:
    """True the first time `key` is seen (7-day memory, shared with push)."""
    try:
        from push import _claim_idempotency, _ensure_indexes  # noqa: PLC0415
        await _ensure_indexes(db)
        return await _claim_idempotency(db, key)
    except Exception:
        return True   # never lose a safety message over a bookkeeping hiccup


# ── Family Journey alerts (16 Dec 2026) ─────────────────────────────────────
FAMILY_MODES = ("arrival", "missedCheckin", "helpRequest")
FAMILY_TYPE_MODE = {
    "arrival_confirmed": "arrival",
    "missed_checkin":    "missedCheckin",
    "help_requested":    "helpRequest",
}


def _family_push_text(type_: str, rec: dict, user: dict) -> tuple[str, str]:
    """Lock-screen wording from the design. Place name only, never location."""
    who = (rec.get("user_display") or (user.get("name") or "").split(" ")[0] or "Your family member")
    place = rec.get("destination") or "the place"
    if type_ == "help_requested":
        return f"🆘 {who} asked for help", f"{who} needs you now. Trip to {place}. Please call {who}."
    if type_ == "missed_checkin":
        return (f"⏰ {who} missed a check-in",
                f"No check-in from {who} by {_local_clock(rec.get('expected_checkin_at'))} on the trip to {place}.")
    when = _local_clock(datetime.now(timezone.utc).isoformat())
    # No location in Family Journey: say what we know, that they told us so.
    return f"✅ {who} reached {place}", f"{who} tapped \"I've arrived\" at {when}."


# 29 Dec 2026 (Callistus: "needs help" arrived after "stopped sharing"): the
# messages of one journey reach each person in the order things happened. A
# later message waits until the earlier one has left on every channel. The
# wait is capped, so a stuck send can never hold back a help message.
IN_TURN_MAX_S = 20.0
_send_queues: "weakref.WeakValueDictionary[tuple[str, str], asyncio.Lock]" = weakref.WeakValueDictionary()


@asynccontextmanager
async def _in_turn(token: str, link_id: str):
    key = (token, link_id)
    lock = _send_queues.get(key)
    if lock is None:
        lock = _send_queues[key] = asyncio.Lock()
    mine = False
    try:
        await asyncio.wait_for(lock.acquire(), IN_TURN_MAX_S)
        mine = True
    except asyncio.TimeoutError:
        logger.warning("[journey] an earlier message is stuck; sending the next one now")
    try:
        yield
    finally:
        if mine:
            lock.release()


async def _notify_linked_recipients(
    user: dict, rec: dict, type_: str, extra_payload: Optional[dict] = None,
    idempotency_suffix: Optional[str] = None,
) -> list[str]:
    """Fan out a safety alert to every ACCEPTED trusted-circle link selected
    for this journey (rec['recipient_link_ids']). Best-effort — a push/alert
    failure must never break the journey action that triggered it.

    idempotency_suffix: for alert types that can legitimately fire more than
    once in the same journey, the default per-journey
    idempotency key (token:type:link_id) would wrongly dedupe the SECOND
    episode as "already sent". Callers of such types pass something that
    uniquely identifies the episode (e.g. when it started) so each episode
    gets its own key, while retries of the SAME episode's call still dedupe.

    A31: returns the ids of the links that were told: an alert record exists
    (new, or from an earlier identical call), or WhatsApp or email took the
    message. A link is left out when it is missing, not accepted, lacks the
    permission this alert type needs, or every channel failed. This says an alert was RAISED on the
    server; it does not say a push reached the person or that they saw it.
    """
    link_ids = rec.get("recipient_link_ids") or []
    alerted: list[str] = []
    if not link_ids:
        return alerted
    payload = {
        "destination": rec.get("destination"),
        "journey_status": rec.get("status"),
        "expected_checkin_at": rec.get("expected_checkin_at"),
    }
    last_loc = rec.get("last_location")
    if last_loc:
        try:
            age_min = int((datetime.now(timezone.utc) - datetime.fromisoformat(last_loc["updated_at"])).total_seconds() / 60)
        except Exception:
            age_min = None
        payload["last_location"] = {
            "area": last_loc.get("area"), "accuracy": last_loc.get("accuracy"),
            "updated_at": last_loc.get("updated_at"), "age_minutes": age_min,
            # P1 Map Integration: lat/lng now included so an authorized
            # recipient's Alerts screen can render a marker + accuracy
            # circle. Safe to add unconditionally here because the SAME
            # permission check already enforced at read time in
            # alerts_router.py (_sanitize_location) strips this ENTIRE
            # last_location object — lat/lng included — for any recipient
            # whose link is not accepted or does not have temp_location=True.
            # No separate per-field filtering needed; see P0 security hotfix.
            "lat": last_loc.get("lat"), "lng": last_loc.get("lng"),
        }
    if extra_payload:
        payload.update(extra_payload)
    family = rec.get("kind") == "family"
    push_title = push_message = None
    if family:
        mode = FAMILY_TYPE_MODE.get(type_)
        if not mode:
            return alerted          # e.g. journey_started: not part of Family Journey
        push_title, push_message = _family_push_text(type_, rec, user)

    async def tell(link_id: str) -> bool:
        """One person, every channel. True when any of them took it."""
        async with _in_turn(rec["token"], link_id):
            raised = False
            try:
                if family and mode not in ((rec.get("recipient_alerts") or {}).get(link_id) or []):
                    return False        # she did not choose this alert for this person
                link = await db.trusted_circle_links.find_one({"id": link_id, "owner_id": user["id"]})
                if not link:
                    return False
                base_key = f"{rec['token']}:{type_}:{link_id}" if type_ != "journey_status" else None
                idempotency_key = f"{base_key}:{idempotency_suffix}" if base_key and idempotency_suffix else base_key
                doc = await create_alert_and_notify(
                    type_=type_, owner_id=user["id"], owner_name=user.get("name") or "A DHARA user",
                    link=link, payload=payload, journey_token=rec["token"],
                    idempotency_key=idempotency_key,
                    push_title=push_title, push_message=push_message,
                )
                raised = bool(doc)
                # A45: the same news by email, for a trusted person with no app.
                # Independent of `doc`: an alert record is for the app's own
                # Alerts screen, which an email guardian will never open.
                # Push-only (7 Dec 2026): sent at most once per alert key, so a
                # retry or a second trigger never emails the same news twice.
                if doc and doc.get("deduplicated"):
                    return raised
                # WhatsApp (Dec 2026): the same news on WhatsApp for every
                # trusted person who agreed to it, app users included (17 Dec). Claimed separately from
                # email so one channel's retry never silences the other, and each
                # still goes at most once per alert key.
                wa_number, wa_why = await _whatsapp_recipient(link, type_)
                if idempotency_key and wa_number:
                    # 29 Dec 2026: someone reached on WhatsApp or email only
                    # was told too. Counting app alerts alone made her phone
                    # say "NOT told" after her circle had the message.
                    if not await _claim_once(f"wa:{idempotency_key}"):
                        raised = True           # an earlier identical call sent it
                    elif await _whatsapp_linked_recipient(
                        link, rec, user.get("name") or "A DHARA user", type_, number=wa_number,
                    ):
                        raised = True
                elif idempotency_key and wa_why and await _claim_once(f"waskip:{idempotency_key}"):
                    # 18 Dec 2026: say on the dashboard WHY no WhatsApp went out.
                    from services import whatsapp as wa
                    await wa.log_skipped(link, type_, wa_why)
                if idempotency_key and not await _claim_once(f"email:{idempotency_key}"):
                    return raised
                if await _email_linked_recipient(
                    link, rec, user.get("name") or "A DHARA user", type_,
                ):
                    raised = True
            except Exception as e:
                logger.warning("[journey] alert fan-out failed for link %s: %s", link_id, e)
            return raised

    # 29 Dec 2026 (Callistus): everyone is told at the same moment, so one
    # slow email never makes the next person wait for a help message.
    raised = await asyncio.gather(*(tell(link_id) for link_id in link_ids))
    alerted = [link_id for link_id, ok in zip(link_ids, raised) if ok]
    return alerted


# ── Models ────────────────────────────────────────────────────────────────────

class JourneyIn(BaseModel):
    destination: str = Field(..., min_length=1, max_length=_MAX_LABEL)
    duration_mins: int = Field(..., ge=1, le=1440)   # 1 min – 24 h
    recipient_link_ids: list[str] = Field(default_factory=list)   # accepted trusted_circle_links chosen for THIS journey
    # How many minutes before expected_checkin_at the OWNER (not the circle) gets a
    # reminder push. None = no reminder. Consumed by deadline_worker._run_reminders.
    remind_before_mins: Optional[int] = Field(default=None, ge=1, le=120)
    # Whether deadline_worker should actually notify the trusted circle once the
    # grace period after expected_checkin_at elapses. True preserves the existing
    # (pre-existing) automatic missed-checkin behaviour; False lets the owner opt
    # out of automatic escalation for this journey while the deadline is still tracked.
    auto_notify_on_no_response: bool = True
    # Planned arrival area — stored for the record; not shown on the public page.
    destination_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    destination_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    radius_meters: Optional[int] = Field(default=None, ge=50, le=2000)   # matches safety_router RADIUS_MIN_M/MAX_M
    # A30: a reference the app makes once per journey and sends with every
    # create attempt. If an attempt reached the server but its reply was lost,
    # the retry carries the same reference and gets the SAME journey back
    # instead of a second one (a second one would run its own deadline and
    # alert the circle after the owner had already checked in safe).
    client_ref: Optional[str] = Field(default=None, min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_.-]+$")
    # 16 Dec 2026 — Family Journey. kind="family": family wording, no
    # "journey started" message, and each person hears only what she chose
    # for them: recipient_alerts = {link_id: ["arrival","missedCheckin","helpRequest"]}.
    kind: Optional[str] = Field(default=None, pattern=r"^family$")
    recipient_alerts: Optional[Dict[str, List[str]]] = None

    @field_validator("recipient_alerts")
    @classmethod
    def _valid_alerts(cls, v):
        if v is None:
            return v
        if len(v) > 10:
            raise ValueError("too many people")
        for modes in v.values():
            if len(modes) > 3 or any(m not in FAMILY_MODES for m in modes):
                raise ValueError("unknown alert choice")
        return v


class LocationIn(BaseModel):
    lat: float = Field(..., ge=-90,  le=90)
    lng: float = Field(..., ge=-180, le=180)
    accuracy: float = Field(default=0, ge=0)
    area: str  = Field(default="", max_length=200)   # reverse-geocoded by device
    # A07: how long ago the device took this fix, measured on the device at the
    # moment it sent the request. An AGE rather than a clock time, so a wrong
    # phone clock or time zone cannot distort it: the server subtracts it from
    # its own clock. Absent on older app builds (the fix is then treated as
    # taken on arrival, as before). Capped at 24 h, the life of a journey.
    age_seconds: Optional[float] = Field(default=None, ge=0, le=86_400)
    # 21 Dec 2026: this app sends a point at least every 15 s even standing
    # still, so a silence of minutes really means the phone went quiet.
    heartbeat: Optional[bool] = None
    # A07: where the fix came from. Only a real device fix ("gps") may be
    # stored. Absent on older app builds (accepted, recorded as "unknown").
    source: Optional[str] = Field(default=None, max_length=20, pattern=r"^[a-z_]+$")


# Live tracking (7 Dec 2026): the phone sends a position every 10 s while a
# journey is active; anything arriving sooner than this after the last one is
# answered "throttled" and held on the phone (A10).
# 18 Dec 2026: 3 s (was 8 s): phones now send every 4 s for a smooth live dot.
# 20 Dec 2026 (Callistus, "very precise"): 1 s; phones send every 2 s.
LOCATION_MIN_INTERVAL_S = 1
# A route line is at most this many points; the app thins longer lines.
ROUTE_MAX_POINTS = 1500


class RouteIn(BaseModel):
    """The route the traveller's phone fetched (GET /api/geo/directions),
    saved on the journey so the trusted person's live map can draw the same
    line and arrival time WITHOUT a second paid route request."""
    points: List[List[float]] = Field(..., min_length=2, max_length=ROUTE_MAX_POINTS)
    distance_m: Optional[float] = Field(default=None, ge=0, le=2_000_000)
    duration_s: Optional[float] = Field(default=None, ge=0, le=7 * 86_400)
    # How far the phone was from the destination when this route was fetched,
    # in a straight line; the guardian page scales the arrival time by it.
    from_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    from_lng: Optional[float] = Field(default=None, ge=-180, le=180)

    @field_validator("points")
    @classmethod
    def _valid_points(cls, v: List[List[float]]) -> List[List[float]]:
        for p in v:
            if len(p) != 2 or not (-90 <= p[0] <= 90) or not (-180 <= p[1] <= 180):
                raise ValueError("each point must be [lat, lng]")
        return v


class ExtendIn(BaseModel):
    additional_mins: int = Field(..., ge=1, le=360)
    # Family Journey "I'm OK": the next check-in is counted from NOW, not
    # added on top of the old deadline.
    from_now: bool = False


class ChangeDestinationIn(BaseModel):
    destination: str = Field(..., min_length=1, max_length=_MAX_LABEL)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


# ── Routes ────────────────────────────────────────────────────────────────────

@router.post("/journey/status", status_code=201)
async def create_journey(body: JourneyIn, user: dict = Depends(current_user)):
    """Create a journey record and return a public status URL.

    A30: when the app sends a client_ref and this user already has an
    in-progress, unexpired journey with the same reference, that journey is
    returned unchanged: no second record and no second "journey started"
    notification. The reply also carries the server's own clock and the
    deadline it is holding, so the app can show that the alarm is armed.
    """
    now   = datetime.now(timezone.utc)
    if body.client_ref:
        existing = await db.safety_journeys.find_one(
            {"user_id": user["id"], "client_ref": body.client_ref, "status": "in_progress"}
        )
        if existing:
            still_open = True
            try:
                still_open = now <= datetime.fromisoformat(existing["expires_at"])
            except (KeyError, TypeError, ValueError):
                pass
            if still_open:
                return {
                    "token":               existing["token"],
                    "expires_at":          existing.get("expires_at"),
                    "expected_checkin_at": existing.get("expected_checkin_at"),
                    "server_time":         now.isoformat(),
                    "created":             False,
                }
    token = _new_token()
    display_name = (user.get("name") or "").split()[0] or "User"   # first name only

    doc = {
        "token":               token,
        "user_id":             user["id"],
        "user_display":        display_name,
        "destination":         body.destination.strip(),
        "started_at":          now.isoformat(),
        "expected_checkin_at": (now + timedelta(minutes=body.duration_mins)).isoformat(),
        "status":              "in_progress",
        "safe_at":             None,
        "sharing_revoked_at":  None,   # set by POST .../revoke — owner withdraws sharing without claiming arrival
        "created_at":          now.isoformat(),
        "expires_at":          (now + timedelta(hours=_TTL_HOURS)).isoformat(),
        # A12: when this record disappears, as a real BSON date — Mongo's TTL
        # monitor cannot act on the ISO strings this module stores. Pushed out
        # later if her circle is ever alerted for this journey.
        "purge_at":            _purge_moment(now + timedelta(minutes=body.duration_mins), now=now),
        "incident":            False,
        "recipient_link_ids":  body.recipient_link_ids,
        "remind_before_mins":  body.remind_before_mins,
        "reminder_sent_at":    None,
        "auto_notify_on_no_response": body.auto_notify_on_no_response,
        "destination_lat":     body.destination_lat,
        "destination_lng":     body.destination_lng,
        "radius_meters":       body.radius_meters,
        "client_ref":          body.client_ref,
        "kind":                body.kind or None,
        "recipient_alerts":    body.recipient_alerts if body.kind == "family" else None,
    }
    if body.kind == "family":
        # First names of who hears about a missed check-in, for her own
        # "Check in now or Amma will be told" reminder.
        names = []
        for lid, modes in (body.recipient_alerts or {}).items():
            if "missedCheckin" in modes and lid in body.recipient_link_ids:
                l = await db.trusted_circle_links.find_one(
                    {"id": lid, "owner_id": user["id"], "status": "accepted"}, {"contact_name": 1})
                if l and l.get("contact_name"):
                    names.append(l["contact_name"].split()[0])
        doc["missed_names"] = names
    await db.safety_journeys.insert_one(doc)
    await _notify_linked_recipients(user, doc, "journey_started")
    return {
        "token":               token,
        "expires_at":          doc["expires_at"],
        "expected_checkin_at": doc["expected_checkin_at"],
        "server_time":         now.isoformat(),
        "created":             True,
    }


class SafeIn(BaseModel):
    # 12 Dec 2026: which button closed the journey. "arrived" = "I arrived"
    # (in the app or on the arrival notification): her circle is told she
    # ARRIVED SAFELY. Anything else / no body = "I'm safe" (journey completed).
    # 23 Dec 2026: a button alone is not proof; see _arrival_is_true.
    reason: Optional[str] = Field(default=None, max_length=20)
    # The phone's own check when the button was tapped (no coordinates sent:
    # she has said she is safe). Absent on older app builds.
    at_destination: Optional[bool] = None


# How far outside the arrival circle still counts as being there, plus the
# reading's own accuracy (at most 100 m). Same slack as the phone's check.
ARRIVAL_EXTRA_M = 150.0
ARRIVAL_DEFAULT_RADIUS_M = 200.0
# A place older than this no longer says where she is now.
ARRIVAL_LAST_PLACE_MAX_S = 15 * 60
# A place this fresh wins over what the phone says.
ARRIVAL_LAST_PLACE_FRESH_S = 2 * 60


def _arrival_is_true(rec: dict, at_destination: Optional[bool], now: datetime) -> bool:
    """May her circle be told "arrived safely"? (23 Dec 2026: a journey was
    reported as arrived with 13 to 20 minutes still to go.) Only when a
    location shows she is at the destination. Family Journey has no location
    at all, so there her own word stands."""
    if rec.get("kind") == "family":
        return True
    if rec.get("destination_lat") is None or rec.get("destination_lng") is None:
        return False
    last = rec.get("last_location") or {}
    if last.get("lat") is None or last.get("lng") is None:
        return at_destination is True
    try:
        age_s = (now - datetime.fromisoformat(last.get("updated_at") or last.get("received_at"))).total_seconds()
    except (TypeError, ValueError):
        return at_destination is True
    limit = (float(rec.get("radius_meters") or ARRIVAL_DEFAULT_RADIUS_M) + ARRIVAL_EXTRA_M
             + min(float(last.get("accuracy") or 0), 100.0))
    near = _meters_to_route(rec["destination_lat"], rec["destination_lng"],
                            [[last["lat"], last["lng"]]]) <= limit
    if at_destination is True:
        return near or age_s > ARRIVAL_LAST_PLACE_FRESH_S
    return at_destination is None and near and age_s <= ARRIVAL_LAST_PLACE_MAX_S


@router.patch("/journey/status/{token}/safe", status_code=200)
async def mark_safe(token: str, user: dict = Depends(current_user),
                    body: Optional[SafeIn] = Body(default=None)):
    """User marks their own journey as completed safely.

    Deliberately INDEPENDENT of `sharing_revoked_at`: a traveller who
    earlier withdrew sharing must still be able to confirm they arrived
    safely — revoking sharing never claimed anything about arrival, so
    there is nothing to "protect" by blocking this transition. The public
    page's location/map withholding is driven solely by `_sharing_closed`
    (status=="safe" OR sharing_revoked_at set) — that gate is unaffected
    by this change and keeps coordinates hidden in every combination.
    See journey_status_page() for how the two flags render together when
    both are set (distinct combined message, not an overwrite)."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if rec["status"] == "safe":
        # PR-2A: clean any legacy location that predates this patch.
        # No notification — the completion alert was already sent on the
        # first safe call; this is idempotent cleanup only.
        await db.safety_journeys.update_one(
            {"token": token},
            {"$set": {"location_log": []}, "$unset": {"last_location": ""}},
        )
        return {"ok": True, "already_safe": True}
    now = datetime.now(timezone.utc)
    said_arrived = bool(body and (body.reason or "").lower() == "arrived")
    arrived = said_arrived and _arrival_is_true(rec, body.at_destination, now)
    if said_arrived and not arrived:
        logger.info("[journey] 'arrived' tapped away from the destination: circle told it ended")
    await db.safety_journeys.update_one(
        {"token": token},
        {
            "$set": {
                "status":       "safe",
                "safe_at":      now.isoformat(),
                # 23 Dec 2026: every page that says "arrived" reads this.
                "closed_reason": "arrived" if arrived else "ended",
                "location_log": [],           # PR-2A: clear log atomically with status
            },
            "$unset": {"last_location": ""},  # PR-2A: remove last_location atomically
        },
    )
    rec["status"] = "safe"
    rec["safe_at"] = now.isoformat()
    alert_type = "arrival_confirmed" if arrived else "journey_completed"
    alerted = await _notify_linked_recipients(user, rec, alert_type)
    logger.info("[journey] closed safe (%s): %d of %d circle links alerted",
                alert_type, len(alerted), len(rec.get("recipient_link_ids") or []))
    # A12: the live trail is already gone (above). One anonymous line stays,
    # so the product can be counted after the journey itself is deleted.
    await _record_journey_stat(rec, "safe")
    # told: how many people this was raised for, so the phone never claims
    # "your circle knows" when nobody was told.
    return {"ok": True, "safe_at": now.isoformat(), "arrived": arrived, "told": len(alerted)}


@router.post("/journey/status/{token}/revoke", status_code=200)
async def revoke_sharing(token: str, user: dict = Depends(current_user)):
    """Owner explicitly withdraws location/status sharing for this
    journey's link — distinct from `mark_safe` (which asserts "I
    arrived"); this says "stop showing anyone anything new from this
    link", with no claim about arrival. Use case: the user changed their
    mind, the plan changed, or they simply no longer want the link live.

    Takes effect IMMEDIATELY for every current holder of the public URL —
    the original recipient(s) and anyone they may have forwarded the link
    to alike — because journey_status_page() re-reads this record on
    every request; there is no cache to invalidate. See _sharing_closed()
    docstring for the current shared-link limitation (this closes the
    link for ALL holders at once; there is no per-recipient granularity
    without per-recipient tokens — see the design doc).

    Idempotent: revoking an already-revoked or already-safe journey is a
    harmless no-op.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        # PR-2A: clean any legacy location without re-firing the notification.
        await db.safety_journeys.update_one(
            {"token": token},
            {"$set": {"location_log": []}, "$unset": {"last_location": ""}},
        )
        return {"ok": True, "already_closed": True}
    now = datetime.now(timezone.utc)
    await db.safety_journeys.update_one(
        {"token": token},
        {
            "$set": {
                "sharing_revoked_at": now.isoformat(),
                "location_log":       [],          # PR-2A: clear log atomically
            },
            "$unset": {"last_location": ""},        # PR-2A: remove last_location atomically
        },
    )
    rec["sharing_revoked_at"] = now.isoformat()
    # Reuses the pre-existing (previously-unwired) "sharing_ended" alert
    # type already defined in alerts_router.py's _TITLES — informs any
    # ACCEPTED in-app Trusted Circle recipients that sharing has ended.
    # Their read-time permission check (alerts_router._sanitize_location)
    # now also treats sharing_revoked_at as closed, so no stale location
    # leaks through this notification either.
    await _notify_linked_recipients(user, rec, "sharing_ended")
    # A12: the trail is gone (above); the anonymous line stays.
    await _record_journey_stat(rec, "sharing_withdrawn")
    return {"ok": True, "revoked_at": rec["sharing_revoked_at"]}


# ── A12: her own control over her history ────────────────────────────────────
#
# Immediate, not on any timer. Google Play requires an app with accounts to
# offer deletion of the data tied to them, and the DPDP Act requires erasure
# when she withdraws consent. The anonymous counts in journey_stats are not
# touched: they hold no identifier and cannot be traced back to her.

@router.delete("/journey/status/{token}", status_code=200)
async def delete_journey(token: str, user: dict = Depends(current_user)):
    """Delete one of her journeys, now. Also stops any alert for it."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        return {"ok": True, "deleted": 0}          # already gone: nothing to say
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    res = await db.safety_journeys.delete_one({"token": token, "user_id": user["id"]})
    logger.info("[journey] user deleted 1 journey")
    return {"ok": True, "deleted": res.deleted_count}


@router.delete("/journey/history", status_code=200)
async def delete_journey_history(user: dict = Depends(current_user)):
    """Delete every journey of hers that is over.

    A journey still in progress is left alone on purpose: deleting it would
    silently switch off the alarm her circle is relying on. She ends it with
    "I'm safe" or "Stop sharing" first, then deletes.
    """
    res = await db.safety_journeys.delete_many({
        "user_id": user["id"],
        "status": {"$ne": "in_progress"},
    })
    still_running = await db.safety_journeys.count_documents({
        "user_id": user["id"], "status": "in_progress",
    })
    logger.info("[journey] user deleted %d past journeys", res.deleted_count)
    return {"ok": True, "deleted": res.deleted_count, "still_running": still_running}


class MissedCheckinIn(BaseModel):
    # A31: why the app is reporting. "auto" = its own timer ran out;
    # "manual" = the owner tapped "Raise alert now". Older builds send no body.
    trigger: Optional[str] = Field(default=None, pattern=r"^(auto|manual)$")


@router.post("/journey/status/{token}/missed-checkin", status_code=200)
async def report_missed_checkin(
    token: str, body: Optional[MissedCheckinIn] = None, user: dict = Depends(current_user),
):
    """Client calls this when its own local check-in timer expires with no
    response, for the case where the app is in the foreground to notice.
    deadline_worker.py independently watches expected_checkin_at server-side
    (5-min grace) so the same escalation still fires even if the app was
    closed or backgrounded past the deadline. The two paths can race (this
    endpoint doesn't set missed_checkin_notified_at), but create_alert_and_notify
    dedupes on idempotency_key (f"{token}:missed_checkin:{link_id}"), which is
    identical regardless of which path triggered it — so a recipient still
    only ever gets one missed-checkin alert per journey.

    INTENTIONAL CONSEQENCE OF REVOKING SHARING: once `sharing_revoked_at`
    is set, this call becomes a no-op — a missed check-in after the
    traveller has withdrawn sharing will NOT escalate to their Trusted
    Circle. This is a deliberate trade-off (withdrawing a link that can
    show nothing further also withdraws the passive missed-check-in
    safety net tied to that same link), not an oversight. The frontend
    MUST surface this consequence to the user before they tap "Withdraw
    sharing" (see the Head Out stop-sharing warning next to that
    button) — silently turning off an active safety escalation without
    telling the traveller would itself be a safety regression.
    `report_help_requested` (above) is explicitly NOT gated the same way:
    "Need help" must always reach the Trusted Circle regardless of any
    earlier revoke."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    # A31: the reply now says what actually happened, so the app can stop
    # telling the owner her circle "has been notified" on its own timer.
    selected = len(rec.get("recipient_link_ids") or [])
    if _sharing_closed(rec):
        return {
            "ok": True, "skipped": "journey already completed or sharing withdrawn",
            "skipped_reason": "journey_completed" if rec.get("status") == "safe" else "sharing_withdrawn",
            "alerted_link_ids": [], "selected": selected,
        }
    # The owner chose "Do nothing" for missed check-ins on this journey. An
    # automatic report must respect that (deadline_worker already does). A
    # deliberate "Raise alert now" still goes through.
    if body and body.trigger == "auto" and not rec.get("auto_notify_on_no_response", True):
        return {
            "ok": True, "skipped": "owner chose not to notify automatically",
            "skipped_reason": "auto_notify_off",
            "alerted_link_ids": [], "selected": selected,
        }
    # Push-only (7 Dec 2026): one missed check-in alert per DEADLINE. The
    # phone's report, "Raise alert now" and the server's own deadline check
    # all share this key, so they never alert twice for the same deadline,
    # while a later deadline (after "Extend time") still gets its own alert.
    alerted = await _notify_linked_recipients(
        user, rec, "missed_checkin",
        idempotency_suffix=missed_checkin_episode(rec),
    )
    # A12: her circle was alerted, so this journey is kept for
    # INCIDENT_RETENTION_DAYS instead of the ordinary window, and counted.
    await mark_journey_incident(token)
    if not rec.get("incident"):
        await _record_journey_stat(rec, "missed_checkin")
    return {"ok": True, "alerted_link_ids": alerted, "selected": selected}


@router.post("/journey/status/{token}/heartbeat", status_code=200)
async def record_heartbeat(token: str, user: dict = Depends(current_user)):
    """Owner-only: records last_heartbeat_at without affecting the check-in deadline.

    Heartbeats indicate that the traveller's device is connected and the app
    is in the foreground.  They do NOT reset or extend expected_checkin_at —
    the personal check-in deadline is set once at journey creation and stays
    fixed until mark_safe or revoke_sharing closes the journey.

    F1 invariant: recording a heartbeat neither satisfies nor suppresses the
    server-side deadline worker.  The worker evaluates expected_checkin_at
    against the current clock; last_heartbeat_at is stored for diagnostics
    only and is never read by the deadline worker.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        raise HTTPException(409, "Journey already completed or sharing withdrawn")
    now = datetime.now(timezone.utc)
    await db.safety_journeys.update_one(
        {"token": token},
        {"$set": {"last_heartbeat_at": now.isoformat()}},
    )
    return {"ok": True, "heartbeat_at": now.isoformat()}


@router.post("/journey/status/{token}/help", status_code=200)
async def report_help_requested(token: str, user: dict = Depends(current_user)):
    """Explicit 'Need help' tap during an active journey — distinct from a
    missed check-in: the student actively asked, rather than just being
    unresponsive."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    # 29 Dec 2026 (Callistus): never "needs help" about a journey that is
    # over; its live link shows nothing. told=0 makes the phone say plainly
    # that nobody was told, and to call 112.
    if rec.get("status") == "safe":
        logger.info("[journey] help tapped after the journey ended: not sent")
        return {"ok": True, "told": 0, "closed": True}
    # Push-only (7 Dec 2026): a double tap, or a retry of the same press,
    # must not alert her circle twice. The first press claims a short window
    # atomically; presses inside it reuse the same alert. A press after the
    # window is a new request for help and alerts again.
    now = datetime.now(timezone.utc)
    window_start = (now - timedelta(seconds=HELP_DEDUPE_WINDOW_S)).isoformat()
    claim = await db.safety_journeys.update_one(
        {"token": token, "status": {"$ne": "safe"}, "$or": [
            {"help_alert_at": None},
            {"help_alert_at": {"$lt": window_start}},
        ]},
        {"$set": {"help_alert_at": now.isoformat()}},
    )
    if claim.modified_count == 0:
        cur = await db.safety_journeys.find_one({"token": token}, {"status": 1}) or {}
        if cur.get("status") == "safe":        # ended in this very moment
            return {"ok": True, "told": 0, "closed": True}
        return {"ok": True, "deduplicated": True}
    # Asking for help answers any open "Are you okay?" (18 Dec 2026).
    await db.safety_journeys.update_one({"token": token}, {"$set": {"deviation_asked_at": None}})
    alerted = await _notify_linked_recipients(
        user, rec, "help_requested", idempotency_suffix=now.isoformat(),
    )
    # told=0: the phone must say nobody was reached, never "help sent".
    return {"ok": True, "told": len(alerted)}


# "I'm safe" during a journey: the next check-in is at least this far away.
SAFE_NEXT_CHECKIN_MIN = 15
SAFE_CHECKIN_SOON_MIN = 5


@router.post("/journey/status/{token}/im-safe", status_code=200)
async def say_safe(token: str, user: dict = Depends(current_user)):
    """29 Dec 2026 (Callistus): "when clicked on I am safe, the journey still
    continues". Tells her circle she says she is safe, takes back an open help
    or missed check-in, and keeps the journey and the live location running.
    Only "I've arrived" (or End journey) closes it: PATCH .../safe.

    Its own address on purpose: app builds before this one forget the journey
    when they send .../safe, so that call must keep ending it. Otherwise their
    alarm would run on with nobody to answer it.

    If the check-in time has passed or is close, it moves to
    SAFE_NEXT_CHECKIN_MIN minutes from now, so she is still looked after."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if rec.get("status") == "safe":
        return {"ok": True, "closed": True, "told": 0}
    now = datetime.now(timezone.utc)
    worried = bool(
        rec.get("help_alert_at") or rec.get("missed_checkin_notified_at")
        or (rec.get("deviation_asked_at") and rec.get("deviation_alerted_for") == rec.get("deviation_asked_at"))
        or (rec.get("stop_asked_at") and rec.get("stop_alerted_for") == rec.get("stop_asked_at")))
    said_before = rec.get("safe_said_at")
    again = _age_seconds(said_before, now) if said_before else None
    deadline = rec.get("expected_checkin_at")
    try:
        due = datetime.fromisoformat(deadline)
    except (TypeError, ValueError):
        due = now
    change: dict = {
        "help_alert_at": None, "deviation_asked_at": None, "deviation_answered_at": now.isoformat(),
        "stop_asked_at": None, "stop_answered_at": now.isoformat(),
    }
    if (rec.get("still_anchor") or {}).get("lat") is not None:
        change["still_anchor.since"] = now.isoformat()
    if due < now + timedelta(minutes=SAFE_CHECKIN_SOON_MIN):
        due = now + timedelta(minutes=SAFE_NEXT_CHECKIN_MIN)
        deadline = due.isoformat()
        change.update({
            "expected_checkin_at": deadline, "missed_checkin_notified_at": None,
            "reminder_sent_at": None,
            "purge_at": _purge_moment(due, incident=bool(rec.get("incident")), now=now),
        })
    # A double tap says nothing twice; a new worry since then always does.
    repeat = not worried and again is not None and again < HELP_DEDUPE_WINDOW_S
    if not repeat:
        change["safe_said_at"] = now.isoformat()
    claim = await db.safety_journeys.update_one(
        {"token": token, "status": {"$ne": "safe"}, "safe_said_at": said_before,
         "help_alert_at": rec.get("help_alert_at")},
        {"$set": change},
    )
    reply = {"ok": True, "expected_checkin_at": deadline, "server_time": now.isoformat()}
    if claim.modified_count == 0:
        cur = await db.safety_journeys.find_one({"token": token}) or {}
        if cur.get("status") == "safe":
            return {"ok": True, "closed": True, "told": 0}
        if cur.get("help_alert_at") and cur.get("help_alert_at") != rec.get("help_alert_at"):
            # Help was tapped in this very moment: never hide it.
            raise HTTPException(409, "Help was just sent. Tap I'm safe again.")
        return {**reply, "expected_checkin_at": cur.get("expected_checkin_at"), "deduplicated": True}
    if repeat or (rec.get("sharing_revoked_at") and not worried):
        return {**reply, "deduplicated": True}
    alerted = await _notify_linked_recipients(
        user, {**rec, "expected_checkin_at": deadline}, "says_safe", idempotency_suffix=now.isoformat(),
    )
    return {**reply, "told": len(alerted)}


# ── Not moving / phone went silent (21 Dec 2026, Callistus) ────────────────
# "a notification sent when they are off going and giving no movement, and on
# the live map". The server judges it from the points it already gets, so it
# works with the app open, closed or in a pocket:
#  - not moving: within STOP_MOVE_M of one spot for STOP_ASK_MIN minutes, away
#    from the start and the destination -> she is asked "Are you okay?"; no
#    answer (moving again, I'm okay, help, ending) in STOP_ANSWER_MIN -> her
#    circle is told (deadline_worker._run_stops).
#  - silent: no point for SILENT_ALERT_MIN minutes from a phone that sends a
#    15 s heartbeat -> her circle is told at once (she can't be asked).
# Numbers are server settings, so they can be tuned without a new APK.
def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, "") or default))
    except ValueError:
        return default


STOP_ASK_MIN = _env_int("HEADOUT_STOP_ASK_MIN", 10)
STOP_ANSWER_MIN = _env_int("HEADOUT_STOP_ANSWER_MIN", 5)
SILENT_ALERT_MIN = _env_int("HEADOUT_SILENT_ALERT_MIN", 3)
# 23 Dec 2026: her circle is still told after SILENT_ALERT_MIN, but a short
# silence is nearly always weak signal. The live page stays calm until this.
SILENT_URGENT_MIN = _env_int("HEADOUT_SILENT_URGENT_MIN", 10)
STOP_MOVE_M = 40.0
STOP_IGNORE_NEAR_START_M = 200.0


def _stop_check_for(rec: dict) -> Optional[dict]:
    """What the phone should ask her now (sent with each upload answer)."""
    asked = rec.get("stop_asked_at")
    if asked and rec.get("stop_alerted_for") != asked:
        return {"kind": "not_moving", "asked_at": asked,
                "since": (rec.get("still_anchor") or {}).get("since"),
                "circle_told_after_s": STOP_ANSWER_MIN * 60}
    return None


# ── Server re-plans the route (21 Dec 2026, Callistus) ─────────────────────
# "Until the app is opened it is not getting rerouted": the phone only
# re-planned at 150 m off the line, once a minute, and only when Android let
# its background task run. The server already gets every fix (app open or
# not), so it re-plans here: two good fixes in a row more than
# SERVER_REROUTE_OFF_M (30 m) off the saved line -> a fresh Google route from where
# she is, at most once per SERVER_REROUTE_MIN_GAP_S. The live page redraws
# on route.computed_at. The phone's own re-plan stays as a backup.
SERVER_REROUTE_OFF_M = 30.0
SERVER_REROUTE_MIN_GAP_S = 10
SERVER_REROUTE_MAX_ACCURACY_M = 30.0
SERVER_REROUTE_MAX_PER_JOURNEY = 300
# 22 Dec 2026 (Callistus: "the real-time ETA is not working"): the arrival
# time came from the route planned at the start (or at the last re-plan) and
# never saw new traffic. The server asks Google again (traffic-aware) and
# saves it as the route (source "eta"), so her screen, the trip card and her
# circle's live map all get a fresh time.
# 23 Dec 2026 (his ask: not every minute, only "when there is traffic or no
# movement"): it asks only when she is FALLING BEHIND the planned time, i.e.
# stopped or crawling. On plan, the time just counts down as she gets closer,
# with no Google call. Rules:
#  - behind plan by ETA_BEHIND_S (2 min) or more since the last Google time;
#  - at most every ETA_REFRESH_S (60 s); still standing in the same spot as
#    the last ask: at most every ETA_STILL_GAP_S (5 min).
# Routes "Pro" India $3 / 1,000, 35,000 free a month. ETA_REFRESH_S 0 = off.
ETA_REFRESH_S = _env_int("HEADOUT_ETA_REFRESH_S", 60)
ETA_BEHIND_S = _env_int("HEADOUT_ETA_BEHIND_S", 120)
ETA_STILL_GAP_S = _env_int("HEADOUT_ETA_STILL_GAP_S", 300)
ETA_STILL_M = 60.0
_reroute_tasks: set = set()


def _meters_to_route(lat: float, lng: float, points) -> float:
    """Shortest distance (m) from a point to a [lat, lng] polyline, on a flat
    local projection (good to well under 1 m at city scale)."""
    import math
    k_lat = 111_320.0
    k_lng = 111_320.0 * math.cos(math.radians(lat))
    best = float("inf")
    prev = None
    for p in points:
        x, y = (p[1] - lng) * k_lng, (p[0] - lat) * k_lat
        if prev is None:
            best = min(best, math.hypot(x, y))
        else:
            ax, ay = prev
            dx, dy = x - ax, y - ay
            l2 = dx * dx + dy * dy
            t = 0.0 if l2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / l2))
            best = min(best, math.hypot(ax + t * dx, ay + t * dy))
        prev = (x, y)
    return best


def _good_fix(loc) -> bool:
    try:
        acc = loc.get("accuracy")
        return acc is not None and float(acc) <= SERVER_REROUTE_MAX_ACCURACY_M
    except (TypeError, ValueError):
        return False


def _should_server_reroute(rec: dict, new_loc: dict, now: datetime) -> bool:
    route = rec.get("route") or {}
    pts = route.get("points") or []
    if len(pts) < 2:
        return False
    if rec.get("destination_lat") is None or rec.get("destination_lng") is None:
        return False
    if int(rec.get("server_reroute_count") or 0) >= SERVER_REROUTE_MAX_PER_JOURNEY:
        return False
    prev = rec.get("last_location") or {}
    if not (_good_fix(new_loc) and _good_fix(prev)):
        return False
    # Already at the destination: nothing to re-plan.
    near_m = max(80.0, float(rec.get("radius_meters") or 0))
    if _meters_to_route(new_loc["lat"], new_loc["lng"],
                        [[rec["destination_lat"], rec["destination_lng"]]]) <= near_m:
        return False
    for t in (route.get("computed_at"), rec.get("server_reroute_at")):
        if t:
            try:
                if (now - datetime.fromisoformat(t)).total_seconds() < SERVER_REROUTE_MIN_GAP_S:
                    return False
            except (TypeError, ValueError):
                pass
    try:
        return (_meters_to_route(new_loc["lat"], new_loc["lng"], pts) > SERVER_REROUTE_OFF_M
                and _meters_to_route(prev["lat"], prev["lng"], pts) > SERVER_REROUTE_OFF_M)
    except (KeyError, TypeError):
        return False


def _seconds_behind_plan(route: dict, dest_lat: float, dest_lng: float,
                        lat: float, lng: float, now: datetime) -> Optional[float]:
    """How much later than Google's last time she will arrive, if she keeps
    the share of distance she has covered since then (seconds; <0 = ahead)."""
    try:
        dur = float(route.get("duration_s") or 0)
        t0 = datetime.fromisoformat(route["computed_at"])
        f_lat, f_lng = float(route["from_lat"]), float(route["from_lng"])
    except (KeyError, TypeError, ValueError):
        return None
    if dur <= 0:
        return None
    start_m = _meters_to_route(f_lat, f_lng, [[dest_lat, dest_lng]])
    if start_m < 1:
        return None
    left_m = _meters_to_route(lat, lng, [[dest_lat, dest_lng]])
    shown_left = dur * min(2.0, left_m / start_m)          # what the app shows now
    planned_left = max(0.0, dur - (now - t0).total_seconds())
    return shown_left - planned_left


def _should_refresh_eta(rec: dict, new_loc: dict, now: datetime) -> bool:
    """On the line, not near the destination, and falling behind the plan
    (stopped or slow: traffic). See ETA_* above."""
    if ETA_REFRESH_S <= 0:
        return False
    route = rec.get("route") or {}
    pts = route.get("points") or []
    if len(pts) < 2 or rec.get("destination_lat") is None or rec.get("destination_lng") is None:
        return False
    if int(rec.get("server_reroute_count") or 0) >= SERVER_REROUTE_MAX_PER_JOURNEY:
        return False
    if not _good_fix(new_loc):
        return False
    near_m = max(300.0, float(rec.get("radius_meters") or 0))
    if _meters_to_route(new_loc["lat"], new_loc["lng"],
                        [[rec["destination_lat"], rec["destination_lng"]]]) <= near_m:
        return False
    gap = ETA_REFRESH_S
    try:
        if (route.get("source") == "eta"
                and _meters_to_route(new_loc["lat"], new_loc["lng"],
                                     [[float(route["from_lat"]), float(route["from_lng"])]]) <= ETA_STILL_M):
            gap = max(gap, ETA_STILL_GAP_S)     # still stuck where we last asked
    except (KeyError, TypeError, ValueError):
        pass
    since = route.get("computed_at") or rec.get("created_at")
    for t, g in ((since, gap), (rec.get("server_reroute_at"), SERVER_REROUTE_MIN_GAP_S)):
        if t:
            try:
                if (now - datetime.fromisoformat(t)).total_seconds() < g:
                    return False
            except (TypeError, ValueError):
                pass
    try:
        # Off the line is the re-plan's job (_should_server_reroute).
        if _meters_to_route(new_loc["lat"], new_loc["lng"], pts) > SERVER_REROUTE_OFF_M:
            return False
    except (KeyError, TypeError):
        return False
    behind = _seconds_behind_plan(route, rec["destination_lat"], rec["destination_lng"],
                                  new_loc["lat"], new_loc["lng"], now)
    return behind is not None and behind >= ETA_BEHIND_S


async def _server_reroute(token: str, lat: float, lng: float, dest_lat: float, dest_lng: float,
                          now: datetime, source: str = "server") -> bool:
    """Claim the slot atomically (one re-plan at a time), ask Google, save."""
    cutoff = (now - timedelta(seconds=SERVER_REROUTE_MIN_GAP_S)).isoformat()
    claim = await db.safety_journeys.update_one(
        {"token": token, "$or": [{"server_reroute_at": None},
                                 {"server_reroute_at": {"$exists": False}},
                                 {"server_reroute_at": {"$lt": cutoff}}]},
        {"$set": {"server_reroute_at": now.isoformat()}, "$inc": {"server_reroute_count": 1}},
    )
    if not getattr(claim, "modified_count", 0):
        return False
    from api import geo_router as geo
    if not geo.FEATURE_GOOGLE_DIRECTIONS_V1 or not geo.GOOGLE_DIRECTIONS_SERVER_KEY:
        return False
    try:
        r = await geo._google_route(lat, lng, dest_lat, dest_lng)
    except Exception as e:  # a straight "approximate" line would re-plan forever
        logger.warning("server reroute: google failed for journey (%s)", e)
        return False
    pts = r.polyline
    if len(pts) > ROUTE_MAX_POINTS:
        step = -(-len(pts) // ROUTE_MAX_POINTS)
        pts = pts[::step] + ([pts[-1]] if (len(pts) - 1) % step else [])
    route_doc = {
        "points":      [[round(p[0], 6), round(p[1], 6)] for p in pts],
        "distance_m":  r.distance_meters,
        "duration_s":  r.duration_seconds,
        "from_lat":    lat,
        "from_lng":    lng,
        "computed_at": datetime.now(timezone.utc).isoformat(),
        "source":      source,
    }
    res = await db.safety_journeys.update_one(
        {"token": token, "status": {"$ne": "safe"}, "sharing_revoked_at": None},
        {"$set": {"route": route_doc}},
    )
    return bool(getattr(res, "modified_count", 0))


def _location_back_done(t: asyncio.Task) -> None:
    _reroute_tasks.discard(t)
    if not t.cancelled() and t.exception():
        logger.warning("location_back alert failed: %s", t.exception())


@router.patch("/journey/status/{token}/location", status_code=200)
async def update_location(token: str, body: LocationIn, user: dict = Depends(current_user),
                          route_v: Optional[str] = None):
    """Receive a GPS update from the user's device during an active Head Out session.

    Only lat/lng/accuracy are stored server-side; the human-readable area name
    is reverse-geocoded on the device (privacy-friendly — no third-party geocoding API).
    Throttle: backend silently ignores updates received within
    LOCATION_MIN_INTERVAL_S (8 s) of the last one.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        return {"ok": True, "skipped": "journey already completed or sharing withdrawn"}

    # A07: only a real fix taken by the device may be stored. A made-up point
    # (the app's "demo" fallback) or one re-sent from the server's own copy
    # would put a false or stale place in front of the trusted circle.
    if body.source is not None and body.source != "gps":
        return {"ok": True, "skipped": "not_a_device_fix"}

    now = datetime.now(timezone.utc)
    # Server-side throttle — ignore if the last update ARRIVED less than
    # LOCATION_MIN_INTERVAL_S ago. (Measured on arrival time; records written
    # before A07 only have updated_at.) 8 s since live tracking (7 Dec 2026):
    # the phone sends every 10 s so the trusted person sees her move.
    last = rec.get("last_location")
    if last:
        try:
            last_ts = datetime.fromisoformat(last.get("received_at") or last["updated_at"])
            if (now - last_ts).total_seconds() < LOCATION_MIN_INTERVAL_S:
                return {"ok": True, "skipped": "throttled"}
        except Exception:
            pass

    # A07: store when the fix was really TAKEN, separately from when it arrived.
    # Before this, every upload was stamped with its arrival time, so a delayed
    # or retried fix looked brand new on the trusted person's screen.
    captured = now - timedelta(seconds=body.age_seconds) if body.age_seconds else now

    # A07: never let an older fix replace a newer one (a delayed upload
    # arriving after a fresher fix has already been stored).
    if last:
        try:
            last_captured = datetime.fromisoformat(last.get("captured_at") or last["updated_at"])
            if captured <= last_captured:
                return {"ok": True, "skipped": "older_than_current"}
        except Exception:
            pass

    location_doc = {
        "lat":         body.lat,
        "lng":         body.lng,
        "accuracy":    body.accuracy,
        "area":        body.area.strip() or "Unknown area",
        # updated_at is what every reader (guardian view, public page, alert
        # payloads, age_minutes) already uses as "when was she here". It now
        # carries the true capture time, so those readers show the real age
        # without each needing a change.
        "updated_at":  captured.isoformat(),
        "captured_at": captured.isoformat(),
        "received_at": now.isoformat(),
        "source":      body.source or "unknown",
    }
    # 21 Dec 2026: where she has been standing, and since when (not moving).
    extra: dict = {}
    anchor_pt = rec.get("still_anchor") or {}
    moved_away = (anchor_pt.get("lat") is None
                  or _meters_to_route(body.lat, body.lng, [[anchor_pt["lat"], anchor_pt["lng"]]]) > STOP_MOVE_M)
    if moved_away and (body.accuracy or 0) <= 60:
        extra["still_anchor"] = {"lat": body.lat, "lng": body.lng, "since": captured.isoformat()}
        if rec.get("stop_asked_at"):
            # Moving again is an answer: the question (and the banner) go.
            extra["stop_asked_at"] = None
            extra["stop_answered_at"] = now.isoformat()
    if not rec.get("first_location"):
        extra["first_location"] = {"lat": body.lat, "lng": body.lng}
    if body.heartbeat and not rec.get("heartbeat_capable"):
        extra["heartbeat_capable"] = True
    if rec.get("silent_alerted_for"):
        extra["silent_alerted_for"] = None      # points are back
    # PR-2A atomic closure guard: filter conditions mirror _sharing_closed() so
    # that if safe/revoke completes between the read-time check above and this
    # write, the update is a no-op and cannot restore location that was just
    # removed. The read-time check handles the common case; this guards the race.
    await db.safety_journeys.update_one(
        {
            "token":              token,
            "status":             {"$ne": "safe"},  # not already marked safe
            "sharing_revoked_at": None,             # sharing not revoked
        },
        {"$set":  {"last_location": location_doc, **extra},
         "$push": {"location_log": {"$each": [location_doc], "$slice": -20}}},
    )
    # 21 Dec 2026: re-plan on the server when she has left the line, without
    # holding up this upload (the phone may be in a pocket with the app shut).
    try:
        src = ("server" if _should_server_reroute(rec, location_doc, now)
               else "eta" if _should_refresh_eta(rec, location_doc, now) else None)
        if src:
            t = asyncio.create_task(_server_reroute(
                token, body.lat, body.lng, rec["destination_lat"], rec["destination_lng"], now, src))
            _reroute_tasks.add(t)
            t.add_done_callback(_reroute_tasks.discard)
    except Exception as e:
        logger.warning("server reroute check failed: %s", e)
    if extra.get("silent_alerted_for", "") is None and rec.get("auto_notify_on_no_response", True) \
            and not rec.get("help_alert_at"):
        # Her circle was told "no signal": tell them it is over, without
        # holding up this upload. Keyed on that silence, so it goes once.
        t = asyncio.create_task(_notify_linked_recipients(
            {"id": user["id"], "name": user.get("name") or "A DHARA user"},
            {**rec, "last_location": location_doc}, "location_back",
            idempotency_suffix=rec["silent_alerted_for"]))
        _reroute_tasks.add(t)
        t.add_done_callback(_location_back_done)
    out = {
        "ok": True,
        "updated_at":  location_doc["updated_at"],
        "captured_at": location_doc["captured_at"],
        "received_at": location_doc["received_at"],
    }
    check = None if "stop_asked_at" in extra else _stop_check_for(rec)
    if check:
        out["check"] = check
    # 21 Dec 2026: one route for everyone. A phone that says which route it
    # holds (route_v = its computed_at; "" = none) gets the saved one back
    # when it differs, so her screen and the "Are you okay?" check follow the
    # route the server re-planned. Phones that don't ask (older APKs) get
    # nothing extra.
    if route_v is not None:
        cur = rec.get("route") or {}
        if (cur.get("points") and cur.get("computed_at")
                and cur["computed_at"] != route_v[:64]):
            out["route"] = {k: cur.get(k) for k in
                            ("points", "distance_m", "duration_s", "from_lat", "from_lng",
                             "computed_at", "source")}
    return out


@router.patch("/journey/status/{token}/route", status_code=200)
async def save_route(token: str, body: RouteIn, user: dict = Depends(current_user)):
    """Save the route the traveller's phone fetched, so the trusted person's
    live map reuses it (no second paid route request per viewer).

    Owner only; ignored once the journey is closed. Replaces any earlier route.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        return {"ok": True, "skipped": "journey already completed or sharing withdrawn"}
    route_doc = {
        "points":      [[round(p[0], 6), round(p[1], 6)] for p in body.points],
        "distance_m":  body.distance_m,
        "duration_s":  body.duration_s,
        "from_lat":    body.from_lat,
        "from_lng":    body.from_lng,
        "computed_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.safety_journeys.update_one({"token": token}, {"$set": {"route": route_doc}})
    return {"ok": True}


@router.patch("/journey/status/{token}/extend", status_code=200)
async def extend_checkin(token: str, body: ExtendIn, user: dict = Depends(current_user)):
    """Owner pushes their own check-in deadline forward (Head Out's "Extend
    time" action, shown when the traveller is inside the arrival zone but not
    ready to confirm "I arrived" yet, or just wants more time generally).

    Resets missed_checkin_notified_at / reminder_sent_at so the NEW deadline
    gets its own fresh reminder + missed-checkin cycle from deadline_worker.py
    — without this, extending a journey that already passed its old deadline
    (and already got a missed-checkin alert sent) would leave those flags set,
    so the worker would silently never watch the new deadline at all.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        raise HTTPException(409, "Journey already completed or sharing withdrawn")
    try:
        current_deadline = datetime.fromisoformat(rec["expected_checkin_at"])
    except Exception:
        current_deadline = datetime.now(timezone.utc)
    now = datetime.now(timezone.utc)
    if body.from_now:
        current_deadline = now
    new_deadline = current_deadline + timedelta(minutes=body.additional_mins)
    # A12: the retention window runs from the journey's end, so a later
    # deadline moves the delete date with it. An incident keeps its longer
    # window.
    purge_at = _purge_moment(new_deadline, incident=bool(rec.get("incident")), now=now)
    await db.safety_journeys.update_one(
        {"token": token},
        {"$set": {
            "expected_checkin_at":        new_deadline.isoformat(),
            "missed_checkin_notified_at": None,
            "reminder_sent_at":           None,
            "purge_at":                   purge_at,
        }},
    )
    # A28: server_time rides along so the phone can re-measure how far its own
    # clock is from the server's and keep the countdown on the server's
    # deadline, not the phone's idea of the time.
    return {
        "ok": True,
        "expected_checkin_at": new_deadline.isoformat(),
        "server_time": now.isoformat(),
    }


@router.patch("/journey/status/{token}/destination", status_code=200)
async def change_destination(token: str, body: ChangeDestinationIn, user: dict = Depends(current_user)):
    """Owner changes where they're heading mid-journey (Head Out's "Change
    destination" action, offered when the app detects the traveller moving
    away from / off the route to their original destination).

    Deliberately does NOT fire a new alert type — recipients with
    temp_location already read `destination` live off this same record on
    every guardian/alert view (see get_guardian_view, _notify_linked_recipients),
    so the next time they check, they see the update. No separate
    "destination_changed" notification is sent; this keeps the alert-type
    surface from growing for a cosmetic mid-journey correction.
    """
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        raise HTTPException(409, "Journey already completed or sharing withdrawn")
    update: dict = {"destination": body.destination.strip()}
    if body.lat is not None and body.lng is not None:
        update["destination_lat"] = body.lat
        update["destination_lng"] = body.lng
    await db.safety_journeys.update_one({"token": token}, {"$set": update})
    return {"ok": True, "destination": update["destination"]}


class DeviationIn(BaseModel):
    """18 Dec 2026 (Callistus): the phone asked her "Are you okay? You seem
    to be going a different way" ('asked'), or she answered "I'm okay" ('fine')."""
    state: str = Field(..., pattern="^(asked|fine)$")


DEVIATION_ANSWER_WINDOW_S = 5 * 60


@router.post("/journey/status/{token}/deviation", status_code=200)
async def report_deviation(token: str, body: DeviationIn, user: dict = Depends(current_user)):
    """'asked' starts a 5-minute clock (kept if one is already running);
    deadline_worker tells her circle when it runs out unanswered. 'fine'
    stops it. "Need help" (/help) and closing the journey stop it too."""
    rec = await db.safety_journeys.find_one({"token": token})
    if not rec:
        raise HTTPException(404, "Journey not found")
    if rec["user_id"] != user["id"]:
        raise HTTPException(403, "Not your journey")
    if _sharing_closed(rec):
        return {"ok": True, "skipped": "journey already completed or sharing withdrawn"}
    now = datetime.now(timezone.utc).isoformat()
    if body.state == "asked":
        await db.safety_journeys.update_one(
            {"token": token, "deviation_asked_at": None},
            {"$set": {"deviation_asked_at": now}},
        )
        fresh = await db.safety_journeys.find_one({"token": token}, {"deviation_asked_at": 1})
        return {"ok": True, "asked_at": (fresh or {}).get("deviation_asked_at"),
                "circle_told_after_s": DEVIATION_ANSWER_WINDOW_S}
    await db.safety_journeys.update_one(
        {"token": token},
        {"$set": {"deviation_asked_at": None, "deviation_answered_at": now,
                  # 21 Dec 2026: "I'm okay" also answers "you haven't moved";
                  # the stop clock starts again from now.
                  "stop_asked_at": None, "stop_answered_at": now,
                  "still_anchor.since": now}},
    )
    return {"ok": True}


# Row 25 (removed 21 Nov 2026, owner decision): POST
# /journey/status/{token}/route-deviation and its RouteDeviationIn model were
# deleted. Route deviation no longer auto-notifies the trusted circle; it is
# an in-app prompt only (head-out/index.tsx). "route_deviation" stays in
# alerts_router's DISPLAY maps only, so alerts of that type already in the
# database keep rendering for recipients.


async def mark_journey_incident(token: str) -> None:
    """A12: her circle was alerted for this journey, so keep it longer.

    Called from both alert paths — the deadline worker and the app's own
    missed-check-in report. Idempotent: the second call finds `incident`
    already true and changes nothing. Never raises: an alert must go out
    even if this bookkeeping fails.
    """
    try:
        rec = await db.safety_journeys.find_one({"token": token})
        if not rec or rec.get("incident"):
            return
        try:
            journey_end = datetime.fromisoformat(rec["expected_checkin_at"])
        except Exception:
            journey_end = datetime.now(timezone.utc)
        await db.safety_journeys.update_one(
            {"token": token},
            {"$set": {
                "incident": True,
                "purge_at": _purge_moment(journey_end, incident=True),
            }},
        )
    except Exception as e:
        logger.warning("[journey] could not extend retention for %s: %s", token, e)


async def _record_journey_stat(rec: dict, outcome: str) -> None:
    """A12: one anonymous line for the product's own counting, written when a
    journey ends.

    It names nobody and locates nobody: no user id, no token, no coordinates,
    no destination, no recipient. Only how long the journey was planned for,
    how long it actually ran, and how it ended. That is what makes it safe to
    keep after the journey itself is deleted.

    Never raises: counting must not be able to break a journey ending.
    """
    try:
        now = datetime.now(timezone.utc)
        started = rec.get("started_at")
        planned = rec.get("expected_checkin_at")
        def _mins(a, b):
            try:
                return int((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() // 60)
            except Exception:
                return None
        await db.journey_stats.insert_one({
            "outcome":          outcome,            # safe | missed_checkin | sharing_withdrawn
            "planned_mins":     _mins(started, planned) if started and planned else None,
            "actual_mins":      _mins(started, now.isoformat()) if started else None,
            "had_alert":        bool(rec.get("incident")) or outcome == "missed_checkin",
            "recipient_count":  len(rec.get("recipient_link_ids") or []),
            "had_live_location": bool(rec.get("last_location")),
            "ended_at":         now,
        })
    except Exception as e:
        logger.warning("[journey] stat not recorded (%s): %s", outcome, e)


async def ensure_journey_ttl_index(database) -> None:
    """A12: let Mongo delete journey records once `purge_at` has passed.

    A journey holds her destination and her last known coordinates. Nothing
    deleted them: an expired journey was refused with 410 but stayed in the
    database for ever. With `expireAfterSeconds=0` Mongo removes each record
    at the moment stored in `purge_at` (a real BSON date — the TTL monitor
    ignores the ISO strings this module stores for its own use).

    Same shape as ensure_error_event_ttl_index in server.py: called once at
    startup, takes the database explicitly so a test can pass a fake, and
    never stops the app from booting.

    Records written before this change have no `purge_at`, so Mongo would
    keep them for ever. backfill_journey_purge_at below gives them one,
    without deleting anything that already exists for at least
    BACKFILL_MIN_DAYS.
    """
    try:
        await database.safety_journeys.create_index(
            "purge_at", expireAfterSeconds=0, name="safety_journeys_ttl",
        )
    except Exception as e:
        logger.warning(f"[startup] safety_journeys TTL index warning: {e}")


async def backfill_journey_purge_at(database) -> int:
    """A12: give older journey records a delete time, once.

    The window runs from each record's own `created_at` (an ISO string, so
    the date is built in the database itself), with a floor of
    BACKFILL_MIN_DAYS from now so nothing already stored disappears the
    moment this is switched on. A record already marked as an incident gets
    the longer window.
    """
    try:
        # The window runs from each record's own creation, plus a floor of
        # BACKFILL_MIN_DAYS from now: turning deletion on must never wipe
        # existing history the same minute, even for records already older
        # than the retention window.
        floor_ms = BACKFILL_MIN_DAYS * 24 * 3600 * 1000
        window_ms = JOURNEY_RETENTION_DAYS * 24 * 3600 * 1000
        incident_ms = INCIDENT_RETENTION_DAYS * 24 * 3600 * 1000
        res = await database.safety_journeys.update_many(
            {"purge_at": {"$exists": False}},
            [{"$set": {"purge_at": {"$max": [
                {"$add": ["$$NOW", floor_ms]},
                {"$add": [
                    {"$ifNull": [
                        {"$dateFromString": {"dateString": "$created_at", "onError": None, "onNull": None}},
                        "$$NOW",
                    ]},
                    {"$cond": [{"$eq": [{"$ifNull": ["$incident", False]}, True]}, incident_ms, window_ms]},
                ]},
            ]}}}],
        )
        if res.modified_count:
            logger.warning("[startup] A12: gave %d older journey record(s) a delete time.", res.modified_count)
        return res.modified_count
    except Exception as e:
        logger.warning(f"[startup] safety_journeys purge_at backfill warning: {e}")
        return 0


def _minutes_ago(iso: str | None) -> int | None:
    """None when unknown: an unreadable time must never stop an alert email."""
    age = _age_seconds(iso, datetime.now(timezone.utc))
    return None if age is None else age // 60


def _age_seconds(iso: str | None, now: datetime) -> int | None:
    """A28: seconds between a stored timestamp and the server's own clock.

    None when there is no timestamp or it cannot be read; never negative, so a
    reading stamped slightly in the future reads as "just now" rather than as
    a negative age.
    """
    if not iso:
        return None
    try:
        taken = datetime.fromisoformat(iso)
    except Exception:
        return None
    if taken.tzinfo is None:
        taken = taken.replace(tzinfo=timezone.utc)
    return max(0, int((now - taken).total_seconds()))


@router.get("/journey/{token}/live-link", status_code=200)
async def get_live_link(token: str, user: dict = Depends(current_user)):
    """19 Dec 2026 (Callistus): a trusted person who taps a DHARA notification
    sees the same live page as the WhatsApp / email "View live journey" link,
    inside the app. Same gates as the guardian view (accepted, listed on this
    journey, journey_status) plus temp_location. Returns this person's own live
    page token, or 404 when there is nothing to show (closed / no permission),
    so the app falls back to its own journey screen."""
    rec, _level, link = await _guardian_access_check(token, user)
    if _sharing_closed(rec):
        raise HTTPException(404, "Sharing has ended")
    live = await _live_view_token(link, rec)
    if not live:
        raise HTTPException(404, "No live view for this person")
    return {"live_token": live}


@router.get("/journey/{token}/guardian", status_code=200)
async def get_guardian_view(token: str, user: dict = Depends(current_user)):
    """Sign-in-gated Guardian endpoint (PR-1B full).

    Returns journey metadata to an authenticated, authorized recipient.

    Gate A: checks that the requesting user has an accepted trusted_circle_link
            whose id is listed in journey.recipient_link_ids.
            HTTP 403 if no match.

    Token hardening:
        HTTP 410 if the journey is past its expires_at (24-hour window).
        HTTP 403 if the user is not a recipient.

    Gate B (HISTORICAL_ONLY): returns traveller display name, destination,
        timestamps, status. No live location, area, or coordinates.

    Closed journeys (status=safe or sharing_revoked_at set) return a minimal
    response — just the closed state and when it closed — no full data dump.
    """
    rec, access_level, link = await _guardian_access_check(token, user)
    now = datetime.now(timezone.utc)

    # Destination is location data: disclose only when temp_location is True.
    # This is an application-level check on the link record returned by the DB.
    # Omit the key entirely when permission is absent — no placeholder value.
    show_destination: bool = bool(
        link.get("permissions", {}).get("temp_location", False)
    )

    # Closed journey: destination and all location data withheld unconditionally.
    # temp_location does NOT restore disclosure after safe or sharing-revoked.
    # identity, selection, journey_status and expiry are already enforced above.
    if _sharing_closed(rec):
        closed_at = rec.get("safe_at") or rec.get("sharing_revoked_at")
        return {
            "access_level":      access_level,
            "status":            rec.get("status"),
            "closed_at":         closed_at,
            # Only this means "arrived"; "safe" alone means she ended it.
            "arrived":           rec.get("closed_reason") == "arrived",
            "traveller_display": rec.get("user_display"),
            "server_time":       now.isoformat(),
        }

    # Active journey: gate level determined by temp_location permission.
    # Gate B upgrade: temp_location=True → HISTORICAL_WITH_APPROVED_CORRESPONDENCE.
    # Returns area name (no coordinates/accuracy/timestamp) alongside destination.
    if show_destination:
        access_level = GuardianAccessLevel.HISTORICAL_WITH_APPROVED_CORRESPONDENCE

    body = {
        "access_level":        access_level,
        "traveller_display":   rec.get("user_display"),
        "started_at":          rec.get("started_at"),
        "expected_checkin_at": rec.get("expected_checkin_at"),
        "status":              rec.get("status"),
        "safe_at":             rec.get("safe_at"),
        # A28: the recipient's own phone clock may be wrong too, so the server
        # states its own time. The age below is worked out here, from it.
        "server_time":         now.isoformat(),
    }
    if show_destination:
        body["destination"] = rec.get("destination")
        # Return location data (area name + coordinates) to authorised guardian.
        last_loc = rec.get("last_location")
        if last_loc:
            if last_loc.get("area"):
                body["area"] = last_loc["area"]
            # Include coordinates so the guardian can see a live map link.
            if last_loc.get("lat") is not None and last_loc.get("lng") is not None:
                body["last_location"] = {
                    "lat":        last_loc["lat"],
                    "lng":        last_loc["lng"],
                    "accuracy":   last_loc.get("accuracy"),
                    "area":       last_loc.get("area"),
                    "updated_at": last_loc.get("updated_at"),
                    # A28: how old this reading is, worked out by the server
                    # from the true capture time (A07). Never negative; absent
                    # when the stored time cannot be read.
                    "age_seconds": _age_seconds(last_loc.get("updated_at"), now),
                }
        # Live tracking (7 Dec 2026): the destination point, arrival area and
        # the traveller's saved route, so the trusted person's live map can
        # draw them. Same permission as the destination itself.
        if rec.get("destination_lat") is not None and rec.get("destination_lng") is not None:
            body["destination_point"] = {
                "lat": rec["destination_lat"],
                "lng": rec["destination_lng"],
                "radius_m": rec.get("radius_meters"),
            }
        route = rec.get("route")
        if route and route.get("points"):
            body["route"] = {
                "points":      route["points"],
                "distance_m":  route.get("distance_m"),
                "duration_s":  route.get("duration_s"),
                "from_lat":    route.get("from_lat"),
                "from_lng":    route.get("from_lng"),
                "age_seconds": _age_seconds(route.get("computed_at"), now),
            }
    return body


# ── A46 (option 2): what an email guardian can see ──────────────────────────
#
# Deliberately the least that is still useful: her name, that she is on a
# journey or has not checked in, the AREA she was last in, and how long ago.
# No coordinates, no map, no destination, no history, no account.
#
# The address is a capability — anyone holding the link can open it — so it
# is narrow by design: it shows nothing once the journey is over, nothing if
# she never allowed location, and nothing at all for an unknown token. The
# owner can end it by removing that person from her circle, and the whole
# estate can be ended by rotating GUARDIAN_LINK_SECRET.

def _guardian_email_page(title: str, body: str, refresh_seconds: int | None = None) -> HTMLResponse:
    # D-42: while a journey is live the page refreshes itself, so a trusted
    # person who leaves it open sees the area move without pressing anything.
    # Only the active-journey pages pass refresh_seconds; the "nothing to
    # show" page never refreshes (no amplification of dead-token polling).
    refresh = (
        f"<meta http-equiv=\"refresh\" content=\"{int(refresh_seconds)}\">"
        if refresh_seconds else ""
    )
    html = (
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<meta name=\"robots\" content=\"noindex,nofollow\">"
        f"{refresh}"
        f"<title>{html_escape(title)} · Dhara</title>"
        "<style>body{margin:0;background:#FDFBF7;font-family:system-ui,-apple-system,"
        "Segoe UI,Roboto,Arial,sans-serif;color:#12203A}main{max-width:520px;margin:0 auto;"
        "padding:28px 20px}.card{background:#fff;border-radius:14px;padding:24px;"
        "box-shadow:0 1px 3px rgba(0,0,0,.06)}h1{font-size:20px;margin:0 0 12px}"
        "p{font-size:16px;line-height:24px;margin:0 0 12px}.area{font-size:26px;"
        "font-weight:800;margin:10px 0 2px}.muted{color:#4A5568;font-size:14px;line-height:21px}"
        "</style></head><body><main><div class=\"card\">"
        f"<h1>{html_escape(title)}</h1>{body}</div>"
        "<p class=\"muted\" style=\"padding:16px 4px\">Dhara · Calviltech Digital Solutions. This page "
        "shows an area only, never an exact position, and only while the journey is open."
        "</p></main></body></html>"
    )
    return HTMLResponse(html, headers={"X-Robots-Tag": "noindex, nofollow",
                                       "Cache-Control": "no-store"})


@router.get("/guardian/email/{token}", response_class=HTMLResponse, include_in_schema=False)
async def guardian_email_view(token: str):
    """A46: her last known area, for a trusted person reading an email."""
    from services.guardian_email import hash_token

    nothing = _guardian_email_page(
        "Nothing to show",
        "<p>This link is not active. It may have been for a journey that has ended, or "
        "the person may have changed who they share with.</p>"
        "<p class=\"muted\">If you were expecting to see something, contact the person directly.</p>",
    )

    link = await db.trusted_circle_links.find_one({"view_token_hash": hash_token(token)})
    use_language(picked_language(link))
    if not link or link.get("status") != "accepted":
        return nothing
    if not (link.get("permissions") or {}).get("temp_location"):
        return nothing

    rec = await db.safety_journeys.find_one({
        "user_id":            link["owner_id"],
        "status":             "in_progress",
        "sharing_revoked_at": None,
        "recipient_link_ids": link["id"],
    })
    if not rec:
        return nothing

    owner = html_escape(rec.get("user_display") or link.get("owner_name") or "Your contact")
    now = datetime.now(timezone.utc)
    missed = bool(rec.get("missed_checkin_notified_at"))
    last = rec.get("last_location") or {}
    area = last.get("area")
    age_s = _age_seconds(last.get("updated_at"), now) if last.get("updated_at") else None

    if area:
        if age_s is None or age_s < 120:
            when = "just now"
        elif age_s < 3600:
            when = f"about {age_s // 60} minutes ago"
        else:
            when = f"about {age_s // 3600} hours ago"
        where = (f"<p>Last known area</p><p class=\"area\">{html_escape(area)}</p>"
                 f"<p class=\"muted\">Updated {html_escape(when)}. "
                 "An area, not an exact place.</p>")
    else:
        where = (f"<p>Dhara has no recent location for {owner}. The phone may be off, out of "
                 "signal, or the app may be closed.</p>")

    if missed:
        return _guardian_email_page(
            f"{owner} has not checked in",
            f"{where}<p>Please try to contact {owner}. If you cannot get through and you are "
            "worried, call the police on 112.</p>"
            f"<p class=\"muted\">Dhara cannot tell whether {owner} is safe, only that no "
            "check-in came.</p>",
            refresh_seconds=30,
        )
    return _guardian_email_page(
        f"{owner} is on a journey",
        f"{where}<p class=\"muted\">{owner} is expected to check in by "
        f"{html_escape(_local_clock(rec.get('expected_checkin_at')))}. If not, "
        "you will get an email.</p><p class=\"muted\">This page refreshes itself while "
        "the journey is open.</p>",
        refresh_seconds=30,
    )


# ── Dec 2026: "follow her journey live" page for a WhatsApp guardian ────────
#
# Callistus (12 Dec 2026): a trusted person who gets the journey-started
# WhatsApp should be able to follow the WHOLE journey live: the planned route,
# the destination and arrival area, the moving position, the ETA and whether
# she has checked in, asked for help or arrived. This is more than the
# area-only email page (A46) on purpose, and it is fenced in:
#   * only for a person she allowed to see her location (temp_location),
#     whose link is accepted and who she picked for THIS journey;
#   * the token is per person AND per journey (an old link never shows a new
#     journey) and only its hash is stored;
#   * the moment the journey ends (arrived, sharing stopped, expired) the page
#     shows that it ended and no location at all;
#   * an unknown token gets the same "nothing to show" answer as an ended one.

async def _live_journey_for(token: str) -> tuple[Optional[dict], Optional[dict]]:
    from services.guardian_email import hash_token
    if not token or len(token) > 100:
        return None, None
    rec = await db.safety_journeys.find_one({"live_view.h": hash_token(token)})
    if not rec:
        return None, None
    link_id = next((v.get("link_id") for v in rec.get("live_view") or []
                    if v.get("h") == hash_token(token)), None)
    if not link_id or link_id not in (rec.get("recipient_link_ids") or []):
        return None, None
    link = await db.trusted_circle_links.find_one({"id": link_id, "owner_id": rec.get("user_id")})
    if (not link or link.get("status") != "accepted"
            or not (link.get("permissions") or {}).get("temp_location")):
        return None, None
    return rec, link


def _live_phase(rec: dict, now: datetime) -> str:
    if rec.get("status") == "safe" or rec.get("safe_at"):
        return "arrived" if rec.get("closed_reason") == "arrived" else "ended"
    if rec.get("sharing_revoked_at") or rec.get("status") != "in_progress":
        return "ended"
    exp = rec.get("expires_at")
    try:
        if exp and now > datetime.fromisoformat(exp):
            return "ended"
    except Exception:
        pass
    if rec.get("help_alert_at"):
        return "help"
    if rec.get("missed_checkin_notified_at"):
        return "missed"
    # 18 Dec 2026: she went a different way and did not answer "Are you
    # okay?" for 5 minutes, so her circle was told (deadline_worker).
    if rec.get("deviation_asked_at") and rec.get("deviation_alerted_for") == rec.get("deviation_asked_at"):
        return "off_route"
    return "on_the_way"


_LIVE_HEADERS = {
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
}


# 20 Dec 2026 (Callistus, "very very precise"): the live page asks with the
# version it already has (?v=...&wait=1) and the server answers the moment
# something changes (a new point, help, arrival...), or after LIVE_WAIT_S with
# no change. So a new point reaches the page within about half a second
# instead of waiting for the next 4-second check. Plain HTTP: works through
# any proxy, no WebSocket needed.
LIVE_WAIT_S = 20
LIVE_WAIT_STEP_S = 0.25   # 21 Dec 2026: quicker (was 0.4)
_LIVE_SIG_FIELDS = {"_id": 0, "status": 1, "safe_at": 1, "sharing_revoked_at": 1,
                    "expected_checkin_at": 1, "expires_at": 1, "help_alert_at": 1,
                    "deviation_asked_at": 1, "deviation_answered_at": 1,
                    "missed_checkin_notified_at": 1, "last_location.updated_at": 1, "safe_said_at": 1,
                    # Everything _live_version reads must be here, or the wait
                    # ends at once and the page asks again and again.
                    "stop_asked_at": 1, "stop_alerted_for": 1, "silent_alerted_for": 1,
                    "route.computed_at": 1,
                    "recipient_link_ids": 1}


def _live_version(rec: dict) -> str:
    """Changes whenever anything the live page shows changes."""
    route = rec.get("route") or {}
    parts = [rec.get(k) for k in ("status", "safe_at", "sharing_revoked_at", "expected_checkin_at",
                                  "expires_at", "help_alert_at", "deviation_asked_at",
                                  "deviation_answered_at", "missed_checkin_notified_at",
                                  "stop_asked_at", "stop_alerted_for", "silent_alerted_for",
                                  "safe_said_at")]
    parts += [(rec.get("last_location") or {}).get("updated_at"),
              route.get("computed_at"),
              len(rec.get("recipient_link_ids") or [])]
    import hashlib  # noqa: PLC0415
    return hashlib.sha1("|".join("" if p is None else str(p) for p in parts).encode()).hexdigest()[:16]


@router.get("/guardian/live/{token}/data", include_in_schema=False)
async def guardian_live_data(token: str, v: Optional[str] = None, wait: int = 0):
    from fastapi.responses import JSONResponse
    rec, link = await _live_journey_for(token)
    if rec and wait and v and v == _live_version(rec):
        # Hold the answer until something changes (or LIVE_WAIT_S passes).
        jt = rec.get("token")
        loop = asyncio.get_running_loop()
        until = loop.time() + LIVE_WAIT_S
        while loop.time() < until:
            await asyncio.sleep(LIVE_WAIT_STEP_S)
            cur = await db.safety_journeys.find_one({"token": jt}, _LIVE_SIG_FIELDS)
            if not cur or _live_version(cur) != v:
                break
        rec, link = await _live_journey_for(token)
    now = datetime.now(timezone.utc)
    if not rec:
        return JSONResponse({"phase": "none", "server_time": now.isoformat()}, headers=_LIVE_HEADERS)
    phase = _live_phase(rec, now)
    body: dict = {
        "phase": phase,
        "name": rec.get("user_display") or link.get("owner_name") or "Your contact",
        "server_time": now.isoformat(),
        "v": _live_version(rec),
    }
    if phase in ("arrived", "ended"):
        # Over: say so, show nothing about where she is or was.
        body["closed_at"] = rec.get("safe_at") or rec.get("sharing_revoked_at") or rec.get("expires_at")
        return JSONResponse(body, headers=_LIVE_HEADERS)
    body.update({
        "destination": rec.get("destination"),
        "started_at": rec.get("started_at"),
        "expected_at": rec.get("expected_checkin_at"),
        "help_at": rec.get("help_alert_at"),
        # Newest "I'm safe"; shown only while nothing newer needs attention.
        "said_safe_at": rec.get("safe_said_at") if phase == "on_the_way" else None,
        "off_route_since": rec.get("deviation_asked_at") if phase == "off_route" else None,
    })
    # 21 Dec 2026: not moving / phone went silent (deadline_worker._run_stops).
    if phase not in ("arrived", "ended"):
        if rec.get("stop_asked_at"):
            body["stopped"] = {"since": (rec.get("still_anchor") or {}).get("since") or rec.get("stop_asked_at"),
                               "told": rec.get("stop_alerted_for") == rec.get("stop_asked_at")}
        seen = rec.get("last_location") or {}
        # Only while that last point is still the newest one we have. "since"
        # is when it was taken, the same time "Last seen" on the page counts from.
        if rec.get("silent_alerted_for") and rec["silent_alerted_for"] == (
                seen.get("received_at") or seen.get("updated_at")):
            quiet_s = _age_seconds(rec["silent_alerted_for"], now)
            body["silent"] = {"since": seen.get("updated_at") or rec["silent_alerted_for"],
                              "urgent": quiet_s is None or quiet_s >= SILENT_URGENT_MIN * 60}
    if rec.get("destination_lat") is not None and rec.get("destination_lng") is not None:
        body["destination_point"] = {"lat": rec["destination_lat"], "lng": rec["destination_lng"],
                                     "radius_m": rec.get("radius_meters")}
    route = rec.get("route") or {}
    if route.get("points"):
        body["route"] = {"points": route["points"], "distance_m": route.get("distance_m"),
                         "duration_s": route.get("duration_s"),
                         # 23 Dec 2026: lets the live page count Google's
                         # traffic time down from where it was planned.
                         "from_lat": route.get("from_lat"), "from_lng": route.get("from_lng")}
    last = rec.get("last_location") or {}
    if last.get("lat") is not None and last.get("lng") is not None:
        body["position"] = {
            "lat": last["lat"], "lng": last["lng"], "accuracy": last.get("accuracy"),
            "area": last.get("area"),
            "age_seconds": _age_seconds(last.get("updated_at"), now) if last.get("updated_at") else None,
        }
    return JSONResponse(body, headers=_LIVE_HEADERS)


@router.get("/guardian/live/{token}", response_class=HTMLResponse, include_in_schema=False)
async def guardian_live_page(token: str, request: Request = None):
    """The page is the same for every token but for its language: the one chosen
    for this person, else the browser's. It reads .../data."""
    try:
        _rec, link = await _live_journey_for(token)
    except Exception as e:   # the page must open even when the lookup fails
        logger.warning("[journey] live page language lookup failed: %s", type(e).__name__)
        link = None
    lang = picked_language(link) or browser_language(request and request.headers.get("accept-language"))
    key = (os.environ.get("GOOGLE_MAPS_WEB_API_KEY") or "").strip()
    words = json.dumps(live_page_words(lang), ensure_ascii=False)
    return HTMLResponse(_LIVE_PAGE.replace("__MAPS_KEY__", json.dumps(key)).replace("__WORDS__", words),
                        headers={**_LIVE_HEADERS, "X-Frame-Options": "DENY"})


_LIVE_PAGE = r"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0E1A33">
<title>Live journey · Dhara</title>
<style>
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,Segoe UI,Roboto,Arial,sans-serif;color:#0E1A33;
 background:radial-gradient(120% 80% at 10% 0%,#CFE3FF 0%,transparent 55%),radial-gradient(90% 70% at 100% 30%,#FFD9E4 0%,transparent 55%),radial-gradient(100% 80% at 30% 100%,#D6F5E8 0%,transparent 60%),#EEF2F8;overflow:hidden}
/* 17 Dec 2026: Google Maps sets position:relative on the map div itself,
   which made a fixed full-screen #map 0 px tall (blank page). The wrapper is
   the fixed layer; the map fills it. */
#mapwrap{position:fixed;inset:0;z-index:0}#map{width:100%;height:100%}
.glass{background:linear-gradient(135deg,rgba(255,255,255,.66),rgba(255,255,255,.42));-webkit-backdrop-filter:blur(20px) saturate(180%);backdrop-filter:blur(20px) saturate(180%);
 border:1px solid rgba(255,255,255,.75);box-shadow:0 8px 24px rgba(14,26,51,.16),inset 0 1px 0 rgba(255,255,255,.9)}
.top{position:fixed;z-index:2;left:10px;right:10px;top:calc(env(safe-area-inset-top) + 10px);display:flex;flex-direction:column;gap:6px;align-items:stretch}
.pill{display:flex;align-items:center;gap:10px;padding:9px 10px 9px 14px;border-radius:999px}
.who{flex:1;min-width:0}.who b{display:block;font-size:15px;line-height:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who span{display:block;font-size:12px;color:#3F4C63;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip{flex:none;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;padding:6px 10px;border-radius:999px;background:rgba(30,86,49,.12);color:#1E5631}
.chip i{width:7px;height:7px;border-radius:50%;background:currentColor;animation:pulse 1.8s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(30,86,49,.45)}70%{box-shadow:0 0 0 7px rgba(30,86,49,0)}100%{box-shadow:0 0 0 0 rgba(30,86,49,0)}}
.chip.warn{background:rgba(180,95,0,.15);color:#8A4B00}.chip.bad{background:rgba(198,40,40,.15);color:#B71C1C}
.banner{align-self:flex-start;max-width:100%;padding:7px 12px;border-radius:14px;font-weight:700;font-size:13px;line-height:17px}
/* 18 Dec 2026 (Callistus): danger must be impossible to miss. */
.banner.bad,.banner.warn:not(.quiet){align-self:stretch;font-size:16px;line-height:21px;padding:12px 14px;border-radius:16px}
.banner.bad{background:linear-gradient(180deg,#E53935,#B71C1C)!important;color:#fff!important;box-shadow:0 8px 22px rgba(198,40,40,.45);animation:throb 1.6s ease-in-out infinite}
@keyframes throb{0%,100%{transform:scale(1)}50%{transform:scale(1.015)}}
.toast{position:fixed;z-index:3;left:50%;top:calc(env(safe-area-inset-top) + 120px);transform:translateX(-50%);padding:8px 14px;border-radius:999px;background:rgba(14,26,51,.88);color:#fff;font-weight:700;font-size:13px;opacity:0;transition:opacity .3s ease;pointer-events:none}
.toast.on{opacity:1}
.snd{display:block;margin:8px auto 0;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);color:#fff;border-radius:999px;padding:7px 14px;font-size:12px;font-weight:700;cursor:pointer}
.banner.ok:empty{display:none}.banner.ok{background:rgba(214,240,222,.92);color:#14532D}.warn.banner{background:rgba(255,236,200,.86);color:#7A4200}.bad.banner{background:rgba(255,226,226,.9);color:#9B1C1C}
.bar{position:fixed;z-index:2;left:10px;right:10px;bottom:calc(env(safe-area-inset-bottom) + 10px);border-radius:22px;padding:10px}
.stats{display:flex;gap:6px}
.st{flex:1;min-width:0;background:rgba(255,255,255,.55);border:1px solid rgba(255,255,255,.75);border-radius:14px;padding:6px 8px;text-align:center}
.v,.k{transition:opacity .16s ease}.banner{transition:background-color .3s ease,color .3s ease}.chip{transition:background-color .3s ease,color .3s ease}
.k{font-size:10px;color:#56627A;text-transform:uppercase;letter-spacing:.05em;font-weight:700}.v{font-size:14px;font-weight:800;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.btns{display:flex;gap:6px;margin-top:8px}.btns:empty{display:none}
a.btn{flex:1;text-align:center;padding:11px 8px;border-radius:14px;text-decoration:none;font-weight:800;font-size:14px}
.call{background:linear-gradient(180deg,#E53935,#C62828);color:#fff;box-shadow:0 6px 16px rgba(198,40,40,.32)}
.gm{background:linear-gradient(180deg,#1F3260,#0E1A33);color:#fff;box-shadow:0 6px 16px rgba(14,26,51,.28)}
.info{display:block;margin:8px auto 0;background:none;border:0;color:#3F4C63;font-size:12px;font-weight:600;text-decoration:underline;cursor:pointer}
.more{font-size:12px;line-height:17px;color:#3F4C63;margin:6px 4px 2px}
.center{position:fixed;z-index:2;left:10px;right:10px;top:50%;transform:translateY(-50%);border-radius:24px;padding:22px;text-align:center}
.center h1{font-size:20px;margin:0 0 6px}.center p{margin:0;color:#3F4C63;font-size:14px;line-height:20px}
.hide{display:none!important}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.glass{background:rgba(255,255,255,.93)}}
/* 18 Dec 2026 (Callistus): the top and bottom bars must stand out on any
   map. Deep navy tinted glass with white text; status colours stay readable. */
.pill.glass,.bar.glass{background:linear-gradient(135deg,rgba(14,26,51,.82),rgba(31,50,96,.66));border:1px solid rgba(255,255,255,.22);box-shadow:0 10px 28px rgba(14,26,51,.38),inset 0 1px 0 rgba(255,255,255,.18);color:#fff}
.pill .who span{color:rgba(255,255,255,.78)}
.pill .chip{background:rgba(124,240,176,.16);color:#8EF3BE}.pill .chip.warn{background:rgba(255,196,110,.2);color:#FFD28F}.pill .chip.bad{background:rgba(255,130,130,.24);color:#FFC0C0}
.bar .st{background:rgba(255,255,255,.10);border-color:rgba(255,255,255,.16)}.bar .k{color:rgba(255,255,255,.72)}.bar .v{color:#fff}
.bar .info,.bar .more{color:rgba(255,255,255,.82)}.bar .more b{color:#fff}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.pill.glass,.bar.glass{background:rgba(14,26,51,.94)}}
</style></head><body>
<div id="mapwrap"><div id="map"></div></div>
<div class="top" id="top">
 <div class="glass pill"><div class="who"><b id="title">Loading…</b><span id="sub"></span></div><span class="chip" id="chip"><i></i><span id="chiptxt">Live</span></span></div>
 <div id="banner" class="glass banner ok"></div>
</div>
<div class="glass bar" id="sheet">
 <div class="stats">
  <div class="st"><div class="k" id="etak">Arriving in</div><div class="v" id="eta">–</div></div>
  <div class="st"><div class="k">Expected by</div><div class="v" id="exp">–</div></div>
  <div class="st"><div class="k" id="agek">Updated</div><div class="v" id="age">–</div></div>
 </div>
 <div class="btns" id="btns"><a class="btn gm hide" id="gmaps" target="_blank" rel="noopener">Directions</a><a class="btn call hide" id="call" href="tel:112">Call 112</a></div>
 <button class="snd" id="sndbtn" type="button">🔔 Turn on sound alerts</button>
 <button class="info" id="infobtn" type="button">About this page</button>
 <div class="more hide" id="more"><p class="hide" id="gmnote" style="margin:0 0 6px"><b>Directions</b> appears only when it may be needed (Help pressed, check-in missed, off the planned route, not moving, or no signal). It opens Google Maps to the place shown on this page. Google Maps will not follow it: keep this page open for the live position.</p>
 <p style="margin:0">Going to <b id="dest">–</b>. Shared with you as a trusted contact, only while the journey is open. Please do not forward this link. Dhara · Calviltech Digital Solutions</p></div>
</div>
<div class="toast" id="toast">Route updated</div>
<div class="glass center hide" id="closed"><h1 id="ctitle"></h1><p id="csub"></p></div>
<script>
var KEY=__MAPS_KEY__;var TOKEN=location.pathname.split('/').filter(Boolean).pop();
var map,me,acc,dest,ring,line,done,fitted=false,mapsReady=false,last=null,path=null,routeSig=null,lastTrim=0,danger0=false,audio=null;
function $(i){return document.getElementById(i)}
// The reader's language (backend/lang/pages). All text is written in English
// below and turned here just before it is shown; no match = English stays.
// T: the whole line, else its sentences one by one. The name is set aside
// first, so a name with a full stop cannot break a sentence.
var WORDS=__WORDS__,WP=null;
function T(s){if(!WORDS||!s)return s;var n=last&&last.name,M='\u0001';if(WORDS[s])return WORDS[s];if(n)s=s.split(n).join(M);
 if(!WP){WP=Object.keys(WORDS).filter(function(k){return/\{\d\}/.test(k)}).sort(function(a,b){return b.length-a.length}).map(function(k){
   var src=k.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),slot=/\{\d\}/g;
   return{k:k,all:new RegExp('^'+src.replace(slot,'((?:(?!\\. ).)+?)')+'$'),part:new RegExp(src.replace(slot,'(.+?)'))}})}
 function fill(k,a){return WORDS[k].replace(/\{(\d)\}/g,function(_,i){return WORDS[a[+i+1]]||a[+i+1]})}
 var out=null;for(var i=0;i<WP.length&&out===null;i++){var m=WP[i].all.exec(s);if(m)out=fill(WP[i].k,m)}
 if(out===null){out=s;WP.forEach(function(w){if(w.k.length>=18)out=out.replace(w.part,function(){return fill(w.k,arguments)})})}
 return n?out.split(M).join(n):out}
function clock(iso){if(!iso)return'–';try{return new Date(iso).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'})}catch(e){return'–'}}
function ago(s){if(s==null)return'–';if(s<60)return'just now';if(s<3600)return Math.floor(s/60)+' min ago';return Math.floor(s/3600)+' hr ago'}
function dist(a,b){var R=6371000,r=Math.PI/180,dl=(b.lat-a.lat)*r,dn=(b.lng-a.lng)*r;var x=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dn/2)*Math.sin(dn/2);return 2*R*Math.asin(Math.sqrt(x))}
function segDist(p,a,b){var r=Math.PI/180,k=Math.cos(p.lat*r)*111320,m=110540;var ax=(a.lng-p.lng)*k,ay=(a.lat-p.lat)*m,bx=(b.lng-p.lng)*k,by=(b.lat-p.lat)*m,dx=bx-ax,dy=by-ay,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/L)):0;var x=ax+t*dx,y=ay+t*dy;return Math.sqrt(x*x+y*y)}
function offRoute(d){if(!d.position||!d.route||!d.route.points||d.route.points.length<2)return false;var p=d.position,best=1e12,pts=d.route.points;for(var i=1;i<pts.length;i++){best=Math.min(best,segDist(p,{lat:pts[i-1][0],lng:pts[i-1][1]},{lat:pts[i][0],lng:pts[i][1]}))}
 if(d.destination_point&&dist(p,d.destination_point)<=Math.max(300,d.destination_point.radius_m||0))return false;return best>Math.max(500,2*(p.accuracy||0))}
function dur(sec){var m=Math.max(1,Math.round(sec/60));if(m<60)return m+' min';return Math.floor(m/60)+' hr '+(m%60)+' min'}
function banner(cls,txt,chip){var b=$('banner');b.className='glass banner '+cls;b.textContent=T(txt);var c=$('chip');c.className='chip'+(cls==='ok'?'':' '+cls);$('chiptxt').textContent=T(chip||'Live')}
function loadMaps(){if(!KEY){return}
 window.__dharaMap=function(){mapsReady=true;map=new google.maps.Map($('map'),{zoom:13,center:{lat:20.59,lng:78.96},disableDefaultUI:true,zoomControl:true,gestureHandling:'greedy'});if(last)draw(last)};
 var s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(KEY)+'&callback=__dharaMap';s.async=true;s.onerror=function(){};document.head.appendChild(s)}
// 17 Dec 2026 (Callistus: "buttery smooth"): the dot glides to each new
// position along a short eased path instead of jumping every 10 s.
var shown=null,anim=null;
// 18 Dec 2026 (Callistus: "real time ... like Uber"): updates every 4 s and
// the dot glides at an even speed across the whole gap, so it never stops.
// The road behind the dot is greyed out and only the road ahead is blue.
function place(p){me.setPosition(p);if(hd)hd.setPosition(p);if(acc)acc.setCenter(p);var t=performance.now();if(t-lastTrim>200){lastTrim=t;trim(p)}}
function nearest(p){var best=1e12,bi=0,bt=0,r=Math.PI/180,k=Math.cos(p.lat*r)*111320,m=110540;
 for(var i=1;i<path.length;i++){var a=path[i-1],b=path[i],ax=(a.lng-p.lng)*k,ay=(a.lat-p.lat)*m,bx=(b.lng-p.lng)*k,by=(b.lat-p.lat)*m,dx=bx-ax,dy=by-ay,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/L)):0,x=ax+t*dx,y=ay+t*dy,d=x*x+y*y;if(d<best){best=d;bi=i;bt=t}}
 var a=path[bi-1],b=path[bi];return{i:bi,pt:{lat:a.lat+(b.lat-a.lat)*bt,lng:a.lng+(b.lng-a.lng)*bt},m:Math.sqrt(best)}}
function trim(p){if(!line||!path||path.length<2)return;var n=nearest(p);
 if(n.m>300){line.setPath(path);if(done)done.setPath([]);return}
 line.setPath([n.pt].concat(path.slice(n.i)));if(done)done.setPath(path.slice(0,n.i).concat([n.pt]))}
// 20 Dec 2026 (Callistus, "very very precise"): points every ~2 s; blurry
// or impossible points are skipped; the dot sits on the road line and slides
// ALONG the road (not across corners) over the real gap between points, with
// a white arrow showing which way they are heading.
var good=null,goodAt=0,gap=2000,shownIdx=null,hd=null,heading=null;
function accept(p){var now=Date.now();if(!good)return true;var fresh=now-goodAt<60000;
 if(fresh&&(p.accuracy||0)>30&&(p.accuracy||0)>(good.accuracy||0)*1.5)return false;
 var secs=Math.max(1,(now-goodAt)/1000);if(fresh&&dist(good,p)/secs>70)return false;return true}
function snap(q,a){if(path&&path.length>1){var n=nearest(q);if(n.m<=Math.max(25,Math.min(a||0,40)))return{pt:n.pt,i:n.i}}return{pt:q,i:null}}
function bear(a,b){var r=Math.PI/180,y=Math.sin((b.lng-a.lng)*r)*Math.cos(b.lat*r),x=Math.cos(a.lat*r)*Math.sin(b.lat*r)-Math.sin(a.lat*r)*Math.cos(b.lat*r)*Math.cos((b.lng-a.lng)*r);return(Math.atan2(y,x)/r+360)%360}
function arrow(deg){if(deg==null||!me)return;heading=deg;var ic={path:google.maps.SymbolPath.FORWARD_CLOSED_ARROW,scale:3.4,rotation:deg,fillColor:'#fff',fillOpacity:1,strokeColor:'#fff',strokeWeight:1,anchor:new google.maps.Point(0,2.4)};
 if(!hd)hd=new google.maps.Marker({map:map,zIndex:10,clickable:false,icon:ic,position:me.getPosition()});else hd.setIcon(ic)}
function glideTo(s2){var q=s2.pt;if(!shown||dist(shown,q)>2000||document.hidden){shown=q;shownIdx=s2.i;place(q);return}
 if(anim)cancelAnimationFrame(anim);
 var pts=[shown];if(shownIdx!=null&&s2.i!=null&&s2.i>=shownIdx&&path){pts=pts.concat(path.slice(shownIdx,s2.i))}pts.push(q);
 var segs=[],tot=0;for(var i=1;i<pts.length;i++){var m=dist(pts[i-1],pts[i]);segs.push(m);tot+=m}
 if(shownIdx!=null&&s2.i!=null&&tot>3*dist(shown,q)+60){pts=[shown,q];segs=[dist(shown,q)];tot=segs[0]}
 shownIdx=s2.i;if(tot<0.5){return}
 var t0=performance.now(),D=Math.max(800,Math.min(4000,gap));
 function step(now){var f=Math.min(1,(now-t0)/D),want=f*tot,k=0;while(k<segs.length-1&&want>segs[k]){want-=segs[k];k++}
  var a=pts[k],b=pts[k+1],u=segs[k]?Math.min(1,want/segs[k]):1;shown={lat:a.lat+(b.lat-a.lat)*u,lng:a.lng+(b.lng-a.lng)*u};
  if(segs[k]>2)arrow(bear(a,b));place(shown);if(f<1)anim=requestAnimationFrame(step);else anim=null}
 anim=requestAnimationFrame(step)}
var toastT=null;function untoast(){clearTimeout(toastT);$('toast').classList.remove('on')}
function toast(txt){var t=$('toast');clearTimeout(toastT);t.textContent=T(txt);t.classList.add('on');toastT=setTimeout(untoast,4000)}
function beep(){try{if(navigator.vibrate)navigator.vibrate([400,150,400,150,700])}catch(e){}
 try{audio=audio||new(window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume();var t=audio.currentTime;
  [0,0.35,0.7].forEach(function(o){var g=audio.createGain(),v=audio.createOscillator();v.type='square';v.frequency.value=880;g.gain.setValueAtTime(0.0001,t+o);g.gain.exponentialRampToValueAtTime(0.25,t+o+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t+o+0.25);v.connect(g);g.connect(audio.destination);v.start(t+o);v.stop(t+o+0.27)})}catch(e){}}
function g0(old){$('gmaps').textContent=T(old?'Go to last place':'Directions')}
function setTxt(id,txt){var el=$(id);txt=T(txt);if(el.textContent===txt)return;el.style.opacity=0;setTimeout(function(){el.textContent=txt;el.style.opacity=1},160)}
function draw(d){if(!mapsReady)return;var b=new google.maps.LatLngBounds(),any=false;
 if(d.route&&d.route.points){var sig=d.route.points.length+':'+d.route.points[0]+':'+d.route.points[d.route.points.length-1];
  if(sig!==routeSig){if(routeSig)toast('↪︎ Route updated · they took another way');routeSig=sig;shownIdx=null;path=d.route.points.map(function(p){return{lat:p[0],lng:p[1]}});
   if(!done)done=new google.maps.Polyline({map:map,strokeColor:'#8A94A6',strokeOpacity:.45,strokeWeight:5});
   if(!line)line=new google.maps.Polyline({map:map,strokeColor:'#3A6FD8',strokeOpacity:.9,strokeWeight:6,zIndex:2});line.setPath(path);done.setPath([]);if(shown)trim(shown)}
  path.forEach(function(p){b.extend(p)});any=true}
 if(d.destination_point){var p={lat:d.destination_point.lat,lng:d.destination_point.lng};if(!dest)dest=new google.maps.Marker({map:map,title:T('Destination')});dest.setPosition(p);
  if(d.destination_point.radius_m){if(!ring)ring=new google.maps.Circle({map:map,strokeColor:'#1E5631',strokeOpacity:.6,strokeWeight:1,fillColor:'#1E5631',fillOpacity:.08});ring.setCenter(p);ring.setRadius(d.destination_point.radius_m)}b.extend(p);any=true}
 if(d.position){var q={lat:d.position.lat,lng:d.position.lng};if(!me)me=new google.maps.Marker({map:map,zIndex:9,icon:{path:google.maps.SymbolPath.CIRCLE,scale:9,fillColor:'#C62828',fillOpacity:1,strokeColor:'#fff',strokeWeight:3}});
  if(d.position.accuracy){if(!acc)acc=new google.maps.Circle({map:map,strokeOpacity:0,fillColor:'#C62828',fillOpacity:.12});acc.setRadius(Math.min(d.position.accuracy,2000))}
  if(accept(d.position)){var now=Date.now();if(!good||good.lat!==q.lat||good.lng!==q.lng){if(good)gap=gap*0.6+Math.min(6000,now-goodAt)*0.4;good={lat:q.lat,lng:q.lng,accuracy:d.position.accuracy};goodAt=now;glideTo(snap(q,d.position.accuracy))}}
  b.extend(q);any=true;
  if(fitted){var bd=map.getBounds();if(bd&&!bd.contains(q))map.panTo(q)}}
 if(any&&!fitted){map.fitBounds(b,{top:130,bottom:190,left:30,right:30});fitted=true}}
function closed(t,sub){['map','top','sheet'].forEach(function(i){$(i).classList.add('hide')});$('ctitle').textContent=T(t);$('csub').textContent=T(sub);$('closed').classList.remove('hide');return false}
function render(d){var was=last;last=d;var name=d.name||T('Your contact');var off=offRoute(d);
 if(d.phase==='none')return closed('Nothing to show','This link is not active. The journey may have ended, or the person may have changed who they share with.');
 if(d.phase==='arrived')return closed(name+' has arrived safely',(d.closed_at?'At '+clock(d.closed_at)+'. ':'')+'Live location is no longer shared.');
 if(d.phase==='ended')return closed(name+'’s journey has ended',(d.closed_at?'At '+clock(d.closed_at)+'. ':'')+'DHARA has not confirmed that they reached the destination. Live location is no longer shared.');
 $('title').textContent=d.destination?name+' → '+d.destination:T(name+' is on a journey');
 // One status for the whole page: "stale" = the place shown is old. Then
 // nothing on the page may read as live (time left, "just now", "Back online").
 var age=d.position?d.position.age_seconds:null,stale=!!(d.silent||(age!=null&&age>=120));
 var nosig=d.silent?' No signal from their phone since '+clock(d.silent.since)+'.':'';
 $('sub').textContent=T('Started '+clock(d.started_at)+(!d.position?' · waiting for location':stale?' · waiting for an update':' · updates by itself'));
 $('dest').textContent=d.destination||T('the destination');setTxt('exp',clock(d.expected_at));
 // 23 Dec 2026: a short silence is nearly always weak signal, so it is said
 // calmly and clears by itself. It turns red only when it lasts.
 var gone=!!(d.silent&&d.silent.urgent),told=!!(gone||(d.stopped&&d.stopped.told));
 var danger=(d.phase==='help'||d.phase==='missed'||d.phase==='off_route'||off||!!d.silent||told||!!d.stopped);
 var loud=(d.phase==='help'||d.phase==='missed'||d.phase==='off_route'||told);if(loud&&!danger0)beep();danger0=loud;
 if(stale||loud)untoast();else if(was&&was.silent&&d.position)toast('📶 Back online · live again');
 if(d.phase==='help')banner('bad','🆘 Asked for help at '+clock(d.help_at)+'.'+nosig+' Call '+name+' now; if no answer, call 112.','Needs help');
 else if(gone)banner('bad','📍 No location from '+name+' since '+clock(d.silent.since)+'. Their phone may be off, out of battery or without signal. This is the last place we know. Call '+name+' now; if no answer, call 112.','No signal');
 else if(d.stopped&&d.stopped.told)banner('bad','⏸ '+name+' has not moved since '+clock(d.stopped.since)+' and has not answered.'+nosig+' Call '+name+' now; if no answer, call 112.','Not moving');
 else if(d.phase==='off_route')banner('bad','↪️ '+name+' may be off route and has not answered since '+clock(d.off_route_since)+'.'+nosig+' Call '+name+' now; if no answer, call 112.','Off route');
 else if(d.phase==='missed')banner('warn','Not checked in by '+clock(d.expected_at)+'. Try to reach '+name+'.'+nosig,'Not checked in');
 else if(d.silent)banner('warn','📶 No signal from '+name+'’s phone since '+clock(d.silent.since)+'. It may be a weak-signal area. This is the last place we know.','No signal');
 else if(d.stopped&&!stale)banner('warn','⏸ Not moving since '+clock(d.stopped.since)+'. '+name+' has been asked if they are okay.','Not moving');
 else if(off&&!stale)banner('warn','↪️ Off the planned route. Maybe a detour; you may want to call '+name+'.','Off route');
 else if(!d.position)banner('warn quiet','Waiting for the first location from '+name+'’s phone.','Waiting');
 else if(stale)banner('warn quiet','No new location for '+Math.floor(age/60)+' min. This is the last place we know.','No new update');
 else if(d.said_safe_at&&Date.parse(d.server_time)-Date.parse(d.said_safe_at)<9e5)banner('ok','✅ '+name+' tapped "I\'m safe" at '+clock(d.said_safe_at)+'. Their journey is still on.');
 else banner('ok','');
 $('call').classList.toggle('hide',!loud);
 if(d.position){setTxt('agek',stale?'Last seen':'Updated');setTxt('age',ago(age));g0(stale);var g=$('gmaps');g.href='https://www.google.com/maps/dir/?api=1&destination='+d.position.lat+','+d.position.lng;
  if(d.destination_point){var m=dist(d.position,d.destination_point);var sp=(d.route&&d.route.distance_m&&d.route.duration_s)?d.route.distance_m/d.route.duration_s:8;
   var r0=d.route&&d.route.duration_s&&d.route.from_lat!=null?dist({lat:d.route.from_lat,lng:d.route.from_lng},d.destination_point):0;
   var near=(d.destination_point.radius_m&&m<=d.destination_point.radius_m),far=m>=1000?(m/1000).toFixed(1)+' km':Math.round(m)+' m';
   if(stale){setTxt('etak','At last place');setTxt('eta',near?'Near the end':far+' left')}else{setTxt('eta',near?'Nearly there':dur(r0>1?d.route.duration_s*Math.min(2,m/r0):m*1.3/sp));setTxt('etak',near?'Arriving':'In · '+far+' left')}}}
 else{$('etak').textContent=T('Arriving in');$('agek').textContent=T('Updated');$('age').textContent=T('Waiting');$('eta').textContent=d.route&&d.route.duration_s?'~'+T(dur(d.route.duration_s)):'–'}
 $('gmaps').classList.toggle('hide',!(danger&&d.position));$('gmnote').classList.toggle('hide',!danger);
 draw(d);return true}
$('sndbtn').onclick=function(){beep();this.textContent=T('🔔 Sound alerts on');this.disabled=true};
$('infobtn').onclick=function(){var m=$('more');m.classList.toggle('hide');this.textContent=T(m.classList.contains('hide')?'About this page':'Hide')};
// 20 Dec 2026: ask with the version we have; the server answers the moment
// a new point (or anything else) arrives, so there is no 4-second wait.
var V=null;
function tick(){fetch('/api/guardian/live/'+encodeURIComponent(TOKEN)+'/data'+(V?'?wait=1&v='+encodeURIComponent(V):''),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){V=d.v||null;fails=0;if(render(d))setTimeout(tick,V?150:3000)}).catch(function(){V=null;fails++;if(fails>1&&last)lost();setTimeout(tick,4000)})}
// The VIEWER's own connection is down: say so, never "Live". An alert that is
// already showing stays.
var fails=0;function lost(){untoast();$('sub').textContent=T('This page is offline · reconnecting');setTxt('age','Reconnecting…');setTxt('etak','Arriving in');setTxt('eta','–');
 if(!danger0)banner('warn quiet','Your own internet connection seems to be down. This is the last we received.','Reconnecting')}
// The words already on the page.
if(WORDS){var walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),nd;while((nd=walk.nextNode())){if(nd.parentNode.tagName==='SCRIPT')continue;var w0=nd.nodeValue.replace(/\s+/g,' ').trim();if(WORDS[w0])nd.nodeValue=' '+WORDS[w0]+(/ $/.test(nd.nodeValue)?' ':'')}}
loadMaps();tick();
</script></body></html>"""
