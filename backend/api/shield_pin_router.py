"""Women's Shield PIN (16 Dec 2026).

A 4-digit PIN, one per account, asked before the Women's Shield opens.
Forgotten? A 6-digit code goes to the account's email AND WhatsApp
(SMS is off), then she chooses a new PIN. Nothing else is touched.

Mounted under /api/shield-pin. Every endpoint is for the signed-in owner.

Collections
  shield_pins       {user_id, pin_hash, failed, lockout_level, lockout_until, created_at, updated_at}
  shield_pin_codes  {user_id, code_hash, expires_at, attempts, reset_token_hash, reset_expires_at}

The PIN and codes are stored as bcrypt hashes (dependencies.hash_pw), never
in plain text. The SOS / Emergency screens never ask for this PIN (app side).
"""
from __future__ import annotations

import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from dependencies import db, current_user, hash_pw, check_pw
from services.send_limit import check_and_record_send, clear_sends

logger = logging.getLogger("shield_pin")
router = APIRouter(prefix="/shield-pin")

PIN_RE = re.compile(r"^\d{4}$")
MAX_WRONG_BEFORE_WAIT = 5
BASE_WAIT = timedelta(seconds=30)          # 30 s, then 60 s, 120 s ... (capped)
MAX_WAIT = timedelta(minutes=30)
CODE_TTL = timedelta(minutes=10)
CODE_MAX_ATTEMPTS = 5
RESET_TOKEN_TTL = timedelta(minutes=10)
SEND_MAX = 5
SEND_WINDOW = timedelta(hours=1)
SEND_MIN_GAP = timedelta(seconds=60)
WHATSAPP_TEMPLATE = "dhara_pin_code"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(raw) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(str(raw))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def _clean_pin(pin: str) -> str:
    pin = (pin or "").strip()
    if not PIN_RE.match(pin):
        raise HTTPException(400, {"code": "bad_pin", "message": "Use exactly 4 digits."})
    return pin


def _email_hint(email: str) -> str:
    local, _, domain = (email or "").partition("@")
    if not local or not domain:
        return ""
    return f"{local[0]}{'•' * 5}@{domain}"


def _phone_hint(phone: str) -> str:
    from services.whatsapp import to_e164
    e164 = to_e164(phone)
    if not e164:
        return ""
    return f"{e164[:3]} ••••• •{e164[-4:]}"


def _wait_left(rec: dict) -> int:
    until = _parse(rec.get("lockout_until"))
    if not until:
        return 0
    left = (until - _now()).total_seconds()
    return int(left) + 1 if left > 0 else 0


# ── Emails ───────────────────────────────────────────────────────────────────

def _code_email(name: str, code: str, minutes: int) -> tuple[str, str]:
    # Plain subject: nothing about safety, in case someone else sees her inbox.
    from mailer import _shell
    subject = "Your DHARA code"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "use this code to reset your PIN in the DHARA app.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#12203A;'
        'background:#F3EFE7;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
        f'<tr><td style="font-size:14px;line-height:21px;color:#4A5568">It works for {minutes} '
        "minutes and can be used once. If you didn't ask for it, you can ignore this email. "
        "Your PIN stays the same.</td></tr>"
    )
    return subject, _shell(inner)


def _changed_email(name: str) -> tuple[str, str]:
    from mailer import _shell
    subject = "Your DHARA PIN was changed"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "your PIN in the DHARA app was just changed.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "If this wasn't you, open DHARA now and reset your PIN with a code.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


async def _send_changed_email(user: dict) -> None:
    email = user.get("email") or ""
    if not email or user.get("is_guest"):
        return
    try:
        from mailer import send_email
        subject, html = _changed_email(user.get("name") or "")
        await send_email(to=email, subject=subject, html=html)
    except Exception as e:   # a notice email must never undo the change
        logger.warning("[shield_pin] changed email not sent: %s", type(e).__name__)


