"""
Transactional email sent directly through our own Resend account
(https://resend.com, REST API). No Emergent dependency.

Configuration (backend environment):
  RESEND_API_KEY      API key from the Resend dashboard (never logged).
  EMAIL_FROM_ADDRESS  sender address on a domain verified in Resend,
                      e.g. alerts@askdhara.in.
  EMAIL_FROM_NAME     display name, e.g. "DHARA".
  EMAIL_REPLY_TO      optional reply-to address.

Used for the password-reset OTP and the account-deletion OTP. Recipients
always come from a server-side DB lookup and bodies always come from the
fixed templates in this file — no caller ever supplies a recipient, subject
or HTML.
"""
import os
import re
import ipaddress
import logging
import httpx
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()
logger = logging.getLogger("dhara.mailer")

RESEND_API_URL = "https://api.resend.com/emails"
EMAIL_KEY = (os.environ.get("RESEND_API_KEY") or "").strip()
EMAIL_FROM_ADDRESS = (os.environ.get("EMAIL_FROM_ADDRESS") or "").strip()
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "")
EMAIL_REPLY_TO = os.environ.get("EMAIL_REPLY_TO")

_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv",
             "send us your password", "enter your password below", "confirm your card number",
             "your full card number", "seed phrase", "recovery phrase", "verify your card",
             "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} != real link host {real!r} (G3)")


# ── Gmail API (Google Workspace), Dec 2026 ──────────────────────────────────
# Callistus (12 Dec): send account mail from our own Google Workspace mailbox
# through the Gmail API, using a Google Cloud service account with
# domain-wide delegation (scope gmail.send only). No mailbox password.
#   GMAIL_SERVICE_ACCOUNT_JSON  service-account key (JSON or base64 JSON)
#   GMAIL_SENDER                mailbox it sends as, e.g. no-reply@msafesolutions.com
#   EMAIL_FROM_NAME             display name, e.g. "DHARA"
# When both Gmail and Resend are set, Gmail is used.
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send"
GMAIL_SENDER = (os.environ.get("GMAIL_SENDER") or "").strip()
# Optional: the From address, when it is an alias ("Send mail as") of the
# GMAIL_SENDER mailbox, e.g. sender contact@askdhara.in, from no-reply@askdhara.in.
GMAIL_FROM = (os.environ.get("GMAIL_FROM") or "").strip()
_gmail_creds = None


def _gmail_key_info() -> dict | None:
    raw = (os.environ.get("GMAIL_SERVICE_ACCOUNT_JSON") or "").strip()
    if not raw:
        return None
    try:
        import base64
        import json
        if not raw.startswith("{"):
            raw = base64.b64decode(raw).decode("utf-8")
        info = json.loads(raw)
    except Exception:
        logger.error("GMAIL_SERVICE_ACCOUNT_JSON is not valid JSON or base64 JSON")
        return None
    if info.get("type") != "service_account" or not info.get("private_key"):
        logger.error("GMAIL_SERVICE_ACCOUNT_JSON is not a service-account key")
        return None
    return info


def gmail_configured() -> bool:
    return bool(GMAIL_SENDER and _gmail_key_info())


def resend_configured() -> bool:
    return bool(EMAIL_KEY and EMAIL_FROM_ADDRESS and EMAIL_FROM_NAME)


def email_provider() -> str | None:
    if gmail_configured():
        return "gmail"
    if resend_configured():
        return "resend"
    return None


def email_configured() -> bool:
    return email_provider() is not None


def _gmail_raw(*, to: str, subject: str, html: str) -> str:
    """RFC 822 message, base64url, as the Gmail API wants it."""
    import base64
    from email.message import EmailMessage
    from email.utils import formataddr
    msg = EmailMessage()
    name = (EMAIL_FROM_NAME or "DHARA").replace('"', "").replace("<", "").replace(">", "").strip()
    msg["From"] = formataddr((name, GMAIL_FROM or GMAIL_SENDER))
    msg["To"] = to
    msg["Subject"] = subject
    if EMAIL_REPLY_TO:
        msg["Reply-To"] = EMAIL_REPLY_TO
    msg.set_content("Please open this email in an app that shows HTML.")
    msg.add_alternative(html, subtype="html")
    return base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")


