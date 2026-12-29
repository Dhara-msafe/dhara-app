"""6-digit email code that proves a new account owns its email address.

Flow (Dec 2026, Callistus): the app creates the account in Firebase
(email + password), then calls /api/auth/firebase. For a new email/password
account that Firebase has not verified yet, the server creates the DHARA
account as `email_verified: False`, emails a 6-digit code and answers 403
`email_code_required` instead of a session. The app shows "Enter the 6-digit
code" and calls /api/auth/email-code/verify; only then does the person get a
session. Accounts made before this change have no `email_verified` field and
are treated as verified. Google sign-in arrives already verified by Google.

Codes are hashed at rest (bcrypt, like the password-reset code), expire after
10 minutes, allow 5 wrong tries, and sending is rate limited per email.

Signing in again (30 Dec 2026, Callistus): an email + password sign-in to an
account that already confirmed its email also needs a 6-digit code, every
time. Same 403, same screen, same routes. "Continue with Google" needs none.
"""
from __future__ import annotations

import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
import jwt
from fastapi import HTTPException

from dependencies import JWT_ALG, JWT_SECRET, hash_pw, check_pw
from mailer import send_email, signup_code_email, login_code_email, email_configured
from services.outbound_guard import SIGNUP_CODE_EMAIL
from services.send_limit import check_and_record_send, clear_sends

logger = logging.getLogger("dhara.email_code")

COLLECTION = "email_verification_codes"
SEND_KIND = "signup_code"
LOGIN_SEND_KIND = "login_code"
CODE_TTL_MINUTES = 10
CODE_MAX_ATTEMPTS = 5
RESEND_AFTER_SECONDS = 30
MAX_SENDS_PER_HOUR = 6

CODE_REQUIRED = "email_code_required"


def code_check_enabled() -> bool:
    """Only ask for a code when this server can actually email one; otherwise
    nobody could finish signing up. EMAIL_CODE_REQUIRED=false switches it off."""
    if (os.environ.get("EMAIL_CODE_REQUIRED") or "").strip().lower() in ("0", "false", "no", "off"):
        return False
    return email_configured()


def needs_code(user: Optional[dict]) -> bool:
    """True only for accounts created with the code step and not yet confirmed.
    Older accounts (no field) count as verified."""
    return bool(user) and user.get("email_verified") is False


def login_code_needed(user: Optional[dict]) -> bool:
    """Must this password sign-in also enter an emailed code?

    LOGIN_CODE_REQUIRED=false switches the step off. LOGIN_CODE_SKIP_EMAILS
    (comma separated) lets named accounts in with the password alone: only for
    the Google Play reviewer login, who cannot open that mailbox."""
    if not user or user.get("is_guest"):
        return False
    if (os.environ.get("LOGIN_CODE_REQUIRED") or "").strip().lower() in ("0", "false", "no", "off"):
        return False
    skip = {e.strip().lower() for e in (os.environ.get("LOGIN_CODE_SKIP_EMAILS") or "").split(",") if e.strip()}
    if (user.get("email") or "").lower() in skip:
        return False
    return code_check_enabled()


# A password checked by DHARA itself (/auth/login) has no Firebase proof to
# carry to the code screen, so the app gets this ticket instead. It is signed
# with its own key: it can never be used as a session token.
_TICKET_KEY = f"{JWT_SECRET}:login-code"
TICKET_MINUTES = 60


def make_ticket(user: dict) -> str:
    return jwt.encode({
        "sub": user["id"], "tv": int(user.get("token_version", 0) or 0),
        "exp": datetime.now(timezone.utc) + timedelta(minutes=TICKET_MINUTES),
    }, _TICKET_KEY, algorithm=JWT_ALG)


