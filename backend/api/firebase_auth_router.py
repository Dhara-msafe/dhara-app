"""Firebase sign-in bridge.

The app signs the user in with Firebase Authentication (email + password now,
Google later), then sends the Firebase ID token here. We verify the token with
Google's public keys, find or create the DHARA user by email, and return the
SAME DHARA session token every other login route returns.

Why a bridge instead of replacing sessions: everything after login — guest
mode, "log out everywhere" (token_version), account deletion, Pro status —
keeps working unchanged, because the rest of the backend still sees an
ordinary DHARA session.

Off by default. It only works when FIREBASE_PROJECT_ID is set; with it unset
the route answers 503 and nothing else in the app changes.

No secret is needed: ID tokens are checked against Google's public keys, and
the project id is not confidential.
"""
import os
import re
import time
import uuid
import logging
from datetime import datetime, timezone
from typing import Optional

import jwt
from fastapi import APIRouter, HTTPException, Header
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from dependencies import db, make_token, public_user
from config.settings import JWT_SECRET, JWT_ALG
from corpus_db import STATE_CODE_TO_JURISDICTION
from legal import TERMS_VERSION
from services.invite_linker import link_pending_invites
from services import email_code
from services.dhara_id import ensure_dhara_id
from services.referrals import attach_referral
from services.profile_fields import clean_dob, clean_gender

logger = logging.getLogger("dhara.firebase_auth")
router = APIRouter()

FIREBASE_PROJECT_ID = os.environ.get("FIREBASE_PROJECT_ID", "").strip()

VERIFY_FIRST_MSG = (
    "Please verify your email address first. Open the verification link we "
    "sent to your inbox, then sign in again."
)


class FirebaseSignInIn(BaseModel):
    id_token: str = Field(min_length=20, max_length=8192)
    # Only used when this call creates the DHARA account (first sign-in).
    name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=20)
    gender: Optional[str] = None   # 12 Dec 2026: asked on the Create account form
    dob: Optional[str] = None      # YYYY-MM-DD, must be 18+
    state: Optional[str] = None
    terms_accepted: bool = False
    referral_code: Optional[str] = Field(None, max_length=24)  # someone's Dhara ID
    terms_version: str = TERMS_VERSION
    # The language picked on the first screen, so the code email is in it too.
    language: Optional[str] = Field(None, max_length=16)


class AuthOut(BaseModel):
    token: str
    user: dict
    is_new: bool = False


def clean_language(code: Optional[str]) -> str:
    """A language code like the ones the app sends ("hi", "mni"), else English."""
    code = (code or "").strip().lower()
    return code if re.fullmatch(r"[a-z]{2,3}", code) else "en"


def firebase_enabled() -> bool:
    return bool(FIREBASE_PROJECT_ID)


def _verify_sync(token: str) -> dict:
    """Blocking verification against Google's public keys."""
    from google.oauth2 import id_token as google_id_token
    from google.auth.transport import requests as google_requests

    claims = google_id_token.verify_firebase_token(
        token, google_requests.Request(), audience=FIREBASE_PROJECT_ID
    )
    if not claims:
        raise ValueError("empty claims")
    if claims.get("iss") != f"https://securetoken.google.com/{FIREBASE_PROJECT_ID}":
        raise ValueError("wrong issuer")
    if not claims.get("sub"):
        raise ValueError("no subject")
    return claims


def link_decision(existing: Optional[dict], claims: dict, session_proved: bool = False) -> str:
    """Decide what a verified Firebase sign-in may do. Pure function.

    Returns one of:
      "create"       — no DHARA account has this email; make one.
      "login"        — the DHARA account is already linked to this Firebase user.
      "link"         — same email, and ownership is proven: either Firebase has
                       VERIFIED the email, or the caller is already signed in to
                       this very DHARA account (session_proved).
      "verify_first" — same email but nothing proves ownership. Refuse:
                       otherwise anyone could register someone else's email in
                       Firebase and walk into that person's existing account.
      "mismatch"     — the DHARA account is linked to a DIFFERENT Firebase user.
    """
    if not existing:
        return "create"
    linked_uid = existing.get("firebase_uid")
    if linked_uid:
        return "login" if linked_uid == claims.get("sub") else "mismatch"
    if claims.get("email_verified") is True or session_proved is True:
        return "link"
    return "verify_first"


def session_proves(authorization: Optional[str], existing: Optional[dict]) -> bool:
    """True only when the request carries a valid, current DHARA session for
    exactly this account (used right after an original-style sign-in, when the
    password has just been checked by DHARA itself)."""
    if not authorization or not existing:
        return False
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        return False
    try:
        payload = jwt.decode(parts[1].strip(), JWT_SECRET, algorithms=[JWT_ALG])
    except Exception:
        return False
    if payload.get("sub") != existing.get("id"):
        return False
    return int(payload.get("tv", 0)) == int(existing.get("token_version", 0) or 0)