async def _save_pin(user_id: str, pin: str) -> None:
    now = _now().isoformat()
    await db.shield_pins.update_one(
        {"user_id": user_id},
        {"$set": {"user_id": user_id, "pin_hash": hash_pw(pin), "failed": 0,
                  "lockout_level": 0, "lockout_until": None, "updated_at": now},
         "$setOnInsert": {"created_at": now}},
        upsert=True,
    )


# ── Models ───────────────────────────────────────────────────────────────────

class PinIn(BaseModel):
    pin: str


class ChangeIn(BaseModel):
    current_pin: str
    new_pin: str


class CodeIn(BaseModel):
    code: str


class ResetCompleteIn(BaseModel):
    reset_token: str
    new_pin: str


# ── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/status")
async def status(user: dict = Depends(current_user)):
    rec = await db.shield_pins.find_one({"user_id": user["id"]}, {"_id": 0})
    return {
        "has_pin": bool(rec and rec.get("pin_hash")),
        "wait_seconds": _wait_left(rec) if rec else 0,
        "email_hint": _email_hint(user.get("email") or ""),
        "whatsapp_hint": _phone_hint(user.get("phone") or ""),
    }


@router.post("/set")
async def set_pin(body: PinIn, user: dict = Depends(current_user)):
    """First time only. A PIN that already exists is changed with /change or
    reset with a code, never overwritten here."""
    pin = _clean_pin(body.pin)
    rec = await db.shield_pins.find_one({"user_id": user["id"]}, {"_id": 0, "pin_hash": 1})
    if rec and rec.get("pin_hash"):
        raise HTTPException(409, {"code": "pin_exists", "message": "A PIN is already set."})
    await _save_pin(user["id"], pin)
    return {"ok": True}


@router.post("/verify")
async def verify(body: PinIn, user: dict = Depends(current_user)):
    pin = (body.pin or "").strip()
    rec = await db.shield_pins.find_one({"user_id": user["id"]}, {"_id": 0})
    if not rec or not rec.get("pin_hash"):
        raise HTTPException(404, {"code": "no_pin", "message": "No PIN is set yet."})
    wait = _wait_left(rec)
    if wait:
        raise HTTPException(429, {"code": "wait", "wait_seconds": wait,
                                  "message": f"Too many tries. Wait {wait} seconds."})
    if PIN_RE.match(pin) and check_pw(pin, rec["pin_hash"]):
        await db.shield_pins.update_one(
            {"user_id": user["id"]},
            {"$set": {"failed": 0, "lockout_level": 0, "lockout_until": None}},
        )
        return {"ok": True}
    failed = int(rec.get("failed") or 0) + 1
    upd: dict = {"failed": failed}
    if failed >= MAX_WRONG_BEFORE_WAIT:
        level = int(rec.get("lockout_level") or 0)
        wait_for = min(BASE_WAIT * (2 ** level), MAX_WAIT)
        upd.update({"failed": 0, "lockout_level": level + 1,
                    "lockout_until": (_now() + wait_for).isoformat()})
        await db.shield_pins.update_one({"user_id": user["id"]}, {"$set": upd})
        secs = int(wait_for.total_seconds())
        raise HTTPException(429, {"code": "wait", "wait_seconds": secs,
                                  "message": f"Too many tries. Wait {secs} seconds."})
    await db.shield_pins.update_one({"user_id": user["id"]}, {"$set": upd})
    raise HTTPException(400, {"code": "wrong_pin", "tries_left": MAX_WRONG_BEFORE_WAIT - failed,
                              "message": "That PIN isn't right."})


@router.post("/change")
async def change(body: ChangeIn, user: dict = Depends(current_user)):
    await verify(PinIn(pin=body.current_pin), user)   # same tries / waiting rules
    pin = _clean_pin(body.new_pin)
    await _save_pin(user["id"], pin)
    await _send_changed_email(user)
    return {"ok": True}


