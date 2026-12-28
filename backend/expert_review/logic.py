"""The rules of an expert review. Pure functions: no database, no web, no AI.

A client asks for one of three reviews (legal, HR, finance). A checklist takes a
first look. A professional the client chose accepts the work, decides every
point, and signs off under their own name. Only that person can sign, only when
every point is decided, and the sign-off is tied to a digest of exactly what was
signed: `intact` is false if anything changed afterwards.

States: draft -> sent -> accepted -> signed, and "returned" when the expert
declines the work or asks a question. The expert sees who the parties are before
accepting, to check for a conflict of interest, and the papers only after.
"""
from __future__ import annotations

import hashlib
import json
import math
import uuid
from datetime import datetime, timezone

KINDS = ("legal", "hr", "finance")
WEEKS = 13
LINES = ("receipts", "other", "payroll", "rent", "suppliers")  # the first two are money in
MONEY_IN = ("receipts", "other")
MAX_ROWS = 80
MAX_AMOUNT = 1e12


class Problem(ValueError):
    """The request cannot be done. The message is shown to the person."""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_review(owner_id: str, owner_name: str, kind: str, title: str, prepared_for: str, other_side: str = "",
               ask: str = "", party: str | None = None, region: str = "", lang: str = "en") -> dict:
    if kind not in KINDS:
        raise Problem("Choose a legal, HR or finance review.")
    if kind == "legal" and party not in ("supplier", "buyer"):
        raise Problem("Say whether you are the supplier or the customer.")
    title, prepared_for = title.strip(), prepared_for.strip()
    if not title or not prepared_for:
        raise Problem("Give the review a name and say who it is for.")
    at = now()
    return {"id": str(uuid.uuid4()), "rev": 1, "owner_id": owner_id, "owner_name": owner_name, "kind": kind, "title": title[:160],
            "prepared_for": prepared_for[:160], "other_side": other_side.strip()[:160], "ask": ask.strip()[:2000],
            "party": party if kind == "legal" else None, "region": region, "lang": lang, "state": "draft",
            "document": None, "cash": None, "checklist": [], "rows": [], "note": "", "expert_id": None, "expert": None,
            "returned_reason": "", "signoff": None, "created_at": at, "updated_at": at,
            "history": [{"at": at, "by": owner_name, "action": "created"}]}


def _log(r: dict, who: str, action: str) -> None:
    r["updated_at"] = now()
    r["history"].append({"at": r["updated_at"], "by": who, "action": action})


def _need(r: dict, *states: str) -> None:
    if r["state"] not in states:
        raise Problem({
            "draft": "This review has not been sent to an expert yet.",
            "sent": "This review is waiting for the expert to accept it.",
            "accepted": "The expert is working on this review.",
            "returned": "This review was sent back to the client.",
            "signed": "This review is signed off. Reopen it to change anything.",
        }[r["state"]])


# ── The client's side ────────────────────────────────────────────────────────

def set_document(r: dict, document: dict, rows: list[dict], who: str) -> None:
    _need(r, "draft", "returned")
    if r["kind"] == "finance":
        raise Problem("A cash flow review uses the 13-week table, not a document.")
    r["document"], r["checklist"] = document, rows
    _log(r, who, "document_added")


def set_cash(r: dict, cash: dict, who: str, look=lambda cash: []) -> None:
    _need(r, "draft", "returned")
    if r["kind"] != "finance":
        raise Problem("Only a cash flow review has a 13-week table.")
    r["cash"] = clean_cash(cash)
    r["checklist"] = look(r["cash"])
    _log(r, who, "cash_saved")


def send(r: dict, expert: dict, consent: bool, who: str) -> None:
    _need(r, "draft", "returned")
    if not (r["document"] or r["cash"]):
        raise Problem("Add the document or the 13-week table first.")
    if not consent:
        raise Problem("Agree to share these papers with the expert first.")
    if expert["user_id"] == r["owner_id"]:
        raise Problem("You cannot sign off your own review. Choose someone else.")
    if expert["status"] != "verified":
        raise Problem("This expert's credentials have not been checked yet.")
    if expert["kind"] != r["kind"]:
        raise Problem("This expert does another kind of review.")
    if r["kind"] == "legal" and r["region"] and expert.get("region") and expert["region"] != r["region"]:
        raise Problem("This lawyer is licensed in another place. Choose one licensed where the contract applies.")
    r["expert_id"], r["expert"] = expert["user_id"], card(expert)
    r["state"], r["returned_reason"], r["note"] = "sent", "", ""
    r["rows"] = [dict(x) for x in r["checklist"]]  # never another expert's decisions
    _log(r, who, "sent")