async def _gmail_token() -> str:
    global _gmail_creds
    import asyncio
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    if _gmail_creds is None:
        _gmail_creds = service_account.Credentials.from_service_account_info(
            _gmail_key_info(), scopes=[GMAIL_SCOPE], subject=GMAIL_SENDER)
    if not _gmail_creds.valid:
        await asyncio.to_thread(_gmail_creds.refresh, Request())
    return _gmail_creds.token


async def _send_via_gmail(*, to: str, subject: str, html: str) -> str | None:
    try:
        token = await _gmail_token()
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                GMAIL_SEND_URL,
                headers={"Authorization": f"Bearer {token}"},
                json={"raw": _gmail_raw(to=to, subject=subject, html=html)},
            )
        resp.raise_for_status()
        return resp.json().get("id")
    except httpx.HTTPStatusError as e:
        logger.error(f"Gmail send failed: {e.response.status_code} {e.response.text[:300]}")
        raise HTTPException(502, "Could not send the email. Please try again.")
    except Exception as e:
        # e.g. "unauthorized_client": domain-wide delegation not set for gmail.send
        logger.error(f"Gmail send error: {type(e).__name__}: {str(e)[:200]}")
        raise HTTPException(502, "Could not send the email. Please try again.")


async def send_email(*, to: str, subject: str, html: str, channel: str | None = None,
                     lang: str | None = None, chosen_lang: str | None = None) -> str | None:
    """Sends via _send_email_now and writes one masked row to email_log
    (address masked, subject, sent/simulated/failed) for the admin
    dashboard. Logging never stops or changes the send.

    Write `html` in English: it goes out in the language of the reader's own
    account. `chosen_lang` is the language picked for someone when they were
    added, used while they have no account. `lang` is only for a reader whose
    account is already gone."""
    from services.outbound_guard import should_send, RESET_EMAIL
    outcome = "sent"
    try:
        if email_configured() and not should_send(channel or RESET_EMAIL):
            outcome = "simulated"
        result = await _send_email_now(to=to, subject=subject, html=html, channel=channel, lang=lang,
                                       chosen_lang=chosen_lang)
        return result
    except Exception as e:
        outcome = f"failed: {getattr(e, 'status_code', '') or type(e).__name__}"
        raise
    finally:
        await _log_email(to, subject, channel, outcome)


async def _log_email(to: str, subject: str, channel: str | None, outcome: str) -> None:
    try:
        from datetime import datetime, timezone
        from dependencies import db
        local, _, domain = (to or "").partition("@")
        host, _, tld = domain.rpartition(".")
        masked = f"{local[:1]}•••@{(host or domain)[:1]}•••" + (f".{tld}" if host and tld else "")
        await db.email_log.insert_one({
            "at": datetime.now(timezone.utc), "to": masked, "type": _email_type(subject),
            "channel": channel or "", "outcome": outcome,
        })
    except Exception as e:
        logger.warning(f"[mailer] email_log write failed: {type(e).__name__}")


def _email_type(subject: str) -> str:
    """A fixed label for the dashboard. Never the subject itself: subjects
    carry codes and people's names."""
    s = (subject or "").lower()
    for needle, label in (
        ("verification code", "Sign-up code"),
        ("sign-in code", "Sign-in code"),
        ("password reset", "Password reset code"),
        ("your dhara code", "PIN reset code"),
        ("pin was changed", "PIN changed"),
        ("will be deleted on", "Delete account: 30-day notice"),
        ("is active again", "Delete account: cancelled by sign-in"),
        ("has been deleted", "Delete account: done"),
        ("deletion", "Delete-account code"),
        ("invited you", "Safety contact invite"),
        ("started a journey", "Head Out: trip started"),
        ("not checked in", "Head Out: not checked in"),
        ("arrived safely", "Head Out: arrived safely"),
        ("ended their journey", "Head Out: ended before arriving"),
        ("says they are safe", "Head Out: says they are safe"),
        ("added you as family", "Family Journey: invite"),
        ("asked for help", "Asked for help"),
        ("accepted your", "Invite accepted"),
        ("said ok to your", "Invite accepted"),
        ("missed a check-in", "Family Journey: missed check-in"),
        (" is missing", "Missing person: circle asked to help"),
        ("is found", "Missing person: found"),
        (" reached ", "Family Journey: arrived"),
    ):
        if needle in s:
            return label
    return "Other"


