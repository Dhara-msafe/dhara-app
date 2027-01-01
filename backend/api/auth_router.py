"""Authentication, OTP, and account-management routes.

Extracted from server.py (Phase 1 Modularization).
Depends on: dependencies.py, config/settings.py
"""
import re
import uuid
import secrets
from pymongo.errors import DuplicateKeyError
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Header, Request
from pydantic import BaseModel, EmailStr, Field

from dependencies import db, current_user, hash_pw, check_pw, make_token, public_user, logger
from config.settings import (
    JWT_EXP_DAYS, FREE_DAILY_QUERIES, PRO_FREE_SAMPLES, DRAFTS_FREE,
    PRO_PLAN_ENABLED, UNLIMITED_FOR_OLD_APPS,
)
from corpus_db import STATE_CODE_TO_JURISDICTION
from legal import TERMS_VERSION
from states import is_valid_state, state_name
from services import email_code
from mailer import send_email, password_reset_otp_email, account_deletion_otp_email, email_configured
from account_deletion import hard_delete_user, schedule_deletion, cancel_deletion_if_pending
from push import unregister_device
from services.login_guard import (
    check_lock, register_failure, clear_attempts, lock_detail,
    normalize_email, client_ip,
)
from services.send_limit import check_and_record_send, clear_sends
from services.invite_linker import link_pending_invites
from services.dhara_id import ensure_dhara_id
from services.referrals import attach_referral

router = APIRouter()

# ── Pydantic models ───────────────────────────────────────────────────────────

from services.profile_fields import clean_dob, clean_gender


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)
    name: str = Field(min_length=1)
    phone: str = Field(min_length=6, max_length=20)
    state: Optional[str] = None
    # 12 Dec 2026: the Create account form also asks these (optional for
    # older app builds; the "complete your profile" step asks if missing).
    gender: Optional[str] = None
    dob: Optional[str] = None      # YYYY-MM-DD, must be 18+
    terms_accepted: bool
    referral_code: Optional[str] = Field(None, max_length=24)  # someone's Dhara ID
    terms_version: str = TERMS_VERSION

class LoginIn(BaseModel):
    email: EmailStr
    password: str
    # Sent by app versions that can show the emailed-code screen (30 Dec 2026).
    code_step: bool = False

class GuestStartIn(BaseModel):
    language: str = "en"
    # The app's age choice. Older app versions do not send it.
    age_confirmed_18: Optional[bool] = None

class ForgotPasswordIn(BaseModel):
    email: EmailStr

class ResetPasswordIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=10)
    new_password: str = Field(max_length=128)

# W1-J02 (12 Nov 2026): rule for every NEW password (sign-up and reset).
# Existing passwords keep working at login. Must match frontend/src/passwordRule.ts.
PASSWORD_RULE_MSG = ("Password must be at least 8 characters and include an "
                     "uppercase letter, a number and a symbol.")


def _password_problem(p: str) -> Optional[str]:
    if (len(p) < 8 or not re.search(r"[A-Z]", p) or not re.search(r"[0-9]", p)
            or not re.search(r"[^A-Za-z0-9]", p)):
        return PASSWORD_RULE_MSG
    return None

class DeleteAccountIn(BaseModel):
    # One of the two: the DHARA password (accounts made before Firebase), or a
    # fresh Firebase ID token from re-entering the password in the app.
    password: Optional[str] = None
    id_token: Optional[str] = Field(default=None, max_length=8192)

class RequestDeletionOTPIn(BaseModel):
    email: EmailStr

class VerifyDeletionOTPIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=10)

class AuthOut(BaseModel):
    token: str
    user: dict
    # True only when this call created the account (register, first Google
    # sign-in). The app then saves the language the person used during
    # onboarding to the new profile instead of the "en" default. Additive:
    # older app versions ignore it.
    is_new: bool = False

class AcceptTermsIn(BaseModel):
    terms_version: str = TERMS_VERSION