REAUTH_MAX_AGE_SECONDS = 300


def reauth_ok(claims: dict, user: dict, now_ts: Optional[float] = None) -> bool:
    """Pure check: the token belongs to this account's Firebase user and the
    password was entered within the last few minutes."""
    linked = user.get("firebase_uid")
    if not linked or claims.get("sub") != linked:
        return False
    try:
        auth_time = float(claims.get("auth_time"))
    except (TypeError, ValueError):
        return False
    now_ts = time.time() if now_ts is None else now_ts
    return 0 <= now_ts - auth_time <= REAUTH_MAX_AGE_SECONDS


async def verify_recent_reauth(id_token: str, user: dict) -> bool:
    """Used before an irreversible action (account deletion)."""
    if not firebase_enabled():
        return False
    try:
        claims = await run_in_threadpool(_verify_sync, id_token)
    except Exception as e:
        logger.info("firebase reauth token rejected: %s", type(e).__name__)
        return False
    return reauth_ok(claims, user)


@router.post("/auth/firebase", response_model=AuthOut)
async def firebase_sign_in(body: FirebaseSignInIn, authorization: Optional[str] = Header(default=None)):
    if not firebase_enabled():
        raise HTTPException(503, "Firebase sign-in is not configured")

    try:
        claims = await run_in_threadpool(_verify_sync, body.id_token)
    except Exception as e:  # invalid, expired, wrong project, network
        logger.info("firebase token rejected: %s", type(e).__name__)
        raise HTTPException(401, "Sign-in could not be verified. Please sign in again.")

    return await session_from_claims(claims, body, authorization, source="firebase")


async def session_from_claims(claims: dict, body: FirebaseSignInIn,
                              authorization: Optional[str] = None,
                              source: str = "firebase") -> dict:
    """Find, link or create the DHARA account for verified Firebase claims and
    return {token, user, is_new}. Shared by email sign-in and Google sign-in."""
    email = (claims.get("email") or "").lower().strip()
    if not email:
        raise HTTPException(401, "Your sign-in did not include an email address")

    fb_uid = claims["sub"]
    provider = (claims.get("firebase") or {}).get("sign_in_provider") or "firebase"
    now = datetime.now(timezone.utc).isoformat()

    existing = await db.users.find_one({"email": email}, {"_id": 0})
    decision = link_decision(existing, claims, session_proves(authorization, existing))

    if decision == "verify_first":
        raise HTTPException(403, VERIFY_FIRST_MSG)
    if decision == "mismatch":
        logger.warning("firebase uid mismatch for an existing account")
        raise HTTPException(401, "Sign-in could not be verified. Please sign in again.")

    if decision in ("login", "link"):
        user = existing
        if email_code.needs_code(user):
            if claims.get("email_verified") is True:
                # Google (or Firebase) has proven the address: no code needed.
                user = await email_code.mark_verified(db, user)
                await link_pending_invites(db, user["id"], user.get("phone", ""), email)
            else:
                raise await email_code.ask_for_code(db, user)
        if decision == "link":
            await db.users.update_one(
                {"id": user["id"]},
                {"$set": {"firebase_uid": fb_uid, "firebase_linked_at": now}},
            )
            user = {**user, "firebase_uid": fb_uid}
        # 30 Dec 2026 (Callistus): a password sign-in also needs the code sent
        # to the email. Google has already checked the person. A caller who
        # holds this account's session has just entered the code (/auth/login).
        if (provider != "google.com" and email_code.login_code_needed(user)
                and not session_proves(authorization, existing)):
            raise await email_code.ask_for_code(db, user)
        # 30-day cool-off: signing in cancels a pending account deletion.
        from account_deletion import cancel_deletion_if_pending
        user, restored = await cancel_deletion_if_pending(db, user)
        out = public_user(user)
        if restored:
            out["account_restored"] = True
        return {
            "token": make_token(user["id"], user.get("token_version", 0)),
            "user": out,
            "is_new": False,
        }

    # decision == "create"
    if not body.terms_accepted:
        raise HTTPException(400, "You must accept the Terms & Conditions to register")
    gender = clean_gender(body.gender)
    dob = clean_dob(body.dob)
    name = (body.name or claims.get("name") or email.split("@")[0]).strip() or "User"
    uid = str(uuid.uuid4())
    doc = {
        "id": uid,
        "email": email,
        "name": name,
        "phone": (body.phone or "").strip(),
        "language": clean_language(getattr(body, "language", None)),
        "is_pro": False,
        "pro_since": None,
        "pro_samples_used": 0,
        "is_grandfathered": True,
        "state_jurisdiction": STATE_CODE_TO_JURISDICTION.get((body.state or "").upper(), ""),
        "terms_accepted": True,
        "terms_version": body.terms_version,
        "terms_accepted_at": now,
        "auth_provider": provider,
        "firebase_uid": fb_uid,
        "firebase_linked_at": now,
        "created_at": now,
    }
    if gender:
        doc["gender"] = gender
    if dob:
        doc["dob"] = dob
    # Dec 2026: a new email + password account must confirm its email with a
    # 6-digit code before it gets a session (see services/email_code.py).
    code_step = claims.get("email_verified") is not True and email_code.code_check_enabled()
    if code_step:
        doc["email_verified"] = False
    elif claims.get("email_verified") is True:
        doc["email_verified"] = True
        doc["email_verified_at"] = now
    await attach_referral(db, doc, getattr(body, "referral_code", None))
    from pymongo.errors import DuplicateKeyError
    try:
        await db.users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "Please sign in again.")
    await db.terms_acknowledgements.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": uid,
        "email": email,
        "name": name,
        "phone": doc["phone"],
        "terms_version": body.terms_version,
        "accepted_at": now,
        "source": source,
    })
    doc.pop("_id", None)
    await ensure_dhara_id(db, doc)
    if code_step:
        # Trusted-circle invites are linked only after the code proves the
        # email, so nobody can collect invites meant for someone else's address.
        sent, why = await email_code.send_code(db, doc)
        raise HTTPException(403, email_code.required_detail(email, sent=sent, message=why))
    await link_pending_invites(db, uid, doc["phone"], email)
    return {"token": make_token(uid), "user": public_user(doc), "is_new": True}