@router.post("/reset/request")
async def reset_request(user: dict = Depends(current_user)):
    """Send one 6-digit code to the account's email and WhatsApp number."""
    email = (user.get("email") or "").strip()
    phone = user.get("phone") or ""
    if user.get("is_guest") or (not email and not phone):
        raise HTTPException(400, {"code": "no_contact",
                                  "message": "Add an email or WhatsApp number in Me › Edit profile first."})
    blocked = await check_and_record_send(
        db, "shield_pin", user["id"], max_sends=SEND_MAX, window=SEND_WINDOW, min_gap=SEND_MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, {"code": "slow_down", "message": blocked})

    code = f"{secrets.randbelow(1_000_000):06d}"
    now = _now()
    await db.shield_pin_codes.update_one(
        {"user_id": user["id"]},
        {"$set": {"user_id": user["id"], "code_hash": hash_pw(code),
                  "expires_at": (now + CODE_TTL).isoformat(), "attempts": 0,
                  "reset_token_hash": None, "reset_expires_at": None,
                  "created_at": now.isoformat()}},
        upsert=True,
    )
    minutes = int(CODE_TTL.total_seconds() // 60)
    sent: dict = {"email": False, "whatsapp": False}
    if email:
        try:
            from mailer import send_email
            subject, html = _code_email(user.get("name") or "", code, minutes)
            await send_email(to=email, subject=subject, html=html)
            sent["email"] = True
        except Exception as e:
            logger.warning("[shield_pin] code email failed: %s", type(e).__name__)
    if phone:
        try:
            from services.whatsapp import send_template
            # Meta "Authentication" template: body {{1}} = code, Copy code
            # button takes the same code.
            res = await send_template(to_phone=phone, template=WHATSAPP_TEMPLATE,
                                      params=[code], button_params=[code],
                                      alert_type="shield_pin_code")
            sent["whatsapp"] = res.get("status") in ("sent", "simulated")
        except Exception as e:
            logger.warning("[shield_pin] code WhatsApp failed: %s", type(e).__name__)
    if not any(sent.values()):
        raise HTTPException(502, {"code": "not_sent",
                                  "message": "We couldn't send the code just now. Please try again."})
    return {"sent": True, "channels": sent, "expires_in_minutes": minutes,
            "email_hint": _email_hint(email), "whatsapp_hint": _phone_hint(phone)}


@router.post("/reset/verify")
async def reset_verify(body: CodeIn, user: dict = Depends(current_user)):
    rec = await db.shield_pin_codes.find_one({"user_id": user["id"]}, {"_id": 0})
    invalid = HTTPException(400, {"code": "bad_code",
                                  "message": "That code isn't right or has expired."})
    if not rec or not rec.get("code_hash"):
        raise invalid
    if int(rec.get("attempts") or 0) >= CODE_MAX_ATTEMPTS:
        raise HTTPException(429, {"code": "new_code",
                                  "message": "Too many wrong codes. Ask for a new one."})
    exp = _parse(rec.get("expires_at"))
    if not exp or exp < _now():
        raise invalid
    if not check_pw((body.code or "").strip(), rec["code_hash"]):
        await db.shield_pin_codes.update_one({"user_id": user["id"]}, {"$inc": {"attempts": 1}})
        raise invalid
    token = secrets.token_urlsafe(24)
    await db.shield_pin_codes.update_one(
        {"user_id": user["id"]},
        {"$set": {"code_hash": None, "reset_token_hash": hash_pw(token),
                  "reset_expires_at": (_now() + RESET_TOKEN_TTL).isoformat()}},
    )
    return {"ok": True, "reset_token": token}


@router.post("/reset/complete")
async def reset_complete(body: ResetCompleteIn, user: dict = Depends(current_user)):
    pin = _clean_pin(body.new_pin)
    rec = await db.shield_pin_codes.find_one({"user_id": user["id"]}, {"_id": 0})
    exp = _parse((rec or {}).get("reset_expires_at"))
    if (not rec or not rec.get("reset_token_hash") or not exp or exp < _now()
            or not check_pw(body.reset_token or "", rec["reset_token_hash"])):
        raise HTTPException(400, {"code": "start_again",
                                  "message": "Please ask for a new code and try again."})
    await _save_pin(user["id"], pin)
    await db.shield_pin_codes.delete_one({"user_id": user["id"]})
    await clear_sends(db, "shield_pin", user["id"])
    await _send_changed_email(user)
    return {"ok": True}
