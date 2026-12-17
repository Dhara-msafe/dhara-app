"""Evidence locker: forgot-PIN code (16 Dec 2026).

The locker PIN itself lives only on the phone (src/women/evidenceLock.ts),
and the files are encrypted with a key that does not come from the PIN. So a
forgotten PIN can be replaced once she proves the account is hers: a 6-digit
code goes to the account's email AND WhatsApp (SMS is off), she types it, and
the app lets her choose a new locker PIN. Nothing on the server stores or
checks the PIN.

Mounted under /api/locker-pin, signed-in owner only.

Collection
  locker_pin_codes  {user_id, code_hash, expires_at, attempts, created_at}
"""
from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from dependencies import db, current_user, hash_pw, check_pw
from services.send_limit import check_and_record_send, clear_sends

logger = logging.getLogger("locker_pin")
router = APIRouter(prefix="/locker-pin")

CODE_TTL = timedelta(minutes=10)
CODE_MAX_ATTEMPTS = 5
SEND_MAX = 5
SEND_WINDOW = timedelta(hours=1)
SEND_MIN_GAP = timedelta(seconds=60)
WHATSAPP_TEMPLATE = "dhara_pin_code"
SEND_KIND = "locker_pin"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(raw) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(str(raw))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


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


def _code_email(name: str, code: str, minutes: int) -> tuple[str, str]:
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


class CodeIn(BaseModel):
    code: str


@router.get("/reset/hints")
async def hints(user: dict = Depends(current_user)):
    """Where a code would go, masked, so the app can show it before sending."""
    return {"email_hint": _email_hint(user.get("email") or ""),
            "whatsapp_hint": _phone_hint(user.get("phone") or "")}


@router.post("/reset/request")
async def reset_request(user: dict = Depends(current_user)):
    email = (user.get("email") or "").strip()
    phone = user.get("phone") or ""
    if user.get("is_guest") or (not email and not phone):
        raise HTTPException(400, {"code": "no_contact",
                                  "message": "Add an email or WhatsApp number in Me › Edit profile first."})
    blocked = await check_and_record_send(
        db, SEND_KIND, user["id"], max_sends=SEND_MAX, window=SEND_WINDOW, min_gap=SEND_MIN_GAP,
    )
    if blocked:
        raise HTTPException(429, {"code": "slow_down", "message": blocked})

    code = f"{secrets.randbelow(1_000_000):06d}"
    now = _now()
    await db.locker_pin_codes.update_one(
        {"user_id": user["id"]},
        {"$set": {"user_id": user["id"], "code_hash": hash_pw(code),
                  "expires_at": (now + CODE_TTL).isoformat(), "attempts": 0,
                  "created_at": now.isoformat()}},
        upsert=True,
    )
    minutes = int(CODE_TTL.total_seconds() // 60)
    sent = {"email": False, "whatsapp": False}
    if email:
        try:
            from mailer import send_email
            subject, html = _code_email(user.get("name") or "", code, minutes)
            await send_email(to=email, subject=subject, html=html)
            sent["email"] = True
        except Exception as e:
            logger.warning("[locker_pin] code email failed: %s", type(e).__name__)
    if phone:
        try:
            from services.whatsapp import send_template
            res = await send_template(to_phone=phone, template=WHATSAPP_TEMPLATE,
                                      params=[code], button_params=[code],
                                      alert_type="locker_pin_code")
            sent["whatsapp"] = res.get("status") in ("sent", "simulated")
        except Exception as e:
            logger.warning("[locker_pin] code WhatsApp failed: %s", type(e).__name__)
    if not any(sent.values()):
        raise HTTPException(502, {"code": "not_sent",
                                  "message": "We couldn't send the code just now. Please try again."})
    return {"sent": True, "channels": sent, "expires_in_minutes": minutes,
            "email_hint": _email_hint(email), "whatsapp_hint": _phone_hint(phone)}


@router.post("/reset/verify")
async def reset_verify(body: CodeIn, user: dict = Depends(current_user)):
    """Right code -> {ok: true}; the app then lets her choose a new PIN.
    The code works once."""
    rec = await db.locker_pin_codes.find_one({"user_id": user["id"]}, {"_id": 0})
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
        await db.locker_pin_codes.update_one({"user_id": user["id"]}, {"$inc": {"attempts": 1}})
        raise invalid
    await db.locker_pin_codes.delete_one({"user_id": user["id"]})
    await clear_sends(db, SEND_KIND, user["id"])
    return {"ok": True}
