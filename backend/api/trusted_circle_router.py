"""Trusted Circle — recipient linking & invitations (Part B/P3).

This is a NEW, additive layer. It does NOT touch or replace the existing
local-device Trusted Circle contact list (src/women/api.ts getCircle/
saveCircle, AsyncStorage-only) — kept as the phone's own mirror of the
circle. This router only governs the optional, explicit
in-app linking of a contact who is ALSO a registered DHARA account, so
they can receive authorized Safety Alerts in their own app.

Uses its own invitation id + accept/decline flow, separate from the
journey tokens in journey_router.py.

Collection: trusted_circle_links
  id, owner_id, owner_name, contact_name, contact_phone,
  invitee_user_id (resolved by phone match, may be None if not yet a user),
  permissions: {journey_status, expected_arrival, missed_checkin, temp_location, emergency_requests} (all bool),
  status: pending | accepted | declined | revoked | left
  muted: bool
  created_at, responded_at

B-CONSENT-GUARD (v2.2.1) — TRANSACTIONAL PATH / PURPOSES.UPDATES EXEMPTION
-----------------------------------------------------------------------------
Push notifications sent from this router (invitation, acceptance, decline) are
transactional safety messages the user expects as a direct result of their own
action.  They are NOT proactive marketing or legal-awareness messages.

DO NOT add an is_awareness_updates_consented() check here.  Any future
proactive awareness SMS path (legal tips, bulletins) MUST call
outbound_guard.is_awareness_updates_consented(user) before dispatching.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Form
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from html import escape

from dependencies import db, current_user, logger
from services import guardian_email as ge
from services.lang_text import (
    ReaderLanguageRoute, for_link, language_field, language_links, picked_language, push_for_link, read_in,
    use_language,
)
from services.whatsapp import to_e164

INVITE_TOKEN_DAYS = 30   # links in email inboxes expire after this many days

try:
    from push import send_push
except Exception:   # pragma: no cover — push relay optional in some envs
    async def send_push(*a, **kw):  # type: ignore
        return None

router = APIRouter(route_class=ReaderLanguageRoute)


class PermissionsIn(BaseModel):
    journey_status: bool = True
    expected_arrival: bool = True
    missed_checkin: bool = True
    temp_location: bool = False
    emergency_requests: bool = True


class InviteIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    phone: str = Field(..., min_length=6, max_length=20)
    # Email is now MANDATORY — it is both the channel for reaching someone who
    # doesn't have DHARA and the fallback lookup key when they later register.
    # Validate format; guardian_email.normalise_email() does the same check.
    email: str = Field(..., max_length=254)
    permissions: PermissionsIn = PermissionsIn()
    relationship: Optional[str] = Field(default=None, max_length=30)
    # 16 Dec 2026: "family" = added from Family Journey. Same link, family
    # wording everywhere (WhatsApp, email, push) and a one-tap OK page.
    kind: Optional[str] = Field(default=None, pattern=r"^family$")
    # 24 Dec 2026 (Callistus): the language DHARA writes to this person in.
    # Once they have an account, its own language is used instead.
    language: Optional[str] = Field(default=None, pattern=r"^(en|hi|te|ta|kn|ml|mr|bn|gu|pa|or|as|ne|ur|sd|mai|kok|sa|doi|ks|brx|mni|sat)$")


class RespondIn(BaseModel):
    action: str   # "accept" | "decline"


class MuteIn(BaseModel):
    muted: bool


class LanguageIn(BaseModel):
    # None: back to the language the person chose in DHARA.
    language: Optional[str] = Field(..., pattern=r"^(en|hi|te|ta|kn|ml|mr|bn|gu|pa|or|as|ne|ur|sd|mai|kok|sa|doi|ks|brx|mni|sat)$")


class PermissionsPatchIn(BaseModel):
    """Partial update — every field optional. Only keys explicitly present in
    the request body are changed; omitted keys keep their current stored
    value. Mirrors the Partial<Permissions> contract inviteContact() already
    uses client-side at invite time."""
    journey_status: Optional[bool] = None
    expected_arrival: Optional[bool] = None
    missed_checkin: Optional[bool] = None
    temp_location: Optional[bool] = None
    emergency_requests: Optional[bool] = None


def _normalize_phone(p: str) -> str:
    digits = re.sub(r"\D", "", p or "")
    return digits[-10:] if len(digits) >= 10 else digits


def _public_link(link: dict) -> dict:
    return {
        "id": link["id"],
        "owner_id": link["owner_id"],
        "owner_name": link.get("owner_name"),
        "contact_name": link.get("contact_name"),
        "contact_phone": link.get("contact_phone"),
        "contact_email": link.get("contact_email"),
        "relationship": link.get("relationship"),
        "contact_language": link.get("contact_language"),
        "chosen_language": link.get("chosen_language"),
        "invitee_user_id": link.get("invitee_user_id"),
        "permissions": link.get("permissions", {}),
        "status": link["status"],
        "muted": bool(link.get("muted", False)),
        "created_at": link["created_at"],
        "responded_at": link.get("responded_at"),
        "invite_token_expires_at": link.get("invite_token_expires_at"),
        "kind": link.get("kind"),
        # 17 Dec 2026: WhatsApp alerts on top of app notifications.
        "whatsapp_on": _wa_on(link),
    }


def _wa_on(link: dict) -> bool:
    from services.whatsapp import circle_member_agreed
    return circle_member_agreed(link) and bool(
        link.get("contact_phone_e164") or to_e164(link.get("contact_phone")))


async def _member_whatsapp_number(link: dict, user: dict) -> Optional[str]:
    """The number to use for an app user's WhatsApp alerts: the one on their
    own DHARA account (18 Dec 2026: first), else the one the owner typed."""
    me = await db.users.find_one({"id": user["id"]}, {"phone": 1}) or {}
    n = to_e164(me.get("phone") or user.get("phone"))
    return n or link.get("contact_phone_e164") or to_e164(link.get("contact_phone"))


async def _public_links(links: list[dict]) -> list[dict]:
    """_public_link for many, with whatsapp_on also true for an app user
    whose own account phone works (alerts use it first, 18 Dec 2026)."""
    from services.whatsapp import circle_member_agreed
    ids = [l["invitee_user_id"] for l in links
           if l.get("invitee_user_id") and circle_member_agreed(l) and not _wa_on(l)]
    phones: dict = {}
    if ids:
        async for u in db.users.find({"id": {"$in": ids}}, {"id": 1, "phone": 1}):
            phones[u["id"]] = bool(to_e164(u.get("phone")))
    out = []
    for l in links:
        d = _public_link(l)
        if not d.get("whatsapp_on") and phones.get(l.get("invitee_user_id")):
            d["whatsapp_on"] = True
        out.append(d)
    return out


# ── A43/A44: invitation by email, acceptance without the app ────────────────

def _page(title: str, body_html: str, tone: str = "#12203A") -> HTMLResponse:
    """A small self-contained page for someone who has no app and may be on
    any phone. No scripts, no tracking, no third-party anything."""
    html = (
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<meta name=\"robots\" content=\"noindex,nofollow\">"
        f"<title>{escape(title)} · Dhara</title>"
        "<style>body{margin:0;background:#FDFBF7;font-family:system-ui,-apple-system,"
        "Segoe UI,Roboto,Arial,sans-serif;color:#12203A}main{max-width:520px;margin:0 auto;"
        "padding:28px 20px}.card{background:#fff;border-radius:14px;padding:24px;"
        "box-shadow:0 1px 3px rgba(0,0,0,.06)}h1{font-size:20px;margin:0 0 12px}"
        "p{font-size:16px;line-height:24px;margin:0 0 14px}.muted{color:#4A5568;font-size:14px;"
        "line-height:21px}.btn{display:block;text-align:center;text-decoration:none;color:#fff;"
        "background:#12203A;border:0;border-radius:10px;padding:14px;font-size:16px;"
        "font-weight:700;width:100%;margin:8px 0;cursor:pointer}.btn.ghost{background:#fff;"
        "color:#4A5568;border:1px solid #D7D2C8}.area{font-size:22px;font-weight:700;"
        "margin:6px 0}</style></head><body><main><div class=\"card\">"
        f"<h1 style=\"color:{tone}\">{escape(title)}</h1>{body_html}</div>"
        "<p class=\"muted\" style=\"padding:16px 4px\">Dhara · Calviltech Digital Solutions. "
        "This page was opened from a link in an email. It asks for no password and "
        "no payment.</p></main></body></html>"
    )
    return HTMLResponse(html, headers={"X-Robots-Tag": "noindex, nofollow",
                                       "Cache-Control": "no-store"})


async def _send_invite_email(link: dict, invite_token: str) -> bool:
    """Send the invitation. Returns whether it actually went out."""
    address = link.get("contact_email")
    accept_url = ge.invite_url(invite_token)
    if not accept_url:
        logger.warning("[trusted_circle] PUBLIC_BASE_URL is not set — invitation email not sent")
        return False
    if not ge.may_email(address):
        logger.info("[trusted_circle] address not on the pilot allow-list — invitation not sent")
        return False
    try:
        from mailer import guardian_invite_email, send_email, email_configured
        from services.outbound_guard import EMAIL
        if not email_configured():
            logger.warning("[trusted_circle] email is not configured — invitation not sent")
            return False
        subject, html = guardian_invite_email(
            owner_name=link.get("owner_name") or "A DHARA user",
            contact_name=link.get("contact_name") or "",
            accept_url=f"{accept_url}?r=accept",
            decline_url=f"{accept_url}?r=decline",
            shares_location=bool((link.get("permissions") or {}).get("temp_location")),
            expire_days=INVITE_TOKEN_DAYS,
        )
        await send_email(to=address, subject=subject, html=html, channel=EMAIL,
                         **for_link(link))
        return True
    except Exception as e:
        logger.warning("[trusted_circle] invitation email failed: %s", e)
        return False


async def _send_invite_whatsapp(link: dict, invite_token: str) -> bool:
    """WhatsApp invitation with the same accept/decline page as the email.
    Returns whether Meta accepted it (a simulated send counts as not sent)."""
    accept_url = ge.invite_url(invite_token)
    if not accept_url:
        logger.warning("[trusted_circle] PUBLIC_BASE_URL is not set — WhatsApp invitation not sent")
        return False
    try:
        from services.whatsapp import send_first, greeting_name
        hi = greeting_name(link)
        owner = link.get("owner_name") or "A DHARA user"
        # 12 Dec 2026: spaced-out wording with a "View invitation" button
        # first; the older one-paragraph wording if it is not approved yet.
        res = await send_first(
            to_phone=link.get("contact_phone_e164"),
            choices=[
                ("dhara_safety_invite_v3", [hi, owner], [invite_token]),
                ("dhara_safety_invite_v2", [hi, owner, accept_url], None),
                ("dhara_safety_invite", [hi, owner, accept_url], None),
            ],
            link_id=link["id"], alert_type="invitation",
        )
        if res.get("status") == "sent":
            await db.trusted_circle_links.update_one(
                {"id": link["id"]}, {"$set": {"whatsapp_invited_at": ge.utc_now_iso()}})
            return True
        return False
    except Exception as e:
        logger.warning("[trusted_circle] WhatsApp invitation failed: %s", type(e).__name__)
        return False


# ── Family Journey invite (16 Dec 2026, Callistus) ───────────────────────────
# Family is not a stranger: the message says "<owner> added you as family for
# her trips" and asks for ONE tap on OK. The tap is still needed: WhatsApp only
# allows messages to people who agreed, and a push needs their app linked.

def family_ok_url(token: str) -> Optional[str]:
    base = ge.public_base_url()
    return f"{base}/api/family/ok/{token}" if base else None


async def send_family_invite(link: dict, invite_token: str,
                             invitee_user_id: Optional[str] = None) -> dict:
    """Email + WhatsApp + app push, each best-effort. Never raises."""
    out = {"email": False, "whatsapp": False, "push": False}
    owner = link.get("owner_name") or "A DHARA user"
    ok_url = family_ok_url(invite_token)
    # Email
    try:
        address = link.get("contact_email")
        if ok_url and ge.may_email(address):
            from mailer import family_invite_email, send_email, email_configured
            from services.outbound_guard import EMAIL
            if email_configured():
                subject, html = family_invite_email(
                    owner_name=owner, contact_name=link.get("contact_name") or "",
                    ok_url=ok_url, expire_days=INVITE_TOKEN_DAYS,
                )
                await send_email(to=address, subject=subject, html=html, channel=EMAIL,
                                 **for_link(link))
                out["email"] = True
    except Exception as e:
        logger.warning("[family] invite email failed: %s", type(e).__name__)
    # WhatsApp — to everyone with a readable number, app or not (his ask).
    try:
        if ok_url and link.get("contact_phone_e164"):
            from services.whatsapp import send_first, greeting_name
            hi = greeting_name(link)
            res = await send_first(
                to_phone=link["contact_phone_e164"],
                choices=[
                    ("dhara_family_invite", [hi, owner], [invite_token]),
                    # Until Meta approves the family wording: the trusted-contact
                    # invite. Its button opens the old page, which accepts too.
                    ("dhara_safety_invite_v3", [hi, owner], [invite_token]),
                ],
                link_id=link["id"], alert_type="invitation",
            )
            if res.get("status") == "sent":
                out["whatsapp"] = True
                await db.trusted_circle_links.update_one(
                    {"id": link["id"]}, {"$set": {"whatsapp_invited_at": ge.utc_now_iso()}})
    except Exception as e:
        logger.warning("[family] invite WhatsApp failed: %s", type(e).__name__)
    # App push — only to someone who already has a DHARA account.
    if invitee_user_id:
        try:
            await send_push(
                recipients=[invitee_user_id],
                data={
                    "title": f"{owner} added you as family 👨‍👩‍👧",
                    "message": f"Tap OK to get {owner}'s trip updates: arrived, missed check-in, help.",
                    "action_url": f"/family-ok/{invite_token}",
                    "inbox": "0",   # listed under Invitations from the link itself
                },
                idempotency_key=f"fam_invite:{link['id']}:{ge.hash_token(invite_token)[:12]}",
                **push_for_link(link),
            )
            out["push"] = True
        except Exception as e:
            logger.warning("[family] invite push failed (non-fatal): %s", e)
    return out


async def _link_by_invite_token(token: str) -> Optional[dict]:
    return await db.trusted_circle_links.find_one({"invite_token_hash": ge.hash_token(token)})


@router.get("/trusted-circle/invitation/email/{token}", response_class=HTMLResponse,
            include_in_schema=False)
async def email_invitation_page(token: str, r: Optional[str] = None, lang: Optional[str] = None):
    """A44: the page the invitation email links to. No app, no account."""
    link = await _link_by_invite_token(token)
    use_language(lang, picked_language(link))
    if not link or link.get("status") in ("revoked", "left"):
        return _page(
            "This invitation is no longer open",
            "<p>The link may have been used already, or the person who sent it may have "
            "changed their mind.</p><p class=\"muted\">Nothing has been shared with you, "
            "and you do not need to do anything.</p>",
        )

    # Check whether the token has expired (INVITE_TOKEN_DAYS after creation).
    exp_iso = link.get("invite_token_expires_at")
    if exp_iso:
        try:
            if datetime.fromisoformat(exp_iso) < datetime.now(timezone.utc):
                return _page(
                    "This invitation has expired",
                    "<p>The link in the email was only valid for "
                    f"{INVITE_TOKEN_DAYS} days. If you still want to be a safety "
                    "contact, ask the person who invited you to send a fresh invitation.</p>"
                    "<p class=\"muted\">Nothing has been shared with you.</p>",
                )
        except ValueError:
            pass
    owner = escape(link.get("owner_name") or "A DHARA user")
    shares = bool((link.get("permissions") or {}).get("temp_location"))

    if link.get("status") == "accepted":
        return _page(
            "Already accepted ✅",
            f"<p>You are already {owner}&rsquo;s safety contact. Nothing more to do.</p>"
            f"<p>You will get {owner}&rsquo;s alerts in the DHARA app (if you use it) and on WhatsApp: "
            "when a journey starts, if a check-in is missed, if they ask for help, "
            "and when they arrive.</p>"
            f"<form method=\"post\" action=\"respond\"><input type=\"hidden\" name=\"token\" "
            f"value=\"{escape(token)}\"><button class=\"btn ghost\" name=\"action\" "
            "value=\"decline\">Stop contacting me</button></form>",
        )

    if link.get("status") == "declined":
        return _page(
            "You have said no to this",
            "<p>You will not be contacted about this again.</p>",
        )

    seeing = (
        f"the area {owner} is in while a journey is running, and the expected arrival time"
        if shares else
        "when a journey starts and whether it ends safely"
    )
    wa_number = ""
    wa_e164 = link.get("contact_phone_e164") or to_e164(link.get("contact_phone"))
    if wa_e164:
        from services.whatsapp import mask
        wa_number = f" on {escape(mask(wa_e164))}"
    pre = ""
    if r in ("accept", "decline"):
        pre = ("<p class=\"muted\">Confirm your answer below — one tap, so a link opened "
               "by accident cannot answer for you.</p>")
    keep = f"r={r}&amp;" if r in ("accept", "decline") else ""
    return _page(
        f"{owner} has asked you to be a safety contact",
        f"{language_links(keep)}<p>Dhara is an app that helps people stay safe when they travel. If you agree, you "
        f"will get a WhatsApp message{wa_number} or an email when {owner} starts a journey, "
        f"does not check in on time, or asks for help. "
        f"You would see {seeing}.</p>"
        "<p>You do not need the app, an account or a password.</p>"
        f"{pre}"
        f"<form method=\"post\" action=\"respond\">"
        f"<input type=\"hidden\" name=\"token\" value=\"{escape(token)}\">{language_field()}"
        "<button class=\"btn\" name=\"action\" value=\"accept\">Yes, I will be a safety contact</button>"
        "<button class=\"btn ghost\" name=\"action\" value=\"decline\">No, do not contact me</button>"
        "</form>"
        "<p class=\"muted\">You can stop at any time by opening this same link again, or "
        "the link in any email we send you.</p>",
    )


@router.post("/trusted-circle/invitation/email/respond", response_class=HTMLResponse,
             include_in_schema=False)
async def email_invitation_respond(token: str = Form(...), action: str = Form(...),
                                   lang: Optional[str] = Form(None)):
    """A44: her trusted person accepts or declines, from the email, with no
    account. The answer is a POST, so opening the link cannot answer for them
    and no mail scanner can accept on their behalf."""
    link = await _link_by_invite_token(token)
    use_language(lang, picked_language(link))
    if not link or link.get("status") in ("revoked", "left"):
        return _page("This invitation is no longer open",
                     "<p>Nothing has been shared with you.</p>")

    now = ge.utc_now_iso()
    if action == "accept":
        wa_e164 = link.get("contact_phone_e164") or to_e164(link.get("contact_phone"))
        await db.trusted_circle_links.update_one(
            {"id": link["id"]},
            {"$set": {"status": "accepted", "responded_at": now,
                      "email_consent_at": now, "channel": "email",
                      # The page they agreed on says WhatsApp messages will
                      # come (Dec 2026); only a number we could read counts.
                      "contact_phone_e164": wa_e164,
                      "whatsapp_consent_at": now if wa_e164 else None,
                      "whatsapp_stopped_at": None,
                      # The language they read the page in is their own choice.
                      **read_in(link, lang)}},
        )
        logger.info("[trusted_circle] an email invitation was accepted")
        await _notify_owner_accepted(link, link.get("contact_name") or "")
        return _page(
            "Thank you — you are now a safety contact",
            f"<p>{escape(link.get('owner_name') or 'They')} will be told that you agreed.</p>"
            "<p>You will get a WhatsApp message or an email when a journey starts, "
            "if a check-in is missed, if they ask for help, and when they arrive. "
            "Nothing else.</p>"
            "<p class=\"muted\">To stop, open the invitation link again and choose "
            "&ldquo;Stop contacting me&rdquo;.</p>",
        )

    await db.trusted_circle_links.update_one(
        {"id": link["id"]},
        {"$set": {"status": "declined", "responded_at": now, "whatsapp_consent_at": None},
         "$unset": {"view_token_hash": "", "invite_token_hash": ""}},
    )
    logger.info("[trusted_circle] an email invitation was declined")
    return _page(
        "Done — you will not be contacted",
        "<p>We have removed you from their safety contacts. They are told that you declined, "
        "but not why.</p><p class=\"muted\">Your address is kept only so that the same "
        "invitation cannot be sent to you again.</p>",
    )


MAX_CIRCLE = 3
ACTIVE_STATUSES = ("pending", "accepted")


def circle_has_duplicate(active: list, norm_phone: str, email: str) -> bool:
    """True when an active link already has this phone (normalised) or email."""
    for l in active:
        if norm_phone and _normalize_phone(l.get("contact_phone", "")) == norm_phone:
            return True
        if email and (l.get("contact_email") or "").lower() == email.lower():
            return True
    return False


@router.post("/trusted-circle/invite")
async def invite(body: InviteIn, user: dict = Depends(current_user)):
    # ── 1. Validate & normalise the mandatory email ───────────────────────────
    email = ge.normalise_email(body.email)
    if not email:
        raise HTTPException(400, "A valid email address is required")

    norm = _normalize_phone(body.phone)

    # ── 1b. One list for Trusted circle + Head Out (15 Dec 2026) ─────────────
    # The server list is the only list now, so every phone sees the same
    # people: max 3 active people, and no second active invite for the same
    # number or email. Revoked / declined / left links don't count.
    active = [l async for l in db.trusted_circle_links.find(
        {"owner_id": user["id"], "status": {"$in": list(ACTIVE_STATUSES)}},
        {"contact_phone": 1, "contact_email": 1},
    )]
    if circle_has_duplicate(active, norm, email):
        raise HTTPException(409, "This person is already in your trusted circle")
    if len(active) >= MAX_CIRCLE:
        raise HTTPException(409, f"Your trusted circle is full ({MAX_CIRCLE} people). Remove someone first.")

    # ── 2. Find an existing DHARA account: try phone first, then email ────────
    invitee = None
    if norm:
        async for u in db.users.find({}, {"id": 1, "phone": 1, "email": 1}):
            if _normalize_phone(u.get("phone", "")) == norm and u["id"] != user["id"]:
                invitee = u
                break
    if not invitee:
        # Also check by email (case-insensitive) — catches Google-auth users
        # who may have never entered their phone number.
        invitee = await db.users.find_one(
            {"email": email, "id": {"$ne": user["id"]}},
            {"id": 1, "phone": 1, "email": 1},
        )

    now = datetime.now(timezone.utc).isoformat()
    link_id = str(uuid.uuid4())

    # ── 3. Build the invite token (ALWAYS, since email is now mandatory) ──────
    invite_token, token_hash = ge.new_token()
    view_token = ge.view_token_for(link_id)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=INVITE_TOKEN_DAYS)).isoformat()

    doc = {
        "id":              link_id,
        "owner_id":        user["id"],
        "owner_name":      user.get("name") or "A DHARA user",
        "contact_name":    body.name.strip(),
        "contact_phone":   body.phone.strip(),
        # Dec 2026: the same number in +91XXXXXXXXXX form, for WhatsApp.
        # None when it cannot be read as a mobile number.
        "contact_phone_e164": to_e164(body.phone),
        "contact_email":   email,
        "invitee_user_id": invitee["id"] if invitee else None,
        "permissions":     body.permissions.dict(),
        "relationship":    body.relationship.strip() if body.relationship else None,
        "contact_language": body.language,
        "status":          "pending",
        "muted":           False,
        "created_at":      now,
        "responded_at":    None,
        # Email invite fields — always populated now that email is mandatory.
        "channel":               "email",
        "invite_token_hash":     token_hash,
        "view_token_hash":       ge.hash_token(view_token) if view_token else None,
        "email_invited_at":      now,
        "invite_token_expires_at": expires_at,
        "kind":            body.kind or None,
    }

    await db.trusted_circle_links.insert_one(doc)

    if body.kind == "family":
        sent = await send_family_invite(doc, invite_token, invitee_user_id=doc["invitee_user_id"])
        return {
            "ok": True,
            "id": link_id,
            "matched_existing_user": invitee is not None,
            "invited_by_email": sent["email"],
            "email_pending": not sent["email"],
            "invited_by_whatsapp": sent["whatsapp"],
            "invited_by_push": sent["push"],
        }

    # ── 4. Send the email invite (always when email is given) ─────────────────
    emailed = await _send_invite_email(doc, invite_token)

    # ── 4b. WhatsApp invite to everyone with a number (17 Dec 2026, Callistus:
    # app users get it too; if they already accepted in the app, the link
    # just says "Already accepted").
    whatsapped = False
    if doc["contact_phone_e164"]:
        whatsapped = await _send_invite_whatsapp(doc, invite_token)

    # ── 5. If we found an existing DHARA user, also push them in-app ─────────
    if invitee:
        try:
            await send_push(
                recipients=[invitee["id"]],
                data={
                    "title": "Trusted Circle invitation",
                    "message": f"{doc['owner_name']} wants to add you to their Trusted Circle",
                    "action_url": f"/invite/{link_id}",
                    "inbox": "0",   # listed under Invitations from the link itself
                    # 22 Dec 2026: Accept / Decline right on the notification.
                    "categoryId": "dhara-invite",
                    "invite_link_id": link_id,
                    "owner_name": doc.get("owner_name") or "",
                },
                idempotency_key=f"tc_invite:{link_id}",
            )
        except Exception as e:
            logger.warning("[trusted_circle] push failed (non-fatal): %s", e)

    return {
        "ok": True,
        "id": link_id,
        "matched_existing_user": invitee is not None,
        "invited_by_email": emailed,
        "email_pending": not emailed,
        "invited_by_whatsapp": whatsapped,
    }


@router.get("/trusted-circle/invitations")
async def list_invitations(direction: str = "received", user: dict = Depends(current_user)):
    if direction == "sent":
        q = {"owner_id": user["id"]}
    else:
        q = {"invitee_user_id": user["id"]}
    links = [l async for l in db.trusted_circle_links.find(q).sort("created_at", -1)]
    return await _public_links(links)


@router.get("/trusted-circle/invitations/{link_id}")
async def get_invitation(link_id: str, user: dict = Depends(current_user)):
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if user["id"] not in (link["owner_id"], link.get("invitee_user_id")):
        raise HTTPException(403, "Not your invitation")
    return _public_link(link)



async def _whatsapp_owner_accepted(link: dict, owner_id: str, who: str) -> None:
    """WhatsApp "<name> accepted your invitation" to the inviter's own
    account number. Once per link; never to a number that replied STOP.
    Never raises."""
    try:
        from services import whatsapp as wa
        owner = await db.users.find_one({"id": owner_id}, {"phone": 1, "name": 1, "language": 1})
        number = wa.to_e164((owner or {}).get("phone"))
        if not number:
            return
        if await db.trusted_circle_links.find_one(
                {"contact_phone_e164": number, "whatsapp_stopped_at": {"$ne": None}}, {"_id": 1}):
            return
        claim = await db.trusted_circle_links.update_one(
            {"id": link["id"], "owner_accepted_whatsapp_at": None},
            {"$set": {"owner_accepted_whatsapp_at": ge.utc_now_iso()}})
        if claim.modified_count == 0:
            return
        first = ((owner or {}).get("name") or "").strip().split(" ")[0][:40] or "there"
        await wa.send_template(to_phone=number, template="dhara_invite_accepted",
                               params=[first, who[:60]], link_id=link.get("id"),
                               alert_type="accepted", lang=(owner or {}).get("language") or "en")
    except Exception as e:
        logger.warning("[trusted_circle] accepted WhatsApp failed (non-fatal): %s", type(e).__name__)


async def _notify_owner_accepted(link: dict, who: str) -> None:
    """14 Dec 2026 (owner's ask): when her trusted person accepts, she gets a
    push "<name> accepted your invitation"; tapping it opens Trusted circle,
    where that person now shows a green "Accepted" tick. Sent once per link."""
    owner_id = link.get("owner_id")
    if not owner_id:
        return
    name = (who or "").strip() or "Your trusted contact"
    if link.get("kind") == "family":
        first = name.split()[0]
        data = {
            "title": f"{first} said OK ✅",
            "message": f"{first} will now get your trip updates.",
            "action_url": "/family-journey/contacts",
        }
    else:
        data = {
            "title": "Invitation accepted",
            "message": f"{name} accepted your invitation. They will now get your Head Out alerts.",
            "action_url": "/women/trusted-circle",
        }
    try:
        await send_push(
            recipients=[owner_id],
            data=data,
            idempotency_key=f"tc_accepted:{link['id']}",
        )
    except Exception as e:
        logger.warning("[trusted_circle] accepted push failed (non-fatal): %s", e)
    # 17 Dec 2026 (Callistus: every notification on the app AND WhatsApp):
    # the same news on WhatsApp to her own account number, once per link.
    await _whatsapp_owner_accepted(link, owner_id, name)
    # 16 Dec 2026: the same news by email to her own account address, once.
    try:
        from mailer import owner_accepted_email, send_email, email_configured
        from services.outbound_guard import EMAIL
        claim = await db.trusted_circle_links.update_one(
            {"id": link["id"], "owner_accepted_emailed_at": None},
            {"$set": {"owner_accepted_emailed_at": ge.utc_now_iso()}})
        if not email_configured() or claim.modified_count == 0:
            return
        owner = await db.users.find_one({"id": owner_id}, {"email": 1, "name": 1})
        address = ge.normalise_email((owner or {}).get("email"))
        if not address:
            return
        subject, html = owner_accepted_email(
            owner_name=(owner or {}).get("name") or "", who=name,
            family=link.get("kind") == "family")
        await send_email(to=address, subject=subject, html=html, channel=EMAIL)
    except Exception as e:
        logger.warning("[trusted_circle] accepted email failed (non-fatal): %s", type(e).__name__)


@router.post("/trusted-circle/invitations/{link_id}/respond")
async def respond(link_id: str, body: RespondIn, user: dict = Depends(current_user)):
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link.get("invitee_user_id") != user["id"]:
        raise HTTPException(403, "This invitation is not addressed to you")
    if link["status"] != "pending":
        raise HTTPException(400, f"Already {link['status']}")
    if body.action not in ("accept", "decline"):
        raise HTTPException(400, "action must be accept or decline")
    new_status = "accepted" if body.action == "accept" else "declined"
    now = datetime.now(timezone.utc).isoformat()
    sets: dict = {"status": new_status, "responded_at": now}
    wa_on = False
    if new_status == "accepted":
        # 17 Dec 2026 (Callistus): accepting means alerts in the app AND on
        # WhatsApp, always. No switch.
        number = await _member_whatsapp_number(link, user)
        if number:
            sets["contact_phone_e164"] = number
            sets["whatsapp_consent_at"] = now
            sets["whatsapp_stopped_at"] = None
            wa_on = True
    else:
        sets["whatsapp_consent_at"] = None
    await db.trusted_circle_links.update_one({"id": link_id}, {"$set": sets})
    if new_status == "accepted":
        await _notify_owner_accepted(link, link.get("contact_name") or user.get("name") or "")
    return {"ok": True, "status": new_status, "whatsapp_on": wa_on}


@router.post("/trusted-circle/invitations/{link_id}/resend")
async def resend(link_id: str, user: dict = Depends(current_user)):
    """Owner: "Send again" for someone who has not tapped OK yet. A fresh
    link (the old one stops working) and the same family message."""
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link["owner_id"] != user["id"]:
        raise HTTPException(403, "Not your trusted circle")
    if link["status"] != "pending":
        raise HTTPException(400, f"Already {link['status']}")
    last = link.get("resent_at")
    if last:
        try:
            if datetime.now(timezone.utc) - datetime.fromisoformat(last) < timedelta(minutes=2):
                raise HTTPException(429, "Sent a moment ago. Please wait a couple of minutes.")
        except ValueError:
            pass
    invite_token, token_hash = ge.new_token()
    now = datetime.now(timezone.utc)
    await db.trusted_circle_links.update_one({"id": link_id}, {"$set": {
        "invite_token_hash": token_hash, "resent_at": now.isoformat(),
        "invite_token_expires_at": (now + timedelta(days=INVITE_TOKEN_DAYS)).isoformat(),
    }})
    link["invite_token_hash"] = token_hash
    if link.get("kind") == "family":
        sent = await send_family_invite(link, invite_token, invitee_user_id=link.get("invitee_user_id"))
    else:
        sent = {"email": await _send_invite_email(link, invite_token), "whatsapp": False, "push": False}
        if link.get("contact_phone_e164"):
            sent["whatsapp"] = await _send_invite_whatsapp(link, invite_token)
    return {"ok": True, **{f"by_{k}": v for k, v in sent.items()}}


@router.post("/trusted-circle/invitations/{link_id}/revoke")
async def revoke(link_id: str, user: dict = Depends(current_user)):
    """Owner-side revoke — immediately blocks any further restricted alert
    reads for this link (alerts_router re-checks link status on every read)."""
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link["owner_id"] != user["id"]:
        raise HTTPException(403, "Not your trusted circle")
    await db.trusted_circle_links.update_one(
        {"id": link_id}, {"$set": {"status": "revoked", "responded_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True}


@router.post("/trusted-circle/invitations/{link_id}/leave")
async def leave(link_id: str, user: dict = Depends(current_user)):
    """Recipient-side: leave a trusted circle they previously accepted."""
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link.get("invitee_user_id") != user["id"]:
        raise HTTPException(403, "Not your membership")
    await db.trusted_circle_links.update_one(
        {"id": link_id}, {"$set": {"status": "left", "responded_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True}


@router.patch("/trusted-circle/invitations/{link_id}/mute")
async def mute(link_id: str, body: MuteIn, user: dict = Depends(current_user)):
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link.get("invitee_user_id") != user["id"]:
        raise HTTPException(403, "Not your membership")
    await db.trusted_circle_links.update_one({"id": link_id}, {"$set": {"muted": body.muted}})
    return {"ok": True, "muted": body.muted}


@router.patch("/trusted-circle/invitations/{link_id}/permissions")
async def update_permissions(link_id: str, body: PermissionsPatchIn, user: dict = Depends(current_user)):
    """Owner-only: change what this trusted-circle member is allowed to
    receive GOING FORWARD — this is a standing setting on the link, same as
    what inviteContact() sets once at invite time, NOT scoped to a single
    journey. (There is deliberately no per-journey override layer today —
    journey_router.py's alert fan-out reads a link's standing permissions
    directly with no additional journey-level gate — so editing permissions
    here is the only way to change what a person receives, and it affects
    every future journey with them, not just the one being set up when a
    caller happens to open this.) Any client surfacing this as a toggle
    should say so plainly, not imply it's scoped to "this journey only".

    Takes effect immediately for every future alert on this link —
    alerts_router.py already re-reads a link's permissions live on every
    read, never a value cached at an earlier point, so no separate
    propagation step is needed here.
    """
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link["owner_id"] != user["id"]:
        raise HTTPException(403, "Not your trusted circle")
    if link["status"] not in ("pending", "accepted"):
        raise HTTPException(400, f"Cannot change permissions on a {link['status']} link")
    changes = body.dict(exclude_unset=True)
    if not changes:
        return {"ok": True, "permissions": link.get("permissions", {})}
    await db.trusted_circle_links.update_one(
        {"id": link_id},
        {"$set": {f"permissions.{k}": v for k, v in changes.items()}},
    )
    updated = await db.trusted_circle_links.find_one({"id": link_id})
    return {"ok": True, "permissions": updated.get("permissions", {})}


@router.patch("/trusted-circle/invitations/{link_id}/language")
async def update_language(link_id: str, body: LanguageIn, user: dict = Depends(current_user)):
    """Owner-only: the language DHARA writes to this person in from now on."""
    link = await db.trusted_circle_links.find_one({"id": link_id})
    if not link:
        raise HTTPException(404, "Invitation not found")
    if link["owner_id"] != user["id"]:
        raise HTTPException(403, "Not your trusted circle")
    if link["status"] not in ACTIVE_STATUSES:
        raise HTTPException(400, f"Cannot change the language on a {link['status']} link")
    # Someone with an account has a language of their own: this choice is kept
    # apart from it, so it can be taken back.
    field = "chosen_language" if link.get("invitee_user_id") else "contact_language"
    if body.language is None and field == "contact_language":
        raise HTTPException(400, "Choose a language for this person")
    await db.trusted_circle_links.update_one({"id": link_id}, {"$set": {field: body.language}})
    return {"ok": True, "language": body.language}


@router.get("/trusted-circle/accepted")
async def accepted_recipients(user: dict = Depends(current_user)):
    """For Head Out's recipient picker — only links the OWNER sent that the
    other side has ACCEPTED (i.e. real, consenting recipients)."""
    links = [l async for l in db.trusted_circle_links.find({"owner_id": user["id"], "status": "accepted"})]
    return await _public_links(links)