def withdraw(r: dict, who: str) -> None:
    """The client takes the work back. The expert can no longer open it."""
    _need(r, "sent", "accepted")
    r["state"], r["expert_id"], r["expert"] = "draft", None, None
    _log(r, who, "withdrawn")


# ── The expert's side ────────────────────────────────────────────────────────

def accept(r: dict, no_conflict: bool, who: str) -> None:
    _need(r, "sent")
    if not no_conflict:
        raise Problem("Confirm that you have no conflict of interest first.")
    r["state"] = "accepted"
    _log(r, who, "accepted")


def give_back(r: dict, reason: str, who: str) -> None:
    _need(r, "sent", "accepted")
    if not reason.strip():
        raise Problem("Tell the client why, or what you need.")
    r["state"], r["returned_reason"] = "returned", reason.strip()[:1000]
    r["expert_id"], r["expert"] = None, None
    _log(r, who, "returned")


def row(topic: str, current: str, recommended: str, why: str = "", law: str = "", quote: str = "", page: int | None = None,
        source: str = "checklist", decision: str | None = None) -> dict:
    return {"id": uuid.uuid4().hex[:12], "topic": topic, "current": current, "recommended": recommended, "why": why, "law": law,
            "quote": quote, "page": page, "source": source, "decision": decision}


def _text(value: str, what: str, limit: int = 400) -> str:
    value = (value or "").strip()
    if not value:
        raise Problem(f"Fill in {what}.")
    return value[:limit]


def save_row(r: dict, row_id: str | None, topic: str, current: str, recommended: str, why: str, who: str) -> None:
    """Add a point, or change one. What the expert writes counts as decided."""
    _need(r, "accepted")
    values = {"topic": _text(topic, "what this is about", 120), "current": _text(current, "what it says now"),
              "recommended": _text(recommended, "what you recommend"), "why": (why or "").strip()[:1000], "decision": "keep"}
    if row_id is None:
        if len(r["rows"]) >= MAX_ROWS:
            raise Problem(f"A review can hold {MAX_ROWS} points.")
        r["rows"].append({**row(**{k: v for k, v in values.items() if k != "decision"}, source="expert"), "decision": "keep"})
    else:
        r["rows"][_index(r, row_id)].update(values, source="expert")
    _log(r, who, "point_edited")


def _index(r: dict, row_id: str) -> int:
    for i, x in enumerate(r["rows"]):
        if x["id"] == row_id:
            return i
    raise Problem("That point is not in this review.")


def decide(r: dict, row_id: str, decision: str, who: str) -> None:
    _need(r, "accepted")
    if decision not in ("keep", "leave_out"):
        raise Problem("Keep the point or leave it out.")
    r["rows"][_index(r, row_id)]["decision"] = decision
    _log(r, who, "point_decided")


def set_note(r: dict, note: str, who: str) -> None:
    _need(r, "accepted")
    r["note"] = (note or "").strip()[:6000]
    _log(r, who, "note_saved")


def to_do(r: dict) -> list[str]:
    """What stops the sign-off, as short codes the app puts in words."""
    out = []
    if any(x["decision"] is None for x in r["rows"]):
        out.append("undecided")
    if not r["note"]:
        out.append("note")
    return out


