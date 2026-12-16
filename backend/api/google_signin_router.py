"""
"Continue with Google", through Firebase, with no Emergent and no native SDK.

The whole Google step runs on our server, so the app needs no Google SDK and
no Android signing fingerprint (SHA-1): the same build works on Android, iOS
and the web.

    1. App opens   GET  /api/auth/google/start?return=<app link>
       -> we redirect to Google's account chooser.
    2. Google sends the user back to
                   GET  /api/auth/google/callback?code=...&state=...
       -> we swap the code for a Google ID token, sign that into Firebase
          (accounts:signInWithIdp), verify Firebase's token exactly like the
          email sign-in does, and find / link / create the DHARA account.
       -> we redirect to the app link with a one-time code (never the session
          token itself, which would end up in browser history).
    3. App calls   POST /api/auth/google/finish {code}
       -> {token, user, is_new}, the normal DHARA session.

Configuration (backend environment)
  GOOGLE_OAUTH_CLIENT_ID      the "Web client" OAuth ID Firebase creates when
  GOOGLE_OAUTH_CLIENT_SECRET  Google sign-in is enabled (Firebase console >
                              Authentication > Sign-in method > Google).
  FIREBASE_WEB_API_KEY        the project's web API key (public identifier).
  PUBLIC_BASE_URL             this backend's https address; Google redirects to
                              PUBLIC_BASE_URL/api/auth/google/callback, which
                              must be listed on the OAuth client.
  FIREBASE_PROJECT_ID         as for email sign-in.
Any of these missing -> /start answers 503 and nothing else changes.
"""
from __future__ import annotations

import hashlib
import logging
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlencode, urlparse, parse_qsl, urlunparse

import httpx
import jwt
from fastapi import APIRouter, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from config.settings import JWT_SECRET, JWT_ALG
from dependencies import db
from api import firebase_auth_router as fa

logger = logging.getLogger("dhara.google_signin")
router = APIRouter()

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
FIREBASE_IDP_URL = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp"
STATE_TTL_SECONDS = 600
HANDOFF_TTL_SECONDS = 120
# App links the flow may return to. Web pages are allowed only on this
# backend's own host (the self-hosted web app) or localhost while developing.
APP_SCHEMES = ("dhara", "msafelegalaid", "exp", "exps")


def _env(name: str) -> str:
    return (os.environ.get(name) or "").strip()


def _base_url() -> str:
    raw = _env("PUBLIC_BASE_URL").rstrip("/")
    return raw if raw.startswith("https://") else ""


def google_configured() -> bool:
    return all((
        _env("GOOGLE_OAUTH_CLIENT_ID"), _env("GOOGLE_OAUTH_CLIENT_SECRET"),
        _env("FIREBASE_WEB_API_KEY"), _base_url(), fa.firebase_enabled(),
    ))


def _callback_url() -> str:
    return _base_url() + "/api/auth/google/callback"


def return_url_allowed(url: str) -> bool:
    """Only send people (and their one-time code) back to our own app."""
    try:
        u = urlparse(url)
    except Exception:
        return False
    if u.scheme in APP_SCHEMES:
        return True
    if u.scheme == "https" and _base_url():
        return u.netloc == urlparse(_base_url()).netloc
    if u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1"):
        return True
    return False


def with_params(url: str, **params: str) -> str:
    u = urlparse(url)
    q = dict(parse_qsl(u.query))
    q.update(params)
    return urlunparse(u._replace(query=urlencode(q)))


def make_state(return_url: str, now: Optional[float] = None) -> str:
    now = time.time() if now is None else now
    return jwt.encode(
        {"ret": return_url, "n": secrets.token_urlsafe(8), "exp": int(now) + STATE_TTL_SECONDS, "typ": "g-state"},
        JWT_SECRET, algorithm=JWT_ALG,
    )


def read_state(state: str) -> Optional[str]:
    try:
        payload = jwt.decode(state, JWT_SECRET, algorithms=[JWT_ALG])
    except Exception:
        return None
    if payload.get("typ") != "g-state":
        return None
    ret = payload.get("ret") or ""
    return ret if return_url_allowed(ret) else None


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


# ── 1. Start ─────────────────────────────────────────────────────────────────