# ── OTP / rate-limit state ────────────────────────────────────────────────────
OTP_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
# B-21: the "how many codes per hour" counters below used to be
# _RESET_SENDS / _DELETE_SENDS, plain process-memory dicts — see
# services/send_limit.py's module docstring for why that undercounts across
# multiple workers and forgets everything on every restart. They're now kept
# in MongoDB (via check_and_record_send/clear_sends), shared and durable the
# same way B-16 already fixed the login-attempt counters.
_RESET_MAX_SENDS = 3
_RESET_SEND_WINDOW = timedelta(hours=1)
_RESET_MIN_GAP = timedelta(seconds=60)

# ── Routes ────────────────────────────────────────────────────────────────────
@router.post("/auth/register", response_model=AuthOut)
async def register(body: RegisterIn):
    if not body.terms_accepted:
        raise HTTPException(400, "You must accept the Terms & Conditions to register")
    if _password_problem(body.password):
        raise HTTPException(422, PASSWORD_RULE_MSG)
    gender = clean_gender(body.gender)
    dob = clean_dob(body.dob)
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        # Owner decision, 21 Dec 2026 (Callistus): say it plainly. The earlier
        # neutral wording (B-28, "Email or password is incorrect") confused
        # people who had simply forgotten they had an account. Trade-off he
        # accepted: the sign-up form now confirms that an email is registered.
        raise HTTPException(400, ACCOUNT_EXISTS_MSG)
    uid = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": uid,
        "email": body.email.lower(),
        "name": body.name,
        "phone": body.phone,
        "password_hash": hash_pw(body.password),
        "language": "en",
        "is_pro": False,
        "pro_since": None,
        "pro_samples_used": 0,
        "is_grandfathered": True,
        "state_jurisdiction": STATE_CODE_TO_JURISDICTION.get((body.state or "").upper(), ""),
        "terms_accepted": True,
        "terms_version": body.terms_version,
        "terms_accepted_at": now,
        "created_at": now,
    }
    if gender:
        doc["gender"] = gender
    if dob:
        doc["dob"] = dob
    await attach_referral(db, doc, body.referral_code)
    try:
        await db.users.insert_one(doc)
    except DuplicateKeyError:
        # Race path (two sign-ups for the same email at once): same clear
        # wording as the upfront check above.
        raise HTTPException(400, ACCOUNT_EXISTS_MSG)
    # Persist terms acknowledgement in a separate audit collection too
    await db.terms_acknowledgements.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": uid,
        "email": body.email.lower(),
        "name": body.name,
        "phone": body.phone,
        "terms_version": body.terms_version,
        "accepted_at": now,
        "source": "register",
    })
    await ensure_dhara_id(db, doc)
    # Link any pending Trusted Circle invites whose phone/email match the new account.
    await link_pending_invites(db, uid, body.phone, body.email.lower())
    return {"token": make_token(uid), "user": public_user(doc), "is_new": True}

# Sign-up with an email that already has an account (owner, 21 Dec 2026).
ACCOUNT_EXISTS_MSG = (
    "An account with this email already exists. Please sign in instead, "
    "or use Forgot password if you do not remember it."
)

INVALID_LOGIN_MSG = (
    "Email or password is incorrect. If you signed up with Google, "
    "use \"Continue with Google\" instead."
)


