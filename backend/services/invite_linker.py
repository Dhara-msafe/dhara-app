"""
invite_linker.py — shared helper for linking pending Trusted Circle invitations
to a newly-registered or profile-updated user.

Called from:
  • api/auth_router.py  (register, google_auth_session)
  • api/profile_router.py (PATCH /profile/me when phone or email changes)

Privacy note: we never store the plain invite token; only its hash is in the
database.  Matching works on the last-10-digits of the contact_phone or
case-insensitive contact_email — both already normalised when the invite was
created.
"""
from __future__ import annotations

import re
import logging
from datetime import datetime, timezone
from typing import Optional

logger = logging.getLogger("dhara.invite_linker")

try:
    from push import send_push
except Exception:  # pragma: no cover — push relay optional in some envs
    async def send_push(*a, **kw):  # type: ignore
        return None


def _norm_phone(p: str) -> str:
    digits = re.sub(r"\D", "", p or "")
    return digits[-10:] if len(digits) >= 10 else digits


async def link_pending_invites(db, user_id: str, phone: str, email: str) -> int:
    """Find every pending trusted_circle_links whose contact_phone (last-10)
    or contact_email (case-insensitive) matches phone/email, set their
    invitee_user_id to user_id, and fire a push.

    21 Dec 2026 (Callistus): ALSO attach the account to invitations this
    person already ACCEPTED from the WhatsApp / email page before they had
    an account. Without that, the link never gets an invitee_user_id, so
    only WhatsApp reaches them and the app gets nothing. See
    link_accepted_invites for the safety rules.

    Returns the number of links that were linked.
    """
    norm_p = _norm_phone(phone or "")
    norm_e = (email or "").lower().strip()
    linked = 0

    async for link in db.trusted_circle_links.find(
        {"status": "pending", "invitee_user_id": None}
    ):
        # Skip own links
        if link.get("owner_id") == user_id:
            continue
        matched = False
        if norm_p and _norm_phone(link.get("contact_phone", "")) == norm_p:
            matched = True
        if not matched and norm_e and (link.get("contact_email") or "").lower().strip() == norm_e:
            matched = True
        if not matched:
            continue

        await db.trusted_circle_links.update_one(
            {"id": link["id"]},
            {"$set": {"invitee_user_id": user_id}},
        )
        linked += 1
        logger.info(
            "[invite_linker] linked invite %s to user %s (phone_match=%s email_match=%s)",
            link["id"], user_id,
            norm_p and _norm_phone(link.get("contact_phone", "")) == norm_p,
            norm_e and (link.get("contact_email") or "").lower().strip() == norm_e,
        )

        try:
            await send_push(
                recipients=[user_id],
                data={
                    "title": "Trusted Circle invitation",
                    "message": (
                        f"{link.get('owner_name', 'Someone')} wants to add you "
                        "to their Trusted Circle"
                    ),
                    "action_url": f"/invite/{link['id']}",
                    "inbox": "0",   # listed under Invitations from the link itself
                    # 22 Dec 2026: Accept / Decline right on the notification.
                    "categoryId": "dhara-invite",
                    "invite_link_id": link["id"],
                    "owner_name": link.get("owner_name") or "",
                },
                idempotency_key=f"tc_invite_link:{link['id']}",
            )
        except Exception as exc:  # pragma: no cover
            logger.warning(
                "[invite_linker] push failed for invite %s: %s", link["id"], exc
            )

    linked += await link_accepted_invites(db, user_id, email)
    return linked


def _email_proven(user: Optional[dict]) -> bool:
    """The account's email was proven by the 6-digit code or by Google.
    Strict on purpose: the old /auth/register path makes accounts without
    any email proof (no flag), and those must not collect live alerts that
    were meant for someone else's address."""
    return bool(user) and user.get("email_verified") is True


async def link_accepted_invites(db, user_id: str, email: str) -> int:
    """21 Dec 2026: attach this account to every ACCEPTED trusted-circle link
    that has no account yet and was sent to the same email.

    Safety rules (a link that is already accepted starts sending this
    person live safety alerts at once, so nobody may claim one by typing
    someone else's details):
      • email only, never the phone: the phone at sign-up is typed, not
        proven, and one number can sit on two accounts;
      • the account's email must be proven (code or Google);
      • a person who replied STOP / said "Stop contacting me" stays out
        (status is no longer "accepted" then);
      • they already said yes, so they are not asked again. They get one
        push saying the alerts now come in the app too.
    """
    norm_e = (email or "").lower().strip()
    if not norm_e or not user_id:
        return 0
    user = await db.users.find_one({"id": user_id}, {"email_verified": 1})
    if not _email_proven(user):
        return 0
    linked = 0
    async for link in db.trusted_circle_links.find(
        {"status": "accepted", "invitee_user_id": None,
         "contact_email": {"$regex": f"^{re.escape(norm_e)}$", "$options": "i"}}
    ):
        if link.get("owner_id") == user_id:
            continue
        res = await db.trusted_circle_links.update_one(
            {"id": link["id"], "status": "accepted", "invitee_user_id": None},
            {"$set": {"invitee_user_id": user_id,
                      "app_linked_at": datetime.now(timezone.utc).isoformat()}},
        )
        if not getattr(res, "modified_count", 0):
            continue                     # someone else got there first
        linked += 1
        logger.info("[invite_linker] accepted link %s now reaches user %s in the app",
                    link["id"], user_id)
        owner = link.get("owner_name") or "Someone"
        try:
            await send_push(
                recipients=[user_id],
                data={
                    "title": "Trusted Circle",
                    "message": (f"You'll now get {owner}'s safety alerts in the "
                                "DHARA app too."),
                    "action_url": "/notifications",
                },
                idempotency_key=f"tc_accepted_app_link:{link['id']}",
            )
        except Exception as exc:  # pragma: no cover
            logger.warning("[invite_linker] push failed for link %s: %s",
                           link["id"], type(exc).__name__)
    return linked


async def backfill_accepted_links(db) -> int:
    """Startup catch-up for people who accepted from the WhatsApp / email page
    and made an account before link_accepted_invites existed. Same rules.
    Cheap: only links that are accepted, have no account and have an email."""
    done = 0
    try:
        emails = await db.trusted_circle_links.distinct(
            "contact_email",
            {"status": "accepted", "invitee_user_id": None,
             "contact_email": {"$nin": [None, ""]}},
        )
    except Exception as exc:
        logger.warning("[invite_linker] backfill query failed: %s", type(exc).__name__)
        return 0
    for e in emails:
        norm_e = (e or "").lower().strip()
        if not norm_e:
            continue
        user = await db.users.find_one({"email": norm_e}, {"id": 1, "deletion_due_at": 1})
        if not user or user.get("deletion_due_at"):
            continue
        done += await link_accepted_invites(db, user["id"], norm_e)
    return done