async def _in_readers_language(to: str, subject: str, html: str, lang: str | None,
                               chosen_lang: str | None = None) -> tuple[str, str]:
    """The email in the language of the reader's own account, else the one
    chosen for them. English when there is neither, or anything goes wrong."""
    try:
        from services import lang_text
        if not lang:
            from dependencies import db
            lang = await lang_text.language_of_email(db, to, chosen_lang)
        own = lang_text.email(subject, html, lang)
        _assert_safe_email(*own)
        return own
    except Exception as e:
        logger.warning(f"Email kept in English: {type(e).__name__}")
        return subject, html


async def _send_email_now(*, to: str, subject: str, html: str, channel: str | None = None,
                          lang: str | None = None, chosen_lang: str | None = None) -> str | None:
    """Internal helper. `html` always comes from a template in this module.

    `channel` says which outbound policy governs this message. Account mail
    (reset, deletion) keeps the reset channel; a guardian alert passes EMAIL,
    so the two can be switched on and off separately.
    """
    if not email_configured():
        raise HTTPException(503, "Email is not configured on this server.")
    _assert_safe_email(subject, html)
    subject, html = await _in_readers_language(to, subject, html, lang, chosen_lang)
    from services.outbound_guard import record_simulated, should_send, RESET_EMAIL
    if not should_send(channel or RESET_EMAIL):
        # QA / closed-testing-not-live: the message is kept only in this DB's
        # qa_outbox (isolated QA inbox) — nothing is sent.
        return await record_simulated("email", to, {"subject": subject, "html": html})
    if email_provider() == "gmail":
        return await _send_via_gmail(to=to, subject=subject, html=html)
    safe_name = EMAIL_FROM_NAME.replace('"', "").replace("<", "").replace(">", "").strip()
    payload = {
        "from": f"{safe_name} <{EMAIL_FROM_ADDRESS}>",
        "to": [to],
        "subject": subject,
        "html": html,
    }
    if EMAIL_REPLY_TO:
        payload["reply_to"] = EMAIL_REPLY_TO
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                RESEND_API_URL,
                headers={"Authorization": f"Bearer {EMAIL_KEY}"},
                json=payload,
            )
        resp.raise_for_status()
        return resp.json().get("id")
    except httpx.HTTPStatusError as e:
        logger.error(f"Email send failed: {e.response.status_code} {e.response.text}")
        raise HTTPException(502, "Could not send the email. Please try again.")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Email send error: {e}")
        raise HTTPException(502, "Could not send the email. Please try again.")


def _shell(inner: str, notice: bool = False) -> str:
    """notice=True for invites and trip alerts: they carry no code and must not
    say "you can ignore this message" (16 Dec 2026, a missed check-in alert
    should never be ignored)."""
    sender = escape(EMAIL_FROM_NAME or "DHARA")
    if notice:
        foot = (f"Sent by {sender} from a no-reply address, so replies are not read. "
                "We never ask for your password or card details by email, phone or WhatsApp.")
    else:
        foot = (f"Sent by {sender}. We never ask for your password, card details or this "
                "code by email, phone or WhatsApp.")
    return (
        '<table role="presentation" width="100%" style="background:#FDFBF7;padding:24px 0">'
        '<tr><td align="center">'
        '<table role="presentation" width="100%" style="max-width:520px;background:#FFFFFF;'
        'border-radius:12px;padding:28px;font-family:Arial,Helvetica,sans-serif;color:#12203A">'
        f"{inner}"
        '<tr><td style="padding-top:20px;font-size:12px;color:#8A93A6;line-height:18px">'
        f"{foot}<br><br>"
        "&copy; Calviltech Digital Solutions Pvt Ltd"
        "</td></tr>"
        "</table></td></tr></table>"
    )


