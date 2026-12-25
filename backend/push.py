"""
Push notifications sent directly through our own Firebase Cloud Messaging
project (FCM HTTP v1 API). No relay, no Emergent dependency.

How it fits together
  * The app (src/push.ts) asks the OS for its native device token
    (getDevicePushTokenAsync). On Android that IS an FCM registration token.
  * POST /api/register-push calls register_device(), which stores
    {user_id, platform, token} in the `push_devices` collection.
  * send_push(recipients=[user_id...], data={title, message, ...}) looks up
    every token for those users and sends one FCM message per token.
  * Tokens FCM reports as dead (UNREGISTERED / invalid) are deleted, so the
    collection cleans itself up.

Configuration (backend environment)
  FIREBASE_SERVICE_ACCOUNT_JSON  the service-account key JSON from Firebase
                                 console > Project settings > Service accounts.
                                 Raw JSON or base64 of it. Never logged, never
                                 sent to the client.
  FCM_PROJECT_ID                 optional; defaults to the key's project_id.
                                 (Deliberately NOT FIREBASE_PROJECT_ID: that one
                                 names the sign-in project, which may differ.)

iOS: getDevicePushTokenAsync returns an APNs token on iOS, which FCM cannot
address directly. iOS tokens are stored (so nothing breaks) but skipped at
send time until the iOS follow-up wires APNs into Firebase.

Public API is unchanged from the old relay module: register_device,
unregister_device, send_push, plus push_configured() for health checks.
Callers MUST keep wrapping these in try/except: a push failure must never
block the action that triggered it.
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time
from datetime import datetime, timezone

import httpx

from services.outbound_guard import (
    record_simulated, should_send_to, split_recipients, PUSH,
)

logger = logging.getLogger("push")

FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
FCM_SEND_URL = "https://fcm.googleapis.com/v1/projects/{project}/messages:send"
ANDROID_URGENT_CHANNEL_ID = "safety-urgent"   # 18 Dec 2026: loud, top priority (src/push.ts)
ANDROID_CHANNEL_ID = "default"   # created by the app (src/push.ts) and expo-notifications plugin
SENDABLE_PLATFORMS = ("android",)
MAX_TOKENS_PER_USER = 5          # newest kept; older phones drop off

_creds = None
_creds_lock = asyncio.Lock()
_indexes_ready = False


# ── Credentials ──────────────────────────────────────────────────────────────

def _service_account_info() -> dict | None:
    raw = (os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON") or "").strip()
    if not raw:
        return None
    try:
        if not raw.startswith("{"):
            raw = base64.b64decode(raw).decode("utf-8")
        info = json.loads(raw)
    except Exception:
        logger.error("[push] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64 JSON")
        return None
    if info.get("type") != "service_account" or not info.get("private_key"):
        logger.error("[push] FIREBASE_SERVICE_ACCOUNT_JSON is not a service-account key")
        return None
    return info


def _project_id() -> str | None:
    explicit = (os.environ.get("FCM_PROJECT_ID") or "").strip()
    if explicit:
        return explicit
    info = _service_account_info()
    return info.get("project_id") if info else None


def push_configured() -> bool:
    return _service_account_info() is not None and bool(_project_id())


async def _access_token() -> str:
    """OAuth2 token for FCM, cached and refreshed ~5 minutes before expiry."""
    global _creds
    async with _creds_lock:
        if _creds is None:
            info = _service_account_info()
            if info is None:
                raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON missing or invalid")
            from google.oauth2 import service_account
            _creds = service_account.Credentials.from_service_account_info(info, scopes=[FCM_SCOPE])
        expiry = getattr(_creds, "expiry", None)
        stale = (not _creds.valid) or (
            expiry is not None and expiry.replace(tzinfo=timezone.utc).timestamp() - time.time() < 300
        )
        if stale:
            from google.auth.transport.requests import Request
            await asyncio.to_thread(_creds.refresh, Request())
        return _creds.token


# ── Token store ──────────────────────────────────────────────────────────────

def _db():
    from dependencies import db  # lazy: avoids an import cycle at startup
    return db


async def _ensure_indexes(db) -> None:
    global _indexes_ready
    if _indexes_ready:
        return
    try:
        await db.push_devices.create_index("token", unique=True, name="push_devices_token")
        await db.push_devices.create_index("user_id", name="push_devices_user")
        await db.push_sent.create_index("key", unique=True, name="push_sent_key")
        await db.push_sent.create_index("created_at", expireAfterSeconds=7 * 86400, name="push_sent_ttl")
        _indexes_ready = True
    except Exception as e:  # never block a send on index creation
        logger.warning("[push] index creation failed: %s", type(e).__name__)


async def register_device(user_id: str, platform: str, device_token: str) -> dict:
    """Store (or move) this device token to this user. Called by POST /api/register-push.

    A32: an account on the pilot allow-list registers for real even while the
    profile disables push for everyone else.
    """
    if not should_send_to(PUSH, user_id):
        await record_simulated("push_register", user_id, {"platform": platform})
        return {"status": "simulated"}
    token = (device_token or "").strip()
    if not token or len(token) > 4096:
        raise ValueError("device_token missing or too long")
    db = _db()
    await _ensure_indexes(db)
    now = datetime.now(timezone.utc)
    # A token belongs to one phone; if another account signed in on it, it moves.
    await db.push_devices.update_one(
        {"token": token},
        {"$set": {"user_id": user_id, "platform": (platform or "")[:20], "updated_at": now},
         "$setOnInsert": {"created_at": now}},
        upsert=True,
    )
    # Keep only the newest few tokens per user.
    old = await db.push_devices.find(
        {"user_id": user_id}, {"_id": 0, "token": 1}
    ).sort("updated_at", -1).skip(MAX_TOKENS_PER_USER).to_list(100)
    if old:
        await db.push_devices.delete_many({"token": {"$in": [d["token"] for d in old]}})
    return {"status": "registered"}


async def unregister_device(user_id: str) -> None:
    """Forget every device token for this user (account deletion)."""
    if not should_send_to(PUSH, user_id):
        await record_simulated("push_unregister", user_id, {})
        return
    await _db().push_devices.delete_many({"user_id": user_id})


# ── Sending ──────────────────────────────────────────────────────────────────

def _build_message(token: str, data: dict) -> dict:
    """FCM v1 message. `data` values must all be strings."""
    str_data = {
        str(k): (v if isinstance(v, str) else json.dumps(v))
        for k, v in data.items() if v is not None
    }
    urgent = str(data.get("urgent") or "") == "1"
    note: dict = {
        "channel_id": ANDROID_URGENT_CHANNEL_ID if urgent else ANDROID_CHANNEL_ID,
        "sound": "default",
        # 18 Dec 2026 (Callistus): clear and loud. Heads-up banner, shown
        # in full on the lock screen (the text never holds a location).
        "notification_priority": "PRIORITY_MAX" if urgent else "PRIORITY_HIGH",
        "visibility": "PUBLIC",
    }
    colour = str(data.get("color") or "")
    if colour.startswith("#") and len(colour) == 7:
        note["color"] = colour
    if str_data.get("categoryId"):
        # 22 Dec 2026: a push with buttons (e.g. invite Accept / Decline). A
        # "notification" message is drawn by Android itself, without buttons;
        # a data-only one is drawn by the app (expo-notifications reads
        # title / message / categoryId / channelId from the data), which adds
        # the buttons registered for that category. Older apps still show it,
        # just without the buttons.
        str_data.setdefault("channelId", note["channel_id"])
        if note.get("color"):
            str_data.setdefault("color", note["color"])
        return {
            "message": {
                "token": token,
                "data": str_data,
                "android": {"priority": "HIGH"},
            }
        }
    return {
        "message": {
            "token": token,
            "notification": {"title": str(data["title"]), "body": str(data["message"])},
            "data": str_data,
            "android": {"priority": "HIGH", "notification": note},
        }
    }


def _is_dead_token(resp: httpx.Response) -> bool:
    if resp.status_code == 404:
        return True
    if resp.status_code != 400:
        return False
    try:
        err = resp.json().get("error", {})
    except Exception:
        return False
    for d in err.get("details", []) or []:
        if d.get("errorCode") in ("UNREGISTERED", "INVALID_ARGUMENT"):
            return True
    return "registration token" in (err.get("message") or "").lower()


async def _claim_idempotency(db, key: str) -> bool:
    """True the first time `key` is seen (within 7 days), False on a repeat."""
    try:
        await db.push_sent.insert_one({"key": key, "created_at": datetime.now(timezone.utc)})
        return True
    except Exception as e:
        if "duplicate key" in str(e).lower() or type(e).__name__ == "DuplicateKeyError":
            return False
        return True  # store hiccup: better a rare duplicate than a lost safety alert


async def send_push(recipients: list[str], data: dict, idempotency_key: str | None = None,
                    lang: str | None = None) -> None:
    """Send `data` (must include title and message) to every registered
    Android device of each user_id in `recipients`. `lang` is the language
    picked for these people, instead of the one saved on their account.

    Raises RuntimeError if FCM is not configured or every send failed, so the
    caller's try/except can log it. Partial failures are logged, not raised.
    """
    if not recipients:
        return
    if "title" not in data or "message" not in data:
        raise ValueError("data must include title and message")
    # 21 Dec 2026: every notification is also saved for the bell on Home
    # (services/inbox.py), before and whatever happens with FCM.
    from services import inbox
    await inbox.record(recipients, data, idempotency_key)
    if idempotency_key and str(data.get("inbox") or "") != "0":
        # Lets the app mark the saved copy as opened when this push is tapped.
        data = {**data, "inbox_key": idempotency_key}
    allowed, blocked = split_recipients(PUSH, recipients)
    if blocked:
        await record_simulated("push", ",".join(blocked), {"data": data, "idempotency_key": idempotency_key})
    if not allowed:
        return
    project = _project_id()
    if not push_configured() or not project:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON missing or invalid")

    db = _db()
    await _ensure_indexes(db)
    if idempotency_key and not await _claim_idempotency(db, idempotency_key):
        logger.info("[push] duplicate idempotency key, skipped")
        return

    devices = await db.push_devices.find(
        {"user_id": {"$in": list(allowed)}}, {"_id": 0, "user_id": 1, "token": 1, "platform": 1}
    ).to_list(1000)
    devices = [d for d in devices if (d.get("platform") or "").lower() in SENDABLE_PLATFORMS]
    targets = [d["token"] for d in devices]
    if not targets:
        logger.info("[push] no Android device registered for %d recipient(s)", len(allowed))
        return

    # Each person reads it in the language of their own account. The saved copy
    # for the bell stays English: the app translates it on screen.
    from services import lang_text
    languages = await lang_text.languages_of(db, list({d.get("user_id") for d in devices}))
    if lang:
        languages = {d.get("user_id"): lang for d in devices}
    texts = {lang: lang_text.push_data(data, lang) for lang in {"en", *languages.values()}}

    access = await _access_token()
    url = FCM_SEND_URL.format(project=project)
    sent, failed, dead = 0, 0, []
    async with httpx.AsyncClient(timeout=10.0, headers={"Authorization": f"Bearer {access}"}) as client:
        results = await asyncio.gather(
            *(client.post(url, json=_build_message(d["token"], texts[languages.get(d.get("user_id"), "en")]))
              for d in devices),
            return_exceptions=True,
        )
    for token, res in zip(targets, results):
        if isinstance(res, Exception):
            failed += 1
            continue
        if res.status_code == 200:
            sent += 1
        elif _is_dead_token(res):
            dead.append(token)
        else:
            failed += 1
            logger.warning("[push] FCM send failed: HTTP %s", res.status_code)
    if dead:
        await db.push_devices.delete_many({"token": {"$in": dead}})
    logger.info("[push] sent=%d failed=%d removed_dead=%d", sent, failed, len(dead))
    if sent == 0 and failed > 0:
        if idempotency_key:  # let a retry through: nothing was delivered
            await db.push_sent.delete_one({"key": idempotency_key})
        raise RuntimeError("Push provider unavailable")
