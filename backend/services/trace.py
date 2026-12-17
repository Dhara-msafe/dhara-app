"""
services/trace.py
=================
Activity trace for the admin dashboard (12 Dec 2026).

For every API call the request logger records (DEBUG_LOG_ENABLED=true), this
collects WHAT THE SERVER DID while answering it:

  * db      every MongoDB command: operation, collection, time, documents
            returned/changed, error. Never the query filter or the data.
  * ext     every outside call (Google, WhatsApp/Meta, Gmail, AI, Firebase...):
            service name, host, path WITHOUT the query string (keys often
            travel there), status, time, error type.
  * fail    where a failure was raised: file:line and function in our own
            code, plus the error type and (scrubbed) message.

It is collected in a context variable that the request logger opens per
request; everything here is a no-op when no trace is open. Nothing here may
ever raise into the request.
"""
from __future__ import annotations

import contextvars
import os
import re
import sys
import time
from typing import Any, Optional

_TRACE: contextvars.ContextVar[Optional[dict]] = contextvars.ContextVar("dhara_trace", default=None)

MAX_DB = 60
MAX_EXT = 25
_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def start() -> dict:
    t = {"db": [], "ext": [], "fail": None, "t0": time.monotonic(), "db_dropped": 0}
    _TRACE.set(t)
    return t


def current() -> Optional[dict]:
    return _TRACE.get()


def _ms_since_start(t: dict) -> int:
    return int((time.monotonic() - t["t0"]) * 1000)


# ── Where did it fail? ────────────────────────────────────────────────────────

def _own_frame(frame) -> Optional[str]:
    """First frame (walking outwards) that is our own code, as
    'api/auth_router.py:212 login()'."""
    while frame is not None:
        fn = frame.f_code.co_filename
        if fn.startswith(_BACKEND_ROOT) and "site-packages" not in fn and not fn.endswith(
                ("services/trace.py", "middleware/request_logger.py")):
            rel = os.path.relpath(fn, _BACKEND_ROOT)
            return f"{rel}:{frame.f_lineno} {frame.f_code.co_name}()"
        frame = frame.f_back
    return None


def where_from_traceback(tb) -> Optional[str]:
    """Deepest frame of our own code in a traceback."""
    found = None
    while tb is not None:
        fn = tb.tb_frame.f_code.co_filename
        if fn.startswith(_BACKEND_ROOT) and "site-packages" not in fn:
            rel = os.path.relpath(fn, _BACKEND_ROOT)
            found = f"{rel}:{tb.tb_lineno} {tb.tb_frame.f_code.co_name}()"
        tb = tb.tb_next
    return found


def note_fail(kind: str, where: Optional[str], message: str = "", status: Optional[int] = None) -> None:
    t = _TRACE.get()
    if t is None:
        return
    # Keep the FIRST failure: later ones are usually consequences of it.
    if t["fail"] is None:
        t["fail"] = {"kind": kind, "where": where, "message": (message or "")[:300],
                     "status": status, "at_ms": _ms_since_start(t)}


def _patch_http_exception() -> None:
    """Record the line that raised every HTTPException (404, 401, 400 ...)."""
    try:
        from starlette.exceptions import HTTPException as _SHE
        orig = _SHE.__init__
        if getattr(orig, "_dhara_traced", False):
            return

        def __init__(self, status_code, detail=None, headers=None, *a, **kw):
            orig(self, status_code, detail, headers, *a, **kw)
            try:
                if _TRACE.get() is not None:
                    note_fail("HTTPException", _own_frame(sys._getframe(1)),
                              str(detail if not isinstance(detail, dict) else detail.get("message") or detail.get("code") or detail),
                              status_code)
            except Exception:
                pass

        __init__._dhara_traced = True  # type: ignore[attr-defined]
        _SHE.__init__ = __init__  # type: ignore[method-assign]
    except Exception:
        pass


# ── Database (pymongo command monitoring) ─────────────────────────────────────

try:
    from pymongo import monitoring as _mon

    class _DbListener(_mon.CommandListener):
        _SKIP = {"hello", "isMaster", "ismaster", "ping", "saslStart", "saslContinue",
                 "endSessions", "buildInfo", "getMore", "killCursors"}

        def started(self, event):
            t = _TRACE.get()
            if t is None or event.command_name in self._SKIP:
                return
            coll = event.command.get(event.command_name)
            t.setdefault("_pending", {})[event.request_id] = (
                event.command_name, coll if isinstance(coll, str) else "", _ms_since_start(t))

        def _finish(self, event, ok: bool, reply=None, failure=None):
            t = _TRACE.get()
            if t is None:
                return
            p = t.get("_pending", {}).pop(event.request_id, None)
            if p is None:
                return
            if len(t["db"]) >= MAX_DB:
                t["db_dropped"] += 1
                return
            op, coll, at = p
            row: dict[str, Any] = {"op": op, "coll": coll, "at_ms": at,
                                   "ms": round(event.duration_micros / 1000, 1), "ok": ok}
            try:
                if ok and isinstance(reply, dict):
                    cur = reply.get("cursor")
                    if isinstance(cur, dict):
                        row["docs"] = len(cur.get("firstBatch") or [])
                    elif "n" in reply:
                        row["docs"] = reply.get("n")
                    if "nModified" in reply:
                        row["changed"] = reply.get("nModified")
                if not ok and isinstance(failure, dict):
                    row["error"] = str(failure.get("errmsg") or failure.get("codeName") or "")[:200]
            except Exception:
                pass
            t["db"].append(row)

        def succeeded(self, event):
            self._finish(event, True, reply=event.reply)

        def failed(self, event):
            self._finish(event, False, failure=getattr(event, "failure", None))

    DB_LISTENER = _DbListener()