@router.get("/auth/google/start")
async def google_start(return_url: str = Query("", alias="return")):
    if not google_configured():
        raise HTTPException(503, "Google sign-in is not configured")
    if not return_url_allowed(return_url):
        raise HTTPException(400, "Invalid return address")
    params = {
        "client_id": _env("GOOGLE_OAUTH_CLIENT_ID"),
        "redirect_uri": _callback_url(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": make_state(return_url),
        "prompt": "select_account",
    }
    return RedirectResponse(GOOGLE_AUTH_URL + "?" + urlencode(params), status_code=302)


# ── 2. Callback from Google ──────────────────────────────────────────────────

async def _google_id_token(code: str) -> str:
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.post(GOOGLE_TOKEN_URL, data={
            "code": code,
            "client_id": _env("GOOGLE_OAUTH_CLIENT_ID"),
            "client_secret": _env("GOOGLE_OAUTH_CLIENT_SECRET"),
            "redirect_uri": _callback_url(),
            "grant_type": "authorization_code",
        })
    if r.status_code != 200:
        raise RuntimeError(f"google token exchange HTTP {r.status_code}")
    tok = (r.json() or {}).get("id_token")
    if not tok:
        raise RuntimeError("google returned no id_token")
    return tok


async def _firebase_id_token(google_id_token: str) -> str:
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.post(
            FIREBASE_IDP_URL, params={"key": _env("FIREBASE_WEB_API_KEY")},
            json={
                "postBody": urlencode({"id_token": google_id_token, "providerId": "google.com"}),
                "requestUri": _base_url(),
                "returnSecureToken": True,
                "returnIdpCredential": True,
            },
        )
    if r.status_code != 200:
        msg = ((r.json() or {}).get("error") or {}).get("message", "") if r.content else ""
        raise RuntimeError(f"firebase signInWithIdp HTTP {r.status_code} {msg[:60]}")
    tok = (r.json() or {}).get("idToken")
    if not tok:
        raise RuntimeError("firebase returned no idToken")
    return tok


_handoff_index_ready = False


async def _store_handoff(session: dict) -> str:
    global _handoff_index_ready
    if not _handoff_index_ready:
        try:  # unused codes are removed by Mongo shortly after they expire
            await db.google_handoff.create_index("expires_at", expireAfterSeconds=0, name="google_handoff_ttl")
            await db.google_handoff.create_index("code_hash", unique=True, name="google_handoff_code")
            _handoff_index_ready = True
        except Exception as e:
            logger.warning("[google] handoff index creation failed: %s", type(e).__name__)
    code = secrets.token_urlsafe(32)
    await db.google_handoff.insert_one({
        "code_hash": _hash(code),
        "session": session,
        "expires_at": datetime.now(timezone.utc) + timedelta(seconds=HANDOFF_TTL_SECONDS),
    })
    return code


@router.get("/auth/google/callback")
async def google_callback(code: str = "", state: str = "", error: str = ""):
    ret = read_state(state)
    if not ret:
        raise HTTPException(400, "This sign-in link has expired. Please try again.")
    if error or not code:
        # The person closed or cancelled Google's chooser.
        return RedirectResponse(with_params(ret, google_error="cancelled"), status_code=302)
    try:
        g_tok = await _google_id_token(code)
        fb_tok = await _firebase_id_token(g_tok)
        claims = await run_in_threadpool(fa._verify_sync, fb_tok)
        # Google sign-in has always counted as accepting the terms shown on the
        # sign-in screen; the acknowledgement is logged with source "google".
        body = fa.FirebaseSignInIn(id_token=fb_tok, terms_accepted=True)
        session = await fa.session_from_claims(claims, body, None, source="google")
    except HTTPException as e:
        detail = e.detail if isinstance(e.detail, str) else "Google sign-in failed."
        return RedirectResponse(with_params(ret, google_error=detail[:200]), status_code=302)
    except Exception as e:
        logger.warning("[google] sign-in failed: %s", str(e)[:120])
        return RedirectResponse(with_params(ret, google_error="Google sign-in failed. Please try again."), status_code=302)
    handoff = await _store_handoff(session)
    return RedirectResponse(with_params(ret, google_code=handoff), status_code=302)


# ── 3. Finish (app swaps the one-time code for the session) ──────────────────

class GoogleFinishIn(BaseModel):
    code: str = Field(min_length=20, max_length=200)


@router.post("/auth/google/finish")
async def google_finish(body: GoogleFinishIn):
    doc = await db.google_handoff.find_one_and_delete({"code_hash": _hash(body.code)})
    if not doc:
        raise HTTPException(401, "This sign-in has expired. Please try again.")
    exp = doc.get("expires_at")
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp is None or exp < datetime.now(timezone.utc):
        raise HTTPException(401, "This sign-in has expired. Please try again.")
    return doc["session"]