def password_reset_otp_email(*, name: str, code: str, minutes: int) -> tuple[str, str]:
    """Returns (subject, html) for the password-reset OTP. Fixed template."""
    subject = "Your DHARA password reset code"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "here is the code to reset your DHARA password.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#12203A;'
        'background:#F3EFE7;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
            f'<tr><td style="font-size:14px;line-height:21px;color:#4A5568">This code expires in '
        f"{minutes} minutes and can be used once. Type it into the app to choose a new "
        "password. If you did not ask for it, ignore this email. Your password stays the same."
        "</td></tr>"
    )
    return subject, _shell(inner)


def signup_code_email(*, name: str, code: str, minutes: int) -> tuple[str, str]:
    """Returns (subject, html) for the new-account email code. Fixed template."""
    # 12 Dec (Callistus): mail comes from a calviltech.com mailbox, so the
    # subject must say plainly what it is and which app it is for.
    subject = f"DHARA account verification code: {code}"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "welcome to DHARA. Enter this code in the DHARA app to confirm your email address "
        "and finish creating your account.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#12203A;'
        'background:#F3EFE7;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
        f'<tr><td style="font-size:14px;line-height:21px;color:#4A5568">This code expires in '
        f"{minutes} minutes and can be used once. If you did not create a DHARA account, "
        "ignore this email.</td></tr>"
    )
    return subject, _shell(inner)


def login_code_email(*, name: str, code: str, minutes: int) -> tuple[str, str]:
    """Returns (subject, html) for the code asked when signing in again."""
    subject = f"DHARA sign-in code: {code}"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "enter this code in the DHARA app to sign in.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#12203A;'
        'background:#F3EFE7;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
        f'<tr><td style="font-size:14px;line-height:21px;color:#4A5568">This code expires in '
        f"{minutes} minutes and can be used once. If you are not signing in, someone else may "
        "know your password. Change it now with Forgot password in the app, and do not share "
        "this code.</td></tr>"
    )
    return subject, _shell(inner)


def account_deletion_otp_email(*, name: str, code: str, minutes: int) -> tuple[str, str]:
    """Returns (subject, html) for the account-deletion OTP. Fixed template."""
    subject = "Confirm deletion of your DHARA account"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "use this code to confirm deleting your DHARA account. Your account and its data "
        "will be permanently deleted 30 days after you confirm. Signing in before then "
        "cancels the deletion.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#12203A;'
        'background:#F3EFE7;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
        f'<tr><td style="font-size:14px;line-height:21px;color:#4A5568">This code expires in '
        f"{minutes} minutes and can be used once. If you did not ask for it, ignore this "
        "email. Your account will not be deleted without the code.</td></tr>"
    )
    return subject, _shell(inner)


def account_deletion_scheduled_email(*, name: str, delete_on: str, days: int = 30) -> tuple[str, str]:
    """17 Dec 2026: sent when Delete account starts the 30-day cool-off."""
    subject = f"Your DHARA account will be deleted on {delete_on}"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "we received your request to delete your DHARA account.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:12px">'
        f"Your account and its data will be <b>permanently deleted on {escape(delete_on)}</b>. "
        "Until then you are signed out on every device.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "We keep only the record of your consent, and of any payment you made or complaint "
        "you sent us.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:12px">'
        "<b>Changed your mind?</b> Just sign in to the DHARA app before that date. "
        "The deletion will be cancelled and your account will be active again.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "If you did not ask for this, sign in now to keep your account, then change your password.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


def account_deletion_cancelled_email(*, name: str) -> tuple[str, str]:
    """17 Dec 2026: a sign-in during the cool-off cancelled the deletion."""
    subject = "Welcome back: your DHARA account is active again"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "you signed in to DHARA, so we have cancelled the deletion of your account.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:12px">'
        "Your account is active again and nothing was deleted.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "If this was not you, change your password in the app now.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