# ── 6-digit email code (new accounts) ────────────────────────────────────────

class EmailCodeVerifyIn(BaseModel):
    id_token: str = Field(min_length=20, max_length=8192)
    code: str = Field(min_length=1, max_length=12)


class EmailCodeResendIn(BaseModel):
    id_token: str = Field(min_length=20, max_length=8192)


async def _user_for_token(id_token: str) -> dict:
    ticket = email_code.read_ticket(id_token)
    if ticket:
        user = await db.users.find_one({"id": ticket["sub"]}, {"_id": 0})
        if not user or int(user.get("token_version", 0) or 0) != ticket.get("tv"):
            raise HTTPException(401, "Please sign in again with your email and password.")
        return user
    if not firebase_enabled():
        raise HTTPException(503, "Firebase sign-in is not configured")
    try:
        claims = await run_in_threadpool(_verify_sync, id_token)
    except Exception as e:
        logger.info("firebase token rejected (email code): %s", type(e).__name__)
        raise HTTPException(401, "Your sign-up has timed out. Please sign in again with your email and password.")
    user = await db.users.find_one({"firebase_uid": claims["sub"]}, {"_id": 0})
    if not user:
        raise HTTPException(401, "Please sign in again with your email and password.")
    return user


@router.post("/auth/email-code/verify", response_model=AuthOut)
async def verify_email_code(body: EmailCodeVerifyIn):
    user = await _user_for_token(body.id_token)
    new_account = email_code.needs_code(user)
    if new_account:
        await email_code.check_code(db, user, body.code)
        user = await email_code.mark_verified(db, user)
        await link_pending_invites(db, user["id"], user.get("phone", ""), user["email"])
        await email_code.mark_firebase_verified(user.get("firebase_uid"), FIREBASE_PROJECT_ID)
        logger.info("[email_code] email confirmed for user %s", user["id"])
    elif email_code.login_code_needed(user):
        await email_code.check_code(db, user, body.code, login=True)
    # 30-day cool-off: signing in cancels a pending account deletion.
    from account_deletion import cancel_deletion_if_pending
    user, restored = await cancel_deletion_if_pending(db, user)
    out = public_user(user)
    if restored:
        out["account_restored"] = True
    return {
        "token": make_token(user["id"], user.get("token_version", 0)),
        "user": out,
        "is_new": new_account,
    }


@router.post("/auth/email-code/resend")
async def resend_email_code(body: EmailCodeResendIn):
    user = await _user_for_token(body.id_token)
    login = not email_code.needs_code(user)
    if login and not email_code.login_code_needed(user):
        return {"sent": False, "already_verified": True}
    sent, why = await email_code.send_code(db, user, login=login)
    if not sent:
        raise HTTPException(429, why or "Please wait a moment before asking for another code.")
    return {
        "sent": True,
        "email_hint": email_code.email_hint(user["email"]),
        "resend_after_seconds": email_code.RESEND_AFTER_SECONDS,
    }