@router.post("/auth/login", response_model=AuthOut)
async def login(body: LoginIn, request: Request):
    # B-16 — login attempt protection. The lock is checked BEFORE any password
    # hashing, so a locked attacker burns no CPU. Counters live in MongoDB
    # (services/login_guard.py), never in process memory.
    email_key = normalize_email(body.email)
    ip = client_ip(request)

    wait = await check_lock(db, email_key, ip)
    if wait:
        raise HTTPException(429, lock_detail(wait), headers={"Retry-After": str(max(1, wait))})

    user = await db.users.find_one({"email": body.email.lower()})
    if not user or not check_pw(body.password, user.get("password_hash", "")):
        # Counted for unknown emails too — otherwise the attempt counter itself
        # would leak which addresses are registered. The 401 stays identical.
        wait = await register_failure(db, email_key, ip)
        if wait:
            raise HTTPException(429, lock_detail(wait), headers={"Retry-After": str(max(1, wait))})
        raise HTTPException(401, INVALID_LOGIN_MSG)

    await clear_attempts(db, email_key, ip)
    # The password alone no longer signs anyone in (services/email_code.py).
    if email_code.login_code_needed(user):
        if not body.code_step:
            raise HTTPException(403, "Please update the DHARA app to the newest version, then sign in again.")
        raise await email_code.ask_for_code(db, user, ticket=email_code.make_ticket(user))
    # 30-day cool-off: signing in cancels a pending account deletion.
    user, restored = await cancel_deletion_if_pending(db, user)
    out = public_user(user)
    if restored:
        out["account_restored"] = True
    return {"token": make_token(user["id"], user.get("token_version", 0)), "user": out}


# ---- Guest Mode: anonymous trial, no email/phone/password ----
# A guest is a real `users` document (is_guest=True) that mints a normal JWT
# via the SAME make_token()/current_user() used by everyone else — the core
# auth code path below is completely untouched. The 5-question quota and 24h
# expiry are enforced server-side in chat_router.chat_stream(), keyed off the
# fields written here. IP rate-limiting (reusing the existing usage_daily
# counter pattern) stops someone farming unlimited 5-question sessions by
# repeatedly refreshing the app.
GUEST_SESSION_HOURS = 24
GUEST_QUESTION_LIMIT = 5 if PRO_PLAN_ENABLED else UNLIMITED_FOR_OLD_APPS
GUEST_IP_DAILY_LIMIT = 15


@router.post("/auth/guest", response_model=AuthOut)
async def start_guest(body: GuestStartIn, request: Request):
    if body.age_confirmed_18 is False:
        raise HTTPException(403, {"code": "minor_blocked", "message": "Asking questions is only for people aged 18 or older."})
    # B-32: request.client.host is the SHARED in-cluster ingress address, so the
    # old counter was one bucket for every user of the app. Use the same real
    # client address as login protection; if it cannot be established, skip the
    # per-network throttle rather than lumping everyone together.
    ip = client_ip(request)
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    throttle = {}
    if ip:
        throttle = await db.usage_daily.find_one_and_update(
            {"scope": "guest_ip", "day": day, "ip": ip},
            {"$inc": {"count": 1}},
            upsert=True,
            return_document=True,
        )
    if int(throttle.get("count", 0)) > GUEST_IP_DAILY_LIMIT:
        raise HTTPException(
            429,
            "Too many guest sessions started from this network today. "
            "Please create a free account to continue.",
        )

    now = datetime.now(timezone.utc)
    uid = f"guest_{uuid.uuid4().hex[:16]}"
    doc = {
        "id": uid,
        "email": f"{uid}@guest.dhara.local",
        "name": "Guest",
        "phone": "",
        "password_hash": "",
        "language": (body.language or "en"),
        "is_pro": False,
        "pro_samples_used": 0,
        "drafts_used": 0,
        "is_grandfathered": False,
        "is_guest": True,
        "guest_created_at": now.isoformat(),
        "guest_expires_at": (now + timedelta(hours=GUEST_SESSION_HOURS)).isoformat(),
        "guest_question_count": 0,
        "guest_question_limit": GUEST_QUESTION_LIMIT,
        "terms_accepted": True,
        "terms_version": TERMS_VERSION,
        "terms_accepted_at": now.isoformat(),
        "created_at": now.isoformat(),
    }
    await db.users.insert_one(doc)
    out = public_user(doc)
    out["is_guest"] = True
    out["guest_question_count"] = 0
    out["guest_question_limit"] = GUEST_QUESTION_LIMIT
    out["guest_expires_at"] = doc["guest_expires_at"]
    return {"token": make_token(uid), "user": out}


