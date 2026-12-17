"""
admin_dashboard_router.py
=========================
Admin dashboard for the app operator (12 Dec 2026).

One web page, GET /api/admin/dashboard, plus the JSON it reads from
/api/admin/dash/*. Everything is read-only EXCEPT the testing tools
(delete account, sign out everywhere, unlock sign-in, ...), which exist for
the pre-launch testing period and can be switched off with
ADMIN_TEST_TOOLS=false.

Security rules for this file:
  * Every JSON route needs the ADMIN_KEY in the X-Admin-Key header. The key
    is typed into the page and kept in the browser tab's sessionStorage; it
    is never put in a URL (URLs end up in logs and browser history).
  * Wrong keys are counted per client address; 10 wrong keys in 15 minutes
    locks that address out for 15 minutes.
  * Personal data is masked before it leaves the server: emails as
    r•••@g•••.com, phones as •••• 4410, names as first letter only.
    Free text (error messages) is scrubbed of emails and long digit runs.
  * No secrets, password hashes, codes, tokens, chat contents or locations
    are ever returned.
  * Every testing-tool action is written to admin_audit (action, account id,
    time, result counts) and shown on the dashboard.
"""
from __future__ import annotations

import hmac
import os
import re
import time
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from dependencies import db, logger

router = APIRouter()

# ── Settings ──────────────────────────────────────────────────────────────────

_FAIL_LIMIT = 10
_FAIL_WINDOW = 15 * 60
_fails: dict[str, list[float]] = defaultdict(list)

ACTIONS = {
    "delete": "Delete account and all its data",
    "signout": "Sign out on every phone",
    "unlock": "Unlock sign-in (clear wrong-password lock and code-send limits)",
    "verify_email": "Mark email as confirmed (skip the 6-digit code)",
    "pro_on": "Turn Pro on",
    "pro_off": "Turn Pro off",
    "reset_limits": "Reset today's question limit",
}


def _admin_key() -> str:
    return (os.environ.get("ADMIN_KEY") or "").strip()


def test_tools_enabled() -> bool:
    v = (os.environ.get("ADMIN_TEST_TOOLS") or "").strip().lower()
    return v not in ("0", "false", "no", "off")


def _ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for") or ""
    return xff.split(",")[0].strip() or (request.client.host if request.client else "?")


def _require(request: Request, key: Optional[str]) -> None:
    secret = _admin_key()
    if not secret:
        raise HTTPException(503, "Admin access is not set up on this server (ADMIN_KEY is empty).")
    ip = _ip(request)
    now = time.time()
    recent = [t for t in _fails[ip] if now - t < _FAIL_WINDOW]
    _fails[ip] = recent
    if len(recent) >= _FAIL_LIMIT:
        raise HTTPException(429, "Too many wrong keys. Try again in 15 minutes.")
    if not key or not hmac.compare_digest(key.encode(), secret.encode()):
        _fails[ip].append(now)
        raise HTTPException(401, "Wrong admin key.")


def _require_tools(request: Request, key: Optional[str]) -> None:
    _require(request, key)
    if not test_tools_enabled():
        raise HTTPException(403, "Testing tools are switched off on this server (ADMIN_TEST_TOOLS=false).")


# ── Masking ───────────────────────────────────────────────────────────────────

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_DIGITS_RE = re.compile(r"\+?\d[\d \-]{7,}\d")


def mask_email(email: Optional[str]) -> str:
    email = (email or "").strip()
    local, _, domain = email.partition("@")
    if not local or not domain:
        return ""
    host, _, tld = domain.rpartition(".")
    if not host:
        host, tld = domain, ""
    out = f"{local[0]}•••@{host[0]}•••"
    return out + (f".{tld}" if tld else "")


def mask_phone(phone: Optional[str]) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) < 4:
        return ""
    return f"•••• {digits[-4:]}"


def mask_name(name: Optional[str]) -> str:
    name = (name or "").strip()
    return f"{name[0]}•••" if name else ""


def scrub_text(text: Any, limit: int = 300) -> str:
    s = str(text or "")
    s = _EMAIL_RE.sub(lambda m: mask_email(m.group(0)), s)
    s = _DIGITS_RE.sub(lambda m: mask_phone(m.group(0)) or "••••", s)
    return s[:limit]


_ID_SEG = re.compile(
    r"/(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24}|\d+|[A-Za-z0-9_\-]{20,})(?=/|$)",
    re.I,
)


def norm_path(path: str) -> str:
    """Replace ids/tokens in a path with :id so calls group together and no
    tokens are shown."""
    return _ID_SEG.sub("/:id", path or "")


# ── Time helpers ──────────────────────────────────────────────────────────────

