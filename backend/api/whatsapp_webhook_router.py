"""WhatsApp delivery reports from Meta (Dec 2026).

Meta accepts a template message at once, then tells us later — only by
webhook — whether it was delivered, read or failed, and why. Without this a
failed alert looks exactly like a delivered one.

  GET  /api/whatsapp/webhook  Meta's one-time check when the callback URL is
                              saved (hub.verify_token must equal
                              WHATSAPP_VERIFY_TOKEN).
  POST /api/whatsapp/webhook  status updates and incoming replies.

Every status update is stored on the whatsapp_messages record with the same
Meta message id (wamid), and a failure is logged with Meta's error code and
title so it shows in the Railway logs. A reply of STOP from a trusted person
turns off WhatsApp for every link with that number.

When WHATSAPP_APP_SECRET is set, each POST must carry Meta's
X-Hub-Signature-256 or it is refused.
"""
from __future__ import annotations

import hashlib
import hmac
import os
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse

from dependencies import db, logger

router = APIRouter()

STOP_WORDS = {"stop", "unsubscribe", "stop all", "band karo", "बंद"}


def _verify_token() -> str:
    return (os.environ.get("WHATSAPP_VERIFY_TOKEN") or "").strip()


def _app_secret() -> str:
    return (os.environ.get("WHATSAPP_APP_SECRET") or "").strip()


def signature_ok(body: bytes, header: str | None) -> bool:
    secret = _app_secret()
    if not secret:
        return True                      # not configured: accept (logged at startup of each call)
    if not header or not header.startswith("sha256="):
        return False
    want = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, header.split("=", 1)[1])


@router.get("/whatsapp/webhook", include_in_schema=False)
async def verify(request: Request):
    q = request.query_params
    token = _verify_token()
    if q.get("hub.mode") == "subscribe" and token and q.get("hub.verify_token") == token:
        return PlainTextResponse(q.get("hub.challenge") or "")
    raise HTTPException(403, "verification failed")


async def _apply_status(st: dict) -> None:
    from services.whatsapp import mask
    wamid = st.get("id")
    status = st.get("status")            # sent | delivered | read | failed
    errors = st.get("errors") or []
    err = errors[0] if errors else {}
    now = datetime.now(timezone.utc).isoformat()
    update = {"delivery_status": status, f"{status}_at": now}
    if err:
        update.update({
            "error_code": err.get("code"),
            "error_title": (err.get("title") or "")[:200],
            "error_detail": ((err.get("error_data") or {}).get("details") or err.get("message") or "")[:300],
        })
    pricing = st.get("pricing") or {}
    if pricing:
        update["pricing_category"] = pricing.get("category")
        update["billable"] = pricing.get("billable")
    if wamid:
        await db.whatsapp_messages.update_one({"wamid": wamid}, {"$set": update})
    to = mask("+" + st["recipient_id"]) if st.get("recipient_id") else "-"
    if status == "failed":
        logger.warning("[whatsapp] delivery FAILED to %s: code=%s %s — %s", to,
                       err.get("code"), err.get("title"), update.get("error_detail"))
    else:
        logger.info("[whatsapp] %s to %s", status, to)


async def _apply_incoming(msg: dict) -> None:
    """A reply from a trusted person. Only STOP is acted on."""
    text = ((msg.get("text") or {}).get("body") or "").strip().lower()
    button = ((msg.get("button") or {}).get("text") or "").strip().lower()
    word = text or button
    if word not in STOP_WORDS:
        return
    from services.whatsapp import to_e164, mask
    e164 = to_e164("+" + (msg.get("from") or ""))
    if not e164:
        return
    res = await db.trusted_circle_links.update_many(
        {"contact_phone_e164": e164}, {"$set": {"whatsapp_consent_at": None,
                                                 "whatsapp_stopped_at": datetime.now(timezone.utc).isoformat()}})
    logger.info("[whatsapp] STOP from %s — WhatsApp off for %d link(s)", mask(e164), res.modified_count)


@router.post("/whatsapp/webhook", include_in_schema=False)
async def receive(request: Request):
    body = await request.body()
    if not signature_ok(body, request.headers.get("x-hub-signature-256")):
        logger.warning("[whatsapp] webhook refused: bad signature")
        raise HTTPException(401, "bad signature")
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(400, "bad json")
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for st in value.get("statuses") or []:
                try:
                    await _apply_status(st)
                except Exception as e:
                    logger.warning("[whatsapp] status not stored: %s", type(e).__name__)
            for msg in value.get("messages") or []:
                try:
                    await _apply_incoming(msg)
                except Exception as e:
                    logger.warning("[whatsapp] incoming not handled: %s", type(e).__name__)
    return {"ok": True}
