"""
whatsapp.py — Head Out alerts to a trusted person on WhatsApp (Dec 2026).

A trusted person who has no DHARA app is reached by email today, and in the
push_only release profile that email is simulated, so in practice they hear
nothing. WhatsApp closes that gap: almost every guardian in India has it, it
needs no app install, and unlike SMS it needs no DLT registration.

How it is sent: Meta's WhatsApp Cloud API, directly (no provider in between).
A business may only start a WhatsApp conversation with a message TEMPLATE that
Meta has approved, so every message here is one of the templates in TEMPLATES
below. Their exact wording is in backend/deploy/whatsapp.md; it must match what
is approved in WhatsApp Manager, variable for variable.

Who gets one (decided by the callers, re-checked here where cheap):
  * only a trusted person who has NO DHARA account (app people get a push,
    so nobody gets the same news twice),
  * only after they agreed to be her safety contact on the invitation page
    (that page says they will get WhatsApp messages),
  * only for the alert types their link permissions allow,
  * at most once per alert key (shared 7-day memory with push and email).

Settings (all on the server; the owner types the secret ones in Railway):
  WHATSAPP_ACCESS_TOKEN      permanent System User token (secret)
  WHATSAPP_PHONE_NUMBER_ID   the sending number's id in WhatsApp Manager
  WHATSAPP_TEMPLATE_LANG     template language code, default "en"
  WHATSAPP_TEMPLATE_LANGS    optional: replaces TEMPLATE_LANGS below; "en" = English only
  WHATSAPP_GRAPH_VERSION     Graph API version, default "v24.0"
  PILOT_WHATSAPP_NUMBERS     optional allow-list: only these numbers get real
                             messages while testing (comma separated)
Without the token and phone number id nothing is sent and every attempt is
kept in qa_outbox, like any other simulated message.

The outbound guard still decides first: channel "whatsapp" must be live for
the active OUTBOUND_PROFILE and OUTBOUND_MODE must be "live".
"""
from __future__ import annotations

import logging
import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Optional

logger = logging.getLogger("dhara.whatsapp")

DEFAULT_GRAPH_VERSION = "v24.0"
DEFAULT_LANG = "en"

