"""Family Journey — the one-tap OK (16 Dec 2026, Callistus).

When she adds someone from Family Journey, they get WhatsApp / email / an app
push saying "<owner> added you as family for her trips". The link opens:
  * the DHARA app, when it is installed (Android app link on /api/family/ok/),
    which shows its own OK page and calls POST /family/ok/{token}/answer;
  * otherwise this page in the phone's browser: one big OK, a small "Not now".

OK = the trusted_circle_link becomes "accepted", with WhatsApp and email
consent recorded, and she gets a push "<name> said OK". Nothing else changes:
alerts still go only to accepted links, and only for what she chose.
"""
from __future__ import annotations

from datetime import datetime, timezone
from html import escape
from typing import Optional

from fastapi import APIRouter, Depends, Form, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from dependencies import db, current_user_optional, logger
from services import guardian_email as ge
from services.lang_text import (
    MESSAGE_LANGUAGES, ReaderLanguageRoute, language_field, language_links, use_language,
)
from services.whatsapp import to_e164
from api.trusted_circle_router import _link_by_invite_token, _notify_owner_accepted

router = APIRouter(route_class=ReaderLanguageRoute)


def _first(name: Optional[str], fallback: str) -> str:
    name = (name or "").strip()
    return name.split()[0] if name else fallback


def _expired(link: dict) -> bool:
    exp = link.get("invite_token_expires_at")
    if not exp:
        return False
    try:
        return datetime.fromisoformat(exp) < datetime.now(timezone.utc)
    except ValueError:
        return False


def _state(link: Optional[dict]) -> str:
    """open | accepted | declined | closed | expired"""
    if not link or link.get("status") in ("revoked", "left"):
        return "closed"
    if link.get("status") == "accepted":
        return "accepted"
    if link.get("status") == "declined":
        return "declined"
    if _expired(link):
        return "expired"
    return "open"


async def _accept(link: dict, user: Optional[dict] = None, lang: Optional[str] = None) -> None:
    now = ge.utc_now_iso()
    wa_e164 = link.get("contact_phone_e164") or to_e164(link.get("contact_phone"))
    sets = {
        "status": "accepted", "responded_at": now, "email_consent_at": now,
        "contact_phone_e164": wa_e164,
        "whatsapp_consent_at": now if wa_e164 else None,
        "whatsapp_stopped_at": None,
    }
    if lang in MESSAGE_LANGUAGES:   # the language they read the page in
        sets["contact_language"] = lang
    # Tapped OK inside the DHARA app while signed in: link their account, so
    # trip alerts reach them as app notifications.
    if user and user.get("id") and user["id"] != link.get("owner_id"):
        sets["invitee_user_id"] = user["id"]
    await db.trusted_circle_links.update_one({"id": link["id"]}, {"$set": sets})
    logger.info("[family] OK tapped (%s)", "app" if user else "web")
    await _notify_owner_accepted(link, link.get("contact_name") or (user or {}).get("name") or "")


async def _decline(link: dict) -> None:
    await db.trusted_circle_links.update_one(
        {"id": link["id"]},
        {"$set": {"status": "declined", "responded_at": ge.utc_now_iso(), "whatsapp_consent_at": None},
         "$unset": {"view_token_hash": "", "invite_token_hash": ""}},
    )


# ── Browser page ─────────────────────────────────────────────────────────────

_CSS = (
    "*{box-sizing:border-box}body{margin:0;background:#FFFAF2;font-family:system-ui,-apple-system,"
    "Segoe UI,Roboto,Arial,sans-serif;color:#102A45}"
    ".top{background:linear-gradient(90deg,#0B2A4A,#12416e);color:#fff;padding:16px 20px;"
    "font-weight:800;font-size:19px;letter-spacing:.5px}"
    "main{max-width:460px;margin:0 auto;padding:22px 18px}"
    ".card{background:#fff;border:1px solid #eadfca;border-radius:22px;padding:26px 22px;text-align:center}"
    ".av{width:84px;height:84px;border-radius:50%;background:#E9EEF6;margin:0 auto 14px;display:flex;"
    "align-items:center;justify-content:center;font-size:34px;font-weight:800;color:#0B2A4A}"
    "h1{font-size:22px;line-height:28px;margin:0}p{font-size:15px;line-height:22px;color:#4d6275;margin:10px 0 0}"
    "ul{list-style:none;padding:0;margin:16px auto 4px;text-align:left;display:inline-block;font-size:15px;line-height:30px}"
    ".ok{display:block;width:100%;background:#0B2A4A;color:#fff;border:0;border-radius:16px;padding:16px;"
    "font-size:19px;font-weight:800;margin-top:18px;cursor:pointer}"
    ".no{background:none;border:0;color:#5b6f82;font-size:15px;margin-top:14px;text-decoration:underline;cursor:pointer}"
    ".small{font-size:12.5px;color:#7a8a99;margin-top:16px;line-height:18px}"
    ".done{font-size:44px;margin-bottom:6px}"
)