def to_dt(v: Any) -> Optional[datetime]:
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    if isinstance(v, str) and v:
        try:
            d = datetime.fromisoformat(v.replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def iso(v: Any) -> Optional[str]:
    d = to_dt(v)
    return d.isoformat() if d else None


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Page ──────────────────────────────────────────────────────────────────────

_PAGE = Path(__file__).resolve().parent.parent / "admin_dashboard" / "index.html"


@router.get("/admin/dashboard", response_class=HTMLResponse, include_in_schema=False)
async def dashboard_page():
    html = _PAGE.read_text(encoding="utf-8")
    return HTMLResponse(
        html,
        headers={
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
        },
    )


# ── Data ──────────────────────────────────────────────────────────────────────

@router.get("/admin/dash/check")
async def dash_check(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    return {
        "ok": True,
        "test_tools": test_tools_enabled(),
        "api_logging": (os.environ.get("DEBUG_LOG_ENABLED", "").lower() in ("1", "true", "yes")),
        "deployment_env": os.environ.get("DEPLOYMENT_ENV") or "",
        "actions": ACTIONS,
    }


_USER_FIELDS = {
    "_id": 0, "id": 1, "dhara_id": 1, "email": 1, "name": 1, "phone": 1, "state": 1, "is_guest": 1,
    "is_pro": 1, "auth_provider": 1, "email_verified": 1, "created_at": 1,
    "guest_created_at": 1, "language": 1, "token_version": 1,
}


def _is_test_email(email: str) -> bool:
    return bool(re.search(r"^TEST_|^safety_test_|@guest\.dhara\.local", email or "", re.I))


def _how(u: dict) -> str:
    if u.get("is_guest"):
        return "Guest"
    p = (u.get("auth_provider") or "").lower()
    if "google" in p:
        return "Google"
    if u.get("email_verified") is False:
        return "Email (code not entered)"
    return "Email"


def _account_row(u: dict, last_active: Optional[str] = None, locked: bool = False) -> dict:
    return {
        "id": u.get("id"),
        "dhara_id": u.get("dhara_id") or "",
        "created_at": iso(u.get("created_at") or u.get("guest_created_at")),
        "email": "" if u.get("is_guest") else mask_email(u.get("email")),
        "name": mask_name(u.get("name")),
        "phone": mask_phone(u.get("phone")),
        "state": u.get("state") or "",
        "how": _how(u),
        "is_guest": bool(u.get("is_guest")),
        "is_pro": bool(u.get("is_pro")),
        "email_confirmed": u.get("email_verified") is not False,
        "test_account": _is_test_email(u.get("email") or ""),
        "last_active": last_active,
        "locked": locked,
    }


async def _all_users(limit: int = 20000) -> list[dict]:
    return await db.users.find({}, _USER_FIELDS).to_list(limit)


@router.get("/admin/dash/summary")
async def dash_summary(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    now = _now()
    day_ago = now - timedelta(hours=24)
    week_ago = now - timedelta(days=7)
    today = now.strftime("%Y-%m-%d")
    month_ago_day = (now - timedelta(days=30)).strftime("%Y-%m-%d")

    users = await _all_users()
    real = [u for u in users if not u.get("is_guest")]
    created = [to_dt(u.get("created_at") or u.get("guest_created_at")) for u in real]
    acc = {
        "total": len(real),
        "guests": len(users) - len(real),
        "last_24h": sum(1 for d in created if d and d >= day_ago),
        "last_7d": sum(1 for d in created if d and d >= week_ago),
        "pro": sum(1 for u in real if u.get("is_pro")),
        "code_not_entered": sum(1 for u in real if u.get("email_verified") is False),
        "google": sum(1 for u in real if "google" in (u.get("auth_provider") or "").lower()),
    }
    # Sign-ups per day, last 14 days
    by_day = Counter(d.strftime("%Y-%m-%d") for d in created if d and d >= now - timedelta(days=14))
    signups_14d = [
        {"day": (now - timedelta(days=i)).strftime("%Y-%m-%d"),
         "count": by_day.get((now - timedelta(days=i)).strftime("%Y-%m-%d"), 0)}
        for i in range(13, -1, -1)
    ]

    active_today = len(await db.usage_daily.distinct("user_id", {"scope": "user", "day": today}))
    active_30d = len(await db.usage_daily.distinct("user_id", {"scope": "user", "day": {"$gte": month_ago_day}}))
    app_today = await db.usage_daily.find_one({"scope": "app", "day": today}) or {}
    refusals_24h = await db.refusal_events.count_documents({"created_at": {"$gte": day_ago.isoformat()}})

    # API calls (only when request logging is on)
    api = {"enabled": os.environ.get("DEBUG_LOG_ENABLED", "").lower() in ("1", "true", "yes")}
    api["calls_24h"] = await db.debug_logs.count_documents({"ts": {"$gte": day_ago}})
    api["errors_24h"] = await db.debug_logs.count_documents({"ts": {"$gte": day_ago}, "status": {"$gte": 500}})
    api["client_errors_24h"] = await db.debug_logs.count_documents(
        {"ts": {"$gte": day_ago}, "status": {"$gte": 400, "$lt": 500}})
    avg = await db.debug_logs.aggregate([
        {"$match": {"ts": {"$gte": day_ago}}},
        {"$group": {"_id": None, "avg": {"$avg": "$duration_ms"}}},
    ]).to_list(1)
    api["avg_ms"] = round(avg[0]["avg"]) if avg and avg[0].get("avg") is not None else None
    crashes_24h = await db.error_events.count_documents({"created_at": {"$gte": day_ago}})

    # Head Out
    live_trips = await db.safety_journeys.count_documents({"status": "in_progress"})
    trips_24h = await db.safety_journeys.count_documents({"created_at": {"$gte": day_ago.isoformat()}})
    alerts_24h = await db.safety_alerts.count_documents({"created_at": {"$gte": day_ago.isoformat()}})

    # WhatsApp
    wa = Counter()
    async for m in db.whatsapp_messages.find({"created_at": {"$gte": day_ago.isoformat()}},
                                             {"status": 1, "meta_status": 1}):
        wa[(m.get("meta_status") or m.get("status") or "unknown").lower()] += 1

    # Emails (sign-up / reset / delete codes) from the send-limit records
    emails = Counter()
    async for e in db.email_log.find({"at": {"$gte": day_ago}}, {"outcome": 1}):
        emails[(e.get("outcome") or "").split(":")[0] or "unknown"] += 1
    codes_waiting = await db.email_verification_codes.count_documents({})

    return {
        "generated_at": now.isoformat(),
        "accounts": acc,
        "signups_14d": signups_14d,
        "active_today": active_today,
        "active_30d": active_30d,
        "ask_questions_today": int(app_today.get("count", 0)),
        "refusals_24h": refusals_24h,
        "api": api,
        "crashes_24h": crashes_24h,
        "head_out": {"live": live_trips, "started_24h": trips_24h, "alerts_24h": alerts_24h},
        "whatsapp_24h": dict(wa),
        "emails_24h": dict(emails),
        "codes_waiting": codes_waiting,
    }


@router.get("/admin/dash/accounts")
async def dash_accounts(
    request: Request,
    q: str = "",
    show: str = "all",
    limit: int = 200,
    x_admin_key: Optional[str] = Header(None),
):
    """Newest first. `q` finds an account by its FULL email (exact match, any
    case), its account id, its Dhara ID (DH-XXXX-XXXX), or the last 4 digits of its phone. Results are
    still masked."""
    _require(request, x_admin_key)
    limit = max(1, min(limit, 1000))
    flt: dict = {}
    q = (q or "").strip()
    if q:
        if "@" in q:
            flt["email"] = {"$regex": f"^{re.escape(q)}$", "$options": "i"}
        elif re.fullmatch(r"(?i)DH-?[0-9A-Z]{4}-?[0-9A-Z]{4}", q):
            raw = re.sub(r"[^0-9A-Z]", "", q.upper())[2:]
            flt["dhara_id"] = f"DH-{raw[:4]}-{raw[4:]}"
        elif re.fullmatch(r"\d{4}", q):
            flt["phone"] = {"$regex": f"{q}$"}
        else:
            flt["id"] = q
    if show == "guests":
        flt["is_guest"] = True
    elif show == "real":
        flt["is_guest"] = {"$ne": True}
    users = await db.users.find(flt, _USER_FIELDS).to_list(5000)
    users.sort(key=lambda u: to_dt(u.get("created_at") or u.get("guest_created_at"))
               or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    users = users[:limit]
    ids = [u["id"] for u in users if u.get("id")]

    last: dict[str, str] = {}
    async for r in db.usage_daily.aggregate([
        {"$match": {"scope": "user", "user_id": {"$in": ids}}},
        {"$group": {"_id": "$user_id", "day": {"$max": "$day"}}},
    ]):
        last[r["_id"]] = r["day"]
    locked_keys = set()
    now = _now()
    async for d in db.login_attempts.find({"_id": {"$regex": "^account:"}}, {"_id": 1, "lock_until": 1}):
        lu = to_dt(d.get("lock_until"))
        if lu and lu > now:
            locked_keys.add(d["_id"].split(":", 1)[1])
    rows = [
        _account_row(u, last.get(u["id"]), (u.get("email") or "").strip().casefold() in locked_keys)
        for u in users
    ]
    return {"total": len(rows), "accounts": rows}


@router.get("/admin/dash/api-calls")
async def dash_api_calls(request: Request, hours: int = 24, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    hours = max(1, min(hours, 24 * 7))
    now = _now()
    since = now - timedelta(hours=hours)
    per_hour: dict[str, list[int]] = {}
    for i in range(hours - 1, -1, -1):
        h = (now - timedelta(hours=i)).replace(minute=0, second=0, microsecond=0)
        per_hour[h.isoformat()] = [0, 0]
    calls: dict[str, dict] = {}
    recent: list[dict] = []
    status_mix = Counter()
    async for d in db.debug_logs.find(
        {"ts": {"$gte": since}},
        {"ts": 1, "method": 1, "path": 1, "status": 1, "duration_ms": 1},
    ).sort("ts", -1).limit(100000):
        ts = to_dt(d.get("ts"))
        status = int(d.get("status") or 0)
        bad = status >= 500
        if ts:
            k = ts.replace(minute=0, second=0, microsecond=0).isoformat()
            if k in per_hour:
                per_hour[k][0] += 1
                per_hour[k][1] += 1 if bad else 0
        status_mix[f"{status // 100}xx" if status else "?"] += 1
        key = f"{d.get('method', '')} {norm_path(d.get('path', ''))}"
        c = calls.setdefault(key, {"call": key, "count": 0, "total_ms": 0.0, "max_ms": 0.0,
                                   "errors": 0, "client_errors": 0})
        c["count"] += 1
        ms = float(d.get("duration_ms") or 0)
        c["total_ms"] += ms
        c["max_ms"] = max(c["max_ms"], ms)
        c["errors"] += 1 if bad else 0
        c["client_errors"] += 1 if 400 <= status < 500 else 0
        if len(recent) < 100:
            recent.append({"ts": iso(ts), "call": key, "status": status, "ms": round(ms)})
    table = []
    for c in calls.values():
        c["avg_ms"] = round(c["total_ms"] / c["count"]) if c["count"] else 0
        c["max_ms"] = round(c["max_ms"])
        c.pop("total_ms")
        table.append(c)
    table.sort(key=lambda c: c["count"], reverse=True)
    return {
        "enabled": os.environ.get("DEBUG_LOG_ENABLED", "").lower() in ("1", "true", "yes"),
        "hours": hours,
        "per_hour": [{"hour": k, "count": v[0], "errors": v[1]} for k, v in per_hour.items()],
        "status_mix": dict(status_mix),
        "calls": table[:100],
        "recent": recent,
    }


@router.get("/admin/dash/trace")
async def dash_trace(
    request: Request,
    q: str = "",
    failed: bool = False,
    hours: int = 24,
    limit: int = 300,
    x_admin_key: Optional[str] = Header(None),
):
    """Activity trace: each API call with the screen/button that caused it,
    the database reads/writes and outside services it used, and where it
    failed. `q` = full email or account id. Needs DEBUG_LOG_ENABLED=true."""
    _require(request, x_admin_key)
    hours = max(1, min(hours, 24 * 7))
    limit = max(1, min(limit, 1000))
    flt: dict = {"ts": {"$gte": _now() - timedelta(hours=hours)}}
    q = (q or "").strip()
    if q:
        uid = q
        if "@" in q:
            u = await db.users.find_one({"email": {"$regex": f"^{re.escape(q)}$", "$options": "i"}}, {"id": 1})
            uid = (u or {}).get("id") or "__none__"
        flt["user_id"] = uid
    if failed:
        flt["$or"] = [{"status": {"$gte": 400}}, {"fail": {"$ne": None}}]
    rows = []
    async for d in db.debug_logs.find(
        flt,
        {"_id": 0, "ts": 1, "method": 1, "path": 1, "status": 1, "duration_ms": 1, "user_id": 1,
         "error_msg": 1, "stack_trace": 1, "request_id": 1, "session": 1, "screen": 1, "action": 1,
         "platform": 1, "app_version": 1, "db_ops": 1, "db_dropped": 1, "ext_calls": 1, "fail": 1},
    ).sort("ts", -1).limit(limit):
        fail = d.get("fail") or None
        if fail:
            fail = {**fail, "message": scrub_text(fail.get("message"))}
        st = d.get("stack_trace") or ""
        st_lines = [x for x in st.strip().splitlines() if x.strip()]
        rows.append({
            "ts": iso(d.get("ts")),
            "call": f"{d.get('method', '')} {norm_path(d.get('path', ''))}",
            "status": d.get("status"),
            "ms": round(float(d.get("duration_ms") or 0)),
            "account_id": d.get("user_id"),
            "session": d.get("session"),
            "screen": d.get("screen"),
            "action": d.get("action"),
            "platform": d.get("platform"),
            "app_version": d.get("app_version"),
            "db_ops": d.get("db_ops") or [],
            "db_dropped": d.get("db_dropped") or 0,
            "ext_calls": d.get("ext_calls") or [],
            "fail": fail,
            "error": scrub_text(d.get("error_msg") or ""),
            "stack": scrub_text("\n".join(st_lines[-14:]), 2500) if st_lines else "",
        })
    return {"enabled": os.environ.get("DEBUG_LOG_ENABLED", "").lower() in ("1", "true", "yes"),
            "rows": rows}


@router.get("/admin/dash/errors")
async def dash_errors(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    since = _now() - timedelta(days=7)
    crashes = []
    async for e in db.error_events.find({"created_at": {"$gte": since}}).sort("created_at", -1).limit(100):
        tb = e.get("traceback") or ""
        lines = [x for x in tb.strip().splitlines() if x.strip()]
        crashes.append({
            "ts": iso(e.get("created_at")),
            "call": f"{e.get('method', '')} {norm_path(e.get('route', ''))}",
            "status": e.get("status_code") or 500,
            "what": scrub_text(lines[-1] if lines else e.get("error_type", "")),
            "detail": scrub_text("\n".join(lines[-12:]), 2000),
        })
    failed = []
    async for d in db.debug_logs.find(
        {"ts": {"$gte": since}, "status": {"$gte": 400}},
        {"ts": 1, "method": 1, "path": 1, "status": 1, "error_msg": 1, "duration_ms": 1},
    ).sort("ts", -1).limit(200):
        failed.append({
            "ts": iso(d.get("ts")),
            "call": f"{d.get('method', '')} {norm_path(d.get('path', ''))}",
            "status": d.get("status"),
            "what": scrub_text(d.get("error_msg") or ""),
            "ms": round(float(d.get("duration_ms") or 0)),
        })
    client = []
    try:
        async for c in db.client_error_logs.find({}).sort("created_at", -1).limit(50):
            client.append({
                "ts": iso(c.get("created_at") or c.get("ts")),
                "where": scrub_text(c.get("screen") or c.get("route") or c.get("source") or ""),
                "what": scrub_text(c.get("message") or c.get("error") or ""),
            })
    except Exception:
        pass
    return {"crashes": crashes, "failed_calls": failed, "app_errors": client}


@router.get("/admin/dash/head-out")
async def dash_head_out(request: Request, x_admin_key: Optional[str] = Header(None)):
    """Trips and alerts. No destinations, no coordinates, no names."""
    _require(request, x_admin_key)
    trips = []
    async for j in db.safety_journeys.find(
        {}, {"_id": 0, "user_id": 1, "started_at": 1, "expected_checkin_at": 1, "status": 1,
             "safe_at": 1, "incident": 1, "recipient_link_ids": 1, "created_at": 1},
    ).sort("created_at", -1).limit(100):
        trips.append({
            "started_at": iso(j.get("started_at")),
            "due_at": iso(j.get("expected_checkin_at")),
            "status": j.get("status"),
            "safe_at": iso(j.get("safe_at")),
            "incident": bool(j.get("incident")),
            "contacts": len(j.get("recipient_link_ids") or []),
            "account_id": j.get("user_id"),
        })
    by_status = Counter()
    async for j in db.safety_journeys.find({}, {"status": 1}):
        by_status[j.get("status") or "unknown"] += 1
    alerts = []
    async for a in db.safety_alerts.find(
        {}, {"_id": 0, "type": 1, "state": 1, "created_at": 1, "read_at": 1, "acknowledged_at": 1},
    ).sort("created_at", -1).limit(100):
        alerts.append({
            "ts": iso(a.get("created_at")), "type": a.get("type"), "state": a.get("state"),
            "read": bool(a.get("read_at")), "acknowledged": bool(a.get("acknowledged_at")),
        })
    circles = {
        "links": await db.trusted_circle_links.count_documents({}),
        "accepted": await db.trusted_circle_links.count_documents({"status": "accepted"}),
    }
    return {"by_status": dict(by_status), "trips": trips, "alerts": alerts, "circles": circles}


@router.get("/admin/dash/messages")
async def dash_messages(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    wa = []
    async for m in db.whatsapp_messages.find(
        {}, {"_id": 0, "created_at": 1, "template": 1, "alert_type": 1, "to": 1, "status": 1,
             "meta_status": 1, "reason": 1, "http": 1, "error_code": 1, "error": 1},
    ).sort("created_at", -1).limit(200):
        wa.append({
            "ts": iso(m.get("created_at")),
            "template": m.get("template"),
            "alert_type": m.get("alert_type"),
            "to": mask_phone(m.get("to")) if m.get("to") not in (None, "-", "***") else "",
            "status": (m.get("meta_status") or m.get("status") or ""),
            "why": scrub_text(m.get("reason") or m.get("error") or m.get("error_code") or m.get("http") or ""),
        })
    emails = []
    async for e in db.email_log.find({}, {"_id": 0}).sort("at", -1).limit(200):
        emails.append({"ts": iso(e.get("at")), "type": e.get("type") or "", "to": e.get("to") or "",
                       "status": e.get("outcome") or ""})
    pending = []
    async for c in db.email_verification_codes.find({}, {"email": 1, "created_at": 1, "expires_at": 1, "attempts": 1}):
        exp = to_dt(c.get("expires_at"))
        pending.append({
            "to": mask_email(c.get("email")), "sent_at": iso(c.get("created_at")),
            "expired": bool(exp and exp < _now()), "wrong_tries": int(c.get("attempts") or 0),
        })
    return {"whatsapp": wa, "emails": emails[:200], "codes_not_used": pending}


@router.get("/admin/dash/audit")
async def dash_audit(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    rows = await db.admin_audit.find({}, {"_id": 0}).sort("at", -1).to_list(200)
    for r in rows:
        r["at"] = iso(r.get("at"))
    return {"actions": rows}


# ── Testing tools ─────────────────────────────────────────────────────────────

class ActionIn(BaseModel):
    action: str
    confirm: str = ""


class BulkIn(BaseModel):
    confirm: str = ""


async def _audit(action: str, account_id: Optional[str], result: dict) -> None:
    try:
        await db.admin_audit.insert_one({
            "id": str(uuid.uuid4()), "at": _now(), "action": action,
            "account_id": account_id, "result": result,
        })
    except Exception as e:   # bookkeeping must never stop the action
        logger.warning("[admin_dash] audit write failed: %s", type(e).__name__)


# Rows the in-app delete keeps on purpose (consent proof, limits) or never
# links to a user, but which a TEST clean-up should remove too (17 Dec 2026).
_TEST_EXTRA_BY_USER = (
    ("usage_daily", "user_id"), ("consent_log", "user_id"),
    ("push_devices", "user_id"), ("email_verification_codes", "user_id"),
    ("journeys", "user_id"), ("qa_outbox", "target"),
)
# Collections emptied by "Fresh start" (logs and leftovers, never app content).
_FRESH_START_LOGS = (
    "usage_daily", "push_sent", "push_devices", "whatsapp_messages", "consent_log",
    "email_log", "qa_outbox", "journey_stats", "safety_alerts", "shield_pins",
    "shield_pin_codes", "otp_sends", "login_attempts", "sessions", "messages",
    "terms_acknowledgements", "trusted_circle_links", "safety_journeys",
    "email_verification_codes", "refusal_events", "safety_saved_places",
    "bookmarks", "scan_history", "locker_pin_codes", "password_resets",
    "draft_events", "client_error_logs", "account_deletion_otps",
    "data_export_requests", "issue_reports", "women_audit", "journeys",
)


async def _delete_firebase_user(firebase_uid: Optional[str]) -> str:
    """Best effort: delete the Firebase sign-in record too, with the server's
    Firebase service account. Returns deleted | none | not_set_up | failed:<x>."""
    if not firebase_uid:
        return "none"
    project_id = (os.environ.get("FIREBASE_PROJECT_ID") or "").strip()
    try:
        from push import _service_account_info
        info = _service_account_info()
        if not info or not project_id:
            return "not_set_up"
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request as _GReq
        import asyncio
        import httpx
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/identitytoolkit"])
        await asyncio.to_thread(creds.refresh, _GReq())
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(
                f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:delete",
                headers={"Authorization": f"Bearer {creds.token}"},
                json={"localId": firebase_uid},
            )
        if r.status_code < 400:
            return "deleted"
        if "USER_NOT_FOUND" in r.text:
            return "none"
        return f"failed:{r.status_code}"
    except Exception as e:
        return f"failed:{type(e).__name__}"


async def _list_firebase_uids(project_id: str, creds_token: str) -> list:
    import httpx
    uids, page = [], None
    async with httpx.AsyncClient(timeout=20) as client:
        for _ in range(50):
            params = {"maxResults": 1000}
            if page:
                params["nextPageToken"] = page
            r = await client.get(
                f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:batchGet",
                headers={"Authorization": f"Bearer {creds_token}"}, params=params)
            r.raise_for_status()
            body = r.json()
            uids += [u["localId"] for u in body.get("users", []) if u.get("localId")]
            page = body.get("nextPageToken")
            if not page:
                break
    return uids


async def _delete_all_firebase_users() -> dict:
    project_id = (os.environ.get("FIREBASE_PROJECT_ID") or "").strip()
    try:
        from push import _service_account_info
        info = _service_account_info()
        if not info or not project_id:
            return {"firebase": "not_set_up"}
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request as _GReq
        import asyncio
        import httpx
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/identitytoolkit",
                          "https://www.googleapis.com/auth/cloud-platform"])
        await asyncio.to_thread(creds.refresh, _GReq())
        uids = await _list_firebase_uids(project_id, creds.token)
        deleted = 0
        async with httpx.AsyncClient(timeout=30) as client:
            for i in range(0, len(uids), 1000):
                r = await client.post(
                    f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:batchDelete",
                    headers={"Authorization": f"Bearer {creds.token}"},
                    json={"localIds": uids[i:i + 1000], "force": True})
                if r.status_code >= 400:
                    return {"firebase": f"failed:{r.status_code}", "firebase_deleted": deleted}
                errs = len(r.json().get("errors", []) or [])
                deleted += len(uids[i:i + 1000]) - errs
        return {"firebase": "ok", "firebase_deleted": deleted}
    except Exception as e:
        return {"firebase": f"failed:{type(e).__name__}"}


async def _delete_account(user_id: str) -> dict:
    from account_deletion import hard_delete_user
    acct = await db.users.find_one({"id": user_id}, {"_id": 0, "firebase_uid": 1}) or {}
    counts = await hard_delete_user(db, user_id)
    for coll, field in _TEST_EXTRA_BY_USER:
        try:
            counts[coll + "_extra"] = (await db[coll].delete_many({field: user_id})).deleted_count
        except Exception as e:
            logger.warning("[admin_dash] extra clean %s failed: %s", coll, type(e).__name__)
    fb = await _delete_firebase_user(acct.get("firebase_uid"))
    if fb != "none":
        counts["firebase_sign_in"] = fb
    try:
        from push import unregister_device
        await unregister_device(user_id)
    except Exception as e:
        logger.warning("[admin_dash] push unregister failed: %s", type(e).__name__)
    return {k: v for k, v in counts.items() if v}


@router.post("/admin/dash/accounts/{user_id}/action")
async def dash_account_action(
    user_id: str, body: ActionIn, request: Request, x_admin_key: Optional[str] = Header(None),
):
    _require_tools(request, x_admin_key)
    if body.action not in ACTIONS:
        raise HTTPException(400, "Unknown action.")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "email": 1, "is_guest": 1})
    if not user:
        raise HTTPException(404, "Account not found (maybe already deleted).")
    email_key = (user.get("email") or "").strip().casefold()
    result: dict = {}

    if body.action == "delete":
        if body.confirm != "DELETE":
            raise HTTPException(400, "Type DELETE to confirm.")
        result = await _delete_account(user_id)
        await db.email_verification_codes.delete_many({"user_id": user_id})
        if email_key:
            await db.login_attempts.delete_many({"_id": f"account:{email_key}"})
            await db.otp_sends.delete_many({"email": email_key})
    elif body.action == "signout":
        await db.users.update_one({"id": user_id}, {"$inc": {"token_version": 1}})
        result = {"signed_out": 1}
    elif body.action == "unlock":
        a = await db.login_attempts.delete_many({"_id": f"account:{email_key}"}) if email_key else None
        s = await db.otp_sends.delete_many({"email": email_key}) if email_key else None
        result = {"lock_cleared": a.deleted_count if a else 0, "send_limits_cleared": s.deleted_count if s else 0}
    elif body.action == "verify_email":
        await db.users.update_one({"id": user_id}, {"$set": {"email_verified": True}})
        c = await db.email_verification_codes.delete_many({"user_id": user_id})
        result = {"confirmed": 1, "codes_removed": c.deleted_count}
    elif body.action in ("pro_on", "pro_off"):
        on = body.action == "pro_on"
        await db.users.update_one({"id": user_id}, {"$set": {
            "is_pro": on, "pro_since": _now().isoformat() if on else None}})
        result = {"is_pro": on}
    elif body.action == "reset_limits":
        day = _now().strftime("%Y-%m-%d")
        r = await db.usage_daily.update_many(
            {"scope": "user", "user_id": user_id, "day": day}, {"$set": {"count": 0}})
        await db.users.update_one({"id": user_id}, {"$set": {"guest_question_count": 0, "pro_samples_used": 0}})
        result = {"counters_reset": r.modified_count}

    await _audit(body.action, user_id, result)
    logger.info("[admin_dash] action=%s account=%s", body.action, user_id)
    return {"ok": True, "action": body.action, "label": ACTIONS[body.action], "result": result}


@router.post("/admin/dash/guests/delete-all")
async def dash_delete_guests(body: BulkIn, request: Request, x_admin_key: Optional[str] = Header(None)):
    _require_tools(request, x_admin_key)
    if body.confirm != "DELETE GUESTS":
        raise HTTPException(400, "Type DELETE GUESTS to confirm.")
    ids = [u["id"] async for u in db.users.find({"is_guest": True}, {"id": 1}) if u.get("id")]
    for uid in ids:
        await _delete_account(uid)
    result = {"guests_deleted": len(ids)}
    await _audit("delete_all_guests", None, result)
    return {"ok": True, "result": result}


@router.post("/admin/dash/fresh-start")
async def dash_fresh_start(body: BulkIn, request: Request, x_admin_key: Optional[str] = Header(None)):
    """TEST ONLY: delete every account (and its files), every Firebase sign-in,
    and empty the user/log collections. App content (laws, settings), the
    admin action log and debug_logs are kept."""
    _require_tools(request, x_admin_key)
    if body.confirm != "FRESH START":
        raise HTTPException(400, "Type FRESH START to confirm.")
    ids = [u["id"] async for u in db.users.find({}, {"id": 1}) if u.get("id")]
    for uid in ids:
        await _delete_account(uid)
    leftover_users = (await db.users.delete_many({})).deleted_count
    emptied = {}
    for name in _FRESH_START_LOGS:
        try:
            n = (await db[name].delete_many({})).deleted_count
            if n:
                emptied[name] = n
        except Exception as e:
            emptied[name] = f"failed:{type(e).__name__}"
    result = {"accounts_deleted": len(ids) + leftover_users, "emptied": emptied}
    result.update(await _delete_all_firebase_users())
    await _audit("fresh_start", None, result)
    return {"ok": True, "result": result}



# ── WhatsApp number setup (17 Dec 2026) ──────────────────────────────────────
# One-time registration of a business-owned number (status "Pending" in
# WhatsApp Manager). The admin types the phone number ID and their own
# 6-digit PIN on /api/admin/whatsapp-number; the server uses its own token.

class _WaRegisterIn(BaseModel):
    phone_number_id: str
    pin: str


@router.get("/admin/dash/whatsapp/number/{phone_number_id}")
async def admin_whatsapp_number(phone_number_id: str, request: Request,
                                x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    from services import whatsapp as wa
    return await wa.phone_number_info(phone_number_id.strip())


@router.get("/admin/dash/whatsapp/token")
async def admin_whatsapp_token(request: Request, x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    from services import whatsapp as wa
    return await wa.token_info()


@router.post("/admin/dash/whatsapp/register")
async def admin_whatsapp_register(body: _WaRegisterIn, request: Request,
                                  x_admin_key: Optional[str] = Header(None)):
    _require(request, x_admin_key)
    from services import whatsapp as wa
    res = await wa.register_number(body.phone_number_id.strip(), body.pin.strip())
    try:
        await db.admin_audit.insert_one({
            "id": str(uuid.uuid4()), "at": datetime.now(timezone.utc).isoformat(),
            "action": "whatsapp_register", "target": body.phone_number_id.strip(),
            "ok": bool(res.get("ok")), "ip": _ip(request),
        })
    except Exception:
        pass
    return res


_WA_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Register WhatsApp number</title><style>
body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f4f0;margin:0;padding:32px 16px;color:#1b1b1b}
main{max-width:460px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 4px 20px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0 0 6px}p{color:#555;font-size:14px;line-height:1.45}
label{display:block;font-size:13px;font-weight:600;margin:14px 0 4px}
input{width:100%;box-sizing:border-box;padding:10px 12px;font-size:16px;border:1px solid #ccc;border-radius:10px}
button{margin-top:16px;padding:11px 16px;font-size:15px;border:0;border-radius:10px;background:#5b2bbf;color:#fff;cursor:pointer}
button.alt{background:#eee;color:#222;margin-right:8px}
pre{background:#f3f3f3;border-radius:10px;padding:12px;white-space:pre-wrap;font-size:13px;min-height:20px}
</style></head><body><main>
<h1>Register a WhatsApp number</h1>
<p>For a number you added yourself that shows <b>Pending</b> in WhatsApp Manager. The server uses its own
WhatsApp token. The PIN becomes the number's two-step PIN: choose 6 digits and keep them safe.
Nothing you type here is stored.</p>
<label for="k">Admin key</label><input id="k" type="password" autocomplete="off">
<label for="id">Phone number ID</label><input id="id" inputmode="numeric" autocomplete="off">
<label for="pin">6-digit PIN</label><input id="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off">
<button class="alt" id="tok" type="button">Check token</button><button class="alt" id="chk" type="button">Check status</button><button id="reg" type="button">Register</button>
<pre id="out"></pre></main><script>
const $=i=>document.getElementById(i);const out=$("out");
async function call(url,opt){out.textContent="Working...";try{const r=await fetch(url,Object.assign({headers:{"X-Admin-Key":$("k").value,"Content-Type":"application/json"}},opt||{}));
const j=await r.json().catch(()=>({}));out.textContent=JSON.stringify(j,null,2);}catch(e){out.textContent="Could not reach the server."}}
$("tok").onclick=()=>call("/api/admin/dash/whatsapp/token");
$("chk").onclick=()=>call("/api/admin/dash/whatsapp/number/"+encodeURIComponent($("id").value.trim()));
$("reg").onclick=()=>{if(!/^\\d{6}$/.test($("pin").value)){out.textContent="The PIN must be exactly 6 digits.";return}
call("/api/admin/dash/whatsapp/register",{method:"POST",body:JSON.stringify({phone_number_id:$("id").value.trim(),pin:$("pin").value})}).then(()=>{$("pin").value=""})};
</script></body></html>"""


@router.get("/admin/whatsapp-number", response_class=HTMLResponse, include_in_schema=False)
async def admin_whatsapp_number_page():
    return HTMLResponse(_WA_PAGE, headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex",
                                           "Referrer-Policy": "no-referrer"})