def account_deleted_email(*, name: str) -> tuple[str, str]:
    """17 Dec 2026: the 30 days are over and everything has been erased."""
    subject = "Your DHARA account has been deleted"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "the 30 days have passed, so your DHARA account, its data and your sign-in have "
        "now been permanently deleted.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "We keep only the record of your consent, and of any payment you made or complaint "
        "you sent us.</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "You are welcome to create a new account at any time. Thank you for using DHARA.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


def upi_status_email(*, name: str, status: str, message: str) -> tuple[str, str]:
    """B-124: (subject, html) telling the person the result of their UPI
    payment check. Fixed template; `message` is fixed server text."""
    subject = {
        "confirmed": "Your DHARA Pro payment is confirmed",
        "rejected": "We could not confirm your DHARA Pro payment",
    }.get(status, "Update on your DHARA Pro payment")
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")},</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px;padding-top:12px">{escape(message)}</td></tr>'
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "Open the DHARA app to see your account.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


# ── A43/A45: email to a trusted person who does not have DHARA ───────────────
#
# These go to someone who did not sign up: they were named by a DHARA user as
# someone she trusts. So each one says who added them, what it would mean,
# and how to refuse — in the first line, not the small print.


def guardian_invite_email(
    *,
    owner_name: str,
    contact_name: str,
    accept_url: str,
    decline_url: str,
    shares_location: bool,
    expire_days: int = 30,
) -> tuple[str, str]:
    """Invitation to be someone's trusted safety contact, with no app needed.

    New requirements (profile-fields-email-invites):
      • 'who' — owner_name appears in subject AND opening paragraph.
      • 'why' — the safety use-case is explained up front.
      • expiry — the link expires after expire_days days.
      • register CTA — tells them to use the exact phone/email to link.
    """
    subject = f"{owner_name} has invited you to be their safety contact on DHARA"
    shared = (
        f"where {escape(owner_name)} is on a live map and the expected arrival time, only while a journey is on"
        if shares_location else
        "when a journey starts and how it ends, but not a live map"
    )
    o = escape(owner_name)
    silent = f" If {o} sends a silent alert for help, it can include a location." if shares_location else ""
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")}, '
        f"<b>{o}</b> uses DHARA, an app that helps people stay safe when they travel. "
        f"{o} has asked you to be a safety contact.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:14px">'
        f"If you agree, we will tell you by email or WhatsApp when {o} starts a journey, does not "
        f"check in on time, asks for help, or ends the journey. You would see {shared}."
        f"{silent}</td></tr>"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        "You do not need the DHARA app or an account to accept. If you do join DHARA "
        "later, please register with the same phone number and email address so your "
        "safety contacts are linked automatically.</td></tr>"
        '<tr><td align="center" style="padding:22px 0 6px">'
        f'<a href="{escape(accept_url)}" style="background:#12203A;color:#FFFFFF;'
        'text-decoration:none;font-size:16px;font-weight:700;border-radius:10px;'
        'padding:14px 28px;display:inline-block">Yes, I will be a safety contact</a></td></tr>'
        '<tr><td align="center" style="padding-bottom:18px">'
        f'<a href="{escape(decline_url)}" style="color:#4A5568;font-size:14px">'
        "No, do not contact me</a></td></tr>"
        '<tr><td style="font-size:13px;line-height:20px;color:#8A93A6">'
        f"This link expires in {escape(str(expire_days))} days. After that, ask "
        f"{escape(owner_name)} to send a new one. If you do nothing, you will get no alerts.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


def _circle_note(owner_name: str) -> str:
    """Why the reader gets this alert (17 Dec 2026: names the person, no she/her)."""
    return ('<tr><td style="font-size:13px;line-height:20px;color:#8A93A6;padding-top:16px">'
            f"You get this because {escape(owner_name)} added you to their trusted circle on DHARA.</td></tr>")