# Template name -> number of body variables it takes. Must match WhatsApp
# Manager exactly, or Meta refuses the message (error 132000 / 132001).
# Every body starts "Hi {{1}}," (the trusted person's name) and ends with
# fixed text: Meta rejects a template that starts or ends with a variable.
TEMPLATES: dict[str, int] = {
    "dhara_silent_alert": 4,       # 17 Dec 2026: contact, owner, time, location link or "Not shared"
    "dhara_all_clear": 3,          # 18 Dec 2026: contact, owner, time of the alert ("I'm safe")
    "dhara_safety_invite": 3,      # contact, owner, accept link
    "dhara_journey_started": 4,    # contact, owner, destination, expected time
    "dhara_missed_checkin": 4,     # contact, owner, expected time, details
    "dhara_help_requested": 4,     # contact, owner, time, details
    "dhara_arrived_safe": 2,       # contact, owner
    # Dec 2026: journey started WITH a "View live journey" button. The button
    # URL is fixed in WhatsApp Manager as <PUBLIC_BASE_URL>/api/guardian/live/{{1}}
    # and we fill in only the per-person, per-journey token at the end.
    "dhara_journey_live": 4,       # contact, owner, destination, expected time
    # 12 Dec 2026: same 4 variables, laid out on separate lines with bold
    # labels (Callistus: "spread out and in detail"). Sent first; falls back
    # to dhara_journey_live while it is not approved.
    "dhara_journey_live_v2": 4,
    # 12 Dec 2026 (Callistus: "all the templates like the v2"): every other
    # message in the same spaced-out style with emojis and bold labels. Each
    # is sent first and falls back to its old wording while it is in review.
    # v2 (submitted from the Mac, 12 Dec): same variables as v1, spaced out.
    "dhara_safety_invite_v2": 3,
    "dhara_journey_started_v2": 4,
    "dhara_missed_checkin_v2": 4,
    "dhara_help_requested_v2": 4,
    "dhara_arrived_safe_v2": 2,
    # v3: spaced out WITH buttons (link out of the text), area-only {{4}}.
    "dhara_safety_invite_v3": 2,   # contact, owner (+ "View invitation" button)
    "dhara_missed_checkin_v3": 4,  # contact, owner, expected time, last area (+ live button)
    "dhara_help_requested_v3": 4,  # contact, owner, time asked, last area (+ live button)
    "dhara_arrived_safe_v3": 4,    # contact, owner, destination, arrival time
    # 16 Dec 2026 — Family Journey (family wording, no location, no live map).
    "dhara_family_invite": 2,          # contact, owner (+ "Open and tap OK" button)
    "dhara_family_missed_checkin": 4,  # contact, owner, place, due time
    "dhara_family_help": 4,            # contact, owner, place, time asked
    "dhara_family_arrived": 4,         # contact, owner, place, arrival time
    # Meta "Authentication" template (16 Dec 2026): body {{1}} = 6-digit code,
    # Copy code button that takes the same code as its one parameter.
    "dhara_pin_code": 1,
    # 17 Dec 2026 (Callistus: "every notification on both app and WhatsApp").
    "dhara_sharing_ended": 2,          # contact, owner  (Stop sharing / journey closed by her)
    # 29 Dec 2026 (Callistus: the message must match the button), §13.
    "dhara_says_safe": 3,              # contact, owner, time ("I'm safe", the journey goes on)
    "dhara_journey_ended": 3,          # contact, owner, time (says safe and ended it)
    "dhara_invite_accepted": 2,        # owner first name, the person who accepted
    # 18 Dec 2026: went a different way, no answer to "Are you okay?" in 5 min.
    "dhara_off_route": 4,              # contact, owner, since (time), area + live link + 112
    # These two were named in ALERT_TEMPLATES but not here, so they never went out.
    "dhara_not_moving": 4,             # contact, owner, since (time), area + live link + 112
    "dhara_location_lost": 4,          # contact, owner, since (time), area + live link + 112
}

# Templates that end with one URL button whose address takes a variable
# suffix. Value = number of button variables (always 1 here).
URL_BUTTON_TEMPLATES: dict[str, int] = {
    "dhara_journey_live": 1,
    "dhara_journey_live_v2": 1,
    # Button base: <PUBLIC_BASE_URL>/api/trusted-circle/invitation/email/{{1}}
    "dhara_safety_invite_v3": 1,
    # Button base: <PUBLIC_BASE_URL>/api/guardian/live/{{1}}
    "dhara_missed_checkin_v3": 1,
    "dhara_help_requested_v3": 1,
    # Button base: <PUBLIC_BASE_URL>/api/family/ok/{{1}}
    "dhara_family_invite": 1,
    # Copy code button of the authentication template: parameter = the code.
    "dhara_pin_code": 1,
}

# Journey started with the live link: newest wording first. A template Meta
# has not approved (yet) fails fast, and the next one is tried.
JOURNEY_LIVE_TEMPLATES: tuple[str, ...] = ("dhara_journey_live_v2", "dhara_journey_live")


# 17 Dec 2026: the "_v3" templates (with buttons) were never created in
# WhatsApp Manager, so every alert first got a Meta "template does not exist"
# refusal and only then the working v2 went out (2-3 s slower, one failed call
# each). v3 is skipped unless WHATSAPP_TRY_V3=true, and any template Meta says
# does not exist is skipped for the rest of this server run.
_MISSING_TEMPLATES: set[str] = set()
# When Meta last said a template is not there in a language. Asked again after
# an hour: a language still in review is used soon after Meta approves it.
_MISSING_IN_LANGUAGE: dict[tuple[str, str], float] = {}
_ASK_AGAIN_SECONDS = 3600
# Meta's ten Indian languages, added to our templates on 1 Jan 2027.
TEMPLATE_LANGS = "hi,te,ta,kn,ml,mr,bn,gu,pa,ur"
# Meta filed these under Marketing, which may be held back or blocked by the
# reader, so they go out in English until Meta moves them back to Utility.
_ENGLISH_INSTEAD = {("dhara_sharing_ended", "te"), ("dhara_family_invite", "te")}
_TEMPLATE_MISSING_CODES = {132001}


