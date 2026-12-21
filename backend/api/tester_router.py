"""Tester checklist on testing.askdhara.in (21 Dec 2026, Callistus).

The APK tester checklist page is hosted by this server. Only people on the QA
testers list (admin dashboard "QA testers" tab, or the RAG_QA_USERS setting)
can sign in: they type the email of their DHARA account, get a 6-digit code by
email, and from then on every tick, problem level and note is saved here, one
record per tester per build. The admin dashboard "Tester results" tab reads
the records. The PDF download stays in the page.

Routes (all under /api):
  GET  /testing/                 the checklist page (Caddy maps testing.askdhara.in/ here)
  POST /testing/code             {email} -> emails a code (QA testers only)
  POST /testing/verify           {email, code} -> tester token
  GET  /testing/me               who is signed in + their saved builds
  GET  /testing/run?build=...    this tester's saved results for one build
  PUT  /testing/run              save results (auto-save from the page)
  GET  /admin/dash/tester-runs           list (X-Admin-Key)
  GET  /admin/dash/tester-runs/{run_id}  one run in full (X-Admin-Key)

Tester tokens are signed with a key derived from JWT_SECRET but different from
it, and carry scope "tester", so they can never be used as app sessions (and
app sessions can't be used here). Removing someone from the QA testers list
locks them out at once, because every request checks the list again.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from typing import Any, Optional

import jwt
from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from dependencies import db, hash_pw, check_pw
from config.settings import JWT_SECRET, JWT_ALG

logger = logging.getLogger("dhara.tester")

router = APIRouter()

PAGE_PATH = Path(__file__).resolve().parent.parent / "testing" / "index.html"
CODES = "tester_codes"
RUNS = "tester_runs"
SEND_KIND = "tester_code"
CODE_TTL_MINUTES = 10
CODE_MAX_ATTEMPTS = 5
TOKEN_DAYS = 30
MAX_BODY_BYTES = 300_000
MAX_NOTE = 2000
_BUILD_RE = re.compile(r"^[A-Za-z0-9._\- ]{1,60}$")
_ID_RE = re.compile(r"^[A-Za-z0-9._:\- ]{1,140}$")
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,}$")

GENERIC_SENT = ("If this email belongs to a DHARA account on the testers list, "
                "a 6-digit code is on its way. Check your inbox (and spam).")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _tester_key() -> str:
    return f"{JWT_SECRET}:tester-checklist"


# ── Who is a tester ───────────────────────────────────────────────────────────

async def is_tester(user: dict) -> bool:
    if not user or not user.get("id"):
        return False
    if user.get("deletion_due_at") or user.get("deleted"):
        return False
    try:
        import rag_retrieval as rag
        env = rag.env_qa_users()
    except Exception:
        env = set()
    email = (user.get("email") or "").lower()
    if user["id"] in env or (email and email in {e.lower() for e in env}):
        return True
    if user.get("dhara_id") and user["dhara_id"] in env:
        return True
    return bool(await db.qa_testers.find_one({"user_id": user["id"]}, {"_id": 1}))


async def _user_by_email(email: str) -> Optional[dict]:
    email = (email or "").strip().lower()
    if not _EMAIL_RE.match(email):
        return None
    return await db.users.find_one({"email": email}, {"_id": 0, "password_hash": 0})


def make_tester_token(user_id: str) -> str:
    payload = {"sub": user_id, "scope": "tester", "exp": _now() + timedelta(days=TOKEN_DAYS)}
    return jwt.encode(payload, _tester_key(), algorithm=JWT_ALG)


async def current_tester(authorization: Optional[str]) -> dict:
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "Please sign in.")
    try:
        payload = jwt.decode(token, _tester_key(), algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Your sign-in has expired. Please sign in again.")
    if payload.get("scope") != "tester" or not payload.get("sub"):
        raise HTTPException(401, "Please sign in.")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
    if not user or not await is_tester(user):
        raise HTTPException(403, "This account is not on the testers list any more.")
    return user


def _public(user: dict) -> dict:
    return {"id": user["id"], "name": user.get("name") or "", "email": user.get("email") or "",
            "dhara_id": user.get("dhara_id") or ""}


# ── Page ──────────────────────────────────────────────────────────────────────

_page_cache: dict[str, Any] = {"mtime": None, "html": ""}


def _page_html() -> str:
    try:
        m = PAGE_PATH.stat().st_mtime
    except FileNotFoundError:
        raise HTTPException(404, "The tester checklist page is not on this server.")
    if _page_cache["mtime"] != m:
        _page_cache["html"] = PAGE_PATH.read_text(encoding="utf-8")
        _page_cache["mtime"] = m
    return _page_cache["html"]


@router.get("/testing", response_class=HTMLResponse, include_in_schema=False)
@router.get("/testing/", response_class=HTMLResponse, include_in_schema=False)
async def tester_page():
    return HTMLResponse(_page_html(), headers={
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
    })


# ── Sign-in by email code ─────────────────────────────────────────────────────

class CodeBody(BaseModel):
    email: str


class VerifyBody(BaseModel):
    email: str
    code: str


def tester_code_email(*, name: str, code: str, minutes: int) -> tuple[str, str]:
    from mailer import _shell
    subject = f"DHARA tester checklist sign-in code: {code}"
    inner = (
        '<tr><td style="font-size:22px;font-weight:700;padding-bottom:8px">Dhara</td></tr>'
        f'<tr><td style="font-size:15px;line-height:22px">Hi {escape(name or "there")}, '
        "enter this code on the DHARA tester checklist page to sign in and save your test "
        "results.</td></tr>"
        '<tr><td align="center" style="padding:24px 0">'
        '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#111;'
        'background:#F2F2F2;border-radius:10px;padding:16px 8px">'
        f"{escape(code)}</div></td></tr>"
        f'<tr><td style="font-size:14px;line-height:21px;color:#555">This code expires in '
        f"{minutes} minutes and can be used once. If you did not ask for it, ignore this email.</td></tr>"
    )
    return subject, _shell(inner)


@router.post("/testing/code")
async def tester_send_code(body: CodeBody):
    from services.send_limit import check_and_record_send
    email = (body.email or "").strip().lower()
    if not _EMAIL_RE.match(email):
        raise HTTPException(400, "Please type a valid email address.")
    blocked = await check_and_record_send(
        db, SEND_KIND, email, max_sends=6, window=timedelta(hours=1), min_gap=timedelta(seconds=30))
    if blocked:
        raise HTTPException(429, blocked)
    user = await _user_by_email(email)
    if not user or not await is_tester(user):
        logger.info("[tester] code asked for an email that is not a tester")
        return {"ok": True, "message": GENERIC_SENT}
    from services.email_code import make_code
    code = make_code()
    await db[CODES].update_one({"_id": user["id"]}, {"$set": {
        "email": email, "code_hash": hash_pw(code), "attempts": 0,
        "expires_at": (_now() + timedelta(minutes=CODE_TTL_MINUTES)).isoformat(),
        "created_at": _now().isoformat(),
    }}, upsert=True)
    subject, html = tester_code_email(name=user.get("name") or "", code=code, minutes=CODE_TTL_MINUTES)
    try:
        from mailer import send_email
        from services.outbound_guard import SIGNUP_CODE_EMAIL
        await send_email(to=email, subject=subject, html=html, channel=SIGNUP_CODE_EMAIL)
    except HTTPException as e:
        logger.error("[tester] code email failed: %s", e.detail)
        raise HTTPException(502, "We couldn't send the code just now. Try again in a minute.")
    return {"ok": True, "message": GENERIC_SENT}


@router.post("/testing/verify")
async def tester_verify(body: VerifyBody):
    invalid = HTTPException(400, "That code is not right or has expired. Check the email or ask for a new code.")
    code = (body.code or "").strip()
    user = await _user_by_email(body.email)
    if not user or len(code) != 6 or not code.isdigit():
        raise invalid
    rec = await db[CODES].find_one({"_id": user["id"]})
    if not rec:
        raise invalid
    if rec.get("attempts", 0) >= CODE_MAX_ATTEMPTS:
        raise HTTPException(429, "Too many wrong codes. Ask for a new code.")
    try:
        expired = datetime.fromisoformat(rec["expires_at"]) < _now()
    except Exception:
        expired = True
    if expired:
        raise invalid
    if not check_pw(code, rec["code_hash"]):
        await db[CODES].update_one({"_id": user["id"]}, {"$inc": {"attempts": 1}})
        raise invalid
    await db[CODES].delete_one({"_id": user["id"]})
    if not await is_tester(user):
        raise HTTPException(403, "This account is not on the testers list.")
    return {"token": make_tester_token(user["id"]), "user": _public(user)}


# ── Saved results ─────────────────────────────────────────────────────────────

def _clip(v: Any, n: int = 200) -> str:
    return str(v or "")[:n]


def _clean_state(state: Any) -> dict:
    """Keep only the fields the page writes, with sane sizes."""
    if not isinstance(state, dict):
        return {"r": {}, "g": {}}
    out_r: dict = {}
    for cid, v in list((state.get("r") or {}).items())[:600]:
        if not isinstance(v, dict) or not _ID_RE.match(str(cid)):
            continue
        item = {}
        if v.get("v") in ("pass", "fail", "na"):
            item["v"] = v["v"]
        if v.get("s") in ("Minor", "Major", "Blocker"):
            item["s"] = v["s"]
        if v.get("open") is True:
            item["open"] = True
        if v.get("note"):
            item["note"] = _clip(v["note"], MAX_NOTE)
        if item:
            out_r[str(cid)] = item
    out_g = {}
    for k, v in list((state.get("g") or {}).items())[:20]:
        if re.match(r"^[a-z0-9\-]{1,20}$", str(k)) and v:
            out_g[str(k)] = _clip(v, MAX_NOTE)
    return {"r": out_r, "g": out_g}


def _clean_summary(s: Any) -> dict:
    s = s if isinstance(s, dict) else {}

    def num(k):
        try:
            return max(0, min(int(s.get(k) or 0), 100000))
        except (TypeError, ValueError):
            return 0
    fails = []
    for f in (s.get("fails") or [])[:300]:
        if isinstance(f, dict):
            fails.append({"id": _clip(f.get("id"), 40), "title": _clip(f.get("title"), 200),
                          "section": _clip(f.get("section"), 80), "s": _clip(f.get("s"), 10),
                          "note": _clip(f.get("note"), 500)})
    notes = []
    for f in (s.get("notes") or [])[:300]:
        if isinstance(f, dict):
            notes.append({"id": _clip(f.get("id"), 40), "title": _clip(f.get("title"), 200),
                          "section": _clip(f.get("section"), 80), "v": _clip(f.get("v"), 10),
                          "note": _clip(f.get("note"), 500)})
    return {"total": num("total"), "pass": num("pass"), "fail": num("fail"), "na": num("na"),
            "done": num("done"), "score": num("score"), "fails": fails, "notes": notes}


class RunBody(BaseModel):
    build: str
    build_label: Optional[str] = ""
    state: dict
    summary: Optional[dict] = None


def _build_ok(build: str) -> str:
    build = (build or "").strip()
    if not _BUILD_RE.match(build):
        raise HTTPException(400, "Unknown build.")
    return build


@router.get("/testing/me")
async def tester_me(authorization: Optional[str] = Header(None)):
    user = await current_tester(authorization)
    runs = [r async for r in db[RUNS].find(
        {"user_id": user["id"]}, {"_id": 0, "build": 1, "build_label": 1, "updated_at": 1, "summary.score": 1,
                                  "summary.done": 1, "summary.total": 1}).sort("updated_at", -1).limit(50)]
    return {"user": _public(user), "runs": runs}


@router.get("/testing/run")
async def tester_get_run(build: str, authorization: Optional[str] = Header(None)):
    user = await current_tester(authorization)
    build = _build_ok(build)
    run = await db[RUNS].find_one({"_id": f"{user['id']}:{build}"}, {"_id": 0})
    return {"run": run}


@router.put("/testing/run")
async def tester_save_run(request: Request, authorization: Optional[str] = Header(None)):
    user = await current_tester(authorization)
    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        raise HTTPException(413, "Too much text in one save. Shorten some notes.")
    try:
        body = RunBody(**json.loads(raw or b"{}"))
    except Exception:
        raise HTTPException(400, "Could not read the results.")
    build = _build_ok(body.build)
    state = _clean_state(body.state)
    now = _now().isoformat()
    await db[RUNS].update_one({"_id": f"{user['id']}:{build}"}, {
        "$set": {
            "user_id": user["id"], "email": (user.get("email") or "").lower(),
            "account_name": user.get("name") or "", "dhara_id": user.get("dhara_id") or "",
            "build": build, "build_label": _clip(body.build_label, 80),
            "state": state, "summary": _clean_summary(body.summary), "updated_at": now,
        },
        "$setOnInsert": {"created_at": now},
        "$inc": {"saves": 1},
    }, upsert=True)
    return {"ok": True, "saved_at": now}


# ── Admin dashboard ───────────────────────────────────────────────────────────

@router.get("/admin/dash/tester-runs")
async def admin_tester_runs(request: Request, build: Optional[str] = None,
                            x_admin_key: Optional[str] = Header(None)):
    from api.admin_dashboard_router import _require
    _require(request, x_admin_key)
    q: dict = {}
    if build:
        q["build"] = _build_ok(build)
    rows = []
    async for r in db[RUNS].find(q, {"state.r": 0}).sort("updated_at", -1).limit(300):
        g = (r.get("state") or {}).get("g") or {}
        s = r.get("summary") or {}
        rows.append({
            "id": r["_id"], "build": r.get("build"), "build_label": r.get("build_label"),
            "tester": g.get("t-name") or r.get("account_name") or "", "email": r.get("email") or "",
            "dhara_id": r.get("dhara_id") or "", "phone_model": ", ".join(x for x in (g.get("t-phone"), g.get("t-os")) if x),
            "score": s.get("score", 0), "done": s.get("done", 0), "total": s.get("total", 0),
            "pass": s.get("pass", 0), "fail": s.get("fail", 0), "na": s.get("na", 0),
            "blockers": sum(1 for f in s.get("fails") or [] if f.get("s") == "Blocker"),
            "updated_at": r.get("updated_at"), "created_at": r.get("created_at"), "saves": r.get("saves", 0),
        })
    builds = sorted({r["build"] for r in rows if r.get("build")}, reverse=True)
    testers = await db.qa_testers.count_documents({})
    return {"runs": rows, "builds": builds, "qa_testers": testers}


@router.get("/admin/dash/tester-runs/{run_id}")
async def admin_tester_run(run_id: str, request: Request, x_admin_key: Optional[str] = Header(None)):
    from api.admin_dashboard_router import _require
    _require(request, x_admin_key)
    if not _ID_RE.match(run_id):
        raise HTTPException(400, "Bad id.")
    run = await db[RUNS].find_one({"_id": run_id})
    if not run:
        raise HTTPException(404, "Not found.")
    run["id"] = run.pop("_id")
    return run