def _html(title: str, inner: str) -> HTMLResponse:
    page = (
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<meta name=\"robots\" content=\"noindex,nofollow\">"
        f"<title>{escape(title)} · DHARA</title><style>{_CSS}</style></head><body>"
        "<div class=\"top\">DHARA</div><main><div class=\"card\">"
        f"{inner}</div></main></body></html>"
    )
    return HTMLResponse(page, headers={"X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store"})


def _closed_page(state: str, owner: str, already: bool = False) -> HTMLResponse:
    if state == "accepted":
        head = "Already done, you're all set" if already else "You're all set"
        lead = "You already said OK. " if already else ""
        return _html("You said OK", f"<div class=\"done\">✅</div><h1>{head}</h1>"
                     f"<p>{lead}You'll get a message in the DHARA app and on WhatsApp when {escape(owner)} reaches the place, misses a "
                     "check-in, or asks for help.</p>")
    if state == "declined":
        return _html("Not now", f"<h1>Okay, no messages</h1><p>You will not be contacted about "
                     f"{escape(owner)}'s trips. {escape(owner)} can send you a new link any time.</p>")
    if state == "expired":
        return _html("Link expired", f"<h1>This link has expired</h1><p>Ask {escape(owner)} to tap "
                     "&ldquo;Send again&rdquo; in DHARA for a fresh one.</p>")
    return _html("Link closed", "<h1>This link is no longer open</h1>"
                 "<p>Nothing has been shared with you, and you do not need to do anything.</p>")


@router.get("/family/ok/{token}", response_class=HTMLResponse, include_in_schema=False)
async def family_ok_page(token: str, lang: Optional[str] = None):
    link = await _link_by_invite_token(token)
    use_language(lang, (link or {}).get("contact_language"))
    owner = _first((link or {}).get("owner_name"), "Your family member")
    state = _state(link)
    if state != "open":
        return _closed_page(state, owner, already=True)
    o = escape(owner)
    t = escape(token)
    return _html(
        f"{owner} added you as family",
        f"{language_links()}<div class=\"av\">{escape(owner[:1].upper())}</div>"
        f"<h1>{o} added you as family for trips</h1>"
        f"<p>Tap OK and you'll get a message when {o}:</p>"
        "<ul><li>✅ reaches the place</li><li>⏰ misses a check-in</li><li>🆘 asks for help</li></ul>"
        "<form method=\"post\" action=\"/api/family/ok/respond\">"
        f"<input type=\"hidden\" name=\"token\" value=\"{t}\">{language_field()}"
        "<button class=\"ok\" name=\"action\" value=\"ok\">OK</button>"
        "<button class=\"no\" name=\"action\" value=\"not_now\">Not now</button></form>"
        "<p class=\"small\">No app needed. Updates come on WhatsApp or email. "
        "To stop, reply STOP on WhatsApp or open this link again.</p>",
    )


@router.post("/family/ok/respond", response_class=HTMLResponse, include_in_schema=False)
async def family_ok_respond(token: str = Form(...), action: str = Form(...),
                            lang: Optional[str] = Form(None)):
    """A POST, so opening the link (or a mail scanner) can never answer."""
    link = await _link_by_invite_token(token)
    use_language(lang, (link or {}).get("contact_language"))
    owner = _first((link or {}).get("owner_name"), "Your family member")
    state = _state(link)
    if state != "open":
        return _closed_page(state, owner, already=True)
    if action == "ok":
        await _accept(link, lang=lang)
        return _closed_page("accepted", owner)
    await _decline(link)
    return _closed_page("declined", owner)


# ── In-app page (JSON) ───────────────────────────────────────────────────────

@router.get("/family/ok/{token}/info")
async def family_ok_info(token: str):
    link = await _link_by_invite_token(token)
    return {
        "state": _state(link),
        "owner_name": _first((link or {}).get("owner_name"), "Your family member"),
        "contact_name": _first((link or {}).get("contact_name"), ""),
    }


class AnswerIn(BaseModel):
    action: str   # "ok" | "not_now"


@router.post("/family/ok/{token}/answer")
async def family_ok_answer(token: str, body: AnswerIn,
                           user: Optional[dict] = Depends(current_user_optional)):
    if body.action not in ("ok", "not_now"):
        raise HTTPException(400, "action must be ok or not_now")
    link = await _link_by_invite_token(token)
    state = _state(link)
    if state != "open":
        return {"ok": state == "accepted", "state": state}
    if user and user.get("id") == link.get("owner_id"):
        raise HTTPException(400, "This is your own invitation")
    if body.action == "ok":
        await _accept(link, user)
        return {"ok": True, "state": "accepted"}
    await _decline(link)
    return {"ok": True, "state": "declined"}