# ---- Google Sign-In via Emergent OAuth ----
# Guard: prevent replaying the same session_id twice (deep links can fire twice on Android)

# ---- Password reset via emailed one-time code (OTP) ----
# The old flow accepted an email + registered phone number and immediately issued
# a JWT. Anyone who knew a user's email and mobile number could take the account
# over, so it was replaced: the code is delivered to the mailbox on the account,
# is hashed at rest, expires in 10 minutes, is single-use, and is rate limited.


@router.post("/auth/forgot-password")
async def forgot_password(body: ForgotPasswordIn):
    """Step 1 — email a 6-digit one-time code to the address on the account.

    Always returns the same generic response so the endpoint cannot be used to
    discover which email addresses are registered.
    """
    if not email_configured():
        raise HTTPException(503, "Password reset by email is not configured on this server.")

    email = body.email.lower().strip()
    now = datetime.now(timezone.utc)
    blocked = await check_and_record_send(
        db, "reset", email,
        max_sends=_RESET_MAX_SENDS, window=_RESET_SEND_WINDOW, min_gap=_RESET_MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, blocked)

    generic = {
        "sent": True,
        "message": "If that email is registered, we've sent a 6-digit code to it. It expires in 10 minutes.",
        "expires_in_minutes": OTP_TTL_MINUTES,
    }

    user = await db.users.find_one({"email": email})
    # The request was already counted by check_and_record_send() above,
    # either way, so a missing account cannot be probed cheaply.
    if not user:
        return generic

    code = f"{secrets.randbelow(1_000_000):06d}"
    await db.password_resets.update_one(
        {"email": email},
        {"$set": {
            "email": email,
            "user_id": user["id"],
            "code_hash": hash_pw(code),
            "expires_at": (now + timedelta(minutes=OTP_TTL_MINUTES)).isoformat(),
            "attempts": 0,
            "used": False,
            "created_at": now.isoformat(),
        }},
        upsert=True,
    )

    subject, html = password_reset_otp_email(
        name=user.get("name") or "", code=code, minutes=OTP_TTL_MINUTES
    )
    # Fail closed: if the mail cannot be delivered, the user must not be told to
    # go looking for a code that will never arrive.
    await send_email(to=email, subject=subject, html=html)
    logger.info(f"password reset code emailed to user {user['id']}")
    return generic


@router.post("/auth/reset-password", response_model=AuthOut)
async def reset_password(body: ResetPasswordIn, request: Request):
    """Step 2 — verify the emailed code, set the new password, sign the user in."""
    if _password_problem(body.new_password):
        raise HTTPException(422, PASSWORD_RULE_MSG)   # checked first: a weak password never uses up a code attempt
    email = body.email.lower().strip()
    now = datetime.now(timezone.utc)
    rec = await db.password_resets.find_one({"email": email})
    invalid = HTTPException(400, "That code is not valid or has expired. Please request a new one.")
    if not rec or rec.get("used"):
        raise invalid
    if rec.get("attempts", 0) >= OTP_MAX_ATTEMPTS:
        raise HTTPException(429, "Too many wrong codes. Please request a new one.")
    try:
        expired = datetime.fromisoformat(rec["expires_at"]) < now
    except Exception:
        expired = True
    if expired:
        await db.password_resets.delete_one({"email": email})
        raise invalid

    if not check_pw(body.code.strip(), rec["code_hash"]):
        await db.password_resets.update_one({"email": email}, {"$inc": {"attempts": 1}})
        raise invalid

    user = await db.users.find_one({"id": rec["user_id"]})
    if not user:
        raise invalid

    # B-20: bump token_version along with the password. A reset is the one
    # moment we know for certain someone other than the account's usual owner
    # may have been in control of it (that's why they're resetting the
    # password) -- so every token issued before this moment, including one
    # held by whoever locked the real owner out, stops working right away
    # instead of staying valid for the rest of its 30-day life.
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": hash_pw(body.new_password), "password_reset_at": now.isoformat()},
         "$inc": {"token_version": 1}},
    )
    await db.password_resets.delete_one({"email": email})
    await clear_sends(db, "reset", email)
    # B-34 / D-12 (17 Nov 2026): a lock refuses everyone, even the correct
    # password, until it expires -- but a successful reset proves the person
    # owns the email, so it clears the lock and the failure counts (account,
    # and this network's slow-down counter) instead of leaving them locked out
    # of the password they just set.
    await clear_attempts(db, normalize_email(email), client_ip(request))
    updated = await db.users.find_one({"id": user["id"]})
    updated, restored = await cancel_deletion_if_pending(db, updated)
    out = public_user(updated)
    if restored:
        out["account_restored"] = True
    return {"token": make_token(user["id"], updated.get("token_version", 0)), "user": out}