def _worth_trying(template: str) -> bool:
    if template in _MISSING_TEMPLATES:
        return False
    if template.endswith("_v3") and os.environ.get("WHATSAPP_TRY_V3", "").strip().lower() not in ("1", "true", "yes", "on"):
        return False
    return True


def _has_language(template: str, lang: str) -> bool:
    if (template, lang) in _ENGLISH_INSTEAD:
        return False
    refused = _MISSING_IN_LANGUAGE.get((template, lang))
    return refused is None or time.monotonic() - refused > _ASK_AGAIN_SECONDS


def _template_missing(res: dict) -> bool:
    try:
        return int(res.get("error_code") or 0) in _TEMPLATE_MISSING_CODES
    except (TypeError, ValueError):
        return False


async def send_first(
    *, to_phone: str, choices: list[tuple[str, list[str], list[str] | None]],
    link_id: str | None = None, alert_type: str | None = None,
) -> dict:
    """Try each (template, params, button_params) in order until one is sent.

    A template Meta has not approved (yet) is refused fast, so the next,
    older wording goes out instead. Stops at "skipped" (channel off, number
    not allowed...): the older wording would be skipped too."""
    res: dict = {"status": "failed", "reason": "no_template"}
    for template, params, button_params in choices:
        if not _worth_trying(template):
            continue
        res = await send_template(
            to_phone=to_phone, template=template, params=params,
            link_id=link_id, alert_type=alert_type, button_params=button_params,
        )
        if res.get("status") in ("sent", "simulated", "skipped"):
            return res
        if _template_missing(res):
            _MISSING_TEMPLATES.add(template)
        logger.info("[whatsapp] %s not sent (%s); trying the next wording",
                    template, res.get("error_code") or res.get("reason"))
    return res


def circle_member_agreed(link: dict | None) -> bool:
    """17 Dec 2026 (Callistus): everyone in the circle gets WhatsApp AND the
    app notification, always, no switches. Accepting the invitation (in the
    app, on the WhatsApp/email page, or the family OK) is the yes. An app user
    who accepted before WhatsApp was recorded counts too. A STOP reply on
    WhatsApp is always respected."""
    if not link or link.get("status") != "accepted":
        return False
    if link.get("whatsapp_consent_at"):
        return True
    return bool(link.get("invitee_user_id")) and not link.get("whatsapp_stopped_at")


async def member_number(link: dict | None) -> Optional[str]:
    """18 Dec 2026 (Callistus): the WhatsApp number for someone in the circle.
    A person with the DHARA app: the phone on THEIR OWN account first (the
    number typed when they were added can be missing, mistyped or old), else
    the typed one. Everyone else: the typed number."""
    if not link:
        return None
    uid = link.get("invitee_user_id")
    if uid:
        try:
            from dependencies import db
            u = await db.users.find_one({"id": uid}, {"phone": 1}) or {}
            n = to_e164(u.get("phone"))
            if n:
                return n
        except Exception as e:   # never block a safety message on this lookup
            logger.warning("[whatsapp] account phone lookup failed: %s", type(e).__name__)
    return to_e164(link.get("contact_phone_e164") or link.get("contact_phone"))


async def log_skipped(link: dict | None, alert_type: str, reason: str) -> None:
    """One dashboard row saying WHY a WhatsApp was not sent (no number, STOP,
    not accepted, alert type off) so a missing message is never silent."""
    await _log({
        "id": str(uuid.uuid4()), "link_id": (link or {}).get("id"), "alert_type": alert_type,
        "template": None, "to": "", "status": "skipped", "reason": reason,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })


def skip_reason(link: dict | None) -> Optional[str]:
    """Plain reason the circle rules stop WhatsApp for this link, else None."""
    if not link or link.get("status") != "accepted":
        return "not accepted yet"
    if link.get("whatsapp_stopped_at"):
        return "they replied STOP"
    if not circle_member_agreed(link):
        return "not agreed to WhatsApp"
    return None


def greeting_name(link: dict | None) -> str:
    """The trusted person's first name for "Hi {{1}},", or "there"."""
    name = ((link or {}).get("contact_name") or "").strip()
    return name.split()[0][:40] if name else "there"

# Alert type (alerts_router._TITLES) -> template.
ALERT_TEMPLATES: dict[str, str] = {
    "journey_started": "dhara_journey_started",
    "missed_checkin": "dhara_missed_checkin",
    "help_requested": "dhara_help_requested",
    # 23 Dec 2026: ended by her, NOT arrived: never "arrived safely".
    "journey_completed": "dhara_journey_ended",
    # 29 Dec 2026: "I'm safe" while the journey goes on.
    "says_safe": "dhara_says_safe",
    "arrival_confirmed": "dhara_arrived_safe",
    # 17 Dec 2026: Stop sharing went to the circle as an app notification only.
    "sharing_ended": "dhara_sharing_ended",
    # 18 Dec 2026 (Callistus): off route and no answer for 5 minutes.
    "route_deviation": "dhara_off_route",
    # 21 Dec 2026 (Callistus): not moving / phone went silent (whatsapp.md §12).
    "not_moving": "dhara_not_moving",
    "location_unavailable": "dhara_location_lost",
}

_PARAM_MAX = 300   # well under Meta's limit; a guardian reads this on a phone


# ── Phone numbers ────────────────────────────────────────────────────────────

def to_e164(raw: Optional[str], default_cc: str = "91") -> Optional[str]:
    """'+91 98765 43210', '098765 43210', '9876543210' -> '+919876543210'.

    Numbers are typed by hand in the app, so be forgiving about spaces,
    dashes and a leading 0, but strict about the result: a 10-digit Indian
    mobile starts with 6-9. Anything else with a '+' is kept as given if it
    has 8-15 digits. Returns None when it cannot be a WhatsApp number.
    """
    if not raw:
        return None
    s = str(raw).strip()
    has_plus = s.startswith("+") or s.startswith("00")
    digits = re.sub(r"\D", "", s)
    if s.startswith("00"):
        digits = digits[2:]
    if has_plus:
        if digits.startswith(default_cc) and len(digits) == len(default_cc) + 10:
            return "+" + digits if re.match(r"^[6-9]", digits[len(default_cc):]) else None
        return "+" + digits if 8 <= len(digits) <= 15 else None
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 12 and digits.startswith(default_cc):
        digits = digits[2:]
    if len(digits) == 10 and re.match(r"^[6-9]", digits):
        return f"+{default_cc}{digits}"
    return None


def mask(e164: Optional[str]) -> str:
    """For logs and qa_outbox: never the whole number."""
    if not e164:
        return "-"
    return f"{e164[:3]}******{e164[-4:]}" if len(e164) > 7 else "***"


# ── Settings ─────────────────────────────────────────────────────────────────

def _token() -> str:
    return (os.environ.get("WHATSAPP_ACCESS_TOKEN") or "").strip()


def _phone_number_id() -> str:
    return (os.environ.get("WHATSAPP_PHONE_NUMBER_ID") or "").strip()


def configured() -> bool:
    return bool(_token() and _phone_number_id())


def _lang() -> str:
    return (os.environ.get("WHATSAPP_TEMPLATE_LANG") or DEFAULT_LANG).strip()


def template_languages() -> tuple[str, ...]:
    """Languages besides English our templates have on Meta. The setting
    WHATSAPP_TEMPLATE_LANGS replaces the list; "en" means English only."""
    named = re.split(r"[,\s]+", (os.environ.get("WHATSAPP_TEMPLATE_LANGS") or "").strip().lower() or TEMPLATE_LANGS)
    return tuple(code for code in ("hi", "te", "ta", "kn", "ml", "mr", "bn", "gu", "pa", "or", "as", "ne", "ur", "sd", "mai", "kok", "sa", "doi", "ks", "brx", "mni", "sat") if code in named)