def read_ticket(token: str) -> Optional[dict]:
    """The ticket's {sub, tv}, or None when it is not a valid ticket."""
    try:
        return jwt.decode(token, _TICKET_KEY, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        return None


def email_hint(email: str) -> str:
    """n•••@gmail.com: enough for the person to recognise their address."""
    local, _, domain = (email or "").partition("@")
    if not local or not domain:
        return "your email"
    return f"{local[0]}{'•' * 3}@{domain}"


def required_detail(email: str, *, sent: bool, message: Optional[str] = None) -> dict:
    return {
        "code": CODE_REQUIRED,
        "message": message or f"We sent a 6-digit code to {email_hint(email)}. Enter it to finish.",
        "email_hint": email_hint(email),
        "sent": sent,
        "resend_after_seconds": RESEND_AFTER_SECONDS,
        "expires_in_minutes": CODE_TTL_MINUTES,
    }


def make_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


async def send_code(db, user: dict, *, force: bool = False, login: bool = False) -> tuple[bool, Optional[str]]:
    """Email a fresh code. Returns (sent, reason_if_not_sent).

    `force=False` (automatic sends at sign-up / sign-in) quietly skips when the
    rate limit says no, so the person can still use the code already sent.
    """
    email = (user.get("email") or "").lower()
    blocked = await check_and_record_send(
        db, LOGIN_SEND_KIND if login else SEND_KIND, email,
        max_sends=MAX_SENDS_PER_HOUR, window=timedelta(hours=1),
        min_gap=timedelta(seconds=RESEND_AFTER_SECONDS),
    )
    if blocked:
        return False, blocked
    code = make_code()
    now = datetime.now(timezone.utc)
    await db[COLLECTION].update_one(
        {"user_id": user["id"]},
        {"$set": {
            "user_id": user["id"],
            "email": email,
            "code_hash": hash_pw(code),
            "expires_at": (now + timedelta(minutes=CODE_TTL_MINUTES)).isoformat(),
            "attempts": 0,
            "login": login,
            "created_at": now.isoformat(),
        }},
        upsert=True,
    )
    write = login_code_email if login else signup_code_email
    subject, html = write(name=user.get("name") or "", code=code, minutes=CODE_TTL_MINUTES)
    try:
        await send_email(to=email, subject=subject, html=html, channel=SIGNUP_CODE_EMAIL)
    except HTTPException as e:
        logger.error("[email_code] send failed for user %s: %s", user["id"], e.detail)
        return False, "We couldn't send the code just now. Tap Resend code in a moment."
    logger.info("[email_code] code emailed to user %s", user["id"])
    return True, None


async def _code_waiting(db, user: dict, login: bool) -> bool:
    """A code sent a moment ago that can still be used."""
    rec = await db[COLLECTION].find_one({"user_id": user["id"]})
    if not rec or bool(rec.get("login")) != login or rec.get("attempts", 0) >= CODE_MAX_ATTEMPTS:
        return False
    try:
        return datetime.fromisoformat(rec["expires_at"]) > datetime.now(timezone.utc)
    except Exception:
        return False


async def ask_for_code(db, user: dict, ticket: Optional[str] = None) -> HTTPException:
    """Emails the code and returns the 403 that opens the code screen."""
    login = not needs_code(user)
    sent, _why = await send_code(db, user, login=login)
    # Pressed Sign in twice: the first code is still the right one.
    sent = sent or await _code_waiting(db, user, login)
    detail = required_detail(
        user.get("email") or "", sent=sent,
        message=None if sent else "We couldn't send the code just now. Tap Resend code in a moment.",
    )
    detail["login"] = login
    if ticket:
        detail["ticket"] = ticket
    return HTTPException(403, detail)


async def check_code(db, user: dict, code: str, *, login: bool = False) -> None:
    """Raises HTTPException unless `code` is the current code for this user."""
    invalid = HTTPException(400, "That code is not right or has expired. Check the email or tap Resend code.")
    code = (code or "").strip()
    if len(code) != 6 or not code.isdigit():
        raise invalid
    rec = await db[COLLECTION].find_one({"user_id": user["id"]})
    if not rec or bool(rec.get("login")) != login:
        raise invalid
    if rec.get("attempts", 0) >= CODE_MAX_ATTEMPTS:
        raise HTTPException(429, "Too many wrong codes. Tap Resend code to get a new one.")
    try:
        expired = datetime.fromisoformat(rec["expires_at"]) < datetime.now(timezone.utc)
    except Exception:
        expired = True
    if expired:
        raise invalid
    if not check_pw(code, rec["code_hash"]):
        await db[COLLECTION].update_one({"user_id": user["id"]}, {"$inc": {"attempts": 1}})
        raise invalid
    await db[COLLECTION].delete_one({"user_id": user["id"]})
    await clear_sends(db, LOGIN_SEND_KIND if login else SEND_KIND, (user.get("email") or "").lower())


async def mark_verified(db, user: dict) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"email_verified": True, "email_verified_at": now}},
    )
    return {**user, "email_verified": True, "email_verified_at": now}


async def mark_firebase_verified(firebase_uid: Optional[str], project_id: str) -> bool:
    """Best effort: also tick "email verified" on the Firebase user, using the
    server's Firebase service account (FIREBASE_SERVICE_ACCOUNT_JSON, the same
    key push uses). Never blocks the sign-up when it fails."""
    if not firebase_uid or not project_id:
        return False
    try:
        from push import _service_account_info
        info = _service_account_info()
        if not info:
            return False
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request
        import asyncio
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/identitytoolkit"])
        await asyncio.to_thread(creds.refresh, Request())
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(
                f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:update",
                headers={"Authorization": f"Bearer {creds.token}"},
                json={"localId": firebase_uid, "emailVerified": True},
            )
        if r.status_code >= 400:
            logger.warning("[email_code] Firebase emailVerified update failed: %s", r.status_code)
            return False
        return True
    except Exception as e:  # pragma: no cover - network / credentials
        logger.warning("[email_code] Firebase emailVerified update error: %s", type(e).__name__)
        return False