def digest(r: dict) -> str:
    """Of everything the expert signs. Anything different gives another digest."""
    signed = {"kind": r["kind"], "title": r["title"], "prepared_for": r["prepared_for"], "note": r["note"], "cash": r["cash"],
              "document": r["document"] and r["document"]["sha256"],
              "rows": [[x["topic"], x["current"], x["recommended"], x["why"], x["law"]] for x in kept(r)]}
    return hashlib.sha256(json.dumps(signed, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def kept(r: dict) -> list[dict]:
    return [x for x in r["rows"] if x["decision"] == "keep"]


def sign(r: dict, expert: dict, confirm: bool) -> None:
    """`expert` is read again from the database, so credentials withdrawn since are caught."""
    _need(r, "accepted")
    if expert["user_id"] != r["expert_id"] or expert["status"] != "verified" or expert["kind"] != r["kind"]:
        raise Problem("Your credentials are not confirmed right now, so you cannot sign.")
    if to_do(r):
        raise Problem("Decide every point and write your summary before you sign.")
    if not confirm:
        raise Problem("Confirm that you reviewed this yourself.")
    at = now()
    r["expert"] = card(expert)
    r["signoff"] = {**r["expert"], "at": at, "digest": digest(r)}
    r["state"] = "signed"
    _log(r, expert["name"], "signed")


def reopen(r: dict, who: str) -> None:
    _need(r, "signed")
    r["state"], r["signoff"] = "accepted", None
    _log(r, who, "reopened")


def intact(r: dict) -> bool:
    return bool(r["signoff"]) and r["signoff"]["digest"] == digest(r)


# ── Experts ──────────────────────────────────────────────────────────────────

def new_expert(user_id: str, name: str, kind: str, title: str, since: int, registration: str, region: str = "") -> dict:
    year = datetime.now(timezone.utc).year
    if kind not in KINDS:
        raise Problem("Choose legal, HR or finance.")
    if not 1950 <= since <= year:
        raise Problem("Give the year you started to practise, such as 2006.")
    if kind == "legal" and not registration.strip():
        raise Problem("Give your licence or enrolment number.")
    return {"user_id": user_id, "name": _text(name, "your full name", 100), "kind": kind, "title": _text(title, "your title", 80),
            "since": since, "registration": registration.strip()[:120], "region": region, "status": "pending",
            "code": uuid.uuid4().hex[:8].upper(), "created_at": now(), "checked_at": None, "checked_note": ""}


def card(e: dict) -> dict:
    """What a client may see of an expert. Not the email or the user id."""
    return {k: e.get(k) for k in ("name", "kind", "title", "since", "registration", "region")} | {
        "years": max(0, datetime.now(timezone.utc).year - e["since"])}


# ── The 13-week table ────────────────────────────────────────────────────────

def _amount(value, sign: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or abs(value) > MAX_AMOUNT:
        raise Problem("Every amount must be a number.")
    if value < 0 and not sign:
        raise Problem("Type money going out as a plain number, without a minus.")
    return round(float(value), 2)


def clean_cash(cash: dict) -> dict:
    lines = {}
    for name in LINES:
        values = (cash.get("lines") or {}).get(name)
        if not isinstance(values, list) or len(values) != WEEKS:
            raise Problem(f"Each line needs {WEEKS} weeks.")
        lines[name] = [_amount(v) for v in values]
    start = str(cash.get("start") or "")
    if start:
        try:
            start = datetime.strptime(start, "%Y-%m-%d").date().isoformat()
        except ValueError as exc:
            raise Problem("The start date is not a real date.") from exc
    return {"currency": str(cash.get("currency") or "")[:3], "start": start, "opening": _amount(cash.get("opening"), sign=True),
            "lines": lines, "assumptions": str(cash.get("assumptions") or "").strip()[:2000]}


def forecast(cash: dict) -> dict:
    opening, net, closing = [], [], []
    have = cash["opening"]
    for i in range(WEEKS):
        change = sum(cash["lines"][n][i] * (1 if n in MONEY_IN else -1) for n in LINES)
        opening.append(round(have, 2))
        have = round(have + change, 2)
        net.append(round(change, 2))
        closing.append(have)
    low = min(closing)
    return {"opening": opening, "net": net, "closing": closing, "low": low, "low_week": closing.index(low) + 1,
            "short_weeks": [i + 1 for i, v in enumerate(closing) if v < 0]}


# ── What each person sees ────────────────────────────────────────────────────

def view(r: dict, user_id: str) -> dict:
    mine, expert = r["owner_id"] == user_id, r["expert_id"] == user_id
    out = {k: r[k] for k in ("id", "rev", "kind", "title", "prepared_for", "other_side", "party", "region", "lang", "state",
                             "returned_reason", "created_at", "updated_at", "expert")}
    out |= {"role": "client" if mine else "expert", "client_name": r["owner_name"], "to_do": [], "signoff": None, "intact": None,
            "document": None, "cash": None, "forecast": None, "rows": [], "note": "", "ask": "", "history": []}
    if expert and not mine and r["state"] == "sent":
        return out  # only the names, for the conflict check
    out |= {"ask": r["ask"], "document": r["document"] and {k: v for k, v in r["document"].items() if k != "path"}, "cash": r["cash"],
            "forecast": forecast(r["cash"]) if r["cash"] else None, "history": r["history"]}
    if r["state"] == "signed":
        out |= {"rows": kept(r), "note": r["note"], "signoff": r["signoff"], "intact": intact(r)}
    elif expert:
        out |= {"rows": r["rows"], "note": r["note"], "to_do": to_do(r)}
    elif r["state"] != "accepted":  # the client does not see half-finished advice
        out["rows"] = r["checklist"]
    return out


def summary(r: dict, user_id: str) -> dict:
    return {k: r[k] for k in ("id", "kind", "title", "state", "updated_at", "prepared_for")} | {
        "role": "client" if r["owner_id"] == user_id else "expert", "expert_name": (r["expert"] or {}).get("name")}
