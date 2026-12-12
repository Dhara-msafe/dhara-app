"""12 Dec 2026: account email (sign-up code, password reset) can go out through
the Gmail API with a Google Cloud service account. No network: the token and
the HTTP call are faked."""
import base64
import email
import json
import os
import sys
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mailer  # noqa: E402

KEY = json.dumps({"type": "service_account", "private_key": "x", "client_email": "a@b.iam.gserviceaccount.com"})


@pytest.fixture
def gmail(monkeypatch):
    monkeypatch.setenv("GMAIL_SERVICE_ACCOUNT_JSON", KEY)
    monkeypatch.setattr(mailer, "GMAIL_SENDER", "no-reply@example.com")
    monkeypatch.setattr(mailer, "EMAIL_FROM_NAME", "DHARA")
    monkeypatch.setattr(mailer, "_gmail_token", AsyncMock(return_value="tok"))
    sent = {}

    class _Resp:
        status_code = 200
        def raise_for_status(self): pass
        def json(self): return {"id": "gm1"}

    class _Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def post(self, url, headers=None, json=None):
            sent.update(url=url, headers=headers, body=json)
            return _Resp()

    monkeypatch.setattr(mailer.httpx, "AsyncClient", _Client)
    import services.outbound_guard as og
    monkeypatch.setattr(og, "should_send", lambda ch: True)
    return sent


def test_provider_order(monkeypatch, gmail):
    assert mailer.email_provider() == "gmail"
    monkeypatch.setattr(mailer, "GMAIL_SENDER", "")
    monkeypatch.setattr(mailer, "EMAIL_KEY", "")
    assert mailer.email_provider() is None
    assert mailer.email_configured() is False


def test_bad_key_is_not_configured(monkeypatch, gmail):
    monkeypatch.setenv("GMAIL_SERVICE_ACCOUNT_JSON", "{not json")
    assert mailer.gmail_configured() is False


@pytest.mark.asyncio
async def test_code_email_goes_through_gmail(gmail):
    subject, html = mailer.signup_code_email(name="Nila", code="123456", minutes=10)
    mid = await mailer.send_email(to="nila@example.com", subject=subject, html=html)
    assert mid == "gm1"
    assert gmail["url"].startswith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
    assert gmail["headers"]["Authorization"] == "Bearer tok"
    raw = base64.urlsafe_b64decode(gmail["body"]["raw"])
    msg = email.message_from_bytes(raw)
    assert msg["To"] == "nila@example.com"
    assert "no-reply@example.com" in msg["From"] and "DHARA" in msg["From"]
    assert "123456" in msg["Subject"]
    html_part = [p for p in msg.walk() if p.get_content_type() == "text/html"][0]
    assert "123456" in html_part.get_payload(decode=True).decode()


@pytest.mark.asyncio
async def test_from_can_be_an_alias(monkeypatch, gmail):
    monkeypatch.setattr(mailer, "GMAIL_FROM", "no-reply@example.org")
    subject, html = mailer.signup_code_email(name="Nila", code="123456", minutes=10)
    await mailer.send_email(to="nila@example.com", subject=subject, html=html)
    msg = email.message_from_bytes(base64.urlsafe_b64decode(gmail["body"]["raw"]))
    assert "no-reply@example.org" in msg["From"]