def _graph_version() -> str:
    v = (os.environ.get("WHATSAPP_GRAPH_VERSION") or DEFAULT_GRAPH_VERSION).strip()
    return v if re.match(r"^v\d+\.\d+$", v) else DEFAULT_GRAPH_VERSION


def pilot_numbers() -> frozenset[str]:
    raw = os.environ.get("PILOT_WHATSAPP_NUMBERS", "")
    # Commas or new lines between numbers; spaces inside a number are fine.
    found = {to_e164(p) for p in re.split(r"[,;\n]+", raw) if p.strip()}
    return frozenset(n for n in found if n)


def may_message(e164: Optional[str]) -> bool:
    """False when the pilot allow-list is set and this number is not on it."""
    allowed = pilot_numbers()
    return True if not allowed else (e164 in allowed)


def status_snapshot() -> dict:
    """For the health endpoint. Names no number and no secret."""
    from services.outbound_guard import channel_effective, WHATSAPP
    return {
        "channel": channel_effective(WHATSAPP),
        "configured": configured(),
        "pilot_numbers": len(pilot_numbers()),
        "lang": _lang(),
        "reader_langs": list(template_languages()),
        "graph_version": _graph_version(),
    }


# ── Sending ──────────────────────────────────────────────────────────────────

def _clean_param(value) -> str:
    """Meta refuses parameters with new lines, tabs or more than four spaces
    in a row, and an empty parameter. Keep it one tidy line."""
    s = re.sub(r"[\r\n\t]+", " ", str(value if value is not None else ""))
    s = re.sub(r" {2,}", " ", s).strip()
    if not s:
        s = "-"
    return s[:_PARAM_MAX]


def build_payload(to: str, template: str, params: list,
                  button_params: Optional[list] = None, lang: Optional[str] = None) -> dict:
    components = [{
        "type": "body",
        "parameters": [{"type": "text", "text": _clean_param(p)} for p in params],
    }]
    if button_params:
        # The URL suffix is sent as-is (it is a token, not prose).
        components.append({
            "type": "button", "sub_type": "url", "index": "0",
            "parameters": [{"type": "text", "text": str(b)} for b in button_params],
        })
    return {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": to.lstrip("+"),
        "type": "template",
        "template": {
            "name": template,
            "language": {"code": lang or _lang()},
            "components": components,
        },
    }


async def _log(doc: dict) -> None:
    try:
        from dependencies import db
        await db.whatsapp_messages.insert_one(doc)
    except Exception as e:   # bookkeeping must never stop a safety message
        logger.warning("[whatsapp] could not log message: %s", type(e).__name__)


def _said_in(lang: str, params: list) -> list:
    """The changing parts in `lang`. The first two are always people's names."""
    from services.lang_text import say_part
    return list(params[:2]) + [say_part(p, lang) for p in params[2:]]


async def send_template(
    *, to_phone: Optional[str], template: str, params: list,
    link_id: Optional[str] = None, alert_type: Optional[str] = None,
    button_params: Optional[list] = None, lang: Optional[str] = None,
) -> dict:
    """Send one approved template in the reader's language, else in English.

    Another language is tried only when template_languages() has it, because
    Meta must approve each template in each language first. `lang` is
    given when the reader is not the person on the link (the owner). A refusal
    by Meta falls back to English, so a safety message still goes out."""
    base = dict(to_phone=to_phone, template=template, link_id=link_id,
                alert_type=alert_type, button_params=button_params)
    own = None
    if template_languages():
        from dependencies import db
        from services.lang_text import language_of_link
        own = lang or await language_of_link(db, link_id)   # never raises
    if own in template_languages() and _has_language(template, own):
        res = await _send_template(**base, params=_said_in(own, params), lang=own)
        if not res.get("http"):      # sent, simulated, skipped, or no clear answer
            return res
        if _template_missing(res):
            _MISSING_IN_LANGUAGE[(template, own)] = time.monotonic()
    return await _send_template(**base, params=params)