except Exception:  # pragma: no cover
    DB_LISTENER = None


# ── Outside services (httpx + requests) ───────────────────────────────────────

_SERVICES = (
    ("graph.facebook.com", "WhatsApp (Meta)"),
    ("gmail.googleapis.com", "Gmail"),
    ("oauth2.googleapis.com", "Google sign-in token"),
    ("texttospeech.googleapis.com", "Google read-aloud"),
    ("speech.googleapis.com", "Google dictation"),
    ("maps.googleapis.com", "Google Maps"),
    ("places.googleapis.com", "Google Places"),
    ("routes.googleapis.com", "Google Routes"),
    ("identitytoolkit.googleapis.com", "Firebase sign-in"),
    ("securetoken.googleapis.com", "Firebase sign-in"),
    ("fcm.googleapis.com", "Push (Firebase)"),
    ("exp.host", "Push (Expo)"),
    ("api.openai.com", "AI (OpenAI)"),
    ("api.anthropic.com", "AI (Claude)"),
    ("generativelanguage.googleapis.com", "AI (Gemini)"),
    ("integrations.emergentagent.com", "Emergent storage/AI"),
    ("api.resend.com", "Email (Resend)"),
    ("api.razorpay.com", "Razorpay"),
    ("api.stripe.com", "Stripe"),
    ("nominatim.openstreetmap.org", "OpenStreetMap"),
)

_ID_SEG = re.compile(r"/(?:[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|\d{6,}|[A-Za-z0-9_\-]{24,})(?=/|$)", re.I)


def service_name(host: str) -> str:
    host = (host or "").lower()
    for needle, name in _SERVICES:
        if needle in host:
            return name
    if host.endswith("googleapis.com"):
        return "Google"
    return host


def _note_ext(method: str, url: Any, status: Optional[int], ms: float, err: Optional[str]) -> None:
    t = _TRACE.get()
    if t is None:
        return
    if len(t["ext"]) >= MAX_EXT:
        return
    try:
        host = getattr(url, "host", None) or ""
        path = getattr(url, "path", None) or ""
        if not host:
            from urllib.parse import urlsplit
            s = urlsplit(str(url))
            host, path = s.hostname or "", s.path
        t["ext"].append({
            "service": service_name(host), "host": host, "method": method,
            "path": _ID_SEG.sub("/:id", path)[:120], "status": status,
            "ms": round(ms, 1), "error": err, "at_ms": max(0, _ms_since_start(t) - int(ms)),
        })
        if (err or (status and status >= 400)) and t["fail"] is None:
            note_fail("Outside service", service_name(host),
                      err or f"{service_name(host)} answered {status}", status)
    except Exception:
        pass


def _patch_httpx() -> None:
    try:
        import httpx
        if getattr(httpx.AsyncClient.send, "_dhara_traced", False):
            return
        a_orig = httpx.AsyncClient.send
        s_orig = httpx.Client.send

        async def a_send(self, request, *args, **kwargs):
            if _TRACE.get() is None:
                return await a_orig(self, request, *args, **kwargs)
            t0 = time.monotonic()
            try:
                resp = await a_orig(self, request, *args, **kwargs)
            except Exception as e:
                _note_ext(request.method, request.url, None, (time.monotonic() - t0) * 1000, type(e).__name__)
                raise
            _note_ext(request.method, request.url, resp.status_code, (time.monotonic() - t0) * 1000, None)
            return resp

        def s_send(self, request, *args, **kwargs):
            if _TRACE.get() is None:
                return s_orig(self, request, *args, **kwargs)
            t0 = time.monotonic()
            try:
                resp = s_orig(self, request, *args, **kwargs)
            except Exception as e:
                _note_ext(request.method, request.url, None, (time.monotonic() - t0) * 1000, type(e).__name__)
                raise
            _note_ext(request.method, request.url, resp.status_code, (time.monotonic() - t0) * 1000, None)
            return resp

        a_send._dhara_traced = True  # type: ignore[attr-defined]
        httpx.AsyncClient.send = a_send  # type: ignore[method-assign]
        httpx.Client.send = s_send  # type: ignore[method-assign]
    except Exception:
        pass


def _patch_requests() -> None:
    try:
        import requests
        orig = requests.Session.send
        if getattr(orig, "_dhara_traced", False):
            return

        def send(self, request, **kwargs):
            if _TRACE.get() is None:
                return orig(self, request, **kwargs)
            t0 = time.monotonic()
            try:
                resp = orig(self, request, **kwargs)
            except Exception as e:
                _note_ext(request.method, request.url, None, (time.monotonic() - t0) * 1000, type(e).__name__)
                raise
            _note_ext(request.method, request.url, resp.status_code, (time.monotonic() - t0) * 1000, None)
            return resp

        send._dhara_traced = True  # type: ignore[attr-defined]
        requests.Session.send = send  # type: ignore[method-assign]
    except Exception:
        pass


def install() -> None:
    """Called once at import of the request logger, only when logging is on."""
    _patch_http_exception()
    _patch_httpx()
    _patch_requests()


def finish(t: dict, status_code: int = 0) -> dict:
    t.pop("_pending", None)
    # An HTTPException is recorded when it is CREATED. Some code builds one
    # up front and only raises it on a bad path (e.g. email_code.check_code),
    # so a call that ended fine must not be shown as failed.
    f = t.get("fail")
    if f and f.get("kind") == "HTTPException" and 0 < status_code < 400:
        t["fail"] = None
    return {
        "db_ops": list(t["db"]),
        "db_dropped": t["db_dropped"],
        "ext_calls": list(t["ext"]),
        "fail": t["fail"],
    }