def guardian_journey_started_email(*, owner_name: str, contact_name: str,
                                   destination: str, expected_time: str,
                                   view_url: str | None) -> tuple[str, str]:
    subject = f"{owner_name} has started a journey"
    link = (
        '<tr><td align="center" style="padding:18px 0">'
        f'<a href="{escape(view_url)}" style="background:#12203A;color:#FFFFFF;'
        'text-decoration:none;font-size:15px;font-weight:700;border-radius:10px;'
        'padding:12px 24px;display:inline-block">Watch live journey</a></td></tr>'
    ) if view_url else ""
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")}, '
        f"<b>{escape(owner_name)}</b> has started a journey to {escape(destination)} and "
        f"expects to arrive by <b>{escape(expected_time)}</b>.</td></tr>"
        f"{link}"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568">'
        f"You do not need to do anything now. If {escape(owner_name)} does not check in on time, "
        "we will email you again.</td></tr>"
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


_NOT_POLICE = ('<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
               "DHARA has not called the police.</td></tr>")


def _last_seen(owner_name: str, last_area: str | None, last_seen_mins: int | None,
               shares_location: bool) -> str:
    o = escape(owner_name)
    if not shares_location:
        return f"{o} has not shared their location with you."
    if last_seen_mins is None and not last_area:
        return f"DHARA has no recent location for {o}."
    if last_seen_mins is None:
        ago = ""
    elif last_seen_mins < 2:
        ago = ", just now"
    elif last_seen_mins < 120:
        ago = f", about {last_seen_mins} minutes ago"
    else:
        ago = f", about {last_seen_mins // 60} hours ago"
    if not last_area or last_area == "Unknown area":      # a position without a place name
        return f"DHARA last had a location for {o}{ago.replace(', about', ' about').replace(', just', ' just')}."
    return f"{o} was last seen in <b>{escape(last_area)}</b>{ago}."


def _call_now(owner_name: str) -> str:
    o = escape(owner_name)
    return ('<tr><td style="font-size:16px;line-height:23px;padding-top:12px">'
            f"<b>Please call {o} now.</b> If you cannot get through and you are worried, "
            "call the police on <b>112</b>.</td></tr>")


def _live_button(view_url: str | None) -> str:
    return (
        '<tr><td align="center" style="padding:18px 0 6px">'
        f'<a href="{escape(view_url)}" style="background:#B3261E;color:#FFFFFF;'
        'text-decoration:none;font-size:16px;font-weight:700;border-radius:10px;'
        'padding:14px 28px;display:inline-block">Watch live journey</a></td></tr>'
    ) if view_url else ""