async def _send_template(
    *, to_phone: Optional[str], template: str, params: list,
    link_id: Optional[str] = None, alert_type: Optional[str] = None,
    button_params: Optional[list] = None, lang: Optional[str] = None,
) -> dict:
    """Send one approved template. Never raises.

    Returns {"status": "sent"|"simulated"|"skipped"|"failed", ...}. "sent"
    means Meta accepted it (it gives back a message id); delivery and read
    receipts come later by webhook and are not tracked yet.
    """
    from services.outbound_guard import should_send, record_simulated, WHATSAPP

    e164 = to_e164(to_phone)
    base = {
        "id": str(uuid.uuid4()), "link_id": link_id, "alert_type": alert_type,
        "template": template, "to": mask(e164), "lang": lang or _lang(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if template not in TEMPLATES or len(params) != TEMPLATES[template]:
        logger.error("[whatsapp] template %s called with %d params", template, len(params))
        return {"status": "failed", "reason": "template_mismatch"}
    if len(button_params or []) != URL_BUTTON_TEMPLATES.get(template, 0):
        logger.error("[whatsapp] template %s called with wrong button params", template)
        return {"status": "failed", "reason": "template_mismatch"}
    # 19 Dec 2026: these used to return without a dashboard row, so a person
    # left off the PILOT_WHATSAPP_NUMBERS test list got nothing and no reason.
    if not e164:
        await _log({**base, "status": "skipped", "reason": "no valid WhatsApp number"})
        return {"status": "skipped", "reason": "no_valid_number"}
    if not may_message(e164):
        await _log({**base, "status": "skipped",
                    "reason": "not on the WhatsApp test list (PILOT_WHATSAPP_NUMBERS)"})
        logger.info("[whatsapp] %s skipped for %s: not on PILOT_WHATSAPP_NUMBERS", template, mask(e164))
        return {"status": "skipped", "reason": "not_on_pilot_list"}

    payload = build_payload(e164, template, params, button_params, lang)
    if not should_send(WHATSAPP) or not configured():
        reason = "not_configured" if should_send(WHATSAPP) else "channel_not_live"
        sim_id = await record_simulated(WHATSAPP, mask(e164), {
            "template": template, "params": payload["template"]["components"][0]["parameters"],
            "reason": reason,
        })
        await _log({**base, "status": "simulated", "reason": reason, "sim_id": sim_id})
        return {"status": "simulated", "reason": reason}

    url = f"https://graph.facebook.com/{_graph_version()}/{_phone_number_id()}/messages"
    try:
        import httpx
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(url, headers={"Authorization": f"Bearer {_token()}"}, json=payload)
        body = {}
        try:
            body = resp.json()
        except Exception:
            pass
        if resp.status_code >= 400:
            err = (body.get("error") or {}) if isinstance(body, dict) else {}
            logger.warning("[whatsapp] Meta refused %s: %s %s", template,
                           err.get("code"), (err.get("message") or "")[:200])
            await _log({**base, "status": "failed", "http": resp.status_code,
                        "error_code": err.get("code"), "error": (err.get("message") or "")[:300]})
            return {"status": "failed", "http": resp.status_code, "error_code": err.get("code")}
        first = (body.get("messages") or [{}])[0] or {}
        wamid = first.get("id")
        # accepted | held_for_quality_assessment | paused (Meta, 2026)
        meta_status = first.get("message_status") or "accepted"
        await _log({**base, "status": "sent", "wamid": wamid, "meta_status": meta_status})
        logger.info("[whatsapp] %s sent to %s (meta: %s)", template, mask(e164), meta_status)
        return {"status": "sent", "wamid": wamid}
    except Exception as e:
        logger.warning("[whatsapp] send failed (%s): %s", template, type(e).__name__)
        await _log({**base, "status": "failed", "error": type(e).__name__})
        return {"status": "failed", "error": type(e).__name__}


# ── Phone number setup (17 Dec 2026) ─────────────────────────────────────────
# A number the business brings itself (not a Meta test number) shows
# "Pending" in WhatsApp Manager until it is registered for the Cloud API with
# a one-time call. That call needs the access token, so it runs here on the
# server and is started from the admin page; the person types their own
# 6-digit two-step PIN there. Neither the token nor the PIN is logged.

_ID_RE = re.compile(r"^\d{6,25}$")
_PIN_RE = re.compile(r"^\d{6}$")


async def _graph(method: str, path: str, **kw) -> tuple[int, dict]:
    import httpx
    url = f"https://graph.facebook.com/{_graph_version()}/{path}"
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.request(method, url, headers={"Authorization": f"Bearer {_token()}"}, **kw)
    try:
        body = resp.json()
    except Exception:
        body = {}
    return resp.status_code, body if isinstance(body, dict) else {}


def _meta_error(body: dict) -> dict:
    err = body.get("error") or {}
    return {"error_code": err.get("code"), "error": (err.get("error_user_msg") or err.get("message") or "")[:300]}


async def phone_number_info(phone_number_id: str) -> dict:
    """Status of one number as Meta sees it (no secrets)."""
    if not _ID_RE.match(phone_number_id or ""):
        return {"ok": False, "error": "That does not look like a phone number ID (digits only)."}
    if not _token():
        return {"ok": False, "error": "WHATSAPP_ACCESS_TOKEN is not set on this server."}
    code, body = await _graph(
        "GET", phone_number_id,
        params={"fields": "display_phone_number,verified_name,name_status,new_name_status,"
                          "status,code_verification_status,quality_rating,platform_type"},
    )
    if code >= 400:
        return {"ok": False, "http": code, **_meta_error(body)}
    return {"ok": True, "in_use": phone_number_id == _phone_number_id(), **body}


async def register_number(phone_number_id: str, pin: str) -> dict:
    """Register a business-owned number for the Cloud API (one time)."""
    if not _ID_RE.match(phone_number_id or ""):
        return {"ok": False, "error": "That does not look like a phone number ID (digits only)."}
    if not _PIN_RE.match(pin or ""):
        return {"ok": False, "error": "The PIN must be exactly 6 digits."}
    if not _token():
        return {"ok": False, "error": "WHATSAPP_ACCESS_TOKEN is not set on this server."}
    code, body = await _graph("POST", f"{phone_number_id}/register",
                              json={"messaging_product": "whatsapp", "pin": pin})
    if code >= 400 or not body.get("success"):
        logger.warning("[whatsapp] register %s refused: %s", phone_number_id, _meta_error(body).get("error_code"))
        return {"ok": False, "http": code, **_meta_error(body)}
    logger.info("[whatsapp] phone number %s registered", phone_number_id)
    return {"ok": True}


async def token_info() -> dict:
    """What Meta says about the server's own token (never the token itself):
    valid or not, which app, which type, which permissions and accounts."""
    if not _token():
        return {"ok": False, "error": "WHATSAPP_ACCESS_TOKEN is not set on this server."}
    tok = _token()
    code, body = await _graph("GET", "debug_token", params={"input_token": tok})
    if code >= 400:
        return {"ok": False, "http": code, **_meta_error(body)}
    d = body.get("data") or {}
    return {
        "ok": True,
        "is_valid": d.get("is_valid"),
        "app_id": d.get("app_id"),
        "application": d.get("application"),
        "type": d.get("type"),
        "expires_at": d.get("expires_at"),
        "scopes": d.get("scopes"),
        "granular_scopes": d.get("granular_scopes"),
        "error": (d.get("error") or {}).get("message"),
        "token_length": len(tok),
        "token_has_spaces": any(ch.isspace() for ch in tok),
        "phone_number_id_setting": _phone_number_id(),
    }