# ---- Account deletion (Google Play "Account deletion" requirement) ----
# Two paths, one shared underlying hard_delete_user() (see account_deletion.py)
# so they can never drift apart:
#   1. In-app (authenticated, Settings → Delete account) — re-auth by password.
#   2. Public web page, no login required (for users who already uninstalled
#      the app) — proves identity via emailed OTP instead of a session, same
#      pattern as /auth/forgot-password + /auth/reset-password.
# 17 Dec 2026 (Callistus): both paths now START A 30-DAY COOL-OFF instead of
# erasing at once (account_deletion.schedule_deletion). The person is signed
# out everywhere and emailed the date; signing in within 30 days cancels the
# deletion. After 30 days the hourly sweep (run_due_deletions) erases the
# account, every user-linked collection, stored files and the Firebase sign-in.


@router.post("/account/delete")
async def delete_account_in_app(body: DeleteAccountIn, user: dict = Depends(current_user)):
    """In-app path. Requires re-entering the account password as proof of
    intent — a bare button tap is not enough for an irreversible action.

    Firebase accounts have no DHARA password: the app re-checks the password
    with Firebase and sends the fresh ID token instead, so deletion needs no
    email at all."""
    if user.get("is_guest"):
        # A guest has no password or email to prove anything with and cannot
        # sign in again to undo it, so everything goes now, not after 30 days.
        await hard_delete_user(db, user["id"], keep_fir_grace=False)
        await db.consent_log.insert_one({
            "user_id": user["id"], "anon_id": None, "event": "withdrawal",
            "notice_version": user.get("terms_version", ""),
            "purposes": {"core": False, "analytics": False, "updates": False, "review": False},
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        return {"deleted": True}
    if body.id_token:
        from api.firebase_auth_router import verify_recent_reauth
        if not await verify_recent_reauth(body.id_token, user):
            raise HTTPException(401, "Incorrect password.")
    elif user.get("password_hash"):
        if not body.password or not check_pw(body.password, user["password_hash"]):
            raise HTTPException(401, "Incorrect password.")
    else:
        raise HTTPException(400, {
            "code": "use_email_code",
            "message": "Your account has no password. "
                       "Please confirm deletion with a code sent to your email.",
        })
    return await schedule_deletion(db, user, source="app")


@router.post("/account/under-18")
async def close_under_18_account(user: dict = Depends(current_user)):
    """The person said they are under 18 right after signing in (Google makes
    the account before the age is asked). Only an account with no date of birth
    can be closed here, so this is never a way round the password check of
    /account/delete. A new one (under a day old) is erased at once; an older one
    may hold real work, so it gets the normal 30 days."""
    if user.get("is_guest") or user.get("dob"):
        raise HTTPException(409, "This account can't be closed here.")
    try:
        new = datetime.now(timezone.utc) - datetime.fromisoformat(user["created_at"]) < timedelta(days=1)
    except (KeyError, TypeError, ValueError):
        new = False
    if not new:
        return await schedule_deletion(db, user, source="under_18")
    await hard_delete_user(db, user["id"], keep_fir_grace=False)
    try:
        await unregister_device(user["id"])
    except Exception:
        pass
    return {"deleted": True}


@router.post("/account-deletion/request-otp")
async def request_deletion_otp(body: RequestDeletionOTPIn):
    """Public web page, step 1 — email a 6-digit one-time code. Always
    returns the same generic response so the endpoint cannot be used to
    discover which email addresses are registered."""
    if not email_configured():
        raise HTTPException(503, "Account deletion by email is not configured on this server.")

    email = body.email.lower().strip()
    now = datetime.now(timezone.utc)
    blocked = await check_and_record_send(
        db, "delete", email,
        max_sends=_RESET_MAX_SENDS, window=_RESET_SEND_WINDOW, min_gap=_RESET_MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, blocked)

    generic = {
        "sent": True,
        "message": "If that email is registered, we've sent a 6-digit code to it. It expires in 10 minutes.",
        "expires_in_minutes": OTP_TTL_MINUTES,
    }

    user = await db.users.find_one({"email": email})
    if not user:
        return generic

    code = f"{secrets.randbelow(1_000_000):06d}"
    await db.account_deletion_otps.update_one(
        {"email": email},
        {"$set": {
            "email": email,
            "user_id": user["id"],
            "code_hash": hash_pw(code),
            "expires_at": (now + timedelta(minutes=OTP_TTL_MINUTES)).isoformat(),
            "attempts": 0,
            "used": False,
            "created_at": now.isoformat(),
        }},
        upsert=True,
    )

    subject, html = account_deletion_otp_email(name=user.get("name") or "", code=code, minutes=OTP_TTL_MINUTES)
    await send_email(to=email, subject=subject, html=html)
    logger.info(f"account deletion code emailed to user {user['id']}")
    return generic


@router.post("/account-deletion/verify")
async def verify_deletion_otp(body: VerifyDeletionOTPIn):
    """Public web page, step 2 — verify the emailed code and permanently
    delete the account. No login required; mailbox ownership IS the proof
    of identity for this one irreversible action."""
    email = body.email.lower().strip()
    now = datetime.now(timezone.utc)
    rec = await db.account_deletion_otps.find_one({"email": email})
    invalid = HTTPException(400, "That code is not valid or has expired. Please request a new one.")
    if not rec or rec.get("used"):
        raise invalid
    if rec.get("attempts", 0) >= OTP_MAX_ATTEMPTS:
        raise HTTPException(429, "Too many wrong codes. Please request a new one.")
    try:
        expired = datetime.fromisoformat(rec["expires_at"]) < now
    except Exception:
        expired = True
    if expired:
        await db.account_deletion_otps.delete_one({"email": email})
        raise invalid

    if not check_pw(body.code.strip(), rec["code_hash"]):
        await db.account_deletion_otps.update_one({"email": email}, {"$inc": {"attempts": 1}})
        raise invalid

    user_id = rec["user_id"]
    await db.account_deletion_otps.delete_one({"email": email})
    await clear_sends(db, "delete", email)
    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        raise invalid
    out = await schedule_deletion(db, user, source="web")
    out["message"] = (f"Your Dhara account will be permanently deleted on {out['delete_on_text']}. "
                      "Sign in before then if you change your mind.")
    return out

# B-20: the server previously had no way to end a session it had already
# issued -- a signed, unexpired JWT kept working for the rest of its 30-day
# life no matter what. This gives it one: bump the user's token_version, and
# every token minted before this call (on this phone, any other phone, a
# stolen copy, anything) fails current_user()'s "tv" check on its very next
# request. The caller's OWN session ends too -- by design, this is a hard
# "sign out everywhere", not a "sign out everyone else" -- so the frontend
# must treat a 200 here exactly like a local logout (clear the stored token).
@router.post("/auth/logout-everywhere")
async def logout_everywhere(user: dict = Depends(current_user)):
    await db.users.update_one({"id": user["id"]}, {"$inc": {"token_version": 1}})
    return {"ok": True}


@router.get("/auth/me")
async def me(user: dict = Depends(current_user)):
    out = public_user(user)
    out["is_guest"] = bool(user.get("is_guest"))
    if out["is_guest"]:
        if PRO_PLAN_ENABLED:
            out["guest_question_count"] = int(user.get("guest_question_count", 0))
            out["guest_question_limit"] = int(user.get("guest_question_limit", GUEST_QUESTION_LIMIT))
        else:
            # No question limit. Older phone apps block by these two numbers.
            out["guest_question_count"] = 0
            out["guest_question_limit"] = GUEST_QUESTION_LIMIT
        out["guest_expires_at"] = user.get("guest_expires_at")
    # Today's LLM allowance. Free users share ONE 30-query/day bucket across
    # both text and voice — voice is an accessibility floor, not a premium
    # feature. Pro users are unlimited (no per-user cap).
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    is_pro = bool(out["is_pro"])
    if is_pro:
        # Unlimited — surface None so UI knows to hide the meter
        out["daily_queries_cap"] = None
        out["daily_queries_left"] = None
        # Backward-compat fields (some older clients may still read these)
        out["daily_questions_cap"] = None
        out["daily_questions_left"] = None
        out["daily_voice_cap"] = None
        out["daily_voice_left"] = None
    else:
        if PRO_PLAN_ENABLED:
            cap = FREE_DAILY_QUERIES
            q_doc = await db.usage_daily.find_one({"scope": "user", "user_id": user["id"], "day": day, "kind": "query"})
            used = int((q_doc or {}).get("count", 0))
            left = max(0, cap - used)
        else:
            # The app no longer shows a count. Older phone apps still do, and
            # would show "- / 30" if these were empty.
            cap = left = UNLIMITED_FOR_OLD_APPS
        out["daily_queries_cap"] = cap
        out["daily_queries_left"] = left
        # Backward-compat fields kept so older clients don't break
        out["daily_questions_cap"] = cap
        out["daily_questions_left"] = left
        out["daily_voice_cap"] = cap
        out["daily_voice_left"] = left
    return out

@router.patch("/auth/language")
async def update_language(payload: dict, user: dict = Depends(current_user)):
    lang = payload.get("language", "en")
    await db.users.update_one({"id": user["id"]}, {"$set": {"language": lang}})
    return {"ok": True, "language": lang}

@router.patch("/auth/state")
async def update_state(payload: dict, user: dict = Depends(current_user)):
    """Set the user's state / UT so state-specific rules (rent, liquor, traffic
    compounding, stamp duty) can be served alongside the central law."""
    code = (payload.get("state") or "").upper()
    if code and not is_valid_state(code):
        raise HTTPException(400, "Unknown state code")
    await db.users.update_one({"id": user["id"]}, {"$set": {"state": code or None}})
    return {"ok": True, "state": code or None, "state_name": state_name(code)}

@router.post("/auth/accept-terms")
async def accept_terms(body: AcceptTermsIn, user: dict = Depends(current_user)):
    now = datetime.now(timezone.utc).isoformat()
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"terms_accepted": True, "terms_version": body.terms_version, "legal_terms_version": body.terms_version, "terms_accepted_at": now}},
    )
    await db.terms_acknowledgements.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "email": user["email"],
        "name": user.get("name"),
        "phone": user.get("phone"),
        "terms_version": body.terms_version,
        "accepted_at": now,
        "source": "in_app",
    })
    return {"ok": True, "terms_version": body.terms_version, "accepted_at": now}