def guardian_missed_checkin_email(*, owner_name: str, contact_name: str, destination: str,
                                  expected_time: str, last_area: str | None,
                                  last_seen_mins: int | None, view_url: str | None,
                                  shares_location: bool = True) -> tuple[str, str]:
    """The one that matters. Who, what, where, then what to do."""
    o = escape(owner_name)
    subject = f"{owner_name} has not checked in. Please call them"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        '<tr><td style="font-size:18px;line-height:25px;padding-top:12px;font-weight:700">'
        f"⏰ {o} has not checked in</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        f"{o} was going to {escape(destination)} and was due to check in by {escape(expected_time)}.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        f"{_last_seen(owner_name, last_area, last_seen_mins, shares_location)}</td></tr>"
        f"{_call_now(owner_name)}"
        f"{_live_button(view_url)}"
        '<tr><td style="font-size:14px;line-height:21px;color:#4A5568;padding-top:12px">'
        f"People sometimes forget to check in. DHARA cannot tell whether {o} is safe, only "
        "that no check-in came.</td></tr>"
        f"{_NOT_POLICE}"
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def guardian_journey_safe_email(*, owner_name: str, contact_name: str,
                                destination: str, arrived_at: str) -> tuple[str, str]:
    subject = f"{owner_name} has arrived safely"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")}, '
        f"<b>{escape(owner_name)}</b> arrived safely at {escape(destination)} at {escape(arrived_at)}. "
        "The journey is over and the live location is no longer shared. You do not need to do "
        "anything.</td></tr>"
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def guardian_journey_ended_email(*, owner_name: str, contact_name: str) -> tuple[str, str]:
    """She says she is safe and ended the journey; nothing shows she arrived."""
    subject = f"{owner_name} says they are safe and ended their journey"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")}, '
        f"<b>{escape(owner_name)}</b> says they are safe and has ended their journey. "
        "Live location is no longer shared. DHARA has not confirmed that they reached the destination.</td></tr>"
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def guardian_says_safe_email(*, owner_name: str, contact_name: str, said_at: str,
                             view_url: str | None) -> tuple[str, str]:
    """29 Dec 2026: "I'm safe" during a journey. The journey goes on."""
    subject = f"{owner_name} says they are safe"
    link = (
        f'<tr><td align="center" style="padding:18px 0 6px"><a href="{escape(view_url)}" '
        'style="background:#12203A;color:#FFFFFF;text-decoration:none;font-size:16px;'
        'font-weight:700;border-radius:10px;padding:14px 28px;display:inline-block">'
        'Watch live journey</a></td></tr>'
        if view_url else ""
    )
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")}, '
        f"<b>{escape(owner_name)}</b> tapped \"I'm safe\" at {escape(said_at)}. Their journey is still on. "
        "If you are still worried, call them.</td></tr>"
        f"{link}{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def guardian_help_email(*, owner_name: str, contact_name: str, destination: str, asked_at: str,
                        last_area: str | None, view_url: str | None,
                        last_seen_mins: int | None = None,
                        shares_location: bool = True) -> tuple[str, str]:
    """16 Dec 2026: Head Out Help button, by email too."""
    o = escape(owner_name)
    subject = f"{owner_name} asked for help. Please call them now"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        '<tr><td style="font-size:18px;line-height:25px;padding-top:12px;font-weight:700">'
        f"🆘 {o} asked for help</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        f"{o} pressed Help at {escape(asked_at)}, on the way to {escape(destination)}.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        f"{_last_seen(owner_name, last_area, last_seen_mins, shares_location)}</td></tr>"
        f"{_call_now(owner_name)}"
        f"{_live_button(view_url)}"
        f"{_NOT_POLICE}"
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def missing_person_email(*, name: str, age: str, last_seen: str, wearing: str, contact_phone: str,
                         owner_name: str, contact_name: str, view_url: str) -> tuple[str, str]:
    """1 Jan 2027: someone in the trusted circle is asked to help look for a
    missing person. The photo is only on the page, so it goes when they are found."""
    who = (owner_name or "").strip().split(" ")[0]
    first = (name or "").strip().split(" ")[0]
    subject = f"{name} is missing"
    line = '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
    facts = "".join(f"{line}{label}: {escape(value)}</td></tr>" for label, value in (
        ("Age", age), ("Last seen", last_seen), ("Wearing", wearing)) if (value or "").strip())
    contact_phone = (contact_phone or "").strip().replace(" ", "\u00a0")  # one piece, also in Urdu
    call = (f"If you see {escape(first)}, call 112 first. Then call {escape(who)} on {escape(contact_phone)}."
            if contact_phone else f"If you see {escape(first)}, call 112 first.")
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">Dhara</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        '<tr><td style="font-size:18px;line-height:25px;padding-top:12px;font-weight:700">'
        f"🔎 {escape(name)} is missing</td></tr>"
        f"{line}{escape(who)} is asking for your help.</td></tr>"
        f"{facts}"
        f'<tr><td style="font-size:15px;line-height:22px;padding-top:8px;font-weight:700">{call}</td></tr>'
        f'<tr><td align="center" style="padding:18px 0 6px"><a href="{escape(view_url)}" '
        'style="background:#082B4F;color:#FFFFFF;text-decoration:none;font-size:16px;'
        'font-weight:700;border-radius:10px;padding:14px 28px;display:inline-block">'
        'See the photo and details</a></td></tr>'
        f"{_circle_note(owner_name)}"
    )
    return subject, _shell(inner, notice=True)


def missing_found_email(*, name: str, owner_name: str, contact_name: str) -> tuple[str, str]:
    """The same people hear that the person is found. Never where they are."""
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">Dhara</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        '<tr><td style="font-size:18px;line-height:25px;padding-top:12px;font-weight:700">'
        f"✅ {escape(name)} is found</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        "You do not need to look any more. Thank you for your help.</td></tr>"
        f"{_circle_note(owner_name)}"
    )
    return f"{name} is found", _shell(inner, notice=True)


def owner_accepted_email(*, owner_name: str, who: str, family: bool) -> tuple[str, str]:
    """16 Dec 2026: tells the DHARA user that the person they invited said yes."""
    first = (who or "").split()[0] if (who or "").strip() else "Your contact"
    if family:
        subject = f"{first} said OK to your Family Journey invite"
        body = f"{escape(first)} will now get your trip updates on DHARA."
    else:
        subject = f"{first} accepted your DHARA invitation"
        body = f"{escape(who or first)} is now in your trusted circle and will get your Head Out alerts."
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(owner_name or "there")},</td></tr>'
        f'<tr><td style="font-size:17px;line-height:24px;padding-top:12px;font-weight:700">✅ {body}</td></tr>'
        '<tr><td style="font-size:15px;line-height:22px;padding-top:8px">'
        "You can see everyone you have added in the DHARA app.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


# ── Family Journey (16 Dec 2026, Callistus) ──────────────────────────────────
# Family wording: "Asha added you as family for trips", one OK button.
# Trip alerts name only what the user chose for this person; no location.


def family_invite_email(*, owner_name: str, contact_name: str, ok_url: str,
                        expire_days: int = 30) -> tuple[str, str]:
    subject = f"{owner_name} added you as family for trips on DHARA"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        '<tr><td style="font-size:17px;line-height:24px;padding-top:12px;font-weight:700">'
        f"{escape(owner_name)} added you as family for trips.</td></tr>"
        '<tr><td style="font-size:15px;line-height:22px;padding-top:10px">'
        f"Tap OK and you will get a message when {escape(owner_name)} reaches the place, "
        "misses a check-in, or asks for help. The messages do not show a location. You do not need "
        "the DHARA app.</td></tr>"
        '<tr><td align="center" style="padding:22px 0 6px">'
        f'<a href="{escape(ok_url)}" style="background:#12203A;color:#FFFFFF;'
        'text-decoration:none;font-size:17px;font-weight:700;border-radius:12px;'
        'padding:14px 44px;display:inline-block">OK</a></td></tr>'
        '<tr><td style="font-size:13px;line-height:20px;color:#8A93A6;padding-top:12px">'
        f"The button works for {escape(str(expire_days))} days. If you do nothing, you will "
        "get no trip messages.</td></tr>"
    )
    return subject, _shell(inner, notice=True)


def family_alert_email(*, kind: str, owner_name: str, contact_name: str,
                       place: str, when: str) -> tuple[str, str]:
    """kind: arrived | missed_checkin | help_requested."""
    o, p = escape(owner_name), escape(place)
    do = ""
    if kind == "help_requested":
        subject = f"{owner_name} asked for help. Please call them now"
        head = f"🆘 {o} asked for help"
        body = f"{o} asked for help at {escape(when)}, on the trip to {p}."
        do = _call_now(owner_name) + _NOT_POLICE
    elif kind == "missed_checkin":
        subject = f"{owner_name} missed a check-in. Please call them"
        head = f"⏰ {o} missed a check-in"
        body = (f"{o} was due to check in by {escape(when)} on the trip to {p}. "
                "This does not always mean something is wrong.")
        do = _call_now(owner_name) + _NOT_POLICE
    else:
        subject = f"{owner_name} reached {place}"
        head = f"✅ {o} reached {p}"
        body = f"{o} tapped \"I've arrived\" at {escape(when)}."
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">DHARA</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(contact_name or "there")},</td></tr>'
        f'<tr><td style="font-size:18px;line-height:25px;padding-top:12px;font-weight:700">{head}</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px;padding-top:8px">{body}</td></tr>'
        f"{do}"
        '<tr><td style="font-size:13px;line-height:20px;color:#8A93A6;padding-top:16px">'
        f"You get this because {escape(owner_name)} added you as family for trips on DHARA.</td></tr>"
    )
    return subject, _shell(inner, notice=True